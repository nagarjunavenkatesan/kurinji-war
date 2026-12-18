'use strict';

/** Pure-logic tests for game/www/js/shared.js (run with: node tests/logic.test.js). */
const assert = require('node:assert/strict');
const S = require('../www/js/shared.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS  ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL  ' + name + ': ' + (err && err.message));
    console.log(err && err.stack);
  }
}

test('weapon table: 6 distinct guns with complete, sane stats', () => {
  assert.equal(S.WEAPONS.length, 6);
  assert.deepEqual(S.WEAPON_ORDER, ['pistol', 'rifle', 'smg', 'shotgun', 'sniper', 'launcher']);
  const ids = new Set();
  for (const w of S.WEAPONS) {
    assert.ok(!ids.has(w.id)); ids.add(w.id);
    assert.ok(w.name && w.cls && w.desc);
    for (const k of ['rpm', 'dmg', 'headMult', 'pellets', 'spread', 'range', 'mag', 'reload', 'kick']) {
      assert.ok(typeof w[k] === 'number' && w[k] > 0, `${w.id}.${k}`);
    }
    assert.ok(w.mag >= 4 && w.mag <= 40);
    assert.equal(w.bars && Object.keys(w.bars).length, 5);
  }
  assert.equal(S.WEAPON_MAP.shotgun.pellets, 8);
  assert.ok(S.WEAPON_MAP.launcher.splashRadius > 0);
  assert.ok(S.WEAPON_MAP.sniper.range >= 150);
  assert.ok(S.WEAPON_MAP.rifle.auto && S.WEAPON_MAP.smg.auto);
  assert.ok(!S.WEAPON_MAP.pistol.auto && !S.WEAPON_MAP.sniper.auto);
});

test('room codes: generation, normalization and validation', () => {
  for (let i = 0; i < 50; i++) {
    const code = S.generateRoomCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{5}$/);
    assert.equal(S.normalizeRoom(code), code);
    assert.ok(S.isValidRoom(code));
  }
  assert.equal(S.normalizeRoom(' k7q2 '), 'K7Q2');
  assert.equal(S.normalizeRoom('ab-cd!e'), 'ABCDE');
  assert.equal(S.normalizeRoom('a'), '');
  assert.equal(S.normalizeRoom('abcdefghi'), '');
  assert.ok(!S.isValidRoom('abc'));
  const id = S.randomId();
  assert.match(id, /^p[0-9a-f]{10}$/);
});

test('callsign sanitisation', () => {
  assert.equal(S.sanitizeName('  Wolf  '), 'Wolf');
  assert.equal(S.sanitizeName('<script>\u0000'), 'script');
  assert.equal(S.sanitizeName(''), 'Operator');
  assert.equal(S.sanitizeName('ABCDEFGHIJKLMNOPQRSTUVWXYZ').length, 14);
});

test('roster: deterministic (joinTs,id) order and hard cap of 10', () => {
  const players = [];
  for (let i = 0; i < 14; i++) {
    players.push({ id: 'p' + String(13 - i).padStart(2, '0'), name: 'P' + i, joinTs: 1000 + ((i * 7) % 5) * 10 });
  }
  const r1 = S.computeRoster(players);
  const r2 = S.computeRoster(players.slice().reverse());
  assert.equal(r1.roster.length, S.MAX_PLAYERS);
  assert.equal(r1.waiting.length, 4);
  assert.deepEqual(r1.roster.map(p => p.id), r2.roster.map(p => p.id));
  // ordering check (joinTs asc, id asc)
  for (let i = 1; i < r1.roster.length; i++) {
    const a = r1.roster[i - 1], b = r1.roster[i];
    assert.ok(a.joinTs < b.joinTs || (a.joinTs === b.joinTs && a.id < b.id), 'roster order');
  }
  for (let i = 1; i < r1.waiting.length; i++) {
    const a = r1.waiting[i - 1], b = r1.waiting[i];
    assert.ok(a.joinTs < b.joinTs || (a.joinTs === b.joinTs && a.id < b.id), 'waiting order');
  }
  // every waiting player loses to every accepted player
  const last = r1.roster[r1.roster.length - 1], firstWait = r1.waiting[0];
  assert.ok(last.joinTs < firstWait.joinTs || (last.joinTs === firstWait.joinTs && last.id < firstWait.id));
  // tie-break by id only
  const tie = S.computeRoster([
    { id: 'b', joinTs: 500 }, { id: 'a', joinTs: 500 }, { id: 'c', joinTs: 499 }
  ]);
  assert.deepEqual(tie.roster.map(p => p.id), ['c', 'a', 'b']);
  // empty / garbage input
  assert.equal(S.computeRoster([]).roster.length, 0);
  assert.equal(S.computeRoster([null, {}, { id: '' }]).roster.length, 0);
});

test('haversine distance and formatting', () => {
  // Bengaluru -> Chennai ~ 290 km
  const d1 = S.haversineKm(12.9716, 77.5946, 13.0827, 80.2707);
  assert.ok(d1 > 280 && d1 < 300, 'BLR-MAA ' + d1);
  // 1 degree of latitude ~ 111.19 km
  const d2 = S.haversineKm(0, 0, 1, 0);
  assert.ok(Math.abs(d2 - 111.195) < 0.5, '1deg lat ' + d2);
  // same point = 0, symmetric
  assert.equal(S.haversineKm(12.9, 77.6, 12.9, 77.6), 0);
  assert.ok(Math.abs(S.haversineKm(10, 20, 30, 40) - S.haversineKm(30, 40, 10, 20)) < 1e-9);
  assert.equal(S.formatDistance(0), '1 m');
  assert.equal(S.formatDistance(0.42), '420 m');
  assert.equal(S.formatDistance(0.999), '999 m');
  assert.equal(S.formatDistance(2.34), '2.3 km');
  assert.equal(S.formatDistance(23.7), '24 km');
  assert.equal(S.formatDistance(null), '—');
});

test('nearby filter: radius, sort nearest-first, missing GPS handled separately', () => {
  const me = { lat: 12.9716, lon: 77.5946 };
  const peers = [
    { id: 'far', lat: 13.0827, lon: 80.2707, name: 'Far' },
    { id: 'close', lat: 12.98, lon: 77.60, name: 'Close' },
    { id: 'mid', lat: 13.02, lon: 77.64, name: 'Mid' },
    { id: 'nolan', name: 'NoGPS', count: 3 },
    { id: 'zero', lat: 0, lon: 0, name: 'NullIsland' },
    { id: 'bad', lat: 200, lon: 0, name: 'Bad' }
  ];
  const all = S.filterNearby(peers, me, 100);
  assert.deepEqual(all.located.map(p => p.id), ['close', 'mid']);
  assert.ok(all.located[0].distanceKm < all.located[1].distanceKm);
  assert.deepEqual(all.unlocated.map(p => p.id).sort(), ['bad', 'nolan', 'zero']);
  const wide = S.filterNearby(peers, me, 500);
  assert.deepEqual(wide.located.map(p => p.id), ['close', 'mid', 'far']);
  assert.ok(wide.located[2].distanceKm > 280 && wide.located[2].distanceKm < 300);
  const tight = S.filterNearby(peers, me, 0.5);
  assert.deepEqual(tight.located.map(p => p.id), []);
  // no self location -> everything unlocated (LAN fallback)
  const noLoc = S.filterNearby(peers, null, 25);
  assert.equal(noLoc.located.length, 0);
  assert.equal(noLoc.unlocated.length, 6);
  // inputs are not mutated
  assert.equal(peers[0].distanceKm, undefined);
});

test('damage: hit counts, per-weapon caps, headshots, shotgun pellets, rockets/splash', () => {
  // single rifle body / head
  assert.equal(S.computeHitDamage('rifle', { bodyHits: 1 }), 19);
  assert.equal(S.computeHitDamage('rifle', { headHits: 1 }), 30); // 19 * 1.6 = 30.4
  // forged counts are clamped to weapon max
  assert.equal(S.computeHitDamage('rifle', { bodyHits: 99 }), 19);
  assert.equal(S.computeHitDamage('rifle', { headHits: 99 }), 30);
  assert.ok(S.computeHitDamage('rifle', { headHits: 99, bodyHits: 99 }) <= S.maxDamage('rifle'));
  assert.equal(S.computeHitDamage('shotgun', { headHits: 99 }), S.maxDamage('shotgun'));
  // shotgun: 8 pellets
  assert.equal(S.computeHitDamage('shotgun', { bodyHits: 8 }), 88);
  assert.equal(S.computeHitDamage('shotgun', { bodyHits: 4, headHits: 2 }), 4 * 11 + Math.round(2 * 11 * 1.25));
  assert.equal(S.computeHitDamage('shotgun', { headHits: 20 }), S.maxDamage('shotgun'));
  assert.equal(S.maxDamage('shotgun'), Math.round(11 * 8 * 1.25));
  // sniper headshot is lethal
  assert.ok(S.computeHitDamage('sniper', { headHits: 1 }) >= 100);
  assert.equal(S.computeHitDamage('sniper', { bodyHits: 1 }), 88);
  // launcher direct hit uses dmg, no head bonus
  assert.equal(S.computeHitDamage('launcher', { bodyHits: 1 }), 72);
  assert.equal(S.computeHitDamage('launcher', { headHits: 1 }), 72);
  // splash falls off with distance and has a floor
  const near = S.computeHitDamage('launcher', { bodyHits: 0, splashDist: 0.5 });
  const mid = S.computeHitDamage('launcher', { bodyHits: 0, splashDist: 3 });
  const edge = S.computeHitDamage('launcher', { bodyHits: 0, splashDist: 5.4 });
  assert.ok(near > mid && mid > edge && edge > 0, `${near} ${mid} ${edge}`);
  assert.equal(S.computeHitDamage('launcher', { bodyHits: 0, splashDist: 6 }), 0);
  assert.equal(S.computeHitDamage('launcher', { bodyHits: 0, splashDist: -1 }), 0);
  // splash params ignored for non-launcher guns
  assert.equal(S.computeHitDamage('pistol', { bodyHits: 1, splashDist: 0 }), 26);
  // unknown weapon / garbage
  assert.equal(S.computeHitDamage('railgun', { bodyHits: 1 }), 0);
  assert.equal(S.computeHitDamage('rifle', null), 0);
  assert.equal(S.computeHitDamage('rifle', {}), 0);
  assert.equal(S.computeHitDamage('rifle', { bodyHits: -3 }), 0);
  assert.equal(S.computeHitDamage('rifle', { bodyHits: '2' }), 19);
});

test('aggregateHits: groups by victim, counts head/body and clamps shotgun pellets', () => {
  const raw = [
    { playerId: 'a', part: 'body' }, { playerId: 'b', part: 'head' }, { playerId: 'a', part: 'head' },
    { playerId: 'a', part: 'body' }, { playerId: '', part: 'body' }, null
  ];
  const agg = S.aggregateHits('shotgun', raw);
  assert.equal(agg.length, 2);
  assert.deepEqual(agg[0], { playerId: 'a', headHits: 1, bodyHits: 2 });
  assert.deepEqual(agg[1], { playerId: 'b', headHits: 1, bodyHits: 0 });
  assert.equal(S.computeHitDamage('shotgun', agg[0]), 11 * 2 + Math.round(11 * 1.25));
  // many samples on one victim are scaled down to pellet count
  const many = [];
  for (let i = 0; i < 20; i++) many.push({ playerId: 'x', part: i < 4 ? 'head' : 'body' });
  const clamped = S.aggregateHits('shotgun', many)[0];
  assert.ok(clamped.headHits + clamped.bodyHits <= 8);
  assert.ok(clamped.headHits >= 1 && clamped.bodyHits >= 4);
  assert.deepEqual(S.aggregateHits('nope', raw), []);
});

test('scores: build, sort (kills desc, deaths asc, name), self marker', () => {
  const scores = S.buildScores([
    { id: 'self', name: 'Wolf', color: '#fff', weapon: 'rifle', bot: false },
    { id: 'b1', name: 'Vex', bot: true },
    { id: 'b2', name: 'Rook', bot: true }
  ]);
  assert.equal(Object.keys(scores).length, 3);
  assert.equal(scores.b1.weapon, 'rifle');
  scores.self.kills = 5; scores.self.deaths = 2;
  scores.b2.kills = 5; scores.b2.deaths = 1;
  scores.b1.kills = 7; scores.b1.deaths = 4;
  const sorted = S.sortedScores(scores, 'self');
  assert.deepEqual(sorted.map(s => s.id), ['b1', 'b2', 'self']);
  assert.ok(sorted.find(s => s.id === 'self').isSelf);
  assert.ok(!sorted.find(s => s.id === 'b1').isSelf);
  assert.equal(S.formatTime(0), '0:00');
  assert.equal(S.formatTime(59.2), '1:00'); // ceil
  assert.equal(S.formatTime(300), '5:00');
  assert.equal(S.formatTime(-5), '0:00');
});

test('spawn points: 10 valid, unique, facing centre, inside arena', () => {
  assert.equal(S.SPAWN_POINTS.length, 10);
  const seen = new Set();
  for (const s of S.SPAWN_POINTS) {
    const key = s.x + ',' + s.z;
    assert.ok(!seen.has(key)); seen.add(key);
    assert.ok(Math.abs(s.x) <= 28 && Math.abs(s.z) <= 28, key);
    assert.ok(typeof s.yaw === 'number' && isFinite(s.yaw));
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
