// The band (metal): drummer (always), double-tracked rhythm guitar, distorted bass, crowd. Plays the compiled song
// data from songs.js (the same data the tab exporter writes), one 16th-note step at a time on song time
// (SD.world.time; the core beat clock is the master). Intensity changes and breakdowns land on the next bar line.
//   intensity: calm | tense | fight | boss | off   (boss phase >= 3 plays the 'blast' section)
//   breakdowns: requestBreakdown(bars) -> 1 or 2 bars of half-time chugs on the lowest open string, with a pick
//   slide into it (when the request comes before beat 4), a sub drop on the downbeat and a crowd cheer; then back to
//   the groove with a crash on the next bar line.
//   swap(songDef, fadeSeconds) crossfades to another song (power-ups such as Djent Mode); swap(null, s) fades back.
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  var S = A.synth;
  var VOL = { calm: 0.85, tense: 0.95, fight: 1, boss: 1, off: 0 };
  var PAT = { calm: 1, tense: 1, fight: 1, boss: 1, off: 1 };   // valid intensity names (kept for older callers)

  function compile(song) { return song && song.sections ? song : A.songs.build(song || {}); }

  function Band(rig, song, opts) {
    opts = opts || {};
    this.rig = rig; this.song = compile(song);
    this.intensity = 'calm'; this.pending = null; this.nextStep = null; this.lastNow = -1;
    this.crowd = null; this.crowdLevel = 0.15;
    this.bossPhase = 0; this.bdReq = 0; this.bd = null; this.windows = []; this.slid = false; this.cur = null;
    this.played = [];          // recent notes {t: song time, part, midi, section} (tests); capped
    var c = rig.ctx;
    this.out = c.createGain(); this.out.gain.value = opts.silent ? 0 : 1; this.out.connect(rig.duck);
    this.drums = c.createGain(); this.drums.gain.value = 0.45; this.drums.connect(this.out);
    this.gtr = c.createGain(); this.gtr.gain.value = 0.6; this.gtr.connect(this.out);
    this.fx = c.createGain(); this.fx.gain.value = 0.6; this.fx.connect(this.out);
    this.ampL = S.guitarAmp(rig, this.gtr, -0.75);
    this.ampR = S.guitarAmp(rig, this.gtr, 0.75);
    this.bass = S.bassAmp(rig, this.gtr);
    this.alt = null; this.altOn = false; this.altEnd = 0;
  }
  Band.prototype.setSong = function (song) { this.song = compile(song); this.nextStep = null; this.cur = null; this.bd = null; this.bdReq = 0; this.windows = []; };
  Band.prototype.setIntensity = function (name) {
    if (this.alt) this.alt.setIntensity(name);
    if (!PAT[name]) return;
    if (name === this.intensity) { this.pending = null; return; }
    this.pending = name;
  };
  Band.prototype.setBossPhase = function (n) { this.bossPhase = n || 0; if (this.alt) this.alt.setBossPhase(n); };
  // 1 or 2 bars; merges with a request that has not started yet.
  Band.prototype.requestBreakdown = function (bars) {
    if (this.alt) this.alt.requestBreakdown(bars);
    if (this.intensity === 'off' && this.pending == null) return false;
    bars = bars >= 2 ? 2 : 1;
    if (this.bd && this.bd.idx < this.bd.n) return false;      // already in one (its last bar may be followed by another)
    this.bdReq = Math.max(this.bdReq, bars);
    return true;
  };
  Band.prototype.stepDur = function () { return 60 / this.song.bpm / 4; };
  // The chord a shot should use at song time t: during a breakdown, the breakdown root (power chord); else null.
  Band.prototype.breakdownAt = function (t) {
    var b = this.altOn && this.alt ? this.alt : this;
    for (var i = 0; i < b.windows.length; i++) { var w = b.windows[i]; if (t >= w[0] - 0.02 && t < w[1]) return { root: b.song.breakdownRoot, name: b.song.breakdownChord }; }
    return null;
  };
  Band.prototype.inBreakdown = function (t) { return !!this.breakdownAt(t); };
  Band.prototype.activeSong = function () { return this.altOn && this.alt ? this.alt.song : this.song; };

  // Crossfade to another song (compiled or level-style meta); null fades back to this band's own song.
  Band.prototype.swap = function (songDef, fade) {
    var c = this.rig.ctx, t = c.currentTime, f = Math.max(0.05, fade == null ? 1.5 : fade);
    if (songDef) {
      if (!this.alt) this.alt = new Band(this.rig, songDef, { silent: true });
      else this.alt.setSong(songDef);
      this.alt.intensity = this.intensity; this.alt.bossPhase = this.bossPhase; this.alt.nextStep = null;
      ramp(this.alt.out.gain, 1, t, f); ramp(this.out.gain, 0, t, f);
      this.altOn = true; this.altEnd = 0;
    } else if (this.alt) {
      ramp(this.alt.out.gain, 0, t, f); ramp(this.out.gain, 1, t, f);
      this.altOn = false; this.altEnd = t + f + 0.1;
    }
    return this;
  };
  function ramp(p, v, t, f) { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(v, t + f); }

  // musicNow: song time in seconds; offset: ctxTime = songTime + offset. Schedules `ahead` seconds ahead.
  Band.prototype.update = function (musicNow, offset, ahead) {
    var sd = this.stepDur(), ctxNow = this.rig.ctx.currentTime;
    ahead = ahead || 0.12;
    if (this.nextStep == null || musicNow < this.lastNow - 0.05 || musicNow - this.lastNow > 0.5) { this.nextStep = Math.ceil(musicNow / sd - 1e-6); this.cur = null; }
    this.lastNow = musicNow;
    var guard = 0;
    while (this.nextStep * sd < musicNow + ahead && guard++ < 64) {
      var t = this.nextStep * sd + offset;
      if (t >= ctxNow - 0.03) this.playStep(this.nextStep, Math.max(ctxNow, t));
      else if (this.nextStep % 16 === 0) this.enterBar(this.nextStep, t, false);   // keep the section state right when skipping
      this.nextStep++;
    }
    if (this.alt) {
      this.alt.update(musicNow, offset, ahead);
      if (!this.altOn && this.altEnd && ctxNow > this.altEnd) { try { this.alt.out.disconnect(); } catch (e) {} this.alt = null; }
    }
  };

  // Bar line: apply intensity, start/continue/end breakdowns, pick the section bar to play.
  // live = audible (sub drop, cheer); noStart = mid-bar resync (never starts a breakdown).
  Band.prototype.enterBar = function (step, t, live, noStart) {
    var bar = Math.floor(step / 16), sec, idx, wasBd = !!this.bd, returning = false;
    if (this.pending) { this.intensity = this.pending; this.pending = null; }
    if (this.bd && this.bd.idx < this.bd.n) { sec = this.bd.name; idx = this.bd.idx++; }
    else if (this.bdReq && !noStart && this.intensity !== 'off') {
      var name = this.bdReq >= 2 ? 'breakdown2' : 'breakdown1', n = this.song.sections[name].bars.length;
      this.bd = { name: name, idx: 1, n: n };
      this.windows.push([step * this.stepDur(), (step + 16 * n) * this.stepDur()]);
      if (this.windows.length > 8) this.windows.shift();
      this.bdReq = 0; this.slid = false; sec = name; idx = 0;
      if (live) this.breakdownHit(t);
    } else {
      this.bd = null; returning = wasBd;
      sec = this.intensity === 'boss' && this.bossPhase >= 3 ? 'blast' : this.intensity;
      if (!this.song.sections[sec]) sec = null;
      idx = sec ? bar % this.song.sections[sec].bars.length : 0;
    }
    this.cur = sec ? { name: sec, bar: this.song.sections[sec].bars[idx], idx: idx, returning: returning } : null;
  };
  Band.prototype.breakdownHit = function (t) {
    var rig = this.rig;
    S.tone(rig, t, { type: 'sine', f0: 95, f1: 27, glide: 1.1, dur: 1.5, gain: 0.75, a: 0.004 }, this.fx);   // sub drop
    if (A.sfx && A.sfx.has('crowd_cheer')) {
      if (!this.cheerBus) { this.cheerBus = rig.ctx.createGain(); this.cheerBus.gain.value = 1.4; this.cheerBus.connect(rig.music); }
      A.sfx.play(rig, 'crowd_cheer', t + 0.05, this.cheerBus, {});
    }
  };
  // Pick slide: the pick scraped down the wound strings, through both amps (beat 4 before a breakdown).
  Band.prototype.pickSlide = function (t, dur) {
    var rig = this.rig;
    [this.ampL, this.ampR].forEach(function (amp, i) {
      S.noise(rig, t + i * 0.005, { dur: dur, a: 0.02, gain: 0.5, filter: { type: 'bandpass', f: 2600, q: 5, f1: 260 } }, amp.input);
    });
  };

  Band.prototype.playStep = function (step, t) {
    var s = step % 16, rig = this.rig, sd = this.stepDur();
    if (s === 0 || !this.cur) {
      this.enterBar(step - s, t, s === 0, s !== 0);
    }
    var vol = VOL[this.intensity] || 0;
    if (!vol || !this.cur) return;
    if (s === 12 && this.bdReq && !this.slid && !(this.bd && this.bd.idx < this.bd.n)) { this.slid = true; this.pickSlide(t, sd * 4); }
    var b = this.cur.bar, songT = step * sd, sec = this.cur.name, tight = this.intensity !== 'calm';
    if (s === 0 && this.cur.returning) S.mcrash(rig, t, 1, this.drums, false);
    // Drums
    for (var i = 0; i < b.drums.length; i++) {
      var d = b.drums[i]; if (d.step !== s) continue;
      var v = d.vel * vol, dest = this.drums;
      if (d.piece === 'kick') S.mkick(rig, t, v, dest, tight);
      else if (d.piece === 'snare') S.msnare(rig, t, v, dest);
      else if (d.piece === 'hat') S.hat(rig, t, v, false, dest);
      else if (d.piece === 'ride') S.ride(rig, t, v, dest);
      else if (d.piece === 'crash') S.mcrash(rig, t, v, dest, d.choke);
      else if (d.piece === 'china') S.china(rig, t, v, dest, d.choke);
      else if (d.piece === 'tom1') S.tom(rig, t, 0.8 * v, 150, dest);
      else if (d.piece === 'tom2') S.tom(rig, t, 0.8 * v, 100, dest);
      this.log(songT, 'drums', d.piece, sec);
    }
    // Rhythm guitar, double-tracked: take A left, take B right (other string seed, a few cents and ms apart).
    for (i = 0; i < b.gtr.length; i++) {
      var e = b.gtr[i]; if (e.step !== s) continue;
      var n = e.notes.length, dur = e.dur * sd, gv = (e.acc ? 0.9 : 0.75) * vol / Math.sqrt(n);
      for (var j = 0; j < n; j++) {
        var m = e.notes[j].midi, o;
        if (e.pm) o = { model: 'chug', midi: m, vel: gv, dur: Math.min(dur, sd) * 0.85, damp: 0.015, lp: 1500 };
        else if (e.trem) o = { model: 'chug', midi: m, vel: gv * 0.9, dur: dur * 0.9, damp: 0.01 };
        else o = { model: 'open', midi: m, vel: gv, dur: dur * (e.choke ? 0.92 : 1), damp: e.choke ? 0.006 : 0.05 };
        S.ampNote(rig, this.ampL, t, Object.assign({}, o, { detune: -4 }));
        S.ampNote(rig, this.ampR, t + 0.007, Object.assign({}, o, { model: o.model === 'open' ? 'open2' : 'chug2', detune: 5 }));
        this.log(songT, 'gtr', m, sec);
      }
    }
    // Bass, locked with the guitar rhythm and the kick
    for (i = 0; i < b.bass.length; i++) {
      var be = b.bass[i]; if (be.step !== s) continue;
      var bm = be.notes[0].midi;
      S.ampNote(rig, this.bass, t, { model: 'bassp', midi: bm, vel: 0.85 * vol, dur: be.dur * sd * 0.95, damp: be.choke ? 0.008 : 0.03 });
      this.log(songT, 'bass', bm, sec);
    }
  };
  Band.prototype.log = function (t, part, what, sec) {
    if (!this.logOn) return;
    this.played.push({ t: t, part: part, v: what, section: sec });
  };

  // Crowd murmur: looped noise through vowel-ish bandpasses with a slow wobble. level 0..1.
  Band.prototype.startCrowd = function () {
    var rig = this.rig, c = rig.ctx;
    if (this.crowd) return;
    var src = c.createBufferSource(); src.buffer = rig.noise; src.loop = true; src.playbackRate.value = 0.5;
    var b1 = S.filt(rig, 'bandpass', 500, 1.2), b2 = S.filt(rig, 'bandpass', 1300, 2), g = c.createGain(), mix = c.createGain();
    var lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.37; lg.gain.value = 0.25;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(b1); src.connect(b2); b1.connect(g); b2.connect(g); g.gain.value = 0.6; g.connect(mix);
    mix.gain.value = this.crowdLevel * 0.25; mix.connect(rig.music);
    src.start(); lfo.start();
    this.crowd = { src: src, lfo: lfo, mix: mix };
  };
  Band.prototype.setCrowd = function (level) {
    this.crowdLevel = level;
    if (this.crowd) this.crowd.mix.gain.setTargetAtTime(level * 0.25, this.rig.ctx.currentTime, 0.5);
  };

  A.Band = Band;
  A.BAND_PATTERNS = PAT;
})(SD.audio);
