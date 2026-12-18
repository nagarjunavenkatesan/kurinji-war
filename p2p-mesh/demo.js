'use strict';

/**
 * Kuriniji War P2P mesh demo.
 *
 *   node demo.js                 # self-contained 4-node line demo (no network setup needed)
 *   node demo.js --lan [ROOM]    # join/discover real peers on the local network (UDP multicast)
 *
 * LAN example (run on 2-6 devices/processes on the same network):
 *   node demo.js --lan K7Q2 --id alpha
 *   node demo.js --lan K7Q2 --id bravo
 */

const { MeshNode, DEFAULT_DISCOVERY_GROUP, DEFAULT_DISCOVERY_PORT } = require('./mesh');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeout = 9000, interval = 40, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}`);
    await sleep(interval);
  }
}

function line() {
  console.log('─'.repeat(78));
}

// ---------------------------------------------------------------------------- chain demo

async function runChainDemo() {
  line();
  console.log(' KURINIJI WAR  //  P2P MESH DEMO (hostless, serverless, encrypted room)');
  line();
  const room = 'K7Q2';
  console.log(`Room code: ${room}    Transport: UDP    Cipher: AES-256-GCM (key derived from room code)`);
  console.log();

  const ids = ['A', 'B', 'C', 'D'];
  const allowed = { A: ['B'], B: ['A', 'C'], C: ['B', 'D'], D: ['C'] };
  const nodes = {};
  for (const id of ids) {
    nodes[id] = new MeshNode({
      id,
      room,
      host: '127.0.0.1',
      port: 0,
      allowedIds: allowed[id],
      heartbeatMs: 250,
      peerTimeoutMs: 1500,
      memberTimeoutMs: 4000,
      syncIntervalMs: 400,
    });
  }
  for (const id of ids) await nodes[id].start();

  const { A, B, C, D } = nodes;
  console.log('Nodes started on loopback (direct-link topology is a line A — B — C — D):');
  for (const id of ids) console.log(`  peer ${id}  udp 127.0.0.1:${nodes[id].port}`);

  const link = (from, to) => nodes[from].addSeed({ host: '127.0.0.1', port: nodes[to].port });
  link('A', 'B');
  link('B', 'A');
  link('B', 'C');
  link('C', 'B');
  link('C', 'D');
  link('D', 'C');

  for (const id of ids) {
    nodes[id].on('peer:join', (p) => console.log(`  [${id}] direct link established with ${p.id} (${p.host}:${p.port})`));
    nodes[id].on('warning', (err) => console.log(`  [${id}] warning: ${err.message}`));
  }

  await waitFor(() => ids.every((id) => nodes[id].peerIds().length === 3), { label: 'mesh membership gossip' });
  console.log();
  console.log('[1] Mesh formed without a server or host. Membership learned via gossip:');
  for (const id of ids) console.log(`  ${id}: mesh peers = [${nodes[id].peerIds().join(', ')}]   direct links = [${[...nodes[id].neighbors.keys()].join(', ')}]`);

  console.log();
  console.log('[2] Replicated game state (LWW registers, anti-entropy sync, no central authority):');
  A.setState('match/mode', 'TEAMS 3v3');
  D.setState('arena/zone', 'Downtown');
  B.setState('players/cyan-score', 2);
  C.setState('match/timer', 180);
  D.setState('players/orange-score', 1);
  await waitFor(() => ids.every((id) => Object.keys(nodes[id].stateSnapshot()).length === 5), { label: 'state sync' });
  for (const id of ['A', 'D']) console.log(`  ${id} state: ${JSON.stringify(nodes[id].stateSnapshot())}`);

  console.log();
  console.log('[3] Acknowledged routed message A -> D across 2 relays (B, C):');
  const inboxD = [];
  D.on('message', (m) => inboxD.push(m));
  const t0 = Date.now();
  const ok = await A.sendTo('D', 'laser/hit', { shooter: 'A', target: 'D', damage: 25 }, { timeoutMs: 3000 });
  const rtt = Date.now() - t0;
  console.log(`  delivered=${ok}  ack RTT=${rtt} ms  received=${JSON.stringify(inboxD[0] && inboxD[0].payload)}  hops=${inboxD[0] && inboxD[0].hops}`);

  console.log();
  console.log('[4] Flooded event broadcast D -> everyone (single delivery per peer, deduplicated):');
  for (const id of ['A', 'B', 'C']) {
    nodes[id].on('data', (e) => {
      if (e.topic === 'match/event') console.log(`  ${id} received from ${e.from} after ${e.hops} hop(s): ${JSON.stringify(e.payload)}`);
    });
  }
  D.broadcast('match/event', { type: 'round-start', round: 2 });
  await sleep(320);

  console.log();
  console.log('[5] Node stats:');
  for (const id of ids) {
    const s = nodes[id].getStats();
    console.log(`  ${id}: tx=${s.tx} rx=${s.rx} decoded=${s.decoded} dropped=${s.dropped} relayed=${s.relayed} stateKeys=${s.stateKeys}`);
  }

  console.log();
  console.log('[6] Fault tolerance: stopping B splits the line; A and D detect the change and drop unreachable routes.');
  await B.stop();
  await waitFor(() => !A.peerIds().includes('B') && !A.peerIds().includes('D'), { label: 'partition detection', timeout: 5000 });
  const delivery = await A.sendTo('D', 'laser/hit', { shooter: 'A', target: 'D' }, { timeoutMs: 300 });
  console.log(`  after B left: A sees peers [${A.peerIds().join(', ') || 'none'}]  sendTo(D) delivered=${delivery}`);

  await Promise.allSettled(ids.filter((id) => id !== 'B').map((id) => nodes[id].stop()));
  line();
  console.log(' Demo complete. Run `node demo.js --lan K7Q2 --id alpha` on multiple devices to try LAN discovery.');
  line();
}

// ---------------------------------------------------------------------------- LAN mode

async function runLanMode(args) {
  const room = (args[0] || 'K7Q2').toUpperCase();
  let id;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--id' && args[i + 1]) id = args[i + 1];
  }

  const node = new MeshNode({
    id,
    room,
    host: '0.0.0.0',
    port: 0,
    discovery: { group: DEFAULT_DISCOVERY_GROUP, port: DEFAULT_DISCOVERY_PORT },
    heartbeatMs: 2000,
    peerTimeoutMs: 7000,
    memberTimeoutMs: 21000,
    syncIntervalMs: 3000,
  });

  node.on('listening', ({ id: pid, port }) => {
    console.log(`[Kuriniji War P2P] room=${room} id=${pid} udp=${port}`);
    console.log(`  LAN discovery: multicast ${DEFAULT_DISCOVERY_GROUP}:${DEFAULT_DISCOVERY_PORT} (UDP). Waiting for peers...`);
    node.setState(`players/${pid}`, { id: pid, port, joinedAt: Date.now() });
  });
  node.on('discovery:ready', () => console.log('  multicast discovery socket ready'));
  node.on('peer:join', (p) => {
    console.log(`  + peer joined: ${p.id} (${p.host}:${p.port})  mesh peers now: [${node.peerIds().join(', ')}]`);
  });
  node.on('peer:leave', (p) => console.log(`  - peer left: ${p.id} (${p.reason})  mesh peers now: [${node.peerIds().join(', ')}]`));
  node.on('data', (e) => console.log(`  DATA  from=${e.from} hops=${e.hops} topic=${e.topic} payload=${JSON.stringify(e.payload)}`));
  node.on('message', (m) => {
    console.log(`  MSG   from=${m.from} hops=${m.hops} topic=${m.topic} payload=${JSON.stringify(m.payload)}`);
    if (m.topic === 'ping') {
      node.sendTo(m.from, 'pong', { echo: m.payload }, { timeoutMs: 3000 }).then((ok) => console.log(`  sent pong to ${m.from}: ack=${ok}`));
    }
  });
  node.on('state', (s) => {
    if (s.key.startsWith('players/')) return; // keep output focused
    console.log(`  STATE ${s.local ? 'local' : 'remote'} ${s.key} = ${JSON.stringify(s.value)} (clock=${s.entry.clock}, owner=${s.entry.owner})`);
  });
  node.on('warning', (err) => console.log(`  warning: ${err.message}`));

  await node.start();

  // Keep the process alive and print a periodic status line.
  const status = setInterval(() => {
    const s = node.getStats();
    console.log(`[status] peers=[${node.peerIds().join(', ')}] tx=${s.tx} rx=${s.rx} decoded=${s.decoded} relayed=${s.relayed} stateKeys=${s.stateKeys}`);
  }, 8000);
  status.unref();

  const shutdown = async () => {
    clearInterval(status);
    console.log('\nShutting down...');
    await node.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// ---------------------------------------------------------------------------- entry

const argv = process.argv.slice(2);
if (argv[0] === '--lan') {
  runLanMode(argv.slice(1)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  runChainDemo().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
