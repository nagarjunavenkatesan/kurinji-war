/*
 * Kuriniji War — 10-Player Exact Target Identification & Reliable Hit Delivery Tests
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');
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

function makeTenPlayers() {
  const names = ['Alice', 'Bob', 'Cara', 'Dan', 'Eli', 'Fay', 'Gus', 'Hana', 'Ian', 'Joy'];
  return names.map((nm, i) => ({
    id: 'p' + (i + 1),
    name: nm,
    color: S.PLAYER_COLORS[i],
    weapon: 'rifle',
    joinTs: 1000 + i
  }));
}

let passed = 0;
const asyncTests = [];
function test(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') {
    asyncTests.push(r.then(() => { passed++; console.log('PASS  ' + name); }));
  } else {
    passed++;
    console.log('PASS  ' + name);
  }
}

test('All 10 players receive 10 UNIQUE slot codes (P01..P10) and 10 UNIQUE 2-hue optical pairs', () => {
  const lineup = makeTenPlayers();
  // Shuffled input order still produces the exact same tags on every phone!
  const shuffled = lineup.slice().reverse();
  const tagsA = S.assignOpticalTags(lineup);
  const tagsB = S.assignOpticalTags(shuffled);

  const codes = new Set();
  const pairs = new Set();
  for (const p of lineup) {
    assert.strictEqual(tagsA[p.id].code, tagsB[p.id].code, 'deterministic slot code across devices');
    assert.strictEqual(tagsA[p.id].pairKey, tagsB[p.id].pairKey, 'deterministic 2-hue pair across devices');
    assert.notStrictEqual(tagsA[p.id].topId, tagsA[p.id].botId, 'top and bottom hues must differ');
    codes.add(tagsA[p.id].code);
    pairs.add(tagsA[p.id].pairKey);
  }
  assert.strictEqual(codes.size, 10, '10 unique P01..P10 codes');
  assert.strictEqual(pairs.size, 10, '10 unique 2-hue vertical pairs');
});

test('10-player 2-Hue Optical Pair lock identifies exact player #7 (Gus) even in dim/warm lighting', () => {
  const lineup = makeTenPlayers();
  const tags = S.assignOpticalTags(lineup);
  const gus = tags.p7; // P07: RED / MAGENTA
  V.setRosterPlayers(lineup, 'p1');
  V.reset();
  V.setEnabled(true);

  // Simulate dim indoor camera (-35% brightness + slight warm cast)
  const dim = ([r, g, b]) => [
    Math.min(255, Math.round(r * 0.65 + 10)),
    Math.min(255, Math.round(g * 0.62 + 6)),
    Math.min(255, Math.round(b * 0.62 + 2))
  ];
  const topCol = dim([S.OPTICAL_HUE_MAP[gus.topId].r, S.OPTICAL_HUE_MAP[gus.topId].g, S.OPTICAL_HUE_MAP[gus.topId].b]);
  const botCol = dim([S.OPTICAL_HUE_MAP[gus.botId].r, S.OPTICAL_HUE_MAP[gus.botId].g, S.OPTICAL_HUE_MAP[gus.botId].b]);

  const f = {
    data: makeFrame((x, y) => {
      if (x >= 52 && x <= 76 && y >= 28 && y < 48) return topCol;
      if (x >= 52 && x <= 76 && y >= 48 && y <= 68) return botCol;
      return [65, 62, 58]; // dim warm wall
    })
  };
  attachMockCanvas(f);
  const t = V.analyze({ readyState: 4 }, 100, '#00e5ff');
  assert.strictEqual(t.visible, true);
  assert.strictEqual(t.inCrosshair, true);
  assert.strictEqual(t.matchType, 'PAIR', 'must lock via 2-hue PAIR');
  assert.strictEqual(t.targetId, 'p7', 'must resolve EXACTLY to Gus (p7)');
  assert.strictEqual(t.targetCode, 'P07');
  assert.strictEqual(t.targetName, 'Gus');
  V.setRosterPlayers([], '');
});

test('Anti-hijack: bright P02 on LEFT edge NEVER steals shot from P07 in CENTER crosshair', () => {
  const lineup = makeTenPlayers();
  const tags = S.assignOpticalTags(lineup);
  const p2 = tags.p2; // GREEN / MAGENTA
  const p7 = tags.p7; // RED / MAGENTA
  V.setRosterPlayers(lineup, 'p1');
  V.reset();
  V.setEnabled(true);

  const rgb = (id) => [S.OPTICAL_HUE_MAP[id].r, S.OPTICAL_HUE_MAP[id].g, S.OPTICAL_HUE_MAP[id].b];
  const f = {
    data: makeFrame((x, y) => {
      // Bright huge P02 phone on LEFT edge (x: 4..30)
      if (x >= 4 && x <= 30 && y >= 18 && y < 48) return rgb(p2.topId);
      if (x >= 4 && x <= 30 && y >= 48 && y <= 78) return rgb(p2.botId);
      // P07 standing directly inside CENTER crosshair (x: 54..74)
      if (x >= 54 && x <= 74 && y >= 30 && y < 48) return rgb(p7.topId);
      if (x >= 54 && x <= 74 && y >= 48 && y <= 66) return rgb(p7.botId);
      return [75, 78, 84];
    })
  };
  attachMockCanvas(f);
  const t = V.analyze({ readyState: 4 }, 100, '#00e5ff');
  assert.strictEqual(t.inCrosshair, true);
  assert.strictEqual(t.targetId, 'p7', 'MUST hit P07 in crosshair — NEVER hijacked by P02 on left edge!');
  assert.strictEqual(t.targetCode, 'P07');
  V.setRosterPlayers([], '');
});

test('Ambiguity guard: overlapping similar hues refuse to guess the wrong friend', () => {
  // Two opponents with intentionally identical red color
  const lineup = [
    { id: 'me', name: 'Me', color: '#00e5ff', joinTs: 1 },
    { id: 'f1', name: 'Friend1', color: '#ff3b5c', joinTs: 2 },
    { id: 'f2', name: 'Friend2', color: '#ff4255', joinTs: 3 }
  ];
  V.setRosterPlayers(lineup, 'me');
  V.reset();
  V.setEnabled(true);

  const f = {
    data: makeFrame((x, y) => (x >= 54 && x <= 74 && y >= 32 && y <= 64) ? [255, 60, 88] : [80, 80, 84])
  };
  attachMockCanvas(f);
  const t = V.analyze({ readyState: 4 }, 100, '#00e5ff');
  assert.strictEqual(t.targetId, '', 'must NOT guess wrong friend when 2 players match identically');
  assert.strictEqual(t.matchType, 'AMBIGUOUS', 'must clearly flag AMBIGUOUS state');
  V.setRosterPlayers([], '');
});

test('10-player reliable hit delivery: dropped first AR Tag packet retries, damages ONLY p7 ONCE, ACKs with RTT', async () => {
  const lineup = makeTenPlayers();
  const nodes = new Map();
  const hpById = {};
  const seenById = {};
  let dropNextArTagToP7 = true;
  let deliverCountP7 = 0;
  let ackCountP1 = 0;
  let lastAck = null;

  function mkTransport(id) {
    const ls = new Set();
    const tr = {
      on(cb) { ls.add(cb); return () => ls.delete(cb); },
      _emit(evt) { ls.forEach((cb) => cb(evt)); },
      broadcast(topic, payload) {
        nodes.forEach((peer, pid) => {
          if (pid === id) return;
          peer.tr._emit({ type: 'data', topic, payload, from: id, hops: 1 });
        });
        return 'b';
      },
      sendTo(dst, topic, payload) {
        if (dst === 'p7' && topic === 'game/ar_tag' && dropNextArTagToP7) {
          dropNextArTagToP7 = false; // simulate dropped Wi-Fi / 4G packet!
          return 'dropped';
        }
        const peer = nodes.get(dst);
        if (peer) peer.tr._emit({ type: 'message', topic, payload, from: id, hops: 1 });
        return 'ok';
      }
    };
    return tr;
  }

  for (const p of lineup) {
    hpById[p.id] = 100;
    seenById[p.id] = new Set();
    const tr = mkTransport(p.id);
    const mc = new N.MatchNet({ transport: tr, selfId: p.id, mc: 'm10', lineup });
    mc.callbacks = {
      onArTag(payload, from) {
        if (seenById[p.id].has(payload.hitId)) {
          mc.sendHitAck(from, { hitId: payload.hitId, dmg: 0, hp: hpById[p.id], killed: false, head: !!payload.head, w: payload.w });
          return;
        }
        seenById[p.id].add(payload.hitId);
        deliverCountP7++;
        const dmg = S.WEAPON_MAP[payload.w].dmg;
        hpById[p.id] = Math.max(0, hpById[p.id] - dmg);
        mc.sendHitAck(from, { hitId: payload.hitId, dmg, hp: hpById[p.id], killed: hpById[p.id] <= 0, head: false, w: payload.w });
      },
      onHitAck(ack) {
        if (p.id === 'p1') { ackCountP1++; lastAck = ack; }
      }
    };
    mc.start();
    nodes.set(p.id, { tr, mc });
  }

  // Shooter p1 fires rifle at p7 (1st packet dropped!)
  nodes.get('p1').mc.sendArTag({ hitId: 'ar-retry-1', weapon: 'rifle', conf: 96, dmg: 19 }, 'p7');
  assert.strictEqual(hpById.p7, 100, 'first packet was dropped');

  // Wait for automatic retry (220ms)
  await new Promise((res) => setTimeout(res, 380));

  assert.strictEqual(hpById.p7, 81, 'p7 MUST lose exact 19 HP after retry!');
  assert.strictEqual(deliverCountP7, 1, 'no double damage allowed');
  assert.strictEqual(ackCountP1, 1, 'p1 MUST receive authoritative hit_ack');
  assert.strictEqual(lastAck.hp, 81);
  assert.ok(lastAck.rttMs >= 200, 'RTT accurately measured');

  // ALL other 9 players untouched at 100 HP!
  for (const p of lineup) {
    if (p.id !== 'p7') assert.strictEqual(hpById[p.id], 100, p.id + ' must remain untouched at 100 HP');
    nodes.get(p.id).mc.stop();
  }
});

Promise.all(asyncTests).then(() => {
  console.log('\n' + passed + ' passed, 0 failed');
}).catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
