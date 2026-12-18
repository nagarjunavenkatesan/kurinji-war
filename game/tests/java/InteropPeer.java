import com.kuriniji.war.mesh.MeshNode;
import com.kuriniji.war.mesh.MiniJson;

import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Small Java peer used by tests/interop.test.js to prove that the native Java mesh
 * (used inside the Android game) and the Node.js reference mesh interoperate on the wire.
 * Usage: java -cp <classes> InteropPeer <room> <id>
 */
public class InteropPeer {
    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8");
        System.setOut(out);
        System.setErr(new PrintStream(new FileOutputStream(FileDescriptor.err), true, "UTF-8"));
        String room = args.length > 0 ? args[0] : "INTEROP";
        String id = args.length > 1 ? args[1] : "javaA";

        MeshNode.Config cfg = new MeshNode.Config();
        cfg.id = id;
        cfg.room = room;
        cfg.heartbeatMs = 200;
        cfg.peerTimeoutMs = 1200;
        cfg.memberTimeoutMs = 4000;
        cfg.syncIntervalMs = 250;
        cfg.discovery = false;

        final MeshNode[] holder = new MeshNode[1];
        MeshNode node = new MeshNode(cfg, new MeshNode.Listener() {
            public void onData(String topic, Object payload, String from, int hops) {
                if ("interop/hello".equals(topic)) {
                    Map<String, Object> reply = MiniJson.map("from", "java", "echo", payload);
                    holder[0].broadcast("interop/reply", reply);
                    System.out.println("REPLIED " + MiniJson.stringify(payload));
                } else if ("interop/set".equals(topic)) {
                    Map<String, Object> p = MiniJson.obj(payload);
                    if (p != null && p.get("key") instanceof String) holder[0].setState((String) p.get("key"), p.get("value"));
                }
            }

            public void onMessage(String topic, Object payload, String from, int hops) {
                if ("interop/dm".equals(topic)) {
                    holder[0].sendTo(from, "interop/dm_reply", MiniJson.map("from", "java", "got", payload), 1500);
                    System.out.println("DM " + MiniJson.stringify(payload));
                }
            }

            public void onPeerJoin(String pid, String host, int port) {
                System.out.println("JOIN " + pid);
            }

            public void onPeerLeave(String pid, String reason) {
                System.out.println("LEAVE " + pid + " " + reason);
            }
        });

        holder[0] = node;
        node.start();
        node.setState("interop/jkey", "from-java");
        System.out.println("PORT " + node.getPort());

        long end = System.currentTimeMillis() + 20000;
        boolean printed = false;
        while (System.currentTimeMillis() < end && System.in.available() == 0) {
            Object v = node.getState("interop/nkey");
            if (v != null && !printed) {
                System.out.println("STATE interop/nkey " + v);
                printed = true;
            }
            Thread.sleep(80);
        }
        node.stop();
        System.out.println("BYE");
        System.exit(0);
    }
}
