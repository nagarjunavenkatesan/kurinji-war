/*
 * Kuriniji War — combatant avatars (remote players + solo bots).
 * Stylised low-poly operators built from primitives with colour-coded armour,
 * animated limbs while moving, death fall, a third-person weapon prop, hidden
 * head/body hitboxes with userData for raycasting, and a canvas nameplate.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;
  const THREE = root.THREE;

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function createAvatar(opts) {
    const A = root.KWArena;
    const name = S.sanitizeName(opts.name);
    const color = opts.color || '#ffb347';
    const weapon = S.WEAPON_MAP[opts.weapon] ? opts.weapon : S.DEFAULT_WEAPON;

    const armor = new THREE.MeshStandardMaterial({ color: color, roughness: 0.5, metalness: 0.35 });
    const armorDark = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.6, metalness: 0.4 });
    const suit = new THREE.MeshStandardMaterial({ color: 0x272b33, roughness: 0.8, metalness: 0.15 });
    const emissive = new THREE.MeshBasicMaterial({ color: color, toneMapped: false });
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });

    const rootGroup = new THREE.Group();
    const bodyGroup = new THREE.Group();
    rootGroup.add(bodyGroup);

    // ground shadow blob
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.52, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.025;
    rootGroup.add(shadow);

    // legs
    const legGeo = new THREE.BoxGeometry(0.2, 0.8, 0.24);
    const legL = new THREE.Mesh(legGeo, suit); legL.position.set(-0.15, 0.42, 0); bodyGroup.add(legL);
    const legR = new THREE.Mesh(legGeo, suit); legR.position.set(0.15, 0.42, 0); bodyGroup.add(legR);
    const bootGeo = new THREE.BoxGeometry(0.22, 0.14, 0.32);
    const bootL = new THREE.Mesh(bootGeo, armorDark); bootL.position.set(0, -0.38, -0.04); legL.add(bootL);
    const bootR = new THREE.Mesh(bootGeo, armorDark); bootR.position.set(0, -0.38, -0.04); legR.add(bootR);
    // knee pads / thigh accents
    const padGeo = new THREE.BoxGeometry(0.22, 0.16, 0.06);
    const kneeL = new THREE.Mesh(padGeo, armor); kneeL.position.set(0, -0.12, -0.13); legL.add(kneeL);
    const kneeR = new THREE.Mesh(padGeo, armor); kneeR.position.set(0, -0.12, -0.13); legR.add(kneeR);

    // torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), armor); torso.position.set(0, 1.16, 0); bodyGroup.add(torso);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.4), armorDark); chest.position.set(0, 1.23, -0.01); bodyGroup.add(chest);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.02), emissive); strip.position.set(0, 1.3, -0.22); bodyGroup.add(strip);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.12, 0.4), armorDark); belt.position.set(0, 0.83, 0); bodyGroup.add(belt);
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.17, 0.12), armorDark); pouch.position.set(-0.2, 0.8, -0.23); bodyGroup.add(pouch);
    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.2), armorDark); backpack.position.set(0, 1.2, 0.27); bodyGroup.add(backpack);
    const packLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.02), emissive); packLed.position.set(0, 1.34, 0.38); bodyGroup.add(packLed);

    // shoulder pads
    const shoulderGeo = new THREE.SphereGeometry(0.17, 10, 8);
    const shL = new THREE.Mesh(shoulderGeo, armor); shL.position.set(-0.39, 1.42, 0); shL.scale.set(1.05, 0.85, 1.1); bodyGroup.add(shL);
    const shR = new THREE.Mesh(shoulderGeo, armor); shR.position.set(0.39, 1.42, 0); shR.scale.set(1.05, 0.85, 1.1); bodyGroup.add(shR);

    // left arm
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.18), suit); armL.position.set(-0.41, 1.1, -0.04); armL.rotation.x = -0.45; bodyGroup.add(armL);
    const handL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.16), armorDark); handL.position.set(0, -0.36, 0); armL.add(handL);

    // right arm + gun pivot
    const armR = new THREE.Group(); armR.position.set(0.38, 1.38, 0); bodyGroup.add(armR);
    const armRMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.18), suit); armRMesh.position.set(0.02, -0.2, -0.12); armRMesh.rotation.x = -0.6; armR.add(armRMesh);
    const handR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), armorDark); handR.position.set(0.03, -0.37, -0.27); armR.add(handR);
    const gunGroup = new THREE.Group(); gunGroup.position.set(0.03, -0.28, -0.3); armR.add(gunGroup);

    // head
    const headGroup = new THREE.Group(); headGroup.position.set(0, 1.68, 0); bodyGroup.add(headGroup);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 10), armorDark); neck.position.y = -0.19; headGroup.add(neck);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10), armorDark); helmet.scale.set(1, 1.05, 1.05); headGroup.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.085, 0.12), emissive); visor.position.set(0, 0.015, -0.165); headGroup.add(visor);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.055, 0.26), armor); brow.position.set(0, 0.13, -0.06); headGroup.add(brow);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.36), armor); crest.position.set(0, 0.2, 0.01); headGroup.add(crest);
    const comm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.17, 6), armorDark); comm.position.set(0.16, 0.12, 0.06); headGroup.add(comm);

    // hitboxes (invisible alpha=0, reliable raycast on all Three.js versions)
    const headHb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), hitMat);
    headHb.position.set(0, 1.68, 0); headHb.userData.part = 'head'; rootGroup.add(headHb);
    const bodyHb = new THREE.Mesh(new THREE.CapsuleGeometry(0.37, 0.68, 4, 8), hitMat);
    bodyHb.position.set(0, 0.96, 0); bodyHb.userData.part = 'body'; rootGroup.add(bodyHb);

    // nameplate sprite
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.center.set(0.5, 0);
    sprite.scale.set(2.25, 0.675, 1);
    sprite.position.set(0, 2.16, 0);
    sprite.renderOrder = 5;
    rootGroup.add(sprite);

    const av = {
      id: opts.id, name: name, color: color, weapon: weapon, isBot: !!opts.isBot,
      root: rootGroup, body: bodyGroup, head: headGroup, armR: armR, gunGroup: gunGroup,
      legL: legL, legR: legR, armL: armL, strip: strip, visor: visor,
      hitboxes: [headHb, bodyHb], nameSprite: sprite,
      nameCanvas: canvas, nameCtx: ctx, nameTex: tex,
      // state filled in by the engine
      alive: true, hp: 100, x: 0, z: 0, yaw: 0, pitch: 0,
      tx: 0, tz: 0, tyaw: 0, tpitch: 0,
      moving: 0, movePhase: 0, deadT: 0, side: Math.random() < 0.5 ? 1 : -1,
      flash: null, flashUntil: 0,
      _nameSig: '',
      // bot AI fields
      bot: null
    };
    headHb.userData.avatar = av; bodyHb.userData.avatar = av;

    setAvatarWeapon(av, weapon, true);
    refreshNameplate(av, true);
    return av;
  }

  function setAvatarWeapon(av, weaponId, force) {
    if (!force && av.weapon === weaponId) return;
    const w = S.WEAPON_MAP[weaponId] ? weaponId : S.DEFAULT_WEAPON;
    av.weapon = w;
    while (av.gunGroup.children.length) av.gunGroup.remove(av.gunGroup.children[0]);
    const gun = root.KWArena.buildAvatarGun(w, av.color);
    av.gunGroup.add(gun);
    // muzzle flash sprite (shown for ~60 ms when this avatar fires)
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({
      map: root.KWArena.glowTexture(), color: (S.WEAPON_MAP[w] || {}).glow || '#ffd27a',
      transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    fl.scale.set(0.6, 0.6, 1);
    fl.position.set(0, 0.035, w === 'sniper' ? -0.95 : (w === 'pistol' ? -0.32 : -0.65));
    fl.visible = false;
    av.gunGroup.add(fl);
    av.flash = fl;
  }

  function refreshNameplate(av, force) {
    const hp = Math.max(0, Math.min(100, Math.round(av.hp)));
    const sig = av.name + '|' + av.color + '|' + av.weapon + '|' + hp + '|' + (av.alive ? 1 : 0);
    if (!force && sig === av._nameSig) return;
    av._nameSig = sig;
    const g = av.nameCtx, w = 320, h = 96;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(10,12,16,0.78)';
    rr(g, 10, 12, 300, 70, 12); g.fill();
    g.strokeStyle = av.alive ? av.color : '#666a70'; g.lineWidth = 3;
    rr(g, 10, 12, 300, 70, 12); g.stroke();
    g.fillStyle = av.color;
    g.beginPath(); g.arc(34, 35, 8, 0, Math.PI * 2); g.fill();
    g.font = '700 30px Rajdhani, "Segoe UI", Arial, sans-serif';
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = '#fff4e4';
    let label = av.name;
    if (label.length > 12) label = label.slice(0, 12);
    g.fillText(label, 50, 35);
    const wdef = S.WEAPON_MAP[av.weapon];
    g.font = '700 18px Rajdhani, "Segoe UI", Arial, sans-serif';
    g.textAlign = 'right';
    g.fillStyle = hp > 55 ? '#8ef0ff' : (hp > 25 ? '#ffb347' : '#ff5e5e');
    g.fillText(av.alive ? (hp + ' HP') : 'KO', 296, 35);
    // hp bar
    g.fillStyle = 'rgba(255,255,255,0.14)'; rr(g, 24, 58, 272, 12, 5); g.fill();
    const frac = Math.max(0, Math.min(1, hp / 100));
    g.fillStyle = hp > 55 ? av.color : (hp > 25 ? '#ffb347' : '#ff5e5e');
    if (frac > 0) { rr(g, 24, 58, Math.max(10, 272 * frac), 12, 5); g.fill(); }
    av.nameTex.needsUpdate = true;
  }

  function disposeAvatar(av) {
    if (!av) return;
    try {
      av.nameTex.dispose();
      av.root.traverse(function (o) {
        if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose();
        if (o.material && o.material !== undefined) {
          if (Array.isArray(o.material)) o.material.forEach(function (m) { m.dispose(); });
          else o.material.dispose();
        }
      });
    } catch (e) { /* ignore */ }
  }

  root.KWAvatars = { createAvatar: createAvatar, setAvatarWeapon: setAvatarWeapon, refreshNameplate: refreshNameplate, disposeAvatar: disposeAvatar };
})(typeof self !== 'undefined' ? self : window);
