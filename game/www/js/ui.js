/*
 * Kuriniji War — KWUI namespace
 * Handles: identity, transport, nearby scan, home screen, armory, settings,
 * join modal, lobby UI/actions.  Match lifecycle lives in app.js.
 */
(function (root) {
  'use strict';
  const S  = root.KWShared;
  const KWNet = root.KWNet;

  // ------------------------------------------------------------------ helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function clamp(v,a,b){ return v<a?a:v>b?b:v; }

  // ------------------------------------------------------------------ state
  const MAX_RADIUS_M = 25;
  const state = {
    identity : { id:'', name:'', color:'', weapon:'', isGuest: true },
    radiusKm : 0.025, // 25 meters maximum nearby check
    screen   : 'login',
    transport: null,
    native   : false,
    loc      : null,
    locStatus: '',
    scanning : false,
    peers    : [],
    nearbyTimer: null,
    lobby    : null,
    lobbySnap: null,
    lobbyRounds: (S.DEFAULT_ROUNDS || 3),
    openModal: null,
    pendingSeed: null,   // {host, port} from Join modal
  };

  try {
    const sr = localStorage.getItem('kw_rounds');
    if (sr && S.normalizeRounds) state.lobbyRounds = S.normalizeRounds(sr);
  } catch (e) {}

  // ------------------------------------------------------------------ audio (created by app.js, exposed here)
  let sound = null;
  function ensureAudio() {
    if (sound && sound.ctx) return;
    if (sound) { try { sound.init(); } catch(e){ /* ignore */ } }
  }
  document.addEventListener('pointerdown', ensureAudio, { once:true, passive:true });
  document.addEventListener('keydown',     ensureAudio, { once:true, passive:true });

  // ------------------------------------------------------------------ identity & guest login
  function randomGuestName() {
    return 'Guest_' + Math.floor(1000 + Math.random() * 9000);
  }

  function loadIdentity() {
    try {
      let id = localStorage.getItem('kw_id');
      if (!id || id.length < 4) { id = S.randomId(); localStorage.setItem('kw_id', id); }
      const name  = localStorage.getItem('kw_name')   || randomGuestName();
      const color = localStorage.getItem('kw_color')  || S.PLAYER_COLORS[Math.floor(Math.random()*S.PLAYER_COLORS.length)];
      const weapon= localStorage.getItem('kw_weapon') || S.DEFAULT_WEAPON;
      const r     = parseFloat(localStorage.getItem('kw_radius'));
      // Enforce 25 meter cap (0.025 km) even for older saved values!
      state.radiusKm = (isFinite(r) && r >= 0.005 && r <= 0.025) ? r : 0.025;
      state.identity = { id, name: S.sanitizeName(name), color, weapon, isGuest: true };
    } catch(e){ state.identity = { id: S.randomId(), name: randomGuestName(), color: S.PLAYER_COLORS[0], weapon: S.DEFAULT_WEAPON, isGuest: true }; }
  }

  function saveIdentity() {
    try {
      const id = state.identity;
      localStorage.setItem('kw_id',     id.id);
      localStorage.setItem('kw_name',   id.name);
      localStorage.setItem('kw_color',  id.color);
      localStorage.setItem('kw_weapon', id.weapon);
      localStorage.setItem('kw_radius', String(state.radiusKm));
    } catch(e){ /* ignore */ }
  }

  function renderLogin() {
    const inp = $('login-name');
    if (inp && !inp.value) inp.value = state.identity.name || randomGuestName();
    const sw = $('login-swatches');
    if (sw) {
      sw.innerHTML = S.PLAYER_COLORS.map(function(c){
        return '<span class="color-swatch' + (c === state.identity.color ? ' selected' : '') + '" style="background:' + c + '" onclick="KWUI.pickLoginColor(\'' + c + '\')"></span>';
      }).join('');
    }
  }

  function pickLoginColor(c) {
    state.identity.color = c;
    saveIdentity();
    renderLogin();
  }

  function loginAsGuest(useInput) {
    const inp = $('login-name');
    const typed = (useInput && inp && inp.value.trim()) ? inp.value.trim() : '';
    const finalName = typed ? S.sanitizeName(typed) : randomGuestName();
    if (!useInput) state.identity.id = S.randomId();
    state.identity.name = finalName;
    state.identity.isGuest = true;
    saveIdentity();
    try { localStorage.setItem('kw_logged_in', '1'); } catch(e){}
    if (inp) inp.value = finalName;
    const hInp = $('input-name'); if (hInp) hInp.value = finalName;
    showToast('Signed in as ' + finalName, 1600);
    setScreen('home');
  }

  function switchGuest() {
    if (state.lobby) { state.lobby.leave(); state.lobby = null; }
    state.lobbySnap = null;
    try { localStorage.removeItem('kw_logged_in'); } catch(e){}
    setScreen('login');
  }

  function setRadiusMeters(m) {
    const clamped = clamp(Math.round(Number(m) || MAX_RADIUS_M), 5, MAX_RADIUS_M);
    state.radiusKm = clamped / 1000;
    const lbl = $('radius-val'); if (lbl) lbl.textContent = clamped + ' m';
    const sl = $('radius-slider'); if (sl) sl.value = String(clamped);
    saveIdentity();
    refreshNearby();
  }

  // ------------------------------------------------------------------ transport init (Hybrid: Cloud WSS Relay + LAN UDP Mesh!)
  function initTransport() {
    if (state.transport) return state.transport;
    let lan;
    if (KWNet.detectNative()) {
      state.native = true;
      const bridge = window.KurinijiBridge || window.KurinijiNative;
      lan = new KWNet.AndroidTransport(bridge);
    } else if (KWNet.detectIOS && KWNet.detectIOS()) {
      state.native = !!(window.KurinijiIOS && window.KurinijiIOS.isIOS);
      lan = new KWNet.SimTransport({ demo: false, ios: true });
    } else {
      state.native = false;
      lan = new KWNet.SimTransport({ demo: true });
    }
    const cloud = (root.KWRelay && root.KWRelay.CloudRelay) ? new root.KWRelay.CloudRelay() : null;
    state.transport = (KWNet.HybridTransport && cloud) ? new KWNet.HybridTransport(lan, cloud) : lan;
    if (typeof window !== 'undefined' && window.addEventListener && !state._netListeners) {
      state._netListeners = true;
      window.addEventListener('online', function () {
        if (state.transport && state.transport.cloud && state.transport.cloud.ensureConnected) {
          state.transport.cloud.ensureConnected(state.identity.id);
        }
        renderNearbyList();
        if (state.lobbySnap) renderLobby(state.lobbySnap);
      });
      window.addEventListener('offline', function () {
        renderNearbyList();
        if (state.lobbySnap) renderLobby(state.lobbySnap);
      });
    }
    state.transport.on(onTransportEvent);
    return state.transport;
  }

  function onTransportEvent(evt) {
    if (!evt || !evt.type) return;
    switch (evt.type) {
      case 'location_update':
        state.loc = { lat: evt.lat, lon: evt.lon, acc: evt.acc, ts: evt.ts };
        state.locStatus = 'ok';
        if (state.scanning) { pushPresence(); refreshNearby(); }
        else renderNearbyList();
        break;
      case 'location_problem':
        state.locStatus = evt.reason || 'unavailable';
        renderNearbyList();
        break;
      case 'location_permission':
        if (evt.granted) state.transport.getLocation();
        break;
      case 'relay_status':
        if (state.scanning) refreshNearby();
        else renderNearbyList();
        if (state.lobbySnap) renderLobby(state.lobbySnap);
        break;
      case 'listening':
        if (state.lobbySnap && state.scanning) {
          pushPresence({ room: state.lobbySnap.room || '', count: state.lobbySnap.roster ? state.lobbySnap.roster.length : 1, port: evt.port || 0 });
        }
        renderLobby(state.lobbySnap);
        break;
      case 'nearby_warning':
      case 'warning':
        console.warn('[KWUI]', evt.message || evt.type);
        break;
      default:
        // lobby/match events forwarded via hooks
        if (hooks.onTransportEvent) hooks.onTransportEvent(evt);
        break;
    }
  }

  // ------------------------------------------------------------------ nearby
  let _locTick = 0;
  function startScan() {
    if (state.scanning) return;
    state.scanning = true;
    const t = state.transport;
    t.startNearby(state.identity.id);
    if (!t.hasLocationPermission()) t.requestLocationPermission();
    else t.getLocation();
    pushPresence();
    state.nearbyTimer = setInterval(function(){
      _locTick++;
      // Fast GPS/Network refresh until locked (and refresh every ~8s while scanning).
      if (state.transport && state.transport.hasLocationPermission()) {
        if (!state.loc || (_locTick % 10 === 0)) state.transport.getLocation();
      }
      refreshNearby();
      pushPresence();
    }, 800);
  }

  function stopScan() {
    if (!state.scanning) return;
    state.scanning = false;
    clearInterval(state.nearbyTimer);
    state.nearbyTimer = null;
    if (state.transport) state.transport.stopNearby();
  }

  const seededPeers = new Set();

  function autoSeedFromNearby(room) {
    if (!room || !state.transport || !state.transport.addSeed) return 0;
    const norm = S.normalizeRoom(room);
    if (!norm) return 0;
    let added = 0;
    (state.peers || []).forEach(function (p) {
      if (!p || !p.host || !(p.port > 0)) return;
      if (S.normalizeRoom(p.room) !== norm) return;
      const key = norm + '|' + p.host + ':' + p.port;
      if (seededPeers.has(key)) return;
      seededPeers.add(key);
      if (state.transport.addSeed(p.host, p.port)) added++;
    });
    return added;
  }

  function refreshNearby() {
    if (!state.transport || !state.scanning) return;
    const raw = state.transport.getNearbyPeers() || [];
    state.peers = raw.filter(function(p){ return p && p.id && p.id !== state.identity.id; });
    // If we are inside a lobby, auto-connect to any nearby friend advertising the exact same room code!
    if (state.lobby && state.lobby.room) autoSeedFromNearby(state.lobby.room);
    renderNearbyList();
  }

  function pushPresence(extra) {
    const id = state.identity;
    const loc = state.loc;
    // CRITICAL FIX: preserve active lobby room/count/port so periodic timer NEVER wipes them to '' / 0!
    const snap = state.lobbySnap;
    const inLobby = !!(state.lobby && state.lobby.room);
    const activeRoom = inLobby ? state.lobby.room : '';
    const activeCount = inLobby ? ((snap && snap.roster && snap.roster.length) || 1) : 1;
    const activePort = inLobby ? ((state.transport && state.transport.port) || (snap && snap.port) || 0) : 0;
    const obj = Object.assign({
      name : id.name,
      color: id.color,
      room : activeRoom,
      count: activeCount,
      port : activePort,
      lat  : (loc && loc.lat) ? loc.lat : 0,
      lon  : (loc && loc.lon) ? loc.lon : 0,
      acc  : (loc && loc.acc) ? loc.acc : 0
    }, extra || {});
    if (state.transport) state.transport.updatePresence(obj);
  }

  function renderNearbyList() {
    const el = $('nearby-list');
    if (!el) return;
    if (!state.scanning) { el.innerHTML = '<p class="dim">Scan stopped.</p>'; return; }
    const st = (state.transport && state.transport.getStatus) ? state.transport.getStatus() : {};
    const { located, unlocated } = S.filterNearby(state.peers, state.loc, state.radiusKm);
    const all = located.concat(unlocated);
    const isOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    const netBadge = isOffline
      ? '<span style="color:#ff6b5e">○ Offline</span>'
      : (st.cloudConnected
          ? '<span style="color:#22c55e">● Online</span>'
          : (st.cloudConnecting ? '<span style="color:#ffb347">◌ Connecting…</span>' : '<span style="color:#ff8c42">○ LAN Only</span>'));
    const gpsBadge = state.loc
      ? ('GPS ±' + Math.round(state.loc.acc || 0) + 'm')
      : (state.locStatus === 'permission' ? 'Location denied' : (state.locStatus === 'disabled' ? 'Turn on GPS' : 'Locking GPS…'));
    if (!all.length) {
      el.innerHTML = '<p class="dim">' + netBadge + ' • ' + gpsBadge + ' • Scanning within ' + Math.round(state.radiusKm * 1000) + ' m…'
        + (state.loc ? '' : '<br><small>Allow GPS to discover friends on 4G/5G, or use CREATE/JOIN room code.</small>') + '</p>';
      return;
    }
    el.innerHTML = '<div class="dim small" style="margin-bottom:4px">' + netBadge + ' • ' + gpsBadge + ' • ' + all.length + ' nearby</div>'
      + all.map(function(p){
      const dist = p.distanceKm != null ? S.formatDistance(p.distanceKm) : (p.via === 'cloud' ? 'Online' : 'LAN');
      const full = (p.count || 0) >= S.MAX_PLAYERS;
      const empty = !p.room || p.room === '';
      const disabled = full || empty;
      return '<div class="peer-row">'
        + '<span class="peer-dot" style="background:' + esc(p.color||'#999') + '"></span>'
        + '<span class="peer-name">' + esc(p.name||'?') + '</span>'
        + '<span class="peer-dist dim">' + dist + '</span>'
        + '<span class="peer-room dim">' + (p.room ? esc(p.room) : '—') + '</span>'
        + '<button class="btn-sm" ' + (disabled?'disabled':'')
        + ' onclick="KWUI.joinPeer(\'' + esc(p.id) + '\')">'
        + (full ? '10/10' : empty ? 'No room' : 'JOIN') + '</button>'
        + '</div>';
    }).join('');
  }

  // ------------------------------------------------------------------ screens (strict isolation — fixes Home/HUD overlap!)
  function setScreen(name) {
    state.screen = name;
    document.querySelectorAll('.screen').forEach(function(el){
      el.style.display = el.id === 'screen-' + name ? '' : 'none';
    });
    // Guarantee Match HUD & overlays NEVER bleed over Home / Login / Lobby / Results!
    const hud = $('hud');
    if (hud && name !== 'match') {
      hud.style.display = 'none';
      ['ar-target-box', 'ar-cam-status', 'ar-beacon-frame', 'ar-radar-left', 'ar-radar-right',
       'pause-overlay', 'respawn-overlay', 'scoreboard-overlay', 'countdown-overlay', 'sniper-scope'].forEach(function(id){
        const o = $(id); if (o) o.style.display = 'none';
      });
    }
    if (name === 'login') {
      renderLogin();
    } else if (name === 'home') {
      startScan();
      renderHome();
    }
  }

  // ------------------------------------------------------------------ home
  function renderHome() {
    const id = state.identity;
    const inp = $('input-name');
    if (inp) inp.value = id.name;
    const rm = Math.round(state.radiusKm * 1000);
    const rv = $('radius-val'); if (rv) rv.textContent = rm + ' m';
    const rs = $('radius-slider'); if (rs) rs.value = String(rm);
    // color swatches
    const sw = $('color-swatches');
    if (sw) {
      sw.innerHTML = S.PLAYER_COLORS.map(function(c){
        return '<span class="color-swatch' + (c===id.color?' selected':'') + '" style="background:' + c + '" onclick="KWUI.pickColor(\'' + c + '\')"></span>';
      }).join('');
    }
    // loadout strip
    renderLoadoutStrip('home-loadout');
  }

  function renderLoadoutStrip(containerId) {
    const el = $(containerId);
    if (!el) return;
    const cur = state.identity.weapon;
    el.innerHTML = S.WEAPON_ORDER.map(function(id){
      const w = S.WEAPON_MAP[id];
      return '<button class="wep-chip' + (id===cur?' active':'') + '" style="--wc:' + w.color + '" onclick="KWUI.quickEquip(\'' + id + '\')">' + esc(w.name.split(' ')[0]) + '</button>';
    }).join('');
  }

  // ------------------------------------------------------------------ 3D armory showcase (Light Wars AR style)
  let armoryPreviewId = null;

  function renderSegmentedTicks(val01, count) {
    const onCount = Math.round(clamp(val01, 0, 1) * count);
    let html = '';
    for (let i = 0; i < count; i++) html += '<div class="arm-tick' + (i < onCount ? ' on' : '') + '"></div>';
    return html;
  }

  function renderArmory() {
    if (!armoryPreviewId) armoryPreviewId = state.identity.weapon || S.DEFAULT_WEAPON;
    const thumbs = (root.KWArena && root.KWArena.getWeaponThumbnails) ? root.KWArena.getWeaponThumbnails() : {};
    const cur = state.identity.weapon;
    const sel = S.WEAPON_MAP[armoryPreviewId] ? armoryPreviewId : cur;
    const w = S.WEAPON_MAP[sel];
    const meta = (root.KWArmory3D && root.KWArmory3D.getMeta) ? root.KWArmory3D.getMeta(sel) : { codeName: w.name, rarity: 'RARE', rarityColor: w.color, aimSec: '0.20 S' };

    const tEl = $('armory-wep-title');
    if (tEl) tEl.textContent = meta.codeName || w.name.toUpperCase();
    const rEl = $('armory-wep-rarity');
    if (rEl) { rEl.textContent = meta.rarity; rEl.style.color = meta.rarityColor; }

    const sEl = $('armory-stats-rows');
    if (sEl) {
      const dmgVal = w.pellets > 1 ? (w.dmg + ' × ' + w.pellets) : String(w.dmg);
      const pwr = S.computeRunGunDamage ? S.computeRunGunDamage(sel, 2) : { perWavePct: 10 };
      const rows = [
        ['DAMAGE', dmgVal, w.bars.DMG / 100],
        ['RUN PWR', '+' + pwr.perWavePct + '% / WAVE', clamp(pwr.perWavePct / 25, 0.2, 1)],
        ['FIRE RATE', w.rpm + ' RPM', w.bars.ROF / 100],
        ['MAG', String(w.mag), w.bars.MAG / 100],
        ['RELOAD', w.reload.toFixed(2) + ' S', clamp(1 - w.reload / 3.4, 0.15, 1)],
        ['AIM', meta.aimSec || '0.20 S', clamp(1 - parseFloat(meta.aimSec || '0.20') / 0.42, 0.2, 1)]
      ];
      sEl.innerHTML = rows.map(function (r) {
        return '<div class="arm-stat-row">'
          + '<div class="arm-stat-head"><span class="lbl">' + r[0] + '</span><span class="val">' + r[1] + '</span></div>'
          + '<div class="arm-ticks">' + renderSegmentedTicks(r[2], 16) + '</div>'
          + '</div>';
      }).join('');
    }

    const eqBtn = $('armory-btn-equip');
    if (eqBtn) {
      const isEq = (sel === cur);
      eqBtn.textContent = isEq ? '✓ EQUIPPED' : 'EQUIP';
      eqBtn.className = 'armory-btn-equip' + (isEq ? ' equipped' : '');
    }

    const el = $('armory-list');
    if (el) {
      el.innerHTML = S.WEAPON_ORDER.map(function (id) {
        const wd = S.WEAPON_MAP[id];
        const mt = (root.KWArmory3D && root.KWArmory3D.getMeta) ? root.KWArmory3D.getMeta(id) : { codeName: wd.name, rarity: 'RARE', rarityColor: wd.color };
        const img = thumbs[id] ? '<img class="arm-card-img" src="' + thumbs[id] + '" alt="' + esc(mt.codeName) + '">' : '';
        return '<div class="arm-card' + (id === sel ? ' selected' : '') + '" style="--rc:' + mt.rarityColor + '" onclick="KWUI.previewArmoryWeapon(\'' + id + '\')">'
          + img
          + (id === cur ? '<span class="arm-card-check">✓</span>' : '')
          + '<div class="arm-card-foot"><span class="arm-card-name">' + esc(mt.codeName) + '</span><span class="arm-card-rar">' + esc(mt.rarity) + '</span></div>'
          + '</div>';
      }).join('');
    }

    if (root.KWArmory3D) root.KWArmory3D.start(sel);
  }

  function previewArmoryWeapon(id) {
    armoryPreviewId = id;
    renderArmory();
  }

  function equipSelectedArmory() {
    if (!armoryPreviewId) return;
    quickEquip(armoryPreviewId);
    renderArmory();
    showToast('Equipped ' + ((root.KWArmory3D && root.KWArmory3D.getMeta(armoryPreviewId).codeName) || armoryPreviewId.toUpperCase()), 1300);
  }

  function tryCurrentWeapon() {
    if (armoryPreviewId) quickEquip(armoryPreviewId);
    closeModal();
    if (root.KWApp && root.KWApp.startArSolo) root.KWApp.startArSolo();
  }

  // ------------------------------------------------------------------ settings modal
  function renderSettings() {
    const el = $('settings-body');
    if (!el) return;
    const info = state.transport ? state.transport.getDeviceInfo() : {};
    const muted = !!sound && !!sound.muted;
    const curGfx = (hooks.getGraphicsPreset ? hooks.getGraphicsPreset() : (function(){ try { return localStorage.getItem('kw_graphics') || 'auto'; } catch(e) { return 'auto'; } })());
    el.innerHTML = '<label class="row-setting"><span>Sound</span>'
      + '<button class="btn-sm" onclick="KWUI.toggleMute()">' + (muted?'Unmute':'Mute') + '</button></label>'
      + '<label class="row-setting"><span>Sensitivity</span>'
      + '<input type="range" id="sens-slider" min="0.3" max="2.5" step="0.05" value="1.0" oninput="KWUI.onSensChange(this.value)"></label>'
      + '<label class="row-setting"><span>Graphics</span>'
      + '<select id="gfx-preset" class="btn-sm" onchange="KWUI.onGraphicsChange(this.value)">'
      + ['auto','low','medium','high','ultra'].map(function(k){ return '<option value="'+k+'"'+(k===curGfx?' selected':'')+'>'+k.toUpperCase()+'</option>'; }).join('')
      + '</select></label>'
      + '<div class="dim small">Platform: ' + esc(info.platform||'browser') + ' v' + esc(info.app||S.APP_VERSION) + '</div>';
    // apply current sens from engine if available
    if (hooks.getEngineSens) {
      const sl = $('sens-slider');
      if (sl) sl.value = hooks.getEngineSens();
    }
  }

  // ------------------------------------------------------------------ drone level modal
  function openDroneLevelModal() {
    openModal('modal-drone-level');
  }

  function pickDroneLevel(level) {
    const lv = (level === 'easy' || level === 'hard') ? level : 'medium';
    try { localStorage.setItem('kw_drone_diff', lv); } catch (e) {}
    closeModal();
    if (root.KWApp && root.KWApp.startArSolo) root.KWApp.startArSolo(lv);
  }

  // ------------------------------------------------------------------ join modal
  function openJoinModal() {
    state.pendingSeed = null;
    openModal('modal-join');
    const inp = $('join-code');
    if (inp) { inp.value = ''; inp.focus(); }
  }

  // ------------------------------------------------------------------ lobby
  function createLobby(room, seedHost, seedPort) {
    if (state.lobby) { state.lobby.leave(); state.lobby = null; }
    seededPeers.clear();
    const t = initTransport();
    if (!state.scanning) startScan();
    const id = state.identity;
    const lobby = new KWNet.Lobby({
      transport: t,
      identity : { id: id.id, name: id.name, color: id.color, weapon: id.weapon },
      onUpdate : onLobbyUpdate,
      onStart  : onLobbyStart,
      onNotice : onLobbyNotice
    });
    state.lobby = lobby;
    lobby.setArMode(!!state.lobbyAr);
    if (lobby.setRounds) lobby.setRounds(state.lobbyRounds || (S.DEFAULT_ROUNDS || 3));
    const res = lobby.start(room);
    const livePort = (res && res.port) || t.port || 0;
    // Advertise real UDP port immediately so friends' NearbyService beacons can direct-seed us!
    pushPresence({ room: room, count: 1, port: livePort });
    // Auto-seed immediately from explicit invite IP:PORT or any nearby peer already in this room.
    if (seedHost && seedPort) {
      seededPeers.add(room + '|' + seedHost + ':' + seedPort);
      t.addSeed(seedHost, seedPort);
      setTimeout(function(){ if (state.lobby === lobby) t.addSeed(seedHost, seedPort); }, 250);
    }
    autoSeedFromNearby(room);
    setScreen('lobby');
  }

  function onLobbyUpdate(snap) {
    state.lobbySnap = snap;
    renderLobby(snap);
    // update presence with live count/port
    if (state.scanning) {
      pushPresence({ room: snap.room || '', count: snap.roster ? snap.roster.length : 1, port: snap.port || 0 });
    }
  }

  function onLobbyStart(info) {
    if (hooks.onLobbyStart) hooks.onLobbyStart(info);
  }

  function onLobbyNotice(msg) {
    showToast(msg, 2200);
  }

  function renderLobby(snap) {
    if (!snap) return;
    const rEl = $('lobby-roster');
    const me = state.identity;
    if (rEl) {
      const thumbs = (root.KWArena && root.KWArena.getWeaponThumbnails) ? root.KWArena.getWeaponThumbnails() : {};
      const roster = snap.roster || [];
      const tags = (S.assignOpticalTags ? S.assignOpticalTags(roster) : {});
      rEl.innerHTML = roster.map(function(p){
        const isSelf = p.id === me.id;
        const isCoord = p.id === snap.coordinator;
        const img = thumbs[p.weapon] ? '<img class="lobby-card-img" src="' + thumbs[p.weapon] + '" alt="' + esc(p.weapon) + '">' : '';
        const tag = isCoord ? 'HOST' : (p.ready ? 'READY' : 'WAIT');
        const ot = tags[p.id];
        const swStyle = ot
          ? ('background:linear-gradient(180deg,' + esc(ot.topHex) + ' 50%,' + esc(ot.botHex) + ' 50%);border-radius:3px;width:9px;height:13px;')
          : ('background:' + esc(p.color||'#888') + ';');
        const idTxt = ot ? (ot.code + ' ') : '';
        return '<div class="lobby-card' + (isSelf?' self':'') + '">'
          + img
          + '<div class="lobby-card-foot">'
          + '<span class="lobby-card-dot" style="' + swStyle + '"></span>'
          + '<span class="lobby-card-name">' + esc(idTxt + (p.name||'?')) + (isSelf?' ★':'') + '</span>'
          + '<span class="lobby-card-tag' + (p.ready?' ready':'') + '">' + tag + '</span>'
          + '</div></div>';
      }).join('')
      + (snap.waiting && snap.waiting.length ? '<div class="lobby-waiting dim">+' + snap.waiting.length + ' waiting (room full)</div>' : '');
    }

    // room code
    const rcEl = $('lobby-room-code');
    if (rcEl) rcEl.textContent = snap.room || '';

    // status (strictly 2-10 players for Play With Friends / AR Tag Friends)
    const stEl = $('lobby-status');
    if (stEl) {
      const cnt = snap.roster ? snap.roster.length : 0;
      const minP = snap.min || S.MIN_PLAYERS || 2;
      let txt = '';
      if (snap.pendingStart) txt = 'Starting in ' + Math.ceil(Math.max(0, snap.pendingStart.localStartAt - Date.now()) / 1000) + 's\u2026';
      else if (cnt >= S.MAX_PLAYERS) txt = 'Room full (' + S.MAX_PLAYERS + '/' + S.MAX_PLAYERS + ')';
      else if (cnt < minP) txt = cnt + ' / ' + S.MAX_PLAYERS + ' players \u2022 Need ' + (minP - cnt) + ' more friend to play (Min ' + minP + ', Max ' + S.MAX_PLAYERS + ')';
      else txt = cnt + ' / ' + S.MAX_PLAYERS + ' players (Min ' + minP + ', Max ' + S.MAX_PLAYERS + ')';
      stEl.textContent = txt;
    }
    const niEl = $('lobby-net-info');
    if (niEl) {
      const st = (state.transport && state.transport.getStatus) ? state.transport.getStatus() : {};
      const count = snap.roster ? snap.roster.length : 1;
      let modeLbl = '';
      if (st.cloudConnected) {
        modeLbl = st.isCgnat ? '● Online Relay LIVE (4G/5G)' : '● Online Relay LIVE + LAN';
        niEl.style.color = '#22c55e';
      } else if (st.cloudConnecting) {
        modeLbl = st.isCgnat ? '◌ Connecting Online Relay (4G/5G)…' : '◌ Connecting Online Relay + LAN…';
        niEl.style.color = '#ffb347';
      } else if (state.native) {
        modeLbl = st.isCgnat
          ? '⚠ Mobile Data offline — enable Internet or Wi-Fi Hotspot'
          : ('○ Offline LAN/Hotspot ' + (st.localIp ? st.localIp + ':' + st.lanPort : (st.lanPort ? ':' + st.lanPort : '')));
        niEl.style.color = st.isCgnat ? '#ff6b5e' : '';
      } else {
        modeLbl = 'Browser Sim Channel';
        niEl.style.color = '';
      }
      const searchTxt = count <= 1 ? ' • Searching for friends in ' + (snap.room || '') + '…' : ' • Connected (' + count + ' peers)';
      niEl.textContent = modeLbl + searchTxt;
    }

    // weapon inline picker
    renderLoadoutStrip('lobby-loadout');

    // button states
    const isCoord = snap.coordinator === me.id;
    const coordEntry = (snap.roster || []).find(function (p) { return p.id === snap.coordinator; });
    if (!isCoord && coordEntry && typeof coordEntry.arMode === 'boolean') {
      state.lobbyAr = coordEntry.arMode;
    }
    if (!isCoord && coordEntry && coordEntry.rounds != null) {
      state.lobbyRounds = S.normalizeRounds ? S.normalizeRounds(coordEntry.rounds) : Number(coordEntry.rounds) || 3;
    }
    const arBtn = $('btn-lobby-ar');
    if (arBtn) {
      arBtn.textContent = state.lobbyAr ? '◉ AR MODE: ON' : '◫ VIRTUAL MODE';
      arBtn.disabled = !isCoord && (snap.roster && snap.roster.length > 1);
    }
    document.querySelectorAll('#lobby-rounds .round-chip').forEach(function (btn) {
      const rv = Number(btn.dataset.r) || 0;
      btn.classList.toggle('active', rv === (state.lobbyRounds || 3));
      btn.disabled = !isCoord && (snap.roster && snap.roster.length > 1);
    });
    const myEntry = (snap.roster||[]).find(function(p){ return p.id === me.id; });
    const meReady  = myEntry && myEntry.ready;

    const rdyBtn = $('btn-ready');
    if (rdyBtn) {
      rdyBtn.textContent  = meReady ? 'NOT READY' : 'READY UP';
      rdyBtn.className    = 'btn ' + (meReady ? 'btn-secondary' : 'btn-primary');
    }
    const startBtn = $('btn-start-match');
    if (startBtn) {
      startBtn.style.display = isCoord ? '' : 'none';
      const cnt = snap.roster ? snap.roster.length : 0;
      const minP = snap.min || S.MIN_PLAYERS || 2;
      const canStart = !!snap.canStart;
      startBtn.disabled = !canStart;
      if (cnt < minP) startBtn.textContent = 'WAITING (' + cnt + '/' + minP + ' MIN)';
      else if (!snap.allReady) startBtn.textContent = 'WAITING READY';
      else startBtn.textContent = '▶ START MATCH';
    }
  }

  // ------------------------------------------------------------------ toasts / modals
  function showToast(msg, ms) {
    const root = $('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function(){ el.classList.add('show'); }, 10);
    setTimeout(function(){ el.classList.remove('show'); setTimeout(function(){ try{ root.removeChild(el); }catch(e){} }, 350); }, ms || 2000);
  }

  function openModal(id) {
    closeModal();
    state.openModal = id;
    const el = $(id);
    if (el) {
      el.style.display = '';
      if (id === 'modal-armory')   renderArmory();
      if (id === 'modal-settings') renderSettings();
    }
  }

  function closeModal() {
    if (state.openModal) {
      if (state.openModal === 'modal-armory' && root.KWArmory3D) root.KWArmory3D.stop();
      const el = $(state.openModal);
      if (el) el.style.display = 'none';
      state.openModal = null;
    }
  }

  // ------------------------------------------------------------------ public action handlers
  function handleNameChange(val) {
    const name = S.sanitizeName(val);
    state.identity.name = name || 'Operator';
    saveIdentity();
    if (state.lobby) state.lobby.setProfile({ name: state.identity.name });
  }

  function pickColor(c) {
    state.identity.color = c;
    saveIdentity();
    renderHome();
    if (state.lobby) state.lobby.setProfile({ color: c });
  }

  function quickEquip(id) {
    if (!S.WEAPON_MAP[id]) return;
    state.identity.weapon = id;
    saveIdentity();
    renderLoadoutStrip('home-loadout');
    renderLoadoutStrip('lobby-loadout');
    if (state.lobby) state.lobby.setProfile({ weapon: id });
    if (hooks.onWeaponChange) hooks.onWeaponChange(id);
  }

  function equipWeapon(id) {
    quickEquip(id);
    renderArmory();
  }

  function joinPeer(peerId) {
    const peer = state.peers.find(function(p){ return p.id === peerId; });
    if (!peer || !peer.room) { showToast('No room available', 1600); return; }
    openJoinWithRoom(peer.room, peer.host, peer.port);
  }

  function openJoinWithRoom(room, host, port) {
    state.pendingSeed = (host && port) ? { host: host, port: port } : null;
    const inp = $('join-code');
    if (inp) inp.value = room;
    openModal('modal-join');
  }

  function confirmJoin() {
    const inp = $('join-code');
    const raw = inp ? inp.value : '';
    const parsed = S.parseRoomInvite(raw);
    if (!parsed.room) { showToast('Paste a valid room code (4–8 chars)', 2200); return; }
    closeModal();
    const seed = (parsed.host && parsed.port) ? { host: parsed.host, port: parsed.port } : state.pendingSeed;
    state.pendingSeed = null;
    showToast('Joining room ' + parsed.room + (seed ? ' (direct)…' : '…'), 1800);
    createLobby(parsed.room, seed && seed.host, seed && seed.port);
  }

  function createRoom() {
    state.lobbyAr = false;
    const room = S.generateRoomCode();
    showToast('Creating room ' + room + ' (2–10 players)…', 1600);
    createLobby(room, null, null);
  }

  function createArTagRoom() {
    state.lobbyAr = true;
    const room = S.generateRoomCode();
    showToast('AR Tag Friends room ' + room + ' — share code (Min 2, Max 10)!', 2200);
    createLobby(room, null, null);
  }

  function copyTextFallback(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
      }
    } catch (e) {}
    // Fallback for Android WebView (file:// origin where navigator.clipboard may be blocked)
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e) {}
  }

  function copyRoomCode() {
    const el = $('lobby-room-code');
    const code = el ? el.textContent.trim() : '';
    if (!code) return;
    copyTextFallback(code);
    showToast('Room code copied: ' + code, 1500);
  }

  function copyInvite() {
    const el = $('lobby-room-code');
    const code = el ? el.textContent.trim() : '';
    if (!code) return;
    const st = (state.transport && state.transport.getStatus) ? state.transport.getStatus() : {};
    // On 4G/5G CGNAT (100.64.x.x-100.127.x.x), direct LAN IP isn't reachable — copy clean room code!
    const invite = (!st.isCgnat && st.localIp && st.lanPort) ? (code + '@' + st.localIp + ':' + st.lanPort) : code;
    copyTextFallback(invite);
    showToast('Invite copied: ' + invite, 2200);
  }

  function leaveRoom() {
    if (state.lobby) { state.lobby.leave(); state.lobby = null; }
    state.lobbySnap = null;
    seededPeers.clear();
    pushPresence({ room: '', count: 1, port: 0 });
    setScreen('home');
  }

  function setLobbyRounds(n) {
    const r = S.normalizeRounds ? S.normalizeRounds(n) : (Number(n) || 3);
    state.lobbyRounds = r;
    try { localStorage.setItem('kw_rounds', String(r)); } catch (e) {}
    if (state.lobby && state.lobby.setRounds) state.lobby.setRounds(r);
    document.querySelectorAll('#lobby-rounds .round-chip').forEach(function (btn) {
      btn.classList.toggle('active', (Number(btn.dataset.r) || 0) === r);
    });
    showToast('Match set to ' + r + (r === 1 ? ' round' : ' rounds'), 1200);
  }

  function startNow() {
    if (!state.lobby) return;
    const snap = state.lobby.getState ? state.lobby.getState() : state.lobbySnap;
    const minP = S.MIN_PLAYERS || 2;
    if (snap && snap.roster && snap.roster.length < minP) {
      showToast('Need at least ' + minP + ' players to play (Max ' + S.MAX_PLAYERS + ')', 2200);
      return;
    }
    if (!state.lobby.startNow()) showToast('Waiting for all players to ready up', 1800);
  }

  function setReady() {
    if (!state.lobby) return;
    const snap = state.lobbySnap;
    const me = state.identity;
    const myEntry = snap && snap.roster && snap.roster.find(function(p){ return p.id === me.id; });
    state.lobby.setReady(!(myEntry && myEntry.ready));
  }

  function toggleMute() {
    if (sound) { sound.setMuted(!sound.muted); }
    try { localStorage.setItem('kw_muted', sound && sound.muted ? '1' : ''); } catch(e){ /* ignore */ }
    renderSettings();
  }

  function onSensChange(v) {
    if (hooks.setSens) hooks.setSens(parseFloat(v));
  }

  function onGraphicsChange(preset) {
    try { localStorage.setItem('kw_graphics', preset); } catch (e) {}
    const eff = hooks.setGraphicsPreset ? hooks.setGraphicsPreset(preset) : preset;
    showToast('Graphics: ' + String(preset).toUpperCase() + (preset === 'auto' ? (' (' + String(eff).toUpperCase() + ')') : ''), 1400);
  }

  // ------------------------------------------------------------------ handleBack helpers
  function handleBack() {
    if (state.openModal)        { closeModal(); return true; }
    if (state.screen === 'lobby') { leaveRoom(); return true; }
    return false; // let app.js handle match back
  }

  // ------------------------------------------------------------------ hooks (filled by app.js)
  const hooks = {
    onLobbyStart    : null,
    onTransportEvent: null,
    onWeaponChange  : null,
    setSens         : null,
    getEngineSens   : null,
    setGraphicsPreset: null,
    getGraphicsPreset: null
  };

  // ------------------------------------------------------------------ boot
  function boot() {
    loadIdentity();
    initTransport();
    let loggedIn = false;
    try { loggedIn = localStorage.getItem('kw_logged_in') === '1'; } catch(e){}
    setScreen(loggedIn ? 'home' : 'login');
  }

  // ------------------------------------------------------------------ exports
  root.KWUI = {
    state       : state,
    hooks       : hooks,
    boot        : boot,
    setScreen   : setScreen,
    showToast   : showToast,
    openModal   : openModal,
    closeModal  : closeModal,
    handleBack  : handleBack,
    // identity & guest login
    handleNameChange: handleNameChange,
    pickColor   : pickColor,
    pickLoginColor: pickLoginColor,
    loginAsGuest: loginAsGuest,
    switchGuest : switchGuest,
    setRadiusMeters: setRadiusMeters,
    quickEquip  : quickEquip,
    equipWeapon : equipWeapon,
    previewArmoryWeapon: previewArmoryWeapon,
    equipSelectedArmory: equipSelectedArmory,
    tryCurrentWeapon: tryCurrentWeapon,
    // nearby
    startScan   : startScan,
    stopScan    : stopScan,
    refreshNearby: refreshNearby,
    joinPeer    : joinPeer,
    // lobby
    openDroneLevelModal: openDroneLevelModal,
    pickDroneLevel: pickDroneLevel,
    createRoom  : createRoom,
    createArTagRoom: createArTagRoom,
    copyRoomCode: copyRoomCode,
    copyInvite  : copyInvite,
    openJoinModal: openJoinModal,
    confirmJoin : confirmJoin,
    leaveRoom   : leaveRoom,
    setLobbyRounds: setLobbyRounds,
    startNow    : startNow,
    setReady    : setReady,
    // settings
    toggleMute  : toggleMute,
    onSensChange: onSensChange,
    onGraphicsChange: onGraphicsChange,
    // sound accessor (set by app.js)
    setSound    : function(s){ sound = s; },
    getTransport: function(){ return state.transport || initTransport(); }
  };

})(typeof self !== 'undefined' ? self : window);
