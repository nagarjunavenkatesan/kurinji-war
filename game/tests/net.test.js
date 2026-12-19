'use strict';

/**
 * Transport-agnostic networking tests: Lobby (max-10 deterministic roster, all-ready auto
 * start, coordinator start, redundant UDP-style start delivery) and MatchNet (poses, shots,
 * routed victim-authoritative hit payloads, match/roster filtering) over an in-memory hub.
 */
const assert = require('node:assert/strict');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');

class MockHub {
  constructor() { this.nodes = new Set(); }
  add(t) { this.nodes.add(t); }
  remove(t) { this.nodes.delete(t); }
}

class MockTransport {
  constructor(hub) {
    this.hub = hub;
    this.id = '';
    this.room = '';
    this.listeners = new Set();
    this.running = false;
    this.deliveredRefs = [];
    this.dropped = 0;
    hub.add(this);
  }
  on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  _emit(evt) {
    if (!this.running) return;
    // async delivery to better mimic UDP scheduling
    setTimeout(() => { if (this.running) this.listeners.forEach((cb) => cb(evt)); }, 2);
  }
  start(room, id) {
    this.room = room; this.id = id; this.running = true;
    for (const other of this.hub.nodes) {
      if (other !== this && other.running && other.room === room) {
        other._emit({ type: 'peer_join', id, host: '127.0.0.1', port: 1000 });
        this._emit({ type: 'peer_join', id: other.id, host: '127.0.0.1', port: 1001 });
      }
    }
    return { ok: true, port: 41000 + Math.floor(Math.random() * 1000) };
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    for (const other of this.hub.nodes) {
      if (other !== this && other.running && other.room === this.room) other._emit({ type: 'peer_leave', id: this.id, reason: 'stopped' });
    }
    this.hub.remove(this);
  }
  broadcast(topic, payload) {
    const copy = JSON.parse(JSON.stringify(payload));
    for (const other of this.hub.nodes) {
      if (other !== this && other.running && other.room === this.room) {
        other._emit({ type: 'data', topic, payload: copy, from: this.id, hops: 1 });
      }
    }
    return 'mid' + Math.random().toString(16).slice(2, 8);
  }
  sendTo(dst, topic, payload) {
    const mid = 'mid' + Math.random().toString(16).slice(2, 8);
    const copy = JSON.parse(JSON.stringify(payload));
    for (const other of this.hub.nodes) {
      if (other !== this && other.running && other.room === this.room && other.id === dst) {
        other._emit({ type: 'message', topic, payload: copy, from: this.id, hops: 1 });
        setTimeout(() => { if (this.running) this._emit({ type: 'delivered', ref: mid, from: dst }); }, 6);
        return mid;
      }
    }
    return mid;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(what, timeoutMs, cond) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (cond()) return;
    await sleep(20);
  }
  throw new Error('timeout waiting for ' + what);
}

let passed = 0, failed = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e && e.message}`);
    if (e && e.stack) console.log(e.stack.split('\n').slice(1, 4).join('\n'));
  }
}

function makePeers(hub, count, room, prefix) {
  const players = [];
  for (let i = 0; i < count; i++) {
    const id = prefix + String(i).padStart(2, '0');
    const t = new MockTransport(hub);
    const lobby = new N.Lobby({
      transport: t,
      identity: { id, name: 'Player' + i, color: S.pickColor(i), weapon: S.WEAPON_ORDER[i % 6] },
      onUpdate: (snap) => { lobby.snaps.push(snap); },
      onStart: (info) => { lobby.starts.push(info); }
    });
    lobby.snaps = []; lobby.starts = [];
    players.push({ id, t, lobby, last: null });
  }
  return players;
}

(async () => {
  console.log('Kuriniji War lobby / match-net tests (in-memory transport hub)');

  await test('11 peers join one room: every peer agrees on the same 10-player roster; 11th waits', async () => {
    const hub = new MockHub();
    const peers = makePeers(hub, 11, 'CAP10', 'p');
    for (let i = 0; i < peers.length; i++) {
      peers[i].lobby.start('CAP10');
      await sleep(25); // distinct joinTs so the last joiner is the 11th
    }
    // Let beats propagate.
    await waitFor('all peers see 11 total records', 4000, () => peers.every((p) => {
      const s = p.lobby.getState();
      return s.roster.length === 10 && s.waiting.length === 1;
    }));
    const rosters = peers.map((p) => p.lobby.getState().roster.map((r) => r.id).join(','));
    assert.equal(new Set(rosters).size, 1, 'roster must be identical on all peers');
    assert.equal(peers[10].lobby.getState().selfAccepted, false, '11th player must be waiting');
    assert.equal(peers[10].lobby.getState().waiting[0].id, peers[10].id);
    assert.ok(peers.slice(0, 10).every((p) => p.lobby.getState().selfAccepted));
    assert.ok(peers.slice(0, 10).every((p) => p.lobby.getState().isCoordinator === (p.id === peers[0].id)));
    // Last UI snapshot pushed to the 11th peer must expose the room-full state.
    const last = peers[10].lobby.getState();
    assert.equal(last.rosterSize, 10);
    assert.equal(last.selfAccepted, false);
    // 11th cannot start and gets no start event when accepted players ready up.
    assert.equal(peers[10].lobby.startNow(), false);
    peers.forEach((p) => { p.lobby.leave(); });
  });

  await test('all-ready auto start: coordinator launches; all 10 start with identical match/lineup; waiting peer excluded', async () => {
    const hub = new MockHub();
    const peers = makePeers(hub, 11, 'AUTO1', 'a');
    for (let i = 0; i < peers.length; i++) { peers[i].lobby.start('AUTO1'); await sleep(22); }
    await waitFor('roster converged', 4000, () => peers.every((p) => p.lobby.getState().roster.length === 10 && p.lobby.getState().waiting.length === 1));
    // Everyone except the last accepted readies up (start with 9 ready -> no start).
    for (let i = 0; i < 9; i++) peers[i].lobby.setReady(true);
    await sleep(1500);
    assert.ok(peers.every((p) => p.lobby.starts.length === 0), 'must not start before all 10 accepted are ready');
    // 10th accepted readies -> auto start ~2.8s later + 3.3s countdown.
    peers[9].lobby.setReady(true);
    await waitFor('10 accepted peers receive onStart', 8500, () => peers.slice(0, 10).every((p) => p.lobby.starts.length === 1));
    await sleep(300);
    const starts = peers.slice(0, 10).map((p) => p.lobby.starts[0]);
    assert.equal(new Set(starts.map((s) => s.matchId)).size, 1, 'same matchId everywhere');
    assert.equal(new Set(starts.map((s) => s.mc)).size, 1, 'same match code everywhere');
    assert.equal(starts[0].lineup.length, 10);
    assert.ok(starts.every((s) => s.lineup.map((x) => x.id).join(',') === starts[0].lineup.map((x) => x.id).join(',')));
    assert.ok(starts.every((s) => s.selfId !== peers[10].id));
    assert.equal(peers[10].lobby.starts.length, 0, 'waiting 11th peer must not start');
    assert.ok(peers.slice(0, 10).every((p) => p.lobby.getState().paused === true), 'lobby pauses after start');
    peers.forEach((p) => { p.lobby.leave(); });
  });

  await test('manual coordinator start requires ready players; non-coordinator cannot force start', async () => {
    const hub = new MockHub();
    const peers = makePeers(hub, 3, 'MAN1', 'm');
    for (const p of peers) { p.lobby.start('MAN1'); await sleep(30); }
    await waitFor('3-peer roster', 3000, () => peers.every((p) => p.lobby.getState().roster.length === 3));
    const coord = peers.find((p) => p.lobby.getState().isCoordinator);
    const others = peers.filter((p) => p !== coord);
    assert.equal(coord.lobby.startNow(), false, 'coordinator cannot start while others are not ready');
    assert.equal(others[0].lobby.startNow(), false, 'non-coordinator cannot start');
    others[0].lobby.setReady(true); // coordinator not ready yet -> not all ready
    coord.lobby.setReady(true);
    await waitFor('coordinator sees itself + one other ready', 2500, () => coord.lobby.getState().roster.filter((r) => r.ready).length === 2);
    assert.equal(coord.lobby.startNow(), false);
    others[1].lobby.setReady(true);
    await waitFor('coordinator sees all ready', 2500, () => coord.lobby.getState().allReady === true);
    assert.equal(coord.lobby.startNow(), true);
    await waitFor('all 3 start', 6000, () => peers.every((p) => p.lobby.starts.length === 1));
    const s = peers.map((p) => p.lobby.starts[0]);
    assert.equal(new Set(s.map((x) => x.matchId)).size, 1);
    assert.equal(s[0].lineup.length, 3);
    // After resume the lobby reopens and accepts a new join order.
    coord.lobby.resume();
    await sleep(1200);
    const st = coord.lobby.getState();
    assert.equal(st.paused, false);
    assert.equal(st.ready, false);
    assert.ok(st.roster.some((r) => r.id === coord.id));
    peers.forEach((p) => { p.lobby.leave(); });
  });

  await test('MatchNet: poses, shots, booms, deaths, respawns and routed hits with filtering', async () => {
    const hub = new MockHub();
    const peers = makePeers(hub, 4, 'GAME1', 'g');
    for (const p of peers) { p.lobby.start('GAME1'); await sleep(25); }
    await waitFor('roster of 4', 3000, () => peers.every((p) => p.lobby.getState().roster.length === 4));
    peers.forEach((p) => p.lobby.setReady(true));
    await waitFor('lobby start', 7500, () => peers.every((p) => p.lobby.starts.length === 1));
    const start = peers[0].lobby.starts[0];
    assert.equal(start.lineup.length, 4);

    const inbox = {};
    const nets = peers.map((p) => {
      inbox[p.id] = { poses: [], shots: [], booms: [], hits: [], deaths: [], respawns: [], gone: [] };
      const mn = new N.MatchNet({
        transport: p.t, selfId: p.id, matchId: start.matchId, mc: start.mc, lineup: start.lineup,
        callbacks: {
          onPose: (pl, from) => inbox[p.id].poses.push({ pl, from }),
          onShot: (pl, from) => inbox[p.id].shots.push({ pl, from }),
          onBoom: (pl, from) => inbox[p.id].booms.push({ pl, from }),
          onHit: (pl, from) => inbox[p.id].hits.push({ pl, from }),
          onDeath: (pl, from) => inbox[p.id].deaths.push({ pl, from }),
          onRespawn: (pl, from) => inbox[p.id].respawns.push({ pl, from }),
          onPeerGone: (id) => inbox[p.id].gone.push(id)
        }
      });
      mn.start();
      return mn;
    });

    // Pose sanitisation: out-of-range values clamped, bad weapon falls back, unknown roster sender ignored.
    nets[0].sendPose({ x: 3.14159, z: -2.5, yaw: 1.2345, pitch: 9, hp: 140, alive: true, weapon: 'not-a-gun', kills: 2.7, deaths: -3, name: 'Gamer 0', color: '#ffb347' });
    await waitFor('pose reaches g03 and g01', 2000, () => inbox.g01.poses.length === 1 && inbox.g03.poses.length === 1);
    assert.equal(inbox.g01.poses.length, 1, 'sender must not receive own pose');
    const pose = inbox.g01.poses[0].pl;
    assert.equal(pose.s, 'g00');
    assert.equal(pose.hp, 100);
    assert.equal(pose.w, 'rifle');
    assert.equal(pose.pitch, 1.5);
    assert.equal(pose.k, 2);
    assert.equal(pose.d, 0);
    assert.equal(pose.x, 3.142);

    // Shot event carries compact tracers and ignores invalid victim ids.
    nets[0].sendShot({ weapon: 'shotgun', origin: [1, 1.7, -2], rocket: false, tracers: [
      { x: 5, y: 1.2, z: 0, victimId: 'g01', head: false }, { x: 5.1, y: 1.6, z: 0.1, victimId: 'g01', head: true },
      { x: 6, y: 0, z: 0, victimId: 'intruder', head: false }
    ] });
    await waitFor('shot reaches g02', 2000, () => inbox.g02.shots.length === 1);
    const shot = inbox.g02.shots[0].pl;
    assert.equal(shot.w, 'shotgun');
    assert.equal(shot.h.length, 3);
    assert.equal(shot.h[0][3], 'g01');
    assert.equal(shot.h[1][4], 1);
    assert.equal(shot.h[2][3], '');

    // Routed, victim-authoritative hit: delivered to g02 only, from=g00, compact payload.
    const mid = nets[0].sendHit('g02', { hitId: 'h-1', weapon: 'shotgun', bodyHits: 5, headHits: 2, fromName: 'Gamer 0' });
    assert.ok(mid);
    await waitFor('hit reaches g02', 2000, () => inbox.g02.hits.length === 1);
    await sleep(60);
    assert.equal(inbox.g01.hits.length, 0, 'hit must be routed only to victim');
    assert.equal(inbox.g03.hits.length, 0);
    const hit = inbox.g02.hits[0].pl;
    assert.equal(hit.from, 'g00'); assert.equal(hit.fromName, 'Gamer 0'); assert.equal(hit.hitId, 'h-1');
    assert.equal(hit.w, 'shotgun'); assert.equal(hit.bodyHits, 5); assert.equal(hit.headHits, 2);
    assert.equal(hit.m, start.mc);
    // Sending a hit to self or unknown id is refused.
    assert.equal(nets[0].sendHit('g00', { hitId: 'x', weapon: 'rifle', bodyHits: 1 }), '');
    assert.equal(nets[0].sendHit('nobody', { hitId: 'x', weapon: 'rifle', bodyHits: 1 }), '');

    // Death + respawn + boom events reach everyone else.
    nets[1].sendDeath({ by: 'g00', w: 'shotgun', head: true });
    nets[1].sendRespawn();
    nets[0].sendBoom({ x: 1.234, y: 0, z: 2.345, r: 5.5, weapon: 'launcher' });
    await waitFor('death/respawn/boom propagate', 2000, () => inbox.g00.deaths.length === 1 && inbox.g03.respawns.length === 1 && inbox.g02.booms.length === 1);
    assert.equal(inbox.g00.deaths[0].pl.victim, 'g01');
    assert.equal(inbox.g00.deaths[0].pl.by, 'g00');
    assert.equal(inbox.g00.deaths[0].pl.head, 1);
    assert.equal(inbox.g01.respawns.length, 0, 'no self echo at the respawning peer');
    assert.equal(inbox.g01.deaths.length, 0, 'no self echo at the dying peer');

    // A second MatchNet with a different match code on the same transport must receive nothing.
    const otherInbox = [];
    const wrong = new N.MatchNet({ transport: peers[2].t, selfId: 'g02', matchId: 'other', mc: 'zzzzzz', lineup: start.lineup, callbacks: { onPose: (p) => otherInbox.push(p) } });
    wrong.start();
    nets[0].sendPose({ x: 9, z: 9, yaw: 0, pitch: 0, hp: 50, alive: true, weapon: 'smg', kills: 0, deaths: 0 });
    await sleep(120);
    assert.equal(otherInbox.length, 0, 'wrong match code must be ignored');
    wrong.stop();

    // Peer leave notifies MatchNet.
    peers[3].lobby.leave();
    await waitFor('peer_leave reaches remaining peers', 2000, () => inbox.g00.gone.includes('g03'));
    nets.forEach((n) => n.stop());
    peers.slice(0, 3).forEach((p) => p.lobby.leave());
  });

  await test('lobby.startNow returns false when not connected; profile/weapon updates propagate in beats', async () => {
    const hub = new MockHub();
    const peers = makePeers(hub, 2, 'PROF1', 'x');
    for (const p of peers) { p.lobby.start('PROF1'); await sleep(30); }
    await waitFor('2-peer roster', 3000, () => peers.every((p) => p.lobby.getState().roster.length === 2));
    peers[1].lobby.setProfile({ name: '  Sniper Wolf  ', weapon: 'sniper', color: '#6fd6ff' });
    await waitFor('profile beat propagates', 2000, () => peers[0].lobby.getState().roster.some((r) => r.id === peers[1].id && r.name === 'Sniper Wolf' && r.weapon === 'sniper' && r.color === '#6fd6ff'));
    // Invalid weapon ignored.
    peers[1].lobby.setProfile({ weapon: 'bogus' });
    assert.equal(peers[1].lobby.me.weapon, 'sniper');
    // Single player room CANNOT auto-start OR manually start (MIN_PLAYERS = 2 required for multiplayer/AR Tag Friends).
    const solo = new MockTransport(hub);
    let started = null;
    const lobby = new N.Lobby({ transport: solo, identity: { id: 'solo1', name: 'Solo', color: '#ffb347', weapon: 'pistol' }, onStart: (info) => { started = info; } });
    lobby.start('SOLO1');
    lobby.setReady(true);
    assert.equal(lobby.getState().hasMinPlayers, false);
    assert.equal(lobby.getState().canStart, false);
    assert.equal(lobby.startNow(), false);
    await sleep(300);
    assert.equal(started, null);
    lobby.leave();
    peers.forEach((p) => { p.lobby.leave(); });
  });

  await test('teacher check: sanitizePlayer rejects malformed ids and repairs fields', () => {
    const p = N.sanitizePlayer({ id: 'bad id!', name: '<b>x</b>', color: 'red', weapon: 'nope' });
    assert.equal(p, null);
    const q = N.sanitizePlayer({ id: 'ok_1', name: '<b>x</b>', color: 'red', weapon: 'nope' });
    assert.equal(q.id, 'ok_1');
    assert.equal(q.color, '#ffb347');
    assert.equal(q.weapon, 'rifle');
    assert.ok(!q.name.includes('<'));
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 50);
})();
