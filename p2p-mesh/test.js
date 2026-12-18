'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { MeshNode, deriveKey, seal, open } = require('./mesh');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeout = 9000, interval = 40, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let lastErr;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    if (Date.now() > deadline) {
      throw new Error(`timeout waiting for ${label}${lastErr ? ': ' + lastErr.message : ''}`);
    }
    await sleep(interval);
  }
}

function collect(node, event) {
  const items = [];
  node.on(event, (payload) => items.push(payload));
  return items;
}

const CHAIN_IDS = ['A', 'B', 'C', 'D', 'E'];
const CHAIN_ALLOWED = { A: ['B'], B: ['A', 'C'], C: ['B', 'D'], D: ['C', 'E'], E: ['D'] };

async function startChain(overrides = {}) {
  const nodes = {};
  for (const id of CHAIN_IDS) {
    nodes[id] = new MeshNode({
      id,
      room: 'ROOM1',
      host: '127.0.0.1',
      port: 0,
      allowedIds: CHAIN_ALLOWED[id],
      heartbeatMs: 200,
      peerTimeoutMs: 1200,
      memberTimeoutMs: 2600,
      syncIntervalMs: 250,
      ...overrides,
    });
  }
  for (const id of CHAIN_IDS) await nodes[id].start();

  const link = (from, to) => {
    nodes[from].addSeed({ host: '127.0.0.1', port: nodes[to].port });
  };
  // A - B - C - D - E (a line, so A and E are 4 hops apart)
  link('A', 'B');
  link('B', 'A');
  link('B', 'C');
  link('C', 'B');
  link('C', 'D');
  link('D', 'C');
  link('D', 'E');
  link('E', 'D');
  return nodes;
}

async function stopAll(nodes) {
  await Promise.allSettled(Object.values(nodes).map((node) => node.stop()));
}

// ---------------------------------------------------------------------------- tests

test('room encryption: AES-256-GCM round-trip, room isolation and tamper rejection', async () => {
  const k1 = deriveKey('K7Q2');
  const k2 = deriveKey('K7Q3');
  const env = { t: 'route', mid: 'm1', src: 'alpha', dst: 'bravo', topic: 'laser/hit', payload: { dmg: 10 } };
  const packed = seal(k1, env);

  assert.deepEqual(open(k1, packed), env);
  assert.equal(open(k2, packed), null, 'a different room code must not decrypt the packet');

  const tampered = Buffer.from(packed);
  tampered[tampered.length - 1] ^= 0xff;
  assert.equal(open(k1, tampered), null, 'tampered ciphertext must be rejected');

  assert.equal(open(k1, crypto.randomBytes(64)), null);
  assert.equal(open(k1, Buffer.alloc(0)), null);
});

test('5-node line mesh: membership gossip, flooded broadcast, relayed messaging and state sync', async () => {
  const nodes = await startChain();
  const { A, B, C, D, E } = nodes;
  const dataEvents = Object.fromEntries(CHAIN_IDS.map((id) => [id, collect(nodes[id], 'data')]));
  const stateEvents = Object.fromEntries(CHAIN_IDS.map((id) => [id, collect(nodes[id], 'state')]));

  try {
    // 1. Transitive membership has to reach the far end through gossip.
    await waitFor(
      () => CHAIN_IDS.every((id) => nodes[id].peerIds().length === 4),
      { label: 'all 5 peers to learn about each other through the mesh', timeout: 8000 },
    );
    for (const id of CHAIN_IDS) {
      assert.deepEqual(nodes[id].peerIds(), CHAIN_IDS.filter((x) => x !== id));
    }
    // Direct neighbours are the only directly reachable peers.
    assert.deepEqual([...A.neighbors.keys()].sort(), ['B']);
    assert.deepEqual([...E.neighbors.keys()].sort(), ['D']);

    // 2. Flooded broadcast from one end reaches the other end hop by hop, exactly once.
    const payload = { kind: 'laser', shooter: 'A', at: 1234 };
    A.broadcast('match/event', payload);
    await waitFor(
      () => CHAIN_IDS.slice(1).every((id) => dataEvents[id].some((e) => e.topic === 'match/event')),
      { label: 'broadcast to reach B..E', timeout: 4000 },
    );

    const expectedHops = { B: 0, C: 1, D: 2, E: 3 };
    for (const id of CHAIN_IDS.slice(1)) {
      const hits = dataEvents[id].filter((e) => e.topic === 'match/event');
      assert.equal(hits.length, 1, `node ${id} must receive the broadcast exactly once`);
      assert.equal(hits[0].from, 'A');
      assert.deepEqual(hits[0].payload, payload);
      assert.equal(hits[0].hops, expectedHops[id], `hop count at ${id}`);
    }
    assert.equal(dataEvents.A.filter((e) => e.topic === 'match/event').length, 0, 'sender does not echo its own broadcast');

    // 3. Routed, acknowledged message A -> E over 3 relays.
    const inboxE = collect(E, 'message');
    const deliveredA = collect(A, 'delivered');
    const okAE = await A.sendTo('E', 'duel/challenge', { seq: 7 }, { timeoutMs: 3000 });
    assert.equal(okAE, true, 'A -> E must be acknowledged');
    assert.equal(inboxE.length, 1);
    assert.equal(inboxE[0].from, 'A');
    assert.equal(inboxE[0].topic, 'duel/challenge');
    assert.deepEqual(inboxE[0].payload, { seq: 7 });
    assert.equal(inboxE[0].hops, 3);
    assert.equal(deliveredA.length, 1);
    assert.equal(deliveredA[0].from, 'E');

    // 4. Routed message in the other direction E -> A.
    const inboxA = collect(A, 'message');
    const okEA = await E.sendTo('A', 'duel/accept', { seq: 8 }, { timeoutMs: 3000 });
    assert.equal(okEA, true, 'E -> A must be acknowledged');
    assert.equal(inboxA.length, 1);
    assert.equal(inboxA[0].from, 'E');
    assert.equal(inboxA[0].hops, 3);

    // 5. Unknown destination resolves false after the timeout instead of hanging.
    const okUnknown = await A.sendTo('Z', 'nobody/home', {}, { timeoutMs: 200 });
    assert.equal(okUnknown, false);

    // 6. CRDT state: writes from different ends converge at every node.
    A.setState('match/mode', 'TEAMS');
    E.setState('arena/zone', 'Downtown');
    C.setState('players/C', { team: 'cyan', x: 1.5, z: -2.0 });
    B.setState('score/cyan', 2);
    D.setState('score/orange', 1);
    B.setState('score/cyan', 3); // later local write must win over the earlier one

    const expected = {
      'match/mode': 'TEAMS',
      'arena/zone': 'Downtown',
      'players/C': { team: 'cyan', x: 1.5, z: -2.0 },
      'score/cyan': 3,
      'score/orange': 1,
    };
    await waitFor(
      () => CHAIN_IDS.every((id) => JSON.stringify(sorted(nodes[id].stateSnapshot())) === JSON.stringify(sorted(expected))),
      { label: 'state to converge at all 5 nodes', timeout: 6000 },
    );
    for (const id of CHAIN_IDS) assert.deepEqual(nodes[id].stateSnapshot(), expected);

    // The far end has also emitted observed remote state events.
    assert.ok(stateEvents.E.some((e) => e.key === 'match/mode' && e.value === 'TEAMS' && e.local === false));
    assert.ok(stateEvents.A.some((e) => e.key === 'arena/zone' && e.value === 'Downtown' && e.local === false));
    assert.ok(A.getStats().relayed > 0, 'intermediate nodes must report relayed packets');

    // 7. Peer liveness: stopping E removes it from D's live peer set.
    const leaveEvents = collect(D, 'peer:leave');
    await E.stop();
    await waitFor(
      () => !D.peerIds().includes('E') && D.peerIds().includes('A') && leaveEvents.some((e) => e.id === 'E'),
      { label: 'D to notice E leaving while keeping A', timeout: 4000 },
    );
    assert.ok(leaveEvents.some((e) => e.id === 'E'));
  } finally {
    await stopAll(nodes);
  }
});

function sorted(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort()) out[key] = obj[key];
  return out;
}

test('redundant links (triangle) do not duplicate or loop messages', async () => {
  const nodes = {};
  for (const id of ['T1', 'T2', 'T3']) {
    nodes[id] = new MeshNode({
      id,
      room: 'MESH',
      host: '127.0.0.1',
      port: 0,
      heartbeatMs: 180,
      peerTimeoutMs: 1100,
      syncIntervalMs: 250,
    });
  }
  for (const id of Object.keys(nodes)) await nodes[id].start();
  const [T1, T2, T3] = Object.values(nodes);
  const data1 = collect(T1, 'data');
  const data2 = collect(T2, 'data');
  const data3 = collect(T3, 'data');

  try {
    for (const from of [T1, T2, T3]) {
      for (const to of [T1, T2, T3]) {
        if (from !== to) from.addSeed({ host: '127.0.0.1', port: to.port });
      }
    }
    await waitFor(() => [T1, T2, T3].every((n) => n.neighbors.size === 2), { label: 'triangle links', timeout: 5000 });

    T1.broadcast('ping', { n: 1 });
    await waitFor(
      () => data2.some((e) => e.topic === 'ping') && data3.some((e) => e.topic === 'ping'),
      { label: 'ping to reach both other triangle nodes', timeout: 3000 },
    );
    // Origin marked its own mid as seen, so the copy that loops back is suppressed.
    await sleep(350);
    assert.equal(data1.filter((e) => e.topic === 'ping').length, 0, 'origin must suppress its own returning broadcast');
    assert.equal(data2.filter((e) => e.topic === 'ping').length, 1, 'T2 receives the broadcast exactly once');
    assert.equal(data3.filter((e) => e.topic === 'ping').length, 1, 'T3 receives the broadcast exactly once');

    const inboxT2 = collect(T2, 'message');
    const ok = await T3.sendTo('T2', 'hit', { by: 'T3' }, { timeoutMs: 2000 });
    assert.equal(ok, true);
    assert.equal(inboxT2.length, 1);
    assert.deepEqual(inboxT2[0].payload, { by: 'T3' });
  } finally {
    await stopAll(nodes);
  }
});

test('partitioned peers converge deterministically via LWW tie-break after merging', async () => {
  const a = new MeshNode({
    id: 'alpha',
    room: 'DUEL',
    host: '127.0.0.1',
    port: 0,
    heartbeatMs: 150,
    peerTimeoutMs: 900,
    syncIntervalMs: 200,
  });
  const b = new MeshNode({
    id: 'bravo',
    room: 'DUEL',
    host: '127.0.0.1',
    port: 0,
    heartbeatMs: 150,
    peerTimeoutMs: 900,
    syncIntervalMs: 200,
  });
  await a.start();
  await b.start();

  try {
    // Both write the same key while disconnected: same Lamport clock (1), different owners.
    a.setState('arena/zone', { name: 'harbor', rev: 1 });
    b.setState('arena/zone', { name: 'docks', rev: 1 });
    assert.equal(a.stateEntry('arena/zone').clock, 1);
    assert.equal(b.stateEntry('arena/zone').clock, 1);
    assert.equal(a.getState('arena/zone').name, 'harbor');
    assert.equal(b.getState('arena/zone').name, 'docks');

    // Merge the partitions through anti-entropy sync.
    a.addSeed({ host: '127.0.0.1', port: b.port });
    b.addSeed({ host: '127.0.0.1', port: a.port });
    await waitFor(
      () => {
        const sa = a.getState('arena/zone');
        const sb = b.getState('arena/zone');
        return sa && sb && sa.name === sb.name && sa.rev === sb.rev;
      },
      { label: 'deterministic convergence', timeout: 8000 },
    );

    // Tie-break rule: equal clock -> lexicographically greater owner id wins.
    assert.equal(a.getState('arena/zone').name, 'docks');
    assert.equal(b.getState('arena/zone').name, 'docks');
    assert.equal(a.peerIds().includes('bravo'), true);
    assert.equal(b.peerIds().includes('alpha'), true);

    // A later local write on alpha gets a higher Lamport clock and wins everywhere.
    a.setState('arena/zone', { name: 'harbor', rev: 2 });
    await waitFor(() => b.getState('arena/zone').rev === 2 && b.getState('arena/zone').name === 'harbor', {
      label: 'later write winning',
      timeout: 5000,
    });
    assert.equal(a.getState('arena/zone').rev, 2);
  } finally {
    await a.stop();
    await b.stop();
  }
});

test('different room codes never join or exchange data', async () => {
  const a = new MeshNode({
    id: 'intruder',
    room: 'ROOM',
    host: '127.0.0.1',
    port: 0,
    heartbeatMs: 150,
    syncIntervalMs: 200,
  });
  const b = new MeshNode({
    id: 'owner',
    room: 'ROOMX',
    host: '127.0.0.1',
    port: 0,
    heartbeatMs: 150,
    syncIntervalMs: 200,
  });
  await a.start();
  await b.start();
  const evA = collect(a, 'data');
  const evB = collect(b, 'data');

  try {
    a.addSeed({ host: '127.0.0.1', port: b.port });
    b.addSeed({ host: '127.0.0.1', port: a.port });
    a.broadcast('ping', { hello: true });
    b.broadcast('ping', { hello: true });
    await sleep(800);
    assert.deepEqual(a.peerIds(), []);
    assert.deepEqual(b.peerIds(), []);
    assert.equal(evA.length, 0);
    assert.equal(evB.length, 0);
    assert.ok(a.getStats().dropped > 0, 'packets from a different room must be dropped');
    assert.ok(b.getStats().dropped > 0, 'packets from a different room must be dropped');
  } finally {
    await a.stop();
    await b.stop();
  }
});

// ---------------------------------------------------------------------------- runner

(async () => {
  let passed = 0;
  let failed = 0;
  const started = Date.now();
  console.log(`Kuriniji War P2P mesh test suite (${tests.length} tests)\n`);
  for (const { name, fn } of tests) {
    const t0 = Date.now();
    try {
      await fn();
      passed++;
      console.log(`PASS  ${name}  (${Date.now() - t0} ms)`);
    } catch (err) {
      failed++;
      console.error(`FAIL  ${name}  (${Date.now() - t0} ms)`);
      console.error(err && err.stack ? err.stack : err);
      console.error('');
    }
  }
  console.log(`\n${passed} passed, ${failed} failed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  process.exit(failed > 0 ? 1 : 0);
})();
