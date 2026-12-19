/*
 * Kuriniji War — End-to-end "Play With Friends" test suite
 * Verifies: create room -> paste code/invite -> sync AR mode -> ready -> start
 * -> poses/shots/hits/deaths/respawns/AR tag -> wrong-room isolation -> leave/rejoin.
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');

let passed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++;
    console.log('PASS  ' + name);
  }).catch((err) => {
    console.error('FAIL  ' + name + '\n  ' + err.stack);
    process.exitCode = 1;
  });
}

function makeRoomHub() {
  const nodes = new Map();
  return function createTransport(selfId) {
    const subs = new Set();
    let curRoom = '';
    return {
      port: 50000 + Math.floor(Math.random() * 1000),
      on(cb) { subs.add(cb); return () => subs.delete(cb); },
      start(code, id) {
        curRoom = code;
        nodes.set(id, { room: code, subs });
        return { ok: true, port: this.port, localIp: '192.168.43.1' };
      },
      stop() { nodes.delete(selfId); curRoom = ''; },
      addSeed() { return true; },
      broadcast(topic, payload) {
        nodes.forEach((n, id) => {
          if (id === selfId || n.room !== curRoom) return;
          n.subs.forEach(cb => cb({ type: 'data', topic, payload, from: selfId, hops: 1 }));
        });
      },
      sendTo(dst, topic, payload) {
        const n = nodes.get(dst);
        if (n && n.room === curRoom) {
          n.subs.forEach(cb => cb({ type: 'message', topic, payload, from: selfId, hops: 1 }));
          return 'mid-' + Math.random().toString(16).slice(2, 8);
        }
        return '';
      },
      getDeviceInfo() { return { platform: 'test', app: '1.0.0' }; }
    };
  };
}

async function waitFor(cond, timeoutMs, stepMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise(r => setTimeout(r, stepMs || 60));
  }
  return !!cond();
}

(async () => {
  await test('Full Play With Friends lifecycle (create -> paste invite -> sync AR mode -> match -> combat -> leave/rejoin)', async () => {
    const mk = makeRoomHub();
    const room = S.generateRoomCode();
    const invite = room + '@192.168.43.1:51234';
    const parsed = S.parseRoomInvite('Join me! ' + invite);
    assert.strictEqual(parsed.room, room);
    assert.strictEqual(parsed.host, '192.168.43.1');
    assert.strictEqual(parsed.port, 51234);

    let hostSnap = null, friendSnap = null, intruderSnap = null;
    let hostStart = null, friendStart = null;
    const host = new N.Lobby({
      transport: mk('host1'),
      identity: { id: 'host1', name: 'Host', color: '#00e5ff', weapon: 'rifle' },
      onUpdate: (s) => { hostSnap = s; },
      onStart: (i) => { hostStart = i; }
    });
    const friend = new N.Lobby({
      transport: mk('friend2'),
      identity: { id: 'friend2', name: 'Friend', color: '#ffb347', weapon: 'pistol' },
      onUpdate: (s) => { friendSnap = s; },
      onStart: (i) => { friendStart = i; }
    });
    const intruder = new N.Lobby({
      transport: mk('intruder9'),
      identity: { id: 'intruder9', name: 'OtherRoom', color: '#ff4d5e', weapon: 'smg' },
      onUpdate: (s) => { intruderSnap = s; }
    });

    let friend2 = null;
    try {
      assert.strictEqual(S.MIN_PLAYERS, 2, 'MIN_PLAYERS must be 2');
      assert.strictEqual(S.MAX_PLAYERS, 10, 'MAX_PLAYERS must be 10');

      host.start(room);
      host.setReady(true);
      assert.strictEqual(host.getState().hasMinPlayers, false, '1 player must NOT satisfy MIN_PLAYERS=2');
      assert.strictEqual(host.getState().canStart, false, 'host alone must NOT be able to start');
      assert.strictEqual(host.startNow(), false, 'startNow() MUST reject 1-player solo lobby');
      host.setReady(false);

      await new Promise(r => setTimeout(r, 80));
      friend.start(parsed.room);
      intruder.start('WRONG9');

      assert.ok(await waitFor(() => hostSnap && hostSnap.roster.length === 2 && friendSnap && friendSnap.roster.length === 2, 4000), 'both friends must see 2 players in room');
      assert.strictEqual(intruderSnap.roster.length, 1, 'wrong-room player must stay isolated');
      assert.strictEqual(hostSnap.coordinator, friendSnap.coordinator, 'host & friend must agree on coordinator');

      // Host toggles AR Mode ON -> friend must see coordinator's arMode === true!
      host.setArMode(true);
      assert.ok(await waitFor(() => {
        const c = friendSnap && friendSnap.roster.find(p => p.id === friendSnap.coordinator);
        return c && c.arMode === true;
      }, 2000), 'host AR mode must sync to friend lobby');

      // Ready up & launch
      host.setReady(true);
      friend.setReady(true);
      assert.ok(await waitFor(() => hostStart && friendStart, 8000), 'both friends must launch into match');
      assert.strictEqual(hostStart.arMode, true, 'host launched in AR mode');
      assert.strictEqual(friendStart.arMode, true, 'friend launched in AR mode (synced!)');
      assert.strictEqual(hostStart.mc, friendStart.mc, 'identical match channel');

      // Active MatchNet combat test
      let fGotPose = null, fGotHit = null, fGotArTag = null, hGotDeath = null, hGotRespawn = null, fGotShot = null;
      const hMc = new N.MatchNet({ transport: host.transport, selfId: 'host1', matchId: hostStart.matchId, mc: hostStart.mc, lineup: hostStart.lineup,
        callbacks: { onDeath: (p) => { hGotDeath = p; }, onRespawn: (p) => { hGotRespawn = p; } }
      });
      const fMc = new N.MatchNet({ transport: friend.transport, selfId: 'friend2', matchId: friendStart.matchId, mc: friendStart.mc, lineup: friendStart.lineup,
        callbacks: { onPose: (p) => { fGotPose = p; }, onShot: (p) => { fGotShot = p; }, onHit: (p) => { fGotHit = p; }, onArTag: (p) => { fGotArTag = p; } }
      });
      hMc.start(); fMc.start();

      hMc.sendPose({ x: 3.5, z: -4.2, yaw: 1.1, pitch: 0, hp: 100, alive: true, weapon: 'rifle', kills: 0, deaths: 0, name: 'Host', color: '#00e5ff' });
      hMc.sendShot({ weapon: 'rifle', origin: [0, 1.6, 0], tracers: [{ x: 3, y: 1.5, z: -4, victimId: 'friend2', head: true }], rocket: false });
      hMc.sendHit('friend2', { hitId: 'h1', weapon: 'sniper', bodyHits: 0, headHits: 1, fromName: 'Host' });
      hMc.sendArTag({ name: 'Host', weapon: 'pistol', color: '#00e5ff', conf: 92, head: true, dmg: 47 }, 'friend2');
      assert.ok(fGotPose && fGotPose.x === 3.5, 'friend received pose');
      assert.ok(fGotShot && fGotShot.w === 'rifle', 'friend received shot');
      assert.ok(fGotHit && fGotHit.w === 'sniper' && fGotHit.weapon === 'sniper', 'friend received hit with both w & weapon');
      assert.strictEqual(S.computeHitDamage(fGotHit.w, fGotHit), 185, 'sniper headshot deals 185 lethal damage (clamped to 0 HP on victim)');
      assert.ok(fGotArTag && fGotArTag.dmg === 47 && fGotArTag.head === 1, 'friend received live AR tag hit');

      fMc.sendDeath({ by: 'host1', w: 'sniper', head: true });
      fMc.sendRespawn();
      assert.ok(hGotDeath && hGotDeath.by === 'host1' && hGotDeath.victim === 'friend2', 'host received death');
      assert.ok(hGotRespawn && hGotRespawn.s === 'friend2', 'host received respawn');

      hMc.stop(); fMc.stop();

      // Match ended -> host returns to lobby (resume), friend leaves & rejoins cleanly!
      host.resume();
      friend.leave();
      assert.ok(await waitFor(() => hostSnap && hostSnap.roster.length === 1, 6500), 'host sees friend leave cleanly');
      friend2 = new N.Lobby({
        transport: mk('friend2b'),
        identity: { id: 'friend2b', name: 'Friend', color: '#ffb347', weapon: 'smg' },
        onUpdate: (s) => { friendSnap = s; },
        onStart: () => {}
      });
      friend2.start(room);
      assert.ok(await waitFor(() => hostSnap && hostSnap.roster.length === 2 && friendSnap && friendSnap.roster.length === 2, 3000), 'friend can rejoin same room code');
    } finally {
      host.leave(); friend.leave(); if (friend2) friend2.leave(); intruder.leave();
    }
  });

  console.log('\n' + passed + ' passed, ' + (process.exitCode ? 'FAILED' : '0 failed'));
})();
