/*
 * Kurinji War — Regression tests for:
 *  1) VR friend avatar spawning & zero idle auto-movement
 *  2) Monotonic hpSeq preventing stale pose packets from bouncing HP back up
 *  3) Performance guards (no duplicate hudLoop, smart pose throttle, no updateMatrixWorld spam)
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');

function loadRemoteWithMockEngine() {
  const ctx = {
    KWShared: S,
    THREE: {},
    KWAvatars: {
      refreshNameplate(av) { av._npRefreshed = (av._npRefreshed || 0) + 1; },
      setAvatarWeapon(av, w) { av.weapon = w; },
      disposeAvatar() {}
    },
    KwEngine: function () {}
  };
  ctx.self = ctx;
  ctx.window = ctx;
  const code = fs.readFileSync(require.resolve('../www/js/remote.js'), 'utf8');
  vm.runInNewContext(code, ctx, { filename: 'remote.js' });
  return ctx.KwEngine.prototype;
}

function makeMockAvatar(info, sp) {
  return {
    id: info.id, name: info.name, color: info.color, weapon: info.weapon, isBot: !!info.isBot,
    x: sp.x, z: sp.z, yaw: sp.yaw, pitch: 0,
    tx: sp.x, tz: sp.z, tyaw: sp.yaw, tpitch: 0,
    _px: sp.x, _pz: sp.z,
    hp: 100, alive: true, deadT: 0, moving: 0, movePhase: 0, flashUntil: 0,
    root: { position: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, rotation: { y: 0 }, updateMatrixWorld() { throw new Error('redundant updateMatrixWorld must stay removed'); } },
    body: { rotation: { x: 0 }, position: { y: 0 } },
    head: { rotation: { x: 0 } },
    legL: { rotation: { x: 0 } },
    legR: { rotation: { x: 0 } },
    armL: { rotation: { x: 0 } },
    armR: { rotation: { x: 0 } },
    flash: { visible: false },
    nameSprite: { visible: true }
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS  ' + name);
}

(async () => {
  await test('VR _initOnline uses deterministic lineup index (friend #2 spawns at SPAWN_POINTS[1], NOT on top of P1)', () => {
    const proto = loadRemoteWithMockEngine();
    const eng = Object.assign(Object.create(proto), {
      arTagMode: false, mode: 'virtual', time: 0, avatars: new Map(),
      _clearAvatars() { this.avatars.clear(); },
      _clearFx() {},
      _resetLoadout(w) { this.weapon = w || 'rifle'; },
      respawnLocal(sp) { this.player = { x: sp.x, z: sp.z, yaw: sp.yaw, pitch: 0, hp: 100, alive: true }; },
      _makeAvatar(info, sp) {
        const av = makeMockAvatar(info, sp);
        this.avatars.set(info.id, av);
        return av;
      },
      _cb() {}
    });

    const lineup = [
      { id: 'p1', name: 'Alice', color: '#00e5ff', weapon: 'rifle', joinTs: 1 },
      { id: 'p2', name: 'Bob',   color: '#ff2e4c', weapon: 'pistol', joinTs: 2 },
      { id: 'p3', name: 'Carol', color: '#1fe664', weapon: 'smg', joinTs: 3 }
    ];
    eng._initOnline({ selfId: 'p1', lineup });
    assert.strictEqual(eng.player.x, S.SPAWN_POINTS[0].x);
    assert.strictEqual(eng.player.z, S.SPAWN_POINTS[0].z);

    const bob = eng.avatars.get('p2');
    const carol = eng.avatars.get('p3');
    assert.strictEqual(bob.x, S.SPAWN_POINTS[1].x, 'Bob spawns at SPAWN_POINTS[1]');
    assert.strictEqual(bob.z, S.SPAWN_POINTS[1].z);
    assert.strictEqual(carol.x, S.SPAWN_POINTS[2].x, 'Carol spawns at SPAWN_POINTS[2]');
    assert.strictEqual(carol.z, S.SPAWN_POINTS[2].z);

    // Same match from Bob's perspective: Alice at [0], Carol at [2]
    eng._initOnline({ selfId: 'p2', lineup });
    assert.strictEqual(eng.player.x, S.SPAWN_POINTS[1].x);
    assert.strictEqual(eng.player.z, S.SPAWN_POINTS[1].z);
    assert.strictEqual(eng.avatars.get('p1').x, S.SPAWN_POINTS[0].x);
    assert.strictEqual(eng.avatars.get('p1').z, S.SPAWN_POINTS[0].z);
    assert.strictEqual(eng.avatars.get('p3').x, S.SPAWN_POINTS[2].x);
    assert.strictEqual(eng.avatars.get('p3').z, S.SPAWN_POINTS[2].z);
  });

  await test('Monotonic hpSeq stops stale pose packets (seq 0/1 or missing) from bouncing HP back up', () => {
    const proto = loadRemoteWithMockEngine();
    const eng = Object.assign(Object.create(proto), {
      arTagMode: false, mode: 'virtual', time: 1000, avatars: new Map(),
      _clearAvatars() { this.avatars.clear(); },
      _clearFx() {},
      _resetLoadout(w) { this.weapon = w || 'rifle'; },
      respawnLocal(sp) { this.player = { x: sp.x, z: sp.z, yaw: sp.yaw, pitch: 0, hp: 100, alive: true }; },
      _makeAvatar(info, sp) {
        const av = makeMockAvatar(info, sp);
        this.avatars.set(info.id, av);
        return av;
      },
      _cb() {}
    });
    eng._initOnline({
      selfId: 'p1',
      lineup: [
        { id: 'p1', name: 'Alice', color: '#00e5ff', weapon: 'rifle' },
        { id: 'p2', name: 'Bob',   color: '#ff2e4c', weapon: 'rifle' }
      ]
    });
    const bob = eng.avatars.get('p2');

    // Initial pose with seq 1 (full HP)
    eng.setRemotePose('p2', { x: 1, z: 2, yaw: 0, pitch: 0, hp: 100, a: 1, w: 'rifle', seq: 1 });
    assert.strictEqual(bob.hp, 100);
    assert.strictEqual(bob._hpSeq, 1);

    // Hit confirmed by hit_ack: HP drops to 74 with seq 2
    bob.hp = 74;
    bob._hpSeq = 2;

    // Delayed in-flight pose with seq 1 arrives -> MUST BE IGNORED!
    eng.setRemotePose('p2', { x: 1.2, z: 2.1, yaw: 0.1, pitch: 0, hp: 100, a: 1, w: 'rifle', seq: 1 });
    assert.strictEqual(bob.hp, 74, 'stale seq 1 pose must NOT bounce HP back to 100');

    // Delayed pose with seq 0 or missing seq -> MUST BE IGNORED once _hpSeq > 0!
    eng.setRemotePose('p2', { x: 1.2, z: 2.1, yaw: 0.1, pitch: 0, hp: 100, a: 1, w: 'rifle', seq: 0 });
    assert.strictEqual(bob.hp, 74, 'stale seq 0 pose must NOT bounce HP back to 100');
    eng.setRemotePose('p2', { x: 1.2, z: 2.1, yaw: 0.1, pitch: 0, hp: 100, a: 1, w: 'rifle' });
    assert.strictEqual(bob.hp, 74, 'legacy pose without seq must NOT bounce HP back to 100');

    // Fresh post-hit / post-respawn pose with seq 3 -> MUST BE ACCEPTED!
    eng.setRemotePose('p2', { x: 1.2, z: 2.1, yaw: 0.1, pitch: 0, hp: 48, a: 1, w: 'rifle', seq: 3 });
    assert.strictEqual(bob.hp, 48, 'newer seq 3 pose updates HP cleanly');

    // Respawn resets HP to 100 cleanly
    eng.remoteRespawn('p2');
    assert.strictEqual(bob.hp, 100, 'remoteRespawn restores HP to 100');
  });

  await test('Stationary remote avatar stands completely still (deadzone + zero idle bob) and skips updateMatrixWorld', () => {
    const proto = loadRemoteWithMockEngine();
    const eng = Object.assign(Object.create(proto), {
      arTagMode: false, mode: 'virtual', time: 1000, avatars: new Map(),
      player: { x: 0, z: 0 },
      _clearAvatars() { this.avatars.clear(); },
      _clearFx() {},
      _resetLoadout(w) { this.weapon = w || 'rifle'; },
      respawnLocal(sp) { this.player = { x: sp.x, z: sp.z, yaw: sp.yaw, pitch: 0, hp: 100, alive: true }; },
      _makeAvatar(info, sp) {
        const av = makeMockAvatar(info, sp);
        this.avatars.set(info.id, av);
        return av;
      },
      _cb() {}
    });
    eng._initOnline({
      selfId: 'p1',
      lineup: [
        { id: 'p1', name: 'Alice', color: '#00e5ff', weapon: 'rifle' },
        { id: 'p2', name: 'Bob',   color: '#ff2e4c', weapon: 'rifle' }
      ]
    });
    const bob = eng.avatars.get('p2');

    // First pose snaps cleanly (no slide from SPAWN_POINTS[0] or spawn ring!)
    eng.setRemotePose('p2', { x: 12, z: -8, yaw: 0.5, pitch: 0, hp: 100, a: 1, w: 'rifle', seq: 1 });
    assert.strictEqual(bob.x, 12);
    assert.strictEqual(bob.z, -8);

    // Sub-5cm jitter while friend stands still
    eng.setRemotePose('p2', { x: 12.02, z: -8.02, yaw: 0.5, pitch: 0, hp: 100, a: 1, w: 'rifle', seq: 1 });
    for (let i = 0; i < 30; i++) {
      eng._updateAvatars(0.016, 1000 + i * 16);
    }
    assert.strictEqual(bob.x, 12.02, 'snaps inside 5cm deadzone');
    assert.strictEqual(bob.z, -8.02);
    assert.strictEqual(bob.moving, 0, 'idle avatar moving === 0');
    assert.strictEqual(bob.movePhase, 0, 'idle avatar movePhase === 0');
    assert.strictEqual(bob.legL.rotation.x, 0, 'left leg completely still');
    assert.strictEqual(bob.legR.rotation.x, 0, 'right leg completely still');
    assert.strictEqual(bob.body.position.y, 0, 'body bob completely zero');
  });

  await test('MatchNet sendPose / _sanitizePose / sendHitAck preserve seq accurately', () => {
    const sent = [];
    const tr = {
      on() { return () => {}; },
      broadcast(topic, payload) { sent.push({ topic, payload }); return 'm1'; },
      sendTo(to, topic, payload) { sent.push({ to, topic, payload }); return 'm2'; }
    };
    const mc = new N.MatchNet({
      transport: tr, room: 'R1', selfId: 'a', mc: 'M1',
      lineup: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
    });
    mc.sendPose({ x: 1, z: 2, yaw: 0, pitch: 0, hp: 82, alive: true, weapon: 'rifle', seq: 4, kills: 1, deaths: 0, name: 'A', color: '#00e5ff' });
    assert.strictEqual(sent[0].payload.seq, 4);
    const san = mc._sanitizePose({ x: 1, z: 2, hp: 82, a: 1, w: 'rifle', seq: 0 }, 'b');
    assert.strictEqual(san.seq, 0, 'seq: 0 preserved distinctly');
    const sanLegacy = mc._sanitizePose({ x: 1, z: 2, hp: 82, a: 1, w: 'rifle' }, 'b');
    assert.strictEqual(sanLegacy.seq, undefined, 'legacy missing seq remains undefined');
    mc.sendHitAck('b', { hitId: 'h1', dmg: 18, hp: 82, seq: 5, killed: false, head: false, w: 'rifle' });
    assert.strictEqual(sent[1].payload.seq, 5);
  });

  await test('app.js & game.js include hudLoop guard, smart pose throttle, and stuck-joystick/sprint resets', () => {
    const appSrc = fs.readFileSync(require.resolve('../www/js/app.js'), 'utf8');
    const gameSrc = fs.readFileSync(require.resolve('../www/js/game.js'), 'utf8');
    assert.ok(appSrc.includes('if (!_hudLoopRunning)'), 'duplicate hudLoop guard present');
    assert.ok(appSrc.includes('minInterval = (moved || sigChanged) ? 160 : 700'), 'adaptive pose throttle present');
    assert.ok(appSrc.includes("joyZone.addEventListener('lostpointercapture'"), 'joystick lostpointercapture reset present');
    assert.ok(appSrc.includes("window.addEventListener('blur', joyReset)"), 'joystick blur reset present');
    assert.ok(gameSrc.includes('this.touchSprint = false;'), 'touchSprint reset present in game.js');
  });

  console.log('\nALL ' + passed + ' GHOST-MOVE & HP-SEQ TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
