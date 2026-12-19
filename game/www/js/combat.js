/*
 * Kuriniji War — local weapon firing, rockets and avatar damage.
 * Mixed into KwEngine.prototype after game.js and fx.js.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;
  const E = root.KwEngine.prototype;
  Object.assign(E, root.KWCombatFx); // collision, raycasting, tracers, explosions, rockets

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }

  E._newHitId = function () {
    return 'h' + Date.now().toString(36) + Math.floor(Math.random() * 1e8).toString(36);
  };

  /** Camera-consistent aim basis: origin, forward, right, up vectors. */
  E._aimBasis = function () {
    const p = this.player;
    const origin = new THREE.Vector3(p.x, 1.68 + p.y + this.bobY, p.z);
    const e = this._e1;
    e.set(p.pitch + this.recoilPitch + this._shakeP, p.yaw + this.recoilYaw + this._shakeY, 0, 'YXZ');
    const q = this._q1.setFromEuler(e);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    return { origin: origin, forward: forward, right: right, up: up };
  };

  E._spreadDir = function (forward, right, up, rad) {
    const a = gauss() * rad * 2.4, b = gauss() * rad * 2.4;
    return new THREE.Vector3().copy(forward).addScaledVector(right, a).addScaledVector(up, b).normalize();
  };

  E._muzzleFlash = function (now, w) {
    const model = this.guns[this.weapon];
    if (!model || !model.flash) return;
    const fl = model.flash;
    fl.visible = true;
    if (fl.material) fl.material.rotation = Math.random() * Math.PI * 2;
    const base = (w.id === 'shotgun' || w.id === 'launcher') ? 0.72 : (w.id === 'pistol' ? 0.36 : 0.48);
    const sc = base * (0.85 + Math.random() * 0.48);
    fl.scale.set(sc, sc, 1);
    if (model.flashCore) {
      model.flashCore.visible = true;
      model.flashCore.scale.set(sc * 0.48, sc * 0.48, 1);
    }
    if (this.muzzleLight) {
      this.muzzleLight.intensity = w.id === 'shotgun' ? 9.5 : 6.5;
      this.muzzleLightLife = 0.055;
    }
    this.flashUntil = now + 60;
  };

  /** Called every frame while firing is held/queued. Handles rate limit, ammo, spread, damage claims. */
  E.tryFire = function (now) {
    const p = this.player;
    if (!p.alive || !this.live || this.pendingWeapon || this.reloading) return;
    const w = S.WEAPON_MAP[this.weapon];
    if (!w) return;
    const interval = 60000 / w.rpm;
    if (now - this.lastShotAt < interval) return;
    if (this.ammo[w.id] <= 0) {
      this.firePressed = false;
      if (this.sound) this.sound.empty();
      if (!this.reloading) { this.fireHeld = false; this.reload(); }
      return;
    }
    this.lastShotAt = now;
    this.ammo[w.id]--;
    this.firePressed = false;

    const basis = this._aimBasis();
    const moving = this.moveAmt > 0.35;
    const spreadDeg = w.spread * (this.adsT > 0.5 ? w.adsScale : 1) * (1 + this.bloom * 0.8)
      * (moving ? 1.25 : 1) * (p.y > 0.05 ? 1.35 : 1);
    const spreadRad = spreadDeg * Math.PI / 180;

    this._muzzleFlash(now, w);
    if (this.sound) this.sound.shot(w.id, { vol: 0.92 });

    // recoil / bloom / kick (heavier when hip firing)
    const kickScale = this.adsT > 0.5 ? 0.68 : 1;
    this.recoilPitch = Math.min(0.7, this.recoilPitch + (w.kick * 0.95 + 0.003) * kickScale);
    this.recoilYaw += (Math.random() - 0.5) * w.kick * 0.8 * kickScale;
    this.kick = Math.min(1.7, this.kick + 0.48 + w.kick * 4.5);
    this.bloom = Math.min(1.8, this.bloom + (w.pellets > 1 ? 0.45 : 0.2) + w.kick * 1.5);
    this.addShake(0.03 + w.kick * 0.2);

    const muzzle = new THREE.Vector3().copy(basis.origin)
      .addScaledVector(basis.right, 0.17).addScaledVector(basis.up, -0.13).addScaledVector(basis.forward, 0.62);

    // Realistic barrel smoke & spinning brass shell ejection!
    if (this._spawnMuzzleSmoke) this._spawnMuzzleSmoke(muzzle, basis.forward);
    if (this._spawnShellCasing && w.id !== 'launcher') {
      const ejectPt = new THREE.Vector3().copy(basis.origin)
        .addScaledVector(basis.right, 0.24).addScaledVector(basis.up, -0.10).addScaledVector(basis.forward, 0.36);
      this._spawnShellCasing(ejectPt, basis.right, basis.up, basis.forward);
    }

    // ---- AR TAG FRIENDS (3-Tier Reliable Hit Pipeline — works just like VR over live rear camera!) ----
    // Priority 1: Real camera 2-hue optical pair / unique beacon lock inside crosshair -> exact targetId.
    // Priority 2: 3D AR opponent avatar raycast (falls through below to EXACT same VR hit/ack pipeline!).
    // Priority 3: 2-player real camera PERSON/SHOOTER lock inside crosshair (no beacon needed!).
    if (this.arTagMode && root.KWVisionAR) {
      const vt = root.KWVisionAR.getTarget();
      const opticalLock = !!(vt && vt.visible && vt.inCrosshair && vt.kind === 'BEACON' && vt.targetId);
      if (opticalLock) {
        const endPt = new THREE.Vector3().copy(basis.origin).addScaledVector(basis.forward, 6.5);
        this._spawnTracer(muzzle, endPt, vt.colorHex || w.glow, 0.022, 0.09);
        this._spawnImpact(endPt, basis.forward.clone().negate(), '#ffd700', true);
        const isHead = (vt.ny < 0.42);
        const dealtDmg = Math.round(w.dmg * (isHead ? w.headMult : 1));
        this.showHitMarker(isHead, false);
        if (this.sound) this.sound.hit(isHead);
        this._cb('onArTagShot', {
          locked: true, weapon: w.id, dmg: dealtDmg, conf: vt.conf,
          kind: vt.kind, matchType: vt.matchType || 'COLOR', color: vt.colorHex, head: isHead,
          targetId: vt.targetId, targetName: vt.targetName || '', targetCode: vt.targetCode || ''
        });
        return;
      }

      // Check 3D AR opponent hitbox raycast (same reliable engine as Virtual mode!)
      let hits3D = false;
      if (this.avatars && this.avatars.size > 0 && w.id !== 'launcher') {
        const probe = this._castRay(basis.origin, basis.forward, w.range, true);
        if (probe && probe.isAvatar) hits3D = true;
      } else if (this.avatars && this.avatars.size > 0 && w.id === 'launcher') {
        hits3D = true; // launcher always fires projectile into AR scene
      }

      // If not hitting a 3D avatar, allow 2-player real camera person lock (even with back of phone facing camera!)
      if (!hits3D && this.avatars && this.avatars.size === 1 && vt && vt.visible && vt.inCrosshair) {
        const soleAvatar = this.avatars.values().next().value;
        if (soleAvatar && soleAvatar.alive) {
          const endPt = new THREE.Vector3().copy(basis.origin).addScaledVector(basis.forward, 6.0);
          this._spawnTracer(muzzle, endPt, w.glow, 0.022, 0.09);
          this._spawnImpact(endPt, basis.forward.clone().negate(), '#ffd700', true);
          const isHead = (vt.ny < 0.42);
          const dealtDmg = Math.round(w.dmg * (isHead ? w.headMult : 1));
          this.showHitMarker(isHead, false);
          if (this.sound) this.sound.hit(isHead);
          this._cb('onArTagShot', {
            locked: true, weapon: w.id, dmg: dealtDmg, conf: vt.conf,
            kind: vt.kind, matchType: 'PERSON', color: w.glow, head: isHead,
            targetId: soleAvatar.id, targetName: soleAvatar.name, targetCode: ''
          });
          return;
        }
      }
      // Otherwise fall through to the exact same VR raycast -> sendHit -> onHit -> hit_ack pipeline!
      // (If aiming at a blank wall / empty air with no avatar & no person in sight -> 0 damage dealt!)
    }

    if (w.id === 'launcher') {
      this._fireRocket(w, basis);
      return;
    }

    const tracers = [];
    const rawHits = [];
    let lastEnd = null;
    let predHead = false;
    for (let i = 0; i < w.pellets; i++) {
      const dir = this._spreadDir(basis.forward, basis.right, basis.up, spreadRad);
      let hit = null;
      let arHit = null;

      if (this.mode === 'ar' && root.KWAREnemies) {
        this._ray.set(basis.origin, dir);
        arHit = root.KWAREnemies.checkRaycast(this._ray);
      }

      if (!arHit) {
        hit = this._castRay(basis.origin, dir, w.range, true);
      }

      let end;
      if (arHit) {
        end = arHit.point;
        const enemy = arHit.enemy;
        const isHead = arHit.isHead;
        if (isHead) predHead = true;
        const runWave = (root.KWAREnemies && root.KWAREnemies.wave) || 1;
        const pwr = S.computeRunGunDamage ? S.computeRunGunDamage(w.id, runWave) : { dmg: w.dmg };
        const r = enemy.applyDamage(pwr.dmg, isHead, w.headMult);
        if (r.damage > 0) {
          this.showHitMarker(isHead, r.killed);
          if (root.KWHud && root.KWHud.showDamagePopup) root.KWHud.showDamagePopup(r.damage, isHead, r.killed);
          if (this.sound) this.sound.hit(isHead);
          if (root.KWHud && r.killed) {
            root.KWHud.showKillPill('DESTROYED · ' + enemy.name, isHead);
            root.KWHud.showBanner(enemy.kind === 'boss' ? 'BOSS ELIMINATED!' : 'TARGET DOWN!');
          }
          this._spawnImpact(end, basis.forward.clone().negate(), w.glow, true);
          if (r.killed && root.KWAREnemies && root.KWAREnemies.handleKilled) {
            root.KWAREnemies.handleKilled(enemy, isHead);
          }
        }
        tracers.push({ x: end.x, y: end.y, z: end.z, victimId: enemy.id, head: isHead });
      } else if (hit) {
        end = hit.point;
        if (hit.isAvatar) {
          rawHits.push({ playerId: hit.avatar.id, part: hit.part });
          const isHead = hit.part === 'head';
          if (isHead) predHead = true;
          tracers.push({ x: end.x, y: end.y, z: end.z, victimId: hit.avatar.id, head: isHead });
          this._spawnImpact(end, hit.normal, w.glow, true);
        } else {
          tracers.push({ x: end.x, y: end.y, z: end.z, victimId: '', head: false });
          this._spawnImpact(end, hit.normal, '#ffcf7a', false);
        }
      } else {
        end = new THREE.Vector3().copy(basis.origin).addScaledVector(dir, w.range);
        tracers.push({ x: end.x, y: end.y, z: end.z, victimId: '', head: false });
      }
      lastEnd = end;
      this._spawnTracer(muzzle, end, w.glow, 0.017, 0.065);
    }

    const claims = S.aggregateHits(w.id, rawHits);
    if (claims.length) {
      const hitId = this._newHitId();
      for (let i = 0; i < claims.length; i++) {
        claims[i].victimId = claims[i].playerId;
        claims[i].hitId = hitId; claims[i].weapon = w.id;
      }
      this.showHitMarker(predHead, false);
      if (this.sound) this.sound.hit(predHead);
      this._cb('onHitClaims', claims, { weapon: w.id, hitId: hitId, rocket: false });
    }
    this._cb('onShot', {
      weapon: w.id, origin: [basis.origin.x, basis.origin.y, basis.origin.z],
      tracers: tracers, rocket: false,
      end: lastEnd ? [lastEnd.x, lastEnd.y, lastEnd.z] : null
    });
  };

  E._fireRocket = function (w, basis) {
    let arHit = null;
    if (this.mode === 'ar' && root.KWAREnemies) {
      this._ray.set(basis.origin, basis.forward);
      arHit = root.KWAREnemies.checkRaycast(this._ray);
    }
    const hit = arHit ? null : this._castRay(basis.origin, basis.forward, w.range, true);
    let end, directId = '';
    if (arHit) {
      end = arHit.point.clone();
      directId = arHit.enemy.id;
    } else if (hit) {
      end = hit.point.clone();
      if (hit.isAvatar) directId = hit.avatar.id;
      this._spawnImpact(end, hit.normal, w.glow, false);
    } else {
      end = new THREE.Vector3().copy(basis.origin).addScaledVector(basis.forward, 90);
    }
    // Rocket launches from just in front of the camera so it reads clearly in first person.
    const from = new THREE.Vector3().copy(basis.origin).addScaledVector(basis.forward, 0.9)
      .addScaledVector(basis.right, 0.16).addScaledVector(basis.up, -0.12);
    this._cb('onShot', {
      weapon: w.id, origin: [from.x, from.y, from.z],
      tracers: [{ x: end.x, y: end.y, z: end.z, victimId: directId, head: false }],
      rocket: true, end: [end.x, end.y, end.z]
    });
    const self = this;
    this._spawnRocket(from, end, w, function (point) {
      self._onLocalRocketArrive(point, directId, w);
    });
  };

  E._onLocalRocketArrive = function (end, directId, w) {
    const r = w.splashRadius || 5.5;
    this._spawnExplosion(end, r, null, true);
    const boom = { x: S.round3(end.x), y: S.round3(end.y), z: S.round3(end.z), r: r, weapon: w.id };
    this._cb('onRocketBoom', boom);

    const hitId = this._newHitId();
    const claims = [];
    const ep = end;
    // Also damage nearby AR Drones with run-scaled rocket power!
    if (this.mode === 'ar' && root.KWAREnemies && root.KWAREnemies.enemies) {
      const runWave = root.KWAREnemies.wave || 1;
      const pwr = S.computeRunGunDamage ? S.computeRunGunDamage(w.id, runWave) : { dmg: w.dmg, splashDmg: w.splashDmg || 55 };
      const self = this;
      root.KWAREnemies.enemies.slice().forEach(function (enemy) {
        if (!enemy.alive) return;
        const d = Math.hypot(enemy.x - ep.x, enemy.y - ep.y, enemy.z - ep.z);
        if (directId === enemy.id || d <= r) {
          const hitDmg = (directId === enemy.id) ? pwr.dmg : Math.max(8, Math.round(pwr.splashDmg * (1 - d / (r + 0.01))));
          const res = enemy.applyDamage(hitDmg, false, 1.0);
          if (res.damage > 0) {
            self.showHitMarker(false, res.killed);
            if (root.KWHud && root.KWHud.showDamagePopup) root.KWHud.showDamagePopup(res.damage, false, res.killed);
            if (self.sound) self.sound.hit(false);
            if (res.killed && root.KWAREnemies.handleKilled) root.KWAREnemies.handleKilled(enemy, false);
          }
        }
      });
    }
    this.avatars.forEach(function (av) {
      if (!av.alive) return;
      if (directId && av.id === directId) {
        claims.push({ victimId: av.id, weapon: w.id, bodyHits: 1, headHits: 0, hitId: hitId });
        return;
      }
      const dy = 1.05 - clamp(ep.y, 0.2, 3.2);
      const dx = av.x - ep.x, dz = av.z - ep.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist <= r) {
        claims.push({ victimId: av.id, weapon: w.id, bodyHits: 0, headHits: 0, splashDist: S.round3(dist), hitId: hitId });
      }
    });
    if (claims.length) this._cb('onHitClaims', claims, { weapon: w.id, hitId: hitId, rocket: true, boom: boom });
  };

  /**
   * Applies a (already validated) hit claim to an avatar on this client.
   * Used in solo mode for every local claim against a bot, and internally for bot-vs-bot fights.
   * Returns { damage, killed, head, remaining }.
   */
  E.applyHitToAvatar = function (victimId, hit) {
    const av = this.avatars.get(victimId);
    if (!av || !av.alive || !hit) return { damage: 0, killed: false, head: false, remaining: av ? av.hp : 0 };
    const wid = S.WEAPON_MAP[hit.weapon] ? hit.weapon : S.DEFAULT_WEAPON;
    const dmg = S.computeHitDamage(wid, hit);
    const isSplash = hit.splashDist != null && !(Math.floor(Number(hit.bodyHits) || 0) > 0);
    const head = !isSplash && (Math.floor(Number(hit.headHits) || 0) > 0);
    if (dmg <= 0) return { damage: 0, killed: false, head: false, remaining: av.hp };
    av.hp = Math.max(0, av.hp - dmg);
    let killed = false;
    if (av.hp <= 0) {
      killed = true;
      if (av.isBot) this._killBot(av, this.time);
      else this._killAvatarRemote(av, this.time);
    } else {
      root.KWAvatars.refreshNameplate(av);
    }
    return { damage: dmg, killed: killed, head: head, remaining: av.hp };
  };
})(typeof self !== 'undefined' ? self : window);
