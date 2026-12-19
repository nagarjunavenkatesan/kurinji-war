/*
 * Kuriniji War — relay.js (KWRelay)
 * Zero-dependency MQTT v3.1.1 over TLS WebSocket (wss://) relay client.
 *
 * Solves CGNAT / Mobile Data (100.64.x.x - 100.127.x.x / Jio / Airtel 4G/5G)
 * and cross-Wi-Fi multiplayer where LAN UDP multicast/broadcast cannot reach!
 *
 *  - Primary broker : wss://broker.emqx.io:8084/mqtt
 *  - Failover broker: wss://broker.hivemq.com:8884/mqtt
 *  - Room topics    : kw2026/v1/r/<roomTag>/b   (broadcast)
 *                     kw2026/v1/r/<roomTag>/d/<peerId>  (direct hit route)
 *  - Nearby topics  : kw2026/v1/n/<geohash5>  (subscribes center + 8 neighbors;
 *                     KWShared.filterNearby trims strictly to 5–50 m!)
 *
 * Pure JS + standard WebSocket — works in Android WebView, browsers, and Node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWRelay = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt'
  ];
  const TOPIC_ROOT = 'kw2026/v1';
  const PING_MS = 18000;
  const CONNECT_TIMEOUT_MS = 5000;
  const NEARBY_STALE_MS = 14000;
  const NEARBY_BEACON_MS = 2000;

  // ------------------------------------------------------------------ UTF-8 helpers
  const enc = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;
  const dec = (typeof TextDecoder !== 'undefined') ? new TextDecoder('utf-8') : null;

  function strToUtf8(str) {
    if (enc) return enc.encode(str);
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
        c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(++i) & 0x3ff));
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(out);
  }

  function utf8ToStr(bytes) {
    if (dec) return dec.decode(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; ) {
      const b = bytes[i++];
      if (b < 0x80) s += String.fromCharCode(b);
      else if ((b & 0xe0) === 0xc0) s += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
      else if ((b & 0xf0) === 0xe0) s += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      else {
        const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
        const u = cp - 0x10000;
        s += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff));
      }
    }
    return s;
  }

  // ------------------------------------------------------------------ deterministic room tag
  /** Fast 64-bit FNV-1a-based room tag so raw room codes are never exposed directly in MQTT topics. */
  function roomTag(room) {
    const s = 'kurinji-war/v1/' + String(room || '').trim().toUpperCase();
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + i * 31) & 0xff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  /** Detect RFC 6598 Carrier-Grade NAT IP (100.64.0.0/10 — typical Jio/Airtel 4G/5G mobile data). */
  function isCgnatIp(ip) {
    if (!ip || typeof ip !== 'string') return false;
    const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    const a = Number(m[1]), b = Number(m[2]);
    return a === 100 && b >= 64 && b <= 127;
  }

  // ------------------------------------------------------------------ Geohash-5 (for 4G/5G <=50m nearby discovery)
  const GH_CHARS = '0123456789bcdefghjkmnpqrstuvwxyz';

  function encodeGeohash(lat, lon, precision) {
    precision = precision || 5;
    let latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
    let isEven = true, bit = 0, ch = 0, hash = '';
    while (hash.length < precision) {
      if (isEven) {
        const mid = (lonMin + lonMax) / 2;
        if (lon >= mid) { ch |= (1 << (4 - bit)); lonMin = mid; }
        else lonMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (lat >= mid) { ch |= (1 << (4 - bit)); latMin = mid; }
        else latMax = mid;
      }
      isEven = !isEven;
      if (++bit === 5) { hash += GH_CHARS[ch]; bit = 0; ch = 0; }
    }
    return hash;
  }

  /** Center geohash5 cell + 8 surrounding cells (~15km x 15km total coverage, zero border blind spots). */
  function geohashNeighbors(lat, lon, precision) {
    precision = precision || 5;
    // Approx cell size for precision 5 (~0.0439 deg lat x 0.0439 deg lon)
    const dLat = precision === 5 ? 0.044 : 0.011;
    const dLon = precision === 5 ? 0.044 : 0.011;
    const set = new Set();
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const la = Math.max(-89.9, Math.min(89.9, lat + dy * dLat));
        let lo = lon + dx * dLon;
        if (lo > 180) lo -= 360;
        if (lo < -180) lo += 360;
        set.add(encodeGeohash(la, lo, precision));
      }
    }
    return Array.from(set);
  }

  // ------------------------------------------------------------------ MQTT v3.1.1 binary codec
  function encodeVarLen(n) {
    const out = [];
    do {
      let b = n % 128;
      n = Math.floor(n / 128);
      if (n > 0) b |= 0x80;
      out.push(b);
    } while (n > 0);
    return out;
  }

  function encodeMqttStr(str) {
    const b = strToUtf8(String(str));
    const out = new Uint8Array(2 + b.length);
    out[0] = (b.length >> 8) & 0xff;
    out[1] = b.length & 0xff;
    out.set(b, 2);
    return out;
  }

  function concatBytes(parts) {
    let total = 0;
    for (let i = 0; i < parts.length; i++) total += parts[i].length;
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < parts.length; i++) { out.set(parts[i], off); off += parts[i].length; }
    return out;
  }

  function buildPacket(fixedHeader, bodyParts) {
    const body = concatBytes(bodyParts);
    const len = encodeVarLen(body.length);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = fixedHeader;
    for (let i = 0; i < len.length; i++) out[1 + i] = len[i];
    out.set(body, 1 + len.length);
    return out;
  }

  function encodeConnect(clientId, keepAliveSec) {
    const proto = encodeMqttStr('MQTT');
    const flags = new Uint8Array([0x04, 0x02, ((keepAliveSec || 30) >> 8) & 0xff, (keepAliveSec || 30) & 0xff]);
    const cid = encodeMqttStr(clientId);
    return buildPacket(0x10, [proto, flags, cid]);
  }

  function encodeSubscribe(pktId, topic) {
    const id = new Uint8Array([(pktId >> 8) & 0xff, pktId & 0xff]);
    return buildPacket(0x82, [id, encodeMqttStr(topic), new Uint8Array([0x00])]);
  }

  function encodeUnsubscribe(pktId, topic) {
    const id = new Uint8Array([(pktId >> 8) & 0xff, pktId & 0xff]);
    return buildPacket(0xa2, [id, encodeMqttStr(topic)]);
  }

  function encodePublish(topic, payloadStr) {
    const t = encodeMqttStr(topic);
    const p = strToUtf8(payloadStr);
    return buildPacket(0x30, [t, p]);
  }

  function encodePingReq() { return new Uint8Array([0xc0, 0x00]); }
  function encodeDisconnect() { return new Uint8Array([0xe0, 0x00]); }

  /** Parses zero or more complete MQTT packets from `buf`; returns { packets, rest }. */
  function parsePackets(buf) {
    const packets = [];
    let offset = 0;
    while (offset < buf.length) {
      if (buf.length - offset < 2) break;
      const header = buf[offset];
      const type = header >> 4;
      const qos = (header >> 1) & 0x03;
      let mult = 1, remLen = 0, pos = offset + 1, completeLen = false;
      while (pos < buf.length) {
        const b = buf[pos++];
        remLen += (b & 0x7f) * mult;
        if ((b & 0x80) === 0) { completeLen = true; break; }
        mult *= 128;
        if (mult > 128 * 128 * 128) { return { packets: packets, rest: new Uint8Array(0) }; } // corrupt
      }
      if (!completeLen || pos + remLen > buf.length) break;
      const body = buf.subarray(pos, pos + remLen);
      offset = pos + remLen;

      if (type === 2 && body.length >= 2) {
        packets.push({ type: 'CONNACK', rc: body[1] });
      } else if (type === 3 && body.length >= 2) {
        const tLen = (body[0] << 8) | body[1];
        let pStart = 2 + tLen;
        if (pStart <= body.length) {
          const topic = utf8ToStr(body.subarray(2, 2 + tLen));
          if (qos > 0) pStart += 2; // skip packetId if broker sends QoS>0
          const payload = pStart <= body.length ? utf8ToStr(body.subarray(pStart)) : '';
          packets.push({ type: 'PUBLISH', topic: topic, payload: payload });
        }
      } else if (type === 9) {
        packets.push({ type: 'SUBACK' });
      } else if (type === 13) {
        packets.push({ type: 'PINGRESP' });
      }
    }
    return { packets: packets, rest: offset < buf.length ? buf.slice(offset) : new Uint8Array(0) };
  }

  // ------------------------------------------------------------------ CloudRelay
  class CloudRelay {
    constructor(opts) {
      opts = opts || {};
      this.brokers = opts.brokers || BROKERS;
      this.WS = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
      this.brokerIdx = 0;
      this.ws = null;
      this.connected = false;
      this.connecting = false;
      this.selfId = '';
      this.room = '';
      this.roomHash = '';
      this.pktId = 1;
      this.rxBuf = new Uint8Array(0);
      this.subs = new Set();
      this.listeners = new Set();
      this.pingTimer = null;
      this.connTimer = null;
      this.reconnTimer = null;
      this.reconnDelay = 1200;
      this.activeBroker = '';
      this.wantOpen = false;
      this.nearbyRunning = false;
      this.nearbyTopics = new Set();
      this.nearbyPeers = new Map();
      this.presence = null;
      this.beaconTimer = null;
      this.lastError = '';
    }

    on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
    _emit(evt) {
      this.listeners.forEach((cb) => { try { cb(evt); } catch (e) {} });
    }

    ensureConnected(selfId) {
      if (selfId) this.selfId = selfId;
      if (!this.WS) { this.lastError = 'WebSocket unavailable'; return false; }
      this.wantOpen = true;
      if (this.connected || this.connecting) return true;
      this._connect();
      return true;
    }

    _connect() {
      if (!this.wantOpen || !this.WS) return;
      this._cleanupSocket();
      const url = this.brokers[this.brokerIdx % this.brokers.length];
      this.activeBroker = url;
      this.connecting = true;
      this.connected = false;
      this.rxBuf = new Uint8Array(0);
      this._emit({ type: 'relay_status', status: 'connecting', broker: url });

      let ws;
      try {
        ws = new this.WS(url, ['mqtt']);
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        this.lastError = String(e);
        this._scheduleReconnect(true);
        return;
      }
      this.ws = ws;

      this.connTimer = setTimeout(() => {
        if (!this.connected && this.ws === ws) {
          this.lastError = 'timeout';
          try { ws.close(); } catch (e) {}
          this._scheduleReconnect(true);
        }
      }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (this.ws !== ws) return;
        const cid = 'kw_' + (this.selfId || 'anon').slice(0, 12) + '_' + Math.random().toString(16).slice(2, 7);
        this._sendRaw(encodeConnect(cid, 30));
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws || !ev || !ev.data) return;
        const chunk = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data)
          : (ev.data instanceof Uint8Array ? ev.data : null);
        if (!chunk) return;
        this.rxBuf = this.rxBuf.length ? concatBytes([this.rxBuf, chunk]) : chunk;
        const parsed = parsePackets(this.rxBuf);
        this.rxBuf = parsed.rest;
        for (let i = 0; i < parsed.packets.length; i++) this._onPacket(parsed.packets[i]);
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.lastError = 'socket_error';
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        const wasConn = this.connected;
        this.connected = false;
        this.connecting = false;
        if (this.connTimer) { clearTimeout(this.connTimer); this.connTimer = null; }
        if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
        this._emit({ type: 'relay_status', status: 'disconnected', broker: url });
        if (this.wantOpen) this._scheduleReconnect(!wasConn);
      };
    }

    _scheduleReconnect(switchBroker) {
      if (this.reconnTimer) clearTimeout(this.reconnTimer);
      if (switchBroker) this.brokerIdx = (this.brokerIdx + 1) % this.brokers.length;
      const delay = this.reconnDelay;
      this.reconnDelay = Math.min(5000, Math.round(this.reconnDelay * 1.45));
      this.connecting = false;
      this.connected = false;
      this.reconnTimer = setTimeout(() => {
        this.reconnTimer = null;
        if (this.wantOpen && !this.connected && !this.connecting) this._connect();
      }, delay);
    }

    _cleanupSocket() {
      if (this.connTimer) { clearTimeout(this.connTimer); this.connTimer = null; }
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      const old = this.ws;
      this.ws = null;
      if (old) {
        try { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); } catch (e) {}
      }
    }

    _sendRaw(bytes) {
      if (!this.ws || this.ws.readyState !== 1) return false;
      try {
        // Send exact ArrayBuffer slice for maximum Android WebView & broker compatibility.
        const buf = (bytes.buffer && (bytes.byteOffset !== 0 || bytes.byteLength !== bytes.buffer.byteLength))
          ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          : bytes;
        this.ws.send(buf);
        return true;
      } catch (e) { return false; }
    }

    _nextPktId() {
      this.pktId = (this.pktId % 65535) + 1;
      return this.pktId;
    }

    _onPacket(pkt) {
      if (pkt.type === 'CONNACK') {
        if (this.connTimer) { clearTimeout(this.connTimer); this.connTimer = null; }
        if (pkt.rc !== 0) {
          this.lastError = 'connack_' + pkt.rc;
          this._scheduleReconnect(true);
          return;
        }
        this.connected = true;
        this.connecting = false;
        this.reconnDelay = 1200;
        this.lastError = '';
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => { if (this.connected) this._sendRaw(encodePingReq()); }, PING_MS);
        // Re-subscribe all active topics cleanly!
        this.subs.forEach((topic) => { this._sendRaw(encodeSubscribe(this._nextPktId(), topic)); });
        this._emit({ type: 'relay_status', status: 'connected', broker: this.activeBroker });
        if (this.nearbyRunning && this.presence) this.publishNearbyNow();
        return;
      }
      if (pkt.type === 'PUBLISH') {
        let msg;
        try { msg = JSON.parse(pkt.payload); } catch (e) { return; }
        if (!msg || typeof msg !== 'object') return;
        if (pkt.topic.indexOf(TOPIC_ROOT + '/n/') === 0) {
          this._handleNearbyMsg(msg);
        } else if (this.roomHash && pkt.topic.indexOf(TOPIC_ROOT + '/r/' + this.roomHash + '/') === 0) {
          if (msg.f === this.selfId) return; // ignore our own echo
          if (pkt.topic.endsWith('/b')) {
            this._emit({ type: 'data', topic: msg.t, payload: msg.p, from: msg.f, hops: 1, mid: msg.id || '', via: 'cloud' });
          } else if (pkt.topic.endsWith('/d/' + this.selfId)) {
            this._emit({ type: 'message', topic: msg.t, payload: msg.p, from: msg.f, hops: 1, mid: msg.id || '', via: 'cloud' });
          }
        }
      }
    }

    _subscribe(topic) {
      if (this.subs.has(topic)) return;
      this.subs.add(topic);
      if (this.connected) this._sendRaw(encodeSubscribe(this._nextPktId(), topic));
    }

    _unsubscribe(topic) {
      if (!this.subs.has(topic)) return;
      this.subs.delete(topic);
      if (this.connected) this._sendRaw(encodeUnsubscribe(this._nextPktId(), topic));
    }

    // ---- Room messaging
    joinRoom(room, selfId) {
      this.leaveRoom();
      this.room = String(room || '').trim().toUpperCase();
      this.selfId = selfId || this.selfId;
      this.roomHash = roomTag(this.room);
      this._subscribe(TOPIC_ROOT + '/r/' + this.roomHash + '/b');
      this._subscribe(TOPIC_ROOT + '/r/' + this.roomHash + '/d/' + this.selfId);
      this.ensureConnected(this.selfId);
    }

    leaveRoom() {
      if (this.roomHash) {
        this._unsubscribe(TOPIC_ROOT + '/r/' + this.roomHash + '/b');
        this._unsubscribe(TOPIC_ROOT + '/r/' + this.roomHash + '/d/' + this.selfId);
      }
      this.room = '';
      this.roomHash = '';
    }

    broadcast(topic, payload, mid) {
      if (!this.connected || !this.roomHash) return false;
      const env = { id: mid || '', f: this.selfId, t: topic, p: payload, ts: Date.now() };
      return this._sendRaw(encodePublish(TOPIC_ROOT + '/r/' + this.roomHash + '/b', JSON.stringify(env)));
    }

    sendTo(dstId, topic, payload, mid) {
      if (!this.connected || !this.roomHash || !dstId) return false;
      const env = { id: mid || '', f: this.selfId, t: topic, p: payload, ts: Date.now() };
      return this._sendRaw(encodePublish(TOPIC_ROOT + '/r/' + this.roomHash + '/d/' + dstId, JSON.stringify(env)));
    }

    // ---- 4G/5G Nearby User Search (geohash-5 + 8 neighbors -> exact <=50m filter in KWShared)
    startNearby(selfId) {
      this.selfId = selfId || this.selfId;
      this.nearbyRunning = true;
      this.ensureConnected(this.selfId);
      if (this.beaconTimer) clearInterval(this.beaconTimer);
      this.beaconTimer = setInterval(() => {
        if (this.nearbyRunning && this.connected && this.presence) this.publishNearbyNow();
      }, NEARBY_BEACON_MS);
    }

    stopNearby() {
      this.nearbyRunning = false;
      if (this.beaconTimer) { clearInterval(this.beaconTimer); this.beaconTimer = null; }
      this.nearbyTopics.forEach((t) => this._unsubscribe(t));
      this.nearbyTopics.clear();
      this.nearbyPeers.clear();
    }

    updatePresence(obj) {
      const prev = this.presence;
      this.presence = Object.assign({}, obj || {});
      const lat = Number(this.presence.lat), lon = Number(this.presence.lon);
      if (isFinite(lat) && isFinite(lon) && !(lat === 0 && lon === 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        const wanted = new Set(geohashNeighbors(lat, lon, 5).map((gh) => TOPIC_ROOT + '/n/' + gh));
        this.nearbyTopics.forEach((t) => { if (!wanted.has(t)) { this._unsubscribe(t); this.nearbyTopics.delete(t); } });
        wanted.forEach((t) => { if (!this.nearbyTopics.has(t)) { this._subscribe(t); this.nearbyTopics.add(t); } });
      }
      const changed = !prev || prev.room !== this.presence.room || prev.name !== this.presence.name
        || prev.count !== this.presence.count || prev.color !== this.presence.color;
      const now = Date.now();
      if (this.nearbyRunning && this.connected && (changed || !this._lastPubAt || now - this._lastPubAt >= NEARBY_BEACON_MS - 300)) {
        this._lastPubAt = now;
        this.publishNearbyNow();
      }
    }

    publishNearbyNow() {
      if (!this.connected || !this.presence || !this.selfId) return false;
      const lat = Number(this.presence.lat), lon = Number(this.presence.lon);
      if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)) return false;
      const gh = encodeGeohash(lat, lon, 5);
      const msg = {
        id: this.selfId,
        name: String(this.presence.name || 'Guest').slice(0, 16),
        color: String(this.presence.color || '#ffb347'),
        room: String(this.presence.room || '').toUpperCase().slice(0, 8),
        count: Math.max(0, Math.min(10, Number(this.presence.count) || 0)),
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        acc: Math.round(Number(this.presence.acc) || 0),
        port: Number(this.presence.port) || 0,
        via: 'cloud',
        ts: Date.now()
      };
      return this._sendRaw(encodePublish(TOPIC_ROOT + '/n/' + gh, JSON.stringify(msg)));
    }

    _handleNearbyMsg(msg) {
      if (!msg.id || msg.id === this.selfId || typeof msg.id !== 'string') return;
      const now = Date.now();
      this.nearbyPeers.set(msg.id, {
        id: msg.id,
        name: String(msg.name || 'Player').slice(0, 16),
        color: String(msg.color || '#ffb347'),
        room: String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8),
        count: Math.max(0, Math.min(10, Number(msg.count) || 0)),
        lat: (typeof msg.lat === 'number' && isFinite(msg.lat)) ? msg.lat : null,
        lon: (typeof msg.lon === 'number' && isFinite(msg.lon)) ? msg.lon : null,
        acc: (typeof msg.acc === 'number' && isFinite(msg.acc)) ? msg.acc : -1,
        host: '',
        port: Number(msg.port) || 0,
        via: 'cloud',
        lastSeen: now
      });
    }

    getNearbyPeers() {
      const now = Date.now();
      const out = [];
      this.nearbyPeers.forEach((p, id) => {
        if (now - p.lastSeen > NEARBY_STALE_MS) { this.nearbyPeers.delete(id); return; }
        out.push(p);
      });
      return out;
    }

    destroy() {
      this.wantOpen = false;
      this.leaveRoom();
      this.stopNearby();
      if (this.reconnTimer) { clearTimeout(this.reconnTimer); this.reconnTimer = null; }
      if (this.connected) this._sendRaw(encodeDisconnect());
      this._cleanupSocket();
      this.connected = false;
      this.connecting = false;
      this.listeners.clear();
    }
  }

  return {
    BROKERS: BROKERS,
    TOPIC_ROOT: TOPIC_ROOT,
    roomTag: roomTag,
    isCgnatIp: isCgnatIp,
    encodeGeohash: encodeGeohash,
    geohashNeighbors: geohashNeighbors,
    encodeConnect: encodeConnect,
    encodeSubscribe: encodeSubscribe,
    encodeUnsubscribe: encodeUnsubscribe,
    encodePublish: encodePublish,
    encodePingReq: encodePingReq,
    parsePackets: parsePackets,
    CloudRelay: CloudRelay
  };
});
