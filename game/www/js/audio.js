/*
 * Kuriniji War — procedural WebAudio sound effects (no audio assets required).
 * Every sound is synthesized: gunshots, explosions, hit ticks, reloads, UI blips
 * and a low arena ambience. Safe to call before any user gesture (no-ops).
 */
(function (root) {
  'use strict';

  const SHOT_PROFILES = {
    pistol: { dur: 0.16, vol: 0.52, noiseHz: 1300, noiseType: 'bandpass', noiseQ: 0.9, osc0: 230, osc1: 70, oscVol: 0.36, oscDur: 0.12 },
    rifle: { dur: 0.12, vol: 0.40, noiseHz: 1900, noiseType: 'bandpass', noiseQ: 0.7, osc0: 190, osc1: 65, oscVol: 0.28, oscDur: 0.09 },
    smg: { dur: 0.075, vol: 0.28, noiseHz: 2400, noiseType: 'bandpass', noiseQ: 0.8, osc0: 260, osc1: 95, oscVol: 0.18, oscDur: 0.06 },
    shotgun: { dur: 0.30, vol: 0.80, noiseHz: 780, noiseType: 'lowpass', noiseQ: 0.6, osc0: 140, osc1: 42, oscVol: 0.55, oscDur: 0.22 },
    sniper: { dur: 0.42, vol: 0.78, noiseHz: 2600, noiseType: 'highpass', noiseQ: 0.6, osc0: 150, osc1: 38, oscVol: 0.48, oscDur: 0.3 },
    launcher: { dur: 0.36, vol: 0.62, noiseHz: 620, noiseType: 'lowpass', noiseQ: 0.8, osc0: 110, osc1: 34, oscVol: 0.5, oscDur: 0.3 }
  };

  class KWSound {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.muted = false;
      this.ambientNodes = null;
      this.lastPlayed = {};
      try { this.muted = localStorage.getItem('kw_muted') === '1'; } catch (e) { /* ignore */ }
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { /* ignore */ } }
        return true;
      }
      try {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return false;
        const ctx = new AC();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 22;
        comp.ratio.value = 8;
        this.master.connect(comp);
        comp.connect(ctx.destination);
        // 1 second of white noise, reused for every noise burst.
        const len = Math.floor(ctx.sampleRate * 1.0);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
        return true;
      } catch (e) {
        this.ctx = null;
        return false;
      }
    }

    setMuted(m) {
      this.muted = !!m;
      try { localStorage.setItem('kw_muted', this.muted ? '1' : '0'); } catch (e) { /* ignore */ }
      if (this.master) {
        try { this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02); } catch (e) { /* ignore */ }
      }
    }

    _throttle(key, ms) {
      const now = performance.now();
      if (this.lastPlayed[key] && now - this.lastPlayed[key] < ms) return true;
      this.lastPlayed[key] = now;
      return false;
    }

    _noise(opts) {
      const ctx = this.ctx;
      if (!ctx || !this.noiseBuf) return;
      const t0 = ctx.currentTime + (opts.delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = opts.type || 'bandpass';
      filt.frequency.setValueAtTime(Math.max(40, opts.freq || 1200), t0);
      if (opts.sweepTo) filt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.sweepTo), t0 + opts.dur);
      filt.Q.value = opts.q == null ? 0.8 : opts.q;
      const g = ctx.createGain();
      const vol = Math.max(0.0001, opts.vol || 0.3);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + (opts.attack || 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
      src.connect(filt); filt.connect(g); g.connect(this.master);
      src.start(t0);
      src.stop(t0 + opts.dur + 0.05);
    }

    _tone(opts) {
      const ctx = this.ctx;
      if (!ctx) return;
      const t0 = ctx.currentTime + (opts.delay || 0);
      const osc = ctx.createOscillator();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(opts.f0, t0);
      if (opts.f1 && opts.f1 !== opts.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), t0 + opts.dur);
      const g = ctx.createGain();
      const vol = Math.max(0.0001, opts.vol || 0.2);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + (opts.attack || 0.006));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + opts.dur + 0.05);
    }

    shot(weaponId, opts) {
      if (!this.ctx || this.muted) return;
      const p = SHOT_PROFILES[weaponId] || SHOT_PROFILES.rifle;
      const o = opts || {};
      const dist = o.dist || 0;
      const volScale = (o.vol == null ? 1 : o.vol) * (dist > 0 ? Math.max(0.08, 1 / (1 + dist * 0.07)) : 1);
      if (dist > 55) return;
      try {
        // 1. Supersonic crack transient (sharp metallic snap for realistic punch)
        this._noise({ dur: 0.028, vol: p.vol * 1.15 * volScale, type: 'highpass', freq: 2400, q: 0.5, attack: 0.001 });
        // 2. Main ballistic propellant boom
        this._noise({ dur: p.dur, vol: p.vol * volScale, type: p.noiseType, freq: p.noiseHz, q: p.noiseQ, sweepTo: p.noiseHz * 0.32, attack: 0.002 });
        // 3. Chest-thump sub punch
        this._tone({ type: 'triangle', f0: p.osc0, f1: p.osc1 * 0.72, dur: p.oscDur * 1.15, vol: p.oscVol * 1.2 * volScale, attack: 0.002 });
        // 4. Mechanical slide / bolt cycle clack
        this._noise({ dur: 0.032, vol: 0.18 * volScale, type: 'bandpass', freq: 3400, q: 2.2, delay: 0.045 });
        // 5. Distant tail echo + brass shell tinkle
        if (dist < 10 && weaponId !== 'launcher') {
          this._noise({ dur: 0.22, vol: 0.14 * volScale, type: 'lowpass', freq: 950, sweepTo: 220, delay: 0.05 });
          this._tone({ type: 'sine', f0: 6200 + Math.random() * 900, f1: 5400, dur: 0.038, vol: 0.045 * volScale, delay: 0.26 + Math.random() * 0.08 });
        }
        if (weaponId === 'sniper') {
          this._noise({ dur: 0.075, vol: 0.6 * volScale, type: 'highpass', freq: 3600, q: 0.5 });
          this._tone({ type: 'sine', f0: 72, f1: 28, dur: 0.55, vol: 0.28 * volScale, delay: 0.02 });
        }
        if (weaponId === 'launcher') {
          this._tone({ type: 'sawtooth', f0: 320, f1: 78, dur: 0.32, vol: 0.22 * volScale });
        }
      } catch (e) { /* ignore */ }
    }

    explosion(dist, vol) {
      if (!this.ctx || this.muted) return;
      const scale = vol == null ? 1 : vol;
      const d = dist || 0;
      const att = Math.max(0.12, 1 / (1 + d * 0.045));
      try {
        this._noise({ dur: 0.7, vol: 0.85 * scale * att, type: 'lowpass', freq: 900, sweepTo: 90, q: 0.5, attack: 0.01 });
        this._tone({ type: 'sine', f0: 95, f1: 28, dur: 0.55, vol: 0.6 * scale * att });
        this._noise({ dur: 0.18, vol: 0.4 * scale * att, type: 'highpass', freq: 1800, q: 0.5 });
      } catch (e) { /* ignore */ }
    }

    hit(head) {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'square', f0: head ? 1450 : 1050, f1: head ? 1900 : 980, dur: 0.055, vol: 0.16 });
        this._noise({ dur: 0.035, vol: 0.1, type: 'highpass', freq: 4200, q: 0.5 });
      } catch (e) { /* ignore */ }
    }

    kill() {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'square', f0: 880, f1: 880, dur: 0.07, vol: 0.14 });
        this._tone({ type: 'square', f0: 1320, f1: 1320, dur: 0.11, vol: 0.14, delay: 0.075 });
        this._noise({ dur: 0.1, vol: 0.12, type: 'highpass', freq: 3000, q: 0.4, delay: 0.01 });
      } catch (e) { /* ignore */ }
    }

    hurt() {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'sawtooth', f0: 190, f1: 80, dur: 0.16, vol: 0.22 });
        this._noise({ dur: 0.1, vol: 0.16, type: 'lowpass', freq: 500, q: 0.6 });
      } catch (e) { /* ignore */ }
    }

    death() {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'sawtooth', f0: 320, f1: 55, dur: 0.55, vol: 0.26 });
        this._noise({ dur: 0.35, vol: 0.18, type: 'lowpass', freq: 700, sweepTo: 120, q: 0.5 });
      } catch (e) { /* ignore */ }
    }

    reload(duration) {
      if (!this.ctx || this.muted) return;
      const d = Math.max(0.6, duration || 1.5);
      try {
        this._tone({ type: 'square', f0: 420, f1: 260, dur: 0.045, vol: 0.09, delay: 0.08 });
        this._noise({ dur: 0.05, vol: 0.1, type: 'bandpass', freq: 1600, q: 1.2, delay: d * 0.5 });
        this._tone({ type: 'square', f0: 260, f1: 520, dur: 0.05, vol: 0.11, delay: d * 0.82 });
        this._noise({ dur: 0.04, vol: 0.12, type: 'bandpass', freq: 2200, q: 1.4, delay: d * 0.93 });
      } catch (e) { /* ignore */ }
    }

    empty() {
      if (!this.ctx || this.muted) return;
      if (this._throttle('empty', 180)) return;
      try { this._tone({ type: 'square', f0: 720, f1: 520, dur: 0.035, vol: 0.08 }); } catch (e) { /* ignore */ }
    }

    equip() {
      if (!this.ctx || this.muted) return;
      try {
        this._noise({ dur: 0.06, vol: 0.1, type: 'bandpass', freq: 1400, q: 1.5 });
        this._tone({ type: 'square', f0: 300, f1: 460, dur: 0.04, vol: 0.07, delay: 0.05 });
      } catch (e) { /* ignore */ }
    }

    ui() {
      if (!this.ctx || this.muted) return;
      try { this._tone({ type: 'sine', f0: 620, f1: 880, dur: 0.06, vol: 0.09 }); } catch (e) { /* ignore */ }
    }

    confirm() {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'triangle', f0: 520, f1: 520, dur: 0.08, vol: 0.12 });
        this._tone({ type: 'triangle', f0: 780, f1: 780, dur: 0.12, vol: 0.12, delay: 0.08 });
      } catch (e) { /* ignore */ }
    }

    countdown(final) {
      if (!this.ctx || this.muted) return;
      try {
        if (final) {
          this._tone({ type: 'sawtooth', f0: 440, f1: 880, dur: 0.35, vol: 0.16 });
          this._tone({ type: 'sine', f0: 880, f1: 880, dur: 0.4, vol: 0.14, delay: 0.02 });
        } else {
          this._tone({ type: 'sine', f0: 440, f1: 440, dur: 0.11, vol: 0.15 });
        }
      } catch (e) { /* ignore */ }
    }

    spawn() {
      if (!this.ctx || this.muted) return;
      try {
        this._tone({ type: 'sine', f0: 240, f1: 720, dur: 0.28, vol: 0.13 });
        this._noise({ dur: 0.22, vol: 0.06, type: 'highpass', freq: 2600, q: 0.4 });
      } catch (e) { /* ignore */ }
    }

    /** Low industrial hum while a match is live. */
    startAmbient() {
      if (!this.ctx || this.ambientNodes) return;
      try {
        const ctx = this.ctx;
        const g = ctx.createGain();
        g.gain.value = 0.0;
        g.gain.setTargetAtTime(0.045, ctx.currentTime, 1.2);
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass'; filt.frequency.value = 240; filt.Q.value = 0.6;
        const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 54;
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 81.5;
        const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = 0.11;
        const lfoGain = ctx.createGain(); lfoGain.gain.value = 22;
        o3.connect(lfoGain); lfoGain.connect(filt.frequency);
        const g2 = ctx.createGain(); g2.gain.value = 0.35;
        o1.connect(filt); o2.connect(g2); g2.connect(filt);
        filt.connect(g); g.connect(this.master);
        o1.start(); o2.start(); o3.start();
        this.ambientNodes = { g, o1, o2, o3 };
      } catch (e) { /* ignore */ }
    }

    stopAmbient() {
      const a = this.ambientNodes;
      this.ambientNodes = null;
      if (!a || !this.ctx) return;
      try {
        a.g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
        const o1 = a.o1, o2 = a.o2, o3 = a.o3;
        setTimeout(function () { try { o1.stop(); o2.stop(); o3.stop(); } catch (e) { /* ignore */ } }, 900);
      } catch (e) { /* ignore */ }
    }
  }

  /** Soft footstep thump while moving (called by the engine's walk cycle). */
  KWSound.prototype.step = function (vol) {
    if (!this.ctx || this.muted) return;
    if (this._throttle('step', 140)) return;
    const v = (vol == null ? 0.4 : vol) * 0.22;
    try {
      this._noise({ dur: 0.07, vol: v, type: 'lowpass', freq: 260, q: 0.7, attack: 0.006 });
      this._tone({ type: 'sine', f0: 90, f1: 52, dur: 0.07, vol: v * 0.8 });
    } catch (e) { /* ignore */ }
  };

  root.KWSound = KWSound;
})(typeof self !== 'undefined' ? self : window);
