/*
 * Kuriniji War — arena, procedural textures and first-person weapon models.
 * Exposes window.KWArena: pure Three.js construction helpers used by game.js.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;

  const ARENA_HALF = 30;

  // ------------------------------------------------------------------ small helpers
  function canvasTex(w, h, draw, opts) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (opts && opts.repeat) {
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(opts.repeat[0], opts.repeat[1]);
    }
    return t;
  }

  function std(color, opts) {
    return new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.6, metalness: 0.3 }, opts || {}));
  }
  function glowMat(color, opacity) {
    return new THREE.MeshBasicMaterial({
      color: color, transparent: true, opacity: opacity == null ? 0.9 : opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    });
  }
  function bx(g, w, h, d, m, x, y, z, rx, ry, rz) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (rx) mesh.rotation.x = rx;
    if (ry) mesh.rotation.y = ry;
    if (rz) mesh.rotation.z = rz;
    g.add(mesh);
    return mesh;
  }
  function cyl(g, rt, rb, len, m, x, y, z, axis, seg) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg || 14), m);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    else if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    g.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------------ shared textures
  let _glowTex = null;
  function glowTexture() {
    if (_glowTex) return _glowTex;
    _glowTex = canvasTex(128, 128, function (g, w, h) {
      const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.25, 'rgba(255,255,255,0.85)');
      gr.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    });
    return _glowTex;
  }

  function skyTexture() {
    return canvasTex(16, 256, function (g, w, h) {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#0b1019');
      gr.addColorStop(0.45, '#1a1e2a');
      gr.addColorStop(0.72, '#3a2d27');
      gr.addColorStop(1, '#18120f');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
  }

  function floorTexture() {
    return canvasTex(512, 512, function (g, w, h) {
      g.fillStyle = '#2b2723'; g.fillRect(0, 0, w, h);
      // concrete mottling
      for (let i = 0; i < 900; i++) {
        const x = Math.random() * w, y = Math.random() * h, s = 1 + Math.random() * 5;
        g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,' + (0.04 + Math.random() * 0.08) + ')' : 'rgba(160,130,100,' + (0.03 + Math.random() * 0.05) + ')';
        g.fillRect(x, y, s, s);
      }
      // large slabs
      g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 3;
      for (let i = 0; i <= 4; i++) {
        g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, h); g.stroke();
        g.beginPath(); g.moveTo(0, i * 128); g.lineTo(w, i * 128); g.stroke();
      }
      g.strokeStyle = 'rgba(255,190,110,0.10)'; g.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        g.beginPath(); g.moveTo(i * 128 + 2, 0); g.lineTo(i * 128 + 2, h); g.stroke();
        g.beginPath(); g.moveTo(0, i * 128 + 2); g.lineTo(w, i * 128 + 2); g.stroke();
      }
      // hazard chevrons in slab corners
      g.fillStyle = 'rgba(255,179,71,0.20)';
      for (let k = 0; k < 4; k++) {
        const cx = (k % 2) * 256 + 128, cy = Math.floor(k / 2) * 256 + 128;
        g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4);
        g.fillRect(-46, -8, 40, 16); g.fillRect(6, -8, 40, 16);
        g.restore();
      }
    }, { repeat: [14, 14] });
  }

  function metalTexture(base, hi, lo, label) {
    return canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      // corrugated ribs
      for (let x = 0; x < w; x += 16) {
        const gr = g.createLinearGradient(x, 0, x + 16, 0);
        gr.addColorStop(0, lo); gr.addColorStop(0.45, hi); gr.addColorStop(0.6, base); gr.addColorStop(1, lo);
        g.fillStyle = gr; g.fillRect(x, 0, 16, h);
      }
      // frame
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 2; g.strokeRect(12, 12, w - 24, h - 24);
      // rivets
      g.fillStyle = 'rgba(0,0,0,0.5)';
      for (let x = 20; x < w; x += 32) { g.beginPath(); g.arc(x, 16, 2.5, 0, 6.3); g.fill(); g.beginPath(); g.arc(x, h - 16, 2.5, 0, 6.3); g.fill(); }
      // stencil label
      g.save(); g.translate(w / 2, h / 2); g.rotate(-0.04);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.font = '900 30px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, 2, 2);
      g.fillStyle = 'rgba(255,225,190,0.38)'; g.fillText(label, 0, 0);
      g.restore();
    });
  }

  function hazardTexture() {
    return canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#e0a23c';
      for (let i = -h; i < w + h; i += 44) {
        g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 22, 0); g.lineTo(i + 22 + h, h); g.lineTo(i + h, h); g.closePath(); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, w, h);
    }, { repeat: [2, 1] });
  }

  function crateTexture() {
    return canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#4b3a2c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) {
        g.fillStyle = 'rgba(0,0,0,' + (0.05 + Math.random() * 0.08) + ')';
        g.fillRect(0, i * 18 + Math.random() * 4, w, 2 + Math.random() * 4);
      }
      g.strokeStyle = '#241a13'; g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16);
      g.strokeStyle = '#6f5641'; g.lineWidth = 3; g.strokeRect(20, 20, w - 40, h - 40);
      g.strokeStyle = 'rgba(20,14,10,0.7)'; g.lineWidth = 9;
      g.beginPath(); g.moveTo(24, 24); g.lineTo(w - 24, h - 24); g.stroke();
      g.fillStyle = 'rgba(255,200,120,0.5)'; g.font = '900 26px Rajdhani, Arial'; g.textAlign = 'center';
      g.fillText('KW-ORDNANCE', w / 2, h / 2 + 8);
      g.fillStyle = '#9a9a9a';
      [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 4, 0, 6.3); g.fill(); });
    });
  }

  function signTexture(title, sub) {
    return canvasTex(1024, 256, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(12,14,18,0.86)'; g.fillRect(10, 18, w - 20, h - 36);
      g.strokeStyle = '#ffb347'; g.lineWidth = 5; g.strokeRect(10, 18, w - 20, h - 36);
      g.strokeStyle = 'rgba(111,214,255,0.55)'; g.lineWidth = 2; g.strokeRect(24, 32, w - 48, h - 64);
      g.fillStyle = '#ffb347'; g.fillRect(44, 58, 10, h - 116);
      g.textBaseline = 'middle'; g.textAlign = 'left';
      g.font = '900 96px Orbitron, Rajdhani, Arial, sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(title, 80, 122);
      g.fillStyle = '#ffe2b8'; g.fillText(title, 76, 118);
      g.font = '700 34px Rajdhani, Arial, sans-serif'; g.fillStyle = '#6fd6ff';
      g.fillText(sub, 330, 198);
    });
  }

  // ------------------------------------------------------------------ arena layout
  // Walls (inner face at ±30) + obstacles. All entries are axis-aligned boxes.
  const WALLS = [
    { x: 0, z: -30.5, w: 62, d: 1, h: 5.6, type: 'wall' },
    { x: 0, z: 30.5, w: 62, d: 1, h: 5.6, type: 'wall' },
    { x: -30.5, z: 0, w: 1, d: 62, h: 5.6, type: 'wall' },
    { x: 30.5, z: 0, w: 1, d: 62, h: 5.6, type: 'wall' }
  ];
  const BOXES = [
    // containers (shipping containers)
    { x: -15, z: -11, w: 7, d: 2.8, h: 2.8, type: 'container', tex: 'amber', label: 'KW-07' },
    { x: 15, z: -11, w: 2.8, d: 7, h: 2.8, type: 'container', tex: 'steel', label: 'ARMS' },
    { x: -15, z: 11, w: 2.8, d: 7, h: 2.8, type: 'container', tex: 'steel', label: 'CARGO' },
    { x: 15, z: 11, w: 7, d: 2.8, h: 2.8, type: 'container', tex: 'amber', label: 'KW-12' },
    { x: -7, z: -21, w: 6, d: 2.6, h: 2.6, type: 'container', tex: 'steel', label: 'SUPPLY' },
    { x: 7, z: 21, w: 6, d: 2.6, h: 2.6, type: 'container', tex: 'amber', label: 'FUEL' },
    { x: -23, z: 0, w: 2.6, d: 6, h: 2.6, type: 'container', tex: 'amber', label: 'KW-03' },
    { x: 23, z: 0, w: 2.6, d: 6, h: 2.6, type: 'container', tex: 'steel', label: 'VAULT' },
    // central monument
    { x: 0, z: 0, w: 3.6, d: 3.6, h: 3.4, type: 'core' },
    { x: -3.6, z: -3.6, w: 1.0, d: 1.0, h: 4.4, type: 'pillar' },
    { x: 3.6, z: -3.6, w: 1.0, d: 1.0, h: 4.4, type: 'pillar' },
    { x: -3.6, z: 3.6, w: 1.0, d: 1.0, h: 4.4, type: 'pillar' },
    { x: 3.6, z: 3.6, w: 1.0, d: 1.0, h: 4.4, type: 'pillar' },
    // low concrete barriers
    { x: -9, z: -5.5, w: 4.4, d: 0.8, h: 1.15, type: 'barrier' },
    { x: 9, z: 5.5, w: 4.4, d: 0.8, h: 1.15, type: 'barrier' },
    { x: -5.5, z: 9, w: 0.8, d: 4.4, h: 1.15, type: 'barrier' },
    { x: 5.5, z: -9, w: 0.8, d: 4.4, h: 1.15, type: 'barrier' },
    { x: 0, z: -14, w: 5, d: 0.8, h: 1.15, type: 'barrier' },
    { x: 0, z: 14, w: 5, d: 0.8, h: 1.15, type: 'barrier' },
    // crate clusters in the four corners
    { x: -24.5, z: -21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: -22.8, z: -21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: -23.65, z: -19.85, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 24.5, z: -21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 22.8, z: -21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 23.65, z: -19.85, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: -24.5, z: 21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: -22.8, z: 21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: -23.65, z: 19.85, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 24.5, z: 21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 22.8, z: 21.5, w: 1.6, d: 1.6, h: 1.6, type: 'crate' },
    { x: 23.65, z: 19.85, w: 1.6, d: 1.6, h: 1.6, type: 'crate' }
  ];

  function buildWorld(scene) {
    const worldMeshes = [];
    const colliders = [];
    const allBoxes = WALLS.concat(BOXES);

    const worldGroup = new THREE.Group();
    worldGroup.name = 'worldGroup';
    scene.add(worldGroup);

    const skyTex = skyTexture();
    const skyFog = new THREE.Fog(0x1b1714, 42, 96);
    worldGroup.userData.sky = skyTex;
    worldGroup.userData.fog = skyFog;

    scene.background = skyTex;
    scene.fog = skyFog;

    const floorMat = std(0xffffff, { map: floorTexture(), roughness: 0.92, metalness: 0.08 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(61, 61), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.name = 'floor';
    worldGroup.add(floor); worldMeshes.push(floor);

    const wallTex = metalTexture('#3a3d45', '#565b66', '#23252b', 'KURINIJI  //  SECTOR 07');
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(5, 1);
    const wallMat = std(0xffffff, { map: wallTex, roughness: 0.7, metalness: 0.45 });
    const amberTex = metalTexture('#8a5a2c', '#c98a45', '#4a2d12', 'KURINIJI');
    const steelTex = metalTexture('#3d5566', '#6b8ea6', '#22313c', 'KURINIJI');
    const amberMat = std(0xffffff, { map: amberTex, roughness: 0.55, metalness: 0.5 });
    const steelMat = std(0xffffff, { map: steelTex, roughness: 0.55, metalness: 0.55 });
    const crateMat = std(0xffffff, { map: crateTexture(), roughness: 0.8, metalness: 0.15 });
    const hazardMat = std(0xffffff, { map: hazardTexture(), roughness: 0.8, metalness: 0.2 });
    const darkMat = std(0x23262c, { roughness: 0.45, metalness: 0.65 });
    const barrierTop = std(0x3b3f47, { roughness: 0.8, metalness: 0.2 });
    const coreMat = std(0x2a2e36, { roughness: 0.35, metalness: 0.8 });
    const trimAmber = glowMat(0xffb347, 0.95);
    const trimBlue = glowMat(0x6fd6ff, 0.9);
    const trimDim = glowMat(0xffb347, 0.35);

    const trimmed = [
      [-19.5, -30, 16, 0.12, 0.12], [19.5, -30, 16, 0.12, 0.12],
      [-19.5, 30, 16, 0.12, 0.12], [19.5, 30, 16, 0.12, 0.12],
      [-30, -19.5, 0.12, 0.12, 16], [-30, 19.5, 0.12, 0.12, 16],
      [30, -19.5, 0.12, 0.12, 16], [30, 19.5, 0.12, 0.12, 16]
    ];

    allBoxes.forEach(function (b) {
      const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
      let m;
      if (b.type === 'wall') m = wallMat;
      else if (b.type === 'container') m = b.tex === 'amber' ? amberMat : steelMat;
      else if (b.type === 'crate') m = crateMat;
      else if (b.type === 'barrier') m = hazardMat;
      else if (b.type === 'pillar') m = darkMat;
      else m = coreMat;
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(b.x, b.h / 2, b.z);
      mesh.userData.kind = b.type;
      worldGroup.add(mesh); worldMeshes.push(mesh);
      colliders.push({
        minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2,
        h: b.h, type: b.type
      });

      // --- type-specific dressing
      if (b.type === 'container') {
        const stripMat = b.tex === 'amber' ? trimAmber : trimBlue;
        if (b.w >= b.d) {
          bx(worldGroup, b.w * 0.86, 0.06, 0.07, stripMat, b.x, b.h - 0.16, b.z - b.d / 2 - 0.02);
          bx(worldGroup, b.w * 0.86, 0.06, 0.07, stripMat, b.x, b.h - 0.16, b.z + b.d / 2 + 0.02);
          bx(worldGroup, b.w + 0.08, 0.10, b.d + 0.08, darkMat, b.x, b.h + 0.05, b.z);
        } else {
          bx(worldGroup, 0.07, 0.06, b.d * 0.86, stripMat, b.x - b.w / 2 - 0.02, b.h - 0.16, b.z);
          bx(worldGroup, 0.07, 0.06, b.d * 0.86, stripMat, b.x + b.w / 2 + 0.02, b.h - 0.16, b.z);
          bx(worldGroup, b.w + 0.08, 0.10, b.d + 0.08, darkMat, b.x, b.h + 0.05, b.z);
        }
      } else if (b.type === 'barrier') {
        bx(worldGroup, b.w + 0.06, 0.08, b.d + 0.06, barrierTop, b.x, b.h + 0.04, b.z);
        if (b.w > b.d) bx(worldGroup, b.w * 0.55, 0.05, 0.05, trimDim, b.x, b.h * 0.55, b.z - b.d / 2 - 0.035);
        else bx(worldGroup, 0.05, 0.05, b.d * 0.55, trimDim, b.x - b.w / 2 - 0.035, b.h * 0.55, b.z);
      } else if (b.type === 'crate') {
        // a smaller secondary box on top of some crates for vertical silhouette
        if ((Math.round(b.x * 10) + Math.round(b.z * 10)) % 3 === 0) {
          bx(worldGroup, 1.0, 0.55, 1.0, crateMat, b.x, b.h + 0.275, b.z, 0, 0.22, 0);
        }
      } else if (b.type === 'pillar') {
        bx(worldGroup, 0.12, b.h * 0.72, 0.12, trimAmber, b.x, b.h * 0.5, b.z - b.d / 2 - 0.01);
        bx(worldGroup, 0.12, b.h * 0.72, 0.12, trimAmber, b.x, b.h * 0.5, b.z + b.d / 2 + 0.01);
        bx(worldGroup, b.w + 0.24, 0.18, b.d + 0.24, barrierTop, b.x, b.h + 0.09, b.z);
      } else if (b.type === 'core') {
        // glowing reactor faces + bronze cap + halo orb
        bx(worldGroup, 1.3, 1.9, 0.08, glowMat(0xffb347, 0.88), b.x, 1.85, b.z - b.d / 2 - 0.045);
        bx(worldGroup, 1.3, 1.9, 0.08, glowMat(0xffb347, 0.88), b.x, 1.85, b.z + b.d / 2 + 0.045);
        bx(worldGroup, 0.08, 1.9, 1.3, glowMat(0x6fd6ff, 0.75), b.x - b.w / 2 - 0.045, 1.85, b.z);
        bx(worldGroup, 0.08, 1.9, 1.3, glowMat(0x6fd6ff, 0.75), b.x + b.w / 2 + 0.045, 1.85, b.z);
        bx(worldGroup, b.w + 0.5, 0.22, b.d + 0.5, std(0x8a5a33, { roughness: 0.4, metalness: 0.7 }), b.x, b.h + 0.11, b.z);
        bx(worldGroup, b.w + 0.9, 0.08, b.d + 0.9, trimAmber, b.x, b.h + 0.26, b.z);
        // floating energy core above the monument
        const orbMat = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), orbMat);
        orb.position.set(b.x, b.h + 1.35, b.z); orb.name = 'coreOrb';
        worldGroup.add(orb);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 8, 32), trimBlue);
        halo.position.copy(orb.position); halo.rotation.x = Math.PI / 2; halo.name = 'coreHalo';
        worldGroup.add(halo);
      }
    });

    // wall trims
    trimmed.forEach(function (t) {
      bx(worldGroup, t[2], t[3], t[4], trimAmber, t[0], 5.35, t[1]);
    });
    // corner pylons
    [[-29.3, -29.3], [29.3, -29.3], [-29.3, 29.3], [29.3, 29.3]].forEach(function (p) {
      bx(worldGroup, 0.9, 5.6, 0.9, darkMat, p[0], 2.8, p[1]);
      bx(worldGroup, 0.22, 3.8, 0.22, trimBlue, p[0] - Math.sign(p[0]) * 0.5, 3.2, p[1]);
      bx(worldGroup, 0.22, 3.8, 0.22, trimBlue, p[0], 3.2, p[1] - Math.sign(p[1]) * 0.5);
    });

    // rust-orange/amber painted lane lines and centre rings (flat additive planes)
    const laneMatA = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const laneMatB = new THREE.MeshBasicMaterial({ color: 0x6fd6ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    function flat(geo, mat, x, y, z, rx) {
      const m = new THREE.Mesh(geo, mat); m.rotation.x = rx == null ? -Math.PI / 2 : rx; m.position.set(x, y, z); worldGroup.add(m); return m;
    }
    flat(new THREE.PlaneGeometry(0.16, 52), laneMatA, -21.5, 0.02, 0);
    flat(new THREE.PlaneGeometry(0.16, 52), laneMatA, 21.5, 0.02, 0);
    flat(new THREE.PlaneGeometry(52, 0.16), laneMatA, 0, 0.02, -27.5);
    flat(new THREE.PlaneGeometry(52, 0.16), laneMatA, 0, 0.02, 27.5);
    flat(new THREE.PlaneGeometry(0.12, 30), laneMatB, 0, 0.021, 0);
    flat(new THREE.PlaneGeometry(30, 0.12), laneMatB, 0, 0.021, 0);
    flat(new THREE.RingGeometry(4.6, 4.75, 48), laneMatA, 0, 0.025, 0);
    flat(new THREE.RingGeometry(6.4, 6.48, 48), laneMatB, 0, 0.025, 0);
    flat(new THREE.RingGeometry(12.6, 12.72, 64), laneMatA, 0, 0.025, 0);

    // arena banner signs
    const signA = signTexture('KURINIJI WAR', 'SECTOR 07  //  DECENTRALIZED ARENA  //  MAX 10');
    const signMatA = new THREE.MeshBasicMaterial({ map: signA, transparent: true, toneMapped: false });
    const s1 = flat(new THREE.PlaneGeometry(14, 3.5), signMatA, 0, 3.1, -29.93, 0);
    const s2 = flat(new THREE.PlaneGeometry(14, 3.5), signMatA, 0, 3.1, 29.93, 0);
    s2.rotation.y = Math.PI; s2.rotation.x = 0;
    const s3 = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), signMatA);
    s3.position.set(-29.93, 3.1, 0); s3.rotation.y = Math.PI / 2; worldGroup.add(s3);
    const s4 = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), signMatA);
    s4.position.set(29.93, 3.1, 0); s4.rotation.y = -Math.PI / 2; worldGroup.add(s4);

    // lights: hemisphere + warm key light + three accent point lights
    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x33241a, 0.95));
    const sun = new THREE.DirectionalLight(0xffe0bd, 1.35);
    sun.position.set(16, 30, 12);
    scene.add(sun);
    const coreLight = new THREE.PointLight(0xffb347, 55, 30, 2);
    coreLight.position.set(0, 5.2, 0); scene.add(coreLight);
    const northLight = new THREE.PointLight(0x6fd6ff, 34, 26, 2);
    northLight.position.set(-18, 5.0, -22); scene.add(northLight);
    const southLight = new THREE.PointLight(0xff9a4a, 34, 26, 2);
    southLight.position.set(18, 5.0, 22); scene.add(southLight);

    // floating dust motes for depth/atmosphere
    const dustCount = 260;
    const pos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 56;
      pos[i * 3 + 1] = 0.4 + Math.random() * 7;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 56;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0xffcf99, size: 0.07, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    dust.name = 'dust';
    worldGroup.add(dust);

    return {
      worldGroup: worldGroup, worldMeshes: worldMeshes, colliders: colliders, boxes: allBoxes,
      dust: dust, coreLight: coreLight, trim: { amber: trimAmber, blue: trimBlue }
    };
  }

  // ------------------------------------------------------------------ professional first-person weapon models
  function makeBrushedMetalTex(baseHex, streakHex) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = baseHex; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      g.fillStyle = streakHex;
      g.globalAlpha = 0.03 + Math.random() * 0.09;
      g.fillRect(0, y, 256, 1);
    }
    g.globalAlpha = 0.14;
    g.fillStyle = '#000';
    g.fillRect(0, 126, 256, 2);
    g.fillStyle = '#fff';
    g.fillRect(0, 128, 256, 1);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function makeCarbonTex() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#1e2530'; g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      for (let x = 0; x < 64; x += 8) {
        g.fillStyle = ((x + y) / 8) % 2 === 0 ? '#2f3a4d' : '#161b24';
        g.fillRect(x, y, 8, 8);
        g.fillStyle = 'rgba(255,255,255,0.06)';
        g.fillRect(x, y, 4, 4);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function makeGripTex() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#1c222c'; g.fillRect(0, 0, 64, 64);
    for (let y = 2; y < 64; y += 6) {
      for (let x = 2; x < 64; x += 6) {
        g.fillStyle = '#333d4f';
        g.beginPath(); g.arc(x, y, 1.5, 0, Math.PI * 2); g.fill();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 5);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function makeStarFlareTex() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    const rg = g.createRadialGradient(128, 128, 4, 128, 128, 124);
    rg.addColorStop(0.0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.18, 'rgba(255,232,165,0.95)');
    rg.addColorStop(0.45, 'rgba(255,140,40,0.45)');
    rg.addColorStop(1.0, 'rgba(255,80,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 256, 256);
    // 6 crisp ballistic muzzle spike rays
    g.save();
    g.translate(128, 128);
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      const sg = g.createLinearGradient(0, 0, 0, 124);
      sg.addColorStop(0, 'rgba(255,255,240,0.95)');
      sg.addColorStop(0.55, 'rgba(255,180,60,0.55)');
      sg.addColorStop(1, 'rgba(255,100,0,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(-10, 0); g.lineTo(0, 122); g.lineTo(10, 0); g.closePath();
      g.fill();
    }
    g.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function buildWeaponModels() {
    const texMetal  = makeBrushedMetalTex('#526075', '#dce8f8');
    const texGun    = makeBrushedMetalTex('#2e3746', '#9ab0cc');
    const texSteel  = makeBrushedMetalTex('#b4c2d4', '#ffffff');
    const texCarbon = makeCarbonTex();
    const texGrip   = makeGripTex();

    // Realistic PBR materials with procedural surface grain (never flat boxes!)
    const TI  = new THREE.MeshStandardMaterial({ map: texMetal,  bumpMap: texMetal,  bumpScale: 0.004, metalness: 0.88, roughness: 0.24 });
    const GM  = new THREE.MeshStandardMaterial({ map: texGun,    bumpMap: texGun,    bumpScale: 0.005, metalness: 0.82, roughness: 0.30 });
    const DP  = new THREE.MeshStandardMaterial({ map: texGrip,   bumpMap: texGrip,   bumpScale: 0.006, metalness: 0.22, roughness: 0.56 });
    const ST  = new THREE.MeshStandardMaterial({ map: texSteel,  bumpMap: texSteel,  bumpScale: 0.003, metalness: 0.96, roughness: 0.16 });
    const BR  = new THREE.MeshStandardMaterial({ color: 0xc9964a, metalness: 0.88, roughness: 0.24 });
    const CRB = new THREE.MeshStandardMaterial({ map: texCarbon, bumpMap: texCarbon, bumpScale: 0.006, metalness: 0.48, roughness: 0.36 });
    const RUB = new THREE.MeshStandardMaterial({ map: texGrip,   bumpMap: texGrip,   bumpScale: 0.009, metalness: 0.06, roughness: 0.82 });
    const BRS = new THREE.MeshStandardMaterial({ color: 0xdcb45c, metalness: 0.94, roughness: 0.20 }); // ejection chamber brass
    function accent(color) { return new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 1.35, metalness: 0.2, roughness: 0.22 }); }
    function lens(color)   { return new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 1.25, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.78 }); }
    function glass()       { return new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }); }

    // Reusable tactical rail helper (Picatinny notches)
    function addPicatinny(g, w, y, zStart, count, spacing, mat) {
      for (let i = 0; i < count; i++) bx(g, w, 0.012, spacing * 0.52, mat, 0, y, zStart - i * spacing);
    }
    // Reusable Holographic Reflex Sight
    function addHoloSight(g, y, z, acMat, frameMat) {
      bx(g, 0.056, 0.016, 0.095, frameMat, 0, y, z);
      bx(g, 0.009, 0.056, 0.045, frameMat, -0.025, y + 0.032, z - 0.005);
      bx(g, 0.009, 0.056, 0.045, frameMat,  0.025, y + 0.032, z - 0.005);
      bx(g, 0.060, 0.010, 0.045, TI, 0, y + 0.060, z - 0.005);
      bx(g, 0.044, 0.046, 0.003, glass(), 0, y + 0.032, z - 0.008);
      bx(g, 0.007, 0.007, 0.006, acMat, 0, y + 0.032, z - 0.007); // crisp glowing dot
      bx(g, 0.022, 0.003, 0.005, acMat, 0, y + 0.032, z - 0.007);
      bx(g, 0.003, 0.022, 0.005, acMat, 0, y + 0.032, z - 0.007);
    }
    // Reusable side Tactical Laser Pointer + subtle glowing beam
    function addLaserModule(g, x, y, z, acMat, colorHex) {
      bx(g, 0.026, 0.032, 0.095, GM, x, y, z);
      cyl(g, 0.010, 0.010, 0.018, acMat, x, y, z - 0.052, 'z', 10);
      const beamMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false });
      cyl(g, 0.0022, 0.0012, 3.8, beamMat, x, y, z - 1.96, 'z', 6);
    }
    // Reusable Ammo LED strip on rear of weapon facing player
    function addAmmoLed(g, x, y, z, acMat) {
      bx(g, 0.054, 0.024, 0.010, DP, x, y, z);
      for (let i = 0; i < 4; i++) bx(g, 0.009, 0.012, 0.006, acMat, x - 0.016 + i * 0.011, y, z + 0.006);
    }

    const models = {};

    // ---------- 1. Pulse Pistol (Tactical Sci-Fi Sidearm — completely redesigned!)
    {
      const g = new THREE.Group();
      const ac = accent('#ffb347');
      // Sculpted slide with chamfered upper rail & side serrations
      bx(g, 0.064, 0.062, 0.32, TI, 0, 0.062, -0.10);
      bx(g, 0.048, 0.018, 0.30, ST, 0, 0.098, -0.10);
      bx(g, 0.072, 0.014, 0.25, GM, 0, 0.042, -0.11); // slide bevel step
      // Rear & front grip serrations
      for (let i = 0; i < 4; i++) {
        bx(g, 0.068, 0.032, 0.008, DP, 0, 0.068, 0.02 - i * 0.018);
        bx(g, 0.068, 0.026, 0.008, DP, 0, 0.068, -0.19 - i * 0.018);
      }
      // Fluted chrome barrel + suppressor/compensator muzzle brake
      cyl(g, 0.016, 0.016, 0.22, ST, 0, 0.062, -0.25, 'z', 14);
      bx(g, 0.050, 0.054, 0.078, GM, 0, 0.058, -0.30);
      bx(g, 0.056, 0.010, 0.060, BR, 0, 0.036, -0.30);
      cyl(g, 0.011, 0.011, 0.020, DP, 0, 0.062, -0.342, 'z', 10);
      // Ergonomic lower frame, trigger guard & grip panels
      bx(g, 0.058, 0.042, 0.29, DP, 0, 0.018, -0.09);
      bx(g, 0.062, 0.022, 0.14, BR, 0, -0.006, -0.18); // under-barrel tactical rail
      addPicatinny(g, 0.054, -0.018, -0.14, 4, 0.030, GM);
      bx(g, 0.056, 0.18, 0.088, RUB, 0, -0.095, 0.025, -0.24);
      bx(g, 0.060, 0.11, 0.052, CRB, 0, -0.090, 0.022, -0.24); // textured side grip insert
      bx(g, 0.052, 0.028, 0.068, ST, 0, -0.182, 0.048, -0.24); // weighted mag base
      // Trigger guard & trigger
      bx(g, 0.018, 0.044, 0.014, GM, 0, -0.032, -0.095);
      bx(g, 0.018, 0.012, 0.072, GM, 0, -0.052, -0.060);
      bx(g, 0.010, 0.032, 0.012, ac, 0, -0.024, -0.055, -0.25);
      // Glowing plasma power strips (both sides) + front & rear LEDs
      bx(g, 0.070, 0.012, 0.20, ac, 0, 0.062, -0.15);
      bx(g, 0.070, 0.009, 0.09, ac, 0, 0.018, -0.19);
      addAmmoLed(g, 0, 0.070, 0.062, ac);
      // Compact Reflex Holo Sight + Side Laser Pointer
      addHoloSight(g, 0.105, -0.03, ac, GM);
      addLaserModule(g, 0.042, 0.005, -0.19, ac, 0xffb347);
      // Under-rail compact flashlight
      cyl(g, 0.016, 0.018, 0.088, GM, 0, -0.036, -0.19, 'z', 12);
      cyl(g, 0.013, 0.013, 0.008, lens('#fff4d0'), 0, -0.036, -0.236, 'z', 12);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.062, -0.37); g.add(muzzle);
      // Exposed brass chamber inside ejection port
      bx(g, 0.008, 0.022, 0.056, BRS, 0.032, 0.072, -0.09);
      models.pistol = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.140, -0.36), eject: new THREE.Vector3(0.055, 0.08, -0.09) };
    }

    // ---------- 2. Vector Rifle (Pro Tactical Assault Blaster)
    {
      const g = new THREE.Group();
      const ac = accent('#4fd8ff');
      // Upper/lower sculpted receivers
      bx(g, 0.084, 0.092, 0.44, TI, 0, 0.034, -0.12);
      bx(g, 0.092, 0.056, 0.36, GM, 0, 0.008, -0.12);
      bx(g, 0.074, 0.032, 0.40, CRB, 0, 0.092, -0.16);
      addPicatinny(g, 0.056, 0.112, 0.02, 12, 0.046, ST);
      // Vented futuristic handguard & fluted steel barrel
      bx(g, 0.078, 0.082, 0.38, CRB, 0, 0.036, -0.49);
      bx(g, 0.086, 0.018, 0.34, BR, 0, 0.062, -0.49);
      for (let i = 0; i < 6; i++) bx(g, 0.088, 0.024, 0.018, DP, 0, 0.032, -0.35 - i * 0.054);
      cyl(g, 0.020, 0.020, 0.48, ST, 0, 0.042, -0.58, 'z', 14);
      cyl(g, 0.034, 0.028, 0.12, GM, 0, 0.042, -0.82, 'z', 14);
      bx(g, 0.046, 0.046, 0.022, ST, 0, 0.042, -0.86);
      // Glowing plasma core rails + side cooling strips
      bx(g, 0.094, 0.016, 0.42, ac, 0, 0.026, -0.26);
      bx(g, 0.086, 0.012, 0.30, ac, 0, -0.006, -0.48);
      // Grip, magwell, tactical angled magazine & foregrip
      bx(g, 0.062, 0.155, 0.092, RUB, 0, -0.105, -0.01, 0.20);
      bx(g, 0.054, 0.21, 0.086, GM, 0, -0.155, -0.18, -0.14);
      bx(g, 0.060, 0.026, 0.092, ac, 0, -0.240, -0.20, -0.14);
      bx(g, 0.052, 0.095, 0.064, RUB, 0, -0.055, -0.44, -0.18);
      // Adjustable tactical stock
      cyl(g, 0.022, 0.022, 0.22, ST, 0, 0.032, 0.19, 'z', 10);
      bx(g, 0.072, 0.125, 0.17, GM, 0, 0.015, 0.28);
      bx(g, 0.068, 0.155, 0.042, RUB, 0, 0.005, 0.375);
      addAmmoLed(g, 0, 0.048, 0.102, ac);
      addHoloSight(g, 0.118, -0.10, ac, GM);
      addLaserModule(g, 0.052, 0.032, -0.50, ac, 0x4fd8ff);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.042, -0.89); g.add(muzzle);
      models.rifle = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.150, -0.34) };
    }

    // ---------- 3. Arc SMG (Compact Neon PDW)
    {
      const g = new THREE.Group();
      const ac = accent('#7dff9b');
      bx(g, 0.082, 0.102, 0.34, TI, 0, 0.038, -0.10);
      bx(g, 0.088, 0.042, 0.28, CRB, 0, 0.012, -0.10);
      addPicatinny(g, 0.052, 0.098, 0.02, 8, 0.038, ST);
      cyl(g, 0.028, 0.028, 0.26, ST, 0, 0.042, -0.36, 'z', 14);
      cyl(g, 0.040, 0.040, 0.18, GM, 0, 0.042, -0.52, 'z', 14); // integrated suppressor
      cyl(g, 0.042, 0.042, 0.016, ac, 0, 0.042, -0.59, 'z', 14);
      bx(g, 0.054, 0.27, 0.074, GM, 0, -0.145, -0.05, 0.08);
      bx(g, 0.058, 0.032, 0.080, ac, 0, -0.265, -0.06, 0.08);
      bx(g, 0.060, 0.14, 0.082, RUB, 0, -0.09, 0.08, 0.26);
      cyl(g, 0.012, 0.012, 0.22, ST,  0.038, 0.035, 0.16, 'z', 8);
      cyl(g, 0.012, 0.012, 0.22, ST, -0.038, 0.035, 0.16, 'z', 8);
      bx(g, 0.098, 0.095, 0.036, RUB, 0, 0.025, 0.27);
      bx(g, 0.092, 0.016, 0.26, ac, 0, 0.018, -0.18);
      addAmmoLed(g, 0, 0.052, 0.074, ac);
      addHoloSight(g, 0.104, -0.09, ac, GM);
      addLaserModule(g, 0.048, 0.028, -0.34, ac, 0x7dff9b);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.042, -0.63); g.add(muzzle);
      models.smg = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.140, -0.35) };
    }

    // ---------- 4. Scatter Shotgun (Heavy Dual-Barrel Plasma Breacher)
    {
      const g = new THREE.Group();
      const ac = accent('#ff8a4c');
      cyl(g, 0.028, 0.028, 0.72, ST, -0.026, 0.058, -0.40, 'z', 14);
      cyl(g, 0.028, 0.028, 0.72, ST,  0.026, 0.058, -0.40, 'z', 14);
      cyl(g, 0.022, 0.022, 0.54, GM, 0, 0.008, -0.35, 'z', 12);
      bx(g, 0.092, 0.088, 0.068, GM, 0, 0.050, -0.74);
      bx(g, 0.104, 0.118, 0.30, TI, 0, 0.032, -0.05);
      bx(g, 0.098, 0.078, 0.22, CRB, 0, -0.008, -0.36);
      for (let i = 0; i < 5; i++) bx(g, 0.106, 0.018, 0.016, BR, 0, -0.008, -0.28 - i * 0.042);
      bx(g, 0.082, 0.14, 0.095, RUB, 0, -0.098, 0.02, -0.28);
      bx(g, 0.086, 0.11, 0.26, GM, 0, 0.002, 0.23, 0.12);
      bx(g, 0.082, 0.13, 0.042, RUB, 0, -0.01, 0.365);
      bx(g, 0.112, 0.020, 0.28, ac, 0, 0.032, -0.26);
      addAmmoLed(g, 0, 0.055, 0.102, ac);
      addHoloSight(g, 0.098, -0.08, ac, GM);
      addLaserModule(g, 0.058, 0.015, -0.45, ac, 0xff8a4c);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.058, -0.80); g.add(muzzle);
      models.shotgun = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.145, -0.34) };
    }

    // ---------- 5. Longshot Sniper (Precision Railgun)
    {
      const g = new THREE.Group();
      const ac = accent('#b79bff');
      const ln = lens('#d9c8ff');
      bx(g, 0.078, 0.098, 0.44, TI, 0, 0.028, -0.10);
      bx(g, 0.070, 0.068, 0.44, CRB, 0, 0.028, -0.48);
      bx(g, 0.068, 0.086, 0.34, GM, 0, 0.022, 0.24);
      bx(g, 0.060, 0.15, 0.095, RUB, 0, -0.098, 0.10, 0.20);
      bx(g, 0.052, 0.16, 0.09, GM, 0, -0.10, -0.10, -0.15);
      // Twin electromagnetic rail barrels
      bx(g, 0.016, 0.024, 0.78, ST, -0.022, 0.042, -0.78);
      bx(g, 0.016, 0.024, 0.78, ST,  0.022, 0.042, -0.78);
      bx(g, 0.012, 0.012, 0.74, ac,  0, 0.042, -0.76);
      bx(g, 0.056, 0.058, 0.09, GM, 0, 0.042, -1.16);
      // High-power optic scope
      cyl(g, 0.048, 0.048, 0.36, GM, 0, 0.145, -0.06, 'z', 18);
      cyl(g, 0.060, 0.046, 0.09, TI, 0, 0.145, -0.26, 'z', 18);
      cyl(g, 0.044, 0.056, 0.08, TI, 0, 0.145, 0.13, 'z', 18);
      cyl(g, 0.048, 0.048, 0.010, ln, 0, 0.145, -0.308, 'z', 18);
      cyl(g, 0.038, 0.038, 0.010, ln, 0, 0.145, 0.172, 'z', 18);
      bx(g, 0.028, 0.055, 0.045, ST, 0, 0.096, -0.16);
      bx(g, 0.028, 0.055, 0.045, ST, 0, 0.096, 0.04);
      addAmmoLed(g, 0, 0.042, 0.122, ac);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.042, -1.24); g.add(muzzle);
      models.sniper = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.145, -0.30) };
    }

    // ---------- 6. Siege Launcher (Heavy Plasma Cannon)
    {
      const g = new THREE.Group();
      const ac = accent('#ff4d5e');
      cyl(g, 0.082, 0.082, 0.64, TI, 0, 0.062, -0.24, 'z', 20);
      cyl(g, 0.098, 0.098, 0.075, GM, 0, 0.062, -0.56, 'z', 20);
      cyl(g, 0.098, 0.098, 0.075, GM, 0, 0.062, 0.08, 'z', 20);
      cyl(g, 0.068, 0.068, 0.055, BR, 0, 0.062, -0.60, 'z', 18);
      cyl(g, 0.0, 0.048, 0.14, ac, 0, 0.062, -0.69, 'z', 14);
      bx(g, 0.105, 0.12, 0.28, CRB, 0, -0.052, -0.12);
      bx(g, 0.068, 0.16, 0.092, RUB, 0, -0.14, 0.05, -0.26);
      bx(g, 0.085, 0.10, 0.14, GM, 0, -0.06, 0.20);
      bx(g, 0.115, 0.022, 0.42, ac, 0, -0.032, -0.22);
      addHoloSight(g, 0.150, -0.18, ac, GM);
      addAmmoLed(g, 0, 0.062, 0.125, ac);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.062, -0.78); g.add(muzzle);
      models.launcher = { group: g, muzzle: muzzle, ads: new THREE.Vector3(0, -0.165, -0.36) };
    }

    return models;
  }

  /** Compact weapon prop held by remote avatars and bots (third person). */
  function buildAvatarGun(weaponId, color) {
    const g = new THREE.Group();
    const w = S.WEAPON_MAP[weaponId] || S.WEAPON_MAP.rifle;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1e24, metalness: 0.6, roughness: 0.4 });
    const ac = new THREE.MeshStandardMaterial({ color: w.color, emissive: w.color, emissiveIntensity: 0.85, metalness: 0.3, roughness: 0.4 });
    function b(wd, h, d, m, x, y, z, rx) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(wd, h, d), m);
      mesh.position.set(x, y, z); if (rx) mesh.rotation.x = rx; g.add(mesh); return mesh;
    }
    function c(r, len, m, x, y, z) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), m);
      mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); g.add(mesh); return mesh;
    }
    if (weaponId === 'pistol') { b(0.06, 0.08, 0.24, dark, 0, 0, -0.12); b(0.05, 0.15, 0.07, dark, 0, -0.09, 0.0, -0.2); b(0.062, 0.02, 0.14, ac, 0, 0.045, -0.13); }
    else if (weaponId === 'smg') { b(0.075, 0.09, 0.28, dark, 0, 0, -0.1); c(0.026, 0.24, dark, 0, 0.01, -0.34); b(0.045, 0.2, 0.06, dark, 0, -0.14, -0.04); b(0.078, 0.02, 0.2, ac, 0, -0.045, -0.12); }
    else if (weaponId === 'shotgun') { c(0.028, 0.62, dark, 0, 0.025, -0.32); c(0.022, 0.5, dark, 0, -0.02, -0.28); b(0.085, 0.065, 0.22, dark, 0, -0.01, 0.12, 0.12); b(0.09, 0.075, 0.14, ac, 0, -0.035, -0.3); }
    else if (weaponId === 'sniper') { b(0.07, 0.085, 0.4, dark, 0, 0, -0.05); c(0.018, 0.68, dark, 0, 0.02, -0.55); c(0.045, 0.3, dark, 0, 0.115, -0.05); b(0.075, 0.06, 0.26, dark, 0, -0.01, 0.28); b(0.076, 0.018, 0.26, ac, 0, -0.05, -0.3); }
    else if (weaponId === 'launcher') { c(0.08, 0.56, dark, 0, 0.03, -0.2); c(0.055, 0.13, ac, 0, 0.03, -0.54); b(0.1, 0.11, 0.2, dark, 0, -0.08, -0.06); b(0.12, 0.03, 0.2, ac, 0, -0.03, -0.2); }
    else { b(0.085, 0.1, 0.36, dark, 0, 0, -0.08); c(0.022, 0.36, dark, 0, 0.03, -0.42); b(0.075, 0.1, 0.22, dark, 0, -0.01, 0.2); b(0.05, 0.18, 0.07, dark, 0, -0.13, -0.06, 0.15); b(0.088, 0.02, 0.32, ac, 0, -0.04, -0.2); }
    return g;
  }

  root.KWArena = {
    ARENA_HALF: ARENA_HALF,
    glowTexture: glowTexture,
    starFlareTexture: makeStarFlareTex,
    buildWorld: buildWorld,
    buildWeaponModels: buildWeaponModels,
    buildAvatarGun: buildAvatarGun,
    WALLS: WALLS, BOXES: BOXES
  };
})(typeof self !== 'undefined' ? self : window);
