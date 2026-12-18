/*
 * Kuriniji War — vision-ar.js (Real-Time Rear-Camera Shooter Detection & Occlusion Gate)
 *
 * Analyzes the live rear-camera <video> feed on a fast 128x96 offscreen canvas (~18 Hz)
 * with zero external libraries or cloud calls:
 *   1. Camera-compensated motion silhouette detection (global shift subtraction so panning doesn't fake hits)
 *   2. Bright phone-screen / optical team-color beacon detection (locks onto shooters holding phones!)
 *   3. Strict NO-WALLHACK occlusion gate: when a shooter hides behind cover or leaves view,
 *      target.visible drops immediately to false and firing reports "NO TARGET IN SIGHT".
 */
(function (root) {
  'use strict';

  const W = 128;
  const H = 96;
  const GW = 16; // grid cells across (8 px per cell)
  const GH = 12; // grid cells down   (8 px per cell)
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
    lastRunAt: 0,
    lastSeenAt: 0,
    avgBrightness: 120,
    target: {
      visible: false,
      inCrosshair: false,
      nx: 0.5, ny: 0.5, // normalized 0..1 screen coords
      nw: 0.16, nh: 0.28,
      conf: 0,
      kind: 'NONE', // 'BEACON' | 'SHOOTER' | 'NONE'
      colorHex: '#ff3b5c',
      label: ''
    },
    beaconEnabled: false,
    beaconColor: '#ff3b5c',
    _smooth: { nx: 0.5, ny: 0.5, nw: 0.16, nh: 0.28 }
  };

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
    state.lastSeenAt = 0;
    state.target.visible = false;
    state.target.inCrosshair = false;
    state.target.conf = 0;
    state.target.kind = 'NONE';
    state.target.label = '';
  }

  function setEnabled(on) {
    state.enabled = !!on;
    if (!state.enabled) reset();
  }

  function colorMatchScore(r, g, b, ownHex) {
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const sat = max - min;
    if (max < 130 || sat < 72) return null; // skip desaturated walls/skin/shadows

    let best = null;
    let bestDist = 115;
    for (let i = 0; i < BEACON_COLORS.length; i++) {
      const bc = BEACON_COLORS[i];
      if (ownHex && bc.hex.toLowerCase() === ownHex.toLowerCase()) continue;
      const dr = r - bc.r, dg = g - bc.g, db = b - bc.b;
      const d = Math.sqrt(dr * dr + dg * dg + db * db);
      if (d < bestDist) { bestDist = d; best = bc; }
    }
    return best ? { color: best, score: 1 - bestDist / 130 } : null;
  }

  /**
   * Analyze one live rear-camera video frame.
   * Returns state.target (always safe to read every HUD frame).
   */
  function analyze(videoEl, now, ownColorHex) {
    if (!state.enabled || !videoEl || videoEl.readyState < 2) {
      state.target.visible = false;
      state.target.inCrosshair = false;
      return state.target;
    }
    if (now - state.lastRunAt < 52) return state.target; // ~19 Hz cap for silky Android FPS
    state.lastRunAt = now;
    if (!ensureCanvas()) return state.target;

    const ctx = state.ctx;
    try {
      ctx.drawImage(videoEl, 0, 0, W, H);
    } catch (e) {
      return state.target;
    }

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
    // Compute global motion mean so panning your phone cancels out false motion!
    let globalDiff = 0;
    if (hasPrev) {
      for (let i = 0; i < W * H; i += 4) {
        globalDiff += Math.abs(luma[i] - state.prevLuma[i]);
      }
      globalDiff /= (W * H / 4);
    }

    const cellMotion = new Float32Array(GW * GH);
    const cellBeacon = new Float32Array(GW * GH);
    const cellGlow   = new Float32Array(GW * GH);
    let bestBeaconHex = '#ff3b5c';
    let bestBeaconName = '';
    let topBeaconScore = 0;

    // Adaptive thresholds based on room lighting
    const brightThresh = Math.min(248, Math.max(205, state.avgBrightness + 90));
    const motionThresh = Math.max(18, Math.min(48, 16 + globalDiff * 1.15));
    const panTooFast = globalDiff > 28; // ignore wild whip-pans

    for (let cy = 0; cy < GH; cy++) {
      for (let cx = 0; cx < GW; cx++) {
        let mHits = 0, bScore = 0, gHits = 0;
        const x0 = cx * CELL_W, y0 = cy * CELL_H;
        for (let dy = 0; dy < CELL_H; dy += 2) {
          for (let dx = 0; dx < CELL_W; dx += 2) {
            const idx = (y0 + dy) * W + (x0 + dx);
            const p = idx * 4;
            const r = img[p], g = img[p + 1], b = img[p + 2];
            const l = luma[idx];

            // 1. Optical phone-screen glare highlight
            if (l >= brightThresh) gHits++;

            // 2. Vivid team-color beacon match
            const cm = colorMatchScore(r, g, b, ownColorHex);
            if (cm && cm.score > 0.35) {
              bScore += cm.score;
              if (cm.score > topBeaconScore) {
                topBeaconScore = cm.score;
                bestBeaconHex = cm.color.hex;
                bestBeaconName = cm.color.name;
              }
            }

            // 3. Camera-compensated motion foreground
            if (hasPrev && !panTooFast) {
              const d = Math.abs(l - state.prevLuma[idx]);
              if (d > motionThresh) mHits++;
            }
          }
        }
        const ci = cy * GW + cx;
        cellMotion[ci] = mHits / 16; // 0..1 (4x4 sampled per cell)
        cellBeacon[ci] = bScore / 10;
        cellGlow[ci]   = gHits / 16;
      }
    }

    state.prevLuma = luma;

    // Score each grid cell for shooter likelihood (preferring central viewport & excluding extreme corners)
    let bestScore = 0;
    let bestCx = -1, bestCy = -1;
    let bestKind = 'NONE';

    for (let cy = 1; cy < GH - 1; cy++) {
      for (let cx = 1; cx < GW - 1; cx++) {
        const ci = cy * GW + cx;
        // Center proximity bonus
        const dnx = (cx + 0.5) / GW - 0.5;
        const dny = (cy + 0.5) / GH - 0.5;
        const centerDist = Math.sqrt(dnx * dnx + dny * dny);
        const centerWeight = Math.max(0.35, 1.15 - centerDist * 1.45);

        const beaconVal = cellBeacon[ci] * 1.45 + cellGlow[ci] * 0.40;
        const motionVal = cellMotion[ci] * 1.10;
        const score = (beaconVal + motionVal) * centerWeight;

        if (beaconVal > 0.55 && score > bestScore) {
          bestScore = score; bestCx = cx; bestCy = cy; bestKind = 'BEACON';
        } else if (motionVal > 0.52 && score > bestScore && !(state.target.visible && state.target.kind === 'BEACON' && Math.abs((cx + 0.5) / GW - state.target.nx) < state.target.nw * 0.7 && Math.abs((cy + 0.5) / GH - state.target.ny) < state.target.nh * 0.7)) {
          // Don't let a disappearing beacon's own blank-wall ghost keep locking an empty wall!
          bestScore = score; bestCx = cx; bestCy = cy; bestKind = 'SHOOTER';
        }
      }
    }

    // Expand bounding box around neighboring active cells
    const found = bestScore >= 0.50 && bestCx >= 0;
    if (found) {
      let minX = bestCx, maxX = bestCx, minY = bestCy, maxY = bestCy;
      for (let y = Math.max(0, bestCy - 3); y <= Math.min(GH - 1, bestCy + 4); y++) {
        for (let x = Math.max(0, bestCx - 2); x <= Math.min(GW - 1, bestCx + 2); x++) {
          const ci = y * GW + x;
          const active = bestKind === 'BEACON' ? (cellBeacon[ci] > 0.25 || cellGlow[ci] > 0.35) : (cellMotion[ci] > 0.28);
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

      // Smooth box tracking so reticle lock feels crisp & rock-steady
      const sm = state._smooth;
      const alpha = state.target.visible ? 0.35 : 1.0;
      sm.nx += (rawNx - sm.nx) * alpha;
      sm.ny += (rawNy - sm.ny) * alpha;
      sm.nw += (rawNw - sm.nw) * alpha;
      sm.nh += (rawNh - sm.nh) * alpha;

      const conf = Math.min(99, Math.round(45 + bestScore * 45));
      const inside = Math.abs(0.5 - sm.nx) <= sm.nw * 0.62 && Math.abs(0.5 - sm.ny) <= sm.nh * 0.60;

      state.lastSeenAt = now;
      state.target.visible = true;
      state.target.inCrosshair = inside;
      state.target.nx = sm.nx;
      state.target.ny = sm.ny;
      state.target.nw = sm.nw;
      state.target.nh = sm.nh;
      state.target.conf = conf;
      state.target.kind = bestKind;
      state.target.colorHex = bestKind === 'BEACON' ? bestBeaconHex : '#ff4d5e';
      state.target.label = bestKind === 'BEACON'
        ? (bestBeaconName ? (bestBeaconName + ' SHOOTER') : 'BEACON LOCK')
        : 'SHOOTER IN SIGHT';
    } else if (now - state.lastSeenAt > 300) {
      // Strictly hide target IMMEDIATELY once occluded behind a wall or out of view!
      state.target.visible = false;
      state.target.inCrosshair = false;
      state.target.conf = 0;
      state.target.kind = 'NONE';
      state.target.label = '';
    }

    return state.target;
  }

  const api = {
    state: state,
    setEnabled: setEnabled,
    reset: reset,
    analyze: analyze,
    getTarget: function () { return state.target; },
    isVisible: function () { return state.target.visible; },
    isLocked: function () { return state.target.visible && state.target.inCrosshair; }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWVisionAR = api;
})(typeof self !== 'undefined' ? self : globalThis);
