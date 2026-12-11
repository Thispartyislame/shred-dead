// Sound effects: enemy cues, pickups, doors, movement, glass, hurt, Smash, stingers. All synthesized.
// A.sfx.play(rig, name, t, dest, info) -> true if the cue exists. info: {song, chordAt(t)} for in-key cues.
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  var S = A.synth, T = A.theory;
  function tn(r, t, o, d) { return S.tone(r, t, o, d); }
  function nz(r, t, o, d) { return S.noise(r, t, o, d); }
  function midiF(m) { return T.mtof(m); }
  function keyNotes(info, low, high) { var song = (info && info.song) || T.defaultSong(); return T.chordTones(song, T.chordAt(song, (info && info.songTime) || 0), low, high); }
  function scaleNotes(info, low, high) { var song = (info && info.song) || T.defaultSong(), out = []; for (var m = low; m <= high; m++) if (T.inScale(song, m)) out.push(m); return out; }
  function rnd(r) { return r.rng.next(); }

  var CUES = {
    // --- Hair Metal Shredder: pinch-harmonic squeals and arpeggio bursts
    shredder_alert: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 900, f1: 2200, glide: 0.25, dur: 0.45, gain: 0.18, vib: { rate: 9, depth: 60 }, drive: 5, filter: { type: 'lowpass', f: 5000 } }, d); },
    shredder_windup: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 300, f1: 1200, glide: 0.3, dur: 0.3, gain: 0.12, drive: 4, filter: { type: 'bandpass', f: 1500, q: 2 } }, d); },
    shredder_attack: function (r, t, d, info) { var n = keyNotes(info, 64, 88); for (var i = 0; i < 4; i++) S.pluck(r, t + i * 0.045, { inst: 'electric', notes: [n[(i * 2) % n.length]], vel: 0.35, drive: 7, dur: 0.12 }, d); },
    shredder_pain: function (r, t, d) { tn(r, t, { type: 'square', f0: 1400, f1: 700, dur: 0.15, gain: 0.12, filter: { type: 'lowpass', f: 3000 } }, d); },
    shredder_death: function (r, t, d) { // dive-bomb + picks clatter
      tn(r, t, { type: 'sawtooth', f0: 600, f1: 40, glide: 0.8, dur: 0.9, gain: 0.25, drive: 6, vib: { rate: 12, depth: 30 }, filter: { type: 'lowpass', f: 3000 } }, d);
      for (var i = 0; i < 6; i++) tn(r, t + 0.1 + i * 0.05, { type: 'triangle', f0: 3000 + rnd(r) * 3000, dur: 0.04, gain: 0.08 }, d);
    },
    // --- Grunge Zombie: groans and feedback screams
    grunge_alert: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 110, f1: 80, dur: 0.6, gain: 0.25, filter: { type: 'bandpass', f: 600, q: 3, f1: 350 } }, d); },
    grunge_windup: function (r, t, d) { tn(r, t, { type: 'sine', f0: 1760, f1: 1975, glide: 0.5, dur: 0.6, gain: 0.12, a: 0.3, drive: 8 }, d); },
    grunge_attack: function (r, t, d) { tn(r, t, { type: 'sine', f0: 1975, f1: 2400, dur: 0.5, gain: 0.2, drive: 12, vib: { rate: 5, depth: 25 } }, d); nz(r, t, { dur: 0.2, gain: 0.2, filter: { type: 'lowpass', f: 900 } }, d); },
    grunge_pain: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 160, f1: 110, dur: 0.2, gain: 0.2, filter: { type: 'bandpass', f: 700, q: 2 } }, d); },
    grunge_death: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 140, f1: 45, glide: 1, dur: 1.1, gain: 0.25, filter: { type: 'lowpass', f: 1200, f1: 200 } }, d); nz(r, t + 0.2, { dur: 0.5, gain: 0.15, filter: { type: 'lowpass', f: 600 } }, d); },
    // --- Blues Ghoul: slide moans and bent notes
    blues_alert: function (r, t, d, info) { var n = scaleNotes(info, 57, 69); tn(r, t, { type: 'sawtooth', f0: midiF(n[0]), f1: midiF(n[2]), glide: 0.5, dur: 0.8, gain: 0.18, a: 0.08, vib: { rate: 5, depth: 6 }, filter: { type: 'lowpass', f: 1800 } }, d); },
    blues_windup: function (r, t, d) { tn(r, t, { type: 'triangle', f0: 220, f1: 247, glide: 0.4, dur: 0.4, gain: 0.15, a: 0.1 }, d); },
    blues_attack: function (r, t, d, info) { var n = keyNotes(info, 60, 76); S.pluck(r, t, { inst: 'electric', notes: [n[1] || 64], vel: 0.35, drive: 3, dur: 0.6 }, d); tn(r, t + 0.05, { type: 'sawtooth', f0: midiF((n[1] || 64) - 1), f1: midiF(n[1] || 64), glide: 0.25, dur: 0.5, gain: 0.08, filter: { type: 'lowpass', f: 2000 } }, d); },
    blues_pain: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 300, f1: 200, dur: 0.3, gain: 0.15, filter: { type: 'bandpass', f: 900, q: 3 } }, d); },
    blues_death: function (r, t, d, info) { // sad wah-wah-wah-waaah
      var n = scaleNotes(info, 52, 64);
      for (var i = 0; i < 4; i++) tn(r, t + i * 0.32, { type: 'sawtooth', f0: midiF(n[Math.max(0, 4 - i)]), f1: i === 3 ? midiF(n[Math.max(0, 4 - i)]) * 0.94 : null, dur: i === 3 ? 0.9 : 0.25, gain: 0.18, vib: i === 3 ? { rate: 6, depth: 8 } : null, filter: { type: 'bandpass', f: 600, q: 2, f1: 1600 } }, d);
    },
    // --- Windmill Brute: whooshes and big chords
    windmill_alert: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 90, f1: 140, dur: 0.4, gain: 0.25, filter: { type: 'bandpass', f: 500, q: 2 } }, d); },
    windmill_windup: function (r, t, d) { for (var i = 0; i < 3; i++) nz(r, t + i * 0.16, { dur: 0.15, a: 0.06, gain: 0.25, filter: { type: 'bandpass', f: 400, q: 2, f1: 2000 } }, d); },
    windmill_attack: function (r, t, d, info) { nz(r, t, { dur: 0.25, a: 0.05, gain: 0.3, filter: { type: 'bandpass', f: 600, q: 1.5, f1: 2500 } }, d); var n = keyNotes(info, 40, 52); S.pluck(r, t + 0.12, { inst: 'electric', notes: [n[0], n[0] + 7, n[0] + 12], vel: 0.45, drive: 6, strum: 0.015 }, d); },
    windmill_pain: function (r, t, d) { tn(r, t, { type: 'square', f0: 140, f1: 90, dur: 0.2, gain: 0.15, filter: { type: 'lowpass', f: 1200 } }, d); },
    windmill_death: function (r, t, d) { // deflating
      tn(r, t, { type: 'sawtooth', f0: 220, f1: 60, glide: 1.2, dur: 1.2, gain: 0.2, vib: { rate: 14, depth: 20 }, filter: { type: 'lowpass', f: 1500 } }, d);
      nz(r, t, { dur: 1, gain: 0.12, filter: { type: 'bandpass', f: 3000, q: 1, f1: 800 } }, d);
    },
    // --- The Burning Lefty: roaring fuzz
    lefty_alert: function (r, t, d) { roar(r, t, d, 1.2, 0.35); },
    lefty_windup: function (r, t, d) { roar(r, t, d, 0.6, 0.25); nz(r, t, { dur: 0.6, a: 0.3, gain: 0.2, filter: { type: 'lowpass', f: 400, f1: 2500 } }, d); },
    lefty_attack: function (r, t, d) { nz(r, t, { dur: 0.8, gain: 0.35, filter: { type: 'lowpass', f: 1800, f1: 300 } }, d); roar(r, t, d, 0.5, 0.25); },
    lefty_pain: function (r, t, d) { roar(r, t, d, 0.25, 0.25); },
    lefty_death: function (r, t, d) {
      roar(r, t, d, 2, 0.4);
      for (var i = 0; i < 5; i++) { S.kick(r, t + i * 0.18, 0.8, d); nz(r, t + i * 0.18, { dur: 0.4, gain: 0.25, filter: { type: 'lowpass', f: 2500 } }, d); }
    },
    // --- Generic enemy fallbacks
    enemy_alert: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 200, f1: 300, dur: 0.3, gain: 0.15, filter: { type: 'lowpass', f: 1500 } }, d); },
    enemy_windup: function (r, t, d) { tn(r, t, { type: 'square', f0: 300, f1: 600, dur: 0.25, gain: 0.08 }, d); },
    enemy_attack: function (r, t, d) { tn(r, t, { type: 'square', f0: 700, f1: 400, dur: 0.15, gain: 0.1 }, d); },
    enemy_pain: function (r, t, d) { tn(r, t, { type: 'square', f0: 500, f1: 300, dur: 0.12, gain: 0.1 }, d); },
    enemy_death: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 400, f1: 60, dur: 0.6, gain: 0.18, filter: { type: 'lowpass', f: 2000 } }, d); },

    // --- Combat feedback
    hit: function (r, t, d) { nz(r, t, { dur: 0.05, gain: 0.25, filter: { type: 'bandpass', f: 2200, q: 2 } }, d); tn(r, t, { type: 'sine', f0: 180, f1: 90, dur: 0.07, gain: 0.25 }, d); },
    kill_pop: function (r, t, d, info) { // pop + tinkling picks in key
      nz(r, t, { dur: 0.08, gain: 0.3, filter: { type: 'lowpass', f: 3000 } }, d);
      var n = keyNotes(info, 76, 96);
      for (var i = 0; i < 4; i++) tn(r, t + 0.04 + i * 0.05, { type: 'triangle', f0: midiF(n[(i * 3 + 1) % n.length]), dur: 0.12, gain: 0.07 }, d);
    },
    smash: function (r, t, d, info) { // crunch + string snap + boom
      S.kick(r, t, 1, d);
      nz(r, t, { dur: 0.25, gain: 0.45, filter: { type: 'bandpass', f: 1500, q: 0.7 }, filter2: { type: 'highshelf', f: 4000 } }, d);
      var n = keyNotes(info, 64, 76);
      S.pluck(r, t + 0.02, { inst: 'banjo', notes: [n[0] + 12], vel: 0.5 }, d);
      tn(r, t + 0.02, { type: 'square', f0: 2600, f1: 900, dur: 0.12, gain: 0.08 }, d);
    },
    bash_swing: function (r, t, d) { nz(r, t, { dur: 0.16, a: 0.04, gain: 0.18, filter: { type: 'bandpass', f: 700, q: 1.5, f1: 2200 } }, d); },
    bash_hit: function (r, t, d, info) { // thud + crunch + a palm-muted in-key chug (percussive, no pitch clash)
      S.kick(r, t, 0.8, d); nz(r, t, { dur: 0.1, gain: 0.35, filter: { type: 'bandpass', f: 1200, q: 1 } }, d);
      var n = keyNotes(info, 40, 52); S.pluck(r, t, { inst: 'electric', model: 'mute', notes: [n[0], n[0] + 12], vel: 0.35, drive: 8, dur: 0.12 }, d);
    },
    hurt: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 240, f1: 140, dur: 0.22, gain: 0.25, filter: { type: 'bandpass', f: 800, q: 2.5, f1: 500 } }, d); tn(r, t, { type: 'sine', f0: 120, f1: 60, dur: 0.15, gain: 0.35 }, d); },
    player_dead: function (r, t, d, info) { // sad descending guitar
      var n = scaleNotes(info, 52, 64);
      for (var i = 0; i < 4; i++) S.pluck(r, t + i * 0.35, { inst: 'electric', notes: [n[Math.max(0, n.length - 2 - i * 2)]], vel: 0.4, drive: 3, dur: i === 3 ? 1.4 : 0.4 }, d);
      boo(r, t + 0.3, d);
    },

    // --- Pickups
    pickup_health: function (r, t, d, info) { arp(r, t, d, keyNotes(info, 72, 88), 3, 0.06, 'triangle', 0.14); },
    pickup_mojo: function (r, t, d, info) { var n = keyNotes(info, 76, 92); S.pluck(r, t, { inst: 'banjo', notes: [n[0]], vel: 0.35 }, d); S.pluck(r, t + 0.06, { inst: 'banjo', notes: [n[2] || n[0]], vel: 0.35 }, d); },
    pickup_leather: function (r, t, d) { for (var i = 0; i < 6; i++) nz(r, t + i * 0.025, { dur: 0.02, gain: 0.15, filter: { type: 'bandpass', f: 2500 + i * 300, q: 3 } }, d); tn(r, t + 0.16, { type: 'square', f0: 330, f1: 660, dur: 0.12, gain: 0.08 }, d); },
    pickup_key: function (r, t, d, info) { arp(r, t, d, keyNotes(info, 64, 88), 5, 0.08, 'square', 0.1); },
    pickup_weapon: function (r, t, d, info) { var n = keyNotes(info, 40, 52); S.pluck(r, t, { inst: 'electric', notes: [n[0], n[0] + 7, n[0] + 12], vel: 0.6, drive: 6, strum: 0.01 }, d); arp(r, t + 0.1, d, keyNotes(info, 76, 92), 3, 0.06, 'triangle', 0.1); },
    pickup_power: function (r, t, d, info) { cheer(r, t, d, 1.5); var n = keyNotes(info, 40, 52); S.pluck(r, t, { inst: 'electric', notes: [n[0], n[0] + 7, n[0] + 12], vel: 0.7, drive: 8 }, d); },
    secret: function (r, t, d, info) { arp(r, t, d, scaleNotes(info, 72, 86), 6, 0.07, 'triangle', 0.12); },

    // --- World
    door_open: function (r, t, d) { nz(r, t, { dur: 0.6, a: 0.05, gain: 0.25, filter: { type: 'lowpass', f: 300 } }, d); tn(r, t + 0.5, { type: 'sine', f0: 90, f1: 50, dur: 0.15, gain: 0.3 }, d); },
    door_close: function (r, t, d) { nz(r, t, { dur: 0.5, a: 0.05, gain: 0.2, filter: { type: 'lowpass', f: 250 } }, d); tn(r, t + 0.45, { type: 'sine', f0: 80, f1: 40, dur: 0.2, gain: 0.4 }, d); },
    door_locked: function (r, t, d) { tn(r, t, { type: 'square', f0: 180, dur: 0.12, gain: 0.12, filter: { type: 'lowpass', f: 1200 } }, d); tn(r, t + 0.16, { type: 'square', f0: 150, dur: 0.2, gain: 0.12, filter: { type: 'lowpass', f: 1200 } }, d); },
    jump: function (r, t, d) { tn(r, t, { type: 'square', f0: 220, f1: 440, dur: 0.1, gain: 0.06, filter: { type: 'lowpass', f: 2000 } }, d); },
    land: function (r, t, d) { tn(r, t, { type: 'sine', f0: 110, f1: 50, dur: 0.1, gain: 0.3 }, d); nz(r, t, { dur: 0.05, gain: 0.08, filter: { type: 'lowpass', f: 800 } }, d); },
    jumppad: function (r, t, d) { tn(r, t, { type: 'sine', f0: 150, f1: 900, glide: 0.35, dur: 0.45, gain: 0.25, vib: { rate: 18, depth: 40 } }, d); },
    glass_break: function (r, t, d) {
      nz(r, t, { dur: 0.35, gain: 0.35, filter: { type: 'highpass', f: 3000 } }, d);
      for (var i = 0; i < 8; i++) tn(r, t + rnd(r) * 0.35, { type: 'sine', f0: 3000 + rnd(r) * 5000, dur: 0.08, gain: 0.06 }, d);
    },
    bonk: function (r, t, d) { tn(r, t, { type: 'sine', f0: 700, f1: 320, glide: 0.12, dur: 0.25, gain: 0.35 }, d); nz(r, t, { dur: 0.03, gain: 0.2, filter: { type: 'bandpass', f: 1800, q: 3 } }, d); },
    empty: function (r, t, d) { S.pluck(r, t, { inst: 'electric', model: 'mute', notes: [40], vel: 0.25, drive: 1, dur: 0.08 }, d); nz(r, t, { dur: 0.02, gain: 0.1, filter: { type: 'highpass', f: 3000 } }, d); },
    lift: function (r, t, d) { tn(r, t, { type: 'sawtooth', f0: 55, dur: 1.2, a: 0.1, gain: 0.08, filter: { type: 'lowpass', f: 300 } }, d); },
    weapon_switch: function (r, t, d, info) { var n = keyNotes(info, 52, 67); S.pluck(r, t, { inst: 'electric', notes: n.slice(0, 4), vel: 0.18, drive: 1.2, strum: 0.02, dur: 0.4 }, d); },
    hype_full: function (r, t, d, info) { cheer(r, t, d, 2); S.pluck(r, t, { inst: 'electric', notes: [keyNotes(info, 76, 88)[0]], vel: 0.4, drive: 8 }, d); tn(r, t, { type: 'sawtooth', f0: midiF(keyNotes(info, 76, 88)[0]), f1: midiF(keyNotes(info, 76, 88)[0] + 2), glide: 0.3, dur: 0.9, gain: 0.08, vib: { rate: 6, depth: 10 }, drive: 6, filter: { type: 'lowpass', f: 4000 } }, d); },
    crowd_cheer: function (r, t, d) { cheer(r, t, d, 1.6); },
    crowd_boo: function (r, t, d) { boo(r, t, d); },
    chant: function (r, t, d) { nz(r, t, { dur: 0.18, gain: 0.25, filter: { type: 'bandpass', f: 700, q: 3 }, filter2: { type: 'peaking', f: 1400, q: 2 } }, d); },

    // --- Stingers
    level_start: function (r, t, d, info) { // drum-stick count-in then a big chord
      var beat = 60 / (((info && info.song) || T.defaultSong()).bpm);
      for (var i = 0; i < 4; i++) S.sticks(r, t + i * beat, 1, d);
      var n = keyNotes(info, 40, 52), t4 = t + 4 * beat;
      S.crash(r, t4, 1, d); S.kick(r, t4, 1, d);
      S.pluck(r, t4, { inst: 'electric', notes: [n[0], n[0] + 7, n[0] + 12], vel: 0.7, drive: 7, strum: 0.01 }, d);
      cheer(r, t4, d, 1.5);
    },
    level_end: function (r, t, d, info) { // ba-dum... BAM BAM BAAAM
      var song = (info && info.song) || T.defaultSong(), k = T.pc(song.key), root = 40 + ((k - 40 % 12) + 12) % 12;
      var hits = [0, 0.25, 0.5, 1.25];
      for (var i = 0; i < hits.length; i++) {
        var ti = t + hits[i];
        S.kick(r, ti, 1, d); S.crash(r, ti, 0.8, d);
        S.pluck(r, ti, { inst: 'electric', notes: [root, root + 7, root + 12], vel: 0.7, drive: 7, strum: 0.008, dur: i === 3 ? 2.5 : 0.25 }, d);
      }
      for (var j = 0; j < 8; j++) S.tom(r, t + 0.5 + j * 0.09, 0.6, 180 - j * 12, d);
      cheer(r, t + 1.3, d, 3);
    }
  };
  function arp(r, t, d, notes, n, gap, type, gain) { for (var i = 0; i < n && notes.length; i++) tn(r, t + i * gap, { type: type, f0: midiF(notes[i % notes.length] + 12 * Math.floor(i / notes.length)), dur: 0.15, gain: gain }, d); }
  function roar(r, t, d, dur, gain) {
    tn(r, t, { type: 'sawtooth', f0: 55, f1: 48, dur: dur, gain: gain, drive: 14, filter: { type: 'lowpass', f: 1800 } }, d);
    tn(r, t, { type: 'sawtooth', f0: 82.4, detune: 14, f1: 70, dur: dur, gain: gain * 0.7, drive: 14, filter: { type: 'lowpass', f: 2200 } }, d);
  }
  function cheer(r, t, d, dur) {
    nz(r, t, { dur: dur, a: 0.25, gain: 0.22, filter: { type: 'bandpass', f: 1100, q: 0.8 }, filter2: { type: 'peaking', f: 2600, q: 2 } }, d);
    for (var i = 0; i < 5; i++) tn(r, t + 0.1 + rnd(r) * 0.4, { type: 'triangle', f0: 600 + rnd(r) * 500, f1: 900 + rnd(r) * 600, glide: 0.4, dur: 0.6, a: 0.1, gain: 0.03, vib: { rate: 6, depth: 15 } }, d);
  }
  function boo(r, t, d) {
    for (var i = 0; i < 4; i++) tn(r, t + i * 0.05, { type: 'sawtooth', f0: 140 + i * 17, f1: 110 + i * 10, glide: 1.2, dur: 1.3, a: 0.2, gain: 0.06, filter: { type: 'bandpass', f: 450, q: 3 } }, d);
  }

  function play(rig, name, t, dest, info) {
    var f = CUES[name];
    if (!f) return false;
    f(rig, t, dest, info);
    return true;
  }
  A.sfx = { play: play, CUES: CUES, has: function (n) { return !!CUES[n]; } };
})(SD.audio);
