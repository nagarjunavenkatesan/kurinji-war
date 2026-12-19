/*
 * Kuriniji War — enemies-ar.js (Light Wars AR-Style Tactical Drones & Wave Bosses)
 *
 * Properly scaled 3D AR drones (3.5m - 8.5m inside your room) with Scout, Shield,
 * Bomber, and APEX MOTHERSHIP Boss variants, rotating energy rings, thruster glow,
 * flashbang stun reaction, fixed headshot multiplier, and 360° radar direction helper.
 */
(function (root) {
  'use strict';
  const THREE = root.THREE;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  const DRONE_NAMES = ['SCOUT', 'STRIKER', 'VORTEX', 'SHIELD', 'BOMBER', 'PHANTOM', 'SENTINEL', 'VIPER'];

  const DIFFICULTIES = {
    easy: {
      id: 'easy', label: 'EASY', color: '#22c55e',
      hpMult: 0.72, dmgMult: 0.55, fireMult: 1.45, speedMult: 0.72, hitChanceMult: 0.65, bonusCount: -1,
      desc: 'Lower armor & slower fire · Great for warming up'
    },
    medium: {
      id: 'medium', label: 'MEDIUM', color: '#ffb347',
      hpMult: 1.0, dmgMult: 1.0, fireMult: 1.0, speedMult: 1.0, hitChanceMult: 1.0, bonusCount: 0,
      desc: 'Balanced tactical waves & standard drone armor'
    },
    hard: {
      id: 'hard', label: 'HARD', color: '#ff4d5e',
      hpMult: 1.48, dmgMult: 1.5, fireMult: 0.70, speedMult: 1.38, hitChanceMult: 1.35, bonusCount: 2,
      desc: 'Heavy armor, fast strafing, extra drones & lethal hits'
    }
  };

  function makeTagTexture(name, color, isBoss) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 60;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 60);
    g.fillStyle = isBoss ? 'rgba(42, 8, 16, 0.88)' : 'rgba(8, 16, 36, 0.82)';
    g.beginPath();
    if (g.roundRect) g.roundRect(6, 6, 244, 48, 8); else g.rect(6, 6, 244, 48);
    g.fill();
    g.strokeStyle = color || '#4fd8ff';
    g.lineWidth = isBoss ? 3 : 2;
    g.stroke();
    g.fillStyle = color || '#4fd8ff';
    g.font = '700 ' + (isBoss ? '19px' : '18px') + ' Orbitron, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 128, 30);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function createTacticalDroneMesh(kind, colorHex) {
    const group = new THREE.Group();
    const isBoss = kind === 'boss';
    const isShield = kind === 'shield';
    const isBomber = kind === 'bomber';
    const s = isBoss ? 1.85 : isBomber ? 1.25 : 0.98;

    const matHull = new THREE.MeshStandardMaterial({ color: 0x3b465c, metalness: 0.85, roughness: 0.25 });
    const matTrim = new THREE.MeshStandardMaterial({ color: 0x8ea2c2, metalness: 0.90, roughness: 0.20 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x1b2436, metalness: 0.60, roughness: 0.42 });
    const matCore = new THREE.MeshStandardMaterial({
      color: colorHex, emissive: colorHex, emissiveIntensity: 1.4, metalness: 0.2, roughness: 0.2
    });
    const matGlow = new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false
    });

    // Armored spherical chassis (body hitbox)
    const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 18, 14), matHull);
    bodyMesh.scale.set(1.18, 0.72, 1.0);
    bodyMesh.name = 'body';
    group.add(bodyMesh);

    // Armored top/bottom plates
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * s, 0.42 * s, 0.14 * s, 12), matTrim);
    capTop.position.y = 0.24 * s;
    group.add(capTop);
    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.36 * s, 0.20 * s, 0.14 * s, 12), matDark);
    capBot.position.y = -0.22 * s;
    group.add(capBot);

    // Glowing front optic eye (CRITICAL HEADSHOT HITBOX!)
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18 * s, 16, 12), matCore);
    headMesh.position.set(0, 0.02 * s, 0.36 * s);
    headMesh.name = 'head';
    group.add(headMesh);

    const visorRing = new THREE.Mesh(new THREE.TorusGeometry(0.22 * s, 0.026 * s, 8, 20), matTrim);
    visorRing.position.set(0, 0.02 * s, 0.32 * s);
    group.add(visorRing);

    // Swept tactical wings + dual thruster nacelles
    const wingGeo = new THREE.BoxGeometry(1.38 * s, 0.08 * s, 0.38 * s);
    const wings = new THREE.Mesh(wingGeo, matDark);
    wings.position.set(0, 0, -0.06 * s);
    group.add(wings);

    [-0.68, 0.68].forEach(function (side) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * s, 0.13 * s, 0.44 * s, 12), matTrim);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * s, 0.0, 0.02 * s);
      group.add(pod);

      const coreTip = new THREE.Mesh(new THREE.SphereGeometry(0.085 * s, 10, 8), matCore);
      coreTip.position.set(side * s, 0, 0.24 * s);
      group.add(coreTip);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.08 * s, 0.34 * s, 10), matGlow);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(side * s, 0, -0.34 * s);
      group.add(flame);
    });

    // Gyroscopic rotating plasma ring
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.84 * s, 0.028 * s, 8, 28), matGlow);
    ringMesh.name = 'ring';
    group.add(ringMesh);

    if (isShield) {
      const shieldMat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false
      });
      const shieldPlate = new THREE.Mesh(new THREE.CircleGeometry(0.76 * s, 20), shieldMat);
      shieldPlate.position.set(0, 0, 0.56 * s);
      shieldPlate.name = 'shield';
      group.add(shieldPlate);
    }

    if (isBoss) {
      [-0.45, 0.45].forEach(function (side) {
        const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.9, 10), matDark);
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(side * s, -0.26 * s, 0.32 * s);
        group.add(cannon);
      });
    }

    return { group: group, headMesh: headMesh, bodyMesh: bodyMesh, ringMesh: ringMesh };
  }

  class AREnemy {
    constructor(id, name, kind, color, dist, angle, heightOffset, diff) {
      diff = diff || DIFFICULTIES.medium;
      this.id = id;
      this.name = name;
      this.kind = kind || 'scout';
      this.color = color;
      this.dist = dist || 5.5;
      this.angle = angle || 0;
      this.diff = diff;
      const baseHp = kind === 'boss' ? 420 : kind === 'bomber' ? 140 : kind === 'shield' ? 115 : 70;
      this.maxHp = Math.max(25, Math.round(baseHp * diff.hpMult));
      this.hp = this.maxHp;
      this.alive = true;
      this.blindUntil = 0;

      // Positioned directly in front/around the player's real camera height (~1.68m!)
      this.baseY = 1.68 + (heightOffset || 0);
      this.x = Math.sin(angle) * this.dist;
      this.z = -Math.cos(angle) * this.dist;
      this.y = this.baseY;
      this.targetY = this.baseY;

      this.lastShotAt = performance.now() + Math.round((900 + Math.random() * 1400) * diff.fireMult);
      const baseFire = kind === 'boss' ? 1750 : 2500 + Math.random() * 1600;
      this.fireInterval = Math.max(850, Math.round(baseFire * diff.fireMult));
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeTimer = 2.0 + Math.random() * 2.5;
      this.bobSeed = Math.random() * Math.PI * 2;

      const colorHex = parseInt(color.replace('#', '0x'), 16);
      const mesh = createTacticalDroneMesh(this.kind, colorHex);
      this.group = mesh.group;
      this.headMesh = mesh.headMesh;
      this.bodyMesh = mesh.bodyMesh;
      this.ringMesh = mesh.ringMesh;
      this.group.position.set(this.x, this.y, this.z);

      const isBoss = this.kind === 'boss';
      const tagMat = new THREE.SpriteMaterial({
        map: makeTagTexture(this.name, this.color, isBoss), transparent: true, depthWrite: false
      });
      this.tagSprite = new THREE.Sprite(tagMat);
      this.tagSprite.position.set(0, isBoss ? 1.55 : 0.85, 0);
      this.tagSprite.scale.set(isBoss ? 2.1 : 1.25, isBoss ? 0.50 : 0.30, 1);
      this.group.add(this.tagSprite);

      const hpCanvas = document.createElement('canvas');
      hpCanvas.width = 128; hpCanvas.height = 16;
      this.hpCtx = hpCanvas.getContext('2d');
      this.hpTex = new THREE.CanvasTexture(hpCanvas);
      const hpMat = new THREE.SpriteMaterial({ map: this.hpTex, transparent: true, depthWrite: false });
      this.hpSprite = new THREE.Sprite(hpMat);
      this.hpSprite.position.set(0, isBoss ? 1.25 : 0.65, 0);
      this.hpSprite.scale.set(isBoss ? 1.85 : 0.96, 0.11, 1);
      this.group.add(this.hpSprite);
      this.updateHpBar();
    }

    updateHpBar() {
      const g = this.hpCtx;
      if (!g) return;
      g.clearRect(0, 0, 128, 16);
      g.fillStyle = 'rgba(0, 0, 0, 0.72)';
      g.fillRect(0, 0, 128, 16);
      const pct = clamp(this.hp / this.maxHp, 0, 1);
      g.fillStyle = pct > 0.5 ? '#4fd8ff' : pct > 0.25 ? '#ffb347' : '#ff4d5e';
      g.fillRect(2, 2, Math.floor(124 * pct), 12);
      this.hpTex.needsUpdate = true;
    }

    blind(ms) {
      this.blindUntil = Math.max(this.blindUntil, performance.now() + ms);
    }

    update(dt, now, playerPos, engine) {
      if (!this.alive) return;

      // Stunned by Flash Bang!
      if (now < this.blindUntil) {
        this.group.rotation.y += dt * 7.5;
        if (this.ringMesh) this.ringMesh.rotation.z += dt * 9.0;
        return;
      }

      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeTimer = 2.0 + Math.random() * 2.6;
        this.strafeDir = -this.strafeDir;
        this.targetY = 1.68 + (Math.random() - 0.35) * 1.15;
      }

      const speed = (this.kind === 'boss' ? 0.20 : 0.34) * (this.diff ? this.diff.speedMult : 1.0);
      this.angle += this.strafeDir * dt * speed;
      const px = playerPos ? playerPos.x : 0;
      const pz = playerPos ? playerPos.z : 0;
      const tx = px + Math.sin(this.angle) * this.dist;
      const tz = pz - Math.cos(this.angle) * this.dist;

      this.x = lerp(this.x, tx, clamp(dt * 3.0, 0, 1));
      this.z = lerp(this.z, tz, clamp(dt * 3.0, 0, 1));
      this.y = lerp(this.y, this.targetY + Math.sin(now * 0.0028 + this.bobSeed) * 0.22, clamp(dt * 2.4, 0, 1));

      this.group.position.set(this.x, this.y, this.z);
      this.group.lookAt(px, 1.62, pz);

      if (this.ringMesh) {
        this.ringMesh.rotation.z += dt * 2.2;
        this.ringMesh.rotation.x += dt * 0.9;
      }

      if (now >= this.lastShotAt && engine && engine.player && engine.player.alive) {
        this.lastShotAt = now + this.fireInterval;
        this.shootAtPlayer(engine);
      }
    }

    shootAtPlayer(engine) {
      const fromPos = new THREE.Vector3(this.x, this.y, this.z);
      const toPos = new THREE.Vector3(engine.player.x, 1.62 + engine.player.y, engine.player.z);
      if (engine.spawnLaserTracer) engine.spawnLaserTracer(fromPos, toPos, this.color);

      const diff = this.diff || DIFFICULTIES.medium;
      const hitChance = Math.min(0.85, (this.kind === 'boss' ? 0.50 : 0.26) * diff.hitChanceMult);
      if (Math.random() < hitChance) {
        const dmg = Math.max(2, Math.round((this.kind === 'boss' ? 14 : 7) * diff.dmgMult));
        engine._cb('onLocalDamage', { by: this.id, byName: this.name, amount: dmg, head: false, weapon: 'AR Pulse (' + diff.label + ')' });
      }
    }

    applyDamage(dmg, isHead, headMult) {
      if (!this.alive) return { damage: 0, killed: false, head: false };
      const mult = isHead ? (headMult || 1.6) : 1.0;
      const actualDmg = Math.max(1, Math.round(dmg * mult));
      this.hp = clamp(this.hp - actualDmg, 0, this.maxHp);
      this.updateHpBar();

      const killed = this.hp <= 0;
      if (killed) {
        this.alive = false;
        this.group.visible = false;
      }
      return { damage: actualDmg, killed: killed, head: isHead };
    }
  }

  class AREnemyManager {
    constructor() {
      this.enemies = [];
      this.scene = null;
      this.engine = null;
      this.wave = 1;
      this.difficultyId = 'medium';
      this._wavePending = false;
      this.onEnemyKilled = null;
      this.onWaveChanged = null;
    }

    setDifficulty(level) {
      const id = String(level || 'medium').toLowerCase();
      this.difficultyId = DIFFICULTIES[id] ? id : 'medium';
      return DIFFICULTIES[this.difficultyId];
    }

    getDifficulty() {
      return DIFFICULTIES[this.difficultyId] || DIFFICULTIES.medium;
    }

    init(scene, engine) {
      this.scene = scene;
      this.engine = engine;
      this.wave = 1;
      this._wavePending = false;
      this.reset();
    }

    reset() {
      if (this.scene && this.enemies) {
        this.enemies.forEach((e) => { if (e.group) this.scene.remove(e.group); });
      }
      this.enemies = [];
    }

    spawnWave(waveNum) {
      this.reset();
      this.wave = waveNum || this.wave || 1;
      this._wavePending = false;
      const diff = this.getDifficulty();
      const isBossWave = (this.wave % 3 === 0);
      const rawCount = isBossWave ? (2 + Math.max(0, diff.bonusCount)) : (2 + this.wave + diff.bonusCount);
      const count = clamp(rawCount, 2, 8);

      // Start wave right in front of the player's current camera angle so they see enemies immediately!
      const baseYaw = (this.engine && this.engine.player) ? -this.engine.player.yaw : 0;

      if (isBossWave) {
        const boss = new AREnemy('boss-' + this.wave, 'APEX BOSS', 'boss', '#ff3b5c', 7.2, baseYaw, 0.45, diff);
        this.enemies.push(boss);
        if (this.scene) this.scene.add(boss.group);
      }

      for (let i = 0; i < count; i++) {
        const spread = isBossWave ? ((i - (count - 1) / 2) * 0.72) : ((i - (count - 1) / 2) * 0.56);
        const angle = baseYaw + spread;
        const dist = 4.2 + (i % 3) * 1.45;
        const heightOff = ((i % 3) - 1) * 0.42;
        const kind = (this.wave >= 2 && i % 3 === 1) ? 'shield' : (this.wave >= 2 && i % 4 === 2 ? 'bomber' : 'scout');
        const color = kind === 'shield' ? '#4fd8ff' : kind === 'bomber' ? '#ff8a4c' : '#ffb347';
        const nm = DRONE_NAMES[(i + this.wave) % DRONE_NAMES.length];
        const enemy = new AREnemy('drone-' + this.wave + '-' + i, nm, kind, color, dist, angle, heightOff, diff);
        this.enemies.push(enemy);
        if (this.scene) this.scene.add(enemy.group);
      }

      if (typeof this.onWaveChanged === 'function') this.onWaveChanged(this.wave, isBossWave, diff);
    }

    handleKilled(enemy, isHead) {
      if (typeof this.onEnemyKilled === 'function') this.onEnemyKilled(enemy, isHead);
      const aliveLeft = this.enemies.filter((e) => e.alive).length;
      if (aliveLeft === 0 && !this._wavePending) {
        this._wavePending = true;
        const nextWave = this.wave + 1;
        setTimeout(() => {
          if (this.engine && this.engine.mode === 'ar' && this.engine.live) {
            this.spawnWave(nextWave);
          }
        }, 1800);
      }
    }

    flashAll(durationMs) {
      this.enemies.forEach((e) => { if (e.alive) e.blind(durationMs); });
    }

    update(dt, now, playerPos) {
      this.enemies.forEach((e) => { if (e.alive) e.update(dt, now, playerPos, this.engine); });
    }

    checkRaycast(raycaster) {
      if (!raycaster || !this.enemies.length) return null;
      const targets = [];
      this.enemies.forEach((e) => {
        if (e.alive && e.group.visible) {
          e.group.updateMatrixWorld(true);
          e.group.traverse((obj) => {
            if (obj.isMesh && obj.name !== 'shield') {
              obj.userData.enemyId = e.id;
              targets.push(obj);
            }
          });
        }
      });
      const intersects = raycaster.intersectObjects(targets, false);
      if (intersects.length > 0) {
        const hit = intersects[0];
        const enemy = this.enemies.find((e) => e.id === hit.object.userData.enemyId);
        if (enemy && enemy.alive) {
          return { enemy: enemy, isHead: hit.object.name === 'head', point: hit.point };
        }
      }
      return null;
    }

    getOffscreenDirs(playerYaw, playerPos) {
      let left = false, right = false;
      const px = playerPos ? playerPos.x : 0;
      const pz = playerPos ? playerPos.z : 0;
      this.enemies.forEach((e) => {
        if (!e.alive) return;
        const angTo = Math.atan2(e.x - px, -(e.z - pz));
        let rel = angTo - (-playerYaw);
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        if (rel < -0.58) left = true;
        if (rel > 0.58) right = true;
      });
      return { left: left, right: right };
    }
  }

  const mgr = new AREnemyManager();
  mgr.DIFFICULTIES = DIFFICULTIES;
  root.KWAREnemies = mgr;
})(typeof self !== 'undefined' ? self : window);
