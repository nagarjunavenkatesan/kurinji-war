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

  // Shared procedural textures for realistic matte carbon-fiber & titanium drone armor
  let _droneTexCarbon = null, _droneTexMetal = null, _droneTexRotorBlur = null;
  function getDroneTextures() {
    if (_droneTexCarbon) return { carbon: _droneTexCarbon, metal: _droneTexMetal, blur: _droneTexRotorBlur };
    // 1. Woven carbon fiber
    const cc = document.createElement('canvas'); cc.width = 64; cc.height = 64;
    const cg = cc.getContext('2d');
    cg.fillStyle = '#1b2029'; cg.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      for (let x = 0; x < 64; x += 8) {
        cg.fillStyle = ((x + y) / 8) % 2 === 0 ? '#2b3442' : '#141920';
        cg.fillRect(x, y, 8, 8);
        cg.fillStyle = 'rgba(255,255,255,0.06)';
        cg.fillRect(x, y, 4, 4);
      }
    }
    _droneTexCarbon = new THREE.CanvasTexture(cc);
    _droneTexCarbon.wrapS = _droneTexCarbon.wrapT = THREE.RepeatWrapping;
    _droneTexCarbon.repeat.set(2, 2);
    _droneTexCarbon.colorSpace = THREE.SRGBColorSpace;

    // 2. Brushed tactical titanium with panel seam & rivets
    const mc = document.createElement('canvas'); mc.width = 128; mc.height = 128;
    const mg = mc.getContext('2d');
    mg.fillStyle = '#3d4756'; mg.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y++) {
      mg.fillStyle = '#cbd6e6';
      mg.globalAlpha = 0.02 + Math.random() * 0.06;
      mg.fillRect(0, y, 128, 1);
    }
    mg.globalAlpha = 0.35; mg.strokeStyle = '#14181f'; mg.lineWidth = 2;
    mg.strokeRect(4, 4, 120, 120);
    mg.beginPath(); mg.moveTo(0, 64); mg.lineTo(128, 64); mg.stroke();
    mg.fillStyle = '#8d9bb0';
    [[12, 12], [116, 12], [12, 116], [116, 116], [12, 58], [116, 58]].forEach(function (pt) {
      mg.beginPath(); mg.arc(pt[0], pt[1], 2.2, 0, Math.PI * 2); mg.fill();
    });
    _droneTexMetal = new THREE.CanvasTexture(mc);
    _droneTexMetal.colorSpace = THREE.SRGBColorSpace;

    // 3. Radial motion-blur disc for high-RPM spinning propellers
    const rc = document.createElement('canvas'); rc.width = 128; rc.height = 128;
    const rg = rc.getContext('2d');
    const grad = rg.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(200,225,255,0.45)');
    grad.addColorStop(0.25, 'rgba(180,210,245,0.16)');
    grad.addColorStop(0.82, 'rgba(160,200,240,0.22)');
    grad.addColorStop(0.95, 'rgba(120,175,235,0.08)');
    grad.addColorStop(1.0, 'rgba(120,175,235,0)');
    rg.fillStyle = grad;
    rg.beginPath(); rg.arc(64, 64, 62, 0, Math.PI * 2); rg.fill();
    rg.strokeStyle = 'rgba(220,240,255,0.28)'; rg.lineWidth = 3;
    rg.beginPath(); rg.arc(64, 64, 52, 0.2, 1.3); rg.stroke();
    rg.beginPath(); rg.arc(64, 64, 52, Math.PI + 0.2, Math.PI + 1.3); rg.stroke();
    _droneTexRotorBlur = new THREE.CanvasTexture(rc);
    _droneTexRotorBlur.colorSpace = THREE.SRGBColorSpace;

    return { carbon: _droneTexCarbon, metal: _droneTexMetal, blur: _droneTexRotorBlur };
  }

  function createTacticalDroneMesh(kind, colorHex) {
    const group = new THREE.Group();
    const bodyPivot = new THREE.Group(); // tilts/banks naturally with flight motion!
    group.add(bodyPivot);

    const isBoss = kind === 'boss';
    const isShield = kind === 'shield';
    const isBomber = kind === 'bomber';
    const s = isBoss ? 1.52 : isBomber ? 1.18 : 1.0;

    const tex = getDroneTextures();
    const matCarbon = new THREE.MeshStandardMaterial({ map: tex.carbon, bumpMap: tex.carbon, bumpScale: 0.008, metalness: 0.48, roughness: 0.36 });
    const matHull   = new THREE.MeshStandardMaterial({ map: tex.metal,  bumpMap: tex.metal,  bumpScale: 0.006, metalness: 0.82, roughness: 0.26 });
    const matSteel  = new THREE.MeshStandardMaterial({ color: 0xbac6d6, metalness: 0.94, roughness: 0.18 });
    const matDark   = new THREE.MeshStandardMaterial({ color: 0x151922, metalness: 0.55, roughness: 0.48 });
    const matCopper = new THREE.MeshStandardMaterial({ color: 0xd99b52, metalness: 0.90, roughness: 0.24 });
    const matCore   = new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 1.55, metalness: 0.18, roughness: 0.16 });
    const matLedR   = new THREE.MeshBasicMaterial({ color: 0xff2f44 });
    const matLedG   = new THREE.MeshBasicMaterial({ color: 0x22ff7a });
    const matLedW   = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const matBlur   = new THREE.MeshBasicMaterial({ map: tex.blur, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
    const matGlow   = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });

    // 1. Sculpted beveled main fuselage (low-profile stealth hex chassis — BODY HITBOX)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-0.24 * s, -0.34 * s);
    hullShape.lineTo( 0.24 * s, -0.34 * s);
    hullShape.lineTo( 0.36 * s, -0.10 * s);
    hullShape.lineTo( 0.26 * s,  0.34 * s);
    hullShape.lineTo(-0.26 * s,  0.34 * s);
    hullShape.lineTo(-0.36 * s, -0.10 * s);
    hullShape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.17 * s, bevelEnabled: true, bevelThickness: 0.032 * s, bevelSize: 0.028 * s, bevelSegments: 2
    });
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.translate(0, 0.085 * s, 0);
    const bodyMesh = new THREE.Mesh(hullGeo, matHull);
    bodyMesh.name = 'body';
    bodyPivot.add(bodyMesh);

    // Upper carbon avionics canopy + cooling louvers + GPS dome + twin rear antennas
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.36 * s, 0.075 * s, 0.44 * s), matCarbon);
    canopy.position.set(0, 0.135 * s, -0.02 * s);
    bodyPivot.add(canopy);
    for (let i = 0; i < 3; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.28 * s, 0.015 * s, 0.03 * s), matDark);
      vent.position.set(0, 0.175 * s, (-0.12 + i * 0.07) * s);
      bodyPivot.add(vent);
    }
    const gps = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * s, 0.068 * s, 0.035 * s, 14), matDark);
    gps.position.set(0, 0.19 * s, 0.11 * s);
    bodyPivot.add(gps);
    const gpsLed = new THREE.Mesh(new THREE.SphereGeometry(0.018 * s, 8, 6), matCore);
    gpsLed.position.set(0, 0.212 * s, 0.11 * s);
    bodyPivot.add(gpsLed);

    // Twin swept rear telemetry antennas
    [-0.12, 0.12].forEach(function (sx) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.009 * s, 0.013 * s, 0.26 * s, 6), matDark);
      ant.position.set(sx * s, 0.22 * s, -0.26 * s);
      ant.rotation.x = -0.38;
      bodyPivot.add(ant);
    });

    // Under-belly LiPo battery pack + cooling fins + dual landing skids
    const batt = new THREE.Mesh(new THREE.BoxGeometry(0.26 * s, 0.10 * s, 0.36 * s), matDark);
    batt.position.set(0, -0.145 * s, -0.04 * s);
    bodyPivot.add(batt);
    const battBand = new THREE.Mesh(new THREE.BoxGeometry(0.275 * s, 0.025 * s, 0.10 * s), matCore);
    battBand.position.set(0, -0.145 * s, -0.04 * s);
    bodyPivot.add(battBand);

    [-0.23, 0.23].forEach(function (side) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.016 * s, 0.016 * s, 0.56 * s, 8), matCarbon);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(side * s, -0.30 * s, -0.02 * s);
      bodyPivot.add(skid);
      [-0.14, 0.14].forEach(function (sz) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * s, 0.014 * s, 0.22 * s, 6), matDark);
        leg.position.set(side * s * 0.88, -0.20 * s, sz * s);
        leg.rotation.z = side > 0 ? 0.22 : -0.22;
        bodyPivot.add(leg);
      });
    });

    // 2. Realistic 2-axis front Camera Gimbal & Coated Optical Lens (CRITICAL HEADSHOT HITBOX!)
    const gimbalBase = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 0.04 * s, 0.14 * s), matDark);
    gimbalBase.position.set(0, -0.02 * s, 0.32 * s);
    bodyPivot.add(gimbalBase);
    [-0.10, 0.10].forEach(function (sx) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.026 * s, 0.14 * s, 0.045 * s), matSteel);
      arm.position.set(sx * s, -0.06 * s, 0.35 * s);
      bodyPivot.add(arm);
    });
    const headMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.115 * s, 0.125 * s, 0.16 * s, 18), matDark);
    headMesh.rotation.x = Math.PI / 2;
    headMesh.position.set(0, -0.065 * s, 0.36 * s);
    headMesh.name = 'head';
    bodyPivot.add(headMesh);
    // Glowing tactical optical lens + copper aperture ring
    const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.092 * s, 0.016 * s, 8, 22), matCopper);
    lensRing.position.set(0, -0.065 * s, 0.44 * s);
    bodyPivot.add(lensRing);
    const optic = new THREE.Mesh(new THREE.SphereGeometry(0.082 * s, 14, 10), matCore);
    optic.scale.set(1, 1, 0.45);
    optic.position.set(0, -0.065 * s, 0.425 * s);
    bodyPivot.add(optic);

    // 3. Quadcopter / Hex-rotor swept arms, brushed motor bells, shrouds & spinning dual-blade rotors!
    const rotors = [];
    const armConfigs = isBoss
      ? [
          { x: -0.78, z:  0.46, r: 0.34 }, { x:  0.78, z:  0.46, r: 0.34 },
          { x: -0.98, z:  0.00, r: 0.36 }, { x:  0.98, z:  0.00, r: 0.36 },
          { x: -0.78, z: -0.46, r: 0.34 }, { x:  0.78, z: -0.46, r: 0.34 }
        ]
      : [
          { x: -0.62, z:  0.44, r: 0.29 }, { x:  0.62, z:  0.44, r: 0.29 },
          { x: -0.62, z: -0.44, r: 0.29 }, { x:  0.62, z: -0.44, r: 0.29 }
        ];

    const strobeLeds = [];
    armConfigs.forEach(function (cfg, idx) {
      const mx = cfg.x * s, mz = cfg.z * s, rr = cfg.r * s;
      // Diagonal carbon boom arm from fuselage corner to motor pod
      const ang = Math.atan2(mx, mz);
      const len = Math.hypot(mx, mz);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.072 * s, 0.044 * s, len), matCarbon);
      arm.position.set(mx * 0.5, 0.03 * s, mz * 0.5);
      arm.rotation.y = ang;
      bodyPivot.add(arm);

      // Brushed aluminum brushless motor bell + copper stator ring
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.072 * s, 0.082 * s, 0.11 * s, 14), matSteel);
      bell.position.set(mx, 0.06 * s, mz);
      bodyPivot.add(bell);
      const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.064 * s, 0.064 * s, 0.045 * s, 12), matCopper);
      stator.position.set(mx, 0.06 * s, mz);
      bodyPivot.add(stator);

      // Protective carbon rotor shroud ring + radial struts (realistic tactical cinewhoop/military duct!)
      const duct = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.022 * s, 8, 26), matDark);
      duct.rotation.x = Math.PI / 2;
      duct.position.set(mx, 0.115 * s, mz);
      bodyPivot.add(duct);
      const ductTrim = new THREE.Mesh(new THREE.TorusGeometry(rr * 1.01, 0.008 * s, 6, 26), matGlow);
      ductTrim.rotation.x = Math.PI / 2;
      ductTrim.position.set(mx, 0.115 * s, mz);
      bodyPivot.add(ductTrim);

      // Spinning propeller assembly + translucent motion-blur wash disc
      const propGrp = new THREE.Group();
      propGrp.position.set(mx, 0.132 * s, mz);
      const bladeGeo = new THREE.BoxGeometry(rr * 1.88, 0.009 * s, 0.048 * s);
      const blade1 = new THREE.Mesh(bladeGeo, matDark);
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.048 * s, 0.009 * s, rr * 1.88), matDark);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.028 * s, 0.036 * s, 0.032 * s, 10), matSteel);
      propGrp.add(blade1, blade2, cap);
      const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(rr * 0.96, 20), matBlur);
      blurDisc.rotation.x = -Math.PI / 2;
      blurDisc.position.y = 0.004 * s;
      propGrp.add(blurDisc);
      bodyPivot.add(propGrp);
      rotors.push({ grp: propGrp, dir: (idx % 2 === 0 ? 1 : -1) });

      // Realistic aviation navigation LED under each motor pod (Red=port, Green=starboard)
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.026 * s, 8, 6), cfg.x < 0 ? matLedR : matLedG);
      led.position.set(mx, -0.008 * s, mz);
      bodyPivot.add(led);
      strobeLeds.push(led);
    });

    // Rear pulsing white anti-collision strobe
    const rearStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.032 * s, 8, 6), matLedW);
    rearStrobe.position.set(0, 0.06 * s, -0.37 * s);
    bodyPivot.add(rearStrobe);
    strobeLeds.push(rearStrobe);

    // 4. Variant payloads (Shield projector, Bomber ordnance pods, Boss twin autocannons)
    if (isShield) {
      const shieldMat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false
      });
      const shieldPlate = new THREE.Mesh(new THREE.CircleGeometry(0.68 * s, 20), shieldMat);
      shieldPlate.position.set(0, 0.02 * s, 0.56 * s);
      shieldPlate.name = 'shield';
      bodyPivot.add(shieldPlate);
      const shieldRim = new THREE.Mesh(new THREE.TorusGeometry(0.68 * s, 0.018 * s, 6, 24), matGlow);
      shieldRim.position.copy(shieldPlate.position);
      shieldRim.name = 'shield';
      bodyPivot.add(shieldRim);
    }

    if (isBomber) {
      [-0.24, 0.24].forEach(function (sx) {
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * s, 0.062 * s, 0.34 * s, 12), matDark);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(sx * s, -0.18 * s, 0.04 * s);
        bodyPivot.add(pod);
        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.062 * s, 10, 8), matCore);
        nose.position.set(sx * s, -0.18 * s, 0.21 * s);
        bodyPivot.add(nose);
      });
    }

    if (isBoss) {
      [-0.38, 0.38].forEach(function (side) {
        const mount = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.12 * s, 0.34 * s), matCarbon);
        mount.position.set(side * s, -0.18 * s, 0.22 * s);
        bodyPivot.add(mount);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036 * s, 0.042 * s, 0.56 * s, 10), matSteel);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(side * s, -0.18 * s, 0.54 * s);
        bodyPivot.add(barrel);
        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.052 * s, 0.046 * s, 0.09 * s, 10), matCopper);
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.set(side * s, -0.18 * s, 0.81 * s);
        bodyPivot.add(muzzle);
      });
    }

    return { group: group, bodyPivot: bodyPivot, headMesh: headMesh, bodyMesh: bodyMesh, rotors: rotors, strobeLeds: strobeLeds, rearStrobe: rearStrobe };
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
      this.bodyPivot = mesh.bodyPivot;
      this.headMesh = mesh.headMesh;
      this.bodyMesh = mesh.bodyMesh;
      this.rotors = mesh.rotors || [];
      this.rearStrobe = mesh.rearStrobe || null;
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

      // High-RPM counter-rotating quadcopter/hex-rotor propellers!
      const rotorSpeed = (now < this.blindUntil) ? 14 : 38;
      if (this.rotors) {
        for (let i = 0; i < this.rotors.length; i++) {
          this.rotors[i].grp.rotation.y += this.rotors[i].dir * dt * rotorSpeed;
        }
      }
      if (this.rearStrobe) {
        this.rearStrobe.visible = ((Math.floor(now / 140) % 4) === 0);
      }

      // Stunned by Flash Bang — loses stabilization and spins out!
      if (now < this.blindUntil) {
        this.group.rotation.y += dt * 7.5;
        if (this.bodyPivot) {
          this.bodyPivot.rotation.z = Math.sin(now * 0.025) * 0.35;
          this.bodyPivot.rotation.x = Math.cos(now * 0.022) * 0.25;
        }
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

      // Realistic quadcopter roll banking into strafe + gentle hover pitch!
      if (this.bodyPivot) {
        const targetRoll = -this.strafeDir * (this.kind === 'boss' ? 0.12 : 0.22);
        const targetPitch = 0.08 + Math.sin(now * 0.0032 + this.bobSeed) * 0.04;
        this.bodyPivot.rotation.z = lerp(this.bodyPivot.rotation.z, targetRoll, clamp(dt * 4.5, 0, 1));
        this.bodyPivot.rotation.x = lerp(this.bodyPivot.rotation.x, targetPitch, clamp(dt * 4.0, 0, 1));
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
