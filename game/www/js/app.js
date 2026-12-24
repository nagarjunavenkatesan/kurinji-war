/*
 * Kuriniji War — app.js
 * Engine creation, match lifecycle, HUD, touch controls, back-button routing.
 * Depends on: KWShared, KWSound, KwEngine (game+combat+bots+remote+fx), KWNet, KWUI
 */
(function (root) {
  'use strict';
  const S = root.KWShared;

  // ------------------------------------------------------------------ helpers
  function $(id) { return document.getElementById(id); }
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;'); }

  // ------------------------------------------------------------------ match state
  const match = {
    mode       : null,     // 'solo' | 'online'
    matchId    : '',
    mc         : null,     // MatchNet
    lineup     : [],
    scores     : {},
    selfId     : '',
    state      : 'idle',   // countdown | playing | over
    countdownAt: 0,
    endsAt     : 0,
    paused     : false,
    respawnAt  : 0,
    deathInfo  : null,
    seenHits   : new Set(),
    poseTimer  : 0,
    hpSeq      : 1,
    lastPoseSentAt: 0,
    lastPoseSig   : '',
    lastPoseX  : NaN,
    lastPoseZ  : NaN,
    lastPoseYaw: NaN,
    lastPosePitch: NaN,
    opticalTags: {},       // playerId -> { code, slot, topHex, botHex, topName, botName }
    remoteHp   : {},       // playerId -> confirmed HP (0..100) synced across pose + hit_ack
    remoteHpSeq: {},       // playerId -> latest monotonic hpSeq accepted
    lastRttMs  : 0,
    earlyHits  : [],       // hits arriving during final countdown ms (flushed on GO!)
    totalRounds: 3,
    currentRound: 1,
    roundTarget: 5,
    roundWins  : {},       // playerId -> rounds won
    roundKills : {},       // playerId -> kills in current round
    roundBreak : false
  };

  // ------------------------------------------------------------------ engine + sound
  let engine = null;
  let sound  = null;

  // ------------------------------------------------------------------ engine callbacks
  const engineCallbacks = {

    onShot: function(shot) {
      powerState.heat = Math.min(100, powerState.heat + (shot && shot.weapon === 'smg' ? 4 : shot && shot.weapon === 'shotgun' ? 22 : shot && shot.weapon === 'sniper' ? 28 : 8));
      if (match.mc && match.state === 'playing') match.mc.sendShot(shot);
    },

    onArTagShot: function(info) {
      if (match.state !== 'playing') return;
      if (!info || !info.locked || (match.mode === 'online' && !info.targetId)) {
        if (root.KWHud) {
          const reasonMsg = (info && info.reason === 'ambiguous')
            ? 'AMBIGUOUS — AIM AT 2-COLOR TAG'
            : ((info && info.reason === 'no_beacon') ? "AIM AT OPPONENT'S 2-COLOR TAG" : 'MISS — NOT AIMED AT OPPONENT');
          root.KWHud.showKillPill(reasonMsg, false);
        }
        return;
      }
      if (match.mode === 'solo') {
        const ks = match.scores[match.selfId];
        if (ks) { ks.kills++; recordRoundKill(match.selfId); }
      }
      if (root.KWHud) {
        const codeTag = info.targetCode ? (info.targetCode + ' · ') : '';
        const lbl = info.targetName
          ? ('SHOT → ' + codeTag + info.targetName.toUpperCase() + (info.matchType === 'PAIR' ? ' [2-HUE]' : ''))
          : ('TAG! ' + info.conf + '%');
        root.KWHud.showKillPill(lbl, !!info.head);
      }
      KWUI.state.transport && KWUI.state.transport.vibrate && KWUI.state.transport.vibrate(25);
      if (match.mc && info.targetId) {
        // Strictly routed ONLY to the exact aimed opponent, with automatic retry until hit_ack!
        match.mc.sendArTag({
          hitId: 'ar-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 6),
          name: KWUI.state.identity.name,
          weapon: info.weapon,
          color: info.color || '',
          conf: info.conf,
          head: !!info.head,
          dmg: info.dmg
        }, info.targetId);
      }
      updateHUD();
    },

    onHitClaims: function(claims, info) {
      if (match.state !== 'playing') return;
      if (match.mode === 'solo') {
        // local authoritative hit resolution
        for (let i = 0; i < claims.length; i++) {
          const c = claims[i];
          const r = engine.applyHitToAvatar(c.victimId, c);
          if (r.damage > 0) {
            engine.showHitMarker(r.head, r.killed);
            if (root.KWHud && root.KWHud.showDamagePopup) root.KWHud.showDamagePopup(r.damage, r.head, r.killed);
            if (sound) sound.hit(r.head);
            if (r.killed) {
              const vs = match.scores[c.victimId];
              const ks = match.scores[match.selfId];
              if (vs) vs.deaths++;
              if (ks) { ks.kills++; recordRoundKill(match.selfId); }
              const vName = vs ? vs.name : 'Enemy';
              const msg = S.formatKillMessage(KWUI.state.identity.name, vName, c.weapon, r.head, { isSelfKiller: true });
              if (root.KWHud) { root.KWHud.showKillPill(msg.pill, r.head); root.KWHud.showBanner(msg.banner); }
              if (sound) sound.kill();
              addKillfeed('YOU', vName, c.weapon, r.head);
              checkMatchOver();
            }
          }
        }
      } else if (match.mc) {
        // online: send each hit to victim (exact confirmed damage popup + HP bar update fires on victim's hit_ack!)
        for (let i = 0; i < claims.length; i++) {
          const c = claims[i];
          match.mc.sendHit(c.victimId, {
            hitId: c.hitId, weapon: c.weapon,
            bodyHits: c.bodyHits, headHits: c.headHits,
            splashDist: c.splashDist,
            fromName: KWUI.state.identity.name
          });
        }
      }
    },

    onRocketBoom: function(boom) {
      if (match.mc && match.state === 'playing') match.mc.sendBoom(boom);
    },

    onLocalDamage: function(d) {
      if (match.state !== 'playing' || match.paused) return;
      const p = engine.player;
      p.hp = clamp(p.hp - d.amount, 0, 100);
      engine.hurtFrom(d.by, d.amount, d.head);
      KWUI.state.transport && KWUI.state.transport.vibrate && KWUI.state.transport.vibrate(18);
      if (p.hp <= 0 && p.alive) {
        // local player killed by bot
        engine.killLocal();
        match.scores[match.selfId] && match.scores[match.selfId].deaths++;
        if (match.mode === 'solo' && match.scores[d.by]) { match.scores[d.by].kills++; recordRoundKill(d.by); }
        startRespawnCountdown(d.by, d.byName, d.weapon, d.head);
        if (sound) sound.death();
        KWUI.state.transport && KWUI.state.transport.vibrate(55);
        addKillfeed(d.byName || '?', KWUI.state.identity.name, d.weapon, d.head);
      }
      updateHUD();
    },

    onKill: function(killerId, victimId, weapon, head) {
      // bot vs bot kill in solo mode
      const ks = match.scores[killerId];
      const vs = match.scores[victimId];
      if (ks) { ks.kills++; recordRoundKill(killerId); }
      if (vs) vs.deaths++;
      addKillfeed(ks ? ks.name : '?', vs ? vs.name : '?', weapon, head);
      checkMatchOver();
    },

    onWeaponChange: function(id) {
      updateWeaponBar(id);
      if (match.mc && match.state === 'playing') {/* pose already includes weapon */}
    },

    onJump: function() {
      if (sound) sound.ui();
    },

    onPointerUnlock: function() {
      if (match.state === 'playing' && !match.paused) showPause();
    }
  };

  // ------------------------------------------------------------------ match net callbacks
  function wireMatchNet(mc) {
    const cbs = {
      onPose: function(pose, from) {
        engine.setRemotePose(from, pose);
        if (from && pose && typeof pose.hp === 'number') {
          const hasSeq = pose.seq != null && isFinite(Number(pose.seq)) && Number(pose.seq) >= 0;
          const incomingSeq = hasSeq ? Math.floor(Number(pose.seq)) : 0;
          const curSeq = match.remoteHpSeq[from] || 0;
          if (hasSeq ? (incomingSeq >= curSeq) : (curSeq === 0)) {
            if (hasSeq) match.remoteHpSeq[from] = incomingSeq;
            const clamped = clamp(Math.round(pose.hp), 0, 100);
            if (match.remoteHp[from] !== clamped) {
              match.remoteHp[from] = clamped;
              if (engine && engine.arTagMode) renderSquadHpStrip();
            }
          }
        }
      },
      onShot: function(p, from) { engine.remoteShot(from, p); },
      onBoom: function(p) { engine.remoteBoom(p); },
      onDeath: function(p, from) {
        engine.remoteDeath(p.victim, p);
        const ks = match.scores[p.by];
        const vs = match.scores[p.victim];
        if (ks) { ks.kills++; recordRoundKill(p.by); }
        if (vs) vs.deaths++;
        const kName = ks ? ks.name : (p.byName || 'Enemy');
        const vName = vs ? vs.name : (p.victimName || 'Player');
        const isSelfKiller = (p.by === match.selfId);
        const isSelfVictim = (p.victim === match.selfId);
        const msg = S.formatKillMessage(kName, vName, p.w, !!p.head, { isSelfKiller: isSelfKiller, isSelfVictim: isSelfVictim });
        if (isSelfKiller) {
          engine.showHitMarker(!!p.head, true);
          if (sound) sound.kill();
        }
        if (root.KWHud) {
          root.KWHud.showKillPill(msg.pill, !!p.head);
          if (msg.banner) root.KWHud.showBanner(msg.banner);
        }
        addKillfeed(isSelfKiller ? 'YOU' : kName, isSelfVictim ? 'YOU' : vName, p.w, p.head);
        checkMatchOver();
      },
      onRespawn: function(p, from) {
        engine.remoteRespawn(from);
        if (from) {
          match.remoteHp[from] = 100;
          if (engine && engine.arTagMode) renderSquadHpStrip();
        }
      },
      onHitAck: function(p, from) {
        // Victim confirmed exact damage & remaining HP -> update friend's nameplate + squad HP + popup INSTANTLY!
        if (!p || !engine) return;
        const vid = p.victim || from;
        const newHp = clamp(Number(p.hp) || 0, 0, 100);
        const hasSeq = p.seq != null && isFinite(Number(p.seq)) && Number(p.seq) >= 0;
        const incomingSeq = hasSeq ? Math.floor(Number(p.seq)) : 0;
        const curSeq = match.remoteHpSeq[vid] || 0;
        const acceptHp = hasSeq ? (incomingSeq >= curSeq) : (curSeq === 0);
        if (p.rttMs > 0) match.lastRttMs = p.rttMs;
        const av = engine.avatars && engine.avatars.get(vid);
        if (acceptHp) {
          if (hasSeq) match.remoteHpSeq[vid] = incomingSeq;
          match.remoteHp[vid] = newHp;
          if (av) {
            if (hasSeq) av._hpSeq = incomingSeq;
            av.hp = newHp;
            if (p.killed) engine.remoteDeath(vid, p);
            else if (root.KWAvatars && root.KWAvatars.refreshNameplate) root.KWAvatars.refreshNameplate(av, true);
          }
        }
        const shownHp = (match.remoteHp[vid] != null) ? match.remoteHp[vid] : newHp;
        const tag = match.opticalTags[vid];
        const vn = av ? av.name : (match.scores[vid] ? match.scores[vid].name : 'ENEMY');
        if (p.dmg > 0) {
          engine.showHitMarker(!!p.head, !!p.killed);
          if (root.KWHud && root.KWHud.showDamagePopup) root.KWHud.showDamagePopup(p.dmg, !!p.head, !!p.killed);
          if (sound) sound.hit(!!p.head);
          if (root.KWHud && !p.killed) {
            const code = (engine.arTagMode && tag) ? (tag.code + ' ') : '';
            root.KWHud.showKillPill('HIT ' + code + vn + ' (-' + p.dmg + ' · ' + shownHp + ' HP)', !!p.head);
          }
        }
        if (p.killed && root.KWHud) {
          const msg = S.formatKillMessage(KWUI.state.identity.name, vn, p.w || 'rifle', !!p.head, { isSelfKiller: true });
          root.KWHud.showKillPill(msg.pill, !!p.head);
          root.KWHud.showBanner(msg.banner);
        }
        if (engine.arTagMode) renderSquadHpStrip();
      },
      onArTag: function(p, from) {
        if (!engine) return;
        if (p.hitId && match.seenHits.has(p.hitId)) {
          // Re-send authoritative ACK on retried AR Tag packets (never double-damage!)
          if (match.mc && match.mc.sendHitAck) {
            const widR = S.WEAPON_MAP[p.w] ? p.w : S.DEFAULT_WEAPON;
            match.mc.sendHitAck(from, { hitId: p.hitId, dmg: 0, hp: engine.player.hp, seq: match.hpSeq, killed: engine.player.hp <= 0, head: !!p.head, w: widR });
          }
          return;
        }
        if (match.state === 'countdown') {
          match.earlyHits.push({ kind: 'ar_tag', p: p, from: from });
          return;
        }
        if (match.state !== 'playing' || !engine.player.alive) return;
        if (p.hitId) match.seenHits.add(p.hitId);
        // Victim-authoritative AR Tag damage computed from the shared weapon table (anti-cheat!)
        const wid = S.WEAPON_MAP[p.w] ? p.w : S.DEFAULT_WEAPON;
        const wDef = S.WEAPON_MAP[wid];
        const rawDmg = wDef ? Math.round(wDef.dmg * (p.head ? wDef.headMult : 1)) : (Number(p.dmg) || 20);
        const dmg = Math.max(8, Math.min(S.maxDamage(wid) || 100, rawDmg));
        const before = engine.player.hp;
        engine.player.hp = clamp(engine.player.hp - dmg, 0, 100);
        const applied = Math.max(0, before - engine.player.hp);
        const killed = engine.player.hp <= 0;
        match.hpSeq++;
        engine.hurtFrom(from, applied || dmg, !!p.head);
        if (killed) engine.killLocal();
        if (match.mc && match.mc.sendHitAck) {
          match.mc.sendHitAck(from, { hitId: p.hitId || '', dmg: applied, hp: engine.player.hp, seq: match.hpSeq, killed: killed, head: !!p.head, w: wid });
        }
        broadcastPose(true);
        KWUI.state.transport && KWUI.state.transport.vibrate && KWUI.state.transport.vibrate(45);
        if (root.KWHud) root.KWHud.showKillPill('HIT BY ' + (p.n || 'SHOOTER') + ' (-' + applied + ' · ' + engine.player.hp + ' HP)', !!p.head);
        if (killed) {
          match.scores[match.selfId] && match.scores[match.selfId].deaths++;
          const attacker = match.scores[from];
          if (attacker) { attacker.kills++; recordRoundKill(from); }
          const kName = attacker ? attacker.name : (p.n || 'SHOOTER');
          const msg = S.formatKillMessage(kName, KWUI.state.identity.name, wid, !!p.head, { isSelfVictim: true });
          if (root.KWHud) { root.KWHud.showKillPill(msg.pill, !!p.head); root.KWHud.showBanner(msg.banner); }
          startRespawnCountdown(from, kName, wid, !!p.head);
          match.mc && match.mc.sendDeath({ by: from, w: wid, head: !!p.head });
          if (sound) sound.death();
          addKillfeed(kName, 'YOU', wid, !!p.head);
          checkMatchOver();
        }
        updateHUD();
      },
      onHit: function(p, from) {
        // We are the victim: validate + apply (supports both `p.w` and `p.weapon`!)
        if (p.hitId && match.seenHits.has(p.hitId)) {
          // Re-send ACK cleanly for retried packets without applying double damage!
          if (match.mc && match.mc.sendHitAck) {
            const widR = S.WEAPON_MAP[p.w] ? p.w : (S.WEAPON_MAP[p.weapon] ? p.weapon : S.DEFAULT_WEAPON);
            match.mc.sendHitAck(from, { hitId: p.hitId, dmg: 0, hp: engine.player.hp, seq: match.hpSeq, killed: engine.player.hp <= 0, head: p.headHits > 0, w: widR });
          }
          return;
        }
        if (match.state === 'countdown') {
          match.earlyHits.push({ kind: 'hit', p: p, from: from });
          return;
        }
        if (p.hitId) match.seenHits.add(p.hitId);
        if (match.seenHits.size > 400) {
          const arr = Array.from(match.seenHits);
          match.seenHits = new Set(arr.slice(arr.length - 200));
        }
        const ep = engine.player;
        if (!ep.alive || match.state !== 'playing') return;
        const wid = S.WEAPON_MAP[p.w] ? p.w : (S.WEAPON_MAP[p.weapon] ? p.weapon : S.DEFAULT_WEAPON);
        const dmg = S.computeHitDamage(wid, p);
        if (dmg <= 0) return;
        const before = ep.hp;
        ep.hp = clamp(ep.hp - dmg, 0, 100);
        const applied = Math.max(0, before - ep.hp);
        const killed = ep.hp <= 0;
        const hd = p.headHits > 0;
        match.hpSeq++;
        engine.hurtFrom(from, applied || dmg, hd);
        if (killed) engine.killLocal();
        // Send instant authoritative HIT ACK back to shooter AND force immediate pose broadcast!
        if (match.mc && match.mc.sendHitAck) {
          match.mc.sendHitAck(from, { hitId: p.hitId || '', dmg: applied, hp: ep.hp, seq: match.hpSeq, killed: killed, head: hd, w: wid });
        }
        broadcastPose(true);
        KWUI.state.transport && KWUI.state.transport.vibrate && KWUI.state.transport.vibrate(18);
        if (killed) {
          match.scores[match.selfId] && match.scores[match.selfId].deaths++;
          const attacker = match.scores[from];
          if (attacker) { attacker.kills++; recordRoundKill(from); }
          const kName = attacker ? attacker.name : (p.fromName || 'Enemy');
          const msg = S.formatKillMessage(kName, KWUI.state.identity.name, wid, hd, { isSelfVictim: true });
          if (root.KWHud) { root.KWHud.showKillPill(msg.pill, hd); root.KWHud.showBanner(msg.banner); }
          startRespawnCountdown(from, kName, wid, hd);
          match.mc && match.mc.sendDeath({ by: from, w: wid, head: hd });
          if (sound) sound.death();
          KWUI.state.transport && KWUI.state.transport.vibrate && KWUI.state.transport.vibrate(55);
          addKillfeed(kName, 'YOU', wid, hd);
          checkMatchOver();
        }
        updateHUD();
      },
      onPeerGone: function(id) {
        engine.removeRemotePlayer(id);
        KWUI.showToast((match.scores[id] ? match.scores[id].name : id) + ' left', 1600);
      }
    };
    mc.callbacks = Object.assign({}, mc.callbacks || {}, cbs);
    // Keep property aliases too for full compatibility.
    Object.assign(mc, cbs);
  }

  let lastMode = 'virtual';
  const powerState = { cool: 3, flash: 3, heat: 0, joyVisible: true, beaconOn: false };

  function initRounds(total, lineup) {
    const t = S.normalizeRounds ? S.normalizeRounds(total) : (Number(total) || 1);
    match.totalRounds = t;
    match.currentRound = 1;
    match.roundTarget = t > 1 ? (S.ROUND_KILL_TARGET || 5) : S.SCORE_LIMIT;
    match.roundWins = {};
    match.roundKills = {};
    match.roundBreak = false;
    (lineup || []).forEach(function (pl) {
      if (pl && pl.id) { match.roundWins[pl.id] = 0; match.roundKills[pl.id] = 0; }
    });
    updateRoundPill();
  }

  function updateRoundPill() {
    const el = $('hud-round-pill');
    if (!el) return;
    if (match.mode === 'solo' && engine && engine.mode === 'ar' && !engine.arTagMode) {
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    el.textContent = 'R ' + match.currentRound + '/' + match.totalRounds;
  }

  function recordRoundKill(killerId) {
    if (!killerId) return;
    match.roundKills[killerId] = (match.roundKills[killerId] || 0) + 1;
  }

  function applyBeaconFrame(tag, fallbackCol) {
    // Clean unobstructed AR screen — keep color border frame disabled!
    const frame = $('ar-beacon-frame');
    if (frame) frame.style.display = 'none';
    const lbl = $('beacon-lbl');
    if (lbl) lbl.textContent = 'BEACON OFF';
  }

  function toggleBeacon() {
    powerState.beaconOn = !powerState.beaconOn;
    const myTag = match.opticalTags[match.selfId] || null;
    const col = (KWUI && KWUI.state && KWUI.state.identity && KWUI.state.identity.color) || '#00e5ff';
    applyBeaconFrame(myTag, col);
    KWUI.showToast(powerState.beaconOn
      ? ('OPTICAL TAG ' + (myTag ? (myTag.code + ' (' + myTag.topName + '/' + myTag.botName + ')') : 'ON') + ' — friends lock only YOU!')
      : 'Optical beacon off', 1600);
  }

  function toggleFullTagCard() {
    const card = $('ar-full-tag-card');
    if (!card) return;
    const show = card.style.display === 'none';
    const myTag = match.opticalTags[match.selfId] || null;
    const top = (myTag && myTag.topHex) || '#00e5ff';
    const bot = (myTag && myTag.botHex) || '#ff2e4c';
    card.style.display = show ? 'flex' : 'none';
    card.style.setProperty('--beacon-top', top);
    card.style.setProperty('--beacon-bot', bot);
    const lbl = $('ar-full-tag-code');
    if (lbl) lbl.textContent = myTag ? (myTag.code + ' · ' + KWUI.state.identity.name.toUpperCase()) : 'TAG CARD';
  }

  function renderSquadHpStrip() {
    const strip = $('ar-squad-strip');
    if (!strip) return;
    if (match.mode !== 'online' || !engine || !engine.arTagMode) {
      strip.style.display = 'none';
      return;
    }
    const foes = (match.lineup || []).filter(function (p) { return p && p.id !== match.selfId; });
    if (!foes.length) { strip.style.display = 'none'; return; }
    strip.style.display = 'flex';
    strip.innerHTML = foes.map(function (p) {
      const t = match.opticalTags[p.id];
      const hp = (match.remoteHp[p.id] != null) ? match.remoteHp[p.id] : 100;
      const top = t ? t.topHex : (p.color || '#00e5ff');
      const bot = t ? t.botHex : (p.color || '#ff2e4c');
      const code = t ? t.code : 'P?';
      const hpCol = hp > 55 ? '#22e578' : (hp > 25 ? '#ffb347' : '#ff4d5e');
      return '<div class="sq-chip' + (hp <= 0 ? ' ko' : '') + '">'
        + '<span class="sq-swatch" style="background:linear-gradient(180deg,' + esc(top) + ' 50%,' + esc(bot) + ' 50%)"></span>'
        + '<span class="sq-txt">' + esc(code + ' ' + p.name.slice(0, 7)) + '</span>'
        + '<span class="sq-hp" style="color:' + hpCol + '">' + (hp > 0 ? hp : 'KO') + '</span>'
        + '</div>';
    }).join('');
  }

  // ------------------------------------------------------------------ start AR Tag Friends (2-10 players multiplayer ONLY, not solo!)
  function startArTag() {
    if (root.KWUI && root.KWUI.createArTagRoom) {
      root.KWUI.createArTagRoom();
      return;
    }
    if (root.KWUI && root.KWUI.createRoom) {
      root.KWUI.state.lobbyAr = true;
      root.KWUI.createRoom();
    }
  }

  function updatePowerBadges() {
    const cEl = $('cool-count'); if (cEl) cEl.textContent = powerState.cool;
    const fEl = $('flash-count'); if (fEl) fEl.textContent = powerState.flash;
  }

  function useCooldownDevice() {
    if (match.state !== 'playing' || !engine) return;
    if (powerState.cool <= 0) { KWUI.showToast('No Cooldown charges left', 1100); return; }
    powerState.cool--;
    powerState.heat = 0;
    engine.reloading = false;
    const w = S.WEAPON_MAP[engine.weapon];
    if (w) engine.ammo[w.id] = w.mag;
    updatePowerBadges();
    if (sound) sound.spawn();
    if (root.KWHud) root.KWHud.showBanner('COOLDOWN RESET!');
    KWUI.showToast('BLASTER COOLED & REFILLED', 1200);
  }

  function useFlashBang() {
    if (match.state !== 'playing' || !engine) return;
    if (powerState.flash <= 0) { KWUI.showToast('No Flash Bangs left', 1100); return; }
    powerState.flash--;
    updatePowerBadges();
    const fl = $('flash-overlay');
    if (fl) {
      fl.classList.add('flash-on');
      setTimeout(function () { fl.classList.remove('flash-on'); }, 180);
    }
    if (root.KWAREnemies && root.KWAREnemies.flashAll) root.KWAREnemies.flashAll(4500);
    if (sound) sound.countdown(true);
    if (root.KWHud) root.KWHud.showBanner('FLASH BANG!');
    KWUI.showToast('ENEMIES STUNNED FOR 4.5s', 1300);
  }

  function recenterAr() {
    if (root.KWAr) root.KWAr.recenter();
    if (engine && engine.player) { engine.player.yaw = 0; engine.player.pitch = 0; }
    KWUI.showToast('AR CAMERA RECENTERED', 1000);
  }

  function toggleJoystick() {
    powerState.joyVisible = !powerState.joyVisible;
    document.body.classList.toggle('joy-hidden', !powerState.joyVisible);
    const lbl = $('joy-toggle-lbl');
    if (lbl) lbl.textContent = powerState.joyVisible ? 'MOVE ON' : 'WALK AR';
    const btn = $('btn-joy-toggle');
    if (btn) btn.classList.toggle('off', !powerState.joyVisible);
  }

  // ------------------------------------------------------------------ start AR solo (with Easy / Medium / Hard level!)
  let lastDroneLevel = 'medium';
  try { lastDroneLevel = localStorage.getItem('kw_drone_diff') || 'medium'; } catch (e) {}

  function startArSolo(level) {
    if (level === 'easy' || level === 'medium' || level === 'hard') {
      lastDroneLevel = level;
      try { localStorage.setItem('kw_drone_diff', level); } catch (e) {}
    }
    lastMode = 'ar';
    if (root.KWCalibrate) {
      root.KWCalibrate.start(function (mode) {
        if (mode === 'virtual') {
          startSolo('virtual');
        } else {
          startSolo('ar', lastDroneLevel);
        }
      });
    } else {
      startSolo('ar', lastDroneLevel);
    }
  }

  // ------------------------------------------------------------------ start solo
  function startSolo(mode, droneLevel) {
    const playMode = (typeof mode === 'string' && (mode === 'ar' || mode === 'virtual')) ? mode : lastMode;
    lastMode = playMode;
    if (droneLevel === 'easy' || droneLevel === 'medium' || droneLevel === 'hard') {
      lastDroneLevel = droneLevel;
    }
    const id = KWUI.state.identity;
    match.mode    = 'solo';
    match.matchId = 'solo-' + Date.now().toString(36);
    match.selfId  = id.id;
    match.seenHits = new Set();
    engine.setLive(false);
    engine.setInputEnabled(false);
    engine.setMode(playMode);
    engine.arTagMode = false;
    if (root.KWVisionAR) root.KWVisionAR.setEnabled(false);
    const tb = $('ar-target-box'); if (tb) tb.style.display = 'none';
    const cs = $('ar-cam-status'); if (cs) cs.style.display = 'none';
    const bb = $('btn-beacon-toggle'); if (bb) bb.style.display = 'none';
    const bf = $('ar-beacon-frame'); if (bf) bf.style.display = 'none';
    const sq = $('ar-squad-strip'); if (sq) sq.style.display = 'none';
    const ft = $('ar-full-tag-card'); if (ft) ft.style.display = 'none';
    const fBtn = $('btn-full-tag'); if (fBtn) fBtn.style.display = 'none';
    powerState.beaconOn = false;
    powerState.joyVisible = true;
    document.body.classList.remove('joy-hidden');
    const jLbl = $('joy-toggle-lbl'); if (jLbl) jLbl.textContent = 'MOVE ON';
    if (root.KWAr) root.KWAr.setMode(playMode);
    if (playMode === 'ar') {
      // AR Mode: spawn ONLY close-range 3D AR Drones (no distant 26m horizon arena bots!)
      engine._initArSolo({ selfId: id.id, selfName: id.name, selfColor: id.color, weapon: id.weapon });
      if (root.KWAREnemies) {
        const diff = root.KWAREnemies.setDifficulty ? root.KWAREnemies.setDifficulty(lastDroneLevel) : { label: 'MEDIUM', color: '#ffb347' };
        root.KWAREnemies.init(engine.scene, engine);
        root.KWAREnemies.onEnemyKilled = function (enemy, isHead) {
          const ks = match.scores[match.selfId];
          if (ks) ks.kills++;
          if (sound) sound.kill();
          addKillfeed(KWUI.state.identity.name, enemy.name, engine.weapon, isHead);
        };
        root.KWAREnemies.onWaveChanged = function (wave, isBoss, activeDiff) {
          const d = activeDiff || diff;
          const wEl = $('hud-wave');
          if (wEl) {
            wEl.style.display = '';
            wEl.textContent = (isBoss ? ('BOSS W' + wave) : ('WAVE ' + wave)) + ' · ' + d.label;
            wEl.style.borderColor = d.color || '#ffb347';
            wEl.style.color = d.color || '#ffb347';
          }
          const pwr = S.computeRunGunDamage ? S.computeRunGunDamage(engine.weapon, wave) : { bonusPct: 0 };
          const pwrTxt = pwr.bonusPct > 0 ? (' · PWR +' + pwr.bonusPct + '%') : '';
          if (root.KWHud) root.KWHud.showBanner((isBoss ? ('WAVE ' + wave + ' · APEX BOSS') : ('WAVE ' + wave + ' · ' + d.label)) + pwrTxt);
        };
        root.KWAREnemies.spawnWave(1);
      }
      const wEl = $('hud-wave');
      if (wEl) {
        const d = (root.KWAREnemies && root.KWAREnemies.getDifficulty) ? root.KWAREnemies.getDifficulty() : { label: 'MEDIUM', color: '#ffb347' };
        wEl.style.display = '';
        wEl.textContent = 'WAVE 1 · ' + d.label;
        wEl.style.borderColor = d.color || '#ffb347';
        wEl.style.color = d.color || '#ffb347';
      }
    } else {
      if (root.KWAREnemies) root.KWAREnemies.reset();
      const wEl = $('hud-wave');
      if (wEl) wEl.style.display = 'none';
      try {
        engine._initSolo({ selfId: id.id, selfName: id.name, selfColor: id.color, weapon: id.weapon });
      } catch (err) {
        console.error('[Solo Virtual] init failed:', err);
        KWUI.showToast('Solo Virtual error: ' + (err && err.message ? err.message : 'retry'), 2400);
        KWUI.setScreen('home');
        return;
      }
    }
    match.lineup = engine.getSoloLineup();
    match.scores = S.buildScores(match.lineup);
    initRounds(playMode === 'ar' ? 1 : (KWUI.state.lobbyRounds || 3), match.lineup);
    powerState.cool = 3; powerState.flash = 3; powerState.heat = 0;
    updatePowerBadges();
    KWUI.setScreen('match');
    if (KWUI.state.transport) KWUI.state.transport.keepScreenOn(true);
    if (sound) sound.startAmbient();
    beginCountdown();
  }

  // ------------------------------------------------------------------ start online
  function startOnlineMatch(info) {
    const id = KWUI.state.identity;
    const playMode = (info && info.arMode != null ? info.arMode : (KWUI.state && KWUI.state.lobbyAr)) ? 'ar' : 'virtual';
    lastMode = playMode;
    match.mode    = 'online';
    match.matchId = info.matchId || ('m-' + Date.now().toString(36));
    match.selfId  = info.selfId || id.id;
    match.lineup  = info.lineup || [];
    match.seenHits = new Set();
    match.earlyHits = [];
    match.hpSeq = 1;
    match.lastPoseSentAt = 0;
    match.lastPoseSig = '';
    match.lastPoseX = NaN;
    match.lastPoseZ = NaN;
    match.lastPoseYaw = NaN;
    match.lastPosePitch = NaN;
    match.opticalTags = (S.assignOpticalTags ? S.assignOpticalTags(match.lineup) : {});
    match.remoteHp = {};
    match.remoteHpSeq = {};
    match.lastRttMs = 0;
    match.lineup.forEach(function (pl) { if (pl && pl.id) { match.remoteHp[pl.id] = 100; match.remoteHpSeq[pl.id] = 0; } });
    engine.setLive(false);
    engine.setInputEnabled(false);
    engine.setMode(playMode);
    engine.arTagMode = (playMode === 'ar');
    engine._requireRosterTarget = engine.arTagMode;
    if (root.KWVisionAR) {
      root.KWVisionAR.setEnabled(engine.arTagMode);
      if (engine.arTagMode && root.KWVisionAR.setRosterPlayers) {
        root.KWVisionAR.setRosterPlayers(match.lineup, match.selfId);
      }
    }
    // Clean unobstructed rear camera in Online AR Tag Friends (NO colored border frame!).
    powerState.beaconOn = false;
    const bfClean = $('ar-beacon-frame'); if (bfClean) bfClean.style.display = 'none';
    if (engine.arTagMode) {
      renderSquadHpStrip();
    } else {
      const sq = $('ar-squad-strip'); if (sq) sq.style.display = 'none';
    }
    if (root.KWAr) {
      root.KWAr.setMode(playMode);
      if (playMode === 'ar') root.KWAr.init(document.getElementById('ar-video'));
    }
    const bBtn = $('btn-beacon-toggle'); if (bBtn) bBtn.style.display = 'none';
    const fBtn = $('btn-full-tag'); if (fBtn) fBtn.style.display = 'none';
    const cSt = $('ar-cam-status');
    if (cSt) {
      cSt.style.display = engine.arTagMode ? '' : 'none';
      if (engine.arTagMode) cSt.textContent = '● REAR CAM LIVE — TAG FRIENDS';
    }
    if (engine.arTagMode) {
      powerState.joyVisible = false;
      document.body.classList.add('joy-hidden');
      const jLbl = $('joy-toggle-lbl'); if (jLbl) jLbl.textContent = 'WALK AR';
    } else {
      powerState.joyVisible = true;
      document.body.classList.remove('joy-hidden');
      const jLbl = $('joy-toggle-lbl'); if (jLbl) jLbl.textContent = 'MOVE ON';
    }
    if (root.KWAREnemies) root.KWAREnemies.reset();
    engine._initOnline({
      selfId   : match.selfId,
      selfName : id.name,
      selfColor: id.color,
      weapon   : id.weapon,
      lineup   : match.lineup
    });
    match.scores = S.buildScores(match.lineup);
    initRounds((info && info.rounds) || (KWUI.state && KWUI.state.lobbyRounds) || S.DEFAULT_ROUNDS || 3, match.lineup);
    powerState.cool = 3; powerState.flash = 3; powerState.heat = 0;
    updatePowerBadges();

    const mc = new KWNet.MatchNet({
      transport: KWUI.state.transport,
      room     : info.room,
      selfId   : match.selfId,
      mc       : info.mc,
      lineup   : match.lineup
    });
    wireMatchNet(mc);
    match.mc = mc;
    mc.start();
    KWUI.setScreen('match');
    if (KWUI.state.transport) KWUI.state.transport.keepScreenOn(true);
    if (sound) sound.startAmbient();
    beginCountdown();
  }

  // ------------------------------------------------------------------ countdown
  function beginCountdown() {
    match.state = 'countdown';
    match.countdownAt = performance.now();
    engine.setLive(false);
    engine.setInputEnabled(false);
    showHUD(true);

    const overlay = $('countdown-overlay');
    if (overlay) overlay.style.display = '';
    const nums = [3, 2, 1];
    let i = 0;
    function tick() {
      if (i < nums.length) {
        setCountdownNum(nums[i]);
        if (sound) sound.countdown(false);
        i++;
        setTimeout(tick, 1000);
      } else {
        setCountdownNum('GO!');
        if (sound) sound.countdown(true);
        setTimeout(function(){
          if (overlay) overlay.style.display = 'none';
          beginPlaying();
        }, 300);
      }
    }
    tick();
  }

  function setCountdownNum(n) {
    const el = $('countdown-num');
    if (el) { el.textContent = n; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }

  // ------------------------------------------------------------------ playing
  function beginPlaying() {
    match.state  = 'playing';
    const roundSec = match.totalRounds > 1 ? (S.ROUND_SECONDS || 120) : S.MATCH_SECONDS;
    match.endsAt = performance.now() + roundSec * 1000;
    match.paused = false;
    match.roundBreak = false;
    updateRoundPill();
    engine.setLive(true);
    engine.setInputEnabled(true);
    // Flush any simultaneous hits that arrived during the final countdown milliseconds!
    if (match.earlyHits && match.earlyHits.length && match.mc) {
      const queued = match.earlyHits.splice(0, match.earlyHits.length);
      queued.forEach(function (ev) {
        if (ev.kind === 'ar_tag' && match.mc.callbacks && match.mc.callbacks.onArTag) {
          match.mc.callbacks.onArTag(ev.p, ev.from);
        } else if (ev.kind === 'hit' && match.mc.callbacks && match.mc.callbacks.onHit) {
          match.mc.callbacks.onHit(ev.p, ev.from);
        }
      });
    }
    updateHUD();
    if (!_hudLoopRunning) {
      _hudLoopRunning = true;
      requestAnimationFrame(hudLoop);
    }
  }

  // ------------------------------------------------------------------ HUD loop (DOM throttled for 60 FPS!)
  let _hudLoopRunning = false;
  let _lastHudFrameT = performance.now();
  let _lastHudDomT = 0;
  let _cachedWepBtns = null;
  let _cachedWepChips = null;
  let _lastActiveWep = '';
  function hudLoop() {
    if (match.state !== 'playing' && match.state !== 'countdown') { _hudLoopRunning = false; return; }
    _hudLoopRunning = true;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - _lastHudFrameT) / 1000));
    _lastHudFrameT = now;

    if (!match.paused && match.state === 'playing') {
      powerState.heat = Math.max(0, powerState.heat - dt * 26);
      if (engine && engine.mode === 'ar' && !engine.arTagMode && root.KWAREnemies) {
        root.KWAREnemies.update(dt, now, engine.player);
      }
      // Throttle heavy DOM updates to ~18 Hz (every 55 ms) — keeps WebGL smooth on all phones!
      if (now - _lastHudDomT >= 55) {
        _lastHudDomT = now;
        const hf = $('hud-heat-fill'); if (hf) hf.style.width = Math.round(powerState.heat) + '%';
        const hl = $('hud-heat-label'); if (hl) hl.textContent = Math.round(powerState.heat) + '%';

      if (engine && engine.arTagMode && root.KWVisionAR) {
        const video = document.getElementById('ar-video');
        const ownCol = (KWUI && KWUI.state && KWUI.state.identity && KWUI.state.identity.color) || '';
        const vt = root.KWVisionAR.analyze(video, now, ownCol);
        const hs3d = engine.getHudState ? engine.getHudState() : null;
        const locked3d = !!(hs3d && hs3d.targetLock);
        const soleFoeLock = !!(engine.avatars && engine.avatars.size === 1 && vt && vt.visible && vt.inCrosshair);
        const anyLock = !!(locked3d || (vt && vt.visible && vt.inCrosshair && vt.targetId) || soleFoeLock);
        const box = $('ar-target-box');
        const lbl = $('ar-target-label');
        const st  = $('ar-cam-status');
        const ch  = $('crosshair');
        if (vt && vt.visible) {
          if (box) {
            box.style.display = '';
            box.style.left = (vt.nx * 100) + '%';
            box.style.top = (vt.ny * 100) + '%';
            box.style.width = (vt.nw * 100) + '%';
            box.style.height = (vt.nh * 100) + '%';
            box.style.setProperty('--target-col', vt.colorHex || '#ff4d5e');
            box.classList.toggle('locked', anyLock);
          }
          if (lbl) {
            const targetHp = (vt.targetId && match.remoteHp[vt.targetId] != null) ? (' · ' + match.remoteHp[vt.targetId] + ' HP') : '';
            lbl.textContent = (vt.inCrosshair && vt.targetId ? 'LOCKED · ' : '') + vt.label + ' ' + vt.conf + '%' + targetHp;
          }
        } else {
          if (box) box.style.display = 'none';
        }
        if (st) {
          const rtt = match.lastRttMs > 0 ? (' · ' + match.lastRttMs + 'ms') : '';
          if (vt && vt.inCrosshair && vt.targetId) {
            st.className = 'ar-cam-status locked';
            st.textContent = '◎ ' + (vt.targetCode ? vt.targetCode + ' ' : '') + (vt.targetName || 'TARGET').toUpperCase() + ' LOCKED' + rtt + ' — FIRE!';
          } else if (locked3d) {
            st.className = 'ar-cam-status locked';
            st.textContent = '◎ TARGET IN SIGHT' + rtt + ' — FIRE!';
          } else if (soleFoeLock) {
            st.className = 'ar-cam-status locked';
            st.textContent = '◎ OPPONENT IN CROSSHAIR' + rtt + ' — FIRE!';
          } else if (vt && vt.visible && vt.matchType === 'AMBIGUOUS') {
            st.className = 'ar-cam-status';
            st.textContent = '⚠ 2 PLAYERS OVERLAP — AIM AT TARGET';
          } else {
            st.className = 'ar-cam-status clear';
            st.textContent = '● AR LIVE — AIM AT OPPONENT & FIRE';
          }
        }
        if (ch) ch.classList.toggle('target-lock', anyLock);
        const al = $('ar-radar-left'); if (al) al.style.display = 'none';
        const ar = $('ar-radar-right'); if (ar) ar.style.display = 'none';
      } else if (engine && engine.mode === 'ar' && root.KWAREnemies) {
        const dirs = root.KWAREnemies.getOffscreenDirs(engine.player.yaw, engine.player);
        const al = $('ar-radar-left'); if (al) al.style.display = dirs.left ? '' : 'none';
        const ar = $('ar-radar-right'); if (ar) ar.style.display = dirs.right ? '' : 'none';
      } else {
        const al = $('ar-radar-left'); if (al) al.style.display = 'none';
        const ar = $('ar-radar-right'); if (ar) ar.style.display = 'none';
      }
      updateHUD();
      checkMatchOver();
      }
      broadcastPose();
    }
    requestAnimationFrame(hudLoop);
  }

  function broadcastPose(force) {
    if (!match.mc || !engine) return;
    const now = performance.now();
    const p = engine.player;
    const sc = match.scores[match.selfId];
    const sig = (Math.round(p.hp) | 0) + '|' + (p.alive ? 1 : 0) + '|' + engine.weapon + '|' + (match.hpSeq | 0);
    const moved = isNaN(match.lastPoseX)
      || Math.abs(p.x - match.lastPoseX) > 0.03
      || Math.abs(p.z - match.lastPoseZ) > 0.03
      || Math.abs(p.yaw - match.lastPoseYaw) > 0.025
      || Math.abs((p.pitch || 0) - match.lastPosePitch) > 0.025;
    const sigChanged = sig !== match.lastPoseSig;
    const minInterval = (moved || sigChanged) ? 160 : 700;
    if (!force && !sigChanged && (now - match.lastPoseSentAt < minInterval)) return;
    match.lastPoseSentAt = now;
    match.poseTimer = now;
    match.lastPoseSig = sig;
    match.lastPoseX = p.x;
    match.lastPoseZ = p.z;
    match.lastPoseYaw = p.yaw;
    match.lastPosePitch = p.pitch || 0;
    match.mc.sendPose({
      x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch,
      hp: p.hp, alive: p.alive,
      seq: match.hpSeq,
      weapon: engine.weapon,
      kills : sc ? sc.kills  : 0,
      deaths: sc ? sc.deaths : 0,
      name  : KWUI.state.identity.name,
      color : KWUI.state.identity.color
    });
  }

  // lightweight DOM diff-cache so 60 FPS loop never thrashes layout on unchanged values
  const _hudCache = { hp: -1, hpCol: '', ammo: '', wn: '', wc: '', timer: '', score: '', leader: '', pwr: '' };

  function updateHUD() {
    if (!engine) return;
    const hs = engine.getHudState();
    if (root.KWHud) {
      root.KWHud.update(hs);
    }
    const sc = match.scores[match.selfId] || { kills:0, deaths:0 };
    const timeLeft = match.endsAt ? Math.max(0, (match.endsAt - performance.now()) / 1000) : S.MATCH_SECONDS;

    // hp
    if (hs.hp !== _hudCache.hp) {
      _hudCache.hp = hs.hp;
      const hpNum = $('hud-hp-num');
      const hpBar = $('hud-hp-bar-fill');
      if (hpNum) hpNum.textContent = hs.hp;
      if (hpBar) {
        hpBar.style.width = hs.hp + '%';
        const col = hs.hp > 50 ? '#4cf' : hs.hp > 25 ? '#fa0' : '#f44';
        if (col !== _hudCache.hpCol) { _hudCache.hpCol = col; hpBar.style.background = col; }
      }
    }

    // ammo
    const ammoStr = hs.ammo + ' / ' + hs.mag;
    if (ammoStr !== _hudCache.ammo) {
      _hudCache.ammo = ammoStr;
      const ammoEl = $('hud-ammo');
      if (ammoEl) ammoEl.textContent = ammoStr;
    }

    // weapon name & per-run power damage badge (AR Drones solo)
    if (hs.weaponName !== _hudCache.wn || hs.weaponColor !== _hudCache.wc) {
      _hudCache.wn = hs.weaponName; _hudCache.wc = hs.weaponColor;
      const wnEl = $('hud-weapon-name');
      if (wnEl) { wnEl.textContent = hs.weaponName; wnEl.style.color = hs.weaponColor; }
    }
    const pwrEl = $('hud-pwr-badge');
    if (pwrEl) {
      if (match.mode === 'solo' && engine && engine.mode === 'ar' && !engine.arTagMode && root.KWAREnemies && S.computeRunGunDamage) {
        const pwr = S.computeRunGunDamage(hs.weapon, root.KWAREnemies.wave || 1);
        const pwrStr = pwr.bonusPct > 0 ? ('DMG ' + pwr.dmg + ' (+' + pwr.bonusPct + '%)') : ('DMG ' + pwr.dmg + ' (+' + pwr.perWavePct + '%/W)');
        if (pwrStr !== _hudCache.pwr) { _hudCache.pwr = pwrStr; pwrEl.style.display = ''; pwrEl.textContent = pwrStr; }
      } else if (_hudCache.pwr !== '') {
        _hudCache.pwr = ''; pwrEl.style.display = 'none';
      }
    }

    // reload bar
    const rlEl = $('hud-reload-bar');
    if (rlEl) {
      rlEl.style.display = hs.reloading ? '' : 'none';
      const rlFill = $('hud-reload-fill');
      if (rlFill) rlFill.style.width = (hs.reloadPct * 100) + '%';
    }

    // crosshair spread
    const ch = $('crosshair');
    if (ch) ch.style.setProperty('--spread', hs.spreadPx + 'px');

    // sniper scope
    const scope = $('sniper-scope');
    if (scope) scope.style.display = hs.zoom ? '' : 'none';

    // hit marker
    if (ch) {
      ch.classList.toggle('hit',  hs.hitMarker > 0);
      ch.classList.toggle('kill', hs.hitKill);
      ch.classList.toggle('head', hs.hitHead);
    }

    // hurt vignette
    const vign = $('hurt-vignette');
    if (vign) {
      vign.style.opacity = hs.hurtFlash;
      vign.style.setProperty('--dir', hs.hurtDir + 'rad');
    }

    // timer
    const timerStr = S.formatTime(timeLeft);
    if (timerStr !== _hudCache.timer) {
      _hudCache.timer = timerStr;
      const tmEl = $('hud-timer');
      if (tmEl) tmEl.textContent = timerStr;
    }

    // score
    const rk = match.roundKills[match.selfId] != null ? match.roundKills[match.selfId] : sc.kills;
    const rt = match.roundTarget || S.SCORE_LIMIT;
    const scoreStr = match.totalRounds > 1 ? (rk + ' / ' + rt + '  (W:' + (match.roundWins[match.selfId] || 0) + ')') : (sc.kills + ' / ' + S.SCORE_LIMIT);
    if (scoreStr !== _hudCache.score) {
      _hudCache.score = scoreStr;
      const scEl = $('hud-score');
      if (scEl) scEl.textContent = scoreStr;
    }
    updateRoundPill();

    // leader
    const sorted = S.sortedScores(match.scores, match.selfId);
    const leader = sorted[0];
    const leadStr = (leader && leader.id !== match.selfId) ? ('👑 ' + leader.name + ' ' + leader.kills) : '';
    if (leadStr !== _hudCache.leader) {
      _hudCache.leader = leadStr;
      const ldEl = $('hud-leader');
      if (ldEl) ldEl.textContent = leadStr;
    }

    // weapon bar highlight
    updateWeaponBar(hs.weapon);

    // respawn overlay
    if (!hs.alive && match.state === 'playing' && match.respawnAt) {
      const left = Math.max(0, Math.ceil((match.respawnAt - performance.now()) / 1000));
      const rsEl = $('respawn-num');
      if (rsEl) rsEl.textContent = left;
      const rsOver = $('respawn-overlay');
      if (rsOver) rsOver.style.display = '';
    } else {
      const rsOver = $('respawn-overlay');
      if (rsOver) rsOver.style.display = 'none';
    }

    // death info (shows clear killer name + full weapon name + headshot tag)
    const diEl = $('death-info');
    if (diEl && match.deathInfo) {
      const m = S.formatKillMessage(match.deathInfo.byName, KWUI.state.identity.name, match.deathInfo.weapon, match.deathInfo.head, { isSelfVictim: true });
      diEl.textContent = m.respawn;
    }
  }

  function updateWeaponBar(activeId) {
    if (_lastActiveWep === activeId) return;
    _lastActiveWep = activeId;
    if (!_cachedWepBtns) _cachedWepBtns = document.querySelectorAll('.wep-btn');
    if (!_cachedWepChips) _cachedWepChips = document.querySelectorAll('.wep-chip');
    _cachedWepBtns.forEach(function(btn){
      btn.classList.toggle('active', btn.dataset.wid === activeId);
    });
    _cachedWepChips.forEach(function(btn){
      btn.classList.toggle('active', btn.getAttribute('onclick') && btn.getAttribute('onclick').indexOf("'" + activeId + "'") >= 0);
    });
  }

  // ------------------------------------------------------------------ killfeed
  const killfeed = [];
  function addKillfeed(killer, victim, weapon, head) {
    const w = S.WEAPON_MAP[weapon];
    killfeed.push({ killer: killer, victim: victim, weapon: w ? w.name : weapon, head: !!head, ts: performance.now() });
    if (killfeed.length > 6) killfeed.shift();
    renderKillfeed();
  }

  function renderKillfeed() {
    const el = $('killfeed');
    if (!el) return;
    const now = performance.now();
    const recent = killfeed.filter(function(k){ return now - k.ts < 6500; });
    el.innerHTML = recent.map(function(k){
      return '<div class="kf-row"><span class="kf-killer">' + esc(k.killer) + '</span>'
        + '<span class="kf-wep dim">' + esc(k.weapon) + (k.head ? ' ☆' : '') + '</span>'
        + '<span class="kf-victim">' + esc(k.victim) + '</span></div>';
    }).join('');
  }

  // ------------------------------------------------------------------ match / round over check
  function checkMatchOver() {
    if (match.state !== 'playing' || match.roundBreak) return;
    if (match.mode === 'solo' && engine && engine.mode === 'ar' && !engine.arTagMode) {
      if (match.endsAt && performance.now() >= match.endsAt) { endMatch(); }
      return;
    }
    const target = match.roundTarget || S.SCORE_LIMIT;
    let winnerId = '';
    let bestRk = -1;
    Object.keys(match.scores || {}).forEach(function (id) {
      const k = match.roundKills[id] || 0;
      if (k > bestRk) { bestRk = k; winnerId = id; }
    });
    const hitTarget = winnerId && bestRk >= target;
    const timeUp = !!(match.endsAt && performance.now() >= match.endsAt);
    if (!hitTarget && !timeUp) return;

    if (winnerId) match.roundWins[winnerId] = (match.roundWins[winnerId] || 0) + 1;
    const wName = (winnerId && match.scores[winnerId]) ? match.scores[winnerId].name : 'Draw';

    if (match.currentRound < match.totalRounds) {
      match.roundBreak = true;
      match.state = 'countdown';
      engine.setLive(false);
      engine.setInputEnabled(false);
      const finished = match.currentRound;
      if (root.KWHud) root.KWHud.showBanner('ROUND ' + finished + ' WINNER: ' + wName.toUpperCase());
      KWUI.showToast('Round ' + finished + ' won by ' + wName + ' — starting Round ' + (finished + 1) + '/' + match.totalRounds, 2400);
      setTimeout(function () {
        if (match.state === 'over' || match.state === 'idle') return;
        match.currentRound++;
        Object.keys(match.roundKills).forEach(function (id) { match.roundKills[id] = 0; });
        if (engine) {
          const sp = engine.arTagMode ? { x: 0, z: 0, yaw: 0 } : S.SPAWN_POINTS[0];
          engine.respawnLocal(sp);
          if (engine.avatars) {
            engine.avatars.forEach(function (av) {
              av.hp = 100; av.alive = true; av._hpSeq = 0;
              if (root.KWAvatars && root.KWAvatars.refreshNameplate) root.KWAvatars.refreshNameplate(av, true);
            });
          }
        }
        Object.keys(match.remoteHp).forEach(function (id) { match.remoteHp[id] = 100; });
        Object.keys(match.remoteHpSeq).forEach(function (id) { match.remoteHpSeq[id] = 0; });
        match.hpSeq++;
        if (engine && engine.arTagMode) renderSquadHpStrip();
        if (match.mc) { match.mc.sendRespawn(); broadcastPose(true); }
        match.roundBreak = false;
        beginCountdown();
      }, 2400);
      return;
    }
    endMatch();
  }

  function endMatch() {
    if (match.state === 'over') { showHUD(false); return; }
    match.state = 'over';
    match.paused = false;
    showHUD(false);
    engine.setLive(false);
    engine.setInputEnabled(false);
    if (match.mc) { match.mc.stop(); match.mc = null; }
    if (sound) sound.stopAmbient();
    if (root.KWAr) root.KWAr.stopCamera();
    if (root.KWVisionAR) root.KWVisionAR.setEnabled(false);
    if (KWUI.state.transport) KWUI.state.transport.keepScreenOn(false);
    showResults();
  }

  // ------------------------------------------------------------------ respawn
  function startRespawnCountdown(by, byName, weapon, head) {
    match.deathInfo = { by: by, byName: byName, weapon: weapon, head: head };
    match.respawnAt = performance.now() + S.RESPAWN_MS;
    setTimeout(doRespawn, S.RESPAWN_MS);
  }

  function doRespawn() {
    if (match.state !== 'playing') return;
    // pick safest spawn
    const p  = engine.player;
    const sp = S.SPAWN_POINTS.map(function(s){
      let minD = 999;
      engine.avatars.forEach(function(av){ if (av.alive) minD = Math.min(minD, Math.hypot(av.x - s.x, av.z - s.z)); });
      return { sp: s, d: minD + Math.random() * 4 };
    }).sort(function(a,b){ return b.d - a.d; })[0].sp;
    engine.respawnLocal(sp);
    match.hpSeq++;
    match.respawnAt  = 0;
    match.deathInfo  = null;
    if (match.mc) { match.mc.sendRespawn(); broadcastPose(true); }
    if (sound) sound.spawn();
    updateHUD();
  }

  // ------------------------------------------------------------------ results
  function showResults() {
    const el = $('screen-results');
    if (!el) return;
    showHUD(false);
    KWUI.setScreen('results');
    const sorted = S.sortedScores(match.scores, match.selfId).map(function (s) {
      return Object.assign({}, s, { roundWins: match.roundWins[s.id] || 0 });
    }).sort(function (a, b) {
      if (match.totalRounds > 1 && b.roundWins !== a.roundWins) return b.roundWins - a.roundWins;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return a.deaths - b.deaths;
    });
    const me = sorted.find(function(s){ return s.isSelf; });
    const winner = sorted[0];
    const isVictory = me && winner && me.id === winner.id;

    const hdr = $('results-header');
    if (hdr) {
      hdr.textContent = (isVictory ? 'VICTORY' : 'DEFEAT') + (match.totalRounds > 1 ? (' · ' + match.totalRounds + ' ROUNDS') : '');
      hdr.className = isVictory ? 'results-win' : 'results-loss';
    }

    const tbody = $('results-tbody');
    if (tbody) {
      tbody.innerHTML = sorted.map(function(s, i){
        return '<tr class="' + (s.isSelf ? 'self-row' : '') + '">'
          + '<td>' + (i+1) + '</td>'
          + '<td><span style="color:' + esc(s.color) + '">●</span> ' + esc(s.name) + (s.bot?' 🤖':'') + '</td>'
          + '<td>' + s.roundWins + '</td>'
          + '<td>' + s.kills + '</td>'
          + '<td>' + s.deaths + '</td>'
          + '</tr>';
      }).join('');
    }

    const againBtn = $('btn-play-again');
    if (againBtn) againBtn.style.display = match.mode === 'solo' ? '' : 'none';
    const lobbyBtn = $('btn-back-lobby');
    if (lobbyBtn) lobbyBtn.style.display = match.mode === 'online' ? '' : 'none';
    if (KWUI.state.transport) KWUI.state.transport.keepScreenOn(false);
  }

  // ------------------------------------------------------------------ pause
  function showPause() {
    if (match.state !== 'playing' || match.paused) return;
    match.paused = true;
    engine.setLive(false);
    engine.setInputEnabled(false);
    engine.releasePointerLock && engine.releasePointerLock();
    const ov = $('pause-overlay');
    if (ov) ov.style.display = '';
    if (sound) sound.stopAmbient();
  }

  function resumeMatch() {
    if (!match.paused) return;
    const ov = $('pause-overlay');
    if (ov) ov.style.display = 'none';
    match.paused = false;
    engine.setLive(true);
    engine.setInputEnabled(true);
    if (sound) sound.startAmbient();
  }

  function leaveMatch() {
    match.paused = false;
    showHUD(false);
    const pv = $('pause-overlay'); if (pv) pv.style.display = 'none';
    const rs = $('respawn-overlay'); if (rs) rs.style.display = 'none';
    const sb = $('scoreboard-overlay'); if (sb) sb.style.display = 'none';
    if (root.KWVisionAR) root.KWVisionAR.setEnabled(false);
    if (engine) engine.arTagMode = false;
    const tb = $('ar-target-box'); if (tb) tb.style.display = 'none';
    const cs = $('ar-cam-status'); if (cs) cs.style.display = 'none';
    const bf = $('ar-beacon-frame'); if (bf) bf.style.display = 'none';
    const sq = $('ar-squad-strip'); if (sq) sq.style.display = 'none';
    const ft = $('ar-full-tag-card'); if (ft) ft.style.display = 'none';
    const fBtn = $('btn-full-tag'); if (fBtn) fBtn.style.display = 'none';
    const bb = $('btn-beacon-toggle'); if (bb) bb.style.display = 'none';
    if (root.KWAr) root.KWAr.stopCamera();
    endMatch();
    if (KWUI.state.lobby) {
      KWUI.state.lobby.resume();
      KWUI.setScreen('lobby');
    } else {
      KWUI.setScreen('home');
    }
  }

  // ------------------------------------------------------------------ scoreboard (Tab)
  let _sbVisible = false;
  function showScoreboard(on) {
    _sbVisible = on;
    const el = $('scoreboard-overlay');
    if (!el) return;
    if (!on) { el.style.display = 'none'; return; }
    el.style.display = '';
    const sorted = S.sortedScores(match.scores, match.selfId);
    const tbody = $('sb-tbody');
    if (tbody) {
      tbody.innerHTML = sorted.map(function(s, i){
        return '<tr class="' + (s.isSelf ? 'self-row' : '') + '">'
          + '<td>' + (i+1) + '</td>'
          + '<td><span style="color:' + esc(s.color) + '">●</span> ' + esc(s.name) + '</td>'
          + '<td>' + s.kills + '</td>'
          + '<td>' + s.deaths + '</td>'
          + '</tr>';
      }).join('');
    }
  }

  // ------------------------------------------------------------------ HUD visibility
  function showHUD(on) {
    const hud = $('hud');
    if (hud) hud.style.display = on ? '' : 'none';
  }

  // ------------------------------------------------------------------ touch controls
  function setupTouchControls() {
    // joystick
    const joyZone = $('joy-zone');
    if (!joyZone) return;
    let joyId = null, joyOriX = 0, joyOriZ = 0;
    const JOY_R = 42;
    joyZone.addEventListener('pointerdown', function(e){
      if (joyId !== null) return;
      joyId = e.pointerId;
      joyOriX = e.clientX; joyOriZ = e.clientY;
      try { joyZone.setPointerCapture(e.pointerId); } catch(err){}
      e.preventDefault();
    }, { passive: false });
    joyZone.addEventListener('pointermove', function(e){
      if (e.pointerId !== joyId) return;
      const dx = e.clientX - joyOriX, dy = e.clientY - joyOriZ;
      const len = Math.hypot(dx, dy);
      const nx  = len > JOY_R ? dx / len : dx / JOY_R;
      const ny  = len > JOY_R ? dy / len : dy / JOY_R;
      engine.setMoveInput(nx, -ny);
      engine.setSprint && engine.setSprint(len > JOY_R * 0.88);
      const knob = $('joy-knob');
      if (knob) {
        const cx = clamp(dx, -JOY_R, JOY_R), cy = clamp(dy, -JOY_R, JOY_R);
        knob.style.transform = 'translate(' + cx + 'px,' + cy + 'px)';
      }
      e.preventDefault();
    }, { passive: false });
    const joyReset = function(){
      joyId = null;
      if (engine) {
        engine.setMoveInput(0, 0);
        engine.setSprint && engine.setSprint(false);
      }
      const knob = $('joy-knob');
      if (knob) knob.style.transform = 'translate(0,0)';
    };
    const joyEnd = function(e){
      if (e && joyId !== null && e.pointerId != null && e.pointerId !== joyId) return;
      joyReset();
    };
    joyZone.addEventListener('pointerup',          joyEnd);
    joyZone.addEventListener('pointercancel',      joyEnd);
    joyZone.addEventListener('lostpointercapture', joyEnd);
    window.addEventListener('blur', joyReset);
    document.addEventListener('visibilitychange', function(){ if (document.hidden) joyReset(); });

    // touch look
    const lookZone = $('touch-look');
    if (lookZone) engine.attachTouchLook(lookZone);

    // fire button (strict per-click release guards — NEVER sticks on!)
    const fireBtn = $('btn-touch-fire');
    if (fireBtn) {
      let firePid = null;
      const startFire = function(e){
        if (firePid !== null) return;
        firePid = e.pointerId;
        try { fireBtn.setPointerCapture(e.pointerId); } catch(err){}
        engine.setFireHeld(true);
      };
      const stopFire = function(e){
        if (e && firePid !== null && e.pointerId != null && e.pointerId !== firePid) return;
        firePid = null;
        engine.setFireHeld(false);
      };
      fireBtn.addEventListener('pointerdown', startFire, { passive: true });
      fireBtn.addEventListener('pointerup', stopFire, { passive: true });
      fireBtn.addEventListener('pointercancel', stopFire, { passive: true });
      fireBtn.addEventListener('pointerleave', stopFire, { passive: true });
      fireBtn.addEventListener('lostpointercapture', stopFire, { passive: true });
      window.addEventListener('blur', function(){ firePid = null; if (engine) engine.setFireHeld(false); });
      document.addEventListener('visibilitychange', function(){ if (document.hidden) { firePid = null; if (engine) engine.setFireHeld(false); } });
    }

    // ADS / Scope button (left side)
    const adsBtn = $('btn-touch-ads');
    if (adsBtn) {
      adsBtn.addEventListener('pointerdown', function(){ engine.setAds(true); adsBtn.classList.add('scope-on'); }, { passive: true });
      const endAds = function(){ engine.setAds(false); adsBtn.classList.remove('scope-on'); };
      adsBtn.addEventListener('pointerup',     endAds, { passive: true });
      adsBtn.addEventListener('pointercancel', endAds, { passive: true });
    }

    // Power-ups: Cooldown Device + Flash Bang (Light Wars AR)
    const coolBtn = $('btn-touch-cool');
    if (coolBtn) coolBtn.addEventListener('pointerdown', useCooldownDevice, { passive: true });
    const flashBtn = $('btn-touch-flash');
    if (flashBtn) flashBtn.addEventListener('pointerdown', useFlashBang, { passive: true });

    // Quick Swap Gun button
    const swapBtn = $('btn-touch-swap');
    if (swapBtn) swapBtn.addEventListener('pointerdown', function(){ if (engine) engine.cycleWeapon(1); }, { passive: true });

    // jump
    const jumpBtn = $('btn-touch-jump');
    if (jumpBtn) jumpBtn.addEventListener('pointerdown', function(){ engine.jump(); }, { passive: true });

    // reload
    const rlBtn = $('btn-touch-reload');
    if (rlBtn) rlBtn.addEventListener('pointerdown', function(){ engine.reload(); }, { passive: true });

    // weapon buttons in HUD bar
    document.querySelectorAll('.wep-btn').forEach(function(btn){
      btn.addEventListener('pointerdown', function(){ engine.selectWeapon(btn.dataset.wid); }, { passive: true });
    });

    // scoreboard touch
    const sbBtn = $('btn-scoreboard');
    if (sbBtn) {
      sbBtn.addEventListener('pointerdown', function(){ showScoreboard(true);  }, { passive: true });
      sbBtn.addEventListener('pointerup',   function(){ showScoreboard(false); }, { passive: true });
    }
  }

  // keyboard scoreboard
  document.addEventListener('keydown', function(e){ if (e.code === 'Tab') { e.preventDefault(); showScoreboard(true);  } });
  document.addEventListener('keyup',   function(e){ if (e.code === 'Tab') { e.preventDefault(); showScoreboard(false); } });
  document.addEventListener('keydown', function(e){ if (e.code === 'Escape' && match.state === 'playing' && !match.paused) showPause(); });

  // ------------------------------------------------------------------ back-button (Android)
  root.KWHandleBack = function() {
    if (match.state === 'over')      { showHUD(false); KWUI.setScreen('home'); return true; }
    if (match.paused)                { resumeMatch(); return true; }
    if (match.state === 'playing')   { showPause(); return true; }
    return KWUI.handleBack();
  };

  // ------------------------------------------------------------------ wire KWUI hooks
  KWUI.hooks.onLobbyStart     = startOnlineMatch;
  KWUI.hooks.onTransportEvent = null; // no-op; transport events fully handled in ui.js
  KWUI.hooks.onWeaponChange   = function(id){ if (engine) engine.selectWeapon(id); };
  KWUI.hooks.setSens          = function(v){ if (engine) engine.setSensitivity(v); };
  KWUI.hooks.getEngineSens    = function(){ return engine ? engine.sens : 1.0; };
  KWUI.hooks.setGraphicsPreset = function(p){ return (engine && engine.setGraphicsPreset) ? engine.setGraphicsPreset(p) : p; };
  KWUI.hooks.getGraphicsPreset = function(){ return (engine && engine.graphicsPreset) ? engine.graphicsPreset : 'auto'; };

  // expose helpers for buttons
  root.KWApp = {
    startSolo      : startSolo,
    startArSolo    : startArSolo,
    startArTag     : startArTag,
    resumeMatch    : resumeMatch,
    leaveMatch     : leaveMatch,
    showPause      : showPause,
    showScoreboard : showScoreboard,
    recenterAr     : recenterAr,
    toggleJoystick : toggleJoystick,
    toggleBeacon   : toggleBeacon,
    toggleFullTagCard: toggleFullTagCard,
    useCooldown    : useCooldownDevice,
    useFlashBang   : useFlashBang
  };
  if (root.KWUI) {
    root.KWUI.toggleLobbyAr = function () {
      root.KWUI.state.lobbyAr = !root.KWUI.state.lobbyAr;
      if (root.KWUI.state.lobby && root.KWUI.state.lobby.setArMode) {
        root.KWUI.state.lobby.setArMode(root.KWUI.state.lobbyAr);
      }
      const b = $('btn-lobby-ar');
      if (b) b.textContent = root.KWUI.state.lobbyAr ? '◉ AR MODE: ON' : '◫ VIRTUAL MODE';
      root.KWUI.showToast(root.KWUI.state.lobbyAr ? 'Online Lobby set to LIVE AR MODE!' : 'Online Lobby set to VIRTUAL ARENA', 1300);
    };
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    // audio
    sound = new KWSound();
    try {
      const muted = localStorage.getItem('kw_muted') === '1';
      if (muted) sound.setMuted(true);
    } catch(e){}
    KWUI.setSound(sound);

    // engine
    const canvas = $('scene');
    engine = new KwEngine(canvas, {
      sound    : sound,
      callbacks: engineCallbacks,
      lite     : false
    });
    engine.start();

    // set scenic background pose (player out of arena but camera looks at center)
    engine.player.x = 0; engine.player.z = -26.5;
    engine.player.yaw = 0; engine.player.pitch = 0;
    engine.player.alive = true;

    // detect touch mode precisely
    const isAndroid = /Android/i.test(navigator.userAgent || '');
    const isCoarse  = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    engine.touchMode = isAndroid || isCoarse;
    if (engine.touchMode) document.body.classList.add('touch');

    // touch controls setup
    setupTouchControls();

    // pause/resume buttons
    const pauseResumeBtn = $('btn-pause-resume');
    if (pauseResumeBtn) pauseResumeBtn.addEventListener('click', resumeMatch);
    const pauseLeaveBtn  = $('btn-pause-leave');
    if (pauseLeaveBtn)   pauseLeaveBtn.addEventListener('click', leaveMatch);

    // results buttons
    const againBtn = $('btn-play-again');
    if (againBtn) againBtn.addEventListener('click', function () { startSolo(lastMode); });
    const lobbyBtn = $('btn-back-lobby');
    if (lobbyBtn) lobbyBtn.addEventListener('click', function(){
      if (KWUI.state.lobby) { KWUI.state.lobby.resume(); KWUI.setScreen('lobby'); }
      else KWUI.setScreen('home');
    });

    // pause mute/sens
    const pMute = $('btn-pause-mute');
    if (pMute) pMute.addEventListener('click', function(){ KWUI.toggleMute(); });
    const pSens = $('pause-sens');
    if (pSens) {
      pSens.value = engine.sens;
      pSens.addEventListener('input', function(){ engine.setSensitivity(this.value); });
    }

    // boot UI
    KWUI.boot();
  }

  // run after DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})(typeof self !== 'undefined' ? self : window);
