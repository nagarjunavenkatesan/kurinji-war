/*
 * Kuriniji War — 3-Player Split-Brain Room Join & Simultaneous Fire E2E Tests
 * Tests ALL components working together: Multi-Broker CloudRelay, HybridTransport,
 * Lobby (auto-start guard + 3rd player join), MatchNet (retry/ACK/dedupe),
 * 10-player optical tags, weapons, scores & damage math.
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const R = require('../www/js/relay.js');
const N = require('../www/js/net.js');
const V = require('../www/js/vision-ar.js');

/** Independent MQTT broker instance keyed by URL (two distinct servers, zero cross-talk!). */
function makeSplitBrokers() {
  const roomsByUrl = new Map();
  function matchTopic(filter, topic) {
    if (filter === topic) return true;
    const fp = filter.split('/'), tp = topic.split('/');
    for (let i = 0; i < fp.length; i++) {
      if (fp[i] === '#') return true;
      if (fp[i] !== '+' && fp[i] !== tp[i]) return false;
    }
    return fp.length === tp.length;
  }
  function createWSFor(blockedUrls) {
    const blocked = new Set(blockedUrls || []);
    return class SplitWS {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.binaryType = 'arraybuffer';
        this.subs = new Set();
        this.onopen = null; this.onmessage = null; this.onerror = null; this.onclose = null;
        if (!roomsByUrl.has(url)) roomsByUrl.set(url, new Set());
        setTimeout(() => {
          if (blocked.has(url)) {
            this.readyState = 3;
            if (this.onerror) this.onerror(new Error('blocked'));
            if (this.onclose) this.onclose();
            return;
          }
          this.readyState = 1;
          roomsByUrl.get(url).add(this);
          if (this.onopen) this.onopen();
        }, 8);
      }
      send(data) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const type = bytes[0] >> 4;
        if (type === 1) {
          setTimeout(() => this._rx(new Uint8Array([0x20, 0x02, 0x00, 0x00]).buffer), 4);
        } else if (type === 8) {
          const idHi = bytes[2], idLo = bytes[3];
          const tLen = (bytes[4] << 8) | bytes[5];
          const topic = Buffer.from(bytes.subarray(6, 6 + tLen)).toString('utf8');
          this.subs.add(topic);
          setTimeout(() => this._rx(new Uint8Array([0x90, 0x03, idHi, idLo, 0x00]).buffer), 2);
        } else if (type === 10) {
          const tLen = (bytes[4] << 8) | bytes[5];
          const topic = Buffer.from(bytes.subarray(6, 6 + tLen)).toString('utf8');
          this.subs.delete(topic);
        } else if (type === 3) {
          const parsed = R.parsePackets(bytes).packets[0];
          if (parsed && parsed.type === 'PUBLISH') {
            const raw = R.encodePublish(parsed.topic, parsed.payload);
            const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
            const clients = roomsByUrl.get(this.url) || new Set();
            clients.forEach((c) => {
              if (c.readyState !== 1) return;
              for (const sub of c.subs) {
                if (matchTopic(sub, parsed.topic)) {
                  setTimeout(() => c._rx(ab), 4);
                  break;
                }
              }
            });
          }
        } else if (type === 12) {
          setTimeout(() => this._rx(new Uint8Array([0xd0, 0x00]).buffer), 2);
        } else if (type === 14) {
          this.close();
        }
      }
      _rx(ab) { if (this.readyState === 1 && this.onmessage) this.onmessage({ data: ab }); }
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        const set = roomsByUrl.get(this.url);
        if (set) set.delete(this);
        if (this.onclose) this.onclose();
      }
    };
  }
  return { createWSFor };
}

function makeDeadLan() {
  const ls = new Set();
  return {
    native: true, isAndroid: true, port: 42000,
    on(cb) { ls.add(cb); return () => ls.delete(cb); },
    start() { return { ok: true, port: 42000, localIp: '100.103.169.74' }; },
    stop() {}, addSeed() { return false; }, broadcast() {}, sendTo() {},
    getPort() { return 42000; }, getLocalIp() { return '100.103.169.74'; },
    startNearby() { return { ok: true, running: true }; }, stopNearby() {},
    isNearbyRunning() { return true; }, updatePresence() {}, getNearbyPeers() { return []; },
    getLocation() { return { ok: false }; }, hasLocationPermission() { return true; },
    requestLocationPermission() { return true; }, destroy() {}
  };
}

async function waitFor(cond, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return !!cond();
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS  ' + name);
}

(async () => {
  await test('3-player room join works even when Player 3 is on HiveMQ and Player 1 & 2 are on EMQX (dual-broker!)', async () => {
    const brokers = makeSplitBrokers();
    // P1 & P2 reach both brokers; P3 can ONLY reach HiveMQ (EMQX blocked — exact real-world Jio/Airtel split-brain!)
    const t1 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([]) }));
    const t2 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([]) }));
    const t3 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([R.BROKERS[0]]) }));

    let s1 = null, s2 = null, s3 = null;
    const l1 = new N.Lobby({ transport: t1, identity: { id: 'p1', name: 'Host', color: '#00e5ff', weapon: 'rifle' }, onUpdate: (s) => { s1 = s; } });
    const l2 = new N.Lobby({ transport: t2, identity: { id: 'p2', name: 'Two', color: '#ff2e4c', weapon: 'pistol' }, onUpdate: (s) => { s2 = s; } });
    const l3 = new N.Lobby({ transport: t3, identity: { id: 'p3', name: 'Three', color: '#1fe664', weapon: 'sniper' }, onUpdate: (s) => { s3 = s; } });

    try {
      l1.start('K7Q2X');
      await new Promise((r) => setTimeout(r, 120));
      l2.start('K7Q2X');
      assert.ok(await waitFor(() => s1 && s1.roster.length === 2 && s2 && s2.roster.length === 2, 2500), 'P1 & P2 join');

      // P3 joins on HiveMQ ONLY while P1 & P2 are primarily on EMQX!
      l3.start('K7Q2X');
      assert.ok(await waitFor(() => s1.roster.length === 3 && s2.roster.length === 3 && s3 && s3.roster.length === 3, 3500), 'ALL 3 phones MUST see 3/10 roster!');

      const ids1 = s1.roster.map((p) => p.id).sort().join(',');
      const ids3 = s3.roster.map((p) => p.id).sort().join(',');
      assert.strictEqual(ids1, 'p1,p2,p3');
      assert.strictEqual(ids3, 'p1,p2,p3');
    } finally {
      l1.leave(); l2.leave(); l3.leave();
      t1.destroy(); t2.destroy(); t3.destroy();
    }
  });

  await test('3rd player joining 1.3s after P1 & P2 both hit READY is NOT locked out by premature auto-start', async () => {
    const brokers = makeSplitBrokers();
    const t1 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([]) }));
    const t2 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([]) }));
    const t3 = new N.HybridTransport(makeDeadLan(), new R.CloudRelay({ WebSocket: brokers.createWSFor([]) }));

    let s1 = null, s3 = null, started1 = false;
    const l1 = new N.Lobby({ transport: t1, identity: { id: 'p1', name: 'Host', color: '#00e5ff', weapon: 'rifle' }, onUpdate: (s) => { s1 = s; }, onStart: () => { started1 = true; } });
    const l2 = new N.Lobby({ transport: t2, identity: { id: 'p2', name: 'Two', color: '#ff2e4c', weapon: 'pistol' } });
    const l3 = new N.Lobby({ transport: t3, identity: { id: 'p3', name: 'Three', color: '#1fe664', weapon: 'sniper' }, onUpdate: (s) => { s3 = s; } });

    try {
      l1.start('TRIO9');
      l2.start('TRIO9');
      assert.ok(await waitFor(() => s1 && s1.roster.length === 2, 2000));
      l1.setReady(true);
      l2.setReady(true);
      await new Promise((r) => setTimeout(r, 1300)); // previously auto-started at 900ms!
      assert.strictEqual(started1, false, 'must NOT lock out 3rd player at 1.3s');
      l3.start('TRIO9');
      assert.ok(await waitFor(() => s1.roster.length === 3 && s3 && s3.roster.length === 3, 2500), 'P3 joins cleanly before start');
      assert.strictEqual(s1.allReady, false, 'allReady must reset until P3 readies up');
    } finally {
      l1.leave(); l2.leave(); l3.leave();
      t1.destroy(); t2.destroy(); t3.destroy();
    }
  });

  await test('Simultaneous fire: BOTH players fire at exact same ms (even with 1 dropped packet) -> BOTH lose HP & ACK', async () => {
    const lineup = [
      { id: 'a', name: 'Alpha', color: '#00e5ff', weapon: 'pistol', joinTs: 1 },
      { id: 'b', name: 'Bravo', color: '#ff2e4c', weapon: 'pistol', joinTs: 2 }
    ];
    const nodes = new Map();
    const hp = { a: 100, b: 100 };
    const seen = { a: new Set(), b: new Set() };
    const acks = { a: [], b: [] };
    let dropFirstFromA = true;

    for (const pl of lineup) {
      const ls = new Set();
      const tr = {
        on(cb) { ls.add(cb); return () => ls.delete(cb); },
        _emit(e) { ls.forEach((cb) => cb(e)); },
        broadcast() { return 'b'; },
        sendTo(dst, topic, payload) {
          if (pl.id === 'a' && topic === 'game/hit' && dropFirstFromA) {
            dropFirstFromA = false; // drop Alpha's first shot!
            return 'dropped';
          }
          const peer = nodes.get(dst);
          if (peer) peer.tr._emit({ type: 'message', topic, payload, from: pl.id, hops: 1 });
          return 'ok';
        }
      };
      const mc = new N.MatchNet({ transport: tr, selfId: pl.id, mc: 'simf1', lineup });
      mc.callbacks = {
        onHit(p, from) {
          if (seen[pl.id].has(p.hitId)) {
            mc.sendHitAck(from, { hitId: p.hitId, dmg: 0, hp: hp[pl.id], killed: hp[pl.id] <= 0, head: false, w: p.w });
            return;
          }
          seen[pl.id].add(p.hitId);
          const dmg = S.computeHitDamage(p.w, p);
          hp[pl.id] = Math.max(0, hp[pl.id] - dmg);
          mc.sendHitAck(from, { hitId: p.hitId, dmg, hp: hp[pl.id], killed: hp[pl.id] <= 0, head: false, w: p.w });
        },
        onHitAck(ack) { acks[pl.id].push(ack); }
      };
      mc.start();
      nodes.set(pl.id, { tr, mc });
    }

    // Both fire at the EXACT same millisecond!
    nodes.get('a').mc.sendHit('b', { hitId: 'sim-a-1', weapon: 'pistol', bodyHits: 1, headHits: 0 });
    nodes.get('b').mc.sendHit('a', { hitId: 'sim-b-1', weapon: 'pistol', bodyHits: 1, headHits: 0 });

    assert.ok(await waitFor(() => hp.a === 74 && hp.b === 74 && acks.a.length >= 1 && acks.b.length >= 1, 1500),
      'BOTH Alpha and Bravo MUST lose exact 26 HP and receive ACKs!');
    nodes.get('a').mc.stop();
    nodes.get('b').mc.stop();
  });

  await test('Simultaneous fatal trade (20 HP vs 26 DMG): BOTH drop to 0 HP & receive kill ACK', async () => {
    const lineup = [
      { id: 'a', name: 'Alpha', color: '#00e5ff', weapon: 'pistol', joinTs: 1 },
      { id: 'b', name: 'Bravo', color: '#ff2e4c', weapon: 'pistol', joinTs: 2 }
    ];
    const nodes = new Map();
    const hp = { a: 20, b: 20 };
    const seen = { a: new Set(), b: new Set() };
    const acks = { a: [], b: [] };

    for (const pl of lineup) {
      const ls = new Set();
      const tr = {
        on(cb) { ls.add(cb); return () => ls.delete(cb); },
        _emit(e) { ls.forEach((cb) => cb(e)); },
        broadcast() { return 'b'; },
        sendTo(dst, topic, payload) {
          const peer = nodes.get(dst);
          if (peer) setTimeout(() => peer.tr._emit({ type: 'message', topic, payload, from: pl.id, hops: 1 }), 5);
          return 'ok';
        }
      };
      const mc = new N.MatchNet({ transport: tr, selfId: pl.id, mc: 'trade1', lineup });
      mc.callbacks = {
        onArTag(p, from) {
          if (seen[pl.id].has(p.hitId)) {
            mc.sendHitAck(from, { hitId: p.hitId, dmg: 0, hp: hp[pl.id], killed: hp[pl.id] <= 0, head: false, w: p.w });
            return;
          }
          seen[pl.id].add(p.hitId);
          const dmg = S.WEAPON_MAP[p.w].dmg;
          hp[pl.id] = Math.max(0, hp[pl.id] - dmg);
          mc.sendHitAck(from, { hitId: p.hitId, dmg, hp: hp[pl.id], killed: hp[pl.id] <= 0, head: false, w: p.w });
        },
        onHitAck(ack) { acks[pl.id].push(ack); }
      };
      mc.start();
      nodes.set(pl.id, { tr, mc });
    }

    nodes.get('a').mc.sendArTag({ hitId: 't-a', weapon: 'pistol', conf: 95, dmg: 26 }, 'b');
    nodes.get('b').mc.sendArTag({ hitId: 't-b', weapon: 'pistol', conf: 95, dmg: 26 }, 'a');

    assert.ok(await waitFor(() => hp.a === 0 && hp.b === 0 && acks.a.some((x) => x.killed) && acks.b.some((x) => x.killed), 1000),
      'BOTH must reach 0 HP and get kill ACK in a simultaneous trade!');
    nodes.get('a').mc.stop();
    nodes.get('b').mc.stop();
  });

  await test('All core game components smoke check (weapons, optical tags, AR vision, relay, scores)', () => {
    assert.strictEqual(S.WEAPONS.length, 6, '6 realistic weapons');
    assert.strictEqual(S.MIN_PLAYERS, 2);
    assert.strictEqual(S.MAX_PLAYERS, 10);
    assert.strictEqual(S.computeRunGunDamage('launcher', 3).dmg, 108, 'run gun damage scaling');
    const lineup = ['A','B','C'].map((n,i)=>({id:'u'+i,name:n,color:S.PLAYER_COLORS[i],weapon:'rifle',joinTs:i}));
    const tags = S.assignOpticalTags(lineup);
    assert.strictEqual(Object.keys(tags).length, 3);
    assert.strictEqual(typeof V.analyze, 'function');
    assert.strictEqual(typeof R.encodeGeohash, 'function');
    assert.ok(R.BROKERS.length >= 2);
  });

  console.log('\n' + passed + ' passed, 0 failed');
})().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
