// Band songs: the single source of truth for what the band plays AND for the exported tabs (audio/export-tabs.js).
// A song = level song meta (bpm, key, mode, chords from the level, contract C3) + a style template below, compiled into
// explicit bars of notes: guitar/bass events with string + fret (and the midi pitch they give in the tuning), palm
// mute / accent / choke / tremolo marks, and drum hits. The synth plays exactly these events; the exporter writes
// exactly these events. Everything is humanly playable: real 6-string guitar and 4-string bass in Drop C, one-finger
// drop-tuned power chords, 16th notes at most, drum parts for two hands and two feet.
// Plain script: works in the browser (SD.audio.songs) and in Node (vm with a `window` object).
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  // ---- Tuning (one for the whole game) -------------------------------------------------------------------------
  // Drop C: guitar C2 G2 C3 F3 A3 D4 (low to high), bass C1 G1 C2 F2. Strings are numbered 0 = lowest.
  var TUNING = {
    name: 'Drop C',
    guitar: { strings: [36, 43, 48, 53, 57, 62], names: ['C', 'G', 'C', 'F', 'A', 'D'] },
    bass: { strings: [24, 31, 36, 41], names: ['C', 'G', 'C', 'F'] }
  };
  var NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], ionian: [0, 2, 4, 5, 7, 9, 11],
    lydian: [0, 2, 4, 6, 7, 9, 11], blues: [0, 3, 5, 6, 7, 10], pentatonic: [0, 3, 5, 7, 10] };
  function pc(name) {
    var m = /^([A-Ga-g])([#b]?)/.exec(String(name || 'E')); if (!m) return 4;
    return (NOTE[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  }
  var PCN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  function inKey(meta, midi) { var k = pc(meta.key), sc = SCALE[meta.mode] || SCALE.minor; return sc.indexOf(((midi - k) % 12 + 12) % 12) >= 0; }

  // ---- Style template: "Sticky Floor Stomp" (bar-band metal) ------------------------------------------------------
  // One 16-character string per bar (16th notes). Guitar/bass: '.' rest, '-' hold the previous note,
  //   x = palm-muted chug on the low string (root), P = palm-muted power chord, o = accented power chord (let ring),
  //   c = accented power chord, choked (cut dead at its end), t = tremolo-picked power chord.
  // Drums: k kick, s snare, h hi-hat, r ride, c crash, n china, t1/t2 toms. 'x' hit, 'o' accent, 'c' hit + choke.
  // Bass plays the guitar rhythm (locked with the kick) unless a section gives its own `bass`.
  // Breakdowns play on the lowest open string (BREAKDOWN root) whatever the chord progression is doing.
  var METAL = {
    calm: { title: 'Groove (calm)', feel: 'heavy mid-tempo groove, half-time snare',
      gtr: ['o-----x.x.o-----', 'o-----x.x.o-----', 'o-----x.x.o-----', 'o-----x.x.x.x.x.'],
      k:   ['x.....x.x.x.....', 'x.....x.x.x.....', 'x.....x.x.x.....', 'x.....x.x.x.x.x.'],
      s:   ['........x.......', '........x.......', '........x.......', '........x.....oo'],
      r:   ['x...x...x...x...', 'x...x...x...x...', 'x...x...x...x...', 'x...x...x.......'],
      c:   ['x...............', '................', '................', '................'],
      t1:  ['', '', '', '..........x.....'], t2: ['', '', '', '............x...'] },
    tense: { title: 'Gallop (tense)', feel: 'full speed, double-kick gallops under the chugs',
      gtr: ['o.xxo.xxx.xxo.xx', 'o.xxo.xxx.xxo.xx', 'o.xxo.xxx.xxo.xx', 'o.xxo.xxx.xxx.x.'],
      k:   ['x.xxx.xxx.xxx.xx', 'x.xxx.xxx.xxx.xx', 'x.xxx.xxx.xxx.xx', 'x.xxx.xxx.xxx.x.'],
      s:   ['....x.......x...', '....x.......x...', '....x.......x...', '....x.......x.oo'],
      h:   ['x.x.x.x.x.x.x.x.', 'x.x.x.x.x.x.x.x.', 'x.x.x.x.x.x.x.x.', 'x.x.x.x.x.x.....'],
      c:   ['x...............', '................', 'x...............', '................'] },
    fight: { title: 'Riff (fight)', feel: 'full speed, double kick 16ths',
      gtr: ['o.xxxxxxo.xxxxxx', 'o.xxxxxxo.xxxxxx', 'o.xxxxxxo.xxxxxx', 'o.xxxxxxo.xxo.o.'],
      k:   ['xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxx.x.'],
      s:   ['....o.......o...', '....o.......o...', '....o.......o...', '....o.......o...'],
      h:   ['x.x.x.x.x.x.x.x.', 'x.x.x.x.x.x.x.x.', 'x.x.x.x.x.x.x.x.', 'x.x.x.x.........'],
      c:   ['x...............', '................', '................', '................'],
      n:   ['................', '........x.......', 'x...............', '................'],
      t1:  ['', '', '', '..........x.....'], t2: ['', '', '', '..............x.'] },
    boss: { title: 'Thrash (boss)', feel: 'fastest feel: skank beat over double kick, tremolo picking',
      gtr: ['oxxxoxxxoxxxoxxx', 'tttttttttttttttt', 'oxxxoxxxoxxxoxxx', 'ttttttttoxxxo.o.'],
      k:   ['xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxx.x.'],
      s:   ['..x...x...x...x.', '..x...x...x...x.', '..x...x...x...x.', '..x...x...x.o.o.'],
      r:   ['x...x...x...x...', '', 'x...x...x...x...', ''],
      c:   ['x...............', 'x...x...x...x...', '................', 'x...x...........'],
      n:   ['................', '................', 'x...............', '................'] },
    blast: { title: 'Blast (boss phase 3)', feel: 'blast-beat bursts alternating with the thrash bars',
      gtr: ['tttttttttttttttt', 'oxxxoxxxoxxxoxxx', 'tttttttttttttttt', 'oxxxoxxxo.o.o.o.'],
      k:   ['x.x.x.x.x.x.x.x.', 'xxxxxxxxxxxxxxxx', 'x.x.x.x.x.x.x.x.', 'xxxxxxxxx.x.x.x.'],
      s:   ['.x.x.x.x.x.x.x.x', '..x...x...x...x.', '.x.x.x.x.x.x.x.x', '..x...x.o.o.o.o.'],
      c:   ['x...x...x...x...', 'x...............', 'x...x...x...x...', '................'],
      r:   ['', 'x...x...x...x...', '', 'x...x...........'] },
    breakdown1: { title: 'Breakdown (1 bar)', feel: 'half time, choked chords, big gaps', breakdown: true,
      gtr: ['c-.x..x.c-......'],
      k:   ['x..x..x.x.......'],
      s:   ['........x.......'],
      n:   ['c.......c.......'] },
    breakdown2: { title: 'Breakdown (2 bars)', feel: 'half time, choked chords, big gaps', breakdown: true,
      gtr: ['c-.x..x.c-......', 'c-.x..x...x.x...'],
      k:   ['x..x..x.x.......', 'x..x..x...x.x...'],
      s:   ['........x.......', '........x.......'],
      n:   ['c.......c.......', 'c.......c.......'] }
  };
  var GROOVES = ['calm', 'tense', 'fight', 'boss', 'blast'];
  var ORDER = ['calm', 'tense', 'fight', 'breakdown1', 'boss', 'breakdown2', 'blast'];
  var DRUM_ROWS = ['k', 's', 'h', 'r', 'c', 'n', 't1', 't2'];
  var DRUM_NAME = { k: 'kick', s: 'snare', h: 'hat', r: 'ride', c: 'crash', n: 'china', t1: 'tom1', t2: 'tom2' };

  // Chord name -> root pitch class; the guitar plays a one-finger drop-tuned power chord at fret (root - C) mod 12:
  // strings 0,1,2 = root, fifth, octave (fifth left out if it is not in key).
  function chordRoot(name) { return pc(name); }
  function fretFor(tuningStrings, rootPc) { return ((rootPc - tuningStrings[0] % 12) % 12 + 12) % 12; }

  function parseLine(line, mk) {
    var ev = [];
    line = line || '';
    for (var s = 0; s < 16; s++) {
      var ch = line.charAt(s);
      if (!ch || ch === '.' || ch === '-') continue;
      var d = 1; while (s + d < 16 && line.charAt(s + d) === '-') d++;
      var e = mk(ch, s, d); if (e) ev.push(e);
    }
    return ev;
  }

  // Compile a song: meta = level song { bpm, key, mode, chords } (+ id, title). Returns the full note data.
  function build(meta, style) {
    meta = meta || {};
    var m = { bpm: meta.bpm || 140, key: meta.key || 'E', mode: SCALE[meta.mode] ? meta.mode : 'minor',
      chords: (meta.chords && meta.chords.length) ? meta.chords.slice() : ['Em', 'C', 'G', 'D'] };
    style = style || METAL;
    var G = TUNING.guitar.strings, B = TUNING.bass.strings;
    // breakdown root: the open low string if it is in key (Drop C: C, the bVI of E minor), else the key root
    var bdPc = inKey(m, G[0]) ? G[0] % 12 : pc(m.key);
    var song = { id: meta.id || 'song', title: meta.title || 'Sticky Floor Stomp', bpm: m.bpm, time: [4, 4], key: m.key,
      mode: m.mode, chords: m.chords, tuning: TUNING, breakdownRoot: bdPc, breakdownChord: PCN[bdPc] + '5',
      sections: {}, order: ORDER.slice() };
    var n = m.chords.length, L = 4; while (L % n || L % 4) L += 4; if (L > 16) L = 4;   // groove length: whole chord cycles
    Object.keys(style).forEach(function (name) {
      var T = style[name], isBd = !!T.breakdown, nb = isBd ? T.gtr.length : L, bars = [];
      for (var i = 0; i < nb; i++) {
        var pi = i % T.gtr.length;
        var chord = isBd ? song.breakdownChord : m.chords[i % n], root = isBd ? bdPc : chordRoot(chord);
        var gf = fretFor(G, root), bf = fretFor(B, root);
        var fifthOk = inKey(m, G[0] + gf + 7);
        var gtr = parseLine(T.gtr[pi], function (ch, s, d) {
          var power = ch !== 'x', notes = [{ s: 0, f: gf }];
          if (power) { if (fifthOk) notes.push({ s: 1, f: gf }); notes.push({ s: 2, f: gf }); }
          notes.forEach(function (o) { o.midi = G[o.s] + o.f; });
          return { step: s, dur: d, notes: notes, pm: ch === 'x' || ch === 'P', acc: ch === 'o' || ch === 'c', choke: ch === 'c', trem: ch === 't' };
        });
        var bass = parseLine((T.bass || T.gtr)[pi], function (ch, s, d) {
          return { step: s, dur: d, notes: [{ s: 0, f: bf, midi: B[0] + bf }], pm: false, acc: ch === 'o' || ch === 'c', choke: ch === 'c' };
        });
        var drums = [];
        DRUM_ROWS.forEach(function (row) {
          if (!T[row]) return;
          parseLine(T[row][pi], function (ch, s) {
            drums.push({ step: s, piece: DRUM_NAME[row], vel: ch === 'o' ? 1 : 0.8, choke: ch === 'c' }); return null;
          });
        });
        drums.sort(function (a, b) { return a.step - b.step || DRUM_ROWS.indexOf(rowOf(a.piece)) - DRUM_ROWS.indexOf(rowOf(b.piece)); });
        bars.push({ chord: chord, gtr: gtr, bass: bass, drums: drums });
      }
      song.sections[name] = { name: name, title: T.title, feel: T.feel, breakdown: isBd, bars: bars,
        pickSlide: isBd, subDrop: isBd };
    });
    return song;
  }
  function rowOf(piece) { for (var k in DRUM_NAME) if (DRUM_NAME[k] === piece) return k; return 'k'; }

  // Song for a level (its song meta + the metal template); cached per level object.
  var cache = [];
  function forLevel(level, id) {
    var s = level && level.song;
    for (var i = 0; i < cache.length; i++) if (cache[i].src === s) return cache[i].song;
    var song = build({ id: id || (level && level.id) || 'song', title: (level && level.songTitle) || TITLES[(level && level.id)] || null,
      bpm: s && s.bpm, key: s && s.key, mode: s && s.mode, chords: s && s.chords });
    cache.push({ src: s, song: song }); if (cache.length > 8) cache.shift();
    return song;
  }
  var TITLES = { gig: 'Sticky Floor Stomp', test_room: 'Soundcheck' };

  // Every note the band plays in one section: [{bar, step, part, midi}] (used by the tab/synth match test).
  function noteList(section) {
    var out = [];
    section.bars.forEach(function (b, bi) {
      ['gtr', 'bass'].forEach(function (part) { b[part].forEach(function (e) { e.notes.forEach(function (n) { out.push({ bar: bi, step: e.step, part: part, midi: n.midi }); }); }); });
      b.drums.forEach(function (d) { out.push({ bar: bi, step: d.step, part: 'drums', piece: d.piece }); });
    });
    return out;
  }

  A.songs = { TUNING: TUNING, METAL: METAL, GROOVES: GROOVES, ORDER: ORDER, build: build, forLevel: forLevel,
    noteList: noteList, pc: pc, PCN: PCN, TITLES: TITLES };
})(SD.audio);
