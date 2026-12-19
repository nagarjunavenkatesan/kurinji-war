/*
 * Kuriniji War — Bidirectional HP Reduction & Hit-Ack Regression Test
 * Specifically guards against the fatal bug where wireMatchNet assigned mc.onHit / mc.onPose /
 * mc.onArTag directly on MatchNet while _cb() only read this.callbacks[name]!
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const N = require('../www/js/net.js');

function makeHub() {
  const nodes = new Map();
  return function makeT(id) {
    const subs = new Set();
    const t = {
      on(cb) { subs.add(cb); return () => subs.delete(cb); },
      broadcast(topic, payload) {
        nodes.forEach((s, pid) => {
          if (pid === id) return;
          s.forEach(cb => cb({ type: 'data', topic, payload, from: id, hops: 1 }));
        });
      },
      sendTo(dst, topic, payload) {
        const s = nodes.get(dst);
        if (s) s.forEach(cb => cb({ type: 'message', topic, payload, from: id, hops: 1 }));
        return 'm-' + Math.random().toString(16).slice(2, 6);
      }
    };
    nodes.set(id, subs);
    return t;
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS  ' + name);
}

test('Direct property assignment mc.onHit / mc.onPose / mc.onHitAck works (regression test!)', () => {
  const mk = makeHub();
  const lineup = [
    { id: 'alice', name: 'Alice', color: '#00e5ff', weapon: 'pistol' },
    { id: 'bob',   name: 'Bob',   color: '#ffb347', weapon: 'rifle' }
  ];
  const mcA = new N.MatchNet({ transport: mk('alice'), selfId: 'alice', matchId: 'm1', mc: 'abc123', lineup });
  const mcB = new N.MatchNet({ transport: mk('bob'),   selfId: 'bob',   matchId: 'm1', mc: 'abc123', lineup });

  let hpA = 100, hpB = 100;
  const acksA = [], acksB = [];

  // Assign directly on instance (exact pattern that previously failed silently!)
  mcB.onHit = (p, from) => {
    const d = S.computeHitDamage(p.w, p);
    const before = hpB;
    hpB = Math.max(0, hpB - d);
    mcB.sendHitAck(from, { hitId: p.hitId, dmg: before - hpB, hp: hpB, killed: hpB === 0, head: p.headHits > 0, w: p.w });
  };
  mcA.onHit = (p, from) => {
    const d = S.computeHitDamage(p.w, p);
    const before = hpA;
    hpA = Math.max(0, hpA - d);
    mcA.sendHitAck(from, { hitId: p.hitId, dmg: before - hpA, hp: hpA, killed: hpA === 0, head: p.headHits > 0, w: p.w });
  };
  mcA.onHitAck = (p) => acksA.push(p);
  mcB.onHitAck = (p) => acksB.push(p);

  mcA.start();
  mcB.start();

  // Alice shoots Bob 4 times with Pistol (26 dmg each): 100 -> 74 -> 48 -> 22 -> 0 (KILL!)
  mcA.sendHit('bob', { hitId: 'a1', weapon: 'pistol', bodyHits: 1, headHits: 0 });
  assert.strictEqual(hpB, 74);
  mcA.sendHit('bob', { hitId: 'a2', weapon: 'pistol', bodyHits: 1, headHits: 0 });
  assert.strictEqual(hpB, 48);
  mcA.sendHit('bob', { hitId: 'a3', weapon: 'pistol', bodyHits: 1, headHits: 0 });
  assert.strictEqual(hpB, 22);
  mcA.sendHit('bob', { hitId: 'a4', weapon: 'pistol', bodyHits: 1, headHits: 0 });
  assert.strictEqual(hpB, 0);
  assert.strictEqual(acksA.length, 4);
  assert.strictEqual(acksA[3].killed, 1);
  assert.strictEqual(acksA[3].hp, 0);
  assert.strictEqual(acksA[3].dmg, 22);

  // Bob shoots Alice with Rifle (19 dmg body + headshot 30): 100 -> 81 -> 51
  mcB.sendHit('alice', { hitId: 'b1', weapon: 'rifle', bodyHits: 1, headHits: 0 });
  assert.strictEqual(hpA, 81);
  mcB.sendHit('alice', { hitId: 'b2', weapon: 'rifle', bodyHits: 0, headHits: 1 });
  assert.strictEqual(hpA, 51);
  assert.strictEqual(acksB.length, 2);
  assert.strictEqual(acksB[0].hp, 81);
  assert.strictEqual(acksB[1].hp, 51);
  assert.strictEqual(acksB[1].head, 1);

  mcA.stop();
  mcB.stop();
});

test('AR Tag Friends bidirectional tag -> HP drop -> hit_ack works', () => {
  const mk = makeHub();
  const lineup = [
    { id: 'p1', name: 'P1', color: '#00e5ff', weapon: 'pistol' },
    { id: 'p2', name: 'P2', color: '#ffb347', weapon: 'rifle' }
  ];
  const m1 = new N.MatchNet({ transport: mk('p1'), selfId: 'p1', matchId: 'm2', mc: 'tag999', lineup });
  const m2 = new N.MatchNet({ transport: mk('p2'), selfId: 'p2', matchId: 'm2', mc: 'tag999', lineup });
  let hp1 = 100, hp2 = 100, ack1 = null, ack2 = null;
  m2.onArTag = (p, from) => { hp2 = Math.max(0, hp2 - p.dmg); m2.sendHitAck(from, { hitId: p.hitId, dmg: p.dmg, hp: hp2, killed: hp2 === 0, head: p.head, w: p.w }); };
  m1.onArTag = (p, from) => { hp1 = Math.max(0, hp1 - p.dmg); m1.sendHitAck(from, { hitId: p.hitId, dmg: p.dmg, hp: hp1, killed: hp1 === 0, head: p.head, w: p.w }); };
  m1.onHitAck = (p) => { ack1 = p; };
  m2.onHitAck = (p) => { ack2 = p; };
  m1.start(); m2.start();

  m1.sendArTag({ hitId: 't1', name: 'P1', weapon: 'pistol', color: '#00e5ff', conf: 90, head: true, dmg: 47 }, 'p2');
  assert.strictEqual(hp2, 53);
  assert.strictEqual(ack1.hp, 53);

  m2.sendArTag({ hitId: 't2', name: 'P2', weapon: 'rifle', color: '#ffb347', conf: 88, head: false, dmg: 19 }, 'p1');
  assert.strictEqual(hp1, 81);
  assert.strictEqual(ack2.hp, 81);

  // Untargeted press FIRE (no victim aimed at) MUST deal ZERO damage to everyone!
  assert.strictEqual(m1.sendArTag({ hitId: 't3', name: 'P1', weapon: 'sniper', conf: 99, head: true, dmg: 100 }), '');
  assert.strictEqual(hp2, 53);

  m1.stop(); m2.stop();
});

test('3-player AR Tag: aiming at Bob RED beacon ONLY damages Bob; Charlie stays at 100 HP', () => {
  const mk = makeHub();
  const lineup = [
    { id: 'alice',   name: 'Alice',   color: '#22e578', weapon: 'pistol' },
    { id: 'bob',     name: 'Bob',     color: '#ff3b5c', weapon: 'rifle' },
    { id: 'charlie', name: 'Charlie', color: '#00e5ff', weapon: 'smg' }
  ];
  const mA = new N.MatchNet({ transport: mk('alice'),   selfId: 'alice',   matchId: 'm3', mc: 'tri123', lineup });
  const mB = new N.MatchNet({ transport: mk('bob'),     selfId: 'bob',     matchId: 'm3', mc: 'tri123', lineup });
  const mC = new N.MatchNet({ transport: mk('charlie'), selfId: 'charlie', matchId: 'm3', mc: 'tri123', lineup });
  let bobHp = 100, charlieHp = 100;
  mB.onArTag = (p) => { bobHp = Math.max(0, bobHp - p.dmg); };
  mC.onArTag = (p) => { charlieHp = Math.max(0, charlieHp - p.dmg); };
  mA.start(); mB.start(); mC.start();

  // Alice hits Bob ONLY
  mA.sendArTag({ hitId: 'only-bob', name: 'Alice', weapon: 'pistol', color: '#ff3b5c', conf: 95, head: false, dmg: 26 }, 'bob');
  assert.strictEqual(bobHp, 74, 'aimed target Bob MUST lose HP');
  assert.strictEqual(charlieHp, 100, 'untargeted Charlie MUST stay at 100 HP!');

  mA.stop(); mB.stop(); mC.stop();
});

console.log('\n' + passed + ' passed, 0 failed');
