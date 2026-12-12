// SD.audio: lazy AudioContext, mixer, event wiring, shots-in-key, band clock, positional cues, offline render.
// The context is created on the first click/keypress (autoplay rule); in ?test=1 it is never created.
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  var S = A.synth, T = A.theory;
  A.ctx = null; A.rig = null; A.band = null; A.enabled = false; A.error = null;
  A.picker = new T.Picker();
  A.lastNotes = [];          // recent shot notes {t, instrument, notes, chord} (debug/tests)
  A.song = T.defaultSong();
  var shotVoices = [], spatials = [], cueLast = {}, offset = null, titleT0 = 0, vol = {}, wasPaused = false;
  var encoreOn = false, LATENCY = 0.04;

  function on(name, fn) { if (SD.on) SD.on(name, fn); }
  function worldTime() { return (SD.world && typeof SD.world.time === 'number') ? SD.world.time : 0; }
  function gameState() { return SD.game && SD.game.state; }
  function listener() {
    var p = SD.world && SD.world.player;
    if (!p) return null;
    return { x: p.x, y: p.y, z: (p.z || 0) + 0.64, angle: p.angle || 0 };
  }
  // Song time the band is sounding right now (ctx time - band offset); falls back to the world clock.
  A.songTime = function () {
    if (A.ctx && offset != null) return A.ctx.currentTime - offset;
    return gameState() === 'playing' ? worldTime() : (A.ctx ? A.ctx.currentTime - titleT0 : 0);
  };

  // ---- Context ---------------------------------------------------------------------------------------
  A.unlock = function (force) {
    if (SD.test && !force) return false;
    try {
      if (!A.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { A.error = 'Web Audio unavailable'; return false; }
        A.ctx = new AC({ latencyHint: 'interactive' });
        A.rig = S.makeRig(A.ctx);
        A.band = new A.Band(A.rig, A.song);
        A.band.startCrowd();
        titleT0 = A.ctx.currentTime;
        A.enabled = true;
        applyVolumes(true);
      }
      if (A.ctx.state === 'suspended' && !isPaused()) A.ctx.resume();
      return true;
    } catch (e) { A.error = String(e); A.enabled = false; return false; }
  };
  function isPaused() { return !!(SD.paused || gameState() === 'paused'); }
  A.setPaused = function (p) {
    if (!A.ctx) return;
    try { if (p) A.ctx.suspend(); else A.ctx.resume(); } catch (e) {}
  };

  function applyVolumes(now) {
    if (!A.rig) return;
    var v = (SD.settings && SD.settings.volume) || {};
    var m = v.master == null ? 0.8 : v.master, mu = v.music == null ? 0.8 : v.music, sf = v.sfx == null ? 1 : v.sfx;
    if (!now && vol.m === m && vol.mu === mu && vol.sf === sf) return;
    vol = { m: m, mu: mu, sf: sf };
    var t = A.ctx.currentTime;
    A.rig.master.gain.setTargetAtTime(0.8 * m * m, t, 0.02);   // squared: sliders feel more even
    A.rig.music.gain.setTargetAtTime(mu * mu, t, 0.02);
    A.rig.sfx.gain.setTargetAtTime(sf * sf, t, 0.02);
  }
  A.applySettings = function () { applyVolumes(true); };
  // Options preview: play a short sample through the matching bus so volume changes are audible, even while
  // paused (the context is resumed for a moment, then suspended again if the game is still paused).
  var previewTimer = null;
  A.preview = function (kind) {
    if (!A.unlock(false) || !A.rig) return false;
    var c = A.ctx;
    try { if (c.state === 'suspended') c.resume(); } catch (e) {}
    applyVolumes(true);
    var t = c.currentTime + 0.02, song = A.song, ch = T.chordAt(song, A.songTime());
    var root = T.chordTones(song, ch, 40, 52)[0] || 40;
    if (kind === 'music') {
      S.kick(A.rig, t, 0.8, A.rig.drums); S.hat(A.rig, t + 0.12, 0.8, false, A.rig.drums);
      S.pluck(A.rig, t, { inst: 'electric', notes: T.chordTones(song, ch, 52, 67).slice(0, 4), vel: 0.4, drive: 1.3, strum: 0.012, dur: 0.6 }, A.rig.band);
    } else {
      S.pluck(A.rig, t, { inst: 'electric', notes: [root, root + 12], vel: 0.6, drive: 6 }, A.rig.sfx);
    }
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(function () { previewTimer = null; if (isPaused() && A.ctx) try { A.ctx.suspend(); } catch (e) {} }, 900);
    return true;
  };

  // The band's song = the level's song meta (bpm, key, chords; C3) compiled with the metal template (songs.js).
  function setSongFromLevel() {
    var lv = (SD.world && SD.world.level) || (SD.LEVELS && SD.LEVELS.gig);
    A.song = A.songs.forLevel(lv);
    if (A.band) A.band.setSong(A.song);
  }
  // Big moments -> a breakdown on the next bar line (1-2 bars).
  A.breakdown = function (bars) { return A.band ? A.band.requestBreakdown(bars) : false; };
  // Swap the whole song (e.g. a Djent Mode power-up) and crossfade; A.swapSong(null, s) fades back.
  A.swapSong = function (songDef, fade) { if (A.band) A.band.swap(songDef, fade); };

  // ---- Shots: every shot is a note of the song, played immediately ------------------------------------
  // Plays on any rig at time t. Returns {notes, out, end}.
  // Per-instrument loudness so every instrument sits at a similar level above the band, whatever intensity
  // combat sends (intensity only shades the level a little and changes brightness/drive).
  var LOUD = { electric: 1.0, banjo: 5.5, bass: 0.6 };
  A.LOUD = LOUD;
  function playShot(rig, t, song, picker, e, songT, band) {
    var inst = e.instrument || 'electric', inten = e.intensity == null ? 0.5 : Math.max(0, Math.min(1, e.intensity));
    var bd = band ? band.breakdownAt(songT) : null;
    var pk = e.notes ? { notes: e.notes, root: e.notes[0], chord: '' } // forced notes (tests)
      : picker.pick(song, inst, inten, songT, bd);
    var vel = (LOUD[inst] || LOUD.electric) * (0.8 + 0.2 * inten);
    var out, f = T.mtof(pk.root);
    S.duck(rig, t, 4.5);
    if (inst === 'banjo') {
      out = S.pluck(rig, t, { inst: 'banjo', notes: pk.notes, vel: vel }, rig.sfx);
      S.noise(rig, t, { dur: 0.012, gain: 0.22 * vel, filter: { type: 'highpass', f: 2500 } }, rig.sfx); // pick click
    } else if (inst === 'bass') {
      out = S.pluck(rig, t, { inst: 'bass', notes: pk.notes, vel: vel, drive: 2.5 }, rig.sfx);
      S.tone(rig, t, { type: 'sine', f0: f * 2, f1: f, glide: 0.06, dur: 0.45, gain: 0.6 * vel }, rig.sfx); // sub shockwave
      S.noise(rig, t, { dur: 0.12, gain: 0.2 * vel, filter: { type: 'lowpass', f: 400 } }, rig.sfx);
    } else {
      out = S.pluck(rig, t, { inst: inst === 'electric' ? 'electric' : inst, notes: pk.notes, vel: vel, drive: 4 + inten * 5, strum: 0.004 }, rig.sfx);
      S.tone(rig, t, { type: 'sine', f0: T.mtof(pk.root + 24), dur: 0.12, gain: 0.08 * vel }, rig.sfx); // magic shimmer, in key
    }
    return { notes: pk.notes, chord: pk.chord, out: out, end: out ? out._end : t + 0.5 };
  }
  A.playShotOn = playShot;

  function onShot(e) {
    e = e || {};
    var songT = A.songTime();       // the chord the band is actually sounding, not the (slightly earlier) world clock
    if (!A.rig) { // still pick the note so the riff state follows the game even when silent
      var pk = A.picker.pick(A.song, e.instrument || 'electric', e.intensity, songT);
      remember(songT, e.instrument, pk.notes, pk.chord); return;
    }
    var t = A.ctx.currentTime;
    var r = playShot(A.rig, t, A.band ? A.band.activeSong() : A.song, A.picker, e, songT, A.band);
    remember(songT, e.instrument, r.notes, r.chord);
    shotVoices.push(r);
    // Voice limit: at most 6 shot voices ring at once; the oldest fades out fast.
    shotVoices = shotVoices.filter(function (v) { return v.end > t; });
    while (shotVoices.length > 6) { var old = shotVoices.shift(); try { old.out.gain.setTargetAtTime(0, t, 0.015); } catch (er) {} }
  }
  function remember(t, inst, notes, chord) { A.lastNotes.push({ t: t, instrument: inst || 'electric', notes: notes, chord: chord }); if (A.lastNotes.length > 64) A.lastNotes.shift(); }

  // ---- Cues --------------------------------------------------------------------------------------------
  // pos {x,y,z} -> positional; id -> follows that entity while it rings. Throttled per name (40 ms).
  A.cue = function (name, pos, id, minGap) {
    if (!A.rig || !name) return false;
    var c = A.ctx, t = c.currentTime;
    var key = name + (id == null ? '' : '#' + id);
    if (cueLast[key] != null && t - cueLast[key] < (minGap || 0.04)) return false;
    if (!A.sfx.has(name)) return false;
    // global voice cap for positional cues
    spatials = spatials.filter(function (s) { return s.until > t; });
    if (spatials.length > 24) return false;
    cueLast[key] = t;
    var dest = A.rig.sfx, sp = null, L = listener();
    if (pos && pos.x != null && L) {
      sp = S.spatial(A.rig, { x: pos.x, y: pos.y, z: pos.z || 0.5 }, L, A.rig.sfx);
      dest = sp.input;
      spatials.push({ node: sp, until: t + 2.5, id: id });
    }
    A.sfx.play(A.rig, name, t, dest, { song: A.song, songTime: A.songTime() });
    return true;
  };
  function enemyCue(type, cue, e, gap) {
    var name = type + '_' + cue;
    if (!A.sfx.has(name)) name = 'enemy_' + cue;
    A.cue(name, e, e && e.id, gap);
  }
  var PICKUP = { nachos: 'pickup_health', energy_drink: 'pickup_mojo', picks: 'pickup_mojo', leather_jacket: 'pickup_leather',
    key_pass: 'pickup_key', power_encore: 'pickup_power' };

  function wire() {
    on('shot', onShot);
    on('bash', function (e) { A.cue('bash_swing'); if (e && e.hit) A.cue('bash_hit'); });
    on('hit', function (e) { if (!e) return; A.cue('hit', e, null, 0.03); enemyCue(e.type, 'pain', e, 0.25); });
    on('kill', function (e) {
      if (!e) return;
      enemyCue(e.type, 'death', e, 0.05);
      if (e.smash) { A.cue('smash'); A.cue('crowd_cheer', null, null, 1); } else A.cue('kill_pop', e, null, 0.05);
      var pl = SD.world && SD.world.player;
      if (pl && pl.combo >= 3) A.cue('crowd_cheer', null, null, 2);   // the crowd loves a combo
    });
    on('player_hurt', function () { A.cue('hurt', null, null, 0.12); });
    on('player_dead', function () { A.cue('player_dead'); A.cue('crowd_boo'); if (A.band) { A.band.setIntensity('off'); A.band.setCrowd(0.1); } });
    on('pickup', function (e) { var t = (e && e.type) || ''; A.cue(PICKUP[t] || (t.indexOf('weapon_') === 0 ? 'pickup_weapon' : 'pickup_mojo')); });
    on('weapon_switch', function () { A.cue('weapon_switch'); });
    on('enemy_alert', function (e) { if (e) enemyCue(e.type, 'alert', e, 0.5); });
    on('enemy_windup', function (e) { if (e) enemyCue(e.type, 'windup', e, 0.2); });
    on('enemy_attack', function (e) { if (e) enemyCue(e.type, 'attack', e, 0.1); });
    on('wave_start', function (e) { A.intensity('fight'); if (e && e.index >= 2) A.breakdown(e.index >= 4 ? 2 : 1); });
    on('wave_clear', function () { A.cue('crowd_cheer', null, null, 1); });
    on('phase', function (e) { var m = { intro: 'calm', waves: 'fight', find_pass: 'tense', boss: 'boss', escape: 'fight', done: 'off' }; if (e && m[e.name]) A.intensity(m[e.name]); });
    on('boss_phase', function (e) { A.intensity('boss'); if (A.band) A.band.setBossPhase(e && e.n); A.breakdown(2); });
    on('powerup', function (e) { if (!e) return; if (e.type === 'encore') { encoreOn = !!e.on; if (e.on) A.breakdown(2); } if (e.on) A.cue('crowd_cheer', null, null, 1); });
    on('hype_full', function () { A.cue('hype_full'); A.breakdown(2); });
    on('door', function (e) { if (!e) return; var p = { x: e.cx + 0.5, y: e.cy + 0.5, z: 1 }; A.cue(e.locked ? 'door_locked' : (e.open ? 'door_open' : 'door_close'), p, null, 0.3); });
    on('secret', function () { A.cue('secret'); });
    on('sfx', function (e) { if (e && e.name) A.cue(e.name, e.x != null ? e : null); });
    on('level_start', function () {
      A.resetRun(); setSongFromLevel(); A.picker = new T.Picker(); offset = null;
      if (A.band) A.band.setCrowd(0.5);
      A.cue('level_start');
    });
    on('level_end', function () { if (A.band) A.band.setIntensity('off'); A.cue('level_end'); });
    on('beat', function (b) { if (A.encoreActive() && b && (b.beatInBar === 1 || b.beatInBar === 3)) A.cue('chant', null, null, 0.1); });
  }
  // The crowd chants only while an Encore really runs: the event flag AND the player's power-up timer.
  A.encoreActive = function () {
    var p = SD.world && SD.world.player;
    return encoreOn && gameState() === 'playing' && !!(p && p.powerups && p.powerups.encore > 0);
  };
  // Clear every per-run state (power-ups, intensity, boss phase, breakdowns, swapped song). Called on level_start
  // (restart included) and when the game goes back to the title.
  A.resetRun = function () {
    encoreOn = false; A.currentIntensity = 'calm';
    var b = A.band; if (!b) return;
    if (b.altOn || b.alt) b.swap(null, 0.3);
    b.intensity = 'calm'; b.pending = null; b.nextStep = null; b.cur = null;
    b.bossPhase = 0; b.bdReq = 0; b.bd = null; b.windows = []; b.slid = false;
  };
  A.intensity = function (name) { if (A.band) A.band.setIntensity(name); A.currentIntensity = name; };

  // ---- Per frame -----------------------------------------------------------------------------------------
  A.frame = function (alpha, realDt) {
    if (!A.ctx || !A.rig) return;
    var p = isPaused();
    if (p !== wasPaused) { A.setPaused(p); wasPaused = p; offset = null; }
    if (p) return;
    applyVolumes(false);
    var st = gameState(), now = A.ctx.currentTime, songT;
    if (st !== A._lastState) {                                // back on the title: the band noodles calmly
      if (st !== 'playing' && st !== 'dead' && st !== 'end' && st !== 'paused') { A.resetRun(); if (A.band) A.band.setCrowd(0.15); }
      A._lastState = st;
    }
    if (st === 'playing') songT = worldTime() + (alpha || 0) * (SD.TICK || 1 / 60);
    else if (st === 'dead' || st === 'end') songT = null;
    else songT = now - titleT0;                               // title: free-running clock
    if (songT != null) {
      // Band clock: ctxTime = songTime + offset. The offset follows the world clock smoothly: hard reset on big
      // jumps (restart, pause), otherwise slewed by at most 3% of real time, so jitter and hit-stop stalls
      // (80 ms Smash freezes) are absorbed without the band stuttering or drifting away from the beat lights.
      var target = now - songT + LATENCY;
      if (offset == null || Math.abs(target - offset) > 0.3) offset = target;
      else if (!(SD._hitstopTicks > 0)) {
        var maxSlew = 0.03 * Math.max(0.004, Math.min(0.1, realDt || 1 / 60));
        offset += Math.max(-maxSlew, Math.min(maxSlew, (target - offset) * 0.2));
      }
      A.band.update(now - offset, offset, 0.15);
    } else offset = null;
    // The crowd follows the hype meter (and goes wild during an Encore).
    var pl = SD.world && SD.world.player;
    if (st === 'playing' && pl && A.band) {
      var lvl = (pl.powerups && pl.powerups.encore > 0) ? 0.95 : 0.12 + 0.6 * Math.max(0, Math.min(1, (pl.hype || 0) / 100));
      if (Math.abs(lvl - A.band.crowdLevel) > 0.03) A.band.setCrowd(lvl);
    }
    // Positional voices follow the listener (and their entity if it is still around).
    var L = listener();
    if (L && spatials.length) {
      var ents = (SD.world && SD.world.entities) || [];
      for (var i = 0; i < spatials.length; i++) {
        var s = spatials[i];
        if (s.until < now) continue;
        if (s.id != null) for (var j = 0; j < ents.length; j++) if (ents[j].id === s.id) { s.node.pos = { x: ents[j].x, y: ents[j].y, z: (ents[j].z || 0) + 0.5 }; break; }
        S.placeSpatial(s.node, L, false);
      }
    }
  };

  // ---- Offline render (tests) ----------------------------------------------------------------------------
  // opts: { seconds, song, intensity, band (bool), shots: [{t, instrument, intensity}], cues: [{t, name}], sampleRate,
  //   events: [{t, intensity?, breakdown? (bars), bossPhase?, swap? (song meta | null), fade?}] (applied in time order) }
  // Resolves { peak, nan, rms, notes:[{t, instrument, notes}], windows (breakdowns, song time), played (band notes) }
  // and keeps the AudioBuffer in A.lastRender.
  A.renderOffline = function (opts) {
    opts = opts || {};
    var sr = opts.sampleRate || 44100, secs = opts.seconds || 4;
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var ctx = new OAC(2, Math.floor(sr * secs), sr);
    var rig = S.makeRig(ctx), song = A.songs.build(opts.song || (SD.LEVELS && SD.LEVELS.gig && SD.LEVELS.gig.song) || {}), picker = new T.Picker();
    var v = opts.volume || {};
    rig.master.gain.value = 0.8 * Math.pow(v.master == null ? 1 : v.master, 2);
    var band = null;
    if (opts.band !== false) {
      band = new A.Band(rig, song); band.intensity = opts.intensity || 'fight'; band.logOn = true;
      if (opts.crowd) { band.startCrowd(); band.setCrowd(0.5); }
      var evs = (opts.events || []).slice().sort(function (a, b) { return a.t - b.t; }), ei = 0;
      for (var t = 0; t < secs; t += 0.05) {
        while (ei < evs.length && evs[ei].t <= t) {
          var ev = evs[ei++];
          if (ev.intensity) band.setIntensity(ev.intensity);
          if (ev.bossPhase != null) band.setBossPhase(ev.bossPhase);
          if (ev.breakdown) band.requestBreakdown(ev.breakdown);
          if (ev.swap !== undefined) band.swap(ev.swap, ev.fade);
        }
        band.update(t, 0, 0.1);
      }
    }
    var notes = [];
    (opts.shots || []).forEach(function (s) {
      var r = playShot(rig, s.t, band ? band.activeSong() : song, picker, s, s.t, band);
      notes.push({ t: s.t, instrument: s.instrument || 'electric', notes: r.notes, chord: r.chord });
    });
    (opts.cues || []).forEach(function (c) { A.sfx.play(rig, c.name, c.t, rig.sfx, { song: song, songTime: c.t }); });
    return ctx.startRendering().then(function (buf) {
      var peak = 0, nan = 0, sum = 0, n = 0;
      for (var ch = 0; ch < buf.numberOfChannels; ch++) {
        var d = buf.getChannelData(ch);
        for (var i = 0; i < d.length; i++) { var x = d[i]; if (x !== x) { nan++; continue; } var a = Math.abs(x); if (a > peak) peak = a; sum += x * x; n++; }
      }
      A.lastRender = buf;
      return { peak: peak, nan: nan, rms: Math.sqrt(sum / Math.max(1, n)), notes: notes, length: buf.length, sampleRate: sr,
        windows: band ? band.windows.slice() : [], played: band ? band.played.slice() : [] };
    });
  };

  // ---- Init -----------------------------------------------------------------------------------------------
  A.init = function () {
    if (A._inited) return;
    A._inited = true;
    try {
      setSongFromLevel();
      wire();
      var fr = function (alpha, dt) { try { A.frame(alpha, dt); } catch (e) { A.error = String(e); } };
      if (SD.onFrame) SD.onFrame(fr);
      else { var loop = function () { fr(0, 1 / 60); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
      var unlock = function () { A.unlock(); };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
    } catch (e) { A.error = String(e); }
  };
})(SD.audio);
