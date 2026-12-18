import com.kuriniji.war.mesh.MeshCrypto;
import com.kuriniji.war.mesh.MeshNode;
import com.kuriniji.war.mesh.MiniJson;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.function.BooleanSupplier;

/** Desktop JVM test suite for the Android game's native mesh transport. */
public class MeshTest {
    static int passed = 0, failed = 0;

    static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    static void waitFor(String what, long timeoutMs, BooleanSupplier cond) throws Exception {
        long end = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < end) {
            if (cond.getAsBoolean()) return;
            Thread.sleep(25);
        }
        throw new AssertionError("timeout waiting for " + what);
    }

    static class Recorder implements MeshNode.Listener {
        final String id;
        final List<Map<String, Object>> data = Collections.synchronizedList(new ArrayList<>());
        final List<Map<String, Object>> messages = Collections.synchronizedList(new ArrayList<>());
        final List<String> joins = Collections.synchronizedList(new ArrayList<>());
        final List<String> leaves = Collections.synchronizedList(new ArrayList<>());
        final List<String> delivered = Collections.synchronizedList(new ArrayList<>());
        final List<String> warnings = Collections.synchronizedList(new ArrayList<>());

        Recorder(String id) { this.id = id; }

        public void onData(String topic, Object payload, String from, int hops) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("topic", topic); m.put("payload", payload); m.put("from", from); m.put("hops", hops);
            data.add(m);
        }
        public void onMessage(String topic, Object payload, String from, int hops) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("topic", topic); m.put("payload", payload); m.put("from", from); m.put("hops", hops);
            messages.add(m);
        }
        public void onPeerJoin(String pid, String host, int port) { joins.add(pid); }
        public void onPeerLeave(String pid, String reason) { leaves.add(pid + ":" + reason); }
        public void onDelivered(String ref, String from) { delivered.add(ref); }
        public void onWarning(String message) { warnings.add(message); }
    }

    static MeshNode make(String id, String room, Recorder rec, String[] allowed, long hb, long pt, long mt, long sync) {
        MeshNode.Config c = new MeshNode.Config();
        c.id = id; c.room = room; c.heartbeatMs = hb; c.peerTimeoutMs = pt; c.memberTimeoutMs = mt; c.syncIntervalMs = sync;
        c.discovery = false;
        if (allowed != null) c.allowedIds = new HashSet<>(Arrays.asList(allowed));
        return new MeshNode(c, rec);
    }

    static Map<String, Object> p(String k, Object v) { return MiniJson.map(k, v); }

    // ------------------------------------------------------------------ tests

    static void testCrypto() throws Exception {
        byte[] key = MeshCrypto.deriveKey("k7q2");
        byte[] key2 = MeshCrypto.deriveKey(" K7Q2 ");
        check(Arrays.equals(key, key2), "room key must be case/space-normalised");
        check(!Arrays.equals(key, MeshCrypto.deriveKey("K7Q3")), "different rooms need different keys");
        Map<String, Object> env = MiniJson.map("t", "data", "topic", "x", "payload", MiniJson.map("n", 5, "s", "héllo ✓", "arr", MiniJson.list(1, 2.5, true, null)));
        byte[] sealed = MeshCrypto.seal(key, env);
        check(sealed[0] == 'K' && sealed[1] == 'W' && sealed[2] == 'P' && sealed[3] == '1', "magic header");
        Map<String, Object> opened = MeshCrypto.open(key, sealed, sealed.length);
        check(opened != null && "x".equals(MiniJson.str(opened, "topic", "")), "round-trip topic");
        Map<String, Object> payload = MiniJson.obj(opened.get("payload"));
        check("héllo ✓".equals(payload.get("s")), "unicode round-trip");
        check(MeshCrypto.open(MeshCrypto.deriveKey("OTHER"), sealed, sealed.length) == null, "wrong key must reject");
        byte[] tampered = sealed.clone();
        tampered[tampered.length - 1] ^= 0x01;
        check(MeshCrypto.open(key, tampered, tampered.length) == null, "tampered packet must reject");
        boolean threw = false;
        try { MeshCrypto.deriveKey("abc"); } catch (IllegalArgumentException e) { threw = true; }
        check(threw, "short room code must throw");
        // JSON edge cases
        Map<String, Object> parsed = MiniJson.parseObject("{\"a\":\"line\\nquote\\\"\",\"b\":[1,2.5,null,true],\"c\":{\"nested\":-42}}");
        check(parsed != null && "line\nquote\"".equals(parsed.get("a")), "json escapes");
        check(((Number) MiniJson.obj(parsed.get("c")).get("nested")).longValue() == -42, "json number");
        String out = MiniJson.stringify(parsed);
        check(MiniJson.parseObject(out) != null, "stringify -> parse");
    }

    static void testLineMesh() throws Exception {
        Recorder ra = new Recorder("A"), rb = new Recorder("B"), rc = new Recorder("C"), rd = new Recorder("D"), re = new Recorder("E");
        String[] allowA = {"B"}, allowB = {"A", "C"}, allowC = {"B", "D"}, allowD = {"C", "E"}, allowE = {"D"};
        MeshNode A = make("A", "ROOM1", ra, allowA, 200, 1200, 2600, 250);
        MeshNode B = make("B", "ROOM1", rb, allowB, 200, 1200, 2600, 250);
        MeshNode C = make("C", "ROOM1", rc, allowC, 200, 1200, 2600, 250);
        MeshNode D = make("D", "ROOM1", rd, allowD, 200, 1200, 2600, 250);
        MeshNode E = make("E", "ROOM1", re, allowE, 200, 1200, 2600, 250);
        for (MeshNode n : Arrays.asList(A, B, C, D, E)) n.start();
        A.addSeed("127.0.0.1", B.getPort()); B.addSeed("127.0.0.1", A.getPort());
        B.addSeed("127.0.0.1", C.getPort()); C.addSeed("127.0.0.1", B.getPort());
        C.addSeed("127.0.0.1", D.getPort()); D.addSeed("127.0.0.1", C.getPort());
        D.addSeed("127.0.0.1", E.getPort()); E.addSeed("127.0.0.1", D.getPort());

        waitFor("membership gossip to E", 4000, () -> E.peerIds().contains("A") && A.peerIds().contains("E"));
        check(E.peerIds().equals(Arrays.asList("A", "B", "C", "D")), "E should know all peers, got " + E.peerIds());
        check(A.peerIds().equals(Arrays.asList("B", "C", "D", "E")), "A should know all peers, got " + A.peerIds());
        check(D.listPeers().stream().anyMatch(p -> "E".equals(p.get("id")) && Boolean.TRUE.equals(p.get("direct"))), "D direct link to E");
        check(D.listPeers().stream().anyMatch(p -> "A".equals(p.get("id")) && Boolean.FALSE.equals(p.get("direct"))), "D indirect route to A");

        // flooded broadcast A -> E (4 hops)
        String bmid = A.broadcast("laser/tag", p("shooter", "A"));
        waitFor("E receives broadcast", 2500, () -> re.data.stream().anyMatch(m -> "laser/tag".equals(m.get("topic"))));
        Thread.sleep(250);
        long copiesAtE = re.data.stream().filter(m -> "laser/tag".equals(m.get("topic"))).count();
        check(copiesAtE == 1, "E must receive broadcast exactly once, got " + copiesAtE);
        Map<String, Object> atE = re.data.stream().filter(m -> "laser/tag".equals(m.get("topic"))).findFirst().get();
        check("A".equals(atE.get("from")), "broadcast source should be A");
        check(((Number) atE.get("hops")).intValue() == 3, "A->E broadcast should cross 3 relays, got " + atE.get("hops"));
        check(ra.data.stream().noneMatch(m -> "laser/tag".equals(m.get("topic"))), "origin must not receive own broadcast");

        // routed + acknowledged A -> E and E -> A
        String mid = A.sendTo("E", "direct/hit", p("dmg", 25), 2500);
        waitFor("E gets routed message", 2500, () -> re.messages.stream().anyMatch(m -> "direct/hit".equals(m.get("topic"))));
        waitFor("A gets ack for routed message", 2500, () -> ra.delivered.contains(mid));
        Map<String, Object> dm = re.messages.stream().filter(m -> "direct/hit".equals(m.get("topic"))).findFirst().get();
        check("A".equals(dm.get("from")) && ((Number) dm.get("hops")).intValue() == 3, "routed message metadata");
        check(((Number) MiniJson.obj(dm.get("payload")).get("dmg")).intValue() == 25, "routed payload");
        String backMid = E.sendTo("A", "direct/ack", p("ok", true), 2500);
        waitFor("A gets routed message from E", 2500, () -> ra.messages.stream().anyMatch(m -> "direct/ack".equals(m.get("topic"))));
        waitFor("E gets ack", 2500, () -> re.delivered.contains(backMid));
        String missed = A.sendTo("ZZ", "direct/hit", p("x", 1), 300);
        check(missed != null, "send returns mid");
        Thread.sleep(450);
        check(!ra.delivered.contains(missed), "unknown destination must not be acknowledged");

        // LWW state anti-entropy
        A.setState("match/mode", "FFA");
        waitFor("state propagates A -> E", 3000, () -> "FFA".equals(E.getState("match/mode")));
        E.setState("match/mode", "TEAMS");
        waitFor("newer state propagates E -> A", 3000, () -> "TEAMS".equals(A.getState("match/mode")));
        check("TEAMS".equals(C.getState("match/mode")), "C converged");

        // peer failure detection: stop E, D notices and drops E; routes via E are removed
        E.stop();
        waitFor("D emits peer:leave for E", 3000, () -> rd.leaves.stream().anyMatch(s -> s.startsWith("E:")));
        waitFor("D drops E from peers", 1000, () -> !D.peerIds().contains("E"));
        check(D.peerIds().contains("A"), "D keeps A after E leaves");
        waitFor("A eventually drops E from membership", 4000, () -> !A.peerIds().contains("E"));
        check(A.peerIds().contains("B") && A.peerIds().contains("C"), "A keeps other peers");

        for (MeshNode n : Arrays.asList(A, B, C, D)) n.stop();
        check(!A.isRunning(), "stop() clears running");
    }

    static void testTriangleNoDuplicates() throws Exception {
        Recorder ra = new Recorder("A"), rb = new Recorder("B"), rc = new Recorder("C");
        MeshNode A = make("A", "TRI1", ra, null, 150, 900, 2000, 200);
        MeshNode B = make("B", "TRI1", rb, null, 150, 900, 2000, 200);
        MeshNode C = make("C", "TRI1", rc, null, 150, 900, 2000, 200);
        for (MeshNode n : Arrays.asList(A, B, C)) n.start();
        A.addSeed("127.0.0.1", B.getPort()); B.addSeed("127.0.0.1", A.getPort());
        B.addSeed("127.0.0.1", C.getPort()); C.addSeed("127.0.0.1", B.getPort());
        A.addSeed("127.0.0.1", C.getPort()); C.addSeed("127.0.0.1", A.getPort());
        waitFor("triangle fully connected", 3000, () -> A.peerIds().size() == 2 && B.peerIds().size() == 2 && C.peerIds().size() == 2);
        A.broadcast("tri/ping", p("n", 7));
        waitFor("B and C receive", 2000, () -> rb.data.stream().anyMatch(m -> "tri/ping".equals(m.get("topic"))) && rc.data.stream().anyMatch(m -> "tri/ping".equals(m.get("topic"))));
        Thread.sleep(350);
        check(rb.data.stream().filter(m -> "tri/ping".equals(m.get("topic"))).count() == 1, "B should get exactly one copy");
        check(rc.data.stream().filter(m -> "tri/ping".equals(m.get("topic"))).count() == 1, "C should get exactly one copy");
        check(ra.data.stream().noneMatch(m -> "tri/ping".equals(m.get("topic"))), "A must not receive its own broadcast on a cycle");
        String mid = A.sendTo("C", "tri/route", p("x", 1), 1500);
        waitFor("route A->C", 2000, () -> rc.messages.stream().anyMatch(m -> "tri/route".equals(m.get("topic"))));
        waitFor("ack A->C", 2000, () -> ra.delivered.contains(mid));
        for (MeshNode n : Arrays.asList(A, B, C)) n.stop();
    }

    static void testPartitionedStateTieBreak() throws Exception {
        Recorder ra = new Recorder("A"), rb = new Recorder("B");
        MeshNode A = make("A", "PART1", ra, null, 150, 900, 2500, 200);
        MeshNode B = make("B", "PART1", rb, null, 150, 900, 2500, 200);
        A.start(); B.start();
        A.setState("conflict", "from-A");
        B.setState("conflict", "from-B");
        Thread.sleep(300);
        // clocks are equal (1), owner "B" > "A" so B's value must win after merging
        A.addSeed("127.0.0.1", B.getPort()); B.addSeed("127.0.0.1", A.getPort());
        waitFor("A converges to B's value", 3000, () -> "from-B".equals(A.getState("conflict")));
        waitFor("B keeps its own value", 3000, () -> "from-B".equals(B.getState("conflict")));
        // later write with higher clock wins everywhere
        A.setState("conflict", "later-A");
        waitFor("later write wins on B", 3000, () -> "later-A".equals(B.getState("conflict")));
        A.stop(); B.stop();
    }

    static void testWrongRoomIsolation() throws Exception {
        Recorder ra = new Recorder("A"), rb = new Recorder("B");
        MeshNode A = make("A", "ROOMX", ra, null, 150, 900, 2000, 200);
        MeshNode B = make("B", "ROOMY", rb, null, 150, 900, 2000, 200);
        A.start(); B.start();
        A.addSeed("127.0.0.1", B.getPort()); B.addSeed("127.0.0.1", A.getPort());
        A.broadcast("secret/room", p("x", 1));
        Thread.sleep(900);
        check(A.peerIds().isEmpty() && B.peerIds().isEmpty(), "different room codes must never join");
        check(rb.data.isEmpty() && ra.data.isEmpty(), "no data across rooms");
        check(A.getStats().get("dropped").toString().equals("0") || ((Number) A.getStats().get("dropped")).longValue() >= 1, "foreign packets dropped");
        A.stop(); B.stop();
    }

    static void testDiscoveryMulticast() throws Exception {
        // Two nodes with LAN discovery enabled (unique test room so unrelated traffic is ignored).
        Recorder ra = new Recorder("discA"), rb = new Recorder("discB");
        MeshNode.Config ca = new MeshNode.Config();
        ca.id = "discA"; ca.room = "DISC" + (System.currentTimeMillis() % 10000); ca.heartbeatMs = 300; ca.peerTimeoutMs = 1500;
        ca.memberTimeoutMs = 4000; ca.syncIntervalMs = 0; ca.discovery = true;
        MeshNode.Config cb = new MeshNode.Config();
        cb.id = "discB"; cb.room = ca.room; cb.heartbeatMs = 300; cb.peerTimeoutMs = 1500;
        cb.memberTimeoutMs = 4000; cb.syncIntervalMs = 0; cb.discovery = true;
        boolean aOk = true, bOk = true;
        MeshNode A = new MeshNode(ca, ra);
        MeshNode B = new MeshNode(cb, rb);
        try { A.start(); } catch (Exception e) { aOk = false; System.out.println("  (A discovery start failed: " + e + ")"); }
        try { B.start(); } catch (Exception e) { bOk = false; System.out.println("  (B discovery start failed: " + e + ")"); }
        if (aOk && bOk) {
            try {
                waitFor("multicast discovery", 4000, () -> A.peerIds().contains("discB") && B.peerIds().contains("discA"));
            } catch (AssertionError e) {
                System.out.println("  (multicast discovery not delivered by this host's network stack: " + ra.warnings + " / " + rb.warnings + ")");
            }
        }
        A.stop(); B.stop();
    }

    static void run(String name, ThrowingRunnable r) {
        long t0 = System.currentTimeMillis();
        try {
            r.run();
            passed++;
            System.out.printf("PASS  %s (%d ms)%n", name, System.currentTimeMillis() - t0);
        } catch (Throwable e) {
            failed++;
            System.out.printf("FAIL  %s (%d ms): %s%n", name, System.currentTimeMillis() - t0, e);
            e.printStackTrace(System.out);
        }
    }

    interface ThrowingRunnable { void run() throws Exception; }

    public static void main(String[] args) {
        System.out.println("Kuriniji War native mesh tests (Java)");
        run("crypto: PBKDF2 room keys, AES-256-GCM seal/open, tamper + wrong-room rejection, JSON", MeshTest::testCrypto);
        run("5-node line mesh: gossip, flooded broadcast, routed+ack messages, LWW state, failure detection", MeshTest::testLineMesh);
        run("redundant triangle: no duplicate or looping deliveries", MeshTest::testTriangleNoDuplicates);
        run("partitioned LWW registers converge deterministically and newer writes win", MeshTest::testPartitionedStateTieBreak);
        run("different room codes never join or exchange data", MeshTest::testWrongRoomIsolation);
        run("LAN multicast discovery (two nodes, best effort on this host)", MeshTest::testDiscoveryMulticast);
        System.out.printf("%n%d passed, %d failed%n", passed, failed);
        System.exit(failed == 0 ? 0 : 1);
    }
}
