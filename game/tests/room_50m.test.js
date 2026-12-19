/*
 * Kuriniji War — 50m Nearby Radius + Create/Join Room Lobby Verification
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

// Create lightweight in-memory room mesh hub
function makeHub() {
  const nodes = new Map();
  return function createTransport(selfId) {
    const subs = new Set();
    const room = { code: '' };
    const t = {
      on(cb) { subs.add(cb); return () => subs.delete(cb); },
      start(code, id) { room.code = code; nodes.set(id, { room: code, subs }); return Promise.resolve({ port: 42421 }); },
      stop() { nodes.delete(selfId); },
      addSeed() {},
      broadcast(topic, payload) {
        nodes.forEach((n, id) => {
          if (id === selfId || n.room !== room.code) return;
          n.subs.forEach(cb => cb({ type: 'data', topic, payload, from: selfId }));
        });
      },
      sendTo(dst, topic, payload) {
        const n = nodes.get(dst);
        if (n && n.room === room.code) n.subs.forEach(cb => cb({ type: 'message', topic, payload, from: selfId }));
      },
      getDeviceInfo() { return { platform: 'test', app: '1.0.0' }; }
    };
    return t;
  };
}

(async () => {
  await test('50 meter filter includes <=50m players and excludes >50m players', () => {
    const self = { lat: 12.971600, lon: 77.594600 };
    // ~28m north: 28 / 111320 = 0.000251 deg lat
    const peer28m = { id: 'p1', name: 'Guest_A', lat: 12.971851, lon: 77.594600, room: 'K7Q2', count: 1 };
    // ~85m north: 85 / 111320 = 0.000764 deg lat
    const peer85m = { id: 'p2', name: 'Guest_B', lat: 12.972364, lon: 77.594600, room: 'K7Q2', count: 1 };
    const peer1km = { id: 'p3', name: 'Guest_C', lat: 12.980600, lon: 77.594600, room: 'K7Q2', count: 1 };
    const res = S.filterNearby([peer28m, peer85m, peer1km], self, 0.05);
    assert.strictEqual(res.located.length, 1, 'only 28m peer must remain within 50m');
    assert.strictEqual(res.located[0].id, 'p1');
    assert.strictEqual(S.formatDistance(res.located[0].distanceKm), '28 m');
  });

  await test('Create Room -> Guest joins with code -> both sync roster -> match starts', async () => {
    const mk = makeHub();
    const code = S.generateRoomCode();
    assert.ok(S.isValidRoom(code), 'generated code must be valid');

    let hostSnap = null, guestSnap = null, hostStart = null, guestStart = null;
    const host = new N.Lobby({
      transport: mk('host1'),
      identity: { id: 'host1', name: 'Host_Pro', color: '#00e5ff', weapon: 'rifle' },
      onUpdate: (s) => { hostSnap = s; },
      onStart: (info) => { hostStart = info; },
      onNotice: () => {}
    });
    const guest = new N.Lobby({
      transport: mk('guest2'),
      identity: { id: 'guest2', name: 'Guest_4821', color: '#ffb347', weapon: 'pistol' },
      onUpdate: (s) => { guestSnap = s; },
      onStart: (info) => { guestStart = info; },
      onNotice: () => {}
    });

    host.start(code);
    await new Promise(r => setTimeout(r, 80));
    guest.start(S.normalizeRoom(code.toLowerCase())); // simulates typing lowercase room code in Join modal!
    await new Promise(r => setTimeout(r, 1200));

    assert.ok(hostSnap && guestSnap, 'both peers must have lobby snapshots');
    assert.strictEqual(hostSnap.roster.length, 2, 'host must see 2 players in room ' + code);
    assert.strictEqual(guestSnap.roster.length, 2, 'guest must see 2 players in room ' + code);
    assert.strictEqual(hostSnap.coordinator, guestSnap.coordinator, 'both must agree on coordinator');

    host.setReady(true);
    guest.setReady(true);
    for (let i = 0; i < 40 && !(hostStart && guestStart); i++) {
      await new Promise(r => setTimeout(r, 250));
    }

    assert.ok(hostStart && guestStart, 'both peers must launch into match');
    assert.strictEqual(hostStart.lineup.length, 2);
    assert.strictEqual(guestStart.lineup.length, 2);
    host.leave();
    guest.leave();
  });

  await test('parseRoomInvite handles plain codes, pasted chat text, and CODE@IP:PORT direct invites', () => {
    assert.deepStrictEqual(S.parseRoomInvite('kw3x9'), { room: 'KW3X9', host: null, port: 0 });
    assert.deepStrictEqual(S.parseRoomInvite('  KW-3X9  '), { room: 'KW3X9', host: null, port: 0 });
    assert.deepStrictEqual(S.parseRoomInvite('Join Kurinji War room: KW3X9'), { room: 'KW3X9', host: null, port: 0 });
    assert.deepStrictEqual(S.parseRoomInvite('KW3X9@192.168.43.1:54321'), { room: 'KW3X9', host: '192.168.43.1', port: 54321 });
    assert.deepStrictEqual(S.parseRoomInvite('Join me! KW3X9@192.168.1.24:48812'), { room: 'KW3X9', host: '192.168.1.24', port: 48812 });
    assert.strictEqual(S.parseRoomInvite('ab').room, '');
    assert.strictEqual(S.parseRoomInvite('').room, '');
  });

  console.log('\n' + passed + ' passed, ' + (process.exitCode ? 'FAILED' : '0 failed'));
})();
