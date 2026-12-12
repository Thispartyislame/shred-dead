// Music theory for Shred Dead: keys, modes, chords, and the "every shot is a note in the song" picker.
// Pure functions + a small per-instrument riff state. Never touches SD.rand (audio must not change the sim).
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  var NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var MODES = {
    major: [0, 2, 4, 5, 7, 9, 11], ionian: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
    blues: [0, 3, 5, 6, 7, 10], pentatonic: [0, 3, 5, 7, 10]
  };
  var QUAL = { '': [0, 4, 7], maj: [0, 4, 7], m: [0, 3, 7], min: [0, 3, 7], '5': [0, 7], dim: [0, 3, 6],
    aug: [0, 4, 8], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus2: [0, 2, 7], sus4: [0, 5, 7] };

  function pc(name) { // 'E', 'F#', 'Bb' -> 0..11
    var m = /^([A-Ga-g])([#b]?)/.exec(String(name || 'E'));
    if (!m) return 4;
    var v = NOTE[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    return (v + 12) % 12;
  }
  function parseChord(s) { // 'Em' -> {root:4, pcs:[4,7,11], tones:[0,3,7]}
    var m = /^([A-Ga-g][#b]?)(.*)$/.exec(String(s || 'E'));
    var root = pc(m ? m[1] : 'E');
    var q = QUAL[(m && m[2]) || ''] || QUAL[''];
    return { name: s, root: root, tones: q, pcs: q.map(function (i) { return (root + i) % 12; }) };
  }
  function defaultSong() { return { bpm: 132, key: 'E', mode: 'minor', chords: ['Em', 'C', 'G', 'D'] }; }
  function songOf(level) {
    var s = (level && level.song) || {};
    var d = defaultSong();
    return { bpm: s.bpm || d.bpm, key: s.key || d.key, mode: MODES[s.mode] ? s.mode : d.mode,
      chords: (s.chords && s.chords.length) ? s.chords : d.chords };
  }
  function scalePcs(song) { var k = pc(song.key); return MODES[song.mode].map(function (i) { return (k + i) % 12; }); }
  function inScale(song, midi) { return scalePcs(song).indexOf(((midi % 12) + 12) % 12) >= 0; }
  function barAt(song, t) { return Math.floor(Math.max(0, t) * song.bpm / 240); }
  function chordAt(song, t) { return parseChord(song.chords[barAt(song, t) % song.chords.length]); }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // Chord tones (in key) from low..high, ascending. Out-of-key chord tones (borrowed chords) are skipped.
  function chordTones(song, chord, low, high) {
    var out = [];
    for (var m = low; m <= high; m++) {
      var p = m % 12;
      if (chord.pcs.indexOf(p) >= 0 && inScale(song, m)) out.push(m);
    }
    if (!out.length) for (var n = low; n <= high; n++) if (inScale(song, n)) out.push(n);
    return out;
  }
  // Lowest chord root at or above `low` (falls back to first chord tone).
  function rootIndex(tones, chord) {
    for (var i = 0; i < tones.length; i++) if (tones[i] % 12 === chord.root) return i;
    return 0;
  }

  // Instrument ranges and riff patterns (indices into the chord-tone list, starting at the chord root).
  // Rapid fire walks the pattern, so holding the trigger plays a little riff over the current chord.
  var RIFF = {
    electric: { low: 40, high: 64, pat: [0, 0, 2, 0, 1, 0, 2, 3], power: true },   // E2.. power-chord roots
    banjo:    { low: 55, high: 81, pat: [0, 2, 4, 1, 3, 5, 2, 4, 6, 3, 5, 1] },     // forward rolls
    bass:     { low: 28, high: 52, pat: [0, 0, 3, 0, 2, 0, 3, 1] },                 // root / octave / fifth
    uke:      { low: 60, high: 84, pat: [0, 1, 2, 3, 2, 1] },
    cello:    { low: 36, high: 64, pat: [0, 2, 1, 3] },
    harp:     { low: 48, high: 88, pat: [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1] }
  };

  function Picker() { this.state = {}; }
  // Returns {notes:[midi...], root, velocity}. `t` = song time (SD.world.time). Never waits for the beat.
  // `override` {root: pitch class, name}: during a breakdown every shot lands on the breakdown root (its octaves),
  // so firing joins the chugs.
  Picker.prototype.pick = function (song, instrument, intensity, t, override) {
    var r = RIFF[instrument] || RIFF.electric;
    var st = this.state[instrument] || (this.state[instrument] = { seq: 0, last: -99 });
    if (t - st.last > 0.6 || t < st.last) st.seq = 0;          // a fresh shot starts on the chord root
    st.last = t;
    var chord = override ? { name: override.name, root: override.root, pcs: [override.root], tones: [0] } : chordAt(song, t);
    var tones = chordTones(song, chord, r.low, r.high);
    var base = rootIndex(tones, chord);
    var step = r.pat[st.seq % r.pat.length];
    if (st.seq >= r.pat.length && (Math.floor(st.seq / r.pat.length) % 2) === 1) step += 3; // second time round: up an octave
    intensity = Math.max(0, Math.min(1, intensity == null ? 0.5 : intensity));
    if (intensity > 0.85 && instrument !== 'bass') step += 3;
    st.seq++;
    var i = base + step;
    while (i >= tones.length) i -= 3;
    if (i < 0) i = 0;
    var root = tones[i];
    var notes = [root];
    if (r.power) { // root + fifth + octave, only if the fifth is in key; else root + octave
      if (inScale(song, root + 7)) notes.push(root + 7);
      notes.push(root + 12);
    }
    return { notes: notes, root: root, chord: chord.name, velocity: 0.55 + 0.45 * intensity };
  };

  A.theory = { pc: pc, parseChord: parseChord, songOf: songOf, scalePcs: scalePcs, inScale: inScale,
    barAt: barAt, chordAt: chordAt, chordTones: chordTones, mtof: mtof, MODES: MODES, RIFF: RIFF, Picker: Picker,
    defaultSong: defaultSong };
})(SD.audio);
