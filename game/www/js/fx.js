/*
 * Kuriniji War — combat helpers mixed into KwEngine.prototype:
 * collision, raycasting, tracers, impacts, rockets, explosions and respawn FX.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;
  const A = root.KWArena;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  const FX = {};

  // ------------------------------------------------------------------ collision
  FX._resolveCircle = function (pos, radius) {
    const cols = this.colliders;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const nx = clamp(pos.x, c.minX, c.maxX);
        const nz = clamp(pos.z, c.minZ, c.maxZ);
        let dx = pos.x - nx, dz = pos.z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          // Centre is inside the box: push out through the nearest face.
          const pl = pos.x - c.minX, pr = c.maxX - pos.x, pt = pos.z - c.minZ, pb = c.maxZ - pos.z;
          const m = Math.min(pl, pr, pt, pb);
          if (m === pl) pos.x = c.minX - radius;
          else if (m === pr) pos.x = c.maxX + radius;
          else if (m === pt) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
    pos.x = clamp(pos.x, -29.35, 29.35);
    pos.z = clamp(pos.z, -29.35, 29.35);
    return pos;
  };

  // ------------------------------------------------------------------ raycasting
  /** Combined ray vs. world + alive avatar hitboxes. Returns nearest hit description or null. */
  FX._castRay = function (origin, dir, far, includeAvatars) {
    const ray = this._ray;
    ray.set(origin, dir);
    ray.near = 0;
    ray.far = far || 100;
    // Skip invisible arena walls when playing live AR mode so they never block real shots!
    const useWorld = (this.mode !== 'ar' && !this.arTagMode);
    const wHits = useWorld ? ray.intersectObjects(this.worldMeshes, false) : [];
    let best = wHits.length ? wHits[0] : null;
    let avatarHit = null, part = null;
    if (includeAvatars !== false) {
      const list = [];
      this.avatars.forEach(function (av) {
        if (!av.alive) return;
        av.root.updateMatrixWorld(true);
        list.push(av.hitboxes[0], av.hitboxes[1]);
      });
      if (list.length) {
        const aHits = ray.intersectObjects(list, false);
        if (aHits.length && (!best || aHits[0].distance < best.distance)) {
          const h = aHits[0];
          avatarHit = h.object.userData.avatar;
          part = h.object.userData.part;
          best = h;
        }
      }
    }
    if (!best) return null;
    const normal = new THREE.Vector3(0, 1, 0);
    if (best.face) {
      normal.copy(best.face.normal).transformDirection(best.object.matrixWorld).normalize();
    }
    return {
      point: best.point.clone(), normal: normal, distance: best.distance,
      avatar: avatarHit, part: part, isAvatar: !!avatarHit
    };
  };

  /** World-only ray; returns nearest hit distance (Infinity when clear). */
  FX._rayWorldDist = function (origin, dir, far) {
    const ray = this._ray;
    ray.set(origin, dir);
    ray.near = 0;
    ray.far = far || 100;
    const hits = ray.intersectObjects(this.worldMeshes, false);
    return hits.length ? hits[0].distance : Infinity;
  };

  /** Ray vs. the local human capsule/head (used by solo bots). */
  FX._rayHitLocal = function (origin, dir, far) {
    const p = this.player;
    const jy = p.y || 0;
    const spheres = [
      { x: p.x, y: 1.66 + jy, z: p.z, r: 0.27, part: 'head' },
      { x: p.x, y: 1.32 + jy, z: p.z, r: 0.37, part: 'body' },
      { x: p.x, y: 0.98 + jy, z: p.z, r: 0.38, part: 'body' },
      { x: p.x, y: 0.64 + jy, z: p.z, r: 0.36, part: 'body' }
    ];
    let best = null;
    for (let i = 0; i < spheres.length; i++) {
      const s = spheres[i];
      const ox = origin.x - s.x, oy = origin.y - s.y, oz = origin.z - s.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const c = ox * ox + oy * oy + oz * oz - s.r * s.r;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0.05 || t > far) continue;
      if (!best || t < best.distance) {
        best = { distance: t, part: s.part, point: origin.clone().addScaledVector(dir, t) };
      }
    }
    return best;
  };

  // ------------------------------------------------------------------ effects core
  FX._addEffect = function (obj, life, updateFn, cleanupFn) {
    this.effectGroup.add(obj);
    this.effects.push({ obj: obj, life: life, age: 0, update: updateFn || null, cleanup: cleanupFn || null });
  };

  FX._updateEffects = function (dt) {
    const list = this.effects;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      e.age += dt;
      const t = Math.min(1, e.age / e.life);
      if (e.update) {
        try { e.update(e, t, dt); } catch (err) { /* visual only */ }
      }
      if (e.age >= e.life) {
        this.effectGroup.remove(e.obj);
        if (e.cleanup) { try { e.cleanup(e); } catch (err2) { /* ignore */ } }
        list.splice(i, 1);
      }
    }
  };

  FX._tracerMaterial = function (color) {
    let m = this._tracerMats[color];
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false
      });
      this._tracerMats[color] = m;
    }
    return m;
  };

  FX._spawnTracer = function (from, to, color, width, life) {
    if (!from || !to) return;
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.25) return;
    dir.multiplyScalar(1 / len);
    const quat = new THREE.Quaternion().setFromUnitVectors(this._upVec, dir);
    const mid = from.clone().addScaledVector(dir, len / 2);
    const w = width || 0.018;
    // Outer glowing colored envelope
    const outer = new THREE.Mesh(this._tracerGeo, this._tracerMaterial(color || '#ffb347'));
    outer.position.copy(mid);
    outer.quaternion.copy(quat);
    outer.scale.set(w * 1.45, len, w * 1.45);
    outer.frustumCulled = false;
    this._addEffect(outer, life || 0.085, null, null);
    // Razor-bright incandescent white core for realistic high-velocity tracer feel
    const core = new THREE.Mesh(this._tracerGeo, this._tracerMaterial('#fff8e8'));
    core.position.copy(mid);
    core.quaternion.copy(quat);
    core.scale.set(w * 0.45, len, w * 0.45);
    core.frustumCulled = false;
    this._addEffect(core, (life || 0.085) * 0.72, null, null);
  };

  /** Soft drifting muzzle smoke puff rising from the barrel after a shot. */
  FX._spawnMuzzleSmoke = function (origin, forward) {
    const mat = new THREE.SpriteMaterial({
      map: A.glowTexture(), color: 0xc2ccd8, transparent: true, opacity: 0.24,
      depthWrite: false, toneMapped: false
    });
    const sp = new THREE.Sprite(mat);
    const pos = origin.clone();
    sp.position.copy(pos);
    sp.scale.set(0.14, 0.14, 1);
    const vel = forward.clone().multiplyScalar(0.9).add(new THREE.Vector3(rnd(-0.18, 0.18), 0.72, rnd(-0.18, 0.18)));
    this._addEffect(sp, 0.36, function (e, t, dt) {
      pos.addScaledVector(vel, dt);
      sp.position.copy(pos);
      const s = lerp(0.14, 0.52, t);
      sp.scale.set(s, s, 1);
      mat.opacity = 0.24 * (1 - t);
    }, function () { mat.dispose(); });
  };

  /** Spinning ejecting brass shell casing flying off to the right side of the gun. */
  FX._spawnShellCasing = function (origin, right, up, forward) {
    const geo = new THREE.CylinderGeometry(0.006, 0.006, 0.028, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe3b854, metalness: 0.94, roughness: 0.22 });
    const shell = new THREE.Mesh(geo, mat);
    const pos = origin.clone();
    shell.position.copy(pos);
    const vel = right.clone().multiplyScalar(rnd(2.1, 3.0))
      .addScaledVector(up, rnd(1.3, 2.0))
      .addScaledVector(forward, rnd(-0.3, 0.4));
    const spin = new THREE.Vector3(rnd(14, 24), rnd(8, 18), rnd(14, 24));
    this._addEffect(shell, 0.55, function (e, t, dt) {
      vel.y -= 9.8 * dt;
      pos.addScaledVector(vel, dt);
      shell.position.copy(pos);
      shell.rotation.x += spin.x * dt;
      shell.rotation.y += spin.y * dt;
      shell.rotation.z += spin.z * dt;
    }, function () { geo.dispose(); mat.dispose(); });
  };

  FX._spawnImpact = function (point, normal, color, big) {
    const mat = new THREE.SpriteMaterial({
      map: A.glowTexture(), color: color || '#ffcf7a', transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(point);
    if (normal) sp.position.addScaledVector(normal, 0.04);
    const s0 = big ? 0.22 : 0.12, s1 = big ? 0.7 : 0.42;
    sp.scale.set(s0, s0, 1);
    const self = this;
    this._addEffect(sp, big ? 0.2 : 0.15, function (e, t) {
      const s = lerp(s0, s1, Math.sqrt(t));
      sp.scale.set(s, s, 1);
      mat.opacity = 0.95 * (1 - t);
    }, function () { mat.dispose(); });
    // a few sparks for avatar/world hits
    if (!big) return;
    for (let i = 0; i < 3; i++) {
      const pm = new THREE.SpriteMaterial({ map: A.glowTexture(), color: color || '#ffcf7a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const ps = new THREE.Sprite(pm);
      ps.scale.set(0.09, 0.09, 1);
      const start = point.clone();
      const vel = new THREE.Vector3(rnd(-2.2, 2.2), rnd(0.6, 2.6), rnd(-2.2, 2.2));
      ps.position.copy(start);
      const m = pm;
      this._addEffect(ps, 0.3, function (e, t, dt) {
        vel.y -= 7 * dt;
        start.addScaledVector(vel, dt);
        ps.position.copy(start);
        m.opacity = 0.9 * (1 - t);
      }, function () { m.dispose(); });
    }
  };

  FX._spawnExplosion = function (point, radius, color, withSound) {
    const center = point.clone();
    const glow = A.glowTexture();
    const outerMat = new THREE.SpriteMaterial({ map: glow, color: 0xffb347, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const outer = new THREE.Sprite(outerMat); outer.position.copy(center); outer.position.y += 0.25; outer.scale.set(1, 1, 1);
    const self = this;
    this._addEffect(outer, 0.55, function (e, t) {
      const s = lerp(1.0, radius * 2.5, Math.sqrt(t));
      outer.scale.set(s, s, 1);
      outerMat.opacity = Math.max(0, 1 - t) * 0.95;
    }, function () { outerMat.dispose(); });
    const innerMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff3d6, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const inner = new THREE.Sprite(innerMat); inner.position.copy(center); inner.position.y += 0.3; inner.scale.set(0.5, 0.5, 1);
    this._addEffect(inner, 0.28, function (e, t) {
      const s = lerp(0.8, radius * 1.15, t);
      inner.scale.set(s, s, 1);
      innerMat.opacity = Math.max(0, 1 - t);
    }, function () { innerMat.dispose(); });
    // ground shock ring
    const ringGeo = new THREE.RingGeometry(0.8, 1.0, 36);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, 0.07, center.z);
    this._addEffect(ring, 0.5, function (e, t) {
      const s = lerp(0.7, radius * 1.35, 1 - (1 - t) * (1 - t));
      ring.scale.set(s, s, 1);
      ringMat.opacity = 0.85 * (1 - t);
    }, function () { ringMat.dispose(); ringGeo.dispose(); });
    // sparks
    for (let i = 0; i < 12; i++) {
      const pm = new THREE.SpriteMaterial({ map: glow, color: i % 2 ? '#ffd27a' : '#ff9a4a', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const ps = new THREE.Sprite(pm);
      const sz = rnd(0.14, 0.3); ps.scale.set(sz, sz, 1);
      const pos = center.clone();
      const ang = Math.random() * Math.PI * 2, speed = rnd(2.5, radius * 2.2);
      const vel = new THREE.Vector3(Math.cos(ang) * speed, rnd(2.0, 6.5), Math.sin(ang) * speed);
      ps.position.copy(pos);
      const matRef = pm;
      this._addEffect(ps, rnd(0.45, 0.8), function (e, t, dt) {
        vel.y -= 10 * dt;
        pos.addScaledVector(vel, dt);
        if (pos.y < 0.05) { pos.y = 0.05; vel.y *= -0.3; vel.x *= 0.7; vel.z *= 0.7; }
        ps.position.copy(pos);
        matRef.opacity = Math.max(0, 1 - t);
      }, function () { matRef.dispose(); });
    }
    if (withSound !== false && this.sound) {
      const dist = Math.hypot(center.x - this.player.x, center.z - this.player.z);
      this.sound.explosion(dist);
      this.addShake(clamp(0.5 - dist * 0.022, 0.02, 0.5));
    }
  };

  FX.addShake = function (amount) {
    this.shake = Math.min(0.9, Math.max(this.shake || 0, amount));
  };

  FX.spawnRespawnFx = function (av) {
    const glow = A.glowTexture();
    const mat = new THREE.SpriteMaterial({ map: glow, color: av.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(av.x, 1.0, av.z); sp.scale.set(0.6, 1.4, 1);
    this._addEffect(sp, 0.55, function (e, t) {
      sp.scale.set(lerp(1.4, 0.3, t), lerp(0.3, 3.0, t), 1);
      mat.opacity = 0.9 * (1 - t);
    }, function () { mat.dispose(); });
  };

  // ------------------------------------------------------------------ rockets
  FX._spawnRocket = function (from, to, w, onArrive) {
    const group = new THREE.Group();
    const bodyMat = this._rocketBodyMat;
    const flameMat = this._rocketFlameMat;
    const body = new THREE.Mesh(this._rocketGeo, bodyMat);
    group.add(body);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: A.glowTexture(), color: (w && w.glow) || '#ffb347', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    flame.scale.set(0.65, 0.65, 1); flame.position.set(0, 0, -0.32);
    group.add(flame);
    const dir = new THREE.Vector3().subVectors(to, from);
    const dist = Math.max(0.5, dir.length());
    dir.multiplyScalar(1 / dist);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    group.position.copy(from);
    this.effectGroup.add(group);
    const speed = (w && w.rocketSpeed) || 36;
    this.rockets.push({ obj: group, from: from.clone(), to: to.clone(), dir: dir, dist: dist, distTravelled: 0, speed: speed, flameMat: flame.material, onArrive: onArrive || null });
  };

  FX._updateRockets = function (dt) {
    const list = this.rockets;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      r.distTravelled += r.speed * dt;
      if (r.distTravelled >= r.dist) {
        this.effectGroup.remove(r.obj);
        try { r.flameMat.dispose(); } catch (e) { /* ignore */ }
        list.splice(i, 1);
        if (typeof r.onArrive === 'function') {
          try { r.onArrive(r.to.clone()); } catch (err) { console.error('rocket onArrive', err); }
        }
        continue;
      }
      r.obj.position.copy(r.from).addScaledVector(r.dir, r.distTravelled);
      const wob = 0.85 + Math.sin(r.distTravelled * 30 + i) * 0.15;
      r.flameMat.opacity = wob;
      r.obj.children[1].scale.setScalar(0.55 + wob * 0.2);
    }
  };

  root.KWCombatFx = FX;
})(typeof self !== 'undefined' ? self : window);
