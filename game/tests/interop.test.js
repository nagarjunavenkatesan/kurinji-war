'use strict';

/**
 * Cross-language wire-compatibility test: Node.js reference mesh (p2p-mesh/mesh.js)
 * <-> Java MeshNode used by the Android game. Verifies that both implementations derive
 * the same room key (PBKDF2), speak the same AES-256-GCM envelope format, gossip
 * membership, flood broadcasts, route+ack messages and sync LWW state.
 *
 * Run after compiling the Java classes into JC_DIR (see tests/run-all.ps1).
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');
const { MeshNode } = require('../../p2p-mesh/mesh.js');

const JAVA = process.env.JAVA_EXE || 'C:\\Users\\HP\\.jdks\\jbr-21.0.11\\bin\\java.exe';
const JC_DIR = process.env.JC_DIR || path.join(process.env.LOCALAPPDATA || process.env.TEMP, 'Temp', 'opencode', 'lw', 'jclasses');
const ROOM = 'IX' + Math.floor(1000 + Math.random() * 8999);

function waitFor(cond, timeoutMs, what) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const t = setInterval(() => {
      if (cond()) {
        clearInterval(t);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(t);
        reject(new Error('timeout waiting for ' + what));
      }
    }, 30);
  });
}

(async () => {
  if (!fs.existsSync(JC_DIR)) throw new Error('Java classes dir missing: ' + JC_DIR);
  const child = spawn(JAVA, ['-cp', JC_DIR, 'InteropPeer', ROOM, 'javaA'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let javaPort = null;
  const lines = [];
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    lines.push(line);
    const m = /^PORT (\d+)$/.exec(line);
    if (m) javaPort = Number(m[1]);
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  try {
    await waitFor(() => javaPort !== null, 8000, 'Java peer port');

    const node = new MeshNode({
      id: 'nodeA', room: ROOM, host: '127.0.0.1', port: 0,
      heartbeatMs: 200, peerTimeoutMs: 1200, memberTimeoutMs: 4000, syncIntervalMs: 250,
    });
    const dataEvents = [];
    const messageEvents = [];
    node.on('data', (e) => dataEvents.push(e));
    node.on('message', (e) => messageEvents.push(e));
    await node.start();
    node.addSeed({ host: '127.0.0.1', port: javaPort });

    await waitFor(() => node.peerIds().includes('javaA'), 6000, 'Node sees Java peer');
    node.broadcast('interop/hello', { seq: 1, msg: 'hello-from-node' });

    await waitFor(() => dataEvents.some((e) => e.topic === 'interop/reply'), 5000, 'Java flood reply');
    const reply = dataEvents.find((e) => e.topic === 'interop/reply');
    if (reply.from !== 'javaA' || reply.payload.from !== 'java' || reply.payload.echo.msg !== 'hello-from-node') {
      throw new Error('bad reply payload: ' + JSON.stringify(reply));
    }

    // routed + acknowledged message Node -> Java -> Node
    const delivered = await node.sendTo('javaA', 'interop/dm', { n: 42, txt: 'ping' }, { timeoutMs: 2500 });
    if (!delivered) throw new Error('routed Node->Java message was not acknowledged');
    await waitFor(() => messageEvents.some((e) => e.topic === 'interop/dm_reply'), 3000, 'Java routed reply');
    const dmReply = messageEvents.find((e) => e.topic === 'interop/dm_reply');
    if (dmReply.from !== 'javaA' || dmReply.payload.got.n !== 42) throw new Error('bad dm reply: ' + JSON.stringify(dmReply));

    // LWW state sync both ways
    await waitFor(() => node.getState('interop/jkey') === 'from-java', 5000, 'Java state reaches Node');
    node.setState('interop/nkey', 'from-node');
    await waitFor(() => lines.includes('STATE interop/nkey from-node'), 6000, 'Node state reaches Java');

    await node.stop();
    console.log(`PASS  Node <-> Java interop (room ${ROOM}, java port ${javaPort}): shared KDF + AES-GCM wire format,`);
    console.log('      membership gossip, flooded broadcast, routed+ack message and two-way LWW state sync');
  } catch (err) {
    console.error('FAIL  Node <-> Java interop:', err.message);
    console.error('Java stdout:\n' + lines.join('\n'));
    if (stderr) console.error('Java stderr:\n' + stderr);
    process.exitCode = 1;
  } finally {
    try { child.stdin.write('quit\n'); } catch {}
    setTimeout(() => { try { child.kill(); } catch {} }, 400);
    setTimeout(() => process.exit(process.exitCode || 0), 900);
  }
})();
