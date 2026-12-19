/*
 * Kuriniji War — shared pure logic (browser + Node.js tests).
 * No DOM, no Three.js, no Android dependencies.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWShared = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const APP_VERSION = '1.0.0';
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 10;
  const SCORE_LIMIT = 25;
  const ROUND_OPTIONS = [1, 3, 5, 7];
  const DEFAULT_ROUNDS = 3;
  const ROUND_KILL_TARGET = 5;
  const ROUND_SECONDS = 120; // 2 min per round in multi-round matches (5 min when 1 round)
  const MATCH_SECONDS = 300;
  function normalizeRounds(n) {
    const v = Math.floor(Number(n) || DEFAULT_ROUNDS);
    return ROUND_OPTIONS.indexOf(v) >= 0 ? v : DEFAULT_ROUNDS;
  }
  const RESPAWN_MS = 3000;
  const COUNTDOWN_MS = 3300;

  // ------------------------------------------------------------------ weapons
  // All weapons are available in every match: pick one in the Armory / lobby and
  // switch freely in-match. Damage numbers are per trigger pull for multi-pellet guns.
  const WEAPONS = [
    {
      id: 'pistol', name: 'Pulse Pistol', cls: 'SIDEARM', auto: false,
      rpm: 340, dmg: 26, headMult: 1.8, pellets: 1, spread: 1.0, range: 65,
      mag: 12, reload: 1.15, kick: 0.045, zoomFov: 55, adsScale: 0.45,
      color: '#ffb347', glow: '#ffd27a',
      desc: 'Reliable semi-auto sidearm. Crisp recoil and a clean sight picture.',
      bars: { DMG: 42, ROF: 46, ACC: 78, RNG: 62, MAG: 38 }
    },
    {
      id: 'rifle', name: 'Vector Rifle', cls: 'ASSAULT RIFLE', auto: true,
      rpm: 640, dmg: 19, headMult: 1.6, pellets: 1, spread: 1.45, range: 95,
      mag: 30, reload: 1.85, kick: 0.028, zoomFov: 50, adsScale: 0.55,
      color: '#6fd6ff', glow: '#b6ecff',
      desc: 'Balanced full-auto rifle for mid-range firefights. The all-rounder.',
      bars: { DMG: 56, ROF: 72, ACC: 68, RNG: 78, MAG: 72 }
    },
    {
      id: 'smg', name: 'Arc SMG', cls: 'SUBMACHINE GUN', auto: true,
      rpm: 880, dmg: 12, headMult: 1.45, pellets: 1, spread: 2.3, range: 48,
      mag: 40, reload: 1.6, kick: 0.022, zoomFov: 58, adsScale: 0.65,
      color: '#9dff6b', glow: '#d2ffb0',
      desc: 'High rate of fire and a 40-round mag. Shreds up close, wild at range.',
      bars: { DMG: 34, ROF: 94, ACC: 50, RNG: 42, MAG: 88 }
    },
    {
      id: 'shotgun', name: 'Scatter Shotgun', cls: 'SHOTGUN', auto: false,
      rpm: 82, dmg: 11, headMult: 1.25, pellets: 8, spread: 6.2, range: 30,
      mag: 6, reload: 2.25, kick: 0.10, zoomFov: 62, adsScale: 0.75,
      color: '#ff8c42', glow: '#ffc08a',
      desc: 'Eight-pellet blast that deletes anything inside ten metres.',
      bars: { DMG: 92, ROF: 22, ACC: 30, RNG: 24, MAG: 30 }
    },
    {
      id: 'sniper', name: 'Longshot Sniper', cls: 'SNIPER RIFLE', auto: false,
      rpm: 44, dmg: 88, headMult: 2.1, pellets: 1, spread: 1.9, range: 200,
      mag: 5, reload: 2.55, kick: 0.11, zoomFov: 20, adsScale: 0.05,
      color: '#b79bff', glow: '#e2d4ff',
      desc: 'Bolt-action reach. Scope in with ADS for near-zero spread.',
      bars: { DMG: 98, ROF: 12, ACC: 96, RNG: 100, MAG: 20 }
    },
    {
      id: 'launcher', name: 'Siege Launcher', cls: 'ROCKET LAUNCHER', auto: false,
      rpm: 48, dmg: 72, headMult: 1.0, pellets: 1, spread: 1.2, range: 120,
      mag: 4, reload: 2.8, kick: 0.13, zoomFov: 52, adsScale: 0.6,
      splashDmg: 55, splashRadius: 5.5, rocketSpeed: 36,
      color: '#ff5e5e', glow: '#ffb3a8',
      desc: 'Rocket with a 5.5 m blast radius. Direct hits hurt the most.',
      bars: { DMG: 100, ROF: 14, ACC: 58, RNG: 70, MAG: 16 }
    }
  ];
  const WEAPON_MAP = {};
  WEAPONS.forEach(function (w) { WEAPON_MAP[w.id] = w; });
  const WEAPON_ORDER = WEAPONS.map(function (w) { return w.id; });
  const DEFAULT_WEAPON = 'rifle';

  // Per-run / per-wave gun power damage scaling (higher-tier guns gain stronger power each wave!)
  const GUN_POWER_PER_WAVE = {
    pistol: 0.05,   // VIPER   +5% / wave
    smg: 0.08,      // ECHO    +8% / wave
    rifle: 0.12,    // RATTLER +12% / wave
    shotgun: 0.15,  // VEGA    +15% / wave
    sniper: 0.20,   // NOVA    +20% / wave
    launcher: 0.25  // HALCYON +25% / wave
  };

  function computeRunGunDamage(weaponId, waveNum) {
    const w = WEAPON_MAP[weaponId] || WEAPON_MAP[DEFAULT_WEAPON];
    const perWave = GUN_POWER_PER_WAVE[w.id] != null ? GUN_POWER_PER_WAVE[w.id] : 0.10;
    const wave = Math.max(1, Math.floor(Number(waveNum) || 1));
    const mult = Math.min(3.0, Math.round((1 + (wave - 1) * perWave) * 100) / 100);
    const dmg = Math.max(1, Math.round(w.dmg * mult));
    const splashDmg = w.splashDmg ? Math.max(1, Math.round(w.splashDmg * mult)) : 0;
    return {
      weaponId: w.id,
      wave: wave,
      baseDmg: w.dmg,
      dmg: dmg,
      splashDmg: splashDmg,
      mult: mult,
      bonusPct: Math.round((mult - 1) * 100),
      perWavePct: Math.round(perWave * 100)
    };
  }

  // ------------------------------------------------------------------ 10-player unique optical tag system (2-hue ordered pairs)
  // 5 camera-safe, maximally separated HSV anchor hues (>= 50 deg apart on the hue wheel).
  // Ordered pairs (top !== bottom) yield 5 x 4 = 20 unique IDs — double the 10-player cap!
  const OPTICAL_HUES = [
    { id: 'cyan',    name: 'CYAN',    hex: '#00e5ff', h: 186, r: 0,   g: 229, b: 255 },
    { id: 'red',     name: 'RED',     hex: '#ff2e4c', h: 351, r: 255, g: 46,  b: 76  },
    { id: 'green',   name: 'GREEN',   hex: '#1fe664', h: 141, r: 31,  g: 230, b: 100 },
    { id: 'yellow',  name: 'YELLOW',  hex: '#ffe119', h: 52,  r: 255, g: 225, b: 25  },
    { id: 'magenta', name: 'MAGENTA', hex: '#d938ff', h: 289, r: 217, g: 56,  b: 255 }
  ];

  // Ordered table of 10 most high-contrast, easy-to-read vertical (top, bottom) pairs
  const OPTICAL_TAG_PAIRS = [
    ['cyan',    'red'],     // P01
    ['green',   'magenta'], // P02
    ['yellow',  'cyan'],    // P03
    ['red',     'green'],   // P04
    ['magenta', 'yellow'],  // P05
    ['cyan',    'yellow'],  // P06
    ['red',     'magenta'], // P07
    ['green',   'cyan'],    // P08
    ['yellow',  'red'],     // P09
    ['magenta', 'green']    // P10
  ];
  const OPTICAL_HUE_MAP = {};
  OPTICAL_HUES.forEach(function (h) { OPTICAL_HUE_MAP[h.id] = h; });

  /**
   * Deterministically assigns every player in a lineup (up to 10) a UNIQUE slot ("P01".."P10")
   * and a UNIQUE 2-hue optical pair (top, bottom). Every phone in the room sorts lineup the
   * same way so ALL 10 phones agree 100% on who owns each optical code — zero collisions!
   */
  function assignOpticalTags(lineup) {
    const sorted = (lineup || []).filter(function (p) { return p && p.id; }).slice().sort(function (a, b) {
      const ta = Number(a.joinTs) || 0, tb = Number(b.joinTs) || 0;
      if (ta !== tb) return ta - tb;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    const byId = {};
    sorted.forEach(function (p, idx) {
      const pair = OPTICAL_TAG_PAIRS[idx % OPTICAL_TAG_PAIRS.length];
      const top = OPTICAL_HUE_MAP[pair[0]] || OPTICAL_HUES[0];
      const bot = OPTICAL_HUE_MAP[pair[1]] || OPTICAL_HUES[1];
      const slot = idx + 1;
      byId[p.id] = {
        id: p.id,
        name: sanitizeName(p.name),
        slot: slot,
        code: 'P' + (slot < 10 ? '0' : '') + slot,
        topId: top.id,
        topHex: top.hex,
        topName: top.name,
        topHue: top.h,
        botId: bot.id,
        botHex: bot.hex,
        botName: bot.name,
        botHue: bot.h,
        pairKey: top.id + ':' + bot.id,
        color: p.color || top.hex
      };
    });
    return byId;
  }

  // ------------------------------------------------------------------ palette / bots / spawns
  const PLAYER_COLORS = [
    '#ffb347', '#6fd6ff', '#9dff6b', '#ff6b9e', '#b79bff',
    '#ff6b5e', '#ffe066', '#54e6c4', '#ff8c42', '#d7e6ff'
  ];
  const BOT_NAMES = ['Vex', 'Rook', 'Nyx', 'Kaito', 'Sable', 'Onyx', 'Zara', 'Drex', 'Mira'];

  // Spawn points (x, z) around the arena. yaw is filled in below.
  const SPAWN_POINTS = [
    { x: 0, z: -26.5 }, { x: 0, z: 26.5 }, { x: -26.5, z: 0 }, { x: 26.5, z: 0 },
    { x: -18, z: -25.5 }, { x: 18, z: -25.5 }, { x: -18, z: 25.5 }, { x: 18, z: 25.5 },
    { x: -26.5, z: -12 }, { x: 26.5, z: 12 }
  ];

  /** Yaw (three.js rotation.y) whose forward vector points from (x,z) toward (tx,tz). */
  function lookYaw(dx, dz) {
    return Math.atan2(-dx, -dz);
  }
  SPAWN_POINTS.forEach(function (s) {
    s.yaw = lookYaw(-s.x, -s.z);
  });

  // ------------------------------------------------------------------ small utils
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  function sanitizeName(name) {
    let s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
    if (!s) s = 'Operator';
    if (s.length > 14) s = s.slice(0, 14);
    return s;
  }

  /** Room codes are 4–8 uppercase letters/digits. Returns '' when invalid. */
  function normalizeRoom(code) {
    const s = String(code == null ? '' : code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.length < 4 || s.length > 8) return '';
    return s;
  }
  function isValidRoom(code) { return normalizeRoom(code).length >= 4; }

  /**
   * Parses a pasted room code OR full invite string:
   *   "KW3X9"                       -> { room: "KW3X9", host: null, port: 0 }
   *   "Join Kurinji War: KW3X9"     -> { room: "KW3X9", host: null, port: 0 }
   *   "KW3X9@192.168.43.1:54321"    -> { room: "KW3X9", host: "192.168.43.1", port: 54321 }
   */
  function parseRoomInvite(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return { room: '', host: null, port: 0 };
    // Full invite form: CODE@IP:PORT (anywhere inside pasted message)
    const mFull = text.match(/([A-Za-z0-9]{4,8})\s*@\s*(\d{1,3}(?:\.\d{1,3}){3})\s*:\s*(\d{2,5})/);
    if (mFull) {
      const port = parseInt(mFull[3], 10);
      if (port > 0 && port <= 65535) {
        return { room: normalizeRoom(mFull[1]), host: mFull[2], port: port };
      }
    }
    // Plain code
    const direct = normalizeRoom(text);
    if (direct && text.replace(/[\s\-_]/g, '').length <= 8) {
      return { room: direct, host: null, port: 0 };
    }
    // Code embedded in chat message (prefer token containing at least one digit or 5-char uppercase code)
    const tokens = text.split(/[^A-Za-z0-9]+/).filter(function (t) { return t.length >= 4 && t.length <= 8; });
    const withDigit = tokens.find(function (t) { return /\d/.test(t); });
    if (withDigit) return { room: normalizeRoom(withDigit), host: null, port: 0 };
    const upper = tokens.find(function (t) { return /^[A-Z]{4,8}$/.test(t); });
    if (upper) return { room: normalizeRoom(upper), host: null, port: 0 };
    return { room: direct, host: null, port: 0 };
  }

  const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1 ambiguity
  function generateRoomCode(rng) {
    const r = typeof rng === 'function' ? rng : Math.random;
    let out = '';
    for (let i = 0; i < 5; i++) out += ROOM_ALPHABET[Math.floor(r() * ROOM_ALPHABET.length) % ROOM_ALPHABET.length];
    return out;
  }

  function randomId(rng) {
    const r = typeof rng === 'function' ? rng : Math.random;
    const chars = 'abcdef0123456789';
    let out = 'p';
    for (let i = 0; i < 10; i++) out += chars[Math.floor(r() * 16) % 16];
    return out;
  }

  function pickColor(index) {
    return PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
  }

  // ------------------------------------------------------------------ roster (hard cap 10)
  /**
   * Deterministic roster selection used by every peer in a lobby.
   * Players are ordered by (joinTs, id); the first MAX_PLAYERS are accepted.
   * Returns { roster, waiting } where roster entries are shallow copies.
   */
  function computeRoster(players) {
    const list = (players || []).filter(function (p) { return p && typeof p.id === 'string' && p.id; });
    const sorted = list.slice().sort(function (a, b) {
      const ta = Number(a.joinTs) || 0, tb = Number(b.joinTs) || 0;
      if (ta !== tb) return ta - tb;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    const roster = sorted.slice(0, MAX_PLAYERS).map(function (p) { return Object.assign({}, p); });
    const waiting = sorted.slice(MAX_PLAYERS).map(function (p) { return Object.assign({}, p); });
    return { roster: roster, waiting: waiting };
  }

  // ------------------------------------------------------------------ geo / nearby search
  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371.0088;
    const toRad = Math.PI / 180;
    const p1 = lat1 * toRad, p2 = lat2 * toRad;
    const dp = (lat2 - lat1) * toRad, dl = (lon2 - lon1) * toRad;
    const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function formatDistance(km) {
    if (km == null || !isFinite(km)) return '—';
    if (km < 1) return Math.max(1, Math.round(km * 1000)) + ' m';
    if (km < 10) return km.toFixed(1) + ' km';
    return Math.round(km) + ' km';
  }

  function hasCoords(p) {
    return p && typeof p.lat === 'number' && typeof p.lon === 'number' && isFinite(p.lat) && isFinite(p.lon)
      && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0);
  }

  /**
   * Location-based nearby filter. Keeps only peers inside radiusKm, annotated with
   * distanceKm, sorted nearest-first. Peers without GPS (or when we have no fix)
   * are returned separately so they can still be joined over LAN.
   */
  function filterNearby(peers, selfLoc, radiusKm) {
    const located = [];
    const unlocated = [];
    const haveSelf = hasCoords(selfLoc);
    const r = Math.max(0, Number(radiusKm) || 0);
    (peers || []).forEach(function (p) {
      if (!p) return;
      const copy = Object.assign({}, p);
      if (haveSelf && hasCoords(p)) {
        copy.distanceKm = haversineKm(selfLoc.lat, selfLoc.lon, p.lat, p.lon);
        if (copy.distanceKm <= r) located.push(copy);
      } else {
        copy.distanceKm = null;
        unlocated.push(copy);
      }
    });
    located.sort(function (a, b) { return a.distanceKm - b.distanceKm; });
    unlocated.sort(function (a, b) {
      const c = (Number(b.count) || 0) - (Number(a.count) || 0);
      if (c) return c;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return { located: located, unlocated: unlocated };
  }

  // ------------------------------------------------------------------ damage
  function maxDamage(weaponId) {
    const w = WEAPON_MAP[weaponId];
    if (!w) return 0;
    return Math.round(w.dmg * w.pellets * w.headMult);
  }

  function computeSplashDamage(weaponId, dist) {
    const w = WEAPON_MAP[weaponId];
    if (!w || !w.splashRadius) return 0;
    const d = Number(dist);
    if (!isFinite(d) || d < 0 || d > w.splashRadius) return 0;
    const t = 1 - d / w.splashRadius;
    return Math.round(w.splashDmg * (0.25 + 0.75 * t));
  }

  /**
   * Victim-authoritative damage calculation. The attacker only sends hit counts
   * (bodyHits / headHits / splashDist); the victim computes the damage from the
   * shared weapon table and clamps counts so forged payloads cannot exceed a
   * weapon's real maximum.
   */
  function computeHitDamage(weaponId, hit) {
    const w = WEAPON_MAP[weaponId];
    if (!w || !hit) return 0;
    const splashDist = hit.splashDist;
    const bodyRaw = Math.floor(Number(hit.bodyHits) || 0);
    const headRaw = Math.floor(Number(hit.headHits) || 0);
    if (w.splashRadius && splashDist != null && !(bodyRaw > 0)) {
      return computeSplashDamage(weaponId, Number(splashDist));
    }
    let body = clamp(bodyRaw, 0, w.pellets);
    let head = clamp(headRaw, 0, w.pellets);
    if (body + head > w.pellets) {
      const overflow = body + head - w.pellets;
      const cutHead = Math.min(head, overflow);
      head -= cutHead;
      body = Math.max(0, body - (overflow - cutHead));
    }
    if (body + head <= 0) return 0;
    let dmg = body * w.dmg + head * w.dmg * w.headMult;
    dmg = Math.round(dmg);
    const cap = maxDamage(weaponId);
    return Math.min(dmg, cap);
  }

  /** Aggregates raycast avatar hits into payload counts for one trigger pull. */
  function aggregateHits(weaponId, rawHits) {
    const w = WEAPON_MAP[weaponId];
    if (!w) return [];
    const byId = {};
    const order = [];
    rawHits.forEach(function (h) {
      if (!h || !h.playerId) return;
      let a = byId[h.playerId];
      if (!a) { a = { playerId: h.playerId, headHits: 0, bodyHits: 0 }; byId[h.playerId] = a; order.push(h.playerId); }
      if (h.part === 'head') a.headHits++; else a.bodyHits++;
    });
    const capEach = w.pellets;
    return order.map(function (id) {
      const a = byId[id];
      // Clamp total sample hits per victim to pellets (shotguns can hit many pellets on one body).
      if (a.headHits + a.bodyHits > capEach) {
        const total = a.headHits + a.bodyHits;
        a.bodyHits = Math.round(a.bodyHits * capEach / total);
        a.headHits = Math.min(capEach - a.bodyHits, Math.round(a.headHits * capEach / total));
      }
      return a;
    });
  }

  // ------------------------------------------------------------------ scores
  function buildScores(lineup) {
    const scores = {};
    (lineup || []).forEach(function (p) {
      if (!p || !p.id) return;
      scores[p.id] = {
        id: p.id, name: sanitizeName(p.name), color: p.color || '#ffb347', weapon: p.weapon || DEFAULT_WEAPON,
        kills: 0, deaths: 0, bot: !!p.bot
      };
    });
    return scores;
  }

  function sortedScores(scores, selfId) {
    return Object.values(scores || {}).map(function (s) { return Object.assign({ isSelf: s.id === selfId }, s); })
      .sort(function (a, b) {
        if (b.kills !== a.kills) return b.kills - a.kills;
        if (a.deaths !== b.deaths) return a.deaths - b.deaths;
        const an = a.name.toLowerCase(), bn = b.name.toLowerCase();
        if (an !== bn) return an < bn ? -1 : 1;
        return a.id < b.id ? -1 : 1;
      });
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  /** Clean, unmistakable kill/death announcement naming both killer and victim. */
  function formatKillMessage(killerName, victimName, weaponId, isHead, opts) {
    opts = opts || {};
    const k = sanitizeName(killerName || 'Unknown');
    const v = sanitizeName(victimName || 'Unknown');
    const w = WEAPON_MAP[weaponId] ? WEAPON_MAP[weaponId].name : String(weaponId || 'Blaster');
    const hd = isHead ? ' [HEADSHOT]' : '';
    if (opts.isSelfKiller) {
      return {
        pill: 'YOU KILLED ' + v + ' · ' + w,
        banner: v.toUpperCase() + ' ELIMINATED!',
        respawn: '',
        isHead: !!isHead
      };
    }
    if (opts.isSelfVictim) {
      return {
        pill: 'KILLED BY ' + k + ' · ' + w,
        banner: 'KILLED BY ' + k.toUpperCase(),
        respawn: 'Killed by ' + k + ' · ' + w + hd,
        isHead: !!isHead
      };
    }
    return {
      pill: k + ' KILLED ' + v + ' · ' + w,
      banner: '',
      respawn: '',
      isHead: !!isHead
    };
  }

  return {
    APP_VERSION: APP_VERSION,
    MIN_PLAYERS: MIN_PLAYERS,
    MAX_PLAYERS: MAX_PLAYERS,
    SCORE_LIMIT: SCORE_LIMIT,
    ROUND_OPTIONS: ROUND_OPTIONS, DEFAULT_ROUNDS: DEFAULT_ROUNDS,
    ROUND_KILL_TARGET: ROUND_KILL_TARGET, ROUND_SECONDS: ROUND_SECONDS,
    normalizeRounds: normalizeRounds,
    MATCH_SECONDS: MATCH_SECONDS,
    RESPAWN_MS: RESPAWN_MS,
    COUNTDOWN_MS: COUNTDOWN_MS,
    WEAPONS: WEAPONS,
    WEAPON_MAP: WEAPON_MAP,
    WEAPON_ORDER: WEAPON_ORDER,
    DEFAULT_WEAPON: DEFAULT_WEAPON,
    PLAYER_COLORS: PLAYER_COLORS,
    OPTICAL_HUES: OPTICAL_HUES, OPTICAL_TAG_PAIRS: OPTICAL_TAG_PAIRS, OPTICAL_HUE_MAP: OPTICAL_HUE_MAP,
    assignOpticalTags: assignOpticalTags,
    BOT_NAMES: BOT_NAMES,
    SPAWN_POINTS: SPAWN_POINTS,
    clamp: clamp, lerp: lerp, round3: round3, lookYaw: lookYaw,
    sanitizeName: sanitizeName, normalizeRoom: normalizeRoom, isValidRoom: isValidRoom, parseRoomInvite: parseRoomInvite,
    generateRoomCode: generateRoomCode, randomId: randomId, pickColor: pickColor,
    computeRoster: computeRoster,
    haversineKm: haversineKm, formatDistance: formatDistance, hasCoords: hasCoords, filterNearby: filterNearby,
    maxDamage: maxDamage, computeSplashDamage: computeSplashDamage, computeHitDamage: computeHitDamage,
    GUN_POWER_PER_WAVE: GUN_POWER_PER_WAVE, computeRunGunDamage: computeRunGunDamage,
    aggregateHits: aggregateHits,
    buildScores: buildScores, sortedScores: sortedScores, formatTime: formatTime,
    formatKillMessage: formatKillMessage
  };
});
