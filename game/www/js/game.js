/*
 * Kuriniji War — Three.js first-person arena engine (core).
 *
 * Owns the renderer, arena scene, local FPS controller, input, camera, gun view-model
 * and frame loop. Combat/raycasting helpers live in fx.js + combat.js; avatars, solo
 * bots and remote-player handling live in bots.js. HP/scores/network state stay in app.js.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;
  const A = root.KWArena;

  const EYE = 1.68;
  const BASE_FOV = 76;
  const GUN_FOV = 52;
  const COUNTER = 10;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
  function dampAngle(a, b, lambda, dt) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * (1 - Math.exp(-lambda * dt));
  }

  function KwEngine(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.opts = opts;
    this.sound = opts.sound || null;
    this.callbacks = opts.callbacks || {};
    this.running = false;
    this.live = false;
    this.inputEnabled = false;
    this.time = 0;
    this.mode = 'solo';
    this.selfId = 'local';
    this.selfName = 'Operator';
    this.selfColor = '#ffb347';
    this.botEnabled = false;
    this.bots = [];
    this.lineup = [];

    // ---- renderer / device profile (safe 3-tier fallback for low-end / older phones!)
    let lite = !!opts.lite;
    let rendererName = '';
    try {
      const tc = document.createElement('canvas');
      const tg = tc.getContext('webgl2') || tc.getContext('webgl') || tc.getContext('experimental-webgl');
      if (tg) {
        const ext = tg.getExtension('WEBGL_debug_renderer_info');
        rendererName = ext ? String(tg.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
        const lose = tg.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      } else {
        lite = true;
      }
    } catch (e) { lite = true; }
    if (/swiftshader|llvmpipe|software|basic render|mali-4|adreno 3|powervr sgx/i.test(rendererName)) lite = true;
    this.lowPower = lite;
    this.lite = lite;
    this.mode = 'virtual'; // 'virtual' | 'ar'
    this.graphicsPreset = 'auto';
    try { this.graphicsPreset = localStorage.getItem('kw_graphics') || 'auto'; } catch (e) {}

    let renderer = null;
    const tries = lite
      ? [
          { canvas: canvas, antialias: false, powerPreference: 'low-power', alpha: true, stencil: false, depth: true, preserveDrawingBuffer: false, precision: 'mediump' },
          { canvas: canvas, antialias: false, alpha: true, depth: true }
        ]
      : [
          { canvas: canvas, antialias: true, powerPreference: 'high-performance', alpha: true, stencil: false, depth: true, preserveDrawingBuffer: false },
          { canvas: canvas, antialias: false, powerPreference: 'default', alpha: true, stencil: false, depth: true, preserveDrawingBuffer: false, precision: 'mediump' },
          { canvas: canvas, antialias: false, alpha: true, depth: true }
        ];
    for (let i = 0; i < tries.length && !renderer; i++) {
      try { renderer = new THREE.WebGLRenderer(tries[i]); } catch (e) { renderer = null; }
    }
    if (!renderer) {
      throw new Error('WebGL graphics not supported on this device');
    }
    this.renderer = renderer;
    this.renderer.setClearColor(0x0b1019, 1);
    this.renderer.autoClear = false;
    if (this.renderer.shadowMap) {
      this.renderer.shadowMap.enabled = false;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    if ('outputColorSpace' in this.renderer) this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    if ('toneMapping' in this.renderer) { this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.18; }
    const dpr = window.devicePixelRatio || 1;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    this.maxPR = lite ? 0.72 : (isMobile ? Math.min(dpr, 1.15) : Math.min(dpr, 1.45));
    this.pr = lite ? 0.68 : (isMobile ? Math.min(dpr, 1.0) : Math.min(dpr, 1.25));
    this.renderer.setPixelRatio(this.pr);

    // Recover gracefully if Android reclaims WebGL context while switching apps
    const selfCtx = this;
    canvas.addEventListener('webglcontextlost', function (ev) {
      ev.preventDefault();
      selfCtx._ctxLost = true;
    }, false);
    canvas.addEventListener('webglcontextrestored', function () {
      selfCtx._ctxLost = false;
      selfCtx.resize();
    }, false);

    // ---- world
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 190);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    const world = A.buildWorld(this.scene);
    this.worldData = world;
    this.worldMeshes = world.worldMeshes;
    this.colliders = world.colliders;
    this.effectGroup = new THREE.Group();
    this.effectGroup.name = 'fx';
    this.scene.add(this.effectGroup);

    // ---- gun view-model scene (bright studio 3-point + camera-front fill so guns pop crisply over AR video)
    this.gunScene = new THREE.Scene();
    this.gunCam = new THREE.PerspectiveCamera(GUN_FOV, 1, 0.01, 14);
    this.gunRoot = new THREE.Group();
    this.gunScene.add(this.gunRoot);
    this.gunScene.add(new THREE.HemisphereLight(0xdff4ff, 0x3b4860, 1.85));
    const gLight = new THREE.DirectionalLight(0xfff0d8, 2.35); gLight.position.set(-1.6, 2.6, 2.0); this.gunScene.add(gLight);
    const gFill  = new THREE.DirectionalLight(0x9be8ff, 1.45); gFill.position.set(1.2, 0.9, 2.4); this.gunScene.add(gFill);
    const gRim   = new THREE.DirectionalLight(0x4fd8ff, 1.35); gRim.position.set(2.2, 0.8, -1.6); this.gunScene.add(gRim);
    const gBot   = new THREE.DirectionalLight(0x6482b8, 0.75); gBot.position.set(0, -1.8, 1.2); this.gunScene.add(gBot);
    this.guns = A.buildWeaponModels();
    const self = this;
    const starTex = A.starFlareTexture ? A.starFlareTexture() : A.glowTexture();
    // Real dynamic muzzle flash light illuminating the gun barrel on every shot!
    const muzzleLight = new THREE.PointLight(0xffb85c, 0, 2.2, 2);
    muzzleLight.position.set(0.18, -0.12, -0.95);
    this.gunScene.add(muzzleLight);
    this.muzzleLight = muzzleLight;
    this.muzzleLightLife = 0;

    S.WEAPON_ORDER.forEach(function (id) {
      const model = self.guns[id];
      const def = S.WEAPON_MAP[id];
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({
        map: starTex, color: 0xffe2a8, transparent: true, opacity: 0.98,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }));
      fl.position.copy(model.muzzle.position);
      fl.position.z -= id === 'sniper' ? 0.14 : 0.06;
      fl.scale.set(0.42, 0.42, 1);
      fl.visible = false;
      model.group.add(fl);
      model.flash = fl;
      // Inner hot white core flash
      const core = new THREE.Sprite(new THREE.SpriteMaterial({
        map: A.glowTexture(), color: 0xffffff, transparent: true, opacity: 1.0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }));
      core.position.copy(fl.position);
      core.scale.set(0.18, 0.18, 1);
      core.visible = false;
      model.group.add(core);
      model.flashCore = core;
      model.group.visible = false;
      model.group.traverse(function (o) { o.frustumCulled = false; });
      self.gunRoot.add(model.group);
    });
    this._hip = new THREE.Vector3(0.205, -0.19, -0.41);
    this._adsTarget = new THREE.Vector3();
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._e1 = new THREE.Euler(0, 0, 0, 'YXZ');

    // ---- combat FX resources (used by fx.js mixin)
    this._ray = new THREE.Raycaster();
    this._upVec = new THREE.Vector3(0, 1, 0);
    this._tracerGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 5, 1, true);
    this._tracerMats = {};
    const rGeo = new THREE.CylinderGeometry(0.045, 0.085, 0.56, 8, 1);
    rGeo.rotateX(Math.PI / 2);
    this._rocketGeo = rGeo;
    this._rocketBodyMat = new THREE.MeshStandardMaterial({ color: 0x3c424c, metalness: 0.75, roughness: 0.32, emissive: 0x2a1404 });
    this._rocketFlameMat = null;
    this.effects = [];
    this.rockets = [];
    this.shake = 0;
    this._shakeP = 0; this._shakeY = 0; this._shakeR = 0;

    // ---- avatars (Map id -> avatar)
    this.avatars = new Map();

    // ---- local player
    this.player = { x: 0, z: -26.5, y: 0, vy: 0, yaw: 0, pitch: 0, hp: 100, alive: true };
    this.ammo = {};
    S.WEAPON_ORDER.forEach(function (id) { self.ammo[id] = S.WEAPON_MAP[id].mag; });
    this.weapon = S.DEFAULT_WEAPON;
    this.reloading = false; this.reloadStart = 0; this.reloadEnd = 0;
    this.pendingWeapon = null; this.switchStart = 0; this.switchUntil = 0; this._swapped = false;
    this.lastShotAt = 0;
    this.fireHeld = false; this.firePressed = false;
    this.bloom = 0; this.recoilPitch = 0; this.recoilYaw = 0; this.kick = 0;
    this.ads = false; this.adsT = 0; this.fov = BASE_FOV;
    this.flashUntil = 0;
    this.hurtFlash = 0; this.hurtDir = 0;
    this.hitMarker = 0; this.hitMarkerKill = false; this.hitMarkerHead = false;
    this.deathStart = 0;
    this.vx = 0; this.vz = 0; this.bobPhase = 0; this.bobY = 0; this.moveAmt = 0; this.airborne = false;
    this.lookDX = 0; this.lookDY = 0;
    this.stepTimer = 0;
    this.fps = 60; this._frameAcc = 0; this._frameCount = 0; this._adaptCooldown = 0;

    // ---- input
    this.keys = {};
    this.moveInput = { x: 0, y: 0 };
    this.touchSprint = false;
    this.jumpQueued = false;
    this.sens = 1.0;
    try {
      const s = parseFloat(localStorage.getItem('kw_sens'));
      if (isFinite(s) && s > 0.2 && s < 3) this.sens = s;
    } catch (e) { /* ignore */ }
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    this.touchMode = coarse || /Android/i.test(navigator.userAgent || '');
    this.lookEl = null; this._lookPointer = null; this._lookX = 0; this._lookY = 0;
    this._dragLook = false; this._dragX = 0; this._dragY = 0; this._mouseDown = false;
    this._bindInput();
    window.addEventListener('touchstart', function () {
      if (!self.touchMode) { self.touchMode = true; }
      document.body.classList.add('touch');
    }, { passive: true });

    this._tick = this._tick.bind(this);
    this._showGun(this.weapon, true);
    this.setGraphicsPreset(this.graphicsPreset);
    this.resize();
    window.addEventListener('resize', function () { self.resize(); });
    window.addEventListener('orientationchange', function () { setTimeout(function () { self.resize(); }, 120); });
  }

  KwEngine.prototype._cb = function (name, a, b, c) {
    const fn = this.callbacks[name];
    if (typeof fn === 'function') {
      try { fn(a, b, c); } catch (e) { console.error('engine callback ' + name, e); }
    }
  };

  KwEngine.prototype.resize = function () {
    const w = Math.max(64, this.canvas.clientWidth || window.innerWidth || 800);
    const h = Math.max(64, this.canvas.clientHeight || window.innerHeight || 450);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    if (this.gunCam) {
      this.gunCam.aspect = w / h;
      this.gunCam.updateProjectionMatrix();
    }
  };

  KwEngine.prototype.start = function () {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this._tick);
  };
  KwEngine.prototype.stop = function () {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.fireHeld = false; this.firePressed = false; this.ads = false; this.moveInput.x = 0; this.moveInput.y = 0; this.touchSprint = false;
  };

  // ------------------------------------------------------------------ input
  KwEngine.prototype._bindInput = function () {
    const self = this;
    function typing(e) {
      const t = e.target;
      return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    }
    window.addEventListener('keydown', function (e) {
      if (typing(e)) return;
      const code = e.code;
      if (code === 'Tab') return; // scoreboard handled by app.js
      if (self.inputEnabled && (code === 'Space' || code.indexOf('Arrow') === 0)) e.preventDefault();
      self.keys[code] = true;
      if (!self.inputEnabled || e.repeat) return;
      if (code === 'KeyR') self.reload();
      else if (code === 'Space') self.jump();
      else if (code === 'KeyQ') self.cycleWeapon();
      else if (/^Digit[1-6]$/.test(code)) {
        const idx = parseInt(code.slice(5), 10) - 1;
        if (S.WEAPON_ORDER[idx]) self.selectWeapon(S.WEAPON_ORDER[idx]);
      }
    });
    window.addEventListener('keyup', function (e) { self.keys[e.code] = false; });
    window.addEventListener('blur', function () {
      self.keys = {}; self.fireHeld = false; self.ads = false; self._mouseDown = false;
    });

    const cv = this.canvas;
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    cv.addEventListener('mousedown', function (e) {
      if (self.touchMode) return;
      if (!self.inputEnabled) return;
      if (e.button === 0) {
        if (document.pointerLockElement !== cv) {
          self._dragLook = true; self._dragX = e.clientX; self._dragY = e.clientY;
          try { if (cv.requestPointerLock) cv.requestPointerLock(); } catch (err) { /* ignore */ }
        }
        self.fireHeld = true; self.firePressed = true;
      } else if (e.button === 2) {
        self.setAds(true);
      }
    });
    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) { self.fireHeld = false; self._dragLook = false; }
      else if (e.button === 2) self.setAds(false);
    });
    window.addEventListener('mousemove', function (e) {
      if (!self.inputEnabled) return;
      if (document.pointerLockElement === cv) {
        self.addLook(e.movementX || 0, e.movementY || 0, 1);
      } else if (self._dragLook && (e.buttons & 1)) {
        const dx = e.clientX - self._dragX, dy = e.clientY - self._dragY;
        self._dragX = e.clientX; self._dragY = e.clientY;
        self.addLook(dx * 1.15, dy * 1.15, 1);
      }
    });
    cv.addEventListener('wheel', function (e) {
      if (!self.inputEnabled) return;
      e.preventDefault();
      self.cycleWeapon(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    document.addEventListener('pointerlockchange', function () {
      if (document.pointerLockElement !== cv && self.live && self.inputEnabled) self._cb('onPointerUnlock');
    });
  };

  /** Attach the touch look surface (right side of the HUD). */
  KwEngine.prototype.attachTouchLook = function (el) {
    if (!el || this.lookEl === el) return;
    const self = this;
    this.lookEl = el;
    el.addEventListener('pointerdown', function (e) {
      if (!self.inputEnabled) return;
      if (self._lookPointer !== null) return;
      self._lookPointer = e.pointerId; self._lookX = e.clientX; self._lookY = e.clientY;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    el.addEventListener('pointermove', function (e) {
      if (self._lookPointer !== e.pointerId || !self.inputEnabled) return;
      const dx = e.clientX - self._lookX, dy = e.clientY - self._lookY;
      self._lookX = e.clientX; self._lookY = e.clientY;
      self.addLook(dx * 2.6, dy * 2.6, 1);
      e.preventDefault();
    });
    const end = function (e) {
      if (self._lookPointer === e.pointerId) self._lookPointer = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  };

  KwEngine.prototype.setLive = function (on) {
    this.live = !!on;
    if (!on) { this.fireHeld = false; this.firePressed = false; this.moveInput.x = 0; this.moveInput.y = 0; }
  };
  KwEngine.prototype.setInputEnabled = function (on) {
    this.inputEnabled = !!on;
    if (!on) { this.fireHeld = false; this.firePressed = false; this.setAds(false); this.moveInput.x = 0; this.moveInput.y = 0; }
    if (on && this.canvas && !this.touchMode && document.pointerLockElement !== this.canvas) {
      try { if (this.canvas.requestPointerLock) this.canvas.requestPointerLock(); } catch (e) { /* ignore */ }
    }
  };
  KwEngine.prototype.releasePointerLock = function () {
    try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
  };
  KwEngine.prototype.setSensitivity = function (v) {
    this.sens = clamp(Number(v) || 1, 0.3, 2.5);
    try { localStorage.setItem('kw_sens', String(this.sens)); } catch (e) { /* ignore */ }
  };
  KwEngine.prototype.setMoveInput = function (x, y) {
    this.moveInput.x = clamp(Number(x) || 0, -1, 1);
    this.moveInput.y = clamp(Number(y) || 0, -1, 1);
  };
  KwEngine.prototype.setSprint = function (on) { this.touchSprint = !!on; };
  KwEngine.prototype.addLook = function (dx, dy) {
    if (this.mode === 'ar' && root.KWAr) {
      root.KWAr.addTouchLook(dx, dy, this.sens);
    }
    const p = this.player;
    if (!p.alive || !this.inputEnabled) return;
    const baseFov = this.mode === 'ar' ? 62 : BASE_FOV;
    const scale = this.sens * 0.0023 * clamp(this.fov / baseFov, 0.26, 1);
    p.yaw -= dx * scale;
    p.pitch -= dy * scale;
    p.pitch = clamp(p.pitch, -1.42, 1.42);
    if (p.yaw > Math.PI * 4 || p.yaw < -Math.PI * 4) p.yaw = p.yaw % (Math.PI * 2);
    this.lookDX += dx; this.lookDY += dy;
  };
  KwEngine.prototype.setFireHeld = function (on) {
    if (on && !this.fireHeld && this.inputEnabled) this.firePressed = true;
    this.fireHeld = !!on && !!this.inputEnabled;
  };
  KwEngine.prototype.pressFire = function () {
    if (this.inputEnabled) this.firePressed = true;
  };
  KwEngine.prototype.setAds = function (on) {
    const want = !!on && this.inputEnabled && this.player.alive && this.live && !this.pendingWeapon;
    this.ads = want;
  };
  KwEngine.prototype.jump = function () {
    if (!this.player.alive || !this.inputEnabled) return;
    if (this.player.y <= 0.001) { this.jumpQueued = true; }
  };

  // ------------------------------------------------------------------ weapons (local)
  KwEngine.prototype._showGun = function (id, force) {
    const self = this;
    if (!force && this._gunShown === id) return;
    this._gunShown = id;
    S.WEAPON_ORDER.forEach(function (wid) {
      const m = self.guns[wid];
      if (!m) return;
      m.group.visible = wid === id;
      if (wid !== id && m.flash) m.flash.visible = false;
    });
  };

  KwEngine.prototype.selectWeapon = function (id, silent) {
    if (!S.WEAPON_MAP[id] || !this.player.alive) return false;
    if (this.pendingWeapon ? this.pendingWeapon === id : this.weapon === id) return false;
    this.pendingWeapon = id;
    this.reloading = false;
    this.ads = false;
    this.switchStart = this.time;
    this.switchUntil = this.time + 340;
    this._swapped = false;
    if (!silent && this.sound) this.sound.equip();
    return true;
  };

  KwEngine.prototype.cycleWeapon = function (dir) {
    const order = S.WEAPON_ORDER;
    const cur = this.pendingWeapon || this.weapon;
    let idx = order.indexOf(cur);
    if (idx < 0) idx = 0;
    for (let k = 0; k < order.length; k++) {
      idx = (idx + (dir || 1) + order.length) % order.length;
      const next = order[idx];
      if (next !== cur) { this.selectWeapon(next); return; }
    }
  };

  KwEngine.prototype.reload = function () {
    if (!this.player.alive || !this.live || !this.inputEnabled) return;
    const w = S.WEAPON_MAP[this.weapon];
    if (this.reloading || this.pendingWeapon || this.ammo[w.id] >= w.mag) return;
    this.reloading = true;
    this.ads = false;
    this.reloadStart = this.time;
    this.reloadEnd = this.time + w.reload * 1000;
    if (this.sound) this.sound.reload(w.reload);
  };

  // ------------------------------------------------------------------ player update
  KwEngine.prototype._updatePlayer = function (dt, now) {
    const p = this.player;
    const self = this;
    // timers
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.7);
    if (this.hitMarker > 0) this.hitMarker = Math.max(0, this.hitMarker - dt);
    this.kick = damp(this.kick, 0, 15, dt);
    this.shake = damp(this.shake, 0, 7.5, dt);
    this._shakeP = (Math.random() - 0.5) * this.shake * 0.03;
    this._shakeY = (Math.random() - 0.5) * this.shake * 0.03;
    this._shakeR = (Math.random() - 0.5) * this.shake * 0.04;
    this.lookDX = damp(this.lookDX, 0, 14, dt);
    this.lookDY = damp(this.lookDY, 0, 14, dt);
    this.bloom = Math.max(0, this.bloom - dt * (2.1 + this.bloom * 2.6));

    // weapon timers
    if (this.reloading && now >= this.reloadEnd) {
      this.reloading = false;
      const cw = S.WEAPON_MAP[this.weapon];
      this.ammo[cw.id] = cw.mag;
    }
    if (this.pendingWeapon) {
      const t = (now - this.switchStart) / Math.max(1, this.switchUntil - this.switchStart);
      if (t >= 0.42 && !this._swapped) {
        this._swapped = true;
        this.weapon = this.pendingWeapon;
        this._showGun(this.weapon);
        this._cb('onWeaponChange', this.weapon);
      }
      if (t >= 1) { this.pendingWeapon = null; this._swapped = false; }
    }

    if (!p.alive) {
      this.moveAmt = damp(this.moveAmt, 0, 8, dt);
      this.fireHeld = false; this.firePressed = false;
      return;
    }

    // movement input
    const k = this.keys;
    let ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + this.moveInput.x;
    let iy = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + this.moveInput.y;
    const il = Math.hypot(ix, iy);
    if (il > 1) { ix /= il; iy /= il; }
    const sprint = (k.ShiftLeft || k.ShiftRight || this.touchSprint) && iy > 0.25;
    const wdef = S.WEAPON_MAP[this.weapon];
    let speed = 6.1;
    if (sprint) speed *= 1.22;
    if (this.adsT > 0.3) speed *= 0.7;
    if (this.reloading || this.pendingWeapon) speed *= 0.9;
    if (k.KeyC) speed *= 0.55;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const tvx = (fx * iy + rx * ix) * speed;
    const tvz = (fz * iy + rz * ix) * speed;
    this.vx = damp(this.vx, tvx, 13, dt);
    this.vz = damp(this.vz, tvz, 13, dt);
    p.x += this.vx * dt; p.z += this.vz * dt;
    if (this.mode !== 'ar') {
      this._resolveCircle(p, 0.42);
    }

    // jump / gravity
    if (this.jumpQueued) {
      if (p.y <= 0.001) { p.vy = 5.6; this._cb('onJump'); }
      this.jumpQueued = false;
    }
    if (p.y > 0 || p.vy > 0) {
      p.vy -= 15.5 * dt;
      p.y += p.vy * dt;
      if (p.y <= 0) { p.y = 0; p.vy = 0; }
    }
    const grounded = p.y <= 0.001;
    const hspeed = Math.hypot(this.vx, this.vz);
    const targetMove = grounded && hspeed > 0.6 ? clamp(hspeed / 6.1, 0, 1.15) : 0;
    this.moveAmt = damp(this.moveAmt, targetMove, 10, dt);
    if (grounded) {
      this.bobPhase += dt * (4.6 + hspeed * 1.15) * (this.moveAmt > 0.05 ? 1 : 0.25);
      this.bobY = Math.sin(this.bobPhase * 2) * 0.026 * this.moveAmt;
      // footstep thump while sprinting/moving
      if (this.moveAmt > 0.5) {
        this.stepTimer -= dt * (sprint ? 1.5 : 1.15);
        if (this.stepTimer <= 0) {
          this.stepTimer = 0.36;
          if (this.sound && this.sound.step) this.sound.step(sprint ? 0.55 : 0.38);
        }
      }
    } else {
      this.bobY = damp(this.bobY, 0, 10, dt);
    }

    // recoil recovery
    this.recoilPitch = damp(this.recoilPitch, 0, 8, dt);
    this.recoilYaw = damp(this.recoilYaw, 0, 8, dt);
    if (p.pitch > 1.42) p.pitch = 1.42; else if (p.pitch < -1.42) p.pitch = -1.42;

    // ADS state
    const wantAds = this.ads && !this.reloading && !this.pendingWeapon && this.moveAmt < 0.2 ? true : (this.ads && !this.reloading && !this.pendingWeapon);
    this.adsT = damp(this.adsT, wantAds ? 1 : 0, 15, dt);
    if (this.moveAmt > 0.95 && sprint) { this.ads = false; }

    // firing (1 tap = 1 crisp shot step; holding auto weapons fires at weapon RPM)
    if (this.inputEnabled) {
      if (wdef.auto) {
        if (this.fireHeld || this.firePressed) {
          this.tryFire(now);
          if (!this.fireHeld) this.firePressed = false;
        }
      } else if (this.firePressed) {
        this.tryFire(now);
        this.firePressed = false;
      }
      // semi-auto held without a new press must not queue shots
      if (!wdef.auto && !this.fireHeld) this.firePressed = false;
    } else {
      this.firePressed = false;
    }
  };

  KwEngine.prototype.setMode = function (mode) {
    this.mode = mode === 'ar' ? 'ar' : 'virtual';
    const isAr = (this.mode === 'ar');
    if (this.worldData && this.worldData.worldGroup) {
      this.worldData.worldGroup.visible = !isAr;
    }
    if (this.worldMeshes) {
      this.worldMeshes.forEach(function (m) { m.visible = !isAr; });
    }
    if (isAr) {
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
    } else {
      if (this.worldData && this.worldData.worldGroup && this.worldData.worldGroup.userData) {
        this.scene.background = this.worldData.worldGroup.userData.sky || null;
        this.scene.fog = this.worldData.worldGroup.userData.fog || null;
      }
      this.renderer.setClearColor(0x0b1019, 1);
    }
  };

  // ------------------------------------------------------------------ camera + view model
  KwEngine.prototype._updateCamera = function (dt, now) {
    const p = this.player;
    const cam = this.camera;
    const isAr = (this.mode === 'ar');
    const baseFov = isAr ? 62 : BASE_FOV;

    if (isAr && root.KWAr && root.KWAr.isArActive()) {
      const arEuler = root.KWAr.getEuler();
      p.yaw = arEuler.y;
      p.pitch = arEuler.x;
      if (p.alive) {
        cam.position.set(p.x, EYE + p.y + this.bobY, p.z);
        cam.rotation.set(p.pitch + this.recoilPitch + this._shakeP, p.yaw + this.recoilYaw + this._shakeY, arEuler.z + this._shakeR, 'YXZ');
      } else {
        const k = clamp((now - this.deathStart) / 520, 0, 1);
        const e = 1 - (1 - k) * (1 - k);
        cam.position.set(p.x, lerp(EYE + p.y, 0.55, e), p.z);
        cam.rotation.set(lerp(p.pitch, 0.22, e), p.yaw, lerp(0, 0.55, e), 'YXZ');
      }
    } else {
      if (p.alive) {
        cam.position.set(p.x, EYE + p.y + this.bobY, p.z);
        cam.rotation.set(p.pitch + this.recoilPitch + this._shakeP, p.yaw + this.recoilYaw + this._shakeY, this._shakeR, 'YXZ');
      } else {
        const k = clamp((now - this.deathStart) / 520, 0, 1);
        const e = 1 - (1 - k) * (1 - k);
        cam.position.set(p.x, lerp(EYE + p.y, 0.55, e), p.z);
        cam.rotation.set(lerp(p.pitch, 0.22, e), p.yaw, lerp(0, 0.55, e), 'YXZ');
      }
    }

    const wdef = S.WEAPON_MAP[this.weapon];
    const targetFov = (p.alive ? lerp(baseFov, wdef.zoomFov * (baseFov / BASE_FOV), this.adsT) : baseFov);
    this.fov = damp(this.fov, targetFov, 14, dt);
    if (Math.abs(cam.fov - this.fov) > 0.02) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    if (isAr && root.KWAr) { root.KWAr.setFovZoom(this.fov); }
  };

  KwEngine.prototype._updateViewModel = function (dt, now) {
    const wdef = S.WEAPON_MAP[this.weapon];
    const model = this.guns[this.weapon];
    const p = this.player;
    const visible = p.alive;
    this.gunRoot.visible = visible && !(this.weapon === 'sniper' && this.adsT > 0.62);
    if (!visible || !model) return;

    // hide stale flashes & decay dynamic muzzle flash light
    if (this.muzzleLight) {
      if (this.muzzleLightLife > 0) {
        this.muzzleLightLife = Math.max(0, this.muzzleLightLife - dt);
        this.muzzleLight.intensity = (this.muzzleLightLife / 0.055) * 6.5;
      } else {
        this.muzzleLight.intensity = 0;
      }
    }
    S.WEAPON_ORDER.forEach(function (id) {
      const m = this.guns[id];
      const hide = (id !== this.weapon || now > this.flashUntil);
      if (m.flash && m.flash.visible && hide) m.flash.visible = false;
      if (m.flashCore && m.flashCore.visible && hide) m.flashCore.visible = false;
    }, this);

    const adsT = this.adsT;
    const adsPos = model.ads || this._v2.set(0, -0.16, -0.36);
    const pos = this._v1.copy(this._hip).lerp(adsPos, adsT);
    let rx = lerp(0.035, 0, adsT), ry = lerp(0.06, 0, adsT), rz = 0;

    // sway from look motion
    const sw = 1 - 0.72 * adsT;
    pos.x += clamp(-this.lookDX, -60, 60) * 0.00055 * sw;
    pos.y += clamp(this.lookDY, -60, 60) * 0.00045 * sw;
    ry += clamp(this.lookDX, -60, 60) * 0.0011 * sw;
    rx += clamp(this.lookDY, -60, 60) * 0.0009 * sw;

    // walk bob
    const bobK = this.moveAmt * (1 - 0.8 * adsT);
    pos.x += Math.sin(this.bobPhase) * 0.012 * bobK;
    pos.y += -Math.abs(Math.cos(this.bobPhase)) * 0.011 * bobK;

    // recoil kick + muzzle rise
    pos.z += this.kick * 0.05;
    rx += this.kick * 0.085;
    pos.y += this.kick * 0.008;

    // mechanical slide / bolt / pump blowback animation on every shot!
    if (model.slide) {
      model.slide.position.z = (model.slideRestZ || 0) + Math.min(0.068, this.kick * 0.052);
    }

    // reload animation
    if (this.reloading) {
      const t = clamp((now - this.reloadStart) / Math.max(1, this.reloadEnd - this.reloadStart), 0, 1);
      const s = Math.sin(Math.PI * t);
      pos.y -= s * 0.13; pos.x -= s * 0.03; pos.z -= s * 0.02;
      rx -= s * 0.55; rz += s * 0.42; ry += s * 0.18;
    }
    // switch (equip) dip
    if (this.pendingWeapon) {
      const t = clamp((now - this.switchStart) / Math.max(1, this.switchUntil - this.switchStart), 0, 1);
      const s = Math.sin(Math.PI * t);
      pos.y -= s * 0.24; rx -= s * 0.5;
    }
    // landing dip while airborne
    if (p.y > 0.02) { pos.y -= 0.015; }

    model.group.position.copy(pos);
    model.group.rotation.set(rx, ry, rz);
  };

  // ------------------------------------------------------------------ frame loop
  KwEngine.prototype._updateWorld = function (dt, now) {
    const wd = this.worldData;
    if (wd) {
      const orb = wd.coreOrb;
      if (orb) { orb.rotation.y += dt * 0.9; orb.position.y = 3.4 + 1.35 + Math.sin(now * 0.0022) * 0.16; }
      const halo = wd.coreHalo;
      if (halo) { halo.rotation.z += dt * 0.7; halo.position.y = orb ? orb.position.y : 4.75; }
      if (wd.coreLight) wd.coreLight.intensity = 58 + Math.sin(now * 0.004) * 8;
      if (wd.dust && wd.dust.visible) wd.dust.rotation.y += dt * 0.012;
    }
  };

  KwEngine.prototype.setGraphicsPreset = function (preset) {
    const allowed = { auto: 1, low: 1, medium: 1, high: 1, ultra: 1 };
    const p = allowed[preset] ? preset : 'auto';
    this.graphicsPreset = p;
    try { localStorage.setItem('kw_graphics', p); } catch (e) {}
    const isMobile = (typeof navigator !== 'undefined') && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    const eff = p === 'auto' ? (this.lite ? 'low' : (isMobile ? 'medium' : 'high')) : p;
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const cfg = {
      low:    { pr: 0.68, maxPR: 0.78, shadows: false, dust: false, exposure: 1.15, shadowSize: 512 },
      medium: { pr: Math.min(dpr, 0.98), maxPR: Math.min(dpr, 1.1), shadows: false, dust: false, exposure: 1.18, shadowSize: 512 },
      high:   { pr: Math.min(dpr, 1.25), maxPR: Math.min(dpr, 1.35), shadows: false, dust: true, exposure: 1.22, shadowSize: 1024 },
      ultra:  { pr: Math.min(dpr, 1.65), maxPR: Math.min(dpr, 1.75), shadows: !this.lite, dust: true, exposure: 1.24, shadowSize: 1024 }
    }[eff] || { pr: 0.98, maxPR: 1.1, shadows: false, dust: false, exposure: 1.18, shadowSize: 512 };

    this.maxPR = cfg.maxPR;
    this.pr = cfg.pr;
    if (this.renderer) {
      this.renderer.setPixelRatio(this.pr);
      if ('toneMappingExposure' in this.renderer) this.renderer.toneMappingExposure = cfg.exposure;
      if (this.renderer.shadowMap) {
        this.renderer.shadowMap.enabled = !!cfg.shadows;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    if (this.worldData) {
      if (this.worldData.dust) this.worldData.dust.visible = !!cfg.dust;
      if (this.worldData.sun) {
        this.worldData.sun.castShadow = !!cfg.shadows;
        if (cfg.shadows && this.worldData.sun.shadow) {
          this.worldData.sun.shadow.mapSize.set(cfg.shadowSize, cfg.shadowSize);
          if (this.worldData.sun.shadow.map) { this.worldData.sun.shadow.map.dispose(); this.worldData.sun.shadow.map = null; }
        }
      }
    }
    if (this.canvas && this.canvas.width && this.resize) this.resize();
    return eff;
  };

  KwEngine.prototype._render = function () {
    if (this._ctxLost) return;
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.gunRoot.visible) {
      r.clearDepth();
      r.render(this.gunScene, this.gunCam);
    }
  };

  KwEngine.prototype._adapt = function (now, dt) {
    this._frameAcc += dt; this._frameCount++;
    if (this._frameAcc >= 0.75) {
      this.fps = Math.round(this._frameCount / this._frameAcc);
      this._frameAcc = 0; this._frameCount = 0;
      if (now > this._adaptCooldown) {
        if (this.fps < 26 && this.pr > 0.4) {
          this.pr = Math.max(0.4, this.pr - 0.12);
          this._adaptCooldown = now + 1200;
          this.resize();
        } else if (this.fps > 54 && this.pr < this.maxPR - 0.02) {
          this.pr = Math.min(this.maxPR, this.pr + 0.08);
          this._adaptCooldown = now + 2500;
          this.resize();
        }
      }
    }
  };

  KwEngine.prototype._tick = function (now) {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
    this.lastT = now;
    this.time = now;
    if (this.live) {
      this._updatePlayer(dt, now);
      if (this.botEnabled) this._updateBots(dt, now);
    } else {
      this._shakeP = this._shakeY = this._shakeR = 0;
    }
    this._updateAvatars(dt, now);
    this._updateViewModel(dt, now);
    this._updateEffects(dt);
    this._updateRockets(dt);
    this._updateWorld(dt, now);
    this._updateCamera(dt, now);
    this._render();
    this._adapt(now, dt);
    this.raf = requestAnimationFrame(this._tick);
  };

  // ------------------------------------------------------------------ local state helpers (called by app.js)
  KwEngine.prototype.setLocalHp = function (hp) { this.player.hp = clamp(Number(hp) || 0, 0, 100); };
  KwEngine.prototype.hurtFrom = function (attackerId, amount, head) {
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.35 + (Number(amount) || 0) / 45);
    const av = this.avatars.get(attackerId);
    const p = this.player;
    if (av) {
      const dx = av.x - p.x, dz = av.z - p.z, L = Math.hypot(dx, dz) || 1;
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      this.hurtDir = Math.atan2((dx * rx + dz * rz) / L, (dx * fx + dz * fz) / L);
    }
    this.addShake(head ? 0.22 : 0.12);
    if (this.sound) this.sound.hurt();
  };
  KwEngine.prototype.showHitMarker = function (head, kill) {
    this.hitMarker = kill ? 0.5 : 0.24;
    this.hitMarkerKill = !!kill;
    this.hitMarkerHead = !!head;
  };
  KwEngine.prototype.killLocal = function () {
    const p = this.player;
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    this.deathStart = this.time;
    this.fireHeld = false; this.firePressed = false; this.ads = false; this.reloading = false; this.pendingWeapon = null;
    this.moveInput.x = 0; this.moveInput.y = 0; this.touchSprint = false;
    this.vx = 0; this.vz = 0;
    this.adjustDeadCamYaw();
    // Note: death sound is played by app.js onLocalDamage to avoid double-play.
  };
  KwEngine.prototype.adjustDeadCamYaw = function () { /* reserved */ };
  KwEngine.prototype.respawnLocal = function (spawn) {
    const p = this.player;
    const isAr = (this.mode === 'ar');
    const sp = isAr ? { x: 0, z: 0, yaw: 0 } : (spawn || S.SPAWN_POINTS[0]);
    p.x = sp.x; p.z = sp.z; p.y = 0; p.vy = 0;
    p.yaw = sp.yaw || S.lookYaw(-sp.x, -sp.z); p.pitch = 0;
    p.hp = 100; p.alive = true;
    const self = this;
    S.WEAPON_ORDER.forEach(function (id) { self.ammo[id] = S.WEAPON_MAP[id].mag; });
    this.reloading = false; this.pendingWeapon = null; this._swapped = false;
    this.recoilPitch = 0; this.recoilYaw = 0; this.bloom = 0; this.kick = 0; this.hurtFlash = 0; this.adsT = 0; this.ads = false;
    this.vx = 0; this.vz = 0; this.moveAmt = 0; this.bobY = 0; this.deathStart = 0;
    this.moveInput.x = 0; this.moveInput.y = 0; this.touchSprint = false;
    this._showGun(this.weapon, true);
    if (this.sound) this.sound.spawn();
    if (this.scene) this._spawnLocalSpawnFx(sp.x, sp.z);
  };
  KwEngine.prototype._spawnLocalSpawnFx = function (x, z) {
    const glow = A.glowTexture();
    const mat = new THREE.SpriteMaterial({ map: glow, color: this.selfColor || '#ffb347', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, 1.0, z); sp.scale.set(1.2, 1.4, 1);
    this._addEffect(sp, 0.5, function (e, t) { const s = lerp(1.3, 0.3, t); sp.scale.set(s * 1.6, lerp(0.3, 3.2, t), 1); mat.opacity = 0.85 * (1 - t); }, function () { mat.dispose(); });
  };

  KwEngine.prototype.spawnLaserTracer = function (fromPos, toPos, colorHex) {
    if (!fromPos || !toPos) return;
    this._spawnTracer(fromPos, toPos, colorHex || '#ff4d5e', 0.025, 0.08);
  };

  KwEngine.prototype.getHudState = function () {
    const w = S.WEAPON_MAP[this.weapon];
    const p = this.player;
    const spread = w.spread * (this.ads ? 0.42 : 1) * (1 + this.bloom * 0.95) + this.moveAmt * 2.4 + (p.y > 0.05 ? 3.5 : 0);

    let targetLock = !!this._cachedTargetLock;
    const nowT = this.time || 0;
    if (p.alive && this.inputEnabled && (!this._lastLockRayT || nowT - this._lastLockRayT >= 90 || nowT < this._lastLockRayT)) {
      this._lastLockRayT = nowT;
      const basis = this._aimBasis();
      if (this.mode === 'ar' && !this.arTagMode && root.KWAREnemies) {
        this._ray.set(basis.origin, basis.forward);
        targetLock = !!root.KWAREnemies.checkRaycast(this._ray);
      } else if (this.avatars && this.avatars.size > 0 && this._castRay) {
        const lockHit = this._castRay(basis.origin, basis.forward, 90, true);
        targetLock = !!(lockHit && lockHit.isAvatar);
      } else {
        targetLock = false;
      }
      this._cachedTargetLock = targetLock;
    }

    return {
      alive: p.alive, hp: Math.round(p.hp), weapon: this.weapon, weaponName: w.name, weaponClass: w.cls, weaponColor: w.color,
      ammo: this.ammo[this.weapon], mag: w.mag,
      reloading: this.reloading,
      reloadPct: this.reloading ? clamp((this.time - this.reloadStart) / Math.max(1, this.reloadEnd - this.reloadStart), 0, 1) : 0,
      switching: !!this.pendingWeapon,
      ads: this.ads && p.alive, adsT: this.adsT,
      targetLock: targetLock,
      zoom: this.weapon === 'sniper' && this.adsT > 0.62 && p.alive,
      hitMarker: this.hitMarker, hitKill: this.hitMarkerKill, hitHead: this.hitMarkerHead,
      hurtFlash: this.hurtFlash, hurtDir: this.hurtDir,
      spreadPx: clamp(4 + spread * 3.0, 4, 46),
      x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, fps: this.fps,
      lowPower: this.lowPower, mode: this.mode
    };
  };

  root.KwEngine = KwEngine;
})(typeof self !== 'undefined' ? self : window);
