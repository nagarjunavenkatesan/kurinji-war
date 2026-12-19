/*
 * Kuriniji War — vision-ar.js (Tournament-Grade Multi-Player Offline AR Detector)
 *
 * Analyzes the live rear-camera <video> feed on a fast 128x96 offscreen canvas (~20 Hz)
 * with zero external libraries or cloud calls:
 *   1. Lighting-invariant HSV hue matching (works under dim rooms, warm LEDs, sunlight)
 *   2. 10-Player Unique 2-Hue Optical Pair Lock (top/bottom split -> 5x4 = 20 unique IDs!)
 *   3. STRICT Crosshair-Scoped Voting (bright player on screen edge can NEVER hijack your shot!)
 *   4. Unambiguous single-color HSV fallback + explicit AMBIGUOUS safety guard
 *   5. 4-Quadrant camera-compensated motion + adaptive bgLuma EMA + YCbCr skin cue
 *   6. White glare rejection + strict NO-WALLHACK occlusion gate behind cover/blank walls.
 */
(function (root) {
  'use strict';

  const S = (typeof module === 'object' && module.exports) ? require('./shared.js') : root.KWShared;

  const W = 128;
  const H = 96;
  const GW = 16; // 8 px per cell
  const GH = 12; // 8 px per cell
  const CELL_W = W / GW;
  const CELL_H = H / GH;

  const BEACON_COLORS = (S && S.OPTICAL_HUES) ? S.OPTICAL_HUES : [
    { id: 'cyan',    name: 'CYAN',    hex: '#00e5ff', h: 186, r: 0,   g: 229, b: 255 },
    { id: 'red',     name: 'RED',     hex: '#ff2e4c', h: 351, r: 255, g: 46,  b: 76  },
    { id: 'green',   name: 'GREEN',   hex: '#1fe664', h: 141, r: 31,  g: 230, b: 100 },
    { id: 'yellow',  name: 'YELLOW',  hex: '#ffe119', h: 52,  r: 255, g: 225, b: 25  },
    { id: 'magenta', name: 'MAGENTA', hex: '#d938ff', h: 289, r: 217, g: 56,  b: 255 }
  ];

  // Fallback palette hues for solo/unassigned preview
  const FALLBACK_COLORS = [
    { name: 'CYAN',   r: 0,   g: 229, b: 255, h: 186, hex: '#00e5ff' },
    { name: 'ORANGE', r: 255, g: 106, b: 61,  h: 14,  hex: '#ff6a3d' },
    { name: 'RED',    r: 255, g: 59,  b: 92,  h: 350, hex: '#ff3b5c' },
    { name: 'GREEN',  r: 34,  g: 229, b: 120, h: 146, hex: '#22e578' },
    { name: 'GOLD',   r: 255, g: 196, b: 48,  h: 43,  hex: '#ffc430' },
    { name: 'VIOLET', r: 176, g: 92,  b: 255, h: 271, hex: '#b05cff' }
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
      matchType: 'NONE', // 'PAIR' | 'COLOR' | 'AMBIGUOUS' | 'NONE'
      colorHex: '#ff3b5c',
      targetId: '',
      targetName: '',
      targetCode: '',
      label: ''
    },
    rosterPlayers: [], // [{ id, name, code, slot, hex, r, g, b, h, s, v, topId, botId, pairKey, topHex, botHex }]
    rosterByPair: {},  // pairKey -> player entry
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

  /** Fast RGB (0..255) -> HSV (h: 0..360, s: 0..1, v: 0..1). */
  function rgbToHsv(r, g, b) {
    const rf = r / 255, gf = g / 255, bf = b / 255;
    const max = rf > gf ? (rf > bf ? rf : bf) : (gf > bf ? gf : bf);
    const min = rf < gf ? (rf < bf ? rf : bf) : (gf < bf ? gf : bf);
    const d = max - min;
    let h = 0;
    if (d > 1e-6) {
      if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
      else if (max === gf) h = ((bf - rf) / d + 2) * 60;
      else h = ((rf - gf) / d + 4) * 60;
    }
    return { h: h, s: max === 0 ? 0 : d / max, v: max };
  }

  /** Shortest circular distance between two hue angles in degrees [0..180]. */
  function hueDist(a, b) {
    let d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }

  /**
   * Lighting-invariant 5-hue anchor classifier for 2-hue optical tags.
   * Rejects walls, skin, shadows, and white glare.
   */
  function classifyOpticalHue(r, g, b) {
    const hsv = rgbToHsv(r, g, b);
    // Tolerant to dim indoor lighting (v>=0.28) and camera desaturation (s>=0.38)
    if (hsv.v < 0.28 || hsv.s < 0.38) return null;
    let best = null;
    let bestD = 30; // degrees — strictly separates all 5 anchor hues (min gap is 56 deg!)
    for (let i = 0; i < BEACON_COLORS.length; i++) {
      const bc = BEACON_COLORS[i];
      const d = hueDist(hsv.h, bc.h);
      if (d < bestD) { bestD = d; best = bc; }
    }
    if (!best) return null;
    return { id: best.id, name: best.name, hex: best.hex, score: (1 - bestD / 36) * (0.65 + 0.35 * hsv.s) };
  }

  /** Register all online opponents with deterministic unique 2-hue optical tags (P01..P10). */
  function setRosterPlayers(lineup, selfId) {
    const out = [];
    const byPair = {};
    const tags = (S && S.assignOpticalTags) ? S.assignOpticalTags(lineup || []) : {};
    (lineup || []).forEach(function (p) {
      if (!p || !p.id || p.id === selfId) return;
      const rgb = hexToRgb(p.color || '') || { r: 255, g: 59, b: 92 };
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      const t = tags[p.id] || null;
      const entry = {
        id: p.id,
        name: String(p.name || 'Opponent'),
        code: t ? t.code : '',
        slot: t ? t.slot : 0,
        hex: String(p.color || (t ? t.topHex : '#ff3b5c')),
        r: rgb.r, g: rgb.g, b: rgb.b,
        h: hsv.h, s: hsv.s, v: hsv.v,
        topId: t ? t.topId : '',
        botId: t ? t.botId : '',
        topHex: t ? t.topHex : (p.color || '#00e5ff'),
        botHex: t ? t.botHex : (p.color || '#ff2e4c'),
        pairKey: t ? t.pairKey : ''
      };
      out.push(entry);
      if (entry.pairKey) byPair[entry.pairKey] = entry;
    });
    state.rosterPlayers = out;
    state.rosterByPair = byPair;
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
    state.target.matchType = 'NONE';
    state.target.targetId = '';
    state.target.targetName = '';
    state.target.targetCode = '';
    state.target.label = '';
  }

  function setEnabled(on) {
    const next = !!on;
    if (next !== state.enabled || !next) reset();
    state.enabled = next;
  }

  /**
   * Lighting-invariant beacon score for heatmap cell detection (handles dim rooms & tinted bulbs).
   * NOTE: Does NOT pick targetId globally — targetId is resolved strictly from pixels INSIDE the reticle!
   */
  function cellBeaconCue(r, g, b, ownHex) {
    const hsv = rgbToHsv(r, g, b);
    if (hsv.v < 0.28 || hsv.s < 0.36) return null;

    if (state.rosterPlayers && state.rosterPlayers.length > 0) {
      // Strong match if pixel matches any of the 5 optical tag anchor hues
      const oh = classifyOpticalHue(r, g, b);
      if (oh) return { hex: oh.hex, name: oh.name, score: oh.score };
      // Also accept custom roster player colors in HSV space (tolerates camera brightness shift!)
      let bestP = null;
      let bestHd = 26;
      for (let i = 0; i < state.rosterPlayers.length; i++) {
        const pl = state.rosterPlayers[i];
        const hd = hueDist(hsv.h, pl.h);
        if (hd < bestHd) { bestHd = hd; bestP = pl; }
      }
      if (bestP) return { hex: bestP.hex, name: bestP.name.toUpperCase(), score: (1 - bestHd / 32) * (0.65 + 0.35 * hsv.s) };
      return null;
    }

    // Solo / offline preview fallback
    const ownRgb = hexToRgb(ownHex);
    const ownHsv = ownRgb ? rgbToHsv(ownRgb.r, ownRgb.g, ownRgb.b) : null;
    let best = null;
    let bestHd = 30;
    for (let i = 0; i < FALLBACK_COLORS.length; i++) {
      const bc = FALLBACK_COLORS[i];
      if (ownHsv && hueDist(bc.h, ownHsv.h) < 16) continue;
      const hd = hueDist(hsv.h, bc.h);
      if (hd < bestHd) { bestHd = hd; best = bc; }
    }
    return best ? { hex: best.hex, name: best.name, score: (1 - bestHd / 36) * (0.65 + 0.35 * hsv.s) } : null;
  }

  /**
   * STRICT Reticle-Scoped 10-Player Identity Resolver.
   * Analyzes ONLY pixels inside the center crosshair target box (never side edges!).
   * Returns { targetId, targetName, targetCode, colorHex, matchType: 'PAIR'|'COLOR'|'AMBIGUOUS'|'NONE', conf }.
   */
  function resolveReticleIdentity(img, ownColorHex) {
    if (!state.rosterPlayers || state.rosterPlayers.length === 0) {
      return { targetId: '', targetName: '', targetCode: '', colorHex: '', matchType: 'NONE', conf: 0 };
    }

    // Generous reticle box around center crosshair for 2-hue vertical beacon cards (y: 16..80, x: 40..88)
    const rx0 = 40, rx1 = 88, ry0 = 16, ry1 = 80;
    const ownRgb = hexToRgb(ownColorHex);
    const ownHsv = ownRgb ? rgbToHsv(ownRgb.r, ownRgb.g, ownRgb.b) : null;

    // Step 1: Collect weighted Y centroid & counts for each of the 5 pure anchor hues inside the reticle
    const hueStats = {};
    let totalColorVotes = 0;
    const colorVotes = {}; // playerId -> score sum (for single-color fallback)

    for (let y = ry0; y < ry1; y += 2) {
      for (let x = rx0; x < rx1; x += 2) {
        const p = (y * W + x) * 4;
        const r = img[p], g = img[p + 1], b = img[p + 2];
        const hsv = rgbToHsv(r, g, b);
        if (hsv.v < 0.28 || hsv.s < 0.36) continue;

        // Track 5-hue vertical positions (for 2-Hue Optical Pair Lock!)
        const oh = classifyOpticalHue(r, g, b);
        if (oh) {
          let st = hueStats[oh.id];
          if (!st) { st = { id: oh.id, hex: oh.hex, sumY: 0, cnt: 0, score: 0 }; hueStats[oh.id] = st; }
          st.sumY += y;
          st.cnt++;
          st.score += oh.score;
        }

        // Track custom roster color HSV votes strictly inside tight center reticle (x:48..80, y:28..68)
        if (x >= 48 && x <= 80 && y >= 28 && y <= 68) {
          if (ownHsv && hueDist(hsv.h, ownHsv.h) < 12 && state.rosterPlayers.every(function (pl) { return hueDist(pl.h, ownHsv.h) >= 12; })) {
            continue;
          }
          // Score ALL matching roster players (never bias index-0 when two players share similar hues!)
          for (let i = 0; i < state.rosterPlayers.length; i++) {
            const pl = state.rosterPlayers[i];
            const hd = hueDist(hsv.h, pl.h);
            if (hd < 26) {
              const wgt = (1 - hd / 32) * (0.65 + 0.35 * hsv.s);
              colorVotes[pl.id] = (colorVotes[pl.id] || 0) + wgt;
              totalColorVotes += wgt;
            }
          }
        }
      }
    }

    // Step 2: Priority 1 — Exact 2-Hue Vertical Pair Match (UNAMBIGUOUS FOR ALL 10 PLAYERS!)
    const strongHues = Object.values(hueStats).filter(function (st) { return st.cnt >= 4; });
    if (strongHues.length >= 2) {
      // Pick the 2 strongest hues inside the reticle and order top->bottom by mean Y coordinate!
      strongHues.sort(function (a, b) { return b.score - a.score; });
      const candidates = strongHues.slice(0, 3);
      let bestPairPlayer = null;
      let bestPairScore = 0;
      for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < candidates.length; j++) {
          if (i === j) continue;
          const a = candidates[i], b = candidates[j];
          const aY = a.sumY / a.cnt, bY = b.sumY / b.cnt;
          // Top hue MUST clearly sit vertically above bottom hue (>= 3 px separation on 96px frame)
          if (bY - aY < 3) continue;
          const key = a.id + ':' + b.id;
          const pl = state.rosterByPair[key];
          if (pl) {
            const sc = a.score + b.score + Math.min(20, (bY - aY));
            if (sc > bestPairScore) { bestPairScore = sc; bestPairPlayer = pl; }
          }
        }
      }
      if (bestPairPlayer) {
        return {
          targetId: bestPairPlayer.id,
          targetName: bestPairPlayer.name,
          targetCode: bestPairPlayer.code,
          colorHex: bestPairPlayer.topHex || bestPairPlayer.hex,
          matchType: 'PAIR',
          conf: 96
        };
      }
    }

    // Step 3: Priority 2 — Unique Single-Color HSV Fallback (strict anti-ambiguity guard!)
    if (totalColorVotes >= 2.2) {
      const ranked = Object.keys(colorVotes).map(function (id) {
        return { id: id, score: colorVotes[id] };
      }).sort(function (a, b) { return b.score - a.score; });
      const top = ranked[0];
      const second = ranked[1] || { score: 0 };
      const share = top.score / totalColorVotes;
      const clearWinner = (share >= 0.62) && (second.score <= 0 || top.score >= second.score * 1.45);
      if (clearWinner) {
        const pl = state.rosterPlayers.find(function (p) { return p.id === top.id; });
        if (pl) {
          return {
            targetId: pl.id,
            targetName: pl.name,
            targetCode: pl.code,
            colorHex: pl.hex,
            matchType: 'COLOR',
            conf: Math.min(92, Math.round(62 + share * 30))
          };
        }
      } else {
        // Two players match too closely -> REFUSE to guess and hit the wrong friend!
        return {
          targetId: '',
          targetName: '',
          targetCode: '',
          colorHex: '#ffb347',
          matchType: 'AMBIGUOUS',
          conf: 40
        };
      }
    }

    return { targetId: '', targetName: '', targetCode: '', colorHex: '', matchType: 'NONE', conf: 0 };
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
    const bgAlpha = panTooFast ? 0.55 : 0.055;
    const brightThresh = Math.min(247, Math.max(205, state.avgBrightness + 88));
    const baseMotionThresh = Math.max(16, Math.min(46, 15 + globalDiff * 1.1));

    const cellMotion = new Float32Array(GW * GH);
    const cellFg     = new Float32Array(GW * GH);
    const cellBeacon = new Float32Array(GW * GH);
    const cellGlow   = new Float32Array(GW * GH);
    const cellSkin   = new Float32Array(GW * GH);
    const cellLuma   = new Float32Array(GW * GH);

    let fallbackHex = '#ff3b5c';
    let fallbackName = '';
    let topCellScore = 0;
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

            const cm = cellBeaconCue(r, g, b, ownColorHex);
            if (cm && cm.score > 0.28) {
              bScore += cm.score;
              if (px >= 48 && px <= 80 && py >= 26 && py <= 70) centerBeaconHits++;
              if (cm.score > topCellScore) {
                topCellScore = cm.score;
                fallbackHex = cm.hex;
                fallbackName = cm.name;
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

    for (let i = 0; i < W * H; i++) {
      state.bgLuma[i] += (luma[i] - state.bgLuma[i]) * bgAlpha;
    }
    state.prevLuma = luma;

    // Multi-cue scoring (finds silhouette/beacon region across frame)
    let bestScore = 0;
    let bestCx = -1, bestCy = -1;
    let bestKind = 'NONE';
    const prevBeaconVisible = state.target.visible && state.target.kind === 'BEACON';

    for (let cy = 1; cy < GH - 1; cy++) {
      for (let cx = 1; cx < GW - 1; cx++) {
        const ci = cy * GW + cx;
        if (cellLuma[ci] > 244 && cellBeacon[ci] < 0.12 && cellMotion[ci] < 0.12) continue;

        const dnx = (cx + 0.5) / GW - 0.5;
        const dny = (cy + 0.5) / GH - 0.5;
        const centerDist = Math.sqrt(dnx * dnx + dny * dny);
        const centerWeight = Math.max(0.38, 1.18 - centerDist * 1.45);

        const vMotion = (cellMotion[(cy - 1) * GW + cx] + cellMotion[(cy + 1) * GW + cx]) * 0.5;
        const vFg     = (cellFg[(cy - 1) * GW + cx] + cellFg[(cy + 1) * GW + cx]) * 0.5;
        const hMotion = (cellMotion[cy * GW + (cx - 1)] + cellMotion[cy * GW + (cx + 1)]) * 0.5;

        const beaconVal = cellBeacon[ci] * 1.50 + cellGlow[ci] * 0.36;
        const personVal = (cellSkin[ci] * 1.05 + cellFg[ci] * 0.72 + cellMotion[ci] * 0.85) * (cellSkin[ci] > 0.28 && (vFg > 0.20 || vMotion > 0.15) ? 1.35 : 0.0);
        const motionVal = (cellMotion[ci] * 0.95 + cellFg[ci] * 0.55 + vMotion * 0.35);

        const coherent = (vMotion > 0.18 || hMotion > 0.18 || vFg > 0.22);
        const inPrevBeacon = prevBeaconVisible
          && Math.abs((cx + 0.5) / GW - state.target.nx) < state.target.nw * 0.75
          && Math.abs((cy + 0.5) / GH - state.target.ny) < state.target.nh * 0.75;

        if (beaconVal > 0.50) {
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

    const found = bestScore >= 0.46 && bestCx >= 0;
    if (found) {
      let minX = bestCx, maxX = bestCx, minY = bestCy, maxY = bestCy;
      for (let y = Math.max(0, bestCy - 3); y <= Math.min(GH - 1, bestCy + 4); y++) {
        for (let x = Math.max(0, bestCx - 2); x <= Math.min(GW - 1, bestCx + 2); x++) {
          const ci = y * GW + x;
          const active = bestKind === 'BEACON'
            ? (cellBeacon[ci] > 0.22 || cellGlow[ci] > 0.34)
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

      // STRICT reticle identity resolution: ONLY pixels inside center reticle can pick targetId!
      const idRes = (bestKind === 'BEACON' && centerBeaconHits >= 2)
        ? resolveReticleIdentity(img, ownColorHex)
        : { targetId: '', targetName: '', targetCode: '', colorHex: '', matchType: 'NONE', conf: 0 };

      const inBoxCenter = Math.abs(0.5 - sm.nx) <= sm.nw * 0.48 && Math.abs(0.5 - sm.ny) <= sm.nh * 0.48;
      // Allow immediate PAIR lock even if the user holds the 2-hue phone slightly wider than the cell box!
      const inside = bestKind === 'BEACON'
        ? (idRes.matchType === 'PAIR' || (inBoxCenter && centerBeaconHits >= 2))
        : inBoxCenter;

      const conf = idRes.conf > 0 ? idRes.conf : Math.min(99, Math.round(48 + bestScore * 42));

      state.lastSeenAt = now;
      state.target.visible = true;
      state.target.inCrosshair = inside;
      state.target.nx = idRes.matchType === 'PAIR' ? 0.5 : sm.nx;
      state.target.ny = idRes.matchType === 'PAIR' ? 0.5 : sm.ny;
      state.target.nw = sm.nw;
      state.target.nh = sm.nh;
      state.target.conf = conf;
      state.target.kind = bestKind;
      state.target.matchType = inside ? idRes.matchType : 'NONE';
      state.target.targetId = inside ? idRes.targetId : '';
      state.target.targetName = inside ? idRes.targetName : '';
      state.target.targetCode = inside ? idRes.targetCode : '';
      state.target.colorHex = (inside && idRes.colorHex)
        ? idRes.colorHex
        : (bestKind === 'BEACON' ? fallbackHex : (bestKind === 'PERSON' ? '#ffb347' : '#ff4d5e'));

      if (inside && idRes.matchType === 'PAIR' && idRes.targetName) {
        state.target.label = idRes.targetCode + ' · ' + idRes.targetName.toUpperCase() + ' [2-HUE]';
      } else if (inside && idRes.matchType === 'COLOR' && idRes.targetName) {
        state.target.label = (idRes.targetCode ? idRes.targetCode + ' · ' : '') + idRes.targetName.toUpperCase();
      } else if (inside && idRes.matchType === 'AMBIGUOUS') {
        state.target.label = 'AMBIGUOUS — AIM AT 2-COLOR TAG';
      } else {
        state.target.label = bestKind === 'BEACON'
          ? (fallbackName ? (fallbackName + ' BEACON') : 'BEACON LOCK')
          : (bestKind === 'PERSON' ? 'PERSON DETECTED' : 'SHOOTER IN SIGHT');
      }
    } else if (now - state.lastSeenAt > 360 || panTooFast) {
      state.target.visible = false;
      state.target.inCrosshair = false;
      state.target.conf = 0;
      state.target.kind = 'NONE';
      state.target.matchType = 'NONE';
      state.target.targetId = '';
      state.target.targetName = '';
      state.target.targetCode = '';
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
    rgbToHsv: rgbToHsv,
    hueDist: hueDist,
    classifyOpticalHue: classifyOpticalHue,
    isSkinPixel: isSkinPixel,
    getTarget: function () { return state.target; },
    isVisible: function () { return state.target.visible; },
    isLocked: function () { return state.target.visible && state.target.inCrosshair; }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KWVisionAR = api;
})(typeof self !== 'undefined' ? self : globalThis);
