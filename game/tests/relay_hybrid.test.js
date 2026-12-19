/*
 * Kuriniji War — CloudRelay (MQTT v3.1.1 over WSS) + Geohash 50m Nearby + HybridTransport tests
 */
'use strict';

const assert = require('assert');
const S = require('../www/js/shared.js');
const R = require('../www/js/relay.js');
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

/** Tiny in-memory MQTT v3.1.1 broker behind a WebSocket-compatible interface. */
function makeMockBroker() {
  const clients = new Set();
  function mqttTopicMatch(filter, topic) {
    if (filter === topic) return true;
    const fp = filter.split('/'), tp = topic.split('/');
    for (let i = 0; i < fp.length; i++) {
      if (fp[i] === '#') return true;
      if (fp[i] !== '+' && fp[i] !== tp[i]) return false;
    }
    return fp.length === tp.length;
  }
  function makeConnack() { return new Uint8Array([0x20, 0x02, 0x00, 0x00]).buffer; }
  function makeSuback(idHi, idLo) { return new Uint8Array([0x90, 0x03, idHi, idLo, 0x00]).buffer; }
  function makePingResp() { return new Uint8Array([0xd0, 0x00]).buffer; }

  function createWebSocketClass(opts) {
    opts = opts || {};
    return class MockWS {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.binaryType = 'arraybuffer';
        this.subs = new Set();
        this.onopen = null; this.onmessage = null; this.onerror = null; this.onclose = null;
        setTimeout(() => {
          if (opts.failUrls && opts.failUrls.includes(url)) {
            this.readyState = 3;
            if (this.onerror) this.onerror(new Error('fail'));
            if (this.onclose) this.onclose();
            return;
          }
          this.readyState = 1;
          clients.add(this);
          if (this.onopen) this.onopen();
        }, 10);
      }
      send(data) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const type = bytes[0] >> 4;
        if (type === 1) { // CONNECT
          setTimeout(() => this._rx(makeConnack()), 5);
        } else if (type === 8) { // SUBSCRIBE
          const rem = bytes[1];
          const idHi = bytes[2], idLo = bytes[3];
          const tLen = (bytes[4] << 8) | bytes[5];
          const topic = Buffer.from(bytes.subarray(6, 6 + tLen)).toString('utf8');
          this.subs.add(topic);
          setTimeout(() => this._rx(makeSuback(idHi, idLo)), 2);
          void rem;
        } else if (type === 10) { // UNSUBSCRIBE
          const tLen = (bytes[4] << 8) | bytes[5];
          const topic = Buffer.from(bytes.subarray(6, 6 + tLen)).toString('utf8');
          this.subs.delete(topic);
        } else if (type === 3) { // PUBLISH
          const parsed = R.parsePackets(bytes).packets[0];
          if (parsed && parsed.type === 'PUBLISH') {
            const raw = R.encodePublish(parsed.topic, parsed.payload);
            const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
            clients.forEach((c) => {
              if (c.readyState !== 1) return;
              for (const sub of c.subs) {
                if (mqttTopicMatch(sub, parsed.topic)) {
                  setTimeout(() => c._rx(ab), 5);
                  break;
                }
              }
            });
          }
        } else if (type === 12) { // PINGREQ
          setTimeout(() => this._rx(makePingResp()), 2);
        } else if (type === 14) { // DISCONNECT
          this.close();
        }
      }
      _rx(ab) { if (this.readyState === 1 && this.onmessage) this.onmessage({ data: ab }); }
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        clients.delete(this);
        if (this.onclose) this.onclose();
      }
    };
  }
  return { createWebSocketClass };
}

function makeDeadLan() {
  const subs = new Set();
  return {
    native: true, isAndroid: true, port: 46898,
    on(cb) { subs.add(cb); return () => subs.delete(cb); },
    _emit(evt) { subs.forEach(cb => cb(evt)); },
    start() { return { ok: true, port: 46898, localIp: '100.103.169.74' }; }, // exact CGNAT IP from screenshot!
    stop() {}, addSeed() { return false; },
    broadcast() {}, sendTo() {},
    getPort() { return 46898; }, getLocalIp() { return '100.103.169.74'; },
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
    await new Promise(r => setTimeout(r, 40));
  }
  return !!cond();
}

(async () => {
  await test('isCgnatIp detects 100.103.169.74 (4G/5G SIM IP from screenshot) and excludes LAN IPs', () => {
    assert.strictEqual(R.isCgnatIp('100.103.169.74'), true);
    assert.strictEqual(R.isCgnatIp('100.64.0.1'), true);
    assert.strictEqual(R.isCgnatIp('100.127.255.254'), true);
    assert.strictEqual(R.isCgnatIp('100.63.255.255'), false);
    assert.strictEqual(R.isCgnatIp('192.168.43.1'), false);
    assert.strictEqual(R.isCgnatIp('192.168.1.24'), false);
    assert.strictEqual(R.isCgnatIp('10.0.0.5'), false);
  });

  await test('MQTT v3.1.1 binary codec round-trips fragmented and coalesced PUBLISH frames (incl. large JSON)', () => {
    const big = JSON.stringify({ room: '3W7H4', msg: 'x'.repeat(420), name: 'Guest_4997' });
    const p1 = R.encodePublish('kw2026/v1/r/abcd/b', big);
    const p2 = R.encodePublish('kw2026/v1/n/tdr1y', '{"id":"p1"}');
    const combined = new Uint8Array(p1.length + p2.length);
    combined.set(p1, 0); combined.set(p2, p1.length);

    // Feed half a packet first, then the rest
    const r1 = R.parsePackets(combined.subarray(0, 10));
    assert.strictEqual(r1.packets.length, 0);
    assert.strictEqual(r1.rest.length, 10);
    const r2 = R.parsePackets(combined);
    assert.strictEqual(r2.packets.length, 2);
    assert.strictEqual(r2.rest.length, 0);
    assert.strictEqual(r2.packets[0].topic, 'kw2026/v1/r/abcd/b');
    assert.deepStrictEqual(JSON.parse(r2.packets[0].payload).name, 'Guest_4997');
    assert.strictEqual(r2.packets[1].topic, 'kw2026/v1/n/tdr1y');
  });

  await test('Geohash-5 neighbors overlap for two friends 20m apart', () => {
    const a = { lat: 12.971600, lon: 77.594600 };
    const b = { lat: 12.971780, lon: 77.594600 }; // ~20 m north
    const ghA = R.encodeGeohash(a.lat, a.lon, 5);
    const nbB = R.geohashNeighbors(b.lat, b.lon, 5);
    assert.ok(nbB.includes(ghA), 'B must subscribe to A geohash cell');
    assert.ok(nbB.length <= 9, 'max 9 geohash cells subscribed');
  });

  await test('Two phones on CGNAT 4G/5G (DEAD LAN) discover <=50m nearby & join room 3W7H4 via CloudRelay', async () => {
    const broker = makeMockBroker();
    const WS = broker.createWebSocketClass();
    const cA = new R.CloudRelay({ WebSocket: WS });
    const cB = new R.CloudRelay({ WebSocket: WS });
    const tA = new N.HybridTransport(makeDeadLan(), cA);
    const tB = new N.HybridTransport(makeDeadLan(), cB);

    assert.strictEqual(tA.getStatus().isCgnat, true, 'must flag 100.103.169.74 as CGNAT');

    tA.startNearby('phoneA');
    tB.startNearby('phoneB');
    assert.ok(await waitFor(() => cA.connected && cB.connected, 2000), 'both relays connect');

    // Phone A (host) creates room 3W7H4 and publishes GPS location
    let snapA = null, snapB = null;
    const lobA = new N.Lobby({
      transport: tA, identity: { id: 'phoneA', name: 'Guest_4997', color: '#ffd27a', weapon: 'sniper' },
      onUpdate: (s) => { snapA = s; }
    });
    const lobB = new N.Lobby({
      transport: tB, identity: { id: 'phoneB', name: 'Friend_8812', color: '#6fd6ff', weapon: 'rifle' },
      onUpdate: (s) => { snapB = s; }
    });
    lobA.start('3W7H4');
    tA.updatePresence({ name: 'Guest_4997', color: '#ffd27a', room: '3W7H4', count: 1, lat: 12.971600, lon: 77.594600, acc: 8 });
    tB.updatePresence({ name: 'Friend_8812', color: '#6fd6ff', room: '', count: 1, lat: 12.971760, lon: 77.594600, acc: 10 }); // ~18 m away!

    try {
      assert.ok(await waitFor(() => tB.getNearbyPeers().some(p => p.id === 'phoneA' && p.room === '3W7H4'), 3500), 'Phone B discovers Phone A over 4G/5G geohash!');
      const filtered = S.filterNearby(tB.getNearbyPeers(), { lat: 12.971760, lon: 77.594600 }, 0.05);
      assert.strictEqual(filtered.located.length, 1, 'Phone A must pass 50m filter');
      assert.strictEqual(filtered.located[0].room, '3W7H4');

      // Phone B pastes room code 3W7H4 (even though LAN is completely dead!)
      lobB.start('3W7H4');
      assert.ok(await waitFor(() => snapA && snapA.roster.length === 2 && snapB && snapB.roster.length === 2, 2500), 'both phones on 4G/5G CGNAT MUST join room 3W7H4!');

      // Direct routed game/hit over CloudRelay
      let gotHit = null;
      tB.on((evt) => { if (evt.type === 'message' && evt.topic === 'game/hit') gotHit = evt; });
      tA.sendTo('phoneB', 'game/hit', { w: 'sniper', headHits: 1 });
      assert.ok(await waitFor(() => gotHit && gotHit.payload.w === 'sniper', 1500), 'direct hit routed over 4G/5G relay');
    } finally {
      lobA.leave(); lobB.leave();
      tA.destroy(); tB.destroy();
    }
  });

  await test('HybridTransport deduplicates identical packet arriving on BOTH LAN and Cloud', async () => {
    const lan = makeDeadLan();
    const cloud = new R.CloudRelay({ WebSocket: makeMockBroker().createWebSocketClass() });
    const hy = new N.HybridTransport(lan, cloud);
    const seen = [];
    hy.on((evt) => { if (evt.type === 'data') seen.push(evt); });

    lan._emit({ type: 'data', topic: 'game/evt', from: 'p2', payload: { __hmid: 'dup-123', e: 's' } });
    cloud._emit({ type: 'data', topic: 'game/evt', from: 'p2', mid: 'dup-123', payload: { __hmid: 'dup-123', e: 's' } });
    assert.strictEqual(seen.length, 1, 'duplicate packet must be delivered exactly once!');
    hy.destroy();
  });

  await test('CloudRelay automatically fails over to HiveMQ backup broker when primary fails', async () => {
    const WS = makeMockBroker().createWebSocketClass({ failUrls: [R.BROKERS[0]] });
    const relay = new R.CloudRelay({ WebSocket: WS });
    relay.ensureConnected('failtest');
    assert.ok(await waitFor(() => relay.connected, 3500), 'must connect to backup broker');
    assert.strictEqual(relay.activeBroker, R.BROKERS[1], 'must switch to broker.hivemq.com');
    relay.destroy();
  });

  console.log('\n' + passed + ' passed, ' + (process.exitCode ? 'FAILED' : '0 failed'));
})();
