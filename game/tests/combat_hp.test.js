/*
 * Kuriniji War — Automated Target-Lock & HP Decrease Verification Suite
 * Tests:
 *   1. MatchNet.sendHit -> victim onHit (verifies `w` / `weapon` fix decreases HP accurately!)
 *   2. All 6 weapons reduce opponent HP down to 0 and trigger kill
 *   3. Shotgun pellets & Rocket splash damage calculations
 *   4. AR Tag Friends strict no-wallhack gate (blank wall = no lock, beacon = lock + hit)
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');
const VisionAR = require('../www/js/vision-ar.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS  ' + name);
  } catch (err) {
    console.error('FAIL  ' + name + '\n  ' + err.stack);
    process.exitCode = 1;
  }
}

// Helper matching app.js mc.onHit victim handler
function makeVictim(id, initialHp) {
  return {
    id: id,
    hp: initialHp == null ? 100 : initialHp,
    alive: true,
    deaths: 0,
    applyHit(p) {
      const wid = S.WEAPON_MAP[p.w] ? p.w : (S.WEAPON_MAP[p.weapon] ? p.weapon : S.DEFAULT_WEAPON);
      const dmg = S.computeHitDamage(wid, p);
      if (dmg <= 0) return 0;
      this.hp = Math.max(0, this.hp - dmg);
      if (this.hp <= 0 && this.alive) { this.alive = false; this.deaths++; }
      return dmg;
    }
  };
}

// Mini in-memory bus connecting two MatchNet peers
function makePair() {
  const listeners = { a: [], b: [] };
  const mkTransport = (me, other) => ({
    on(cb) { listeners[me].push(cb); return () => {}; },
    broadcast(topic, payload) {
      listeners[other].forEach(cb => cb({ type: 'data', topic, payload, from: me }));
    },
    sendTo(dst, topic, payload) {
      if (dst === other) listeners[other].forEach(cb => cb({ type: 'message', topic, payload, from: me }));
    }
  });
  const lineup = [
    { id: 'a', name: 'ALPHA', color: '#00e5ff', weapon: 'rifle' },
    { id: 'b', name: 'BRAVO', color: '#ff6a3d', weapon: 'pistol' }
  ];
  const netA = new N.MatchNet({ transport: mkTransport('a', 'b'), selfId: 'a', mc: 'M1', lineup, callbacks: {} });
  const netB = new N.MatchNet({ transport: mkTransport('b', 'a'), selfId: 'b', mc: 'M1', lineup, callbacks: {} });
  netA.start(); netB.start();
  return { netA, netB };
}

test('MatchNet sendHit -> onHit decreases victim HP with `w` payload key (regression test)', () => {
  const { netA, netB } = makePair();
  const victimB = makeVictim('b', 100);
  let received = null;
  netB.callbacks.onHit = (p) => { received = p; victimB.applyHit(p); };

  netA.sendHit('b', { hitId: 'h1', weapon: 'pistol', bodyHits: 1, headHits: 0, fromName: 'ALPHA' });
  assert.ok(received, 'victim must receive hit packet');
  assert.strictEqual(received.w, 'pistol', 'packet must carry `w` key');
  assert.strictEqual(received.weapon, 'pistol', 'packet must also carry `weapon` key');
  assert.strictEqual(victimB.hp, 74, 'pistol body hit (26) must drop HP from 100 -> 74');
  assert.strictEqual(victimB.alive, true);
});

test('all 6 weapons decrease enemy HP accurately and kill at 0', () => {
  S.WEAPON_ORDER.forEach((wid) => {
    const w = S.WEAPON_MAP[wid];
    const { netA, netB } = makePair();
    const victim = makeVictim('b', 100);
    netB.callbacks.onHit = (p) => victim.applyHit(p);

    let shots = 0;
    while (victim.alive && shots < 20) {
      shots++;
      netA.sendHit('b', {
        hitId: 'h' + wid + shots, weapon: wid,
        bodyHits: wid === 'shotgun' ? 4 : 1, headHits: 0, fromName: 'ALPHA'
      });
    }
    assert.strictEqual(victim.alive, false, wid + ' must eliminate enemy within 20 hits');
    assert.strictEqual(victim.hp, 0, wid + ' must drop HP to exact 0');
    assert.strictEqual(victim.deaths, 1, wid + ' must increment deaths to 1');
    assert.ok(w.dmg > 0);
  });
});

test('headshot deals more damage than body shot for precision guns', () => {
  const body = makeVictim('b', 100);
  const head = makeVictim('b', 100);
  const bodyDmg = body.applyHit({ w: 'pistol', bodyHits: 1, headHits: 0 });
  const headDmg = head.applyHit({ w: 'pistol', bodyHits: 0, headHits: 1 });
  assert.ok(headDmg > bodyDmg, `head (${headDmg}) must exceed body (${bodyDmg})`);
  assert.strictEqual(head.hp, 100 - headDmg);
});

test('rocket splash reduces HP inversely with distance and clamps outside radius', () => {
  const closeV = makeVictim('b', 100);
  const farV = makeVictim('b', 100);
  const outV = makeVictim('b', 100);
  const dClose = closeV.applyHit({ w: 'launcher', bodyHits: 0, headHits: 0, splashDist: 0.5 });
  const dFar   = farV.applyHit({ w: 'launcher', bodyHits: 0, headHits: 0, splashDist: 4.5 });
  const dOut   = outV.applyHit({ w: 'launcher', bodyHits: 0, headHits: 0, splashDist: 10.0 });
  assert.ok(dClose > dFar && dFar > 0, 'closer blast must hurt more');
  assert.strictEqual(dOut, 0, 'outside blast radius must deal 0');
  assert.strictEqual(outV.hp, 100);
});

test('MatchNet sendArTag delivers live rear-camera tag HP drop to friend', () => {
  const { netA, netB } = makePair();
  const friendB = makeVictim('b', 100);
  netB.callbacks.onArTag = (p) => {
    friendB.hp = Math.max(0, friendB.hp - p.dmg);
    if (friendB.hp <= 0) friendB.alive = false;
  };
  netA.sendArTag({ name: 'ALPHA', weapon: 'rifle', color: '#00e5ff', conf: 88, head: false, dmg: 19 }, 'b');
  assert.strictEqual(friendB.hp, 81, 'AR Tag hit must drop friend HP from 100 -> 81');
  // Untargeted call (no targetId) MUST send nothing and leave friend HP untouched!
  assert.strictEqual(netA.sendArTag({ name: 'ALPHA', weapon: 'sniper', color: '#00e5ff', conf: 95, head: true, dmg: 85 }), '');
  assert.strictEqual(friendB.hp, 81, 'untargeted press FIRE must deal ZERO damage');
  netA.sendArTag({ name: 'ALPHA', weapon: 'sniper', color: '#00e5ff', conf: 95, head: true, dmg: 85 }, 'b');
  assert.strictEqual(friendB.hp, 0);
  assert.strictEqual(friendB.alive, false);
});

test('KWVisionAR hides lock on blank wall and locks onto visible bright beacon in crosshair', () => {
  const W = 128, H = 96;
  const buf = new Uint8ClampedArray(W * H * 4);
  const fillBg = (r, g, b) => {
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = r; buf[i * 4 + 1] = g; buf[i * 4 + 2] = b; buf[i * 4 + 3] = 255;
    }
  };

  // Inject mock offscreen canvas context so we test real detection math in Node!
  VisionAR.state.canvas = { width: W, height: H };
  VisionAR.state.ctx = {
    drawImage() {},
    getImageData() { return { data: buf }; }
  };
  VisionAR.setEnabled(true);
  const fakeVideo = { readyState: 4 };

  // 1. Blank gray wall (hidden shooter) -> MUST NOT lock!
  fillBg(88, 92, 98);
  const tWall = VisionAR.analyze(fakeVideo, 1000, '#ff3b5c');
  assert.strictEqual(tWall.visible, false, 'blank wall must not show a target');
  assert.strictEqual(tWall.inCrosshair, false);

  // 2. Bright CYAN shooter beacon centered in rear camera -> MUST lock!
  for (let y = 32; y < 64; y++) {
    for (let x = 52; x < 76; x++) {
      const p = (y * W + x) * 4;
      buf[p] = 0; buf[p + 1] = 229; buf[p + 2] = 255; buf[p + 3] = 255;
    }
  }
  const tLock = VisionAR.analyze(fakeVideo, 1200, '#ff3b5c');
  assert.strictEqual(tLock.visible, true, 'visible beacon must be detected');
  assert.strictEqual(tLock.inCrosshair, true, 'centered beacon must lock in crosshair');
  assert.strictEqual(tLock.kind, 'BEACON');
  assert.ok(tLock.conf >= 60, 'lock confidence should be strong, got ' + tLock.conf);

  // 3. Shooter hides behind wall again -> lock MUST drop immediately after grace window!
  fillBg(88, 92, 98);
  const tHidden = VisionAR.analyze(fakeVideo, 1800, '#ff3b5c');
  assert.strictEqual(tHidden.visible, false, 'hidden shooter must vanish IMMEDIATELY with zero ghost lock');
});

console.log('\n' + passed + ' passed, ' + (process.exitCode ? 'FAILED' : '0 failed'));
