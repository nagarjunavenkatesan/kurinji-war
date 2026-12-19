package com.kuriniji.war;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;

import com.kuriniji.war.mesh.MeshCrypto;
import com.kuriniji.war.mesh.MeshNode;
import com.kuriniji.war.mesh.MiniJson;
import com.kuriniji.war.mesh.NearbyService;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * JavaScript bridge for the Kuriniji War WebView game.
 *
 * JS polls poll() about 25 times per second to drain queued mesh / nearby / location
 * events. Everything heavy (UDP mesh, multicast discovery, GPS one-shots) lives in
 * native Java threads; the WebView only handles UI, rendering and game logic.
 */
public final class KurinijiBridge {
    public static final int REQ_LOCATION = 4211;
    public static final int REQ_CAMERA = 4212;
    private static final int MAX_EVENTS_PER_POLL = 200;

    private final MainActivity activity;
    private final ConcurrentLinkedQueue<String> events = new ConcurrentLinkedQueue<>();
    private final LocationProvider locProvider;
    private volatile MeshNode mesh;
    private volatile NearbyService nearby;
    private volatile String nearbySelfId = "";
    private volatile Map<String, Object> lastLocation = null;
    private WifiManager.MulticastLock multicastLock;

    public KurinijiBridge(MainActivity activity) {
        this.activity = activity;
        this.locProvider = new LocationProvider(activity);
        // Warm up PBKDF2 discovery key in background so opening Home / scanning is instant.
        Thread warm = new Thread(() -> {
            try { MeshCrypto.discoveryKey(); } catch (Exception ignored) {}
        }, "kw-crypto-warm");
        warm.setDaemon(true);
        warm.start();
    }

    private synchronized void acquireMulticastLock() {
        try {
            if (multicastLock == null) {
                WifiManager wm = (WifiManager) activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    multicastLock = wm.createMulticastLock("kurinji-war-mesh");
                    multicastLock.setReferenceCounted(false);
                }
            }
            if (multicastLock != null && !multicastLock.isHeld()) {
                multicastLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private synchronized void releaseMulticastLock() {
        try {
            if (multicastLock != null && multicastLock.isHeld()) {
                multicastLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public String getLocalIp() {
        return NearbyService.getLocalIpv4();
    }

    // ------------------------------------------------------------------ events

    private void emit(String type, Map<String, Object> data) {
        if (events.size() > 1500) return; // safety valve: drop if JS is not polling
        Map<String, Object> evt = new LinkedHashMap<>();
        evt.put("type", type);
        if (data != null) evt.putAll(data);
        events.add(MiniJson.stringify(evt));
    }

    /** Drains queued native events as a JSON array. Called from JS. */
    @JavascriptInterface
    public String poll() {
        List<Object> out = new ArrayList<>();
        String raw;
        int n = 0;
        while (n < MAX_EVENTS_PER_POLL && (raw = events.poll()) != null) {
            Object parsed = MiniJson.parse(raw);
            if (parsed != null) out.add(parsed);
            n++;
        }
        return MiniJson.stringify(out);
    }

    // ------------------------------------------------------------------ device

    @JavascriptInterface
    public String getDeviceInfo() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("platform", "android");
        m.put("sdk", Build.VERSION.SDK_INT);
        m.put("model", Build.MANUFACTURER + " " + Build.MODEL);
        m.put("app", "1.0.0");
        return MiniJson.stringify(m);
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            int dur = Math.max(1, Math.min(500, ms));
            Vibrator v = (Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 26) {
                v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                v.vibrate(dur);
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void keepScreenOn(final boolean on) {
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    // ------------------------------------------------------------------ camera & location

    @JavascriptInterface
    public boolean hasCameraPermission() {
        if (Build.VERSION.SDK_INT < 23) return true;
        return ((android.content.Context) activity).checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public boolean requestCameraPermission() {
        if (hasCameraPermission()) {
            Map<String, Object> evt = new LinkedHashMap<>();
            evt.put("granted", true);
            emit("camera_permission", evt);
            return true;
        }
        activity.runOnUiThread(() -> activity.requestPermissions(
                new String[]{Manifest.permission.CAMERA},
                REQ_CAMERA));
        return false;
    }

    @JavascriptInterface
    public boolean hasLocationPermission() {
        return locProvider.hasPermission();
    }

    @JavascriptInterface
    public boolean requestLocationPermission() {
        if (locProvider.hasPermission()) {
            Map<String, Object> evt = new LinkedHashMap<>();
            evt.put("granted", true);
            emit("location_permission", evt);
            return true;
        }
        activity.runOnUiThread(() -> activity.requestPermissions(
                new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                REQ_LOCATION));
        return false;
    }

    void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_CAMERA) {
            boolean granted = false;
            for (int i = 0; i < grantResults.length; i++) {
                if (grantResults[i] == PackageManager.PERMISSION_GRANTED) {
                    if (i < permissions.length && Manifest.permission.CAMERA.equals(permissions[i])) {
                        granted = true;
                    }
                }
            }
            Map<String, Object> evt = new LinkedHashMap<>();
            evt.put("granted", granted);
            emit("camera_permission", evt);
            return;
        }
        if (requestCode != REQ_LOCATION) return;
        boolean granted = false;
        for (int i = 0; i < grantResults.length; i++) {
            if (grantResults[i] == PackageManager.PERMISSION_GRANTED) {
                if (i < permissions.length && (Manifest.permission.ACCESS_FINE_LOCATION.equals(permissions[i])
                        || Manifest.permission.ACCESS_COARSE_LOCATION.equals(permissions[i]))) {
                    granted = true;
                }
            }
        }
        Map<String, Object> evt = new LinkedHashMap<>();
        evt.put("granted", granted);
        emit("location_permission", evt);
        if (granted) requestLocationUpdate();
    }

    /** Returns the cached fix immediately and kicks off a fresh one-shot update if possible. */
    @JavascriptInterface
    public String getLocation() {
        Map<String, Object> cached = locProvider.getCached();
        if (Boolean.TRUE.equals(cached.get("ok")) && !Boolean.TRUE.equals(cached.get("stale"))) {
            lastLocation = cached;
            return MiniJson.stringify(cached);
        }
        requestLocationUpdate();
        return MiniJson.stringify(cached);
    }

    private void requestLocationUpdate() {
        locProvider.requestSingle(info -> {
            Map<String, Object> evt = new LinkedHashMap<>(info);
            if (Boolean.TRUE.equals(info.get("ok"))) {
                lastLocation = info;
                evt.remove("ok");
                emit("location_update", evt);
            } else {
                emit("location_problem", evt);
            }
        });
    }

    // ------------------------------------------------------------------ nearby discovery

    @JavascriptInterface
    public synchronized String startNearby(String selfId) {
        acquireMulticastLock();
        String sid = (selfId == null || selfId.isEmpty()) ? "p" + MeshCrypto.randomHex(5) : selfId;
        if (nearby != null && nearby.isRunning() && sid.equals(nearbySelfId)) {
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("ok", true);
            res.put("running", true);
            return MiniJson.stringify(res);
        }
        if (nearby != null) {
            nearby.stop();
            nearby = null;
        }
        nearbySelfId = sid;
        NearbyService svc = new NearbyService(sid, msg -> {
            Map<String, Object> evt = new LinkedHashMap<>();
            evt.put("message", msg);
            emit("nearby_warning", evt);
        });
        nearby = svc;
        svc.start();
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("ok", svc.isRunning());
        res.put("running", svc.isRunning());
        return MiniJson.stringify(res);
    }

    @JavascriptInterface
    public synchronized void stopNearby() {
        if (nearby != null) {
            nearby.stop();
            nearby = null;
        }
    }

    @JavascriptInterface
    public boolean updatePresence(String json) {
        NearbyService svc = nearby;
        if (svc == null) return false;
        Map<String, Object> p = MiniJson.parseObject(json);
        svc.setPresence(p);
        svc.advertiseNow();
        return true;
    }

    @JavascriptInterface
    public String getNearbyPeers() {
        NearbyService svc = nearby;
        if (svc == null) return "[]";
        return svc.listPeersJson();
    }

    // ------------------------------------------------------------------ mesh room

    @JavascriptInterface
    public synchronized String joinRoom(String room, String id) {
        try {
            acquireMulticastLock();
            leaveRoomInternal();
            MeshNode.Config cfg = new MeshNode.Config();
            cfg.id = id;
            cfg.room = room;
            cfg.port = 0; // ephemeral UDP port; peers learn it from discovery hellos / nearby beacons
            cfg.discovery = true; // direct multicast + subnet broadcast room discovery (fixes join by pasted code!)
            cfg.heartbeatMs = 1000;
            cfg.peerTimeoutMs = 10000;
            cfg.memberTimeoutMs = 30000;
            cfg.syncIntervalMs = 0;
            cfg.ttl = 8;
            MeshNode node = new MeshNode(cfg, new MeshNode.Listener() {
                @Override
                public void onData(String topic, Object payload, String from, int hops) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("topic", topic);
                    evt.put("payload", payload);
                    evt.put("from", from);
                    evt.put("hops", hops);
                    emit("mesh_data", evt);
                }

                @Override
                public void onMessage(String topic, Object payload, String from, int hops) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("topic", topic);
                    evt.put("payload", payload);
                    evt.put("from", from);
                    evt.put("hops", hops);
                    emit("mesh_message", evt);
                }

                @Override
                public void onPeerJoin(String pid, String host, int port) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("id", pid);
                    evt.put("host", host);
                    evt.put("port", port);
                    emit("mesh_peer_join", evt);
                }

                @Override
                public void onPeerLeave(String pid, String reason) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("id", pid);
                    evt.put("reason", reason);
                    emit("mesh_peer_leave", evt);
                }

                @Override
                public void onDelivered(String ref, String from) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("ref", ref);
                    evt.put("from", from);
                    emit("mesh_delivered", evt);
                }

                @Override
                public void onWarning(String message) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("message", message);
                    emit("mesh_warning", evt);
                }

                @Override
                public void onListening(int port) {
                    Map<String, Object> evt = new LinkedHashMap<>();
                    evt.put("port", port);
                    emit("mesh_listening", evt);
                }
            });
            mesh = node;
            node.start();
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("ok", true);
            res.put("port", node.getPort());
            res.put("localIp", NearbyService.getLocalIpv4());
            return MiniJson.stringify(res);
        } catch (Exception e) {
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("ok", false);
            res.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
            return MiniJson.stringify(res);
        }
    }

    @JavascriptInterface
    public synchronized boolean addSeed(String host, int port) {
        MeshNode node = mesh;
        if (node == null) return false;
        try {
            node.addSeed(host == null || host.isEmpty() ? "127.0.0.1" : host, port);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String broadcast(String topic, String payloadJson) {
        MeshNode node = mesh;
        if (node == null) return "";
        try {
            Object payload = MiniJson.parse(payloadJson);
            String mid = node.broadcast(topic, payload);
            return mid == null ? "" : mid;
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public String sendTo(String dstId, String topic, String payloadJson) {
        MeshNode node = mesh;
        if (node == null) return "";
        try {
            Object payload = MiniJson.parse(payloadJson);
            String mid = node.sendTo(dstId, topic, payload, 4000);
            return mid == null ? "" : mid;
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public synchronized void leaveRoom() {
        leaveRoomInternal();
    }

    private void leaveRoomInternal() {
        MeshNode node = mesh;
        mesh = null;
        if (node != null) {
            try {
                node.stop();
            } catch (Exception ignored) {
            }
        }
    }

    @JavascriptInterface
    public String getRoomInfo() {
        MeshNode node = mesh;
        Map<String, Object> res = new LinkedHashMap<>();
        if (node == null) {
            res.put("running", false);
            return MiniJson.stringify(res);
        }
        res.put("running", node.isRunning());
        res.put("id", node.getId());
        res.put("room", node.getRoom());
        res.put("port", node.getPort());
        res.put("localIp", NearbyService.getLocalIpv4());
        res.put("peers", node.listPeers());
        res.put("stats", node.getStats());
        return MiniJson.stringify(res);
    }

    void shutdown() {
        synchronized (this) {
            leaveRoomInternal();
            if (nearby != null) {
                nearby.stop();
                nearby = null;
            }
            releaseMulticastLock();
        }
    }
}
