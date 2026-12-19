/*
 * Kuriniji War — AR Tag Friends vs Virtual (VR) Mode HP Parity Tests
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

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS  ' + name);
}

(async () => {
  await test('AR Tag Friends _initOnline spawns opponent directly ahead (5.5m) for 2 players & ring (6.5m) for 4 players', () => {
    const proto = loadRemoteWithMockEngine();
    const made = [];
    const eng = Object.assign(Object.create(proto), {
      arTagMode: true,
      mode: 'ar',
      time: 100,
      avatars: new Map(),
      _clearAvatars() { this.avatars.clear(); },
      _clearFx() {},
      _resetLoadout(w) { this.weapon = w || 'rifle'; },
      respawnLocal(sp) { this.player = { x: sp.x, z: sp.z, yaw: sp.yaw, pitch: 0, hp: 100, alive: true }; },
      _makeAvatar(info, sp) {
        const av = { id: info.id, name: info.name, color: info.color, weapon: info.weapon, x: sp.x, z: sp.z, yaw: sp.yaw, tx: sp.x, tz: sp.z, hp: 100, alive: true };
        this.avatars.set(info.id, av);
        made.push(av);
        return av;
      },
      _cb() {}
    });

    // 2-player AR Tag Friends
    eng._initOnline({
      selfId: 'p1',
      lineup: [
        { id: 'p1', name: 'Alice', color: '#00e5ff', weapon: 'rifle', joinTs: 1 },
        { id: 'p2', name: 'Bob',   color: '#ff2e4c', weapon: 'pistol', joinTs: 2 }
      ]
    });
    assert.strictEqual(eng.avatars.size, 1, 'AR Tag MUST spawn 3D opponent target (no longer empty!)');
    const bob = eng.avatars.get('p2');
    assert.ok(Math.abs(bob.x) < 0.01 && Math.abs(bob.z - (-5.5)) < 0.01, '2-player friend stands directly ahead at (0, -5.5)');
    assert.ok(bob.name.includes('P02') && bob.name.includes('Bob'), 'nameplate shows P02 Bob');

    // Remote pose 53m away MUST NOT teleport AR target off-screen — HP & alive MUST sync!
    eng.setRemotePose('p2', { x: 0, z: 26.5, yaw: 1.2, pitch: -0.1, hp: 74, a: 1, w: 'pistol', n: 'Bob' });
    assert.strictEqual(bob.tx, 0);
    assert.strictEqual(bob.tz, -5.5, 'AR opponent stays on 5.5m combat ring');
    assert.strictEqual(bob.hp, 74, 'live HP syncs cleanly');

    // 4-player AR Tag Friends -> 3 opponents evenly spaced on 6.5m ring
    eng._initOnline({
      selfId: 'p1',
      lineup: [
        { id: 'p1', name: 'A', color: '#00e5ff', weapon: 'rifle', joinTs: 1 },
        { id: 'p2', name: 'B', color: '#ff2e4c', weapon: 'rifle', joinTs: 2 },
        { id: 'p3', name: 'C', color: '#1fe664', weapon: 'rifle', joinTs: 3 },
        { id: 'p4', name: 'D', color: '#ffe119', weapon: 'rifle', joinTs: 4 }
      ]
    });
    assert.strictEqual(eng.avatars.size, 3, '4-player AR Tag spawns all 3 opponents');
    eng.avatars.forEach((av) => {
      const r = Math.hypot(av.x, av.z);
      assert.ok(Math.abs(r - 6.5) < 0.05, 'each opponent sits on 6.5m AR ring');
    });
  });

  await test('AR combat.js falls through to VR raycast pipeline & supports 2-player back-of-phone person lock', () => {
    const src = fs.readFileSync(require.resolve('../www/js/combat.js'), 'utf8');
    assert.ok(src.includes("matchType: 'PERSON'"), 'supports 2-player person lock without requiring screen-facing beacon');
    assert.ok(src.includes('this.avatars.size > 0'), 'checks 3D AR opponent hitboxes just like VR mode');
    assert.ok(!src.includes('hasRosterTarget = !this._requireRosterTarget'), 'old hard blocker that prevented AR HP drops is removed');
    const gSrc = fs.readFileSync(require.resolve('../www/js/game.js'), 'utf8');
    assert.ok(gSrc.includes("this.mode === 'ar' && !this.arTagMode && root.KWAREnemies"), 'HUD crosshair targetLock works on AR opponents');
  });

  await test('End-to-end AR bidirectional shoot -> both sides drop HP via exact same VR hit/ack pipeline', async () => {
    const lineup = [
      { id: 'a', name: 'Alice', color: '#00e5ff', weapon: 'rifle', joinTs: 1 },
      { id: 'b', name: 'Bob',   color: '#ff2e4c', weapon: 'rifle', joinTs: 2 }
    ];
    const hp = { a: 100, b: 100 };
    const seen = { a: new Set(), b: new Set() };
    const nodes = new Map();
    for (const p of lineup) {
      const ls = new Set();
      const tr = {
        on(cb) { ls.add(cb); return () => ls.delete(cb); },
        _emit(e) { ls.forEach((cb) => cb(e)); },
        broadcast() { return 'b'; },
        sendTo(dst, topic, payload) {
          const peer = nodes.get(dst);
          if (peer) peer.tr._emit({ type: 'message', topic, payload, from: p.id, hops: 1 });
          return 'ok';
        }
      };
      const mc = new N.MatchNet({ transport: tr, selfId: p.id, mc: 'arvr1', lineup });
      mc.callbacks = {
        onHit(payload, from) {
          if (seen[p.id].has(payload.hitId)) return;
          seen[p.id].add(payload.hitId);
          const dmg = S.computeHitDamage(payload.w, payload);
          hp[p.id] = Math.max(0, hp[p.id] - dmg);
          mc.sendHitAck(from, { hitId: payload.hitId, dmg, hp: hp[p.id], killed: hp[p.id] <= 0, head: false, w: payload.w });
        },
        onHitAck() {}
      };
      mc.start();
      nodes.set(p.id, { tr, mc });
    }
    nodes.get('a').mc.sendHit('b', { hitId: 'ar-h1', weapon: 'rifle', bodyHits: 1, headHits: 0 });
    nodes.get('b').mc.sendHit('a', { hitId: 'ar-h2', weapon: 'rifle', bodyHits: 1, headHits: 0 });
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(hp.a, 81);
    assert.strictEqual(hp.b, 81);
    nodes.get('a').mc.stop();
    nodes.get('b').mc.stop();
  });

  console.log('\n' + passed + ' passed, 0 failed');
})();
