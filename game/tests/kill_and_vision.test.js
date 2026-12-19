/*
 * Kuriniji War — Kill/Death Display Name & Upgraded AR Object Detection Tests
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const V = require('../www/js/vision-ar.js');

const W = 128, H = 96;
function makeFrame(paintFn) {
  const buf = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const [r, g, b] = paintFn(x, y);
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
    }
  }
  return buf;
}

function attachMockCanvas(frameRef) {
  V.state.canvas = { width: W, height: H };
  V.state.ctx = {
    drawImage() {},
    getImageData() { return { data: frameRef.data }; }
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS  ' + name);
}

test('formatKillMessage clearly names killer, victim, weapon & headshot for killer/victim/spectator', () => {
  const killer = S.formatKillMessage('Alice', 'Bob', 'pistol', true, { isSelfKiller: true });
  assert.strictEqual(killer.pill, 'YOU KILLED Bob · Pulse Pistol');
  assert.strictEqual(killer.banner, 'BOB ELIMINATED!');

  const victim = S.formatKillMessage('Alice', 'Bob', 'pistol', true, { isSelfVictim: true });
  assert.strictEqual(victim.pill, 'KILLED BY Alice · Pulse Pistol');
  assert.strictEqual(victim.banner, 'KILLED BY ALICE');
  assert.strictEqual(victim.respawn, 'Killed by Alice · Pulse Pistol [HEADSHOT]');

  const spec = S.formatKillMessage('Alice', 'Bob', 'rifle', false, {});
  assert.strictEqual(spec.pill, 'Alice KILLED Bob · Vector Rifle');
  assert.strictEqual(spec.banner, '');
});

test('KWVisionAR rejects blank wall & pure white overhead ceiling glare', () => {
  const f = { data: makeFrame(() => [110, 110, 112]) };
  attachMockCanvas(f);
  V.setEnabled(true);
  const video = { readyState: 4 };
  V.analyze(video, 1000, '#ff3b5c');
  let r = V.analyze(video, 1100, '#ff3b5c');
  assert.strictEqual(r.visible, false, 'blank wall must not lock');

  // Add bright white overhead ceiling glare patch (no color, no motion after settle)
  f.data = makeFrame((x, y) => (x > 48 && x < 80 && y > 24 && y < 56) ? [252, 252, 252] : [110, 110, 112]);
  for (let t = 1200; t <= 2200; t += 100) r = V.analyze(video, t, '#ff3b5c');
  assert.strictEqual(r.visible, false, 'static white ceiling glare must be rejected');
});

test('KWVisionAR locks glowing cyan beacon and clears immediately behind blank wall (no ghost lock)', () => {
  const f = { data: makeFrame((x, y) => (x >= 52 && x <= 76 && y >= 32 && y <= 64) ? [0, 229, 255] : [100, 100, 105]) };
  attachMockCanvas(f);
  V.reset();
  V.setEnabled(true);
  const video = { readyState: 4 };
  let r = V.analyze(video, 100, '#ff3b5c');
  assert.strictEqual(r.visible, true);
  assert.strictEqual(r.kind, 'BEACON');
  assert.strictEqual(r.inCrosshair, true);

  // Person hides behind blank wall
  f.data = makeFrame(() => [100, 100, 105]);
  V.analyze(video, 200, '#ff3b5c');
  r = V.analyze(video, 700, '#ff3b5c');
  assert.strictEqual(r.visible, false, 'occluded blank wall must immediately hide lock');
});

test('KWVisionAR detects moving vertical PERSON (skin face + dark torso) & holds briefly when aiming', () => {
  const f = { data: makeFrame(() => [90, 95, 105]) };
  attachMockCanvas(f);
  V.setEnabled(true);
  const video = { readyState: 4 };
  V.analyze(video, 100, '#00e5ff'); // baseline empty wall

  // Person enters frame in center: warm skin-tone face (210,160,130) + dark torso below
  assert.strictEqual(V.isSkinPixel(210, 160, 130, 170), true, 'skin helper matches face tone');
  f.data = makeFrame((x, y) => {
    if (x >= 54 && x <= 74 && y >= 24 && y <= 46) return [210, 160, 130]; // face
    if (x >= 48 && x <= 80 && y >= 47 && y <= 84) return [28, 32, 38];    // dark jacket/torso
    return [90, 95, 105];
  });
  const r1 = V.analyze(video, 200, '#00e5ff');
  assert.strictEqual(r1.visible, true, 'entering vertical person must be detected');
  assert.ok(r1.kind === 'PERSON' || r1.kind === 'SHOOTER');
  assert.strictEqual(r1.inCrosshair, true);

  // Person pauses to aim (same pixels!) -> adaptive bgLuma EMA keeps them locked!
  const r2 = V.analyze(video, 320, '#00e5ff');
  assert.strictEqual(r2.visible, true, 'adaptive background keeps stationary aimer locked');
});

test('KWVisionAR rejects violent whip-pan camera shake', () => {
  const f = { data: makeFrame(() => [40, 40, 40]) };
  attachMockCanvas(f);
  V.setEnabled(true);
  const video = { readyState: 4 };
  V.analyze(video, 100, '#00e5ff');
  // Sudden massive full-frame brightness jump (globalDiff > 26)
  f.data = makeFrame(() => [210, 210, 210]);
  const r = V.analyze(video, 200, '#00e5ff');
  assert.strictEqual(r.visible, false, 'whip-pan must not trigger fake shooter lock');
});

test('KWVisionAR rejects off-center opponent beacon (must aim reticle directly on target!)', () => {
  const lineup = [
    { id: 'alice',   name: 'Alice',   color: '#22e578' },
    { id: 'bob',     name: 'Bob',     color: '#ff3b5c' },
    { id: 'charlie', name: 'Charlie', color: '#00e5ff' }
  ];
  V.setRosterPlayers(lineup, 'alice');
  V.reset();
  V.setEnabled(true);
  const video = { readyState: 4 };

  // Bob's RED beacon is OFF TO THE LEFT (x: 10..34, far from center reticle x: 50..78)
  const f = { data: makeFrame((x, y) => (x >= 10 && x <= 34 && y >= 32 && y <= 64) ? [255, 59, 92] : [90, 90, 95]) };
  attachMockCanvas(f);
  const off = V.analyze(video, 100, '#22e578');
  assert.strictEqual(off.inCrosshair, false, 'off-center opponent MUST NOT lock crosshair');
  assert.strictEqual(off.targetId, '', 'off-center opponent MUST NOT resolve targetId for firing');

  // Now Bob moves dead-center under crosshair -> resolves strictly to bob!
  f.data = makeFrame((x, y) => (x >= 52 && x <= 76 && y >= 32 && y <= 64) ? [255, 59, 92] : [90, 90, 95]);
  const hit = V.analyze(video, 200, '#22e578');
  assert.strictEqual(hit.visible, true);
  assert.strictEqual(hit.inCrosshair, true);
  assert.strictEqual(hit.targetId, 'bob', 'dead-center red beacon must resolve EXACTLY to bob');
  assert.strictEqual(hit.targetName, 'Bob');
  V.setRosterPlayers([], '');
});

console.log('\n' + passed + ' passed, 0 failed');
