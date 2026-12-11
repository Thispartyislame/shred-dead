// The band: drummer (always), bass and rhythm guitar following the song's chords, plus crowd murmur.
// Steps are 16th notes of song time (SD.world.time). Intensity changes land on the next bar line.
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  var S = A.synth, T = A.theory;
  // 16-step patterns per intensity. Characters: x = hit, o = accent/open, . = rest.
  var PAT = {
    calm:  { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'x.......x.....x.', gtr: 'o.....o.........', gtrMode: 'clean', vol: 0.8 },
    tense: { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'x.x.x.x.x.x.x.x.', gtr: '', gtrMode: 'mute', vol: 0.85 },
    fight: { kick: 'x.....x.x.x.....', snare: '....o.......o...', hat: 'x.x.x.x.x.x.x.o.', bass: 'x.x.x.x.x.x.x.o.', gtr: 'o.x.x.x.x.x.x.x.', gtrMode: 'chug', vol: 1 },
    boss:  { kick: 'x.xxx.xxx.xxx.xx', snare: '....o.......o...', hat: 'xxxxxxxxxxxxxxxx', bass: 'x.x.x.x.x.x.x.o.', gtr: 'o.xxx.xxx.xxx.xx', gtrMode: 'heavy', vol: 1 },
    off:   { kick: '', snare: '', hat: '', bass: '', gtr: '', vol: 0 }
  };

  function Band(rig, song) {
    this.rig = rig; this.song = song || T.defaultSong();
    this.intensity = 'calm'; this.pending = null; this.nextStep = null; this.lastNow = -1;
    this.crowd = null; this.crowdLevel = 0.15;
  }
  Band.prototype.setSong = function (song) { this.song = song; this.nextStep = null; };
  Band.prototype.setIntensity = function (name) {
    if (!PAT[name]) return;
    if (name === this.intensity) { this.pending = null; return; }
    this.pending = name;
  };
  Band.prototype.stepDur = function () { return 60 / this.song.bpm / 4; };
  // musicNow: song time in seconds; offset: ctxTime = songTime + offset. Schedules ~0.12 s ahead.
  Band.prototype.update = function (musicNow, offset, ahead) {
    var sd = this.stepDur(), ctxNow = this.rig.ctx.currentTime;
    ahead = ahead || 0.12;
    if (this.nextStep == null || musicNow < this.lastNow - 0.05 || musicNow - this.lastNow > 0.5) this.nextStep = Math.ceil(musicNow / sd - 1e-6);
    this.lastNow = musicNow;
    var guard = 0;
    while (this.nextStep * sd < musicNow + ahead && guard++ < 64) {
      var t = this.nextStep * sd + offset;
      if (t >= ctxNow - 0.03) this.playStep(this.nextStep, Math.max(ctxNow, t));
      this.nextStep++;
    }
  };
  function at(p, s) { return p && p.charAt(s % 16); }
  Band.prototype.playStep = function (step, t) {
    var rig = this.rig, s = step % 16, bar = Math.floor(step / 16);
    if (s === 0 && this.pending) { this.intensity = this.pending; this.pending = null; }
    var P = PAT[this.intensity], vol = P.vol;
    if (!vol) return;
    var song = this.song, sd = this.stepDur();
    var chord = T.parseChord(song.chords[bar % song.chords.length]);
    var phraseEnd = (bar % 4) === 3, d = rig.drums;
    // Drums
    if (s === 0 && (bar % 4 === 0) && this.intensity !== 'calm') S.crash(rig, t, 0.9 * vol, d);
    if (s === 0 && (bar % 8 === 0) && this.intensity === 'calm') S.crash(rig, t, 0.6, d);
    if (phraseEnd && s >= 12) { // fill
      if (this.intensity === 'calm') { if (s >= 14) S.snare(rig, t, 0.6, d); }
      else { var f = [200, 160, 120, 95][s - 12]; S.tom(rig, t, 0.8 * vol, f, d); if (s % 2 === 0) S.snare(rig, t, 0.7 * vol, d); }
    } else {
      var k = at(P.kick, s), sn = at(P.snare, s), h = at(P.hat, s);
      if (k === 'x' || k === 'o') S.kick(rig, t, vol, d);
      if (sn === 'x' || sn === 'o') S.snare(rig, t, (sn === 'o' ? 1 : 0.75) * vol, d);
      if (h === 'x' || h === 'o') S.hat(rig, t, (s % 4 === 0 ? 0.9 : 0.6) * vol, h === 'o', d);
    }
    // Bass: root (octave on accent), approach note at the end of the bar
    var bc = at(P.bass, s);
    if (bc === 'x' || bc === 'o') {
      var root = lowest(chord.root, 28);
      var note = bc === 'o' ? root + 12 : root;
      if (this.intensity === 'calm' && s === 14) { var nx = T.parseChord(song.chords[(bar + 1) % song.chords.length]); note = lowest(nx.root, 28) - 1; if (!T.inScale(song, note)) note -= 1; }
      S.pluck(rig, t, { inst: 'bass', notes: [note], vel: 0.55 * vol, dur: sd * (P === PAT.calm ? 6 : 1.8), drive: this.intensity === 'boss' ? 3 : 1.6 }, rig.band);
    }
    // Rhythm guitar
    var gc = at(P.gtr, s);
    if (gc === 'x' || gc === 'o') {
      var r = lowest(chord.root, 40), pw = [r]; if (T.inScale(song, r + 7)) pw.push(r + 7); pw.push(r + 12);
      if (P.gtrMode === 'clean') {
        var tri = T.chordTones(song, chord, 52, 67).slice(0, 4);
        S.pluck(rig, t, { inst: 'electric', notes: tri, vel: 0.32, drive: 1.3, strum: 0.012, dur: sd * 5 }, rig.band);
      } else {
        var heavy = P.gtrMode === 'heavy';
        if (gc === 'o') S.pluck(rig, t, { inst: 'electric', notes: pw, vel: 0.42, drive: heavy ? 9 : 6, strum: 0.006, dur: sd * 2 }, rig.band);
        else S.pluck(rig, t, { inst: 'electric', model: 'mute', notes: pw.slice(0, 2), vel: 0.36, drive: heavy ? 9 : 6, dur: sd * 0.9 }, rig.band);
      }
    }
  };
  function lowest(pc, from) { for (var m = from; m < from + 12; m++) if (m % 12 === pc) return m; return from; }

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
