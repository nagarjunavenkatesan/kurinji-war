package com.kuriniji.war.mesh;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Hostless, serverless, room-encrypted UDP mesh. Java port of p2p-mesh/mesh.js
 * (same wire protocol, same KDF, same envelope types) so it can be used natively
 * inside the Android app and interoperates with the Node.js reference peers.
 *
 * Responsibilities:
 *   - sealed envelopes (AES-256-GCM, PBKDF2 room key)
 *   - UDP multicast discovery (239.255.77.88:42421) + manual seeds
 *   - split-horizon membership gossip, neighbour liveness, pruning
 *   - flooded broadcasts with TTL + duplicate suppression ("data")
 *   - multi-hop routed messages with acknowledgements ("route"/"ack")
 *   - LWW register CRDT with anti-entropy sync ("sync_req"/"sync_resp")
 *
 * Thread-safety: all state mutations are guarded by a single lock. Listener callbacks are
 * invoked while holding that lock and MUST only enqueue work (never call back into the node).
 */
public final class MeshNode {
    public static final String DEFAULT_DISCOVERY_GROUP = "239.255.77.88";
    public static final int DEFAULT_DISCOVERY_PORT = 42421;
    public static final int DEFAULT_BROADCAST_PORT = 42422;
    public static final int PROTOCOL_VERSION = 1;
    private static final int MAX_KNOWN_IDS = 128;
    private static final int MAX_SYNC_ENTRIES = 256;
    private static final int MAX_PACKET_BYTES = 48 * 1024;

    public interface Listener {
        void onData(String topic, Object payload, String from, int hops);

        void onMessage(String topic, Object payload, String from, int hops);

        default void onPeerJoin(String id, String host, int port) {}

        default void onPeerLeave(String id, String reason) {}

        default void onDelivered(String ref, String from) {}

        default void onWarning(String message) {}

        default void onListening(int port) {}

        default void onDiscoveryReady(String group, int port) {}
    }

    public static final class Config {
        public String id;
        public String room;
        public int port = 0;
        public Set<String> allowedIds = null;
        public int ttl = 8;
        public long heartbeatMs = 2000;
        public long peerTimeoutMs = 6000;
        public long memberTimeoutMs = 18000;
        public long syncIntervalMs = 5000;
        public long seenTtlMs = 60000;
        public boolean discovery = false;
        public String discoveryGroup = DEFAULT_DISCOVERY_GROUP;
        public int discoveryPort = DEFAULT_DISCOVERY_PORT;
        public int maxPacketBytes = MAX_PACKET_BYTES;
    }

    private static final class Neighbor {
        String id, host;
        int port;
        long lastSeen;
    }

    private static final class Route {
        String id, via;
        long lastSeen;
    }

    private static final class PendingAck {
        ScheduledFuture<?> timer;
    }

    private final Object lock = new Object();
    private final Config cfg;
    private final Listener listener;
    private final String id;
    private final String room;
    private final byte[] key;
    private final String roomTag;
    private final int ttl;
    private final long heartbeatMs, peerTimeoutMs, memberTimeoutMs, syncIntervalMs, seenTtlMs;
    private final Set<String> allowedIds;

    private final Map<String, Neighbor> neighbors = new LinkedHashMap<>();
    private final Map<String, Route> routes = new LinkedHashMap<>();
    private final Map<String, String> seedHosts = new LinkedHashMap<>();
    private final Map<String, Integer> seedPorts = new LinkedHashMap<>();
    private final Map<String, Long> seen = new HashMap<>();
    private final Map<String, Long> tombstones = new HashMap<>(); // recently-left peer ids -> expiry
    private final Map<String, PendingAck> acks = new HashMap<>();
    private final Map<String, Map<String, Object>> state = new LinkedHashMap<>();
    private long lamport = 0;

    private final Map<String, Long> stats = new LinkedHashMap<>();

    private DatagramSocket socket;
    private MulticastSocket discoverySocket;
    private DatagramSocket broadcastSocket;
    private volatile boolean running = false;
    private int boundPort = 0;
    private ScheduledExecutorService scheduler;
    private Thread rxThread, discoveryThread, broadcastThread;
    private final List<ScheduledFuture<?>> timers = new ArrayList<>();

    public MeshNode(Config config, Listener listener) {
        if (config == null || config.room == null) throw new IllegalArgumentException("room required");
        this.cfg = config;
        this.listener = listener;
        this.room = config.room.trim().toUpperCase();
        this.key = MeshCrypto.deriveKey(this.room);
        this.roomTag = MeshCrypto.roomTag(this.room);
        String cid = config.id;
        if (cid == null || !cid.matches("[A-Za-z0-9_-]{1,32}")) {
            cid = "p" + MeshCrypto.randomHex(7);
        }
        this.id = cid;
        this.ttl = config.ttl;
        this.heartbeatMs = config.heartbeatMs;
        this.peerTimeoutMs = config.peerTimeoutMs > 0 ? config.peerTimeoutMs : Math.max(config.heartbeatMs * 3, 6000);
        this.memberTimeoutMs = config.memberTimeoutMs > 0 ? config.memberTimeoutMs : Math.max(this.peerTimeoutMs * 3, 18000);
        this.syncIntervalMs = config.syncIntervalMs;
        this.seenTtlMs = config.seenTtlMs;
        this.allowedIds = config.allowedIds == null ? null : new HashSet<>(config.allowedIds);
        stats.put("tx", 0L);
        stats.put("rx", 0L);
        stats.put("decoded", 0L);
        stats.put("dropped", 0L);
        stats.put("relayed", 0L);
        stats.put("delivered", 0L);
    }

    public String getId() {
        return id;
    }

    public String getRoom() {
        return room;
    }

    public int getPort() {
        return boundPort;
    }

    public boolean isRunning() {
        return running;
    }

    // ------------------------------------------------------------------ lifecycle

    public void start() throws IOException {
        synchronized (lock) {
            if (running) return;
            DatagramSocket s = new DatagramSocket(null);
            s.setReuseAddress(false);
            s.bind(new InetSocketAddress(cfg.port));
            try {
                s.setReceiveBufferSize(1 << 20);
            } catch (Exception ignored) {
            }
            socket = s;
            boundPort = s.getLocalPort();
            running = true;
            scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "kw-mesh-timer-" + id);
                t.setDaemon(true);
                return t;
            });
            rxThread = new Thread(() -> receiveLoop(s), "kw-mesh-rx-" + id);
            rxThread.setDaemon(true);
            rxThread.start();

            long pruneMs = Math.min(1000, Math.max(200, heartbeatMs / 2));
            timers.add(scheduler.scheduleAtFixedRate(this::safeHeartbeat, heartbeatMs, heartbeatMs, TimeUnit.MILLISECONDS));
            timers.add(scheduler.scheduleAtFixedRate(this::safePrune, pruneMs, pruneMs, TimeUnit.MILLISECONDS));
            if (syncIntervalMs > 0) {
                timers.add(scheduler.scheduleAtFixedRate(() -> {
                    synchronized (lock) {
                        if (running && (!state.isEmpty() || !neighbors.isEmpty())) requestSyncLocked();
                    }
                }, syncIntervalMs, syncIntervalMs, TimeUnit.MILLISECONDS));
            }
            if (cfg.discovery) {
                startDiscoveryLocked();
                // Fast initial burst so friends pasting the same room code discover each other in < 1s!
                if (scheduler != null) {
                    scheduler.schedule(this::safeAnnounce, 220, TimeUnit.MILLISECONDS);
                    scheduler.schedule(this::safeAnnounce, 650, TimeUnit.MILLISECONDS);
                }
            }
            listener.onListening(boundPort);
            heartbeatLocked();
        }
    }

    public void stop() {
        DatagramSocket s;
        MulticastSocket ds;
        DatagramSocket bs;
        List<String> leaving = new ArrayList<>();
        synchronized (lock) {
            if (!running && socket == null && discoverySocket == null && broadcastSocket == null) return;
            // Graceful departure: tell direct neighbours immediately so they stop gossiping us.
            if (running && socket != null) {
                for (Neighbor nb : neighbors.values()) {
                    Map<String, Object> bye = base("bye");
                    bye.put("id", id);
                    bye.put("ts", System.currentTimeMillis());
                    sendToLocked(nb.host, nb.port, bye);
                }
            }
            running = false;
            for (ScheduledFuture<?> f : timers) f.cancel(false);
            timers.clear();
            for (PendingAck p : acks.values()) if (p.timer != null) p.timer.cancel(false);
            acks.clear();
            leaving.addAll(neighbors.keySet());
            neighbors.clear();
            routes.clear();
            s = socket;
            ds = discoverySocket;
            bs = broadcastSocket;
            socket = null;
            discoverySocket = null;
            broadcastSocket = null;
            if (scheduler != null) {
                scheduler.shutdownNow();
                scheduler = null;
            }
            for (String pid : leaving) listener.onPeerLeave(pid, "stopped");
        }
        if (ds != null) try { ds.close(); } catch (Exception ignored) {}
        if (bs != null) try { bs.close(); } catch (Exception ignored) {}
        if (s != null) s.close();
        boundPort = 0;
    }

    // ------------------------------------------------------------------ public API

    public void addSeed(String host, int port) {
        if (host == null || host.isEmpty()) host = "127.0.0.1";
        if (port <= 0 || port > 65535) throw new IllegalArgumentException("invalid seed port");
        synchronized (lock) {
            String k = host + ":" + port;
            if (seedHosts.containsKey(k)) return;
            seedHosts.put(k, host);
            seedPorts.put(k, port);
            if (running) sendHelloLocked(host, port);
        }
    }

    public void removeSeed(String host, int port) {
        synchronized (lock) {
            String k = (host == null ? "127.0.0.1" : host) + ":" + port;
            seedHosts.remove(k);
            seedPorts.remove(k);
        }
    }

    public String broadcast(String topic, Object payload) {
        validateTopic(topic);
        synchronized (lock) {
            return broadcastRawLocked(topic, payload);
        }
    }

    public String sendTo(String dstId, String topic, Object payload, long timeoutMs) {
        validateTopic(topic);
        if (dstId == null || dstId.isEmpty()) throw new IllegalArgumentException("dstId required");
        synchronized (lock) {
            String mid = newMid();
            Map<String, Object> env = base("route");
            env.put("mid", mid);
            env.put("src", id);
            env.put("dst", dstId);
            env.put("topic", topic);
            env.put("payload", payload);
            env.put("ttl", ttl);
            env.put("hops", 0);
            env.put("ts", System.currentTimeMillis());
            markSeenLocked(mid);
            if (!running || dstId.equals(id)) return null;
            Neighbor direct = neighbors.get(dstId);
            if (direct != null && System.currentTimeMillis() - direct.lastSeen <= peerTimeoutMs) {
                sendToLocked(direct.host, direct.port, env);
            } else {
                floodLocked(env, null);
            }
            final PendingAck pending = new PendingAck();
            acks.put(mid, pending);
            if (scheduler != null) {
                pending.timer = scheduler.schedule(() -> {
                    synchronized (lock) {
                        acks.remove(mid);
                    }
                }, timeoutMs, TimeUnit.MILLISECONDS);
            }
            return mid;
        }
    }

    public Map<String, Object> setState(String key, Object value) {
        if (key == null || key.isEmpty() || key.length() > 128) throw new IllegalArgumentException("invalid state key");
        if (key.startsWith("__")) throw new IllegalArgumentException("state keys starting with __ are reserved");
        synchronized (lock) {
            lamport += 1;
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("key", key);
            entry.put("value", value);
            entry.put("clock", lamport);
            entry.put("owner", id);
            entry.put("ts", System.currentTimeMillis());
            state.put(key, entry);
            if (running) broadcastRawLocked("__state", entry);
            return entry;
        }
    }

    public Object getState(String key) {
        synchronized (lock) {
            Map<String, Object> e = state.get(key);
            return e == null ? null : e.get("value");
        }
    }

    public Map<String, Object> stateSnapshot() {
        synchronized (lock) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<String, Map<String, Object>> e : state.entrySet()) out.put(e.getKey(), e.getValue().get("value"));
            return out;
        }
    }

    public String requestSync() {
        synchronized (lock) {
            return requestSyncLocked();
        }
    }

    public List<String> peerIds() {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            TreeSet<String> ids = new TreeSet<>();
            for (Neighbor nb : neighbors.values()) if (now - nb.lastSeen <= peerTimeoutMs) ids.add(nb.id);
            for (Route r : routes.values()) {
                if (now - r.lastSeen <= memberTimeoutMs && !neighbors.containsKey(r.id)) ids.add(r.id);
            }
            return new ArrayList<>(ids);
        }
    }

    public List<Map<String, Object>> listPeers() {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            List<Map<String, Object>> out = new ArrayList<>();
            for (Neighbor nb : neighbors.values()) {
                if (now - nb.lastSeen <= peerTimeoutMs) {
                    Map<String, Object> p = new LinkedHashMap<>();
                    p.put("id", nb.id);
                    p.put("direct", true);
                    p.put("host", nb.host);
                    p.put("port", nb.port);
                    p.put("lastSeen", nb.lastSeen);
                    out.add(p);
                }
            }
            Map<String, Route> indirect = new LinkedHashMap<>();
            for (Route r : routes.values()) {
                if (now - r.lastSeen > memberTimeoutMs || neighbors.containsKey(r.id)) continue;
                Route cur = indirect.get(r.id);
                if (cur == null || r.lastSeen > cur.lastSeen) indirect.put(r.id, r);
            }
            for (Route r : indirect.values()) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("id", r.id);
                p.put("direct", false);
                p.put("via", r.via);
                p.put("lastSeen", r.lastSeen);
                out.add(p);
            }
            out.sort((a, b) -> String.valueOf(a.get("id")).compareTo(String.valueOf(b.get("id"))));
            return out;
        }
    }

    public Map<String, Object> getStats() {
        synchronized (lock) {
            Map<String, Object> m = new LinkedHashMap<>(stats);
            m.put("neighbors", neighbors.size());
            m.put("peers", peerIdsLocked());
            m.put("routes", routes.size());
            m.put("seen", seen.size());
            m.put("stateKeys", state.size());
            return m;
        }
    }

    public int getPeerCount() {
        return peerIds().size();
    }

    // ------------------------------------------------------------------ validation / utils

    private void validateTopic(String topic) {
        if (topic == null || topic.isEmpty()) throw new IllegalArgumentException("topic required");
        if (topic.startsWith("__")) throw new IllegalArgumentException("topics starting with __ are reserved");
    }

    private String newMid() {
        return MeshCrypto.randomHex(8);
    }

    private Map<String, Object> base(String type) {
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("t", type);
        env.put("v", PROTOCOL_VERSION);
        env.put("roomTag", roomTag);
        return env;
    }

    private boolean isAllowed(String peerId) {
        return allowedIds == null || allowedIds.contains(peerId);
    }

    private void markSeenLocked(String mid) {
        seen.put(mid, System.currentTimeMillis() + seenTtlMs);
    }

    private boolean isNewLocked(String mid) {
        long now = System.currentTimeMillis();
        if (seen.containsKey(mid)) return false;
        seen.put(mid, now + seenTtlMs);
        return true;
    }

    private void incStat(String key) {
        Long v = stats.get(key);
        stats.put(key, (v == null ? 0L : v) + 1);
    }

    private void warn(String message) {
        try {
            listener.onWarning(message);
        } catch (Exception ignored) {
        }
    }

    // ------------------------------------------------------------------ discovery / membership

    private Map<String, Object> helloLocked(List<String> known) {
        Map<String, Object> env = base("hello");
        env.put("id", id);
        env.put("port", boundPort);
        env.put("known", known);
        env.put("ts", System.currentTimeMillis());
        return env;
    }

    private String neighborAtLocked(String host, int port) {
        for (Neighbor nb : neighbors.values()) {
            if (nb.port == port && nb.host.equals(host)) return nb.id;
        }
        return null;
    }

    private void sendHelloLocked(String host, int port) {
        String nbId = neighborAtLocked(host, port);
        sendToLocked(host, port, helloLocked(nbId != null ? knownIdsLocked(nbId) : knownIdsLocked(null)));
    }

    private void safeHeartbeat() {
        synchronized (lock) {
            if (!running) return;
            try {
                heartbeatLocked();
            } catch (Exception e) {
                warn("heartbeat: " + e.getMessage());
            }
        }
    }

    private void heartbeatLocked() {
        if (!running) return;
        for (Neighbor nb : new ArrayList<>(neighbors.values())) {
            sendToLocked(nb.host, nb.port, helloLocked(knownIdsLocked(nb.id)));
        }
        for (Map.Entry<String, String> e : new ArrayList<>(seedHosts.entrySet())) {
            String host = e.getValue();
            Integer port = seedPorts.get(e.getKey());
            if (port == null) continue;
            if (neighborAtLocked(host, port) != null) continue; // already sent above with split horizon
            sendToLocked(host, port, helloLocked(knownIdsLocked(null)));
        }
        if (cfg.discovery) announceDiscoveryLocked();
    }

    private void safeAnnounce() {
        synchronized (lock) {
            if (!running || !cfg.discovery) return;
            announceDiscoveryLocked();
        }
    }

    private void announceDiscoveryLocked() {
        if (discoverySocket == null && broadcastSocket == null) return;
        try {
            Map<String, Object> announce = helloLocked(Collections.emptyList());
            byte[] buf = MeshCrypto.seal(key, announce);
            if (discoverySocket != null && !discoverySocket.isClosed()) {
                try {
                    InetAddress group = InetAddress.getByName(cfg.discoveryGroup);
                    discoverySocket.send(new DatagramPacket(buf, buf.length, group, cfg.discoveryPort));
                    incStat("tx");
                } catch (Exception e) {
                    warn("multicast announce: " + e.getMessage());
                }
            }
            if (broadcastSocket != null && !broadcastSocket.isClosed()) {
                for (InetAddress addr : NearbyService.getBroadcastAddresses()) {
                    try {
                        broadcastSocket.send(new DatagramPacket(buf, buf.length, addr, DEFAULT_BROADCAST_PORT));
                        incStat("tx");
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception e) {
            warn("discovery announce: " + e.getMessage());
        }
    }

    private void startDiscoveryLocked() {
        // 1. Multicast room discovery (239.255.77.88:42421) with explicit NetworkInterface fallback
        try {
            MulticastSocket ms = new MulticastSocket(null);
            ms.setReuseAddress(true);
            ms.bind(new InetSocketAddress(cfg.discoveryPort));
            InetAddress group = InetAddress.getByName(cfg.discoveryGroup);
            try { ms.setTimeToLive(255); } catch (Exception ignored) {}
            try { ms.setLoopbackMode(false); } catch (Exception ignored) {}
            boolean joined = false;
            // Join every up non-loopback multicast-capable interface (handles Wi-Fi + hotspot + mobile data).
            try {
                Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
                if (nis != null) {
                    while (nis.hasMoreElements()) {
                        NetworkInterface ni = nis.nextElement();
                        try {
                            if (!ni.isUp() || ni.isLoopback() || !ni.supportsMulticast()) continue;
                            ms.joinGroup(new InetSocketAddress(group, cfg.discoveryPort), ni);
                            joined = true;
                        } catch (Exception ignored) {}
                    }
                }
            } catch (Exception ignored) {}
            if (!joined) {
                try {
                    ms.joinGroup(group);
                    joined = true;
                } catch (Exception ignored) {}
            }
            if (joined) {
                discoverySocket = ms;
                discoveryThread = new Thread(() -> discoveryLoop(ms), "kw-mesh-discovery-" + id);
                discoveryThread.setDaemon(true);
                discoveryThread.start();
                listener.onDiscoveryReady(cfg.discoveryGroup, cfg.discoveryPort);
            } else {
                ms.close();
            }
        } catch (Exception e) {
            warn("discovery multicast unavailable: " + e.getMessage());
        }

        // 2. UDP subnet broadcast room discovery (port 42422) — bypasses hotspot multicast blocks!
        try {
            DatagramSocket bs = new DatagramSocket(null);
            bs.setReuseAddress(true);
            bs.setBroadcast(true);
            bs.bind(new InetSocketAddress(DEFAULT_BROADCAST_PORT));
            broadcastSocket = bs;
            broadcastThread = new Thread(() -> discoveryLoop(bs), "kw-mesh-bcast-" + id);
            broadcastThread.setDaemon(true);
            broadcastThread.start();
        } catch (Exception e) {
            warn("discovery broadcast unavailable: " + e.getMessage());
        }
    }

    private void discoveryLoop(DatagramSocket ds) {
        byte[] buf = new byte[65535];
        while (running && !ds.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                ds.receive(p);
                Map<String, Object> env = MeshCrypto.open(key, buf, p.getLength());
                if (env == null) continue;
                if (!"hello".equals(env.get("t"))) continue;
                if (MiniJson.intVal(env, "v", -1) != PROTOCOL_VERSION) continue;
                if (!roomTag.equals(env.get("roomTag"))) continue;
                String pid = MiniJson.str(env, "id", "");
                if (pid.isEmpty() || pid.equals(id) || !isAllowed(pid)) continue;
                synchronized (lock) {
                    if (!running) return;
                    handleHelloLocked(env, p.getAddress(), p.getPort());
                }
            } catch (SocketException se) {
                if (!running) break;
            } catch (Exception e) {
                if (running) warn("discovery rx: " + e.getMessage());
            }
        }
    }

    private void addNeighborLocked(String peerId, String host, int port) {
        long now = System.currentTimeMillis();
        tombstones.remove(peerId);
        Neighbor cur = neighbors.get(peerId);
        if (cur != null) {
            cur.host = host;
            cur.port = port;
            cur.lastSeen = now;
            return;
        }
        Neighbor nb = new Neighbor();
        nb.id = peerId;
        nb.host = host;
        nb.port = port;
        nb.lastSeen = now;
        neighbors.put(peerId, nb);
        // direct reachability supersedes indirect gossip routes
        routes.values().removeIf(r -> r.id.equals(peerId));
        listener.onPeerJoin(peerId, host, port);
        if (syncIntervalMs > 0 && scheduler != null) {
            scheduler.schedule(() -> {
                synchronized (lock) {
                    if (running) requestSyncLocked();
                }
            }, 120, TimeUnit.MILLISECONDS);
        }
    }

    private void processKnownLocked(Object knownObj, String viaId) {
        List<Object> known = MiniJson.arr(knownObj);
        if (known == null || viaId == null) return;
        long now = System.currentTimeMillis();
        int count = 0;
        for (Object o : known) {
            if (++count > MAX_KNOWN_IDS) break;
            if (!(o instanceof String)) continue;
            String pid = (String) o;
            if (pid.equals(id) || pid.equals(viaId) || pid.length() > 32) continue;
            if (neighbors.containsKey(pid)) continue;
            Long tomb = tombstones.get(pid);
            if (tomb != null && tomb > now) continue;
            String k = pid + "|" + viaId;
            Route r = routes.get(k);
            if (r != null) r.lastSeen = now;
            else {
                r = new Route();
                r.id = pid;
                r.via = viaId;
                r.lastSeen = now;
                routes.put(k, r);
            }
        }
    }

    private List<String> knownIdsLocked(String excludeVia) {
        long now = System.currentTimeMillis();
        Set<String> out = new LinkedHashSet<>();
        for (String nid : neighbors.keySet()) {
            Long tomb = tombstones.get(nid);
            if (tomb == null || tomb <= now) out.add(nid);
        }
        for (Route r : routes.values()) {
            if (r.via.equals(excludeVia)) continue;
            if (now - r.lastSeen > memberTimeoutMs) continue;
            Long tomb = tombstones.get(r.id);
            if (tomb != null && tomb > now) continue;
            out.add(r.id);
        }
        out.remove(id);
        if (excludeVia != null) out.remove(excludeVia);
        List<String> l = new ArrayList<>(out);
        return l.size() > MAX_KNOWN_IDS ? new ArrayList<>(l.subList(0, MAX_KNOWN_IDS)) : l;
    }

    private void handleHelloLocked(Map<String, Object> env, InetAddress address, int sourcePort) {
        String pid = MiniJson.str(env, "id", "");
        if (pid.isEmpty() || pid.equals(id)) return;
        if (!isAllowed(pid)) {
            incStat("dropped");
            return;
        }
        int listenPort = MiniJson.intVal(env, "port", sourcePort);
        if (listenPort <= 0 || listenPort > 65535) listenPort = sourcePort;
        addNeighborLocked(pid, address.getHostAddress(), listenPort);
        processKnownLocked(env.get("known"), pid);
        Map<String, Object> ack = base("hello_ack");
        ack.put("id", id);
        ack.put("port", boundPort);
        ack.put("known", knownIdsLocked(pid));
        ack.put("ts", System.currentTimeMillis());
        sendToLocked(address.getHostAddress(), listenPort, ack);
    }

    private void handleHelloAckLocked(Map<String, Object> env, InetAddress address, int sourcePort) {
        String pid = MiniJson.str(env, "id", "");
        if (pid.isEmpty() || pid.equals(id)) return;
        if (!isAllowed(pid)) {
            incStat("dropped");
            return;
        }
        int listenPort = MiniJson.intVal(env, "port", sourcePort);
        if (listenPort <= 0 || listenPort > 65535) listenPort = sourcePort;
        addNeighborLocked(pid, address.getHostAddress(), listenPort);
        processKnownLocked(env.get("known"), pid);
    }

    private void safePrune() {
        synchronized (lock) {
            if (!running) return;
            long now = System.currentTimeMillis();
            List<String> left = new ArrayList<>();
            for (Neighbor nb : new ArrayList<>(neighbors.values())) {
                if (now - nb.lastSeen > peerTimeoutMs) left.add(nb.id);
            }
            for (String pid : left) removeGoneLocked(pid, "timeout", true, ttl, 0, null);
            final long n = now;
            routes.values().removeIf(r -> n - r.lastSeen > memberTimeoutMs);
            seen.values().removeIf(exp -> exp <= n);
            tombstones.values().removeIf(exp -> exp <= n);
        }
    }

    /**
     * Remove a departed peer from local state, remember a short-lived tombstone so stale
     * gossip cannot resurrect it, optionally tell the whole mesh (flooded "leave").
     */
    private void removeGoneLocked(String gone, String reason, boolean announce, int leaveTtl, int leaveHops, String excludeId) {
        long now = System.currentTimeMillis();
        tombstones.put(gone, now + Math.max(memberTimeoutMs * 2, 8000));
        routes.values().removeIf(r -> r.id.equals(gone) || r.via.equals(gone));
        boolean wasNeighbor = neighbors.remove(gone) != null;
        if (wasNeighbor) listener.onPeerLeave(gone, reason);
        if (announce && running) {
            Map<String, Object> env = base("leave");
            String lmid = newMid();
            env.put("mid", lmid);
            env.put("src", id);
            env.put("gone", gone);
            env.put("ttl", leaveTtl);
            env.put("hops", leaveHops);
            env.put("ts", now);
            markSeenLocked(lmid);
            floodLocked(env, excludeId);
        }
    }

    private void onByeLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        String who = MiniJson.str(env, "id", nb.id);
        if (!who.equals(nb.id)) return;
        removeGoneLocked(nb.id, "bye", true, ttl, 0, null);
    }

    private void onLeaveLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        Object goneObj = env.get("gone");
        if (!(midObj instanceof String) || !(goneObj instanceof String)) return;
        String mid = (String) midObj;
        if (!isNewLocked(mid)) return;
        String gone = (String) goneObj;
        if (gone.equals(id) || gone.length() > 32) return;
        removeGoneLocked(gone, "leave", false, 0, 0, null);
        // do not re-emit peer:leave if it was not our direct neighbour
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    private Neighbor acceptFromNeighborLocked(InetAddress address, int port) {
        long now = System.currentTimeMillis();
        String host = address.getHostAddress();
        for (Neighbor nb : neighbors.values()) {
            if (nb.port == port && nb.host.equals(host) && now - nb.lastSeen <= peerTimeoutMs) {
                if (allowedIds != null && !allowedIds.contains(nb.id)) {
                    incStat("dropped");
                    return null;
                }
                nb.lastSeen = now;
                return nb;
            }
        }
        incStat("dropped");
        return null;
    }

    // ------------------------------------------------------------------ packet I/O

    private void receiveLoop(DatagramSocket s) {
        byte[] buf = new byte[65535];
        while (running && !s.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                s.receive(p);
                synchronized (lock) {
                    if (running) onPacketLocked(buf, p.getLength(), p.getAddress(), p.getPort());
                }
            } catch (SocketException se) {
                if (!running) break;
            } catch (Exception e) {
                if (running) warn("rx: " + e.getMessage());
            }
        }
    }

    private void onPacketLocked(byte[] data, int len, InetAddress address, int port) {
        incStat("rx");
        Map<String, Object> env = MeshCrypto.open(key, data, len);
        if (env == null) {
            incStat("dropped");
            return;
        }
        if (MiniJson.intVal(env, "v", -1) != PROTOCOL_VERSION || !roomTag.equals(env.get("roomTag"))) {
            incStat("dropped");
            return;
        }
        incStat("decoded");
        String type = MiniJson.str(env, "t", "");
        switch (type) {
            case "hello":
                handleHelloLocked(env, address, port);
                break;
            case "hello_ack":
                handleHelloAckLocked(env, address, port);
                break;
            case "data":
                onDataLocked(env, address, port);
                break;
            case "route":
                onRouteLocked(env, address, port);
                break;
            case "ack":
                onAckLocked(env, address, port);
                break;
            case "sync_req":
                onSyncReqLocked(env, address, port);
                break;
            case "sync_resp":
                onSyncRespLocked(env, address, port);
                break;
            case "bye":
                onByeLocked(env, address, port);
                break;
            case "leave":
                onLeaveLocked(env, address, port);
                break;
            default:
                incStat("dropped");
        }
    }

    private void sendToLocked(String host, int port, Map<String, Object> env) {
        DatagramSocket s = socket;
        if (s == null || !running) return;
        try {
            byte[] buf = MeshCrypto.seal(key, env);
            if (buf.length > cfg.maxPacketBytes) {
                warn("packet too large for UDP datagram: " + buf.length + " bytes");
                return;
            }
            s.send(new DatagramPacket(buf, buf.length, InetAddress.getByName(host), port));
            incStat("tx");
        } catch (Exception e) {
            warn("tx: " + e.getMessage());
        }
    }

    private void floodLocked(Map<String, Object> env, String excludeId) {
        long now = System.currentTimeMillis();
        for (Neighbor nb : neighbors.values()) {
            if (excludeId != null && nb.id.equals(excludeId)) continue;
            if (now - nb.lastSeen > peerTimeoutMs) continue;
            sendToLocked(nb.host, nb.port, env);
        }
    }

    private Map<String, Object> copyWithHop(Map<String, Object> env, String mid) {
        Map<String, Object> copy = new LinkedHashMap<>(env);
        int t = MiniJson.intVal(env, "ttl", 0);
        copy.put("ttl", t - 1);
        copy.put("hops", MiniJson.intVal(env, "hops", 0) + 1);
        return copy;
    }

    // ------------------------------------------------------------------ handlers

    private void onDataLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        Object topicObj = env.get("topic");
        if (!(midObj instanceof String) || !(topicObj instanceof String)) return;
        String mid = (String) midObj;
        String topic = (String) topicObj;
        if (!isNewLocked(mid)) return;
        if ("__state".equals(topic)) mergeStateLocked(env.get("payload"));
        int hops = MiniJson.intVal(env, "hops", 0);
        listener.onData(topic, env.get("payload"), MiniJson.str(env, "src", ""), hops);
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    private void onRouteLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        Object dstObj = env.get("dst");
        if (!(midObj instanceof String) || !(dstObj instanceof String)) return;
        String mid = (String) midObj;
        if (!isNewLocked(mid)) return;
        if (id.equals(dstObj)) {
            incStat("delivered");
            listener.onMessage(MiniJson.str(env, "topic", ""), env.get("payload"), MiniJson.str(env, "src", ""), MiniJson.intVal(env, "hops", 0));
            sendAckLocked(env, mid);
            return;
        }
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    private void sendAckLocked(Map<String, Object> routeEnv, String routeMid) {
        Map<String, Object> ack = base("ack");
        String ackMid = newMid();
        ack.put("mid", ackMid);
        ack.put("src", id);
        ack.put("dst", routeEnv.get("src"));
        ack.put("ref", routeMid);
        ack.put("ttl", ttl);
        ack.put("hops", 0);
        ack.put("ts", System.currentTimeMillis());
        markSeenLocked(ackMid);
        String src = MiniJson.str(routeEnv, "src", "");
        Neighbor direct = neighbors.get(src);
        if (direct != null && System.currentTimeMillis() - direct.lastSeen <= peerTimeoutMs) {
            sendToLocked(direct.host, direct.port, ack);
        } else {
            floodLocked(ack, null);
        }
    }

    private void onAckLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        Object refObj = env.get("ref");
        if (!(midObj instanceof String) || !(refObj instanceof String)) return;
        String mid = (String) midObj;
        if (!isNewLocked(mid)) return;
        if (id.equals(env.get("dst"))) {
            PendingAck pending = acks.remove((String) refObj);
            if (pending != null && pending.timer != null) pending.timer.cancel(false);
            listener.onDelivered((String) refObj, MiniJson.str(env, "src", ""));
            return;
        }
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    private void onSyncReqLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        if (!(midObj instanceof String)) return;
        String mid = (String) midObj;
        if (!isNewLocked(mid)) return;
        Map<String, Object> digest = MiniJson.obj(env.get("digest"));
        List<Object> missing = new ArrayList<>();
        for (Map.Entry<String, Map<String, Object>> e : state.entrySet()) {
            String dv = digest == null ? null : MiniJson.str(digest, e.getKey(), null);
            if (!version(e.getValue()).equals(dv)) missing.add(e.getValue());
            if (missing.size() >= MAX_SYNC_ENTRIES) break;
        }
        Object srcObj = env.get("src");
        if (!missing.isEmpty() && srcObj instanceof String && !id.equals(srcObj)) {
            String src = (String) srcObj;
            Map<String, Object> resp = base("sync_resp");
            String rmid = newMid();
            resp.put("mid", rmid);
            resp.put("src", id);
            resp.put("dst", src);
            resp.put("entries", missing);
            resp.put("ttl", ttl);
            resp.put("hops", 0);
            resp.put("ts", System.currentTimeMillis());
            markSeenLocked(rmid);
            Neighbor direct = neighbors.get(src);
            if (direct != null && System.currentTimeMillis() - direct.lastSeen <= peerTimeoutMs) {
                sendToLocked(direct.host, direct.port, resp);
            } else {
                floodLocked(resp, null);
            }
        }
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    private void onSyncRespLocked(Map<String, Object> env, InetAddress address, int port) {
        Neighbor nb = acceptFromNeighborLocked(address, port);
        if (nb == null) return;
        Object midObj = env.get("mid");
        if (!(midObj instanceof String)) return;
        String mid = (String) midObj;
        if (!isNewLocked(mid)) return;
        if (id.equals(env.get("dst"))) {
            List<Object> entries = MiniJson.arr(env.get("entries"));
            if (entries != null) {
                int n = 0;
                for (Object entry : entries) {
                    if (n++ >= MAX_SYNC_ENTRIES) break;
                    mergeStateLocked(entry);
                }
            }
            return;
        }
        int t = MiniJson.intVal(env, "ttl", 0);
        if (t > 1) {
            incStat("relayed");
            floodLocked(copyWithHop(env, mid), nb.id);
        }
    }

    // ------------------------------------------------------------------ LWW CRDT

    private String version(Map<String, Object> entry) {
        return MiniJson.lng(entry, "clock", 0) + ":" + MiniJson.str(entry, "owner", "unknown");
    }

    private boolean newer(Map<String, Object> candidate, Map<String, Object> current) {
        if (current == null) return true;
        long cc = MiniJson.lng(candidate, "clock", 0);
        long cur = MiniJson.lng(current, "clock", 0);
        if (cc != cur) return cc > cur;
        return String.valueOf(candidate.get("owner")).compareTo(String.valueOf(current.get("owner"))) > 0;
    }

    private boolean mergeStateLocked(Object rawObj) {
        Map<String, Object> raw = MiniJson.obj(rawObj);
        if (raw == null) return false;
        Object keyObj = raw.get("key");
        if (!(keyObj instanceof String)) return false;
        String k = (String) keyObj;
        if (k.isEmpty() || k.length() > 128 || k.startsWith("__")) return false;
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("key", k);
        entry.put("value", raw.get("value"));
        entry.put("clock", MiniJson.lng(raw, "clock", 0));
        entry.put("owner", MiniJson.str(raw, "owner", "unknown"));
        entry.put("ts", raw.get("ts") instanceof Number ? ((Number) raw.get("ts")).longValue() : System.currentTimeMillis());
        Map<String, Object> current = state.get(k);
        if (!newer(entry, current)) return false;
        state.put(k, entry);
        long c = MiniJson.lng(entry, "clock", 0);
        if (c > lamport) lamport = c;
        return true;
    }

    private String requestSyncLocked() {
        if (!running) return null;
        Map<String, Object> digest = new LinkedHashMap<>();
        for (Map.Entry<String, Map<String, Object>> e : state.entrySet()) digest.put(e.getKey(), version(e.getValue()));
        Map<String, Object> env = base("sync_req");
        String mid = newMid();
        env.put("mid", mid);
        env.put("src", id);
        env.put("digest", digest);
        env.put("ttl", ttl);
        env.put("hops", 0);
        env.put("ts", System.currentTimeMillis());
        markSeenLocked(mid);
        floodLocked(env, null);
        return mid;
    }

    private String broadcastRawLocked(String topic, Object payload) {
        Map<String, Object> env = new LinkedHashMap<>();
        String mid = newMid();
        env.put("t", "data");
        env.put("v", PROTOCOL_VERSION);
        env.put("roomTag", roomTag);
        env.put("mid", mid);
        env.put("src", id);
        env.put("topic", topic);
        env.put("payload", payload);
        env.put("ttl", ttl);
        env.put("hops", 0);
        env.put("ts", System.currentTimeMillis());
        markSeenLocked(mid);
        if (running) floodLocked(env, null);
        return mid;
    }

    private int peerIdsLocked() {
        long now = System.currentTimeMillis();
        Set<String> ids = new HashSet<>();
        for (Neighbor nb : neighbors.values()) if (now - nb.lastSeen <= peerTimeoutMs) ids.add(nb.id);
        for (Route r : routes.values()) if (now - r.lastSeen <= memberTimeoutMs && !neighbors.containsKey(r.id)) ids.add(r.id);
        return ids.size();
    }
}
