/*
 * Kuriniji War — networking layer.
 *
 *  AndroidTransport : real UDP mesh via the native Java bridge (window.KurinijiNative)
 *  SimTransport     : BroadcastChannel simulation for desktop browsers (same-room tabs)
 *  Lobby            : hostless lobby over flooded "lobby/beat" (deterministic roster, max 10)
 *  MatchNet         : compact gameplay event channel over the encrypted mesh
 *
 * Pure transport-agnostic logic is exported for Node tests (module.exports).
 */
(function (root, factory) {
  const S = (typeof module === 'object' && module.exports) ? require('./shared.js') : root.KWShared;
  const api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWNet = api;
})(typeof self !== 'undefined' ? self : globalThis, function (S) {
  'use strict';

  const SIM_BASE = { lat: 12.9716, lon: 77.5946 }; // demo location (Bengaluru) for browser preview

  function validId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(id); }
  function validColor(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); }
  function validWeapon(w) { return typeof w === 'string' && !!S.WEAPON_MAP[w]; }

  function sanitizePlayer(p, fallbackId) {
    if (!p) return null;
    const id = validId(p.id) ? p.id : (validId(fallbackId) ? fallbackId : '');
    if (!id) return null;
    return {
      id: id,
      name: S.sanitizeName(p.name),
      color: validColor(p.color) ? p.color : S.pickColor(0),
      weapon: validWeapon(p.weapon) ? p.weapon : S.DEFAULT_WEAPON
    };
  }

  // =========================================================================== AndroidTransport
  class AndroidTransport {
    constructor(bridge) {
      this.bridge = bridge;
      this.native = true;
      this.isAndroid = true;
      this.room = '';
      this.selfId = '';
      this.port = 0;
      this.localIp = '';
      this.listeners = new Set();
      this.peers = new Map();
      this.pollTimer = null;
      this.lastPollError = 0;
      this.nearbyRunning = false;
      this._poll = this._poll.bind(this);
      this.pollTimer = setInterval(this._poll, 40);
      if (typeof document !== 'undefined') {
        // Avoid keeping a hidden WebView busy at full poll rate.
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) {
            clearInterval(this.pollTimer);
            this.pollTimer = setInterval(this._poll, 300);
          } else {
            clearInterval(this.pollTimer);
            this.pollTimer = setInterval(this._poll, 40);
          }
        });
      }
    }

    on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
    _emit(evt) {
      this.listeners.forEach((cb) => { try { cb(evt); } catch (e) { console.error('transport listener', e); } });
    }

    _poll() {
      let raw;
      try { raw = this.bridge.poll(); } catch (e) { return; }
      if (!raw || raw === '[]') return;
      let list;
      try { list = JSON.parse(raw); } catch (e) { return; }
      if (!Array.isArray(list)) return;
      for (const ev of list) this._handleNative(ev);
    }

    _handleNative(ev) {
      if (!ev || !ev.type) return;
      switch (ev.type) {
        case 'mesh_listening':
          this.port = ev.port | 0;
          this._emit({ type: 'listening', port: this.port });
          break;
        case 'mesh_data':
          this._emit({ type: 'data', topic: ev.topic, payload: ev.payload, from: ev.from, hops: ev.hops });
          break;
        case 'mesh_message':
          this._emit({ type: 'message', topic: ev.topic, payload: ev.payload, from: ev.from, hops: ev.hops });
          break;
        case 'mesh_peer_join':
          this.peers.set(ev.id, { id: ev.id, host: ev.host, port: ev.port, direct: true });
          this._emit({ type: 'peer_join', id: ev.id, host: ev.host, port: ev.port });
          break;
        case 'mesh_peer_leave':
          this.peers.delete(ev.id);
          this._emit({ type: 'peer_leave', id: ev.id, reason: ev.reason });
          break;
        case 'mesh_delivered':
          this._emit({ type: 'delivered', ref: ev.ref, from: ev.from });
          break;
        case 'mesh_warning':
        case 'nearby_warning':
          this._emit({ type: 'warning', message: ev.message || '' });
          break;
        case 'location_update':
          this._emit({ type: 'location_update', lat: ev.lat, lon: ev.lon, acc: ev.acc, ts: ev.ts, provider: ev.provider });
          break;
        case 'location_problem':
          this._emit({ type: 'location_problem', reason: ev.reason || 'unknown' });
          break;
        case 'location_permission':
          this._emit({ type: 'location_permission', granted: !!ev.granted });
          break;
        default:
          this._emit(ev);
      }
    }

    start(room, id) {
      this.room = room;
      this.selfId = id;
      this.peers.clear();
      const res = JSON.parse(this.bridge.joinRoom(room, id) || '{}');
      if (!res.ok) throw new Error(res.error || 'Unable to open UDP mesh');
      this.port = res.port | 0;
      this.localIp = res.localIp || '';
      return { ok: true, port: this.port, localIp: this.localIp };
    }

    getLocalIp() {
      if (this.localIp) return this.localIp;
      try {
        if (this.bridge && this.bridge.getLocalIp) {
          this.localIp = this.bridge.getLocalIp() || '';
        }
      } catch (e) { /* ignore */ }
      return this.localIp;
    }

    stop() {
      try { this.bridge.leaveRoom(); } catch (e) { /* ignore */ }
      this.room = '';
      this.port = 0;
      this.peers.clear();
    }

    addSeed(host, port) {
      try { return this.bridge.addSeed(String(host || ''), port | 0); } catch (e) { return false; }
    }

    broadcast(topic, payload) {
      try { return this.bridge.broadcast(topic, JSON.stringify(payload)); } catch (e) { return ''; }
    }

    sendTo(dst, topic, payload) {
      try { return this.bridge.sendTo(dst, topic, JSON.stringify(payload)); } catch (e) { return ''; }
    }

    getPort() { return this.port; }

    getRoomInfo() {
      try { return JSON.parse(this.bridge.getRoomInfo() || '{}'); } catch (e) { return {}; }
    }

    // ---- nearby / location
    startNearby(selfId) {
      try {
        const res = JSON.parse(this.bridge.startNearby(selfId || this.selfId) || '{}');
        this.nearbyRunning = !!res.running;
        return res;
      } catch (e) { return { ok: false, running: false, error: String(e) }; }
    }
    stopNearby() { try { this.bridge.stopNearby(); } catch (e) { /* ignore */ } this.nearbyRunning = false; }
    isNearbyRunning() { return this.nearbyRunning; }
    updatePresence(obj) {
      try { return this.bridge.updatePresence(JSON.stringify(obj || {})); } catch (e) { return false; }
    }
    getNearbyPeers() {
      try { const list = JSON.parse(this.bridge.getNearbyPeers() || '[]'); return Array.isArray(list) ? list : []; } catch (e) { return []; }
    }
    getLocation() {
      try { return JSON.parse(this.bridge.getLocation() || '{}'); } catch (e) { return { ok: false, reason: 'bridge' }; }
    }
    hasLocationPermission() { try { return !!this.bridge.hasLocationPermission(); } catch (e) { return false; } }
    requestLocationPermission() { try { return !!this.bridge.requestLocationPermission(); } catch (e) { return false; } }
    hasCameraPermission() { try { return !!(this.bridge && this.bridge.hasCameraPermission && this.bridge.hasCameraPermission()); } catch (e) { return false; } }
    requestCameraPermission() { try { return !!(this.bridge && this.bridge.requestCameraPermission && this.bridge.requestCameraPermission()); } catch (e) { return false; } }
    vibrate(ms) { try { this.bridge.vibrate(ms | 0); } catch (e) { /* ignore */ } }
    keepScreenOn(on) { try { this.bridge.keepScreenOn(!!on); } catch (e) { /* ignore */ } }
    getDeviceInfo() { try { return JSON.parse(this.bridge.getDeviceInfo() || '{}'); } catch (e) { return {}; } }
    destroy() { this.stop(); clearInterval(this.pollTimer); this.listeners.clear(); this.stopNearby(); }
  }

  // =========================================================================== SimTransport
  class SimTransport {
    constructor(opts) {
      this.native = false;
      this.isAndroid = false;
      this.room = '';
      this.selfId = '';
      this.port = 0;
      this.localIp = '';
      this.listeners = new Set();
      this.peers = new Map();
      this.channel = null;
      this._closed = false;
      this._onMessage = this._onMessage.bind(this);
      this._presenceTimer = null;
      this.demo = !!(opts && opts.demo);
      this.isIOS = !!(opts && opts.ios) || (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || ''));
      this._iosBridge = (typeof window !== 'undefined' && window.KurinijiIOS) ? window.KurinijiIOS : null;
      this._iosPollTimer = null;
      if (this._iosBridge && typeof this._iosBridge.poll === 'function') {
        this._iosPollTimer = setInterval(() => this._pollIos(), 120);
      }
    }

    _pollIos() {
      if (!this._iosBridge || this._closed) return;
      let raw;
      try { raw = this._iosBridge.poll(); } catch (e) { return; }
      if (!raw || raw === '[]') return;
      let list;
      try { list = JSON.parse(raw); } catch (e) { return; }
      if (!Array.isArray(list)) return;
      for (const ev of list) {
        if (ev && ev.type) this._emit(ev);
      }
    }

    on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
    _emit(evt) {
      this.listeners.forEach((cb) => { try { cb(evt); } catch (e) { console.error('transport listener', e); } });
    }

    start(room, id) {
      if (typeof BroadcastChannel === 'undefined') throw new Error('BroadcastChannel unavailable');
      this.room = room;
      this.selfId = id;
      this._closed = false;
      this.port = 43000 + Math.floor(Math.random() * 2000);
      this.channel = new BroadcastChannel('kuriniji-sim-' + room);
      this.channel.onmessage = this._onMessage;
      this._post({ kind: 'presence', id: this.selfId, port: this.port });
      this._presenceTimer = setInterval(() => {
        if (this.channel) this._post({ kind: 'presence', id: this.selfId, port: this.port });
      }, 1800);
      return { ok: true, port: this.port };
    }

    _post(msg) {
      if (!this.channel) return;
      try { this.channel.postMessage(msg); } catch (e) { /* ignore */ }
    }

    _onMessage(e) {
      const m = e && e.data;
      if (!m || typeof m !== 'object' || this._closed) return;
      if (m.kind === 'presence') {
        if (m.id === this.selfId) return;
        if (!validId(m.id)) return;
        const known = this.peers.has(m.id);
        this.peers.set(m.id, { id: m.id, host: '127.0.0.1', port: m.port || 0, direct: true });
        if (!known) {
          this._emit({ type: 'peer_join', id: m.id, host: '127.0.0.1', port: m.port || 0 });
          this._post({ kind: 'presence', id: this.selfId, port: this.port });
        }
        return;
      }
      if (m.kind === 'bye') {
        if (this.peers.delete(m.id)) this._emit({ type: 'peer_leave', id: m.id, reason: 'bye' });
        return;
      }
      if (m.from === this.selfId) return;
      if (m.kind === 'data') {
        this._emit({ type: 'data', topic: m.topic, payload: m.payload, from: m.from, hops: 1 });
      } else if (m.kind === 'message') {
        if (m.to !== this.selfId) return;
        this._emit({ type: 'message', topic: m.topic, payload: m.payload, from: m.from, hops: 1 });
        // Simulate the mesh ack so sendTo delivery callbacks behave the same.
        setTimeout(() => this._emit({ type: 'delivered', ref: m.mid, from: m.from }), 25);
      } else if (m.kind === 'ack') {
        if (m.to === this.selfId) this._emit({ type: 'delivered', ref: m.ref, from: m.from });
      }
    }

    stop() {
      if (this._closed) return;
      this._closed = true;
      this._post({ kind: 'bye', id: this.selfId });
      if (this._presenceTimer) clearInterval(this._presenceTimer);
      this._presenceTimer = null;
      if (this.channel) { try { this.channel.close(); } catch (e) { /* ignore */ } }
      this.channel = null;
      this.peers.clear();
    }

    addSeed() { return true; }
    broadcast(topic, payload) {
      const mid = Math.random().toString(16).slice(2, 12);
      this._post({ kind: 'data', from: this.selfId, topic, payload, mid });
      return mid;
    }
    sendTo(dst, topic, payload) {
      const mid = Math.random().toString(16).slice(2, 12);
      this._post({ kind: 'message', from: this.selfId, to: dst, topic, payload, mid });
      return mid;
    }
    getPort() { return this.port; }
    getRoomInfo() { return { running: !this._closed, id: this.selfId, room: this.room, port: this.port, peers: Array.from(this.peers.values()) }; }

    // ---- nearby / location (demo data for desktop preview; real GPS / CoreLocation on iOS)
    startNearby() {
      this.nearbyDemo = this.demo;
      if (this._iosBridge && this._iosBridge.requestLocationPermission) {
        try { this._iosBridge.requestLocationPermission(); } catch (e) { /* ignore */ }
      }
      return { ok: true, running: true, demo: this.demo };
    }
    stopNearby() { this.nearbyDemo = false; }
    isNearbyRunning() { return !!this.nearbyDemo; }
    updatePresence() { return true; }
    getLocation() {
      if (this.demo) {
        const loc = { ok: true, lat: SIM_BASE.lat, lon: SIM_BASE.lon, acc: 12, ts: Date.now(), demo: true };
        // Emit asynchronously so listeners registered after this call also receive it.
        setTimeout(() => this._emit({ type: 'location_update', lat: loc.lat, lon: loc.lon, acc: loc.acc, ts: loc.ts, provider: 'sim' }), 0);
        return loc;
      }
      if (this._iosBridge && this._iosBridge.getLocation) {
        try { this._iosBridge.getLocation(); } catch (e) { /* ignore */ }
        return { ok: true, pending: true, provider: 'ios-corelocation' };
      }
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const c = pos && pos.coords;
              if (!c) return;
              this._emit({ type: 'location_update', lat: c.latitude, lon: c.longitude, acc: c.accuracy || 15, ts: pos.timestamp || Date.now(), provider: 'web-geo' });
            },
            (err) => {
              this._emit({ type: 'location_problem', reason: (err && err.message) || 'denied' });
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
          );
          return { ok: true, pending: true, provider: 'web-geo' };
        } catch (e) { /* fall through */ }
      }
      return { ok: false, reason: 'unavailable' };
    }
    hasLocationPermission() { return this.demo || !!(typeof navigator !== 'undefined' && navigator.geolocation) || !!this._iosBridge; }
    requestLocationPermission() {
      if (this._iosBridge && this._iosBridge.requestLocationPermission) {
        try { return !!this._iosBridge.requestLocationPermission(); } catch (e) { return false; }
      }
      return true;
    }
    hasCameraPermission() { return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
    requestCameraPermission() {
      if (this._iosBridge && this._iosBridge.requestCameraPermission) {
        try { return !!this._iosBridge.requestCameraPermission(); } catch (e) { return false; }
      }
      setTimeout(() => this._emit({ type: 'camera_permission', granted: true }), 50);
      return true;
    }
    getNearbyPeers() {
      if (!this.demo) return [];
      // Offsets roughly 0.8 km, 3.5 km, 11 km, 27 km, 64 km from the demo base point.
      return [
        { id: 'sim_vex', name: 'Vex', color: '#6fd6ff', room: 'ARK7Q', count: 3, lat: SIM_BASE.lat + 0.0062, lon: SIM_BASE.lon + 0.0041, acc: 9, port: 0, lastSeen: Date.now() },
        { id: 'sim_zara', name: 'Zara', color: '#ff6b9e', room: 'NOVA2', count: 7, lat: SIM_BASE.lat - 0.0210, lon: SIM_BASE.lon + 0.0240, acc: 14, port: 0, lastSeen: Date.now() },
        { id: 'sim_rook', name: 'Rook', color: '#9dff6b', room: 'ARK7Q', count: 3, lat: SIM_BASE.lat + 0.0740, lon: SIM_BASE.lon - 0.0510, acc: 18, port: 0, lastSeen: Date.now() },
        { id: 'sim_kaito', name: 'Kaito', color: '#b79bff', room: 'IRON9', count: 10, lat: SIM_BASE.lat + 0.1900, lon: SIM_BASE.lon + 0.1300, acc: 22, port: 0, lastSeen: Date.now() },
        { id: 'sim_sable', name: 'Sable', color: '#ffb347', room: '', count: 0, lat: SIM_BASE.lat + 0.5200, lon: SIM_BASE.lon - 0.2400, acc: 30, port: 0, lastSeen: Date.now() },
        { id: 'sim_onyx', name: 'Onyx', color: '#54e6c4', room: 'EDGE4', count: 2, lat: null, lon: null, acc: -1, port: 0, lastSeen: Date.now() }
      ];
    }
    vibrate(ms) {
      if (this._iosBridge && this._iosBridge.vibrate) {
        try { this._iosBridge.vibrate(ms | 0); return; } catch (e) { /* ignore */ }
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(ms | 0); } catch (e) { /* ignore */ }
      }
    }
    keepScreenOn(on) {
      if (this._iosBridge && this._iosBridge.keepScreenOn) {
        try { this._iosBridge.keepScreenOn(!!on); } catch (e) { /* ignore */ }
      }
    }
    getDeviceInfo() { return { platform: this._iosBridge ? 'ios' : (this.isIOS ? 'ios-web' : 'browser'), app: S.APP_VERSION }; }
    destroy() {
      this.stop();
      if (this._iosPollTimer) { clearInterval(this._iosPollTimer); this._iosPollTimer = null; }
      this.listeners.clear();
    }
  }

  // =========================================================================== HybridTransport (Cloud WSS Relay + LAN UDP Mesh)
  const HYBRID_DEDUPE_MS = 12000;

  class HybridTransport {
    constructor(lan, cloud) {
      this.lan = lan;
      this.cloud = cloud;
      this.native = !!lan.native;
      this.isAndroid = !!lan.isAndroid;
      this.room = '';
      this.selfId = '';
      this.port = 0;
      this.localIp = '';
      this.listeners = new Set();
      this._seen = new Map();
      this._pruneTimer = setInterval(() => this._pruneSeen(), 5000);

      lan.on((evt) => this._onLanEvent(evt));
      if (cloud) cloud.on((evt) => this._onCloudEvent(evt));
    }

    on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
    _emit(evt) {
      this.listeners.forEach((cb) => { try { cb(evt); } catch (e) { console.error('hybrid listener', e); } });
    }

    _markNew(mid) {
      if (!mid) return true;
      const now = Date.now();
      if (this._seen.has(mid)) return false;
      this._seen.set(mid, now + HYBRID_DEDUPE_MS);
      return true;
    }

    _pruneSeen() {
      const now = Date.now();
      this._seen.forEach((exp, k) => { if (exp <= now) this._seen.delete(k); });
    }

    _newMid() {
      return (this.selfId || 'p').slice(0, 6) + '-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 7);
    }

    _onLanEvent(evt) {
      if (!evt) return;
      if (evt.type === 'listening') { this.port = evt.port | 0; }
      if (evt.type === 'data' || evt.type === 'message') {
        // Dedupe envelopes carrying a hybrid mid inside payload.__hmid
        const p = evt.payload;
        if (p && typeof p === 'object' && p.__hmid) {
          if (!this._markNew(p.__hmid)) return;
        }
      }
      this._emit(evt);
    }

    _onCloudEvent(evt) {
      if (!evt) return;
      if (evt.type === 'relay_status') {
        this._emit(evt);
        return;
      }
      if (evt.type === 'data' || evt.type === 'message') {
        const p = evt.payload;
        const mid = evt.mid || (p && typeof p === 'object' ? p.__hmid : '');
        if (!this._markNew(mid)) return;
      }
      this._emit(evt);
    }

    start(room, id) {
      this.room = room;
      this.selfId = id;
      this._seen.clear();
      let lanRes = { ok: false, port: 0, localIp: '' };
      try { lanRes = this.lan.start(room, id) || lanRes; } catch (e) { console.warn('[Hybrid] LAN start:', e); }
      this.port = lanRes.port | 0;
      this.localIp = lanRes.localIp || (this.lan.getLocalIp ? this.lan.getLocalIp() : '');
      if (this.cloud) {
        try { this.cloud.joinRoom(room, id); } catch (e) { console.warn('[Hybrid] Cloud start:', e); }
      }
      return { ok: true, port: this.port, localIp: this.localIp, cloud: !!(this.cloud && this.cloud.connected) };
    }

    stop() {
      if (this.cloud) { try { this.cloud.leaveRoom(); } catch (e) {} }
      try { this.lan.stop(); } catch (e) {}
      this.room = '';
      this.port = 0;
    }

    addSeed(host, port) { return this.lan.addSeed ? this.lan.addSeed(host, port) : false; }

    broadcast(topic, payload) {
      const mid = this._newMid();
      const wrapped = (payload && typeof payload === 'object' && !Array.isArray(payload))
        ? Object.assign({ __hmid: mid }, payload) : payload;
      let sent = false;
      if (this.cloud && this.cloud.broadcast(topic, wrapped, mid)) sent = true;
      try { this.lan.broadcast(topic, wrapped); sent = true; } catch (e) {}
      return sent ? mid : '';
    }

    sendTo(dst, topic, payload) {
      const mid = this._newMid();
      const wrapped = (payload && typeof payload === 'object' && !Array.isArray(payload))
        ? Object.assign({ __hmid: mid }, payload) : payload;
      let sent = false;
      if (this.cloud && this.cloud.sendTo(dst, topic, wrapped, mid)) sent = true;
      try { this.lan.sendTo(dst, topic, wrapped); sent = true; } catch (e) {}
      return sent ? mid : '';
    }

    getPort() { return this.port || (this.lan.getPort ? this.lan.getPort() : 0); }
    getLocalIp() { return this.localIp || (this.lan.getLocalIp ? this.lan.getLocalIp() : ''); }
    getRoomInfo() { return this.lan.getRoomInfo ? this.lan.getRoomInfo() : {}; }
    getStatus() {
      const ip = this.getLocalIp();
      const g = (typeof globalThis !== 'undefined') ? globalThis : {};
      const cgnat = (g.KWRelay && g.KWRelay.isCgnatIp)
        ? g.KWRelay.isCgnatIp(ip) : /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip || '');
      return {
        cloudConnected: !!(this.cloud && this.cloud.connected),
        cloudConnecting: !!(this.cloud && this.cloud.connecting),
        broker: (this.cloud && this.cloud.activeBroker) || '',
        lanPort: this.getPort(),
        localIp: ip,
        isCgnat: cgnat
      };
    }

    startNearby(selfId) {
      this.selfId = selfId || this.selfId;
      let lanRes = { ok: false, running: false };
      try { lanRes = this.lan.startNearby(this.selfId) || lanRes; } catch (e) {}
      if (this.cloud) {
        try { this.cloud.startNearby(this.selfId); } catch (e) {}
      }
      return { ok: true, running: true, lan: !!lanRes.running, cloud: !!(this.cloud) };
    }
    stopNearby() {
      if (this.cloud) { try { this.cloud.stopNearby(); } catch (e) {} }
      try { this.lan.stopNearby(); } catch (e) {}
    }
    isNearbyRunning() { return !!(this.lan.isNearbyRunning() || (this.cloud && this.cloud.nearbyRunning)); }
    updatePresence(obj) {
      try { this.lan.updatePresence(obj); } catch (e) {}
      if (this.cloud) { try { this.cloud.updatePresence(obj); } catch (e) {} }
      return true;
    }
    getNearbyPeers() {
      const byId = new Map();
      const lanList = (this.lan.getNearbyPeers && this.lan.getNearbyPeers()) || [];
      const cloudList = (this.cloud && this.cloud.getNearbyPeers && this.cloud.getNearbyPeers()) || [];
      cloudList.forEach((p) => { if (p && p.id) byId.set(p.id, p); });
      // LAN entries win when both exist because they carry direct LAN host IP for zero-latency seeding!
      lanList.forEach((p) => { if (p && p.id) byId.set(p.id, Object.assign({}, byId.get(p.id) || {}, p)); });
      return Array.from(byId.values());
    }
    getLocation() { return this.lan.getLocation ? this.lan.getLocation() : { ok: false }; }
    hasLocationPermission() { return this.lan.hasLocationPermission ? this.lan.hasLocationPermission() : false; }
    requestLocationPermission() { return this.lan.requestLocationPermission ? this.lan.requestLocationPermission() : false; }
    hasCameraPermission() { return this.lan.hasCameraPermission ? this.lan.hasCameraPermission() : false; }
    requestCameraPermission() { return this.lan.requestCameraPermission ? this.lan.requestCameraPermission() : false; }
    vibrate(ms) { if (this.lan.vibrate) this.lan.vibrate(ms); }
    keepScreenOn(on) { if (this.lan.keepScreenOn) this.lan.keepScreenOn(on); }
    getDeviceInfo() { return this.lan.getDeviceInfo ? this.lan.getDeviceInfo() : {}; }
    destroy() {
      if (this._pruneTimer) { clearInterval(this._pruneTimer); this._pruneTimer = null; }
      if (this.cloud) { try { this.cloud.destroy(); } catch (e) {} }
      try { this.lan.destroy(); } catch (e) {}
      this.listeners.clear();
    }
  }

  function detectNative() {
    try { return typeof KurinijiNative !== 'undefined' && KurinijiNative && typeof KurinijiNative.poll === 'function'; } catch (e) { return false; }
  }

  function detectIOS() {
    try {
      if (typeof window !== 'undefined' && window.KurinijiIOS && window.KurinijiIOS.isIOS) return true;
      if (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '')) return true;
      if (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  // =========================================================================== Lobby
  const BEAT_MS = 850;
  const PEER_TIMEOUT_MS = 6500;
  const ALL_READY_DELAY_MS = 2800; // gives 3rd..10th player time to join before auto-start!
  const MIN_LINEUP = S.MIN_PLAYERS || 2;
  const MAX_LINEUP = S.MAX_PLAYERS || 10;

  class Lobby {
    constructor(opts) {
      this.transport = opts.transport;
      this.me = sanitizePlayer(opts.identity);
      this.room = '';
      this.onUpdate = opts.onUpdate || function () {};
      this.onStart = opts.onStart || function () {};
      this.onNotice = opts.onNotice || function () {};
      this.peers = new Map();
      this.ready = false;
      this.arMode = false;
      this.rounds = S.DEFAULT_ROUNDS || 3;
      this.joinTs = 0;
      this.paused = true;
      this.started = false;
      this.pendingStart = null;
      this.unsub = null;
      this.beatTimer = null;
      this.tickTimer = null;
      this.allReadySince = 0;
      this.startedFired = false;
      this._lastSig = '';
      this.transportPeers = new Map();
    }

    _meRecord() {
      return {
        id: this.me.id, name: this.me.name, color: this.me.color, weapon: this.me.weapon,
        ready: this.ready, arMode: this.arMode, rounds: this.rounds, joinTs: this.joinTs, ts: Date.now()
      };
    }

    start(room) {
      const norm = S.normalizeRoom(room);
      if (!norm) throw new Error('Invalid room code');
      this.room = norm;
      this.peers.clear();
      this.transportPeers.clear();
      this.ready = false;
      this.paused = false;
      this.started = false;
      this.startedFired = false;
      this.pendingStart = null;
      this.joinTs = Date.now();
      this.allReadySince = 0;
      this._lastSig = '';
      this.unsub = this.transport.on((evt) => this._onEvent(evt));
      const res = this.transport.start(this.room, this.me.id);
      this.port = res && res.port ? res.port : 0;
      this._startTimers();
      this._sendBeat();
      // Beat quickly across both LAN + multi-broker CloudRelay so players 1..10 see us instantaneously!
      setTimeout(() => { if (!this.paused && this.room) this._sendBeat(); }, 150);
      setTimeout(() => { if (!this.paused && this.room) this._sendBeat(); }, 420);
      setTimeout(() => { if (!this.paused && this.room) this._sendBeat(); }, 820);
      setTimeout(() => { if (!this.paused && this.room) this._sendBeat(); }, 1400);
      this._changed(true);
      return { ok: true, port: this.port, localIp: (res && res.localIp) ? res.localIp : '' };
    }

    _startTimers() {
      this._stopTimers();
      this.beatTimer = setInterval(() => { if (!this.paused && !this.pendingStart) this._sendBeat(); }, BEAT_MS);
      this.tickTimer = setInterval(() => this.tick(), 200);
    }
    _stopTimers() {
      if (this.beatTimer) clearInterval(this.beatTimer);
      if (this.tickTimer) clearInterval(this.tickTimer);
      this.beatTimer = null; this.tickTimer = null;
    }

    _sendBeat() {
      if (!this.room || this.started) return;
      const rec = this._meRecord();
      // Keep joinTs stable across beats.
      rec.joinTs = this.joinTs;
      this.transport.broadcast('lobby/beat', rec);
    }

    setProfile(patch) {
      if (!patch) return;
      if (patch.name != null) this.me.name = S.sanitizeName(patch.name);
      if (patch.color != null && validColor(patch.color)) this.me.color = patch.color;
      if (patch.weapon != null && validWeapon(patch.weapon)) this.me.weapon = patch.weapon;
      if (!this.paused && !this.pendingStart) { this._sendBeat(); this._changed(true); }
    }

    setReady(r) {
      this.ready = !!r;
      if (!this.paused && !this.pendingStart) { this._sendBeat(); this._changed(true); }
    }

    setArMode(on) {
      this.arMode = !!on;
      if (!this.paused && !this.pendingStart) { this._sendBeat(); this._changed(true); }
    }

    setRounds(n) {
      this.rounds = S.normalizeRounds ? S.normalizeRounds(n) : (Number(n) || 3);
      if (!this.paused && !this.pendingStart) { this._sendBeat(); this._changed(true); }
    }

    _onEvent(evt) {
      if (!evt) return;
      if (evt.type === 'data') {
        const p = evt.payload;
        if (!p || typeof p !== 'object') return;
        if (evt.topic === 'lobby/beat') {
          if (!validId(p.id) || p.id === this.me.id) return;
          const rec = sanitizePlayer(p, p.id);
          if (!rec) return;
          rec.ready = !!p.ready;
          rec.arMode = !!p.arMode;
          rec.rounds = S.normalizeRounds ? S.normalizeRounds(p.rounds) : (Number(p.rounds) || 3);
          rec.joinTs = Number(p.joinTs) || 0;
          rec.lastSeen = Date.now();
          const prev = this.peers.get(rec.id);
          this.peers.set(rec.id, rec);
          if (!prev && !this.paused) {
            this.allReadySince = 0; // Reset auto-start countdown whenever a new friend joins!
            this._sendBeat(); // reply immediately so newcomer sees us
          }
          this._changed(false);
        } else if (evt.topic === 'lobby/leave') {
          if (validId(p.id) && this.peers.delete(p.id)) this._changed(false);
        } else if (evt.topic === 'lobby/start') {
          this._acceptStart(p, evt.from);
        }
      } else if (evt.type === 'relay_status' && evt.status === 'connected') {
        if (!this.paused && !this.pendingStart && this.room) {
          this._sendBeat();
          setTimeout(() => { if (!this.paused && !this.pendingStart && this.room) this._sendBeat(); }, 250);
        }
      } else if (evt.type === 'peer_join') {
        this.transportPeers.set(evt.id, evt);
        if (!evt.id || evt.id === this.me.id) return;
        if (!this.paused && !this.pendingStart) this._sendBeat();
        this._changed(false);
      } else if (evt.type === 'peer_leave') {
        this.transportPeers.delete(evt.id);
        this._changed(false);
      } else if (evt.type === 'listening') {
        this.port = evt.port | 0;
        this._changed(true);
      }
    }

    _snapshot() {
      const selfRec = this._meRecord();
      const all = [selfRec].concat(Array.from(this.peers.values()));
      const { roster, waiting } = S.computeRoster(all);
      const selfAccepted = roster.some((p) => p.id === this.me.id);
      const coordinator = roster.length ? roster[0].id : null;
      const allReady = roster.length > 0 && roster.every((p) => !!p.ready);
      const hasMinPlayers = roster.length >= MIN_LINEUP;
      const canStart = (coordinator === this.me.id) && selfAccepted && hasMinPlayers && allReady;
      return {
        room: this.room, me: this.me, ready: this.ready, arMode: this.arMode, rounds: this.rounds, selfAccepted: selfAccepted,
        roster: roster, waiting: waiting, coordinator: coordinator, allReady: allReady,
        hasMinPlayers: hasMinPlayers, canStart: canStart,
        rosterSize: roster.length, min: MIN_LINEUP, max: MAX_LINEUP, port: this.port || 0,
        transportPeers: this.transportPeers.size, paused: this.paused,
        pendingStart: this.pendingStart ? { matchId: this.pendingStart.matchId, localStartAt: this.pendingStart.localStartAt, coordinator: this.pendingStart.coordinator, arMode: !!this.pendingStart.arMode, rounds: this.pendingStart.rounds } : null,
        isCoordinator: coordinator === this.me.id
      };
    }

    /** Coordinated start (requires MIN_LINEUP..MAX_LINEUP players and everyone ready — no solo lobby starts). */
    startNow() {
      if (this.paused || this.pendingStart || this.started) return false;
      const snap = this._snapshot();
      if (!snap.isCoordinator || !snap.selfAccepted) return false;
      if (snap.roster.length < MIN_LINEUP) return false;
      if (!snap.allReady) return false;
      this._beginStart(snap.roster);
      return true;
    }

    _beginStart(roster) {
      if (this.pendingStart || this.started) return;
      const now = Date.now();
      const matchId = this.room + '-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const mc = Math.random().toString(36).slice(2, 8).padEnd(6, 'x');
      const lineup = roster.slice(0, MAX_LINEUP).map((p) => ({
        id: p.id, name: S.sanitizeName(p.name), color: validColor(p.color) ? p.color : '#ffb347',
        weapon: validWeapon(p.weapon) ? p.weapon : S.DEFAULT_WEAPON
      }));
      const rCnt = S.normalizeRounds ? S.normalizeRounds(this.rounds) : (Number(this.rounds) || 3);
      this.pendingStart = { matchId, mc, lineup, arMode: !!this.arMode, rounds: rCnt, localStartAt: now + S.COUNTDOWN_MS, coordinator: this.me.id, ts: now, startAt: now + S.COUNTDOWN_MS };
      const payload = { matchId, mc, lineup, arMode: !!this.arMode, rounds: rCnt, startAt: now + S.COUNTDOWN_MS, ts: now, coordinator: this.me.id };
      this._startPayload = payload;
      this._lastStartSent = now;
      this.transport.broadcast('lobby/start', payload);
      this._changed(true);
    }

    _acceptStart(p, from) {
      if (!p || typeof p !== 'object' || this.started || this.startedFired) return;
      if (this.pendingStart) return; // already starting with this (or earlier) match
      if (!validId(p.matchId) || typeof p.mc !== 'string' || !Array.isArray(p.lineup)) return;
      const snap = this._snapshot();
      // Only the current deterministic coordinator may start the match.
      if (!validId(from) || from !== snap.coordinator) return;
      const lineup = [];
      const seen = new Set();
      for (const raw of p.lineup) {
        const clean = sanitizePlayer(raw, raw && raw.id);
        if (!clean || seen.has(clean.id)) continue;
        seen.add(clean.id);
        lineup.push(clean);
        if (lineup.length >= MAX_LINEUP) break;
      }
      if (lineup.length < MIN_LINEUP || !seen.has(this.me.id)) return; // require 2-10 players and self in roster
      const rCnt = S.normalizeRounds ? S.normalizeRounds(p.rounds) : (Number(p.rounds) || 3);
      const delay = S.clamp((Number(p.startAt) || 0) - (Number(p.ts) || 0), 500, 6000) || S.COUNTDOWN_MS;
      this.pendingStart = { matchId: p.matchId, mc: p.mc, lineup, arMode: !!p.arMode, rounds: rCnt, localStartAt: Date.now() + delay, coordinator: from, ts: Number(p.ts) || Date.now(), startAt: Number(p.startAt) || 0 };
      this._changed(true);
    }

    _prune() {
      const now = Date.now();
      let changed = false;
      for (const [id, p] of this.peers) {
        if (now - p.lastSeen > PEER_TIMEOUT_MS) { this.peers.delete(id); changed = true; }
      }
      return changed;
    }

    tick() {
      const now = Date.now();
      if (this.pendingStart) {
        if (now >= this.pendingStart.localStartAt) {
          const pending = this.pendingStart;
          this.pendingStart = null;
          this._startPayload = null;
          this.started = true;
          this.startedFired = true;
          this.paused = true;
          this._stopTimers();
          try {
            this.onStart({
              matchId: pending.matchId, mc: pending.mc, lineup: pending.lineup.map((p) => Object.assign({}, p)),
              room: this.room, selfId: this.me.id, coordinator: pending.coordinator, arMode: !!pending.arMode,
              rounds: pending.rounds || (S.DEFAULT_ROUNDS || 3)
            });
          } catch (e) { console.error('onStart', e); }
        } else if (this._startPayload && now - this._lastStartSent >= 420) {
          // Redundant start broadcasts (UDP is lossy). Receivers dedupe via pending matchId.
          this._lastStartSent = now;
          try { this.transport.broadcast('lobby/start', this._startPayload); } catch (e) { /* ignore */ }
        }
        return;
      }
      if (this.paused || this.started) return;
      if (this._prune()) this._changed(false);
      const snap = this._snapshot();
      if (snap.selfAccepted && snap.isCoordinator) {
        if (snap.roster.length >= MIN_LINEUP && snap.allReady) {
          if (!this.allReadySince) this.allReadySince = now;
          if (now - this.allReadySince >= ALL_READY_DELAY_MS) {
            this._beginStart(snap.roster);
            return;
          }
        } else {
          this.allReadySince = 0;
        }
      } else {
        this.allReadySince = 0;
      }
      this._changed(false);
    }

    _changed(force) {
      const snap = this._snapshot();
      const sig = [
        snap.room, snap.selfAccepted, snap.ready, snap.arMode ? 1 : 0, snap.rounds || 3, snap.allReady, snap.isCoordinator, snap.port, snap.transportPeers,
        snap.pendingStart ? snap.pendingStart.matchId + ':' + snap.pendingStart.localStartAt : '',
        snap.roster.map((p) => p.id + '~' + p.name + '~' + p.color + '~' + p.weapon + '~' + (p.ready ? 1 : 0) + '~' + (p.arMode ? 1 : 0) + '~' + (p.rounds || 3) + '~' + p.joinTs).join('|'),
        'W' + snap.waiting.map((p) => p.id + '~' + p.name).join('|')
      ].join('||');
      if (!force && sig === this._lastSig) return;
      this._lastSig = sig;
      try { this.onUpdate(snap); } catch (e) { console.error('lobby onUpdate', e); }
    }

    getState() { return this._snapshot(); }

    /** Called after a match ends: reopen the lobby with a fresh join order. */
    resume() {
      if (!this.room) return;
      this._stopTimers();
      this.paused = false;
      this.started = false;
      this.startedFired = false;
      this.pendingStart = null;
      this.ready = false;
      this.peers.clear();
      this.joinTs = Date.now();
      this.allReadySince = 0;
      this._lastSig = '';
      this._startPayload = null;
      this._startTimers();
      this._sendBeat();
      this._changed(true);
    }

    leave() {
      this._stopTimers();
      if (this.room && this.transport) {
        try { this.transport.broadcast('lobby/leave', { id: this.me.id }); } catch (e) { /* ignore */ }
      }
      if (this.unsub) { try { this.unsub(); } catch (e) { /* ignore */ } }
      this.unsub = null;
      try { this.transport.stop(); } catch (e) { /* ignore */ }
      this.room = '';
      this.paused = true;
      this.pendingStart = null;
      this.peers.clear();
      this.transportPeers.clear();
    }
  }

  // =========================================================================== MatchNet
  class MatchNet {
    constructor(opts) {
      this.transport = opts.transport;
      this.selfId = opts.selfId;
      this.matchId = opts.matchId;
      this.mc = opts.mc;
      this.lineup = opts.lineup || [];
      this.rosterIds = new Set(this.lineup.map((p) => p.id));
      this.callbacks = opts.callbacks || {};
      this.unsub = null;
      this.sent = 0; this.received = 0;
      this.maxPacketHint = 0;
      this._pendingHits = new Map(); // hitId -> { timer, tries, sentAt, sendFn }
      this.lastRttMs = 0;
    }

    start() {
      if (this.unsub) return;
      this.unsub = this.transport.on((evt) => this._onEvent(evt));
    }

    stop() {
      if (this.unsub) { try { this.unsub(); } catch (e) { /* ignore */ } }
      this.unsub = null;
      this._clearPendingHits();
    }

    _clearPendingHits() {
      this._pendingHits.forEach((entry) => {
        if (entry && entry.timer) clearTimeout(entry.timer);
      });
      this._pendingHits.clear();
    }

    _trackPendingHit(hitId, sendFn) {
      if (!hitId || typeof sendFn !== 'function') return;
      if (this._pendingHits.has(hitId)) return;
      const entry = { timer: null, tries: 1, sentAt: Date.now(), sendFn: sendFn };
      const schedule = () => {
        entry.timer = setTimeout(() => {
          if (!this._pendingHits.has(hitId)) return;
          if (entry.tries >= 4) {
            this._pendingHits.delete(hitId);
            return;
          }
          entry.tries++;
          try { entry.sendFn(); } catch (e) { /* ignore */ }
          schedule();
        }, 180);
        if (entry.timer && typeof entry.timer.unref === 'function') entry.timer.unref();
      };
      this._pendingHits.set(hitId, entry);
      schedule();
    }

    _cb(name, a, b) {
      // Support BOTH constructor `callbacks: { onHit }` AND direct property assignment `mc.onHit = fn`!
      const fn = (this.callbacks && typeof this.callbacks[name] === 'function')
        ? this.callbacks[name]
        : (typeof this[name] === 'function' ? this[name] : null);
      if (fn) {
        try { fn(a, b); } catch (e) { console.error('matchnet callback ' + name, e); }
      }
    }

    _onEvent(evt) {
      if (!evt) return;
      if (evt.type === 'data' && evt.topic === 'game/evt') {
        const p = evt.payload;
        if (!p || typeof p !== 'object' || p.m !== this.mc) return;
        const from = evt.from;
        if (!this.rosterIds.has(from) || from === this.selfId) return;
        this.received++;
        switch (p.e) {
          case 'p':
            if (!isFiniteNum(p.x) || !isFiniteNum(p.z)) return;
            this._cb('onPose', this._sanitizePose(p, from), from);
            break;
          case 's': this._cb('onShot', p, from); break;
          case 'b': this._cb('onBoom', p, from); break;
          case 'x': this._cb('onDeath', p, from); break;
          case 'j': this._cb('onRespawn', p, from); break;
          case 't':
            // STRICT TARGETING: ignore any AR tag not explicitly addressed to self!
            if (p.to && p.to !== this.selfId) return;
            if (!p.to) return;
            this._cb('onArTag', p, from);
            break;
          default: break;
        }
      } else if (evt.type === 'message' && evt.topic === 'game/ar_tag') {
        const p = evt.payload;
        if (!p || typeof p !== 'object' || p.m !== this.mc) return;
        const from = evt.from;
        if (!this.rosterIds.has(from) || from === this.selfId) return;
        if (p.to && p.to !== this.selfId) return;
        this.received++;
        this._cb('onArTag', p, from);
      } else if (evt.type === 'message' && evt.topic === 'game/hit') {
        const p = evt.payload;
        if (!p || typeof p !== 'object' || p.m !== this.mc) return;
        const from = evt.from;
        if (!this.rosterIds.has(from) || from === this.selfId) return;
        if (p.from && p.from !== from) return;
        this.received++;
        this._cb('onHit', p, from);
      } else if (evt.type === 'message' && evt.topic === 'game/hit_ack') {
        const p = evt.payload;
        if (!p || typeof p !== 'object' || p.m !== this.mc) return;
        const from = evt.from;
        if (!this.rosterIds.has(from) || from === this.selfId) return;
        let rttMs = 0;
        if (p.hitId && this._pendingHits.has(p.hitId)) {
          const entry = this._pendingHits.get(p.hitId);
          if (entry && entry.timer) clearTimeout(entry.timer);
          rttMs = Math.max(0, Date.now() - (entry.sentAt || Date.now()));
          this.lastRttMs = rttMs;
          this._pendingHits.delete(p.hitId);
        }
        this.received++;
        this._cb('onHitAck', Object.assign({}, p, { rttMs: rttMs }), from);
      } else if (evt.type === 'peer_leave') {
        this._cb('onPeerGone', evt.id, evt.reason);
      }
    }

    _sanitizePose(p, from) {
      const w = validWeapon(p.w) ? p.w : S.DEFAULT_WEAPON;
      return {
        e: 'p', s: from, x: Number(p.x), z: Number(p.z),
        yaw: isFiniteNum(p.yaw) ? Number(p.yaw) : 0, pitch: isFiniteNum(p.pitch) ? S.clamp(Number(p.pitch), -1.5, 1.5) : 0,
        hp: S.clamp(Math.round(Number(p.hp) || 0), 0, 100), a: p.a ? 1 : 0, w: w,
        seq: (p.seq != null && isFiniteNum(Number(p.seq)) && Number(p.seq) >= 0) ? Math.floor(Number(p.seq)) : undefined,
        k: Math.max(0, Math.round(Number(p.k) || 0)), d: Math.max(0, Math.round(Number(p.d) || 0)),
        n: S.sanitizeName(p.n), c: validColor(p.c) ? p.c : '#ffb347'
      };
    }

    _send(obj) {
      this.sent++;
      return this.transport.broadcast('game/evt', obj);
    }

    sendPose(pose) {
      if (!this.transport || !this.transport.broadcast) return '';
      return this._send({
        e: 'p', m: this.mc, s: this.selfId,
        x: S.round3(pose.x), z: S.round3(pose.z), yaw: S.round3(pose.yaw), pitch: S.round3(pose.pitch || 0),
        hp: Math.max(0, Math.round(pose.hp)), a: pose.alive ? 1 : 0, w: pose.weapon,
        seq: Math.max(0, pose.seq | 0),
        k: pose.kills | 0, d: pose.deaths | 0, n: pose.name, c: pose.color
      });
    }

    /** shot = {weapon, origin:[x,y,z], tracers:[{x,y,z,victimId,head}], rocket, end:[x,y,z]} */
    sendShot(shot) {
      const o = shot.origin || [0, 0, 0];
      const h = (shot.tracers || []).map((t) => [
        S.round3(t.x), S.round3(t.y), S.round3(t.z), validId(t.victimId) && this.rosterIds.has(t.victimId) ? t.victimId : '', t.head ? 1 : 0
      ]);
      return this._send({
        e: 's', m: this.mc, s: this.selfId, w: shot.weapon,
        o: [S.round3(o[0]), S.round3(o[1]), S.round3(o[2])], h: h, r: shot.rocket ? 1 : 0
      });
    }

    sendBoom(boom) {
      return this._send({
        e: 'b', m: this.mc, x: S.round3(boom.x), y: S.round3(boom.y), z: S.round3(boom.z),
        r: S.round3(boom.r || 5), w: boom.weapon || 'launcher'
      });
    }

    sendDeath(death) {
      return this._send({ e: 'x', m: this.mc, victim: this.selfId, by: validId(death.by) ? death.by : '', w: validWeapon(death.w) ? death.w : S.DEFAULT_WEAPON, head: death.head ? 1 : 0 });
    }

    sendRespawn() {
      return this._send({ e: 'j', m: this.mc, s: this.selfId });
    }

    /**
     * Real-world rear-camera AR tag claim — STRICTLY routed ONLY to the aimed `targetId`!
     * Never broadcasts blind damage to untargeted players in the room.
     */
    sendArTag(info, targetId) {
      const to = targetId || (info && info.to) || '';
      if (!validId(to) || !this.rosterIds.has(to) || to === this.selfId) return '';
      const hitId = String(info.hitId || ('ar-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 6)));
      const payload = {
        e: 't', m: this.mc, s: this.selfId, to: to,
        hitId: hitId,
        n: S.sanitizeName(info.name || ''),
        w: validWeapon(info.weapon) ? info.weapon : S.DEFAULT_WEAPON,
        c: validColor(info.color) ? info.color : '',
        conf: Math.max(0, Math.min(100, Math.round(Number(info.conf) || 0))),
        head: info.head ? 1 : 0,
        dmg: Math.max(1, Math.min(100, Math.round(Number(info.dmg) || 20)))
      };
      const sendFn = () => this.transport.sendTo(to, 'game/ar_tag', payload);
      const mid = sendFn();
      this._trackPendingHit(hitId, sendFn);
      return mid;
    }

    /** Routed, victim-authoritative hit claim with automatic retry until hit_ack! */
    sendHit(victimId, hit) {
      if (!validId(victimId) || !this.rosterIds.has(victimId) || victimId === this.selfId) return '';
      const wid = validWeapon(hit.weapon) ? hit.weapon : S.DEFAULT_WEAPON;
      const hitId = String(hit.hitId || ('h-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 6)));
      const payload = {
        hitId: hitId, m: this.mc, w: wid, weapon: wid,
        bodyHits: Math.max(0, Math.min(16, Math.floor(Number(hit.bodyHits) || 0))),
        headHits: Math.max(0, Math.min(16, Math.floor(Number(hit.headHits) || 0))),
        from: this.selfId, fromName: S.sanitizeName(hit.fromName || '')
      };
      if (hit.splashDist != null) payload.splashDist = S.round3(Math.max(0, Number(hit.splashDist) || 0));
      const sendFn = () => this.transport.sendTo(victimId, 'game/hit', payload);
      const mid = sendFn();
      this._trackPendingHit(hitId, sendFn);
      return mid;
    }

    /** Authoritative damage confirmation sent from victim back to attacker for instant HP bar & hitmarker sync. */
    sendHitAck(attackerId, ack) {
      if (!validId(attackerId) || !this.rosterIds.has(attackerId) || attackerId === this.selfId) return '';
      const wid = validWeapon(ack.w || ack.weapon) ? (ack.w || ack.weapon) : S.DEFAULT_WEAPON;
      return this.transport.sendTo(attackerId, 'game/hit_ack', {
        hitId: String(ack.hitId || ''), m: this.mc,
        victim: this.selfId,
        dmg: Math.max(0, Math.min(100, Math.round(Number(ack.dmg) || 0))),
        hp: Math.max(0, Math.min(100, Math.round(Number(ack.hp) || 0))),
        seq: Math.max(0, ack.seq | 0),
        killed: ack.killed ? 1 : 0,
        head: ack.head ? 1 : 0,
        w: wid
      });
    }
  }

  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

  return {
    AndroidTransport, SimTransport, HybridTransport, Lobby, MatchNet, detectNative, detectIOS,
    SIM_BASE, validId, validColor, validWeapon, sanitizePlayer, isFiniteNum,
    BEAT_MS, PEER_TIMEOUT_MS, ALL_READY_DELAY_MS
  };
});
