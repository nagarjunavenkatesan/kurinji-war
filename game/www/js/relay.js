/*
 * Kuriniji War — relay.js (KWRelay)
 * Zero-dependency Multi-Broker MQTT v3.1.1 over TLS WebSocket (wss://) relay client.
 *
 * Solves BOTH:
 *   1. CGNAT / Mobile Data (100.64.x.x - 100.127.x.x / Jio / Airtel 4G/5G) & cross-Wi-Fi play
 *   2. Split-brain broker isolation: connects to ALL configured brokers simultaneously
 *      (EMQX + HiveMQ) with mid-level deduplication so Phone 1 on EMQX, Phone 2 on HiveMQ,
 *      and Phone 3..10 on either broker ALL join the exact same room seamlessly!
 *
 * Pure JS + standard WebSocket — works in Android WebView, iOS WKWebView, Safari PWA & Node.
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
  const CONNECT_TIMEOUT_MS = 2500;
  const NEARBY_STALE_MS = 8000;
  const NEARBY_BEACON_MS = 800;
  const DEDUPE_TTL_MS = 15000;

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

  function isCgnatIp(ip) {
    if (!ip || typeof ip !== 'string') return false;
    const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    const a = Number(m[1]), b = Number(m[2]);
    return a === 100 && b >= 64 && b <= 127;
  }

  // ------------------------------------------------------------------ Geohash-5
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

  function geohashNeighbors(lat, lon, precision) {
    precision = precision || 5;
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
        if (mult > 128 * 128 * 128) { return { packets: packets, rest: new Uint8Array(0) }; }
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
          if (qos > 0) pStart += 2;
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

  // ------------------------------------------------------------------ CloudRelay (Multi-Broker Fanout — ZERO Split-Brain!)
  class CloudRelay {
    constructor(opts) {
      opts = opts || {};
      this.brokers = (opts.brokers && opts.brokers.length ? opts.brokers : BROKERS).slice();
      this.WS = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
      this.slots = this.brokers.map((url, idx) => ({
        idx: idx,
        url: url,
        ws: null,
        connected: false,
        connecting: false,
        rxBuf: new Uint8Array(0),
        pingTimer: null,
        connTimer: null,
        reconnTimer: null,
        reconnDelay: 450,
        lastError: ''
      }));
      this.connected = false;
      this.connecting = false;
      this.activeBroker = '';
      this.selfId = '';
      this.room = '';
      this.roomHash = '';
      this.pktId = 1;
      this.subs = new Set();
      this.listeners = new Set();
      this.wantOpen = false;
      this.nearbyRunning = false;
      this.nearbyTopics = new Set();
      this.nearbyPeers = new Map();
      this.presence = null;
      this.beaconTimer = null;
      this.lastError = '';
      this._seen = new Map();
    this._pruneTimer = setInterval(() => this._pruneSeen(), 5000);
      if (this._pruneTimer && typeof this._pruneTimer.unref === 'function') this._pruneTimer.unref();
      this._onOnline = () => {
        if (!this.wantOpen) return;
        for (let i = 0; i < this.slots.length; i++) {
          const s = this.slots[i];
          s.reconnDelay = 450;
          if (!s.connected && !s.connecting) this._connectSlot(s);
        }
        this._refreshAggregateStatus();
      };
      this._onOffline = () => {
        this._emit({ type: 'relay_status', status: 'disconnected', broker: '' });
      };
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('online', this._onOnline);
        window.addEventListener('offline', this._onOffline);
      }
    }

    on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
    _emit(evt) {
      this.listeners.forEach((cb) => { try { cb(evt); } catch (e) {} });
    }

    _markNew(mid) {
      if (!mid) return true;
      const now = Date.now();
      if (this._seen.has(mid)) return false;
      this._seen.set(mid, now + DEDUPE_TTL_MS);
      return true;
    }

    _pruneSeen() {
      const now = Date.now();
      this._seen.forEach((exp, k) => { if (exp <= now) this._seen.delete(k); });
    }

    _refreshAggregateStatus() {
      const live = this.slots.filter((s) => s.connected);
      const trying = this.slots.some((s) => s.connecting);
      const wasConn = this.connected;
      this.connected = live.length > 0;
      this.connecting = !this.connected && trying;
      this.activeBroker = live.length ? live[0].url : '';
      if (this.connected && !wasConn) {
        this._emit({ type: 'relay_status', status: 'connected', broker: this.activeBroker, brokerCount: live.length });
      } else if (!this.connected && wasConn) {
        this._emit({ type: 'relay_status', status: this.connecting ? 'connecting' : 'disconnected', broker: '' });
      }
    }

    ensureConnected(selfId) {
      if (selfId) this.selfId = selfId;
      if (!this.WS) { this.lastError = 'WebSocket unavailable'; return false; }
      this.wantOpen = true;
      // Connect to ALL configured brokers simultaneously so NO player is ever stranded in split-brain!
      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        if (!slot.connected && !slot.connecting) this._connectSlot(slot);
      }
      this._refreshAggregateStatus();
      return true;
    }

    _connectSlot(slot) {
      if (!this.wantOpen || !this.WS) return;
      this._cleanupSlot(slot);
      slot.connecting = true;
      slot.connected = false;
      slot.rxBuf = new Uint8Array(0);
      this._refreshAggregateStatus();

      let ws;
      try {
        ws = new this.WS(slot.url, ['mqtt']);
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        slot.lastError = String(e);
        this.lastError = slot.lastError;
        this._scheduleReconnect(slot);
        return;
      }
      slot.ws = ws;

      slot.connTimer = setTimeout(() => {
        if (!slot.connected && slot.ws === ws) {
          slot.lastError = 'timeout';
          try { ws.close(); } catch (e) {}
          this._scheduleReconnect(slot);
        }
      }, CONNECT_TIMEOUT_MS);
      if (slot.connTimer && typeof slot.connTimer.unref === 'function') slot.connTimer.unref();

      ws.onopen = () => {
        if (slot.ws !== ws) return;
        const cid = 'kw_' + (this.selfId || 'anon').slice(0, 10) + '_' + slot.idx + '_' + Math.random().toString(16).slice(2, 6);
        this._sendRawSlot(slot, encodeConnect(cid, 30));
      };

      ws.onmessage = (ev) => {
        if (slot.ws !== ws || !ev || !ev.data) return;
        const chunk = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data)
          : (ev.data instanceof Uint8Array ? ev.data : null);
        if (!chunk) return;
        slot.rxBuf = slot.rxBuf.length ? concatBytes([slot.rxBuf, chunk]) : chunk;
        const parsed = parsePackets(slot.rxBuf);
        slot.rxBuf = parsed.rest;
        for (let i = 0; i < parsed.packets.length; i++) this._onPacket(slot, parsed.packets[i]);
      };

      ws.onerror = () => {
        if (slot.ws !== ws) return;
        slot.lastError = 'socket_error';
      };

      ws.onclose = () => {
        if (slot.ws !== ws) return;
        slot.connected = false;
        slot.connecting = false;
        if (slot.connTimer) { clearTimeout(slot.connTimer); slot.connTimer = null; }
        if (slot.pingTimer) { clearInterval(slot.pingTimer); slot.pingTimer = null; }
        this._refreshAggregateStatus();
        if (this.wantOpen) this._scheduleReconnect(slot);
      };
    }

    _scheduleReconnect(slot) {
      if (slot.reconnTimer) clearTimeout(slot.reconnTimer);
      const delay = slot.reconnDelay;
      slot.reconnDelay = Math.min(2500, Math.round(slot.reconnDelay * 1.4));
      slot.connecting = false;
      slot.connected = false;
      this._refreshAggregateStatus();
      slot.reconnTimer = setTimeout(() => {
        slot.reconnTimer = null;
        if (this.wantOpen && !slot.connected && !slot.connecting) this._connectSlot(slot);
      }, delay);
      if (slot.reconnTimer && typeof slot.reconnTimer.unref === 'function') slot.reconnTimer.unref();
    }

    _cleanupSlot(slot) {
      if (slot.connTimer) { clearTimeout(slot.connTimer); slot.connTimer = null; }
      if (slot.pingTimer) { clearInterval(slot.pingTimer); slot.pingTimer = null; }
      const old = slot.ws;
      slot.ws = null;
      if (old) {
        try { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); } catch (e) {}
      }
    }

    _sendRawSlot(slot, bytes) {
      if (!slot.ws || slot.ws.readyState !== 1) return false;
      try {
        const buf = (bytes.buffer && (bytes.byteOffset !== 0 || bytes.byteLength !== bytes.buffer.byteLength))
          ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          : bytes;
        slot.ws.send(buf);
        return true;
      } catch (e) { return false; }
    }

    _sendRawAll(bytes) {
      let ok = false;
      for (let i = 0; i < this.slots.length; i++) {
        if (this.slots[i].connected && this._sendRawSlot(this.slots[i], bytes)) ok = true;
      }
      return ok;
    }

    _nextPktId() {
      this.pktId = (this.pktId % 65535) + 1;
      return this.pktId;
    }

    _onPacket(slot, pkt) {
      if (pkt.type === 'CONNACK') {
        if (slot.connTimer) { clearTimeout(slot.connTimer); slot.connTimer = null; }
        if (pkt.rc !== 0) {
          slot.lastError = 'connack_' + pkt.rc;
          this._scheduleReconnect(slot);
          return;
        }
        slot.connected = true;
        slot.connecting = false;
        slot.reconnDelay = 450;
        slot.lastError = '';
        if (slot.pingTimer) clearInterval(slot.pingTimer);
        slot.pingTimer = setInterval(() => { if (slot.connected) this._sendRawSlot(slot, encodePingReq()); }, PING_MS);
        if (slot.pingTimer && typeof slot.pingTimer.unref === 'function') slot.pingTimer.unref();
        // Subscribe ALL active topics cleanly on this broker!
        this.subs.forEach((topic) => { this._sendRawSlot(slot, encodeSubscribe(this._nextPktId(), topic)); });
        const prevConn = this.connected;
        this._refreshAggregateStatus();
        // Even if another broker was already up, notify lobby so it re-beats immediately on newly joined broker!
        if (prevConn) {
          this._emit({ type: 'relay_status', status: 'connected', broker: slot.url, brokerCount: this.slots.filter((s) => s.connected).length });
        }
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
          if (msg.f === this.selfId) return;
          if (!this._markNew(msg.id || '')) return; // Dedupe identical frame arriving from BOTH brokers!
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
      const pkt = encodeSubscribe(this._nextPktId(), topic);
      this._sendRawAll(pkt);
    }

    _unsubscribe(topic) {
      if (!this.subs.has(topic)) return;
      this.subs.delete(topic);
      const pkt = encodeUnsubscribe(this._nextPktId(), topic);
      this._sendRawAll(pkt);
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
      return this._sendRawAll(encodePublish(TOPIC_ROOT + '/r/' + this.roomHash + '/b', JSON.stringify(env)));
    }

    sendTo(dstId, topic, payload, mid) {
      if (!this.connected || !this.roomHash || !dstId) return false;
      const env = { id: mid || '', f: this.selfId, t: topic, p: payload, ts: Date.now() };
      return this._sendRawAll(encodePublish(TOPIC_ROOT + '/r/' + this.roomHash + '/d/' + dstId, JSON.stringify(env)));
    }

    // ---- 4G/5G Nearby User Search
    startNearby(selfId) {
      this.selfId = selfId || this.selfId;
      this.nearbyRunning = true;
      this.ensureConnected(this.selfId);
      if (this.beaconTimer) clearInterval(this.beaconTimer);
      this.beaconTimer = setInterval(() => {
        if (this.nearbyRunning && this.connected && this.presence) this.publishNearbyNow();
      }, NEARBY_BEACON_MS);
      if (this.beaconTimer && typeof this.beaconTimer.unref === 'function') this.beaconTimer.unref();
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
      return this._sendRawAll(encodePublish(TOPIC_ROOT + '/n/' + gh, JSON.stringify(msg)));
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
      if (this._pruneTimer) { clearInterval(this._pruneTimer); this._pruneTimer = null; }
      if (typeof window !== 'undefined' && window.removeEventListener) {
        if (this._onOnline) window.removeEventListener('online', this._onOnline);
        if (this._onOffline) window.removeEventListener('offline', this._onOffline);
      }
      for (let i = 0; i < this.slots.length; i++) {
        const s = this.slots[i];
        if (s.reconnTimer) { clearTimeout(s.reconnTimer); s.reconnTimer = null; }
        if (s.connected) this._sendRawSlot(s, encodeDisconnect());
        this._cleanupSlot(s);
        s.connected = false;
        s.connecting = false;
      }
      this.connected = false;
      this.connecting = false;
      this.activeBroker = '';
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
