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
    // Rich golden-hour cyber-horizon sky dome (stars + twilight blue + warm glowing horizon)
    return canvasTex(512, 256, function (g, w, h) {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0.0, '#070f24');
      gr.addColorStop(0.28, '#102447');
      gr.addColorStop(0.50, '#1e436d');
      gr.addColorStop(0.64, '#5a4d6d');
      gr.addColorStop(0.74, '#b86843');
      gr.addColorStop(0.80, '#f2a154');
      gr.addColorStop(0.86, '#3a2b28');
      gr.addColorStop(1.0, '#141118');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      // Soft glowing sun disc near horizon
      const sunGr = g.createRadialGradient(w * 0.62, h * 0.76, 4, w * 0.62, h * 0.76, 90);
      sunGr.addColorStop(0, 'rgba(255,245,205,0.95)');
      sunGr.addColorStop(0.25, 'rgba(255,190,105,0.45)');
      sunGr.addColorStop(1, 'rgba(255,140,60,0)');
      g.fillStyle = sunGr; g.fillRect(0, 0, w, h);
      // Crisp upper twilight stars
      for (let i = 0; i < 120; i++) {
        const sx = Math.random() * w;
        const sy = Math.random() * (h * 0.48);
        const sr = 0.6 + Math.random() * 1.4;
        g.fillStyle = 'rgba(235,245,255,' + (0.35 + Math.random() * 0.65) + ')';
        g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
      }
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
    const skyFog = new THREE.Fog(0x212c42, 48, 118);
    worldGroup.userData.sky = skyTex;
    worldGroup.userData.fog = skyFog;

    scene.background = skyTex;
    scene.fog = skyFog;

    const floorMat = std(0xffffff, { map: floorTexture(), roughness: 0.78, metalness: 0.16 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(61, 61), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    worldGroup.add(floor); worldMeshes.push(floor);

    const wallTex = metalTexture('#3a3d45', '#565b66', '#23252b', 'KURINJI  //  SECTOR 07');
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(5, 1);
    const wallMat = std(0xffffff, { map: wallTex, roughness: 0.7, metalness: 0.45 });
    const amberTex = metalTexture('#8a5a2c', '#c98a45', '#4a2d12', 'KURINJI');
    const steelTex = metalTexture('#3d5566', '#6b8ea6', '#22313c', 'KURINJI');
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
      mesh.castShadow = (b.type !== 'wall');
      mesh.receiveShadow = true;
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
        worldGroup.userData.coreOrb = orb;
        worldGroup.userData.coreHalo = halo;
      }
    });

    // wall trims
    trimmed.forEach(function (t) {
      bx(worldGroup, t[2], t[3], t[4], trimAmber, t[0], 5.35, t[1]);
    });
    // corner floodlight pylons (richer arena silhouette + bright stadium beacons)
    [[-29.3, -29.3], [29.3, -29.3], [-29.3, 29.3], [29.3, 29.3]].forEach(function (p) {
      bx(worldGroup, 0.9, 5.6, 0.9, darkMat, p[0], 2.8, p[1]);
      bx(worldGroup, 0.22, 3.8, 0.22, trimBlue, p[0] - Math.sign(p[0]) * 0.5, 3.2, p[1]);
      bx(worldGroup, 0.22, 3.8, 0.22, trimBlue, p[0], 3.2, p[1] - Math.sign(p[1]) * 0.5);
      // Tall stadium floodlight tower + glowing luminaire head
      bx(worldGroup, 0.35, 6.4, 0.35, darkMat, p[0], 8.6, p[1]);
      bx(worldGroup, 2.2, 0.48, 0.55, glowMat(0xfff1d4, 0.92), p[0] - Math.sign(p[0]) * 0.8, 11.7, p[1] - Math.sign(p[1]) * 0.8, 0, Math.atan2(-p[0], -p[1]), 0);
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
    const signA = signTexture('KURINJI WAR', 'SECTOR 07  //  DECENTRALIZED ARENA  //  MAX 10');
    const signMatA = new THREE.MeshBasicMaterial({ map: signA, transparent: true, toneMapped: false });
    const s1 = flat(new THREE.PlaneGeometry(14, 3.5), signMatA, 0, 3.1, -29.93, 0);
    const s2 = flat(new THREE.PlaneGeometry(14, 3.5), signMatA, 0, 3.1, 29.93, 0);
    s2.rotation.y = Math.PI; s2.rotation.x = 0;
    const s3 = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), signMatA);
    s3.position.set(-29.93, 3.1, 0); s3.rotation.y = Math.PI / 2; worldGroup.add(s3);
    const s4 = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), signMatA);
    s4.position.set(29.93, 3.1, 0); s4.rotation.y = -Math.PI / 2; worldGroup.add(s4);

    // lights: crisp bright twilight 3-point lighting + shadow-capable sun + stadium accents
    scene.add(new THREE.HemisphereLight(0xd4e8ff, 0x3b3340, 1.28));
    const sun = new THREE.DirectionalLight(0xffe6c4, 1.75);
    sun.position.set(18, 34, 14);
    sun.castShadow = false; // enabled dynamically by setGraphicsPreset('high' | 'ultra')
    if (sun.shadow) {
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 95;
      sun.shadow.camera.left = -36;
      sun.shadow.camera.right = 36;
      sun.shadow.camera.top = 36;
      sun.shadow.camera.bottom = -36;
      sun.shadow.bias = -0.0005;
    }
    scene.add(sun);
    const rimFill = new THREE.DirectionalLight(0x7fd8ff, 0.68);
    rimFill.position.set(-18, 16, -20);
    scene.add(rimFill);
    const coreLight = new THREE.PointLight(0xffb347, 68, 36, 2);
    coreLight.position.set(0, 5.4, 0); scene.add(coreLight);
    const northLight = new THREE.PointLight(0x4fd8ff, 44, 30, 2);
    northLight.position.set(-18, 5.5, -22); scene.add(northLight);
    const southLight = new THREE.PointLight(0xff9a4a, 44, 30, 2);
    southLight.position.set(18, 5.5, 22); scene.add(southLight);

    // floating dust motes for depth/atmosphere (lightweight for 60 FPS on mobile)
    const dustCount = 100;
    const pos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 56;
      pos[i * 3 + 1] = 0.4 + Math.random() * 7;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 56;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0xffcf99, size: 0.08, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    dust.name = 'dust';
    worldGroup.add(dust);

    return {
      worldGroup: worldGroup, worldMeshes: worldMeshes, colliders: colliders, boxes: allBoxes,
      dust: dust, coreLight: coreLight, sun: sun,
      coreOrb: worldGroup.userData.coreOrb || null,
      coreHalo: worldGroup.userData.coreHalo || null,
      trim: { amber: trimAmber, blue: trimBlue }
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

  // Helper: extrude a 2D gun side profile (forward=+sx -> -Z, up=+sy -> +Y), centered on X=0 with bevels!
  function extrudeProfile(g, pts, width, mat, opts) {
    opts = opts || {};
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.closePath();
    if (opts.holes) {
      for (let h = 0; h < opts.holes.length; h++) {
        const hp = opts.holes[h];
        const path = new THREE.Path();
        path.moveTo(hp[0][0], hp[0][1]);
        for (let j = 1; j < hp.length; j++) path.lineTo(hp[j][0], hp[j][1]);
        path.closePath();
        sh.holes.push(path);
      }
    }
    const bev = opts.bevel == null ? 0.004 : opts.bevel;
    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: width,
      bevelEnabled: bev > 0,
      bevelThickness: bev,
      bevelSize: bev,
      bevelSegments: opts.bevelSeg || 2,
      curveSegments: 8
    });
    geo.translate(0, 0, -width / 2);
    geo.rotateY(Math.PI / 2); // +sx -> -Z (forward!), +sy -> +Y (up!), depth -> X (width)
    const mesh = new THREE.Mesh(geo, mat);
    if (opts.x) mesh.position.x = opts.x;
    if (opts.y) mesh.position.y = opts.y;
    if (opts.z) mesh.position.z = opts.z;
    g.add(mesh);
    return mesh;
  }

  function buildWeaponModels() {
    const texMetal  = makeBrushedMetalTex('#5a677a', '#e8f1fb');
    const texGun    = makeBrushedMetalTex('#2c333e', '#93a2b8');
    const texDark   = makeBrushedMetalTex('#1c2028', '#5c6678');
    const texSteel  = makeBrushedMetalTex('#bcc7d4', '#ffffff');
    const texCarbon = makeCarbonTex();
    const texGrip   = makeGripTex();

    // Realistic Light Wars AR-inspired PBR material palette
    const TI  = new THREE.MeshStandardMaterial({ map: texMetal,  bumpMap: texMetal,  bumpScale: 0.004, metalness: 0.88, roughness: 0.24 }); // brushed steel/silver
    const GM  = new THREE.MeshStandardMaterial({ map: texGun,    bumpMap: texGun,    bumpScale: 0.005, metalness: 0.78, roughness: 0.30 }); // anodized gunmetal
    const DP  = new THREE.MeshStandardMaterial({ map: texDark,   bumpMap: texDark,   bumpScale: 0.004, metalness: 0.38, roughness: 0.48 }); // matte black receiver
    const ST  = new THREE.MeshStandardMaterial({ map: texSteel,  bumpMap: texSteel,  bumpScale: 0.003, metalness: 0.96, roughness: 0.16 }); // polished chrome/steel
    const COP = new THREE.MeshStandardMaterial({ color: 0xd99b52, metalness: 0.90, roughness: 0.22 }); // copper/gold barrel (VIPER signature!)
    const TAN = new THREE.MeshStandardMaterial({ color: 0xc2a178, metalness: 0.18, roughness: 0.56 }); // warm sand-tan tactical polymer (ECHO/VEGA!)
    const WHT = new THREE.MeshStandardMaterial({ color: 0xdce2ea, metalness: 0.14, roughness: 0.50 }); // pearl tactical grip (NOVA/HALCYON!)
    const CRB = new THREE.MeshStandardMaterial({ map: texCarbon, bumpMap: texCarbon, bumpScale: 0.006, metalness: 0.46, roughness: 0.38 });
    const RUB = new THREE.MeshStandardMaterial({ map: texGrip,   bumpMap: texGrip,   bumpScale: 0.010, metalness: 0.06, roughness: 0.82 });
    const BRS = new THREE.MeshStandardMaterial({ color: 0xe3b854, metalness: 0.95, roughness: 0.20 });

    function accent(color) { return new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 1.35, metalness: 0.2, roughness: 0.22 }); }
    function lens(color)   { return new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 1.25, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.82 }); }
    function glass()       { return new THREE.MeshBasicMaterial({ color: 0x5be4ff, transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false }); }

    function addPicatinny(g, w, y, zStart, count, spacing, mat) {
      for (let i = 0; i < count; i++) bx(g, w, 0.010, spacing * 0.52, mat, 0, y, zStart - i * spacing);
    }
    function addBoxHolo(g, y, z, acMat, frameMat, scale) {
      const k = scale || 1;
      bx(g, 0.056 * k, 0.018 * k, 0.10 * k, DP, 0, y, z);
      bx(g, 0.060 * k, 0.054 * k, 0.072 * k, frameMat || GM, 0, y + 0.032 * k, z);
      // Hollow glass aperture frame
      bx(g, 0.044 * k, 0.040 * k, 0.076 * k, glass(), 0, y + 0.032 * k, z);
      bx(g, 0.007 * k, 0.007 * k, 0.006 * k, acMat, 0, y + 0.032 * k, z);
    }
    function addIronSights(g, y, zRear, zFront, acMat) {
      bx(g, 0.044, 0.022, 0.022, DP, 0, y, zRear);
      bx(g, 0.008, 0.012, 0.008, acMat, -0.013, y + 0.004, zRear + 0.009);
      bx(g, 0.008, 0.012, 0.008, acMat,  0.013, y + 0.004, zRear + 0.009);
      bx(g, 0.014, 0.022, 0.020, DP, 0, y, zFront);
      bx(g, 0.007, 0.008, 0.006, acMat, 0, y + 0.006, zFront + 0.008);
    }

    const models = {};

    // ================================================================
    // 1. PISTOL — "VIPER" Tactical 2011 Race Pistol (Copper Barrel + Lightening Cuts + Skeleton Hammer!)
    // ================================================================
    {
      const g = new THREE.Group();
      const slideGrp = new THREE.Group();
      g.add(slideGrp);
      const ac = accent('#4fd8ff');

      // Contoured lower polymer grip + flared competition magwell + beaver-tail + trigger guard hole
      extrudeProfile(g, [
        [-0.085, -0.205], [-0.010, -0.215], [0.025, -0.175], // angled flared magwell base
        [0.018, -0.055],  [0.058, -0.055],  [0.105, -0.055], // under trigger guard
        [0.118, -0.010],  [0.245, -0.008],  [0.252,  0.032], // rail & dust cover
        [-0.055,  0.032], [-0.095,  0.048], [-0.102,  0.022], // beaver-tail tang
        [-0.068, -0.005], [-0.108, -0.185]                   // backstrap grip contour
      ], 0.046, DP, {
        bevel: 0.005,
        holes: [[[0.025, -0.042], [0.095, -0.042], [0.105, 0.008], [0.025, 0.008]]] // true open trigger guard!
      });

      // Textured grip side panels + flared silver magwell collar
      extrudeProfile(g, [
        [-0.072, -0.172], [-0.006, -0.180], [0.008, -0.042], [-0.052, -0.032]
      ], 0.052, RUB, { bevel: 0.003 });
      extrudeProfile(g, [
        [-0.092, -0.214], [-0.004, -0.224], [0.018, -0.196], [-0.076, -0.188]
      ], 0.056, TI, { bevel: 0.004 });
      // Extended metallic magazine baseplate
      extrudeProfile(g, [
        [-0.088, -0.228], [-0.008, -0.238], [0.008, -0.218], [-0.076, -0.208]
      ], 0.048, GM, { bevel: 0.003 });

      // Under-barrel Picatinny notches
      addPicatinny(g, 0.042, -0.012, -0.14, 4, 0.026, GM);

      // Skeletonized silver match trigger + slide stop pin + copper mag release
      bx(g, 0.012, 0.040, 0.014, ST, 0, -0.018, -0.055, -0.20);
      cyl(g, 0.010, 0.010, 0.058, ST, 0, 0.018, -0.028, 'x', 10);
      cyl(g, 0.008, 0.008, 0.060, COP, 0, -0.036, -0.012, 'x', 8);

      // Signature VIPER skeletonized copper hammer spur at rear
      extrudeProfile(g, [
        [-0.095, 0.052], [-0.065, 0.056], [-0.062, 0.094], [-0.092, 0.088]
      ], 0.014, COP, {
        bevel: 0.002,
        holes: [[[-0.086, 0.062], [-0.071, 0.064], [-0.071, 0.080], [-0.086, 0.078]]]
      });

      // Gleaming copper/gold fluted match barrel inside slide (fixed to frame!)
      cyl(g, 0.017, 0.017, 0.28, COP, 0, 0.068, -0.14, 'z', 16);
      bx(g, 0.038, 0.030, 0.078, COP, 0, 0.072, -0.078); // exposed chamber block!

      // Sculpted two-tone beveled SLIDE (moves backward on firing!)
      extrudeProfile(slideGrp, [
        [-0.065, 0.034], [0.258, 0.034], [0.288, 0.042], // beveled nose
        [0.296, 0.090],  [0.260, 0.106], [-0.058, 0.106], [-0.068, 0.088]
      ], 0.054, DP, { bevel: 0.005 });
      // Brushed steel upper accent plates on slide sides
      extrudeProfile(slideGrp, [
        [0.085, 0.050], [0.245, 0.050], [0.260, 0.094], [0.095, 0.094]
      ], 0.058, TI, { bevel: 0.003 });
      // Diagonal front & rear slide serrations
      for (let i = 0; i < 5; i++) {
        bx(slideGrp, 0.062, 0.046, 0.009, DP, 0, 0.072, 0.042 - i * 0.016, 0.24);
        bx(slideGrp, 0.062, 0.040, 0.009, DP, 0, 0.072, -0.175 - i * 0.016, 0.24);
      }
      // Ported lightening cuts showing copper barrel underneath!
      for (let i = 0; i < 2; i++) {
        bx(slideGrp, 0.061, 0.022, 0.026, COP, 0, 0.072, -0.128 - i * 0.034, 0.24);
      }
      // Angled front compensator nose
      extrudeProfile(slideGrp, [
        [0.258, 0.028], [0.304, 0.028], [0.312, 0.092], [0.266, 0.098]
      ], 0.050, TI, { bevel: 0.003 });
      cyl(slideGrp, 0.013, 0.013, 0.022, DP, 0, 0.068, -0.308, 'z', 12);
      // Match fiber-optic iron sights
      addIronSights(slideGrp, 0.114, 0.044, -0.278, ac);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.068, -0.34); g.add(muzzle);
      models.pistol = {
        group: g, slide: slideGrp, slideRestZ: 0, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.145, -0.35),
        meta: { codeName: 'VIPER', rarity: 'UNCOMMON', rarityColor: '#22c55e', aimSec: '0.15 S' }
      };
    }

    // ================================================================
    // 2. RIFLE — "RATTLER" Tactical M4 / AR-15 Carbine (M-LOK + Curved Mag + Crane Stock!)
    // ================================================================
    {
      const g = new THREE.Group();
      const boltGrp = new THREE.Group();
      g.add(boltGrp);
      const ac = accent('#4fd8ff');

      // Sculpted AR-15 upper + lower receiver profile
      extrudeProfile(g, [
        [-0.14, -0.02], [0.16, -0.02], [0.16, 0.095],
        [-0.14, 0.095], [-0.17, 0.065], [-0.17, 0.01]
      ], 0.066, DP, { bevel: 0.005 });
      // Brushed gunmetal upper rail bridge
      addPicatinny(g, 0.048, 0.102, 0.10, 14, 0.044, TI);
      // Pistol grip with stippled rubber
      extrudeProfile(g, [
        [-0.125, -0.18], [-0.055, -0.19], [-0.010, -0.018], [-0.078, -0.018]
      ], 0.048, RUB, { bevel: 0.004 });
      // Open trigger guard + copper match trigger
      extrudeProfile(g, [
        [-0.012, -0.062], [0.078, -0.062], [0.088, -0.018], [-0.012, -0.018]
      ], 0.022, GM, { bevel: 0.002, holes: [[[0.002, -0.050], [0.066, -0.050], [0.072, -0.022], [0.002, -0.022]]] });
      bx(g, 0.010, 0.032, 0.010, COP, 0, -0.035, -0.025, -0.22);

      // Curved tactical 30-rd magazine with copper witness band
      extrudeProfile(g, [
        [0.062, -0.015], [0.155, -0.015], [0.175, -0.12], [0.215, -0.235],
        [0.130, -0.252], [0.092, -0.135]
      ], 0.044, DP, { bevel: 0.004 });
      bx(g, 0.048, 0.022, 0.078, COP, 0, -0.195, -0.165, -0.28);

      // Free-float slotted M-LOK handguard + fluted barrel + slotted flash hider
      extrudeProfile(g, [
        [0.155, 0.002], [0.56, 0.002], [0.585, 0.020],
        [0.585, 0.078], [0.56, 0.092], [0.155, 0.092]
      ], 0.062, CRB, { bevel: 0.004 });
      for (let i = 0; i < 6; i++) {
        bx(g, 0.068, 0.020, 0.038, DP, 0, 0.048, -0.22 - i * 0.058);
      }
      cyl(g, 0.018, 0.018, 0.36, ST, 0, 0.052, -0.60, 'z', 14);
      cyl(g, 0.028, 0.024, 0.095, GM, 0, 0.052, -0.78, 'z', 14);
      // Exposed copper bolt carrier inside ejection port (moves on firing!)
      bx(boltGrp, 0.010, 0.028, 0.09, COP, 0.035, 0.056, -0.04);
      // Adjustable tactical crane stock & buffer tube
      cyl(g, 0.022, 0.022, 0.24, TI, 0, 0.052, 0.22, 'z', 12);
      extrudeProfile(g, [
        [-0.42, -0.045], [-0.36, -0.045], [-0.21, 0.022], [-0.21, 0.088], [-0.42, 0.088]
      ], 0.056, DP, {
        bevel: 0.004,
        holes: [[[-0.38, 0.005], [-0.25, 0.032], [-0.25, 0.064], [-0.38, 0.064]]]
      });
      bx(g, 0.056, 0.14, 0.028, RUB, 0, 0.022, 0.432);
      // Compact vertical foregrip + mounted holographic sight
      bx(g, 0.040, 0.095, 0.048, TAN, 0, -0.048, -0.44, -0.10);
      addBoxHolo(g, 0.114, -0.08, ac, TI, 0.95);
      // Subtle side cyan tactical LED strip
      bx(g, 0.070, 0.009, 0.26, ac, 0, 0.024, -0.34);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.052, -0.84); g.add(muzzle);
      models.rifle = {
        group: g, slide: boltGrp, slideRestZ: 0, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.152, -0.34),
        meta: { codeName: 'RATTLER', rarity: 'RARE', rarityColor: '#00d4ff', aimSec: '0.20 S' }
      };
    }

    // ================================================================
    // 3. SMG — "ECHO" Compact Tactical SMG (Wire Folding Stock + Tan Handguard & Mag — matches Screenshot 1!)
    // ================================================================
    {
      const g = new THREE.Group();
      const boltGrp = new THREE.Group();
      g.add(boltGrp);
      const ac = accent('#7dff9b');

      // Stamped compact receiver
      extrudeProfile(g, [
        [-0.12, -0.015], [0.16, -0.015], [0.18, 0.082],
        [-0.10, 0.096], [-0.14, 0.062]
      ], 0.058, DP, { bevel: 0.005 });
      // Signature warm sand-tan wood/polymer handguard (ECHO!)
      extrudeProfile(g, [
        [0.16, 0.004], [0.36, 0.008], [0.37, 0.072], [0.16, 0.080]
      ], 0.064, TAN, { bevel: 0.005 });
      // Barrel + ported compensator + front sight post
      cyl(g, 0.017, 0.017, 0.28, ST, 0, 0.052, -0.38, 'z', 14);
      cyl(g, 0.028, 0.022, 0.11, DP, 0, 0.052, -0.54, 'z', 14);
      addIronSights(g, 0.102, 0.08, -0.44, ac);
      // Pistol grip
      extrudeProfile(g, [
        [-0.115, -0.165], [-0.045, -0.175], [-0.005, -0.012], [-0.072, -0.012]
      ], 0.046, RUB, { bevel: 0.004 });
      // Signature angled TAN stick magazine
      extrudeProfile(g, [
        [0.08, -0.01], [0.15, -0.01], [0.185, -0.24], [0.115, -0.255]
      ], 0.042, TAN, { bevel: 0.003 });
      // Signature skeletonized folding wire stock!
      extrudeProfile(g, [
        [-0.44, -0.045], [-0.12, 0.032], [-0.12, 0.074], [-0.44, 0.056]
      ], 0.022, TI, {
        bevel: 0.002,
        holes: [[[-0.41, -0.015], [-0.16, 0.042], [-0.16, 0.058], [-0.41, 0.038]]]
      });
      bx(g, 0.042, 0.12, 0.024, RUB, 0, 0.005, 0.442);
      // Charging handle bolt (moves on firing!)
      bx(boltGrp, 0.036, 0.016, 0.024, ST, 0.042, 0.068, -0.14);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.052, -0.61); g.add(muzzle);
      models.smg = {
        group: g, slide: boltGrp, slideRestZ: 0, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.140, -0.35),
        meta: { codeName: 'ECHO', rarity: 'UNCOMMON', rarityColor: '#22c55e', aimSec: '0.16 S' }
      };
    }

    // ================================================================
    // 4. SHOTGUN — "VEGA" Tactical Bullpup Breacher (Matches Screenshot 1!)
    // ================================================================
    {
      const g = new THREE.Group();
      const pumpGrp = new THREE.Group();
      g.add(pumpGrp);
      const ac = accent('#ff8a4c');

      // Heavy sleek extended bullpup chassis
      extrudeProfile(g, [
        [-0.36, -0.035], [0.46, -0.035], [0.54, 0.010],
        [0.54, 0.095], [-0.32, 0.098], [-0.38, 0.072]
      ], 0.082, DP, { bevel: 0.006 });
      // Upper full-length Picatinny rail + heavy chrome barrel shroud
      addPicatinny(g, 0.056, 0.106, 0.24, 15, 0.048, GM);
      cyl(g, 0.024, 0.024, 0.34, ST, 0, 0.058, -0.58, 'z', 14);
      cyl(g, 0.020, 0.020, 0.28, GM, 0, 0.004, -0.55, 'z', 12);
      // Rubber recoil pad
      bx(g, 0.082, 0.145, 0.032, RUB, 0, 0.032, 0.382);
      // Compact grip
      extrudeProfile(g, [
        [-0.08, -0.175], [-0.012, -0.180], [0.025, -0.030], [-0.042, -0.030]
      ], 0.052, RUB, { bevel: 0.004 });
      // Signature ribbed tan vertical foregrip / pump handle (slides on fire!)
      bx(pumpGrp, 0.088, 0.058, 0.18, GM, 0, -0.022, -0.34);
      bx(pumpGrp, 0.048, 0.115, 0.058, TAN, 0, -0.095, -0.35, -0.08);
      for (let i = 0; i < 4; i++) bx(pumpGrp, 0.052, 0.008, 0.062, DP, 0, -0.065 - i * 0.022, -0.35, -0.08);
      // Box Holographic Sight on top rail
      addBoxHolo(g, 0.118, -0.04, ac, TI, 1.15);
      // Subtle cyan rail strip
      bx(g, 0.088, 0.010, 0.36, ac, 0, 0.042, -0.26);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.058, -0.76); g.add(muzzle);
      models.shotgun = {
        group: g, slide: pumpGrp, slideRestZ: 0, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.150, -0.34),
        meta: { codeName: 'VEGA', rarity: 'RARE', rarityColor: '#00d4ff', aimSec: '0.24 S' }
      };
    }

    // ================================================================
    // 5. SNIPER — "NOVA" Precision Tactical Marksman Railgun
    // ================================================================
    {
      const g = new THREE.Group();
      const boltGrp = new THREE.Group();
      g.add(boltGrp);
      const ac = accent('#b79bff');
      const ln = lens('#d9c8ff');

      // Sculpted marksman chassis + raised cheek rest
      extrudeProfile(g, [
        [-0.38, -0.03], [0.40, -0.03], [0.42, 0.068],
        [-0.18, 0.072], [-0.22, 0.105], [-0.36, 0.105], [-0.40, 0.068]
      ], 0.068, TI, { bevel: 0.005 });
      // Fluted chrome long barrel + heavy slotted muzzle brake
      cyl(g, 0.018, 0.018, 0.78, ST, 0, 0.044, -0.72, 'z', 14);
      bx(g, 0.048, 0.048, 0.11, DP, 0, 0.044, -1.12);
      bx(g, 0.054, 0.016, 0.018, COP, 0, 0.044, -1.09);
      bx(g, 0.054, 0.016, 0.018, COP, 0, 0.044, -1.14);
      // Grip & vertical box magazine
      extrudeProfile(g, [
        [-0.14, -0.18], [-0.07, -0.19], [-0.03, -0.025], [-0.095, -0.025]
      ], 0.050, WHT, { bevel: 0.004 });
      bx(g, 0.050, 0.14, 0.095, DP, 0, -0.095, -0.12);
      // Precision LatheGeometry scope with turrets & coated lenses
      const pts = [
        new THREE.Vector2(0.032, -0.18), new THREE.Vector2(0.032, -0.08),
        new THREE.Vector2(0.026, -0.05), new THREE.Vector2(0.026,  0.07),
        new THREE.Vector2(0.044,  0.14), new THREE.Vector2(0.046,  0.22)
      ];
      const scopeGeo = new THREE.LatheGeometry(pts, 20);
      scopeGeo.rotateX(-Math.PI / 2);
      const scopeMesh = new THREE.Mesh(scopeGeo, DP);
      scopeMesh.position.set(0, 0.145, -0.06);
      g.add(scopeMesh);
      cyl(g, 0.042, 0.042, 0.012, ln, 0, 0.145, -0.282, 'z', 18);
      cyl(g, 0.029, 0.029, 0.012, ln, 0, 0.145,  0.122, 'z', 18);
      cyl(g, 0.016, 0.016, 0.040, COP, 0, 0.180, -0.05, 'y', 12); // elevation turret
      bx(g, 0.030, 0.056, 0.040, GM, 0, 0.098, -0.16);
      bx(g, 0.030, 0.056, 0.040, GM, 0, 0.098,  0.04);
      // Bolt knob (moves on firing!)
      cyl(boltGrp, 0.010, 0.010, 0.065, ST, 0.052, 0.060, -0.02, 'x', 10);
      // Bipod legs
      bx(g, 0.014, 0.15, 0.014, GM, -0.045, -0.085, -0.60, 0, 0, 0.24);
      bx(g, 0.014, 0.15, 0.014, GM,  0.045, -0.085, -0.60, 0, 0, -0.24);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.044, -1.20); g.add(muzzle);
      models.sniper = {
        group: g, slide: boltGrp, slideRestZ: 0, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.145, -0.30),
        meta: { codeName: 'NOVA', rarity: 'EPIC', rarityColor: '#a855f7', aimSec: '0.32 S' }
      };
    }

    // ================================================================
    // 6. LAUNCHER — "HALCYON" Heavy Tactical Plasma Cannon
    // ================================================================
    {
      const g = new THREE.Group();
      const ac = accent('#ff4d5e');

      // Heavy machined launch tube with cooling collars
      cyl(g, 0.082, 0.082, 0.68, TI, 0, 0.068, -0.24, 'z', 22);
      cyl(g, 0.098, 0.098, 0.072, DP, 0, 0.068, -0.56, 'z', 22);
      cyl(g, 0.098, 0.098, 0.072, DP, 0, 0.068,  0.08, 'z', 22);
      cyl(g, 0.076, 0.076, 0.048, COP, 0, 0.068, -0.60, 'z', 20);
      cyl(g, 0.002, 0.052, 0.15, ac, 0, 0.068, -0.69, 'z', 16); // visible plasma warhead tip
      // Contoured armored lower cradle & pearl grip
      extrudeProfile(g, [
        [-0.22, -0.08], [0.36, -0.08], [0.40, 0.01], [-0.24, 0.01]
      ], 0.11, CRB, { bevel: 0.006 });
      extrudeProfile(g, [
        [-0.10, -0.21], [-0.02, -0.22], [0.02, -0.06], [-0.06, -0.06]
      ], 0.060, WHT, { bevel: 0.005 });
      bx(g, 0.118, 0.018, 0.42, ac, 0, -0.028, -0.22);
      addBoxHolo(g, 0.156, -0.18, ac, DP, 1.15);

      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.068, -0.78); g.add(muzzle);
      models.launcher = {
        group: g, muzzle: muzzle,
        ads: new THREE.Vector3(0, -0.165, -0.36),
        meta: { codeName: 'HALCYON', rarity: 'LEGENDARY', rarityColor: '#ffb347', aimSec: '0.35 S' }
      };
    }

    return models;
  }

  /**
   * Renders crisp transparent 3D gun thumbnails (PNG dataURLs) using the EXACT sculpted models
   * so Armory cards and Lobby player cards look just like real Light Wars AR renders!
   */
  let _thumbCache = null;
  function getWeaponThumbnails() {
    if (_thumbCache) return _thumbCache;
    _thumbCache = {};
    try {
      const w = 360, h = 200;
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.setSize(w, h, false);
      if ('outputColorSpace' in r) r.outputColorSpace = THREE.SRGBColorSpace;
      if ('toneMapping' in r) { r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.18; }
      const sc = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(32, w / h, 0.05, 10);
      sc.add(new THREE.HemisphereLight(0xeef6ff, 0x2f3b52, 1.9));
      const key = new THREE.DirectionalLight(0xfff2dc, 2.5); key.position.set(2.2, 2.4, 2.6); sc.add(key);
      const fill = new THREE.DirectionalLight(0x88e2ff, 1.4); fill.position.set(-2.5, 0.8, 1.8); sc.add(fill);
      const rim = new THREE.DirectionalLight(0x4fd8ff, 1.2); rim.position.set(0.5, 1.2, -2.5); sc.add(rim);

      const built = buildWeaponModels();
      const tanV = Math.tan((cam.fov * Math.PI / 180) * 0.5);
      const tanH = tanV * cam.aspect;
      Object.keys(built).forEach(function (id) {
        const m = built[id];
        const g = m.group;
        g.rotation.set(0.06, -Math.PI * 0.42, 0.0); // heroic 3/4 side profile matching Screenshots 1 & 2!
        g.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        g.position.sub(center);
        sc.add(g);
        const dH = (size.x * 0.5) / (tanH * 0.86);
        const dV = (size.y * 0.5) / (tanV * 0.80);
        const dist = Math.max(0.45, dH, dV) + size.z * 0.5;
        cam.position.set(0, 0.02, dist);
        cam.lookAt(0, 0, 0);
        r.clear();
        r.render(sc, cam);
        _thumbCache[id] = r.domElement.toDataURL('image/png');
        sc.remove(g);
      });
      r.dispose();
      if (typeof r.forceContextLoss === 'function') { try { r.forceContextLoss(); } catch (err) {} }
    } catch (e) {
      console.warn('[KWArena] Thumbnail render fallback:', e);
    }
    return _thumbCache;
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
    getWeaponThumbnails: getWeaponThumbnails,
    buildAvatarGun: buildAvatarGun,
    WALLS: WALLS, BOXES: BOXES
  };
})(typeof self !== 'undefined' ? self : window);
