/*
 * Kuriniji War — solo mode setup and the 9-bot free-for-all AI.
 * Mixed into KwEngine.prototype.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;
  const E = root.KwEngine.prototype;
  const AV = root.KWAvatars;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  const BOT_WEAPONS = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'rifle', 'smg', 'launcher', 'rifle'];
  const PREF_RANGE = { pistol: 15, rifle: 17, smg: 9, shotgun: 5.5, sniper: 27, launcher: 20 };

  E._clearAvatars = function () {
    const self = this;
    this.avatars.forEach(function (av) { self.scene.remove(av.root); AV.disposeAvatar(av); });
    this.avatars.clear();
    this.bots = [];
    this.botEnabled = false;
  };

  E._clearFx = function () {
    for (let i = 0; i < this.effects.length; i++) {
      const e = this.effects[i];
      this.effectGroup.remove(e.obj);
      if (e.cleanup) { try { e.cleanup(e); } catch (err) { /* ignore */ } }
    }
    this.effects = [];
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      this.effectGroup.remove(r.obj);
      try { r.flameMat.dispose(); } catch (err2) { /* ignore */ }
    }
    this.rockets = [];
    this.shake = 0; this.bloom = 0; this.recoilPitch = 0; this.recoilYaw = 0; this.kick = 0;
    this.hurtFlash = 0; this.hitMarker = 0;
  };

  /** Reset local weapon/ammo state for a new match. */
  E._resetLoadout = function (weaponId) {
    const self = this;
    if (weaponId && S.WEAPON_MAP[weaponId]) this.weapon = weaponId;
    S.WEAPON_ORDER.forEach(function (id) { self.ammo[id] = S.WEAPON_MAP[id].mag; });
    this.reloading = false; this.pendingWeapon = null; this._swapped = false;
    this.lastShotAt = 0; this.fireHeld = false; this.firePressed = false; this.ads = false; this.adsT = 0;
    this._showGun(this.weapon, true);
  };

  /** Create a bot/human avatar and place it at a spawn point. */
  E._makeAvatar = function (info, spawn, now) {
    const av = AV.createAvatar({ id: info.id, name: info.name, color: info.color, weapon: info.weapon, isBot: !!info.isBot });
    this.scene.add(av.root);
    this.avatars.set(av.id, av);
    av.x = av.tx = av._px = spawn.x;
    av.z = av.tz = av._pz = spawn.z;
    av.yaw = av.tyaw = spawn.yaw;
    av.pitch = av.tpitch = 0;
    av.root.position.set(av.x, 0, av.z);
    av.root.rotation.y = av.yaw;
    av.root.updateMatrixWorld(true);
    return av;
  };

  /** Start a solo free-for-all: local player + 9 bots. */
  E._initSolo = function (opts) {
    opts = opts || {};
    this._clearAvatars();
    this._clearFx();
    this.mode = 'solo';
    this.botEnabled = true;
    // Guarantee VR arena world, sky, fog & clear color are visible even right after AR mode!
    if (this.worldData && this.worldData.worldGroup) {
      this.worldData.worldGroup.visible = true;
      if (this.worldData.worldGroup.userData) {
        this.scene.background = this.worldData.worldGroup.userData.sky || null;
        this.scene.fog = this.worldData.worldGroup.userData.fog || null;
      }
    }
    if (this.worldMeshes) {
      this.worldMeshes.forEach(function (m) { m.visible = true; });
    }
    if (this.renderer) this.renderer.setClearColor(0x0b1019, 1);
    if (this.resize) this.resize();
    this.selfId = opts.selfId || 'local';
    this.selfName = S.sanitizeName(opts.selfName || 'Operator');
    this.selfColor = opts.selfColor || S.PLAYER_COLORS[0];
    this.lineup = [];
    this._resetLoadout(opts.weapon);
    this.respawnLocal(S.SPAWN_POINTS[0]);

    const now = this.time;
    const colors = S.PLAYER_COLORS.filter(function (c) { return c !== this.selfColor; }, this);
    // shuffle bot names so lineups differ between matches
    const names = S.BOT_NAMES.slice();
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = names[i]; names[i] = names[j]; names[j] = t;
    }
    const isMob = (typeof navigator !== 'undefined') && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    const botCount = this.lite ? 5 : (isMob ? 6 : 9);
    for (let i = 0; i < botCount; i++) {
      const sp = S.SPAWN_POINTS[(i + 1) % S.SPAWN_POINTS.length];
      let nm = names[i % names.length];
      if (nm.toLowerCase() === this.selfName.toLowerCase()) nm = nm + ' II';
      const wid = BOT_WEAPONS[i % BOT_WEAPONS.length];
      const av = this._makeAvatar({
        id: 'bot' + (i + 1), name: nm, color: colors[i % colors.length], weapon: wid, isBot: true
      }, sp, now);
      av.hp = 100; av.alive = true;
      av.bot = {
        spawnIdx: (i + 1) % S.SPAWN_POINTS.length,
        thinkAt: now + 300 + i * 105,
        nextShotAt: now + 1100 + i * 170,
        reactionUntil: now + 700 + i * 90,
        pauseUntil: now + 400 + i * 110,
        burstLeft: 2 + (i % 4),
        targetId: null,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeUntil: 0,
        vx: 0, vz: 0,
        speed: 3.0 + Math.random() * 1.25,
        skill: 0.3 + Math.random() * 0.26,
        pref: PREF_RANGE[wid] || 15,
        lastSeenX: sp.x, lastSeenZ: sp.z, lastSeenAt: 0,
        hasLos: false, losT: 0,
        faceYaw: sp.yaw,
        lastX: sp.x, lastZ: sp.z,
        stuckT: 0, detourUntil: 0,
        wanderAng: Math.random() * Math.PI * 2, wanderUntil: 0,
        respawnAt: 0
      };
      AV.refreshNameplate(av, true);
      this.bots.push(av);
    }
    this._cb('onWeaponChange', this.weapon);
  };

  /** Start a clean AR solo session: local player ONLY (no distant 26m horizon arena bots!).
   *  Close-range 3D AR drones are managed exclusively by KWAREnemies. */
  E._initArSolo = function (opts) {
    opts = opts || {};
    this._clearAvatars();
    this._clearFx();
    this.mode = 'ar';
    this.botEnabled = false;
    this.selfId = opts.selfId || 'local';
    this.selfName = S.sanitizeName(opts.selfName || 'Operator');
    this.selfColor = opts.selfColor || S.PLAYER_COLORS[0];
    this.lineup = [{
      id: this.selfId, name: this.selfName, color: this.selfColor,
      weapon: opts.weapon || S.DEFAULT_WEAPON, bot: false
    }];
    this._resetLoadout(opts.weapon);
    this.respawnLocal({ x: 0, z: 0, yaw: 0 });
    this._cb('onWeaponChange', this.weapon);
    return this.lineup;
  };

  E.getSoloLineup = function () {
    const out = [{ id: this.selfId, name: this.selfName, color: this.selfColor, weapon: this.weapon, bot: false }];
    for (let i = 0; i < this.bots.length; i++) {
      const av = this.bots[i];
      out.push({ id: av.id, name: av.name, color: av.color, weapon: av.weapon, bot: true });
    }
    return out;
  };

  E._killBot = function (av, now) {
    if (!av || !av.alive) return;
    av.alive = false; av.hp = 0; av.deadT = now;
    av.flash.visible = false;
    if (av.bot) {
      av.bot.respawnAt = now + S.RESPAWN_MS;
      av.bot.vx = 0; av.bot.vz = 0; av.bot.targetId = null; av.bot.burstLeft = 0;
    }
    AV.refreshNameplate(av);
  };

  E._respawnBot = function (av, now) {
    // Pick a spawn point far from the local player and other active bots.
    const p = this.player;
    const scored = S.SPAWN_POINTS.map(function (sp) {
      let minD = Math.hypot(sp.x - p.x, sp.z - p.z) + (p.alive ? 0 : 30);
      for (let i = 0; i < this.bots.length; i++) {
        const o = this.bots[i];
        if (o === av || !o.alive) continue;
        minD = Math.min(minD, Math.hypot(sp.x - o.x, sp.z - o.z));
      }
      return { sp: sp, d: minD + Math.random() * 3 };
    }, this).sort(function (a, b) { return b.d - a.d; });
    const sp = scored[Math.floor(Math.random() * Math.min(3, scored.length))].sp;
    av.x = av.tx = av._px = sp.x; av.z = av.tz = av._pz = sp.z;
    av.yaw = sp.yaw + rnd(-0.3, 0.3); av.tyaw = av.yaw; av.pitch = 0;
    av.alive = true; av.deadT = 0; av.hp = 100;
    av.body.rotation.x = 0;
    AV.refreshNameplate(av);
    this.spawnRespawnFx(av);
    const b = av.bot;
    if (b) {
      b.targetId = null; b.vx = 0; b.vz = 0; b.faceYaw = av.yaw;
      b.nextShotAt = now + 1000; b.pauseUntil = now + 500; b.reactionUntil = now + 700;
      b.burstLeft = 0; b.thinkAt = now + 120; b.lastX = sp.x; b.lastZ = sp.z;
      b.lastSeenX = sp.x; b.lastSeenZ = sp.z; b.stuckT = 0; b.hasLos = false;
    }
  };

  E._updateBots = function (dt, now) {
    if (!this.botEnabled) return;
    const bots = this.bots;
    for (let i = 0; i < bots.length; i++) {
      const av = bots[i];
      const b = av.bot;
      if (!b) continue;
      if (!av.alive) {
        if (b.respawnAt && now >= b.respawnAt) this._respawnBot(av, now);
        continue;
      }
      // face target or movement direction
      if (b.faceYaw != null && b.hasLos) av.yaw = this._dampAngle(av.yaw, b.faceYaw, 9, dt);
      else if (Math.hypot(b.vx, b.vz) > 0.4) av.yaw = this._dampAngle(av.yaw, S.lookYaw(b.vx, b.vz), 7, dt);
      b.pitch = 0;

      let vx = b.vx, vz = b.vz;
      // soft separation between bots
      for (let j = 0; j < bots.length; j++) {
        if (j === i) continue;
        const o = bots[j]; if (!o.alive) continue;
        const dx = av.x - o.x, dz = av.z - o.z, d2 = dx * dx + dz * dz;
        if (d2 < 1.25 && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          vx += (dx / d) * (1.12 - d) * 2.4;
          vz += (dz / d) * (1.12 - d) * 2.4;
        }
      }
      av.x += vx * dt; av.z += vz * dt;
      this._resolveCircle(av, 0.45);

      if (now >= b.thinkAt) {
        b.thinkAt = now + 150 + Math.random() * 110;
        this._botThink(av, now);
      }
    }
  };

  E._dampAngle = function (a, b, lambda, dt) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * (1 - Math.exp(-lambda * dt));
  };

  E._botThink = function (av, now) {
    const b = av.bot;
    const p = this.player;
    const w = S.WEAPON_MAP[av.weapon] || S.WEAPON_MAP.rifle;

    // stuck handling
    const moved = Math.hypot(av.x - b.lastX, av.z - b.lastZ);
    if (Math.hypot(b.vx, b.vz) > 0.6 && moved < 0.14) {
      b.stuckT += 0.22;
      if (b.stuckT > 0.48) { b.strafeDir *= -1; b.stuckT = 0; b.detourUntil = now + 650; }
    } else {
      b.stuckT = Math.max(0, b.stuckT - 0.12);
    }
    b.lastX = av.x; b.lastZ = av.z;

    // pick target (free-for-all: local player + other bots)
    let best = null, bestScore = 1e9;
    if (p.alive) {
      const d = Math.hypot(p.x - av.x, p.z - av.z);
      const sc = d + Math.random() * 5 - (b.targetId === this.selfId ? 3.6 : 0);
      best = { id: this.selfId, x: p.x, z: p.z, isLocal: true, dist: d };
      bestScore = sc;
    }
    for (let i = 0; i < this.bots.length; i++) {
      const o = this.bots[i];
      if (o === av || !o.alive) continue;
      const d = Math.hypot(o.x - av.x, o.z - av.z);
      const sc = d + Math.random() * 5 - (b.targetId === o.id ? 4.4 : 0);
      if (sc < bestScore) { bestScore = sc; best = { id: o.id, x: o.x, z: o.z, isLocal: false, dist: d, av: o }; }
    }
    if (!best) { b.vx = 0; b.vz = 0; b.targetId = null; b.hasLos = false; return; }
    if (b.targetId !== best.id) {
      const had = b.targetId !== null;
      b.targetId = best.id;
      b.reactionUntil = now + (had ? 420 : 650);
      b.burstLeft = 0;
    }
    // target position (local target may have moved: always read fresh)
    const tx = best.isLocal ? p.x : best.av.x;
    const tz = best.isLocal ? p.z : best.av.z;
    const ty = best.isLocal ? 1.25 + p.y : 1.25;
    const dx = tx - av.x, dz = tz - av.z;
    const dist = Math.max(0.05, Math.hypot(dx, dz));
    const dy = ty - 1.56;
    const dist3 = Math.sqrt(dx * dx + dz * dz + dy * dy);
    const eye = this._v1.set(av.x, 1.56, av.z);
    const dir = this._v2.set(dx / dist3, dy / dist3, dz / dist3);
    const los = dist < 65 && this._rayWorldDist(eye, dir, dist3) >= dist3 - 0.55;
    const wasLos = b.hasLos;
    b.hasLos = los;
    if (los) {
      b.lastSeenX = tx; b.lastSeenZ = tz; b.lastSeenAt = now;
      b.faceYaw = S.lookYaw(dx, dz);
    } else if (wasLos) {
      b.faceYaw = null;
    } else {
      b.faceYaw = null;
    }

    // movement
    const nx = dx / dist, nz = dz / dist;
    const pref = b.pref || 15;
    let mx = 0, mz = 0;
    if (los) {
      if (dist > pref + 4.5) { mx = nx; mz = nz; }
      else if (dist < Math.max(3.0, pref - 6)) { mx = -nx; mz = -nz; }
      else {
        if (now > b.strafeUntil) { b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.strafeUntil = now + 900 + Math.random() * 1400; }
        mx = -nz * b.strafeDir; mz = nx * b.strafeDir;
        if (dist > pref + 0.5) { mx += nx * 0.4; mz += nz * 0.4; }
      }
    } else {
      let gx, gz;
      if (b.lastSeenAt && now - b.lastSeenAt < 6000) { gx = b.lastSeenX; gz = b.lastSeenZ; }
      else { gx = tx; gz = tz; }
      const ldx = gx - av.x, ldz = gz - av.z;
      const ld = Math.hypot(ldx, ldz);
      if (ld > 3.5) { mx = ldx / ld; mz = ldz / ld; }
      else {
        if (now > b.wanderUntil) { b.wanderAng = Math.random() * Math.PI * 2; b.wanderUntil = now + 1100 + Math.random() * 1500; }
        mx = Math.cos(b.wanderAng); mz = Math.sin(b.wanderAng);
      }
    }
    if (b.detourUntil && now < b.detourUntil) {
      const t = mx; mx = -mz * b.strafeDir; mz = t * b.strafeDir;
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    let spd = b.speed * (los ? 0.84 : 1) * (av.weapon === 'sniper' && los ? 0.5 : 1);
    if (w.splashRadius && dist < 6) spd *= 1.25;
    b.vx = mx * spd; b.vz = mz * spd;

    // shooting
    if (los && dist <= w.range * 0.92 && now >= b.nextShotAt && now >= b.reactionUntil && now >= b.pauseUntil) {
      if (b.burstLeft <= 0) {
        b.burstLeft = w.auto ? 3 + Math.floor(Math.random() * 4) : (w.id === 'shotgun' ? 2 : 1);
      }
      this._botShoot(av, best, tx, tz, ty, dist, w, now);
      b.burstLeft--;
      if (b.burstLeft <= 0) b.pauseUntil = now + 600 + Math.random() * 900;
    }
  };

  E._botShoot = function (av, target, tx, tz, ty, dist, w, now) {
    const b = av.bot;
    const self = this;
    const p = this.player;

    // per-weapon bot fire cadence (slower than human players, with burst pauses)
    let interval = 60000 / w.rpm;
    if (w.id === 'rifle') interval = Math.max(interval * 2.5, 250);
    else if (w.id === 'smg') interval = Math.max(interval * 2.2, 160);
    else if (w.id === 'pistol') interval = Math.max(interval * 2.1, 440);
    else if (w.id === 'shotgun') interval = Math.max(interval * 1.1, 860);
    else if (w.id === 'sniper') interval = Math.max(interval * 1.3, 1900);
    else if (w.id === 'launcher') interval = Math.max(interval, 2600);
    b.nextShotAt = now + interval * (0.85 + Math.random() * 0.3);

    av.flashUntil = now + 75;
    if (av.flash) { av.flash.material.rotation = Math.random() * 6.28; av.flash.visible = true; }
    if (this.sound) this.sound.shot(w.id, { dist: Math.hypot(av.x - p.x, av.z - p.z), vol: 0.8 });

    const fx = -Math.sin(av.yaw), fz = -Math.cos(av.yaw);
    const rx = Math.cos(av.yaw), rz = -Math.sin(av.yaw);
    const muzzle = new THREE.Vector3(av.x + rx * 0.24 + fx * 0.72, 1.34, av.z + rz * 0.24 + fz * 0.72);

    if (w.id === 'launcher') { this._botShootLauncher(av, target, tx, tz, w, muzzle, now); return; }

    const moving = target.isLocal ? (p.moveAmt > 0.45 || p.y > 0.1) : false;
    const acc = { pistol: 0.66, rifle: 0.55, smg: 0.5, shotgun: 0.82, sniper: 0.4, launcher: 0.5 }[w.id] || 0.55;
    const vsPenalty = target.isLocal ? 1 : 0.5; // bots are less lethal against each other so the human stays central
    let bodyHits = 0, headHits = 0, hit = false;
    if (w.pellets > 1) {
      const per = clamp(b.skill * acc * vsPenalty * (1.12 - dist / (w.range * 0.95)), 0.02, 0.6) * (moving ? 0.8 : 1);
      for (let i = 0; i < w.pellets; i++) {
        if (Math.random() < per) {
          if (Math.random() < 0.08 * (0.6 + b.skill)) headHits++; else bodyHits++;
        }
      }
      hit = bodyHits + headHits > 0;
    } else {
      const chance = clamp(b.skill * acc * vsPenalty * (1.15 - dist / (w.range * 1.3)), 0.02, 0.45) * (dist < 7 ? 1.2 : 1) * (moving ? 0.72 : 1);
      if (Math.random() < chance) {
        hit = true;
        const headP = (w.id === 'sniper' ? 0.24 : 0.11) * (0.7 + b.skill);
        if (Math.random() < headP) headHits = 1; else bodyHits = 1;
      }
    }

    // tracer end point
    const end = new THREE.Vector3(tx, ty + (headHits > 0 ? 0.4 : 0), tz);
    if (!hit) {
      const a = Math.random() * Math.PI * 2, r = 0.55 + Math.random() * 1.1;
      end.x += Math.cos(a) * r; end.y += (Math.random() - 0.3) * 0.9; end.z += Math.sin(a) * r;
    }
    this._spawnTracer(muzzle, end, w.glow, 0.019, 0.075);
    if (!hit && Math.random() < 0.5) {
      // occasional wall/floor impact at tracer end if it hits terrain
      const hp = this._castRay(muzzle, new THREE.Vector3().subVectors(end, muzzle).normalize(), muzzle.distanceTo(end), false);
      if (hp) this._spawnImpact(hp.point, hp.normal, '#ffcf7a', false);
    }

    if (!hit) return;
    if (target.isLocal) {
      const dmg = S.computeHitDamage(w.id, { bodyHits: bodyHits, headHits: headHits });
      if (dmg > 0) {
        this._cb('onLocalDamage', { amount: dmg, by: av.id, byName: av.name, weapon: w.id, head: headHits > 0, splashDist: null });
      }
    } else {
      this._botDamageBot(target.av, av, w, bodyHits, headHits);
    }
  };

  E._botShootLauncher = function (av, target, tx, tz, w, muzzle, now) {
    const self = this;
    const miss = Math.random() < 0.4 ? 0 : rnd(1.4, 3.4);
    const ang = Math.random() * Math.PI * 2;
    const end = new THREE.Vector3(clamp(tx + Math.cos(ang) * miss, -28, 28), 0.25, clamp(tz + Math.sin(ang) * miss, -28, 28));
    this._spawnRocket(muzzle, end, w, function (point) {
      if (!self.live) return;
      const r = w.splashRadius || 5.5;
      self._spawnExplosion(point, r, null, true);
      const pl = self.player;
      if (pl.alive) {
        const dy = 1.1 - clamp(point.y, 0, 3);
        const ddx = pl.x - point.x, ddz = pl.z - point.z;
        const d = Math.sqrt(ddx * ddx + dy * dy + ddz * ddz);
        const sd = S.computeSplashDamage(w.id, d);
        if (sd > 0) {
          self._cb('onLocalDamage', { amount: sd, by: av.id, byName: av.name, weapon: w.id, head: false, splashDist: S.round3(d) });
        }
      }
      for (let i = 0; i < self.bots.length; i++) {
        const o = self.bots[i];
        if (o === av || !o.alive) continue;
        const ddx = o.x - point.x, ddz = o.z - point.z, dy = 1.05 - clamp(point.y, 0, 3);
        const d = Math.sqrt(ddx * ddx + dy * dy + ddz * ddz);
        const sd = S.computeSplashDamage(w.id, d);
        if (sd <= 0) continue;
        o.hp = Math.max(0, o.hp - sd);
        if (o.hp <= 0) {
          self._killBot(o, self.time);
          self._cb('onKill', av.id, o.id, w.id, false);
        } else AV.refreshNameplate(o);
      }
    });
  };

  E._botDamageBot = function (victim, killer, w, bodyHits, headHits) {
    if (!victim || !victim.alive) return;
    const dmg = S.computeHitDamage(w.id, { bodyHits: bodyHits, headHits: headHits });
    if (dmg <= 0) return;
    victim.hp = Math.max(0, victim.hp - dmg);
    if (victim.hp <= 0) {
      this._killBot(victim, this.time);
      this._cb('onKill', killer.id, victim.id, w.id, headHits > 0);
    } else {
      AV.refreshNameplate(victim);
    }
  };
})(typeof self !== 'undefined' ? self : window);
