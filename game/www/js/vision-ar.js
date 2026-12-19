/*
 * Kuriniji War — vision-ar.js (Upgraded Multi-Cue Offline AR Object / Shooter Detector)
 *
 * Analyzes the live rear-camera <video> feed on a fast 128x96 offscreen canvas (~20 Hz)
 * with zero external libraries or cloud calls:
 *   1. 4-Quadrant camera-compensated motion detection (cancels handheld tilt/panning)
 *   2. Adaptive slow background EMA model (keeps locking a person who pauses briefly to aim!)
 *   3. Vivid team-color / optical beacon detection (high saturation + dynamic own-color exclusion)
 *   4. YCbCr human skin-tone cue (faces / hands holding phones) + vertical silhouette bonus
 *   5. White glare rejection & 2-cell coherence filter (stops lamps & blank-wall noise)
 *   6. Strict NO-WALLHACK occlusion gate: drops cleanly to visible=false behind cover/blank walls.
 */
(function (root) {
  'use strict';

  const W = 128;
  const H = 96;
  const GW = 16; // 8 px per cell
  const GH = 12; // 8 px per cell
  const CELL_W = W / GW;
  const CELL_H = H / GH;

  const BEACON_COLORS = [
    { name: 'CYAN',   r: 0,   g: 229, b: 255, hex: '#00e5ff' },
    { name: 'ORANGE', r: 255, g: 106, b: 61,  hex: '#ff6a3d' },
    { name: 'RED',    r: 255, g: 59,  b: 92,  hex: '#ff3b5c' },
    { name: 'GREEN',  r: 34,  g: 229, b: 120, hex: '#22e578' },
    { name: 'GOLD',   r: 255, g: 196, b: 48,  hex: '#ffc430' },
    { name: 'VIOLET', r: 176, g: 92,  b: 255, hex: '#b05cff' }
  ];

  const state = {
    enabled: false,
    canvas: null,
    ctx: null,
    prevLuma: null,
    bgLuma: null,
    lastRunAt: 0,
    lastSeenAt: 0,
    avgBrightness: 120,
    target: {
      visible: false,
      inCrosshair: false,
      nx: 0.5, ny: 0.5,
      nw: 0.16, nh: 0.28,
      conf: 0,
      kind: 'NONE', // 'BEACON' | 'PERSON' | 'SHOOTER' | 'NONE'
      colorHex: '#ff3b5c',
      targetId: '',
      targetName: '',
      label: ''
    },
    rosterPlayers: [], // [{ id, name, hex, r, g, b }]
    beaconEnabled: false,
    beaconColor: '#ff3b5c',
    _smooth: { nx: 0.5, ny: 0.5, nw: 0.16, nh: 0.28 }
  };

  function hexToRgb(hex) {
    const m = String(hex || '').trim().match(/^#?([0-9a-fA-F]{6})$/);
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
  }

  /** Register real online opponents so beacon locks map EXACTLY to the aimed playerId! */
  function setRosterPlayers(lineup, selfId) {
    const out = [];
    (lineup || []).forEach(function (p) {
      if (!p || !p.id || p.id === selfId) return;
      const rgb = hexToRgb(p.color || '');
      if (!rgb) return;
      out.push({ id: p.id, name: String(p.name || 'Opponent'), hex: String(p.color), r: rgb.r, g: rgb.g, b: rgb.b });
    });
    state.rosterPlayers = out;
  }

  function ensureCanvas() {
    if (state.canvas) return true;
    if (typeof document === 'undefined') return false;
    state.canvas = document.createElement('canvas');
    state.canvas.width = W;
    state.canvas.height = H;
    state.ctx = state.canvas.getContext('2d', { willReadFrequently: true });
    return !!state.ctx;
  }

  function reset() {
    state.prevLuma = null;
    state.bgLuma = null;
    state.lastRunAt = 0;
    state.lastSeenAt = 0;
    state.target.visible = false;
    state.target.inCrosshair = false;
    state.target.conf = 0;
    state.target.kind = 'NONE';
    state.target.targetId = '';
    state.target.targetName = '';
    state.target.label = '';
  }

  function setEnabled(on) {
    const next = !!on;
    if (next !== state.enabled || !next) reset();
    state.enabled = next;
  }

  function colorMatchScore(r, g, b, ownHex) {
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const sat = max - min;
    if (max < 125 || sat < 64) return null; // reject neutral walls, shadows, glare

    // Priority 1: Match EXACT online opponent roster colors -> locks to specific playerId!
    if (state.rosterPlayers && state.rosterPlayers.length > 0) {
      let bestP = null;
      let bestD = 92; // tight enough so wrong colors never mis-target another friend
      for (let i = 0; i < state.rosterPlayers.length; i++) {
        const pl = state.rosterPlayers[i];
        const dr = r - pl.r, dg = g - pl.g, db = b - pl.b;
        const d = Math.sqrt(dr * dr + dg * dg + db * db);
        if (d < bestD) { bestD = d; bestP = pl; }
      }
      if (!bestP) return null;
      return {
        color: { name: bestP.name.toUpperCase(), hex: bestP.hex },
        targetId: bestP.id,
        targetName: bestP.name,
        score: 1 - bestD / 115
      };
    }

    // Fallback (solo / offline camera preview)
    let best = null;
    let bestDist = 112;
    for (let i = 0; i < BEACON_COLORS.length; i++) {
      const bc = BEACON_COLORS[i];
      if (ownHex && bc.hex.toLowerCase() === ownHex.toLowerCase()) continue;
      const dr = r - bc.r, dg = g - bc.g, db = b - bc.b;
      const d = Math.sqrt(dr * dr + dg * dg + db * db);
      if (d < bestDist) { bestDist = d; best = bc; }
    }
    return best ? { color: best, targetId: '', targetName: '', score: 1 - bestDist / 128 } : null;
  }

  /** Lightweight YCbCr human skin-tone detector (works across diverse skin tones indoors & out). */
  function isSkinPixel(r, g, b, luma) {
    if (luma < 52 || luma > 240) return false;
    if (r < 60 || g < 35) return false;
    const cb = 128 + (-0.168736 * r - 0.331264 * g + 0.5 * b);
    const cr = 128 + (0.5 * r - 0.418688 * g - 0.081312 * b);
    return cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
  }

  function analyze(videoEl, now, ownColorHex) {
    if (!state.enabled || !videoEl || videoEl.readyState < 2) {
      state.target.visible = false;
      state.target.inCrosshair = false;
      return state.target;
    }
    if (now >= state.lastRunAt && now - state.lastRunAt < 48) return state.target; // ~20 Hz cap for smooth FPS
    if (now < state.lastRunAt) reset();
    state.lastRunAt = now;
    if (!ensureCanvas()) return state.target;

    const ctx = state.ctx;
    try { ctx.drawImage(videoEl, 0, 0, W, H); } catch (e) { return state.target; }

    const img = ctx.getImageData(0, 0, W, H).data;
    const luma = new Uint8Array(W * H);
    let sumLuma = 0;
    for (let i = 0, p = 0; i < W * H; i++, p += 4) {
      const l = (img[p] * 77 + img[p + 1] * 150 + img[p + 2] * 29) >> 8;
      luma[i] = l;
      sumLuma += l;
    }
    state.avgBrightness = sumLuma / (W * H);

    const hasPrev = state.prevLuma !== null;
    if (!state.bgLuma) {
      state.bgLuma = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) state.bgLuma[i] = luma[i];
    }

    // 4-Quadrant global motion shift estimate (robust against handheld tilt/pan)
    const quadDiff = [0, 0, 0, 0];
    const quadCnt = [0, 0, 0, 0];
    let globalDiff = 0;
    if (hasPrev) {
      for (let y = 0; y < H; y += 2) {
        const qy = y < H / 2 ? 0 : 2;
        for (let x = 0; x < W; x += 2) {
          const i = y * W + x;
          const d = Math.abs(luma[i] - state.prevLuma[i]);
          const q = qy + (x < W / 2 ? 0 : 1);
          quadDiff[q] += d;
          quadCnt[q]++;
          globalDiff += d;
        }
      }
      globalDiff /= (W * H / 4);
      for (let q = 0; q < 4; q++) quadDiff[q] = quadCnt[q] ? quadDiff[q] / quadCnt[q] : 0;
    }

    const panTooFast = globalDiff > 26;
    // If panning heavily, quickly reset background model so the new wall becomes background immediately!
    const bgAlpha = panTooFast ? 0.55 : 0.055;
    const brightThresh = Math.min(247, Math.max(205, state.avgBrightness + 88));
    const baseMotionThresh = Math.max(16, Math.min(46, 15 + globalDiff * 1.1));

    const cellMotion = new Float32Array(GW * GH);
    const cellFg     = new Float32Array(GW * GH);
    const cellBeacon = new Float32Array(GW * GH);
    const cellGlow   = new Float32Array(GW * GH);
    const cellSkin   = new Float32Array(GW * GH);
    const cellLuma   = new Float32Array(GW * GH);

    let bestBeaconHex = '#ff3b5c';
    let bestBeaconName = '';
    let bestBeaconId = '';
    let bestBeaconPlayerName = '';
    let topBeaconScore = 0;
    let centerBeaconHits = 0;

    for (let cy = 0; cy < GH; cy++) {
      const qy = cy < GH / 2 ? 0 : 2;
      for (let cx = 0; cx < GW; cx++) {
        const q = qy + (cx < GW / 2 ? 0 : 1);
        const qMotionThresh = Math.max(baseMotionThresh, 13 + quadDiff[q] * 1.25);
        let mHits = 0, fgHits = 0, bScore = 0, gHits = 0, sHits = 0, lSum = 0;
        const x0 = cx * CELL_W, y0 = cy * CELL_H;
        for (let dy = 0; dy < CELL_H; dy += 2) {
          for (let dx = 0; dx < CELL_W; dx += 2) {
            const px = x0 + dx, py = y0 + dy;
            const idx = py * W + px;
            const p = idx * 4;
            const r = img[p], g = img[p + 1], b = img[p + 2];
            const l = luma[idx];
            lSum += l;

            if (l >= brightThresh) gHits++;

            const cm = colorMatchScore(r, g, b, ownColorHex);
            if (cm && cm.score > 0.34) {
              bScore += cm.score;
              // Require real beacon pixels directly inside the center crosshair reticle!
              if (px >= 50 && px <= 78 && py >= 34 && py <= 62) centerBeaconHits++;
              if (cm.score > topBeaconScore) {
                topBeaconScore = cm.score;
                bestBeaconHex = cm.color.hex;
                bestBeaconName = cm.color.name;
                bestBeaconId = cm.targetId || '';
                bestBeaconPlayerName = cm.targetName || '';
              }
            }

            if (isSkinPixel(r, g, b, l)) sHits++;

            if (hasPrev && !panTooFast) {
              if (Math.abs(l - state.prevLuma[idx]) > qMotionThresh) mHits++;
              if (Math.abs(l - state.bgLuma[idx]) > 24) fgHits++;
            }
          }
        }
        const ci = cy * GW + cx;
        cellMotion[ci] = mHits / 16;
        cellFg[ci]     = fgHits / 16;
        cellBeacon[ci] = bScore / 9;
        cellGlow[ci]   = gHits / 16;
        cellSkin[ci]   = sHits / 16;
        cellLuma[ci]   = lSum / 16;
      }
    }

    // Update adaptive background EMA
    for (let i = 0; i < W * H; i++) {
      state.bgLuma[i] += (luma[i] - state.bgLuma[i]) * bgAlpha;
    }
    state.prevLuma = luma;

    // Multi-cue scoring with vertical silhouette bonus & overhead glare rejection
    let bestScore = 0;
    let bestCx = -1, bestCy = -1;
    let bestKind = 'NONE';
    const prevBeaconVisible = state.target.visible && state.target.kind === 'BEACON';

    for (let cy = 1; cy < GH - 1; cy++) {
      for (let cx = 1; cx < GW - 1; cx++) {
        const ci = cy * GW + cx;
        // Reject pure ceiling-light / window glare (super bright, zero color saturation, no motion)
        if (cellLuma[ci] > 244 && cellBeacon[ci] < 0.12 && cellMotion[ci] < 0.12) continue;

        const dnx = (cx + 0.5) / GW - 0.5;
        const dny = (cy + 0.5) / GH - 0.5;
        const centerDist = Math.sqrt(dnx * dnx + dny * dny);
        const centerWeight = Math.max(0.38, 1.18 - centerDist * 1.45);

        // Vertical coherence bonus (standing/crouching human body spans vertical cells!)
        const vMotion = (cellMotion[(cy - 1) * GW + cx] + cellMotion[(cy + 1) * GW + cx]) * 0.5;
        const vFg     = (cellFg[(cy - 1) * GW + cx] + cellFg[(cy + 1) * GW + cx]) * 0.5;
        const hMotion = (cellMotion[cy * GW + (cx - 1)] + cellMotion[cy * GW + (cx + 1)]) * 0.5;

        const beaconVal = cellBeacon[ci] * 1.50 + cellGlow[ci] * 0.36;
        const personVal = (cellSkin[ci] * 1.05 + cellFg[ci] * 0.72 + cellMotion[ci] * 0.85) * (cellSkin[ci] > 0.28 && (vFg > 0.20 || vMotion > 0.15) ? 1.35 : 0.0);
        const motionVal = (cellMotion[ci] * 0.95 + cellFg[ci] * 0.55 + vMotion * 0.35);

        // Coherence filter: require neighbor support for non-beacon locks (kills 1-pixel noise)
        const coherent = (vMotion > 0.18 || hMotion > 0.18 || vFg > 0.22);

        // Ghost suppression right where a disappearing beacon just was
        const inPrevBeacon = prevBeaconVisible
          && Math.abs((cx + 0.5) / GW - state.target.nx) < state.target.nw * 0.75
          && Math.abs((cy + 0.5) / GH - state.target.ny) < state.target.nh * 0.75;

        if (beaconVal > 0.52) {
          const sc = beaconVal * centerWeight;
          if (sc > bestScore) { bestScore = sc; bestCx = cx; bestCy = cy; bestKind = 'BEACON'; }
        } else if (!inPrevBeacon && personVal > 0.62 && coherent) {
          const sc = personVal * centerWeight;
          if (sc > bestScore) { bestScore = sc; bestCx = cx; bestCy = cy; bestKind = 'PERSON'; }
        } else if (!inPrevBeacon && motionVal > 0.54 && coherent) {
          const sc = motionVal * centerWeight;
          if (sc > bestScore) { bestScore = sc; bestCx = cx; bestCy = cy; bestKind = 'SHOOTER'; }
        }
      }
    }

    const found = bestScore >= 0.48 && bestCx >= 0;
    if (found) {
      let minX = bestCx, maxX = bestCx, minY = bestCy, maxY = bestCy;
      for (let y = Math.max(0, bestCy - 3); y <= Math.min(GH - 1, bestCy + 4); y++) {
        for (let x = Math.max(0, bestCx - 2); x <= Math.min(GW - 1, bestCx + 2); x++) {
          const ci = y * GW + x;
          const active = bestKind === 'BEACON'
            ? (cellBeacon[ci] > 0.24 || cellGlow[ci] > 0.34)
            : (cellMotion[ci] > 0.24 || cellFg[ci] > 0.28 || (bestKind === 'PERSON' && cellSkin[ci] > 0.22));
          if (active) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      const rawNx = (minX + maxX + 1) / (2 * GW);
      const rawNy = (minY + maxY + 1) / (2 * GH);
      const rawNw = Math.max(0.11, Math.min(0.42, (maxX - minX + 1.4) / GW));
      const rawNh = Math.max(0.18, Math.min(0.68, (maxY - minY + 1.8) / GH));

      const sm = state._smooth;
      const bigJump = Math.abs(rawNx - sm.nx) > 0.12 || Math.abs(rawNy - sm.ny) > 0.12;
      const alpha = (state.target.visible && !bigJump) ? 0.45 : 1.0;
      sm.nx += (rawNx - sm.nx) * alpha;
      sm.ny += (rawNy - sm.ny) * alpha;
      sm.nw += (rawNw - sm.nw) * alpha;
      sm.nh += (rawNh - sm.nh) * alpha;

      const conf = Math.min(99, Math.round(48 + bestScore * 42));
      // STRICT center crosshair lock: target must literally overlap the reticle center!
      const inBoxCenter = Math.abs(0.5 - sm.nx) <= sm.nw * 0.44 && Math.abs(0.5 - sm.ny) <= sm.nh * 0.44;
      const inside = bestKind === 'BEACON'
        ? (inBoxCenter && centerBeaconHits >= 2)
        : inBoxCenter;

      state.lastSeenAt = now;
      state.target.visible = true;
      state.target.inCrosshair = inside;
      state.target.nx = sm.nx;
      state.target.ny = sm.ny;
      state.target.nw = sm.nw;
      state.target.nh = sm.nh;
      state.target.conf = conf;
      state.target.kind = bestKind;
      state.target.targetId = (bestKind === 'BEACON' && inside) ? bestBeaconId : '';
      state.target.targetName = (bestKind === 'BEACON' && inside) ? bestBeaconPlayerName : '';
      state.target.colorHex = bestKind === 'BEACON' ? bestBeaconHex : (bestKind === 'PERSON' ? '#ffb347' : '#ff4d5e');
      state.target.label = bestKind === 'BEACON'
        ? (bestBeaconPlayerName ? bestBeaconPlayerName.toUpperCase() : (bestBeaconName ? (bestBeaconName + ' SHOOTER') : 'BEACON LOCK'))
        : (bestKind === 'PERSON' ? 'PERSON DETECTED' : 'SHOOTER IN SIGHT');
    } else if (now - state.lastSeenAt > 360 || panTooFast) {
      // Strictly hide target when occluded behind cover, blank wall, or whip-panning!
      state.target.visible = false;
      state.target.inCrosshair = false;
      state.target.conf = 0;
      state.target.kind = 'NONE';
      state.target.targetId = '';
      state.target.targetName = '';
      state.target.label = '';
    }

    return state.target;
  }

  const api = {
    state: state,
    setEnabled: setEnabled,
    setRosterPlayers: setRosterPlayers,
    reset: reset,
    analyze: analyze,
    isSkinPixel: isSkinPixel,
    getTarget: function () { return state.target; },
    isVisible: function () { return state.target.visible; },
    isLocked: function () { return state.target.visible && state.target.inCrosshair; }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWVisionAR = api;
})(typeof self !== 'undefined' ? self : globalThis);
