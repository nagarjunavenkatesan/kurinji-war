/*
 * Kuriniji War — hud.js (Landscape Laser Tag HUD & Touch Controls)
 *
 * Implements vertical segmented HP and Ammo gauges, dynamic reticles, ADS zoom scopes,
 * killfeed notifications, hitmarker feedback, damage indicators, and touch controls.
 */
(function (root) {
  'use strict';
  const S = root.KWShared;

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  const state = {
    hp: 100,
    ammo: 30,
    mag: 30,
    weaponName: 'Vector Rifle',
    weaponColor: '#4fd8ff',
    killPillTimer: null,
    bannerTimer: null,
    grenades: 2
  };

  // ------------------------------------------------------------------ Vertical Segmented Ticks Generator (diff-cached for 60 FPS!)
  const _tickSig = {};
  function renderGaugeTicks(containerId, totalTicks, activePct, colorClass) {
    const el = $(containerId);
    if (!el) return;
    const activeCount = Math.round((activePct / 100) * totalTicks);
    const sig = activeCount + '|' + (colorClass || '') + '|' + totalTicks;
    if (_tickSig[containerId] === sig) return;
    _tickSig[containerId] = sig;
    let html = '';
    for (let i = totalTicks - 1; i >= 0; i--) {
      const active = i < activeCount;
      const cls = active ? ('tick active ' + (colorClass || '')) : 'tick';
      html += '<div class="' + cls + '"></div>';
    }
    el.innerHTML = html;
  }

  // ------------------------------------------------------------------ HUD Update Loop
  function update(hs) {
    if (!hs) return;

    // 1. HP Gauge (Left Edge)
    state.hp = hs.hp;
    const hpNum = $('hud-hp-num');
    const hpVal = $('hud-hp-val');
    if (hpNum) hpNum.textContent = hs.hp;
    if (hpVal) hpVal.textContent = hs.hp;

    const hpPct = clamp(hs.hp, 0, 100);
    const hpColorCls = hpPct > 50 ? 'cyan' : hpPct > 25 ? 'orange' : 'danger';
    renderGaugeTicks('hp-ticks-container', 16, hpPct, hpColorCls);

    const hpFill = $('hud-hp-bar-fill');
    if (hpFill) {
      hpFill.style.width = hpPct + '%';
      hpFill.className = 'hp-bar-fill ' + hpColorCls;
    }

    // Low HP Vignette Warning
    const vign = $('hurt-vignette');
    if (vign) {
      if (hs.hp <= 25 && hs.alive) {
        vign.classList.add('low-hp-pulse');
      } else {
        vign.classList.remove('low-hp-pulse');
      }
    }

    // 2. Ammo Gauge (Right Edge)
    const ammoNum = $('hud-ammo-num');
    const ammoVal = $('hud-ammo-val');
    const ammoText = hs.ammo + ' / ' + hs.mag;
    if (ammoNum) ammoNum.textContent = hs.ammo;
    if (ammoVal) ammoVal.textContent = ammoText;

    const ammoPct = clamp((hs.ammo / hs.mag) * 100, 0, 100);
    const ammoColorCls = ammoPct > 25 ? 'cyan' : 'danger';
    renderGaugeTicks('ammo-ticks-container', 12, ammoPct, ammoColorCls);

    const ammoBox = $('hud-ammo-box');
    if (ammoBox) {
      if (ammoPct <= 20) ammoBox.classList.add('ammo-low');
      else ammoBox.classList.remove('ammo-low');
    }

    // Reload Bar
    const rlBar = $('hud-reload-bar');
    if (rlBar) {
      rlBar.style.display = hs.reloading ? 'block' : 'none';
      const rlFill = $('hud-reload-fill');
      if (rlFill) rlFill.style.width = (hs.reloadPct * 100) + '%';
    }

    // 3. Dynamic Crosshair & Lock State
    const ch = $('crosshair');
    if (ch) {
      ch.style.setProperty('--spread', (hs.spreadPx || 8) + 'px');
      ch.classList.toggle('target-lock', !!hs.targetLock);
      ch.classList.toggle('hit', hs.hitMarker > 0);
      ch.classList.toggle('kill', !!hs.hitKill);
      ch.classList.toggle('head', !!hs.hitHead);
    }

    // Scope Overlay (Sniper ADS)
    const scope = $('sniper-scope');
    if (scope) {
      scope.style.display = hs.zoom ? 'flex' : 'none';
    }
  }

  // ------------------------------------------------------------------ Notification Banners & Kill Pill
  function showKillPill(text, isHeadshot) {
    const pill = $('killfeed-pill');
    if (!pill) return;
    if (state.killPillTimer) clearTimeout(state.killPillTimer);

    pill.innerHTML = (isHeadshot ? '<span class="headshot-badge">HEADSHOT</span> ' : '') + text;
    pill.classList.remove('show');
    void pill.offsetWidth; // Trigger reflow
    pill.classList.add('show');

    state.killPillTimer = setTimeout(function () {
      pill.classList.remove('show');
    }, 2400);
  }

  function showBanner(text) {
    const banner = $('streak-banner');
    if (!banner) return;
    if (state.bannerTimer) clearTimeout(state.bannerTimer);

    banner.textContent = text;
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');

    state.bannerTimer = setTimeout(function () {
      banner.classList.remove('show');
    }, 2200);
  }

  function showDamagePopup(amount, isHead, isKill) {
    const layer = $('dmg-popup-layer');
    if (!layer || !amount) return;
    const el = document.createElement('div');
    el.className = 'dmg-popup' + (isKill ? ' kill' : (isHead ? ' crit' : ''));
    const dx = Math.round((Math.random() - 0.5) * 64);
    el.style.setProperty('--dx', dx + 'px');
    el.textContent = (isKill ? 'ELIM -' : (isHead ? 'CRIT -' : '-')) + Math.round(amount);
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 760);
  }

  root.KWHud = {
    update: update,
    showKillPill: showKillPill,
    showBanner: showBanner,
    showDamagePopup: showDamagePopup
  };

})(typeof self !== 'undefined' ? self : window);
