/*
 * Kuriniji War — armory3d.js (Interactive Full-Screen 3D Gun Showcase)
 * Renders the selected sculpted 3D weapon huge and crisp on an emerald/navy sunbeam
 * backdrop with touch/mouse drag-to-rotate, inspired directly by Light Wars AR Armory.
 */
(function (root) {
  'use strict';
  const THREE = root.THREE;
  const A = root.KWArena;

  let renderer = null;
  let scene = null;
  let camera = null;
  let models = null;
  let pivot = null;
  let activeId = 'pistol';
  let rafId = 0;
  let running = false;
  let rotY = -Math.PI * 0.36;
  let rotX = 0.08;
  let targetRotY = -Math.PI * 0.36;
  let targetRotX = 0.08;
  let autoSpin = true;
  let dragActive = false;
  let lastX = 0, lastY = 0;
  let canvasEl = null;

  function ensureInit() {
    if (renderer) return true;
    canvasEl = document.getElementById('armory-canvas');
    if (!canvasEl || !THREE || !A) return false;

    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, alpha: true, antialias: true, powerPreference: 'high-performance' });
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
    if ('toneMapping' in renderer) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2; }
    renderer.setClearColor(0x000000, 0);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 10);
    camera.position.set(0, 0.04, 1.05);

    // 4-point showcase studio lighting (brings out copper barrel, brushed steel & carbon grain!)
    scene.add(new THREE.HemisphereLight(0xf0f8ff, 0x223344, 2.0));
    const key = new THREE.DirectionalLight(0xfff4df, 2.7); key.position.set(2.4, 2.6, 2.8); scene.add(key);
    const fill = new THREE.DirectionalLight(0x7be0ff, 1.6); fill.position.set(-2.6, 0.9, 2.0); scene.add(fill);
    const rim = new THREE.DirectionalLight(0x52ffbf, 1.3); rim.position.set(0.2, 1.4, -2.8); scene.add(rim);
    const bot = new THREE.DirectionalLight(0x4f78a8, 0.7); bot.position.set(0, -2.0, 1.5); scene.add(bot);

    pivot = new THREE.Group();
    scene.add(pivot);

    models = A.buildWeaponModels();
    Object.keys(models).forEach(function (id) {
      const m = models[id];
      const box = new THREE.Box3().setFromObject(m.group);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      m.group.position.sub(center);
      const wrap = new THREE.Group();
      wrap.add(m.group);
      wrap.userData.size = size;
      wrap.userData.maxDim = Math.max(size.z, size.y * 1.4, 0.35);
      wrap.visible = false;
      pivot.add(wrap);
      m.wrap = wrap;
    });

    // Touch & mouse 360° drag rotation
    canvasEl.addEventListener('pointerdown', function (e) {
      dragActive = true; autoSpin = false;
      lastX = e.clientX; lastY = e.clientY;
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvasEl.addEventListener('pointermove', function (e) {
      if (!dragActive) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      targetRotY += dx * 0.011;
      targetRotX = Math.max(-0.55, Math.min(0.55, targetRotX + dy * 0.008));
    });
    const endDrag = function () { dragActive = false; };
    canvasEl.addEventListener('pointerup', endDrag);
    canvasEl.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', resize);
    resize();
    return true;
  }

  function fitCamera(id) {
    if (!camera || !models || !models[id]) return;
    const sz = models[id].wrap.userData.size;
    const tanV = Math.tan((camera.fov * Math.PI / 180) * 0.5);
    const tanH = tanV * Math.max(0.5, camera.aspect || 1.77);
    if (sz) {
      const horiz = Math.max(sz.z, sz.x);
      const dH = (horiz * 0.5) / (tanH * 0.60);
      const dV = (sz.y * 0.5) / (tanV * 0.62);
      const dist = Math.max(0.62, dH, dV) + Math.min(sz.x, sz.z) * 0.5;
      camera.position.set(0, 0.03, dist);
    } else {
      const maxDim = models[id].wrap.userData.maxDim || 0.7;
      camera.position.set(0, 0.03, Math.max(0.68, maxDim * 1.48));
    }
    camera.lookAt(0, 0, 0);
  }

  function resize() {
    if (!renderer || !canvasEl) return;
    const w = Math.max(120, canvasEl.clientWidth || window.innerWidth);
    const h = Math.max(120, canvasEl.clientHeight || Math.round(window.innerHeight * 0.56));
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fitCamera(activeId);
  }

  function select(id) {
    if (!ensureInit()) return null;
    if (!models[id]) id = 'pistol';
    activeId = id;
    Object.keys(models).forEach(function (k) {
      models[k].wrap.visible = (k === id);
    });
    fitCamera(id);
    targetRotY = -Math.PI * 0.40;
    targetRotX = 0.06;
    autoSpin = true;
    return models[id].meta || null;
  }

  function getMeta(id) {
    if (models && models[id] && models[id].meta) return models[id].meta;
    const fallbacks = {
      pistol:   { codeName: 'VIPER',   rarity: 'UNCOMMON', rarityColor: '#22c55e', aimSec: '0.15 S' },
      rifle:    { codeName: 'RATTLER', rarity: 'RARE',     rarityColor: '#00d4ff', aimSec: '0.20 S' },
      smg:      { codeName: 'ECHO',    rarity: 'UNCOMMON', rarityColor: '#22c55e', aimSec: '0.16 S' },
      shotgun:  { codeName: 'VEGA',    rarity: 'RARE',     rarityColor: '#00d4ff', aimSec: '0.24 S' },
      sniper:   { codeName: 'NOVA',    rarity: 'EPIC',     rarityColor: '#a855f7', aimSec: '0.32 S' },
      launcher: { codeName: 'HALCYON', rarity: 'LEGENDARY',rarityColor: '#ffb347', aimSec: '0.35 S' }
    };
    return fallbacks[id] || fallbacks.rifle;
  }

  function tick() {
    if (!running) return;
    if (autoSpin) targetRotY += 0.008;
    rotY += (targetRotY - rotY) * 0.14;
    rotX += (targetRotX - rotX) * 0.14;
    if (pivot) {
      pivot.rotation.y = rotY;
      pivot.rotation.x = rotX;
      pivot.position.y = Math.sin(performance.now() * 0.0018) * 0.014;
    }
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  }

  function start(weaponId) {
    if (!ensureInit()) return;
    select(weaponId || activeId);
    resize();
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(tick);
    }
  }

  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  root.KWArmory3D = { start: start, stop: stop, select: select, getMeta: getMeta, resize: resize };
})(typeof self !== 'undefined' ? self : window);
