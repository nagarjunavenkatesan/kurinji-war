'use strict';

/**
 * Kuriniji War - decentralized P2P mesh prototype (Node.js, zero dependencies).
 *
 * Design goals:
 *   - No central server, no host peer: any node can join/leave and the mesh keeps working.
 *   - Room-code based private mesh: traffic is encrypted end-to-end with AES-256-GCM using
 *     a key derived from the 4+ character room code, so only devices with the same code
 *     can read or inject packets.
 *   - Partial-mesh tolerant: messages are relayed hop-by-hop with TTL + duplicate
 *     suppression, so peers that cannot reach each other directly still communicate.
 *   - CRDT-style state sync: last-writer-wins registers keyed by (Lamport clock, peer id)
 *     converge deterministically without a server; anti-entropy repairs missed updates.
 *
 * Transport: UDP (LAN multicast discovery + unicast between known neighbours).
 * This module is a standalone transport prototype. It is NOT compiled into the
 * Light Wars / Kuriniji War Android APK (the shipped game uses Firebase rooms).
 */

const dgram = require('node:dgram');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const MAGIC = Buffer.from('KWP1', 'ascii');
const PROTOCOL_VERSION = 1;
const KDF_SALT = Buffer.from('kuriniji-war/p2p-mesh/v1', 'utf8');

const DEFAULT_DISCOVERY_GROUP = '239.255.77.88';
const DEFAULT_DISCOVERY_PORT = 42421;
const DEFAULT_TTL = 8;
const MAX_PACKET_BYTES = 48 * 1024;
const MAX_SYNC_ENTRIES = 256;
const MAX_KNOWN_IDS = 128;
const KEY_CACHE = new Map();

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function deriveKey(roomCode) {
  const room = String(roomCode || '').trim().toUpperCase();
  if (room.length < 4) throw new Error('room code must be at least 4 characters');
  let key = KEY_CACHE.get(room);
  if (!key) {
    // PBKDF2-HMAC-SHA256 (120k iterations). Matches MeshCrypto.java in the Android game so
    // Node and Java peers can speak the exact same wire protocol.
    key = crypto.pbkdf2Sync(room, KDF_SALT, 120000, 32, 'sha256');
    KEY_CACHE.set(room, key);
  }
  return key;
}

/** Encrypt an envelope: MAGIC(4) | nonce(12) | gcmTag(16) | ciphertext. */
function seal(key, envelope) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const plaintext = Buffer.from(JSON.stringify(envelope), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, nonce, tag, ciphertext]);
}

/** Returns the decoded envelope or null if the packet is corrupt / from another room. */
function open(key, packet) {
  if (!Buffer.isBuffer(packet) || packet.length < 4 + 12 + 16 + 2) return null;
  if (!packet.subarray(0, 4).equals(MAGIC)) return null;
  const nonce = packet.subarray(4, 16);
  const tag = packet.subarray(16, 32);
  const ciphertext = packet.subarray(32);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8'));
  } catch {
    return null;
  }
}

class MeshNode extends EventEmitter {
  /**
   * @param {object} opts
   * @param {string} opts.room            Room code shared by all peers (min 4 chars).
   * @param {string} [opts.id]            Stable peer id (default random 16 hex chars).
   * @param {string} [opts.host]          Bind address, default '0.0.0.0'.
   * @param {number} [opts.port]          Bind port, default 0 (ephemeral).
   * @param {Array}  [opts.seeds]         Bootstrap peers [{host, port}] (optional).
   * @param {Array|Set|null} [opts.allowedIds]  If set, only these peer ids may connect.
   * @param {boolean|object} [opts.discovery]   Enable LAN multicast discovery.
   * @param {number} [opts.ttl]           Flood TTL (default 8).
   * @param {number} [opts.heartbeatMs]   HELLO interval (default 3000).
   * @param {number} [opts.peerTimeoutMs] Direct neighbour expiry (default 3x heartbeat).
   * @param {number} [opts.memberTimeoutMs] Transitive member expiry (default 3x peer timeout).
   * @param {number} [opts.syncIntervalMs] Anti-entropy interval, 0 disables (default 5000).
   */
  constructor(opts = {}) {
    super();
    if (!opts.room) throw new Error('MeshNode requires opts.room (room code)');
    this.id = String(opts.id || crypto.randomBytes(8).toString('hex'));
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(this.id)) throw new Error('invalid peer id (use 1-32 chars A-Z a-z 0-9 _ -)');

    this.room = String(opts.room).trim().toUpperCase();
    this._key = deriveKey(this.room);
    this._roomTag = crypto.createHash('sha256').update(this.room).digest('hex').slice(0, 16);

    this._host = opts.host || '0.0.0.0';
    this._port = opts.port ?? 0;
    this._allowedIds = opts.allowedIds ? new Set(opts.allowedIds) : null;
    this._ttl = opts.ttl ?? DEFAULT_TTL;
    this._heartbeatMs = opts.heartbeatMs ?? 3000;
    this._peerTimeoutMs = opts.peerTimeoutMs ?? Math.max(this._heartbeatMs * 3, 6000);
    this._memberTimeoutMs = opts.memberTimeoutMs ?? Math.max(this._peerTimeoutMs * 3, 10000);
    this._seenTtlMs = opts.seenTtlMs ?? 60000;
    this._syncIntervalMs = opts.syncIntervalMs ?? 5000;
    this._maxPacketBytes = opts.maxPacketBytes ?? MAX_PACKET_BYTES;

    this._discovery = null;
    if (opts.discovery) {
      const d = opts.discovery === true ? {} : opts.discovery;
      this._discovery = {
        group: d.group || DEFAULT_DISCOVERY_GROUP,
        port: d.port || DEFAULT_DISCOVERY_PORT,
      };
    }

    this.port = null;
    this.socket = null;
    this.discoverySocket = null;
    this.running = false;

    this.neighbors = new Map(); // direct peers: id -> {id, host, port, lastSeen}
    this.routes = new Map();    // indirect membership routes: "id|via" -> {id, via, lastSeen}
    this.seeds = new Map();     // bootstrap endpoints: "host:port" -> {host, port}
    this.seen = new Map();      // duplicate suppression: mid -> expiresAt
    this._acks = new Map();     // pending routed sends: mid -> {resolve, timer}
    this._state = new Map();    // LWW registers: key -> {key, value, clock, owner, ts}
    this.lamport = 0;
    this._timers = [];

    this.stats = { tx: 0, rx: 0, decoded: 0, dropped: 0, relayed: 0, delivered: 0 };

    for (const s of opts.seeds || []) this.addSeed(s);
  }

  // ------------------------------------------------------------------ lifecycle

  async start() {
    if (this.running) return this;
    if (this._port < 0 || this._port > 65535) throw new Error('invalid UDP port');

    const sock = dgram.createSocket('udp4');
    this.socket = sock;
    sock.on('message', (msg, rinfo) => this._onPacket(msg, rinfo));
    sock.on('error', (err) => this._warn(err));

    await new Promise((resolve, reject) => {
      const onError = (err) => {
        sock.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        sock.removeListener('error', onError);
        resolve();
      };
      sock.once('error', onError);
      sock.once('listening', onListening);
      sock.bind(this._port, this._host);
    });

    this.port = sock.address().port;
    this.running = true;

    this._timers.push(setInterval(() => this._heartbeat(), this._heartbeatMs));
    this._timers.push(
      setInterval(() => this._prune(), Math.min(1000, Math.max(200, Math.floor(this._heartbeatMs / 2)))),
    );
    if (this._syncIntervalMs > 0) {
      this._timers.push(
        setInterval(() => {
          if (this._state.size > 0 || this.neighbors.size > 0) this.requestSync();
        }, this._syncIntervalMs),
      );
    }
    for (const t of this._timers) t.unref?.();

    if (this._discovery) this._startDiscovery();
    this.emit('listening', { id: this.id, port: this.port, room: this.room });
    this._heartbeat();
    return this;
  }

  async stop() {
    if (!this.running && !this.socket && !this.discoverySocket) return;
    this.running = false;
    for (const t of this._timers) clearInterval(t);
    this._timers = [];

    for (const [, pending] of this._acks) {
      clearTimeout(pending.timer);
      pending.resolve(false);
    }
    this._acks.clear();

    for (const id of [...this.neighbors.keys()]) this.emit('peer:leave', { id, reason: 'stopped' });
    this.neighbors.clear();
    this.routes.clear();

    const closeSock = (sock) =>
      new Promise((resolve) => {
        if (!sock) return resolve();
        try {
          sock.close(() => resolve());
        } catch {
          resolve();
        }
      });
    const ds = this.discoverySocket;
    const s = this.socket;
    this.discoverySocket = null;
    this.socket = null;
    await closeSock(ds);
    await closeSock(s);
    this.port = null;
  }

  // ------------------------------------------------------------------ public API

  addSeed(seed, hostMaybe) {
    let host = '127.0.0.1';
    let port;
    if (seed && typeof seed === 'object') {
      host = seed.host || host;
      port = seed.port;
    } else {
      port = seed;
      if (hostMaybe) host = hostMaybe;
    }
    if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('invalid seed port');
    const key = `${host}:${port}`;
    if (!this.seeds.has(key)) {
      this.seeds.set(key, { host, port });
      if (this.running) this._sendHello(host, port);
    }
    return key;
  }

  removeSeed(port, host = '127.0.0.1') {
    this.seeds.delete(`${host}:${port}`);
  }

  /** Broadcast an application event to every peer in the mesh (flooded, deduplicated). */
  broadcast(topic, payload) {
    if (typeof topic !== 'string' || !topic) throw new Error('topic required');
    if (topic.startsWith('__')) throw new Error('topics starting with __ are reserved');
    return this._broadcastRaw(topic, payload);
  }

  _broadcastRaw(topic, payload) {
    const env = {
      ...this._base('data'),
      mid: this._newMid(),
      src: this.id,
      topic,
      payload,
      ttl: this._ttl,
      hops: 0,
      ts: Date.now(),
    };
    this._markSeen(env.mid);
    if (this.running) this._flood(env);
    return env.mid;
  }

  /**
   * Routed (acknowledged) message to a specific peer id, possibly over multiple hops.
   * Resolves true when the destination acknowledges, false on timeout / not running.
   */
  sendTo(dstId, topic, payload, opts = {}) {
    if (typeof topic !== 'string' || !topic) throw new Error('topic required');
    if (topic.startsWith('__')) throw new Error('topics starting with __ are reserved');
    if (typeof dstId !== 'string' || !dstId) throw new Error('dstId required');
    const timeoutMs = opts.timeoutMs ?? 2000;
    const env = {
      ...this._base('route'),
      mid: this._newMid(),
      src: this.id,
      dst: dstId,
      topic,
      payload,
      ttl: this._ttl,
      hops: 0,
      ts: Date.now(),
    };
    this._markSeen(env.mid);
    if (!this.running || dstId === this.id) return Promise.resolve(false);

    const direct = this.neighbors.get(dstId);
    if (direct && Date.now() - direct.lastSeen <= this._peerTimeoutMs) {
      this._sendTo(direct.host, direct.port, env);
    } else {
      this._flood(env);
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._acks.delete(env.mid);
        resolve(false);
      }, timeoutMs);
      timer.unref?.();
      this._acks.set(env.mid, { resolve, timer });
    });
  }

  /** Local write to a replicated LWW register; gossiped immediately and repaired by sync. */
  setState(key, value) {
    if (typeof key !== 'string' || !key || key.length > 128) throw new Error('invalid state key');
    if (key.startsWith('__')) throw new Error('state keys starting with __ are reserved');
    this.lamport += 1;
    const entry = { key, value, clock: this.lamport, owner: this.id, ts: Date.now() };
    this._state.set(key, entry);
    this.emit('state', { key, value, entry, local: true });
    if (this.running) this._broadcastRaw('__state', entry);
    return entry;
  }

  getState(key) {
    const entry = this._state.get(key);
    return entry ? entry.value : undefined;
  }

  stateEntry(key) {
    return this._state.get(key);
  }

  stateSnapshot() {
    const out = {};
    for (const [key, entry] of this._state) out[key] = entry.value;
    return out;
  }

  /** Ask the mesh for any registers that are newer than our digest. */
  requestSync() {
    if (!this.running) return null;
    const digest = {};
    for (const [key, entry] of this._state) digest[key] = this._version(entry);
    const env = {
      ...this._base('sync_req'),
      mid: this._newMid(),
      src: this.id,
      digest,
      ttl: this._ttl,
      hops: 0,
      ts: Date.now(),
    };
    this._markSeen(env.mid);
    this._flood(env);
    return env.mid;
  }

  /** All known peers in the room: direct neighbours + transitive mesh members. */
  peerIds() {
    const now = Date.now();
    const ids = new Set();
    for (const [id, nb] of this.neighbors) {
      if (now - nb.lastSeen <= this._peerTimeoutMs) ids.add(id);
    }
    for (const r of this.routes.values()) {
      if (now - r.lastSeen <= this._memberTimeoutMs && !this.neighbors.has(r.id)) ids.add(r.id);
    }
    return [...ids].sort();
  }

  listPeers() {
    const now = Date.now();
    const out = [];
    for (const nb of this.neighbors.values()) {
      if (now - nb.lastSeen <= this._peerTimeoutMs) {
        out.push({ id: nb.id, direct: true, host: nb.host, port: nb.port, lastSeen: nb.lastSeen });
      }
    }
    const indirect = new Map();
    for (const r of this.routes.values()) {
      if (now - r.lastSeen > this._memberTimeoutMs || this.neighbors.has(r.id)) continue;
      const cur = indirect.get(r.id);
      if (!cur || r.lastSeen > cur.lastSeen) {
        indirect.set(r.id, { id: r.id, direct: false, via: r.via, lastSeen: r.lastSeen });
      }
    }
    for (const p of indirect.values()) out.push(p);
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  getStats() {
    return {
      ...this.stats,
      neighbors: this.neighbors.size,
      peers: this.peerIds().length,
      routes: this.routes.size,
      seen: this.seen.size,
      stateKeys: this._state.size,
    };
  }

  // ------------------------------------------------------------------ discovery / membership

  _base(type) {
    return { t: type, v: PROTOCOL_VERSION, roomTag: this._roomTag };
  }

  _newMid() {
    return crypto.randomBytes(8).toString('hex');
  }

  _warn(err) {
    this.emit('warning', err);
  }

  _isAllowed(id) {
    return !this._allowedIds || this._allowedIds.has(id);
  }

  _hello(known = this._knownIds()) {
    return {
      ...this._base('hello'),
      id: this.id,
      port: this.port,
      known,
      ts: Date.now(),
    };
  }

  /** Find the direct neighbour id that owns a bootstrap endpoint, if any. */
  _neighborAt(host, port) {
    for (const nb of this.neighbors.values()) {
      if (nb.port !== port) continue;
      if (nb.host === host || (isLoopbackHost(nb.host) && isLoopbackHost(host))) return nb.id;
    }
    return null;
  }

  _sendHello(host, port) {
    const nbId = this._neighborAt(host, port);
    // Split horizon also applies to seed endpoints that are already neighbours.
    this._sendTo(host, port, nbId ? this._hello(this._knownIds(nbId)) : this._hello());
  }

  _heartbeat() {
    if (!this.running) return;
    // Split horizon: never advertise a route back to the neighbour we learned it from.
    for (const nb of this.neighbors.values()) {
      this._sendTo(nb.host, nb.port, this._hello(this._knownIds(nb.id)));
    }
    for (const seed of this.seeds.values()) {
      if (this._neighborAt(seed.host, seed.port)) continue; // already sent above with split horizon
      this._sendTo(seed.host, seed.port, this._hello());
    }

    if (this._discovery && this.discoverySocket) {
      try {
        // Multicast announce: no topology gossip here; split-horizon gossip is exchanged
        // in the unicast HELLO_ACK that answers it.
        const announce = this._hello([]);
        const buf = seal(this._key, announce);
        this.stats.tx++;
        this.discoverySocket.send(buf, this._discovery.port, this._discovery.group, (err) => {
          if (err) this._warn(err);
        });
      } catch (err) {
        this._warn(err);
      }
    }
  }

  _startDiscovery() {
    const { group, port } = this._discovery;
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.discoverySocket = sock;
    sock.on('error', (err) => this._warn(err));
    sock.on('message', (msg, rinfo) => {
      const env = open(this._key, msg);
      if (!env || env.t !== 'hello' || env.v !== PROTOCOL_VERSION || env.roomTag !== this._roomTag) return;
      if (typeof env.id !== 'string' || env.id === this.id) return;
      if (!this._isAllowed(env.id)) return;
      // Respond over unicast on the main socket; env.port is the sender's listening port.
      this._onHello(env, rinfo);
    });
    sock.bind(port, () => {
      try {
        sock.setMulticastTTL(255);
        sock.setMulticastLoopback(true);
        sock.addMembership(group);
        this.emit('discovery:ready', { group, port });
      } catch (err) {
        this._warn(err);
      }
    });
  }

  _addNeighbor(id, host, port) {
    const now = Date.now();
    const cur = this.neighbors.get(id);
    if (cur) {
      cur.host = host;
      cur.port = port;
      cur.lastSeen = now;
      return;
    }
    this.neighbors.set(id, { id, host, port, lastSeen: now });
    // Direct reachability supersedes any indirect gossip route to this peer.
    for (const [key, r] of [...this.routes]) {
      if (r.id === id) this.routes.delete(key);
    }
    this.emit('peer:join', { id, host, port });
    // Pull state that may have been created before this link appeared.
    if (this._syncIntervalMs > 0) {
      const t = setTimeout(() => {
        if (this.running) this.requestSync();
      }, 120);
      t.unref?.();
    }
  }

  /**
   * Record gossip learned from a direct neighbour. Routes are keyed by (peer, via)
   * so stale information cannot be refreshed in a loop between two neighbours:
   * a neighbour never advertises a route back to the neighbour it learned it from.
   */
  _processKnown(known, viaId) {
    if (!Array.isArray(known) || !viaId) return;
    const now = Date.now();
    let count = 0;
    for (const id of known) {
      if (++count > MAX_KNOWN_IDS) break;
      if (typeof id !== 'string' || id === this.id || id === viaId || id.length > 32) continue;
      if (this.neighbors.has(id)) continue;
      const key = `${id}|${viaId}`;
      const route = this.routes.get(key);
      if (route) route.lastSeen = now;
      else this.routes.set(key, { id, via: viaId, lastSeen: now });
    }
  }

  _knownIds(excludeVia = null) {
    const now = Date.now();
    const out = new Set();
    for (const id of this.neighbors.keys()) out.add(id);
    for (const route of this.routes.values()) {
      if (route.via === excludeVia) continue;
      if (now - route.lastSeen > this._memberTimeoutMs) continue;
      out.add(route.id);
    }
    out.delete(this.id);
    if (excludeVia) out.delete(excludeVia);
    return [...out].slice(0, MAX_KNOWN_IDS);
  }

  _onHello(env, rinfo) {
    if (typeof env.id !== 'string' || env.id === this.id) return;
    if (!this._isAllowed(env.id)) {
      this.stats.dropped++;
      return;
    }
    const listenPort = Number.isInteger(env.port) && env.port > 0 && env.port <= 65535 ? env.port : rinfo.port;
    this._addNeighbor(env.id, rinfo.address, listenPort);
    this._processKnown(env.known, env.id);
    const ack = {
      ...this._base('hello_ack'),
      id: this.id,
      port: this.port,
      known: this._knownIds(env.id),
      ts: Date.now(),
    };
    this._sendTo(rinfo.address, listenPort, ack);
  }

  _onHelloAck(env, rinfo) {
    if (typeof env.id !== 'string' || env.id === this.id) return;
    if (!this._isAllowed(env.id)) {
      this.stats.dropped++;
      return;
    }
    const listenPort = Number.isInteger(env.port) && env.port > 0 && env.port <= 65535 ? env.port : rinfo.port;
    this._addNeighbor(env.id, rinfo.address, listenPort);
    this._processKnown(env.known, env.id);
  }

  _prune() {
    const now = Date.now();
    for (const [id, nb] of [...this.neighbors]) {
      if (now - nb.lastSeen > this._peerTimeoutMs) {
        this.neighbors.delete(id);
        // Routes through a dead neighbour are unusable; drop them immediately.
        for (const [key, route] of [...this.routes]) {
          if (route.via === id) this.routes.delete(key);
        }
        this.emit('peer:leave', { id, reason: 'timeout' });
      }
    }
    for (const [key, route] of [...this.routes]) {
      if (now - route.lastSeen > this._memberTimeoutMs) this.routes.delete(key);
    }
    for (const [mid, expiresAt] of [...this.seen]) {
      if (expiresAt <= now) this.seen.delete(mid);
    }
  }

  _fromNeighbor(rinfo) {
    const now = Date.now();
    for (const nb of this.neighbors.values()) {
      if (nb.port === rinfo.port && nb.host === rinfo.address && now - nb.lastSeen <= this._peerTimeoutMs) {
        return nb;
      }
    }
    if (isLoopbackHost(rinfo.address)) {
      for (const nb of this.neighbors.values()) {
        if (nb.port === rinfo.port && isLoopbackHost(nb.host) && now - nb.lastSeen <= this._peerTimeoutMs) {
          return nb;
        }
      }
    }
    return null;
  }

  _acceptFromNeighbor(env, rinfo) {
    const nb = this._fromNeighbor(rinfo);
    if (!nb) {
      this.stats.dropped++;
      return null;
    }
    if (this._allowedIds && !this._allowedIds.has(nb.id)) {
      this.stats.dropped++;
      return null;
    }
    nb.lastSeen = Date.now();
    return nb;
  }

  // ------------------------------------------------------------------ packet I/O

  _onPacket(msg, rinfo) {
    this.stats.rx++;
    const env = open(this._key, msg);
    if (!env || typeof env !== 'object') {
      this.stats.dropped++;
      return;
    }
    if (env.v !== PROTOCOL_VERSION || env.roomTag !== this._roomTag) {
      this.stats.dropped++;
      return;
    }
    this.stats.decoded++;

    switch (env.t) {
      case 'hello':
        this._onHello(env, rinfo);
        break;
      case 'hello_ack':
        this._onHelloAck(env, rinfo);
        break;
      case 'data':
        this._onData(env, rinfo);
        break;
      case 'route':
        this._onRoute(env, rinfo);
        break;
      case 'ack':
        this._onAck(env, rinfo);
        break;
      case 'sync_req':
        this._onSyncReq(env, rinfo);
        break;
      case 'sync_resp':
        this._onSyncResp(env, rinfo);
        break;
      default:
        this.stats.dropped++;
    }
  }

  _sendTo(host, port, env) {
    if (!this.socket || !this.running) return;
    let buf;
    try {
      buf = seal(this._key, env);
    } catch (err) {
      this._warn(err);
      return;
    }
    if (buf.length > this._maxPacketBytes) {
      this._warn(new Error(`packet too large for UDP datagram: ${buf.length} bytes`));
      return;
    }
    this.stats.tx++;
    this.socket.send(buf, port, host, (err) => {
      if (err) this._warn(err);
    });
  }

  _flood(env, excludeId = null) {
    const now = Date.now();
    for (const nb of this.neighbors.values()) {
      if (excludeId && nb.id === excludeId) continue;
      if (now - nb.lastSeen > this._peerTimeoutMs) continue;
      this._sendTo(nb.host, nb.port, env);
    }
  }

  _markSeen(mid) {
    const now = Date.now();
    if (this.seen.has(mid)) return false;
    this.seen.set(mid, now + this._seenTtlMs);
    return true;
  }

  // ------------------------------------------------------------------ message handlers

  _onData(env, rinfo) {
    const nb = this._acceptFromNeighbor(env, rinfo);
    if (!nb) return;
    if (typeof env.mid !== 'string' || typeof env.topic !== 'string') return;
    if (!this._markSeen(env.mid)) return;

    if (env.topic === '__state') this._mergeState(env.payload);
    this.emit('data', {
      from: env.src,
      via: nb.id,
      topic: env.topic,
      payload: env.payload,
      hops: env.hops || 0,
      mid: env.mid,
    });

    const ttl = Number.isInteger(env.ttl) ? env.ttl : 0;
    if (ttl > 1) {
      this.stats.relayed++;
      this._flood({ ...env, ttl: ttl - 1, hops: (env.hops || 0) + 1 }, nb.id);
    }
  }

  _onRoute(env, rinfo) {
    const nb = this._acceptFromNeighbor(env, rinfo);
    if (!nb) return;
    if (typeof env.mid !== 'string' || typeof env.dst !== 'string') return;
    if (!this._markSeen(env.mid)) return;

    if (env.dst === this.id) {
      this.stats.delivered++;
      this.emit('message', {
        from: env.src,
        via: nb.id,
        topic: env.topic,
        payload: env.payload,
        hops: env.hops || 0,
        mid: env.mid,
      });
      this._sendAck(env);
      return;
    }

    const ttl = Number.isInteger(env.ttl) ? env.ttl : 0;
    if (ttl > 1) {
      this.stats.relayed++;
      this._flood({ ...env, ttl: ttl - 1, hops: (env.hops || 0) + 1 }, nb.id);
    }
  }

  _sendAck(routeEnv) {
    const ack = {
      ...this._base('ack'),
      mid: this._newMid(),
      src: this.id,
      dst: routeEnv.src,
      ref: routeEnv.mid,
      ttl: this._ttl,
      hops: 0,
      ts: Date.now(),
    };
    this._markSeen(ack.mid);
    const direct = this.neighbors.get(routeEnv.src);
    if (direct && Date.now() - direct.lastSeen <= this._peerTimeoutMs) {
      this._sendTo(direct.host, direct.port, ack);
    } else {
      this._flood(ack);
    }
  }

  _onAck(env, rinfo) {
    const nb = this._acceptFromNeighbor(env, rinfo);
    if (!nb) return;
    if (typeof env.mid !== 'string' || typeof env.ref !== 'string') return;
    if (!this._markSeen(env.mid)) return;

    if (env.dst === this.id) {
      const pending = this._acks.get(env.ref);
      if (pending) {
        clearTimeout(pending.timer);
        this._acks.delete(env.ref);
        pending.resolve(true);
      }
      this.emit('delivered', { ref: env.ref, from: env.src, hops: env.hops || 0, via: nb.id });
      return;
    }

    const ttl = Number.isInteger(env.ttl) ? env.ttl : 0;
    if (ttl > 1) {
      this.stats.relayed++;
      this._flood({ ...env, ttl: ttl - 1, hops: (env.hops || 0) + 1 }, nb.id);
    }
  }

  _onSyncReq(env, rinfo) {
    const nb = this._acceptFromNeighbor(env, rinfo);
    if (!nb) return;
    if (typeof env.mid !== 'string') return;
    if (!this._markSeen(env.mid)) return;

    const digest = env.digest && typeof env.digest === 'object' ? env.digest : {};
    const missing = [];
    for (const [key, entry] of this._state) {
      if (digest[key] !== this._version(entry)) missing.push(entry);
      if (missing.length >= MAX_SYNC_ENTRIES) break;
    }
    if (missing.length > 0 && typeof env.src === 'string' && env.src !== this.id) {
      const resp = {
        ...this._base('sync_resp'),
        mid: this._newMid(),
        src: this.id,
        dst: env.src,
        entries: missing,
        ttl: this._ttl,
        hops: 0,
        ts: Date.now(),
      };
      this._markSeen(resp.mid);
      const direct = this.neighbors.get(env.src);
      if (direct && Date.now() - direct.lastSeen <= this._peerTimeoutMs) {
        this._sendTo(direct.host, direct.port, resp);
      } else {
        this._flood(resp);
      }
    }

    const ttl = Number.isInteger(env.ttl) ? env.ttl : 0;
    if (ttl > 1) {
      this.stats.relayed++;
      this._flood({ ...env, ttl: ttl - 1, hops: (env.hops || 0) + 1 }, nb.id);
    }
  }

  _onSyncResp(env, rinfo) {
    const nb = this._acceptFromNeighbor(env, rinfo);
    if (!nb) return;
    if (typeof env.mid !== 'string') return;
    if (!this._markSeen(env.mid)) return;

    if (env.dst === this.id) {
      if (Array.isArray(env.entries)) {
        for (const entry of env.entries.slice(0, MAX_SYNC_ENTRIES)) this._mergeState(entry);
      }
      return;
    }

    const ttl = Number.isInteger(env.ttl) ? env.ttl : 0;
    if (ttl > 1) {
      this.stats.relayed++;
      this._flood({ ...env, ttl: ttl - 1, hops: (env.hops || 0) + 1 }, nb.id);
    }
  }

  // ------------------------------------------------------------------ LWW register CRDT

  _version(entry) {
    return `${entry.clock}:${entry.owner}`;
  }

  _newer(candidate, current) {
    if (!current) return true;
    if (candidate.clock !== current.clock) return candidate.clock > current.clock;
    return String(candidate.owner) > String(current.owner);
  }

  _mergeState(raw) {
    if (!raw || typeof raw.key !== 'string' || !raw.key || raw.key.length > 128) return false;
    if (raw.key.startsWith('__')) return false;
    const entry = {
      key: raw.key,
      value: raw.value,
      clock: Number.isFinite(raw.clock) ? Math.floor(raw.clock) : 0,
      owner: typeof raw.owner === 'string' ? raw.owner : 'unknown',
      ts: Number.isFinite(raw.ts) ? raw.ts : Date.now(),
    };
    const current = this._state.get(entry.key);
    if (!this._newer(entry, current)) return false;
    this._state.set(entry.key, entry);
    if (entry.clock > this.lamport) this.lamport = entry.clock;
    this.emit('state', { key: entry.key, value: entry.value, entry, local: false });
    return true;
  }
}

module.exports = {
  MeshNode,
  deriveKey,
  seal,
  open,
  PROTOCOL_VERSION,
  DEFAULT_DISCOVERY_GROUP,
  DEFAULT_DISCOVERY_PORT,
};
