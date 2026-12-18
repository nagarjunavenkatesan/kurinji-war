package com.kuriniji.war.mesh;

import java.net.DatagramPacket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Location-aware "nearby players" discovery.
 *
 * Every Kuriniji War device on the same LAN / hotspot joins the multicast group
 * 239.255.77.88:42421 and sends a small encrypted beacon every 2.5 s with:
 * callsign, colour, current room code + roster size, the player's mesh UDP port and
 * the device's last known GPS coordinates. Beacons are sealed with a fixed discovery
 * key (they are meant for every nearby device); room traffic uses the secret room code
 * instead. The JS layer computes Haversine distance, filters by the chosen radius and
 * sorts the nearby list, while Java only batches beacons efficiently (no GPS polling here).
 */
public final class NearbyService {
    public static final String DISCOVERY_GROUP = "239.255.77.88";
    public static final int DISCOVERY_PORT = 42421;
    private static final long BEACON_INTERVAL_MS = 2500;
    private static final long PEER_STALE_MS = 12000;

    private final String selfId;
    private final String group;
    private final int port;
    private final byte[] key = MeshCrypto.discoveryKey();
    private final Consumer<String> warn;
    private final Map<String, Map<String, Object>> peers = new ConcurrentHashMap<>();
    private final Object presenceLock = new Object();
    private Map<String, Object> presence = new LinkedHashMap<>();

    private MulticastSocket socket;
    private InetAddress groupAddr;
    private volatile boolean running = false;
    private Thread rxThread;
    private ScheduledExecutorService scheduler;

    public NearbyService(String selfId, Consumer<String> warningSink) {
        this(selfId, DISCOVERY_GROUP, DISCOVERY_PORT, warningSink);
    }

    public NearbyService(String selfId, String group, int port, Consumer<String> warningSink) {
        this.selfId = selfId;
        this.group = group;
        this.port = port;
        this.warn = warningSink;
    }

    public void setPresence(Map<String, Object> p) {
        Map<String, Object> copy = new LinkedHashMap<>();
        synchronized (presenceLock) {
            if (p != null) {
                copy.putAll(p);
                copy.remove("t");
                copy.remove("v");
                copy.remove("k");
                copy.remove("id");
                copy.remove("ts");
                copy.remove("app");
                presence = copy;
            } else {
                copy.putAll(presence);
            }
        }
        this.presence = copy;
    }

    public synchronized void start() {
        if (running) return;
        try {
            MulticastSocket ms = new MulticastSocket(null);
            ms.setReuseAddress(true);
            ms.bind(new InetSocketAddress(port));
            InetAddress groupAddress = InetAddress.getByName(group);
            try {
                ms.setTimeToLive(255);
            } catch (Exception ignored) {
            }
            try {
                ms.setLoopbackMode(false);
            } catch (Exception ignored) {
            }
            boolean joined = false;
            try {
                ms.joinGroup(groupAddress);
                joined = true;
            } catch (Exception first) {
                // Some Android devices need an explicit multicast-capable interface.
                Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
                if (nis != null) {
                    while (nis.hasMoreElements()) {
                        NetworkInterface ni = nis.nextElement();
                        try {
                            if (!ni.isUp() || ni.isLoopback() || !ni.supportsMulticast()) continue;
                            ms.joinGroup(new InetSocketAddress(groupAddress, port), ni);
                            joined = true;
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
            if (!joined) {
                ms.close();
                throw new SocketException("could not join multicast group " + group);
            }
            socket = ms;
            groupAddr = groupAddress;
            running = true;
            rxThread = new Thread(() -> receiveLoop(ms), "kw-nearby-rx");
            rxThread.setDaemon(true);
            rxThread.start();
            scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "kw-nearby-beacon");
                t.setDaemon(true);
                return t;
            });
            scheduler.scheduleAtFixedRate(this::safeBeacon, 0, BEACON_INTERVAL_MS, TimeUnit.MILLISECONDS);
            if (warn != null) warn.accept("nearby discovery ready on " + group + ":" + port);
        } catch (Exception e) {
            running = false;
            if (warn != null) warn.accept("nearby discovery unavailable: " + e.getMessage());
        }
    }

    public synchronized void stop() {
        running = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        if (socket != null) {
            try {
                socket.close();
            } catch (Exception ignored) {
            }
            socket = null;
        }
        peers.clear();
    }

    public boolean isRunning() {
        return running;
    }

    /** Force an immediate beacon (e.g. right after changing room or callsign). */
    public void advertiseNow() {
        if (running && scheduler != null) {
            try {
                scheduler.execute(this::safeBeacon);
            } catch (Exception ignored) {
            }
        }
    }

    private void safeBeacon() {
        try {
            sendBeacon();
        } catch (Exception e) {
            if (warn != null) warn.accept("beacon tx: " + e.getMessage());
        }
    }

    private void sendBeacon() throws Exception {
        MulticastSocket ms = socket;
        if (!running || ms == null || groupAddr == null) return;
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("t", "beacon");
        env.put("v", 1);
        env.put("k", "kw-nearby");
        env.put("app", "Kuriniji War");
        env.put("id", selfId);
        env.put("ts", System.currentTimeMillis());
        Map<String, Object> p = presence;
        if (p != null) env.putAll(p);
        byte[] buf = MeshCrypto.seal(key, env);
        ms.send(new DatagramPacket(buf, buf.length, groupAddr, port));
    }

    private void receiveLoop(MulticastSocket ms) {
        byte[] buf = new byte[8192];
        while (running && !ms.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                ms.receive(p);
                Map<String, Object> env = MeshCrypto.open(key, buf, p.getLength());
                if (env == null) continue;
                if (!"beacon".equals(env.get("t")) || !"kw-nearby".equals(env.get("k"))) continue;
                if (MiniJson.intVal(env, "v", -1) != 1) continue;
                String pid = MiniJson.str(env, "id", "");
                if (pid.isEmpty() || pid.equals(selfId) || pid.length() > 40) continue;
                long now = System.currentTimeMillis();
                long ts = MiniJson.lng(env, "ts", now);
                if (Math.abs(now - ts) > 60000) continue; // stale/replayed beacon
                Map<String, Object> info = new LinkedHashMap<>();
                info.put("id", pid);
                info.put("host", p.getAddress().getHostAddress());
                info.put("port", MiniJson.intVal(env, "port", 0));
                info.put("name", cleanName(MiniJson.str(env, "name", "Player")));
                info.put("color", MiniJson.str(env, "color", "#ffb347"));
                info.put("room", sanitizeRoom(MiniJson.str(env, "room", "")));
                info.put("count", Math.max(0, Math.min(10, MiniJson.intVal(env, "count", 0))));
                Object lat = env.get("lat");
                Object lon = env.get("lon");
                boolean hasLoc = lat instanceof Number && lon instanceof Number
                        && Math.abs(((Number) lat).doubleValue()) <= 90 && Math.abs(((Number) lon).doubleValue()) <= 180
                        && !(((Number) lat).doubleValue() == 0 && ((Number) lon).doubleValue() == 0);
                if (hasLoc) {
                    info.put("lat", ((Number) lat).doubleValue());
                    info.put("lon", ((Number) lon).doubleValue());
                    info.put("acc", env.get("acc") instanceof Number ? ((Number) env.get("acc")).doubleValue() : -1.0);
                } else {
                    info.put("lat", null);
                    info.put("lon", null);
                    info.put("acc", -1.0);
                }
                info.put("ts", ts);
                info.put("lastSeen", now);
                peers.put(pid, info);
            } catch (SocketException se) {
                if (!running) break;
            } catch (Exception e) {
                if (running && warn != null) warn.accept("nearby rx: " + e.getMessage());
            }
        }
    }

    private static String cleanName(String s) {
        if (s == null) return "Player";
        String t = s.replaceAll("[\\p{Cntrl}]", "").trim();
        if (t.isEmpty()) return "Player";
        return t.length() > 16 ? t.substring(0, 16) : t;
    }

    private static String sanitizeRoom(String s) {
        if (s == null) return "";
        String t = s.trim().toUpperCase();
        if (!t.matches("[A-Z0-9]{0,8}")) return "";
        return t;
    }

    /** Fresh nearby peers (last 12 s), newest first. */
    public List<Map<String, Object>> listPeers() {
        long now = System.currentTimeMillis();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> info : peers.values()) {
            long seen = MiniJson.lng(info, "lastSeen", 0);
            if (now - seen > PEER_STALE_MS) {
                peers.remove(MiniJson.str(info, "id", ""));
                continue;
            }
            out.add(new LinkedHashMap<>(info));
        }
        out.sort((a, b) -> Long.compare(MiniJson.lng(b, "lastSeen", 0), MiniJson.lng(a, "lastSeen", 0)));
        return Collections.unmodifiableList(out);
    }

    public String listPeersJson() {
        return MiniJson.stringify(listPeers());
    }
}
