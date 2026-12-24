/*
 * Kuriniji War — online match setup, remote player avatars and network event visuals.
 * Mixed into KwEngine.prototype.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;
  const E = root.KwEngine.prototype;
  const AV = root.KWAvatars;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function damp(a, b, lambda, dt) { return a + (b - a) * (1 - Math.exp(-lambda * dt)); }
  function dampAngle(a, b, lambda, dt) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * (1 - Math.exp(-lambda * dt));
  }

  /** Start a networked match from the lobby lineup. */
  E._initOnline = function (opts) {
    opts = opts || {};
    this._clearAvatars();
    this._clearFx();
    // Preserve 'ar' mode when launching Online AR Tag Friends so rear-camera stays visible!
    if (!this.arTagMode) this.mode = 'online';
    this.botEnabled = false;
    this.selfId = opts.selfId;
    this.lineup = (opts.lineup || []).slice();
    let selfIdx = -1;
    for (let i = 0; i < this.lineup.length; i++) {
      if (this.lineup[i].id === this.selfId) { selfIdx = i; break; }
    }
    let selfP = selfIdx >= 0 ? this.lineup[selfIdx] : { name: opts.selfName || 'Operator', color: opts.selfColor || S.PLAYER_COLORS[0], weapon: opts.weapon };
    this.selfName = S.sanitizeName(selfP.name);
    this.selfColor = selfP.color || S.PLAYER_COLORS[0];
    this._resetLoadout(selfP.weapon || opts.weapon);
    const sp = this.arTagMode ? { x: 0, z: 0, yaw: 0 } : S.SPAWN_POINTS[((selfIdx < 0 ? 0 : selfIdx) % S.SPAWN_POINTS.length)];
    this.respawnLocal(sp);

    const tags = (S.assignOpticalTags ? S.assignOpticalTags(this.lineup) : {});
    let foeIdx = 0;
    for (let i = 0; i < this.lineup.length; i++) {
      const pl = this.lineup[i];
      if (!pl || pl.id === this.selfId) continue;
      let osp;
      if (this.arTagMode) {
        // Place opponents on a close, realistic AR combat ring around the camera (6m)
        const radius = this.lineup.length <= 2 ? 5.5 : 6.5;
        const foeTotal = Math.max(1, this.lineup.length - 1);
        const ang = (foeIdx / foeTotal) * Math.PI * 2;
        const ox = Math.sin(ang) * radius;
        const oz = -Math.cos(ang) * radius;
        osp = { x: ox, z: oz, yaw: S.lookYaw(-ox, -oz) };
        foeIdx++;
      } else {
        // CRITICAL FIX: use player's OWN deterministic lineup index `i` (never `foeIdx`!)
        // so friend #2 spawns at SPAWN_POINTS[1] on BOTH phones instead of on top of you!
        osp = S.SPAWN_POINTS[i % S.SPAWN_POINTS.length];
      }
      const tag = tags[pl.id];
      const displayName = (this.arTagMode && tag) ? (tag.code + ' ' + pl.name) : pl.name;
      const av = this._makeAvatar({ id: pl.id, name: displayName, color: pl.color, weapon: pl.weapon, isBot: false }, osp, this.time);
      av.hp = 100; av.alive = true; av._hpSeq = 0; av._gotFirstPose = false;
      av._arRingPos = this.arTagMode ? { x: osp.x, z: osp.z, yaw: osp.yaw } : null;
      AV.refreshNameplate(av, true);
    }
    this._cb('onWeaponChange', this.weapon);
  };

  E.addRemotePlayer = function (info, spawn) {
    if (!info || !info.id) return null;
    const existing = this.avatars.get(info.id);
    if (existing) return existing;
    const sp = spawn || S.SPAWN_POINTS[Math.floor(Math.random() * S.SPAWN_POINTS.length)];
    const av = this._makeAvatar({
      id: info.id, name: info.name, color: info.color, weapon: info.weapon, isBot: false
    }, {
      x: info.x != null ? info.x : sp.x, z: info.z != null ? info.z : sp.z,
      yaw: info.yaw != null ? info.yaw : sp.yaw
    }, this.time);
    av.hp = 100; av.alive = true;
    return av;
  };

  E.removeRemotePlayer = function (id) {
    const av = this.avatars.get(id);
    if (!av) return;
    this.scene.remove(av.root);
    AV.disposeAvatar(av);
    this.avatars.delete(id);
  };

  E._killAvatarRemote = function (av, now) {
    if (!av || !av.alive) return;
    av.alive = false; av.deadT = now; av.hp = 0;
    if (av.flash) av.flash.visible = false;
    AV.refreshNameplate(av);
  };

  E._reviveAvatar = function (av, now) {
    if (!av) return;
    av.alive = true; av.deadT = 0;
    av.body.rotation.x = 0; av.body.position.y = 0;
    av.hp = av.hp > 0 ? av.hp : 100;
    this.spawnRespawnFx(av);
    AV.refreshNameplate(av);
  };

  /** Apply a network pose (from MatchNet onPose). Interpolated by _updateAvatars. */
  E.setRemotePose = function (id, pose) {
    const av = this.avatars.get(id);
    if (!av || av.isBot || !pose) return;
    if (this.arTagMode && av._arRingPos) {
      // Keep opponent anchored on the close 6m AR combat ring (no 53m teleport off-screen!)
      av.tx = av._arRingPos.x; av.tz = av._arRingPos.z;
      av.tyaw = pose.yaw; av.tpitch = pose.pitch;
    } else {
      av.tx = pose.x; av.tz = pose.z; av.tyaw = pose.yaw; av.tpitch = pose.pitch;
      // Snap cleanly on big jumps (> 4m) instead of auto-walking across the map!
      if (!av._gotFirstPose || Math.abs(av.x - pose.x) > 4 || Math.abs(av.z - pose.z) > 4) {
        av._gotFirstPose = true;
        av.x = av.tx; av.z = av.tz; av._px = av.x; av._pz = av.z;
        av.yaw = av.tyaw;
      }
    }
    if (pose.n) {
      const nm = S.sanitizeName(pose.n);
      if (nm && nm !== av.name) av.name = nm;
    }
    if (pose.w && pose.w !== av.weapon && S.WEAPON_MAP[pose.w]) AV.setAvatarWeapon(av, pose.w);
    // MONOTONIC HP GUARD: ignore stale pose packets whose hpSeq is older than last confirmed hit_ack!
    const hasSeq = pose.seq != null && isFinite(Number(pose.seq)) && Number(pose.seq) >= 0;
    const incomingSeq = hasSeq ? Math.floor(Number(pose.seq)) : 0;
    if (hasSeq ? (incomingSeq >= (av._hpSeq || 0)) : ((av._hpSeq || 0) === 0)) {
      if (hasSeq) av._hpSeq = incomingSeq;
      av.hp = pose.hp;
      if (pose.a) {
        if (!av.alive) this._reviveAvatar(av, this.time);
      } else if (av.alive) {
        this._killAvatarRemote(av, this.time);
      }
    }
    AV.refreshNameplate(av);
  };

  E.remoteRespawn = function (id) {
    const av = this.avatars.get(id);
    if (!av || av.isBot) return;
    av.hp = 100;
    if (!av.alive) this._reviveAvatar(av, this.time);
    AV.refreshNameplate(av, true);
  };

  E.remoteDeath = function (victimId, payload) {
    const av = this.avatars.get(victimId);
    if (!av) return;
    av.hp = 0;
    this._killAvatarRemote(av, this.time);
  };

  E.remoteShot = function (fromId, payload) {
    const av = this.avatars.get(fromId);
    if (!av || !payload) return;
    const w = S.WEAPON_MAP[payload.w] || S.WEAPON_MAP.rifle;
    if (av.weapon !== w.id) AV.setAvatarWeapon(av, w.id);
    av.flashUntil = this.time + 75;
    if (av.flash) { av.flash.material.rotation = Math.random() * 6.28; av.flash.visible = true; }
    const dist = Math.hypot(av.x - this.player.x, av.z - this.player.z);
    if (this.sound) this.sound.shot(w.id, { dist: dist, vol: 0.85 });
    const fx = -Math.sin(av.yaw), fz = -Math.cos(av.yaw);
    const rx = Math.cos(av.yaw), rz = -Math.sin(av.yaw);
    const muzzle = new THREE.Vector3(av.x + rx * 0.24 + fx * 0.72, 1.34, av.z + rz * 0.24 + fz * 0.72);
    const hs = Array.isArray(payload.h) ? payload.h : [];
    const o = Array.isArray(payload.o) ? payload.o : null;

    if (payload.r) {
      let to = null;
      if (hs.length && hs[0] && isFinite(hs[0][0])) to = new THREE.Vector3(Number(hs[0][0]), Number(hs[0][1]), Number(hs[0][2]));
      else if (o) to = new THREE.Vector3(Number(o[0]) + fx * 30, Number(o[1]), Number(o[2]) + fz * 30);
      if (!to) return;
      const from = (o && isFinite(o[0]) && Math.hypot(o[0] - av.x, o[2] - av.z) < 3.0)
        ? new THREE.Vector3(Number(o[0]), Number(o[1]), Number(o[2])) : muzzle;
      const self = this;
      this._spawnRocket(from, to, w, function (point) {
        self._spawnImpact(point, null, w.glow, true);
      });
      return;
    }
    for (let i = 0; i < hs.length && i < 10; i++) {
      const h = hs[i];
      if (!h || !isFinite(h[0])) continue;
      const end = new THREE.Vector3(Number(h[0]), Number(h[1]), Number(h[2]));
      this._spawnTracer(muzzle, end, w.glow, 0.02, 0.075);
      if (!h[3]) this._spawnImpact(end, null, '#ffcf7a', false);
    }
  };

  E.remoteBoom = function (payload) {
    if (!payload) return;
    const p = new THREE.Vector3(
      clamp(Number(payload.x) || 0, -32, 32),
      clamp(Number(payload.y) || 0, 0, 8),
      clamp(Number(payload.z) || 0, -32, 32)
    );
    this._spawnExplosion(p, Number(payload.r) || 5.5, null, true);
  };

  /** Per-frame avatar animation + interpolation (both bots and remote players). */
  E._updateAvatars = function (dt, now) {
    const self = this;
    this.avatars.forEach(function (av) {
      const isRemote = !av.isBot;
      let spd = 0;
      if (isRemote) {
        const dx = av.tx - av.x, dz = av.tz - av.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 > 16) {
          av.x = av.tx; av.z = av.tz; av.yaw = av.tyaw;
        } else if (dist2 > 0.0025) { // deadzone (5 cm) stops idle micro-drift & fake walking!
          const k = 1 - Math.exp(-13 * dt);
          av.x += dx * k; av.z += dz * k;
        } else {
          av.x = av.tx; av.z = av.tz;
        }
        av.yaw = dampAngle(av.yaw, av.tyaw, 13, dt);
        av.pitch = damp(av.pitch, av.tpitch, 12, dt);
      }
      const movedX = av.x - av._px, movedZ = av.z - av._pz;
      spd = Math.hypot(movedX, movedZ) / Math.max(0.001, dt);
      av._px = av.x; av._pz = av.z;
      const isMoving = av.alive && spd > 0.35;
      av.moving = damp(av.moving, isMoving ? 1 : 0, 14, dt);
      if (isMoving) {
        av.movePhase += dt * (3.2 + Math.min(spd, 8) * 1.5);
      } else if (av.moving < 0.05) {
        av.moving = 0;
        av.movePhase = 0;
      }

      av.root.position.set(av.x, 0, av.z);
      av.root.rotation.y = av.yaw;
      if (av.alive) {
        av.body.rotation.x = damp(av.body.rotation.x, 0, 15, dt);
        if (av.moving > 0.02) {
          const sw = Math.sin(av.movePhase) * 0.55 * av.moving;
          av.legL.rotation.x = sw; av.legR.rotation.x = -sw;
          av.armL.rotation.x = -0.45 - sw * 0.35;
          av.armR.rotation.x = damp(av.armR.rotation.x, sw * 0.12 - av.pitch * 0.35, 12, dt);
          av.body.position.y = Math.abs(Math.sin(av.movePhase)) * 0.035 * av.moving;
        } else {
          // Stand completely still when remote friend isn't pressing movement!
          av.legL.rotation.x = 0; av.legR.rotation.x = 0;
          av.armL.rotation.x = -0.35;
          av.armR.rotation.x = damp(av.armR.rotation.x, -av.pitch * 0.35, 12, dt);
          av.body.position.y = 0;
        }
        av.head.rotation.x = clamp(-av.pitch * 0.45, -0.5, 0.5);
      } else {
        const k = clamp((now - av.deadT) / 340, 0, 1);
        const e = 1 - (1 - k) * (1 - k);
        av.body.rotation.x = -1.44 * e;
        av.body.position.y = 0.05 * e;
        av.legL.rotation.x = -0.14 * e; av.legR.rotation.x = 0.12 * e;
      }
      if (av.flash) av.flash.visible = av.alive && now < av.flashUntil;
      const cd = Math.hypot(av.x - self.player.x, av.z - self.player.z);
      av.nameSprite.visible = av.alive && cd < 54;
    });
  };
})(typeof self !== 'undefined' ? self : window);
