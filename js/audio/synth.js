// Synth building blocks for Shred Dead. Everything is built against a "rig" so the same code renders live
// (AudioContext) and offline (OfflineAudioContext, used by tests). No recorded audio needed.
var SD = window.SD || {};
SD.audio = SD.audio || {};
(function (A) {
  // Small deterministic LCG for noise (audio never uses SD.rand: it must not disturb the simulation).
  function Lcg(seed) { this.s = (seed >>> 0) || 1; }
  Lcg.prototype.next = function () { this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0; return this.s / 4294967296; };

  // ---- Mixer -------------------------------------------------------------------------------------------
  // sources -> music / sfx buses -> master -> compressor -> limiter -> soft clipper (|y| < 0.98) -> out.
  function makeRig(ctx) {
    var rig = { ctx: ctx, sr: ctx.sampleRate, cache: {}, voices: [], rng: new Lcg(12345) };
    var clip = ctx.createWaveShaper();
    var n = 2048, curve = new Float32Array(n);
    for (var i = 0; i < n; i++) { // linear to 0.6, then a tanh knee that never reaches 0.98
      var x = i / (n - 1) * 2 - 1, ax = Math.abs(x);
      var y = ax < 0.6 ? ax : 0.6 + 0.38 * Math.tanh((ax - 0.6) / 0.38);
      curve[i] = (x < 0 ? -y : y);
    }
    clip.curve = curve; clip.oversample = '2x';
    var limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20;
    limiter.attack.value = 0.001; limiter.release.value = 0.12;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
    rig.master = ctx.createGain(); rig.master.gain.value = 0.8;
    rig.master.connect(comp); comp.connect(limiter); limiter.connect(clip); clip.connect(ctx.destination);
    rig.music = ctx.createGain(); rig.music.connect(rig.master);
    rig.sfx = ctx.createGain(); rig.sfx.connect(rig.master);
    // duck: the band dips a few dB under each player shot so attacks cut through (see A.duck)
    rig.duck = ctx.createGain(); rig.duck.connect(rig.music);
    rig.drums = ctx.createGain(); rig.drums.gain.value = 0.55; rig.drums.connect(rig.duck);
    rig.band = ctx.createGain(); rig.band.gain.value = 0.5; rig.band.connect(rig.duck);
    // Noise buffer (2 s white noise), shared.
    var len = Math.floor(rig.sr * 2), nb = ctx.createBuffer(1, len, rig.sr), d = nb.getChannelData(0), r = new Lcg(777);
    for (var j = 0; j < len; j++) d[j] = r.next() * 2 - 1;
    rig.noise = nb;
    rig.driveCurves = {};
    return rig;
  }

  function driveCurve(rig, amt) { // tanh drive, normalised so a full-scale input stays ~ +-1
    var key = Math.round(amt * 10);
    if (rig.driveCurves[key]) return rig.driveCurves[key];
    var n = 1024, c = new Float32Array(n), k = Math.max(0.1, amt), norm = Math.tanh(k);
    for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
    return (rig.driveCurves[key] = c);
  }

  // ---- Karplus-Strong plucked string -------------------------------------------------------------------
  // p: { dur, t60, bright (0..1 excitation brightness), pick (0..0.5 pick position), damp (0..1 loop lowpass) }
  function renderPluck(sr, freq, p, seed) {
    var len = Math.max(1, Math.floor(sr * p.dur));
    var out = new Float32Array(len);
    var s = 0.5 * (p.damp == null ? 1 : p.damp);          // loop filter blend (0 = no lowpass)
    var D = sr / freq - s;                                 // delay so the loop period matches freq
    var P = Math.max(2, Math.round(sr / freq));
    var g = Math.pow(10, -3 / (p.t60 * freq));             // loss per period for the requested T60
    var rng = new Lcg(seed || 1);
    // Pick excitation: lowpassed noise burst one period long, comb-filtered by pick position.
    var exc = new Float32Array(P), lp = 0, a = 0.1 + 0.9 * (p.bright == null ? 0.7 : p.bright);
    for (var i = 0; i < P; i++) { lp += a * ((rng.next() * 2 - 1) - lp); exc[i] = lp; }
    var pk = Math.round((p.pick || 0.13) * P), mean = 0;
    for (i = P - 1; i >= pk; i--) exc[i] -= exc[i - pk];
    for (i = 0; i < P; i++) mean += exc[i];
    mean /= P;
    var Di = Math.floor(D), fr = D - Di;
    for (var n = 0; n < len; n++) {
      var x = n < P ? exc[n] - mean : 0;
      var i0 = n - Di, v0 = i0 >= 0 ? out[i0] : 0, v1 = i0 - 1 >= 0 ? out[i0 - 1] : 0, v2 = i0 - 2 >= 0 ? out[i0 - 2] : 0;
      var cur = v0 * (1 - fr) + v1 * fr, prev = v1 * (1 - fr) + v2 * fr;  // fractional delay (linear)
      out[n] = x + g * ((1 - s) * cur + s * prev);
    }
    // DC block, normalise, fade the tail.
    // Loudness is normalised on the RMS of the first 40 ms (a spiky bright pick would otherwise read quiet),
    // capped so the peak stays below 0.9.
    var y = 0, xp = 0, peak = 1e-6, rs = 0, rn = Math.min(len, Math.floor(sr * 0.04));
    for (n = 0; n < len; n++) { var xi = out[n]; y = xi - xp + 0.995 * y; xp = xi; out[n] = y; var av = Math.abs(y); if (av > peak) peak = av; if (n < rn) rs += y * y; }
    var rms = Math.sqrt(rs / Math.max(1, rn)) || 1e-6;
    var gn0 = Math.min(0.28 / rms, 0.9 / peak);
    var fade = Math.min(len, Math.floor(sr * 0.03));
    for (n = 0; n < len; n++) { var gn = gn0; if (n > len - fade) gn *= (len - n) / fade; out[n] *= gn; }
    return out;
  }

  // Cached AudioBuffer for an instrument string model at a midi note.
  function pluckBuffer(rig, model, midi) {
    var key = model.name + ':' + midi;
    if (rig.cache[key]) return rig.cache[key];
    var data = renderPluck(rig.sr, A.theory.mtof(midi), model, 1000 + midi * 7 + model.name.length);
    var buf = rig.ctx.createBuffer(1, data.length, rig.sr);
    buf.getChannelData(0).set(data);
    return (rig.cache[key] = buf);
  }

  // String models (excitation + loop). Body/amp is added in voice chains below.
  var MODELS = {
    electric: { name: 'electric', dur: 1.4, t60: 1.6, bright: 0.85, pick: 0.12, damp: 0.6 },
    mute:     { name: 'mute', dur: 0.22, t60: 0.14, bright: 0.45, pick: 0.15, damp: 1 },   // palm-muted chug
    chug:     { name: 'chug', dur: 0.5, t60: 0.35, bright: 0.6, pick: 0.13, damp: 0.9 },     // band rhythm, take A
    chug2:    { name: 'chug2', dur: 0.5, t60: 0.35, bright: 0.62, pick: 0.11, damp: 0.9 },   // take B (other seed)
    open:     { name: 'open', dur: 2.0, t60: 2.2, bright: 0.85, pick: 0.12, damp: 0.6 },
    open2:    { name: 'open2', dur: 2.0, t60: 2.2, bright: 0.8, pick: 0.14, damp: 0.6 },
    bassp:    { name: 'bassp', dur: 1.2, t60: 1.2, bright: 0.55, pick: 0.18, damp: 0.9 },  // picked bass
    banjo:    { name: 'banjo', dur: 0.55, t60: 0.45, bright: 0.6, pick: 0.08, damp: 0.25 },
    bass:     { name: 'bass', dur: 1.6, t60: 1.8, bright: 0.35, pick: 0.2, damp: 1 },
    uke:      { name: 'uke', dur: 0.6, t60: 0.5, bright: 0.7, pick: 0.2, damp: 0.8 },
    harp:     { name: 'harp', dur: 2.4, t60: 2.5, bright: 0.55, pick: 0.25, damp: 0.6 },
    cello:    { name: 'cello', dur: 1.2, t60: 1.2, bright: 0.5, pick: 0.2, damp: 0.9 }
  };

  // ---- Generic helpers --------------------------------------------------------------------------------
  function env(param, t, a, peak, d, sustainEnd) { // attack -> peak -> exponential-ish decay to 0 by t+a+d
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.setTargetAtTime(0.0001, t + a + (sustainEnd || 0), d / 4);
  }
  function filt(rig, type, f, q, gain) {
    var b = rig.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q; if (gain != null) b.gain.value = gain; return b;
  }
  function chain(nodes) { for (var i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; }
  function stopAfter(rig, node, t) { try { node.stop(t); } catch (e) {} }

  // Oscillator tone. o: {type, f0, f1?, glide?, dur, gain, a?, filter?:{type,f,q}, vib?:{rate,depth}, drive?}
  function tone(rig, t, o, dest) {
    var c = rig.ctx, osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + (o.glide || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    var vib;
    if (o.vib) { vib = c.createOscillator(); var vg = c.createGain(); vib.frequency.value = o.vib.rate; vg.gain.value = o.vib.depth; vib.connect(vg); vg.connect(osc.frequency); vib.start(t); stopAfter(rig, vib, t + o.dur + 0.1); }
    var nodes = [osc];
    if (o.drive) { var ws = c.createWaveShaper(); ws.curve = driveCurve(rig, o.drive); nodes.push(ws); }
    if (o.filter) nodes.push(filt(rig, o.filter.type, o.filter.f, o.filter.q));
    nodes.push(g);
    chain(nodes);
    if (o.filter && o.filter.f1) nodes[nodes.length - 2].frequency.exponentialRampToValueAtTime(o.filter.f1, t + o.dur);
    env(g.gain, t, o.a || 0.005, o.gain == null ? 0.3 : o.gain, o.dur, o.hold);
    g.connect(dest);
    osc.start(t); stopAfter(rig, osc, t + (o.a || 0.005) + (o.hold || 0) + o.dur + 0.05);
    return g;
  }
  // Filtered noise burst. o: {dur, gain, a?, filter:{type,f,q,f1?}, filter2?, rate?}
  function noise(rig, t, o, dest) {
    var c = rig.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = rig.noise; src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    var nodes = [src], f1;
    if (o.filter) { f1 = filt(rig, o.filter.type, o.filter.f, o.filter.q); nodes.push(f1); }
    if (o.filter2) nodes.push(filt(rig, o.filter2.type, o.filter2.f, o.filter2.q));
    nodes.push(g); chain(nodes);
    if (o.filter && o.filter.f1) f1.frequency.exponentialRampToValueAtTime(o.filter.f1, t + o.dur);
    env(g.gain, t, o.a || 0.002, o.gain == null ? 0.3 : o.gain, o.dur, o.hold);
    g.connect(dest);
    var off = (rig.rng.next() * 1.5);
    src.start(t, off); stopAfter(rig, src, t + (o.a || 0.002) + (o.hold || 0) + o.dur + 0.05);
    return g;
  }

  // Play a plucked note (or chord) through an instrument voice chain. Returns the output gain node.
  // v: { inst: 'electric'|'banjo'|'bass'|..., notes:[midi], vel, drive?, model?, strum? (s between strings), dur? }
  function pluck(rig, t, v, dest) {
    var c = rig.ctx, inst = v.inst || 'electric';
    var model = MODELS[v.model || inst] || MODELS.electric;
    var pre = c.createGain(), out = c.createGain(), nodes;
    out.gain.value = v.vel == null ? 0.7 : v.vel;
    if (inst === 'electric' || inst === 'mute') {
      var drive = v.drive == null ? 4 : v.drive;
      var ws = c.createWaveShaper(); ws.curve = driveCurve(rig, drive); ws.oversample = '2x';
      pre.gain.value = 0.9;
      // small 1x12 cab: highpass, mid push, speaker rolloff
      nodes = [pre, filt(rig, 'highpass', 90, 0.7), ws, filt(rig, 'peaking', 1600, 1, 4), filt(rig, 'lowpass', 4200, 0.9), filt(rig, 'lowpass', 6000, 0.5), out];
      out.gain.value *= 0.5;
    } else if (inst === 'banjo') { // drum-head body: bright resonance, no lows
      nodes = [pre, filt(rig, 'highpass', 180, 0.7), filt(rig, 'peaking', 2400, 2.2, 7), filt(rig, 'peaking', 700, 3, 4), out];
      pre.gain.value = 0.8;
    } else if (inst === 'bass') {
      var wb = c.createWaveShaper(); wb.curve = driveCurve(rig, v.drive == null ? 1.6 : v.drive);
      nodes = [pre, wb, filt(rig, 'lowshelf', 120, null, 4), filt(rig, 'lowpass', 1800, 0.8), out];
      pre.gain.value = 1;
    } else { // acoustic-ish body
      nodes = [pre, filt(rig, 'peaking', 220, 1.5, 5), filt(rig, 'lowpass', 5000, 0.7), out];
    }
    chain(nodes);
    out.connect(dest);
    var notes = v.notes || [52], strum = v.strum || 0, end = 0;
    for (var i = 0; i < notes.length; i++) {
      var buf = pluckBuffer(rig, model, notes[i]);
      var s = c.createBufferSource(); s.buffer = buf;
      var sg = c.createGain(); sg.gain.value = 1 / Math.sqrt(notes.length);
      s.connect(sg); sg.connect(pre);
      var ts = t + i * strum;
      s.start(ts);
      var len = v.dur ? Math.min(v.dur, buf.duration) : buf.duration;
      if (v.dur) { sg.gain.setValueAtTime(sg.gain.value, ts + len); sg.gain.setTargetAtTime(0.0001, ts + len, 0.03); }
      stopAfter(rig, s, ts + len + 0.2);
      end = Math.max(end, ts + len + 0.2);
    }
    out._end = end;
    return out;
  }

  // ---- Drum kit ---------------------------------------------------------------------------------------
  function kick(rig, t, vel, dest) {
    tone(rig, t, { type: 'sine', f0: 160, f1: 42, glide: 0.09, dur: 0.38, gain: 0.95 * vel, a: 0.002 }, dest);
    noise(rig, t, { dur: 0.015, gain: 0.25 * vel, filter: { type: 'highpass', f: 2500 } }, dest);
  }
  function snare(rig, t, vel, dest) {
    tone(rig, t, { type: 'triangle', f0: 230, f1: 170, glide: 0.06, dur: 0.12, gain: 0.45 * vel }, dest);
    noise(rig, t, { dur: 0.2, gain: 0.55 * vel, filter: { type: 'bandpass', f: 1900, q: 0.6 }, filter2: { type: 'highpass', f: 700 } }, dest);
  }
  function hat(rig, t, vel, open, dest) {
    noise(rig, t, { dur: open ? 0.32 : 0.045, gain: (open ? 0.22 : 0.18) * vel, filter: { type: 'highpass', f: 7500, q: 0.5 }, filter2: { type: 'peaking', f: 10000, q: 1 } }, dest);
  }
  function crash(rig, t, vel, dest) {
    noise(rig, t, { dur: 1.8, gain: 0.3 * vel, filter: { type: 'highpass', f: 4200 }, filter2: { type: 'peaking', f: 6500, q: 0.8 } }, dest);
  }
  function tom(rig, t, vel, f, dest) {
    tone(rig, t, { type: 'sine', f0: f * 1.5, f1: f, glide: 0.08, dur: 0.3, gain: 0.6 * vel }, dest);
    noise(rig, t, { dur: 0.05, gain: 0.12 * vel, filter: { type: 'lowpass', f: 3000 } }, dest);
  }
  function sticks(rig, t, vel, dest) {
    noise(rig, t, { dur: 0.03, gain: 0.35 * vel, filter: { type: 'bandpass', f: 3200, q: 4 } }, dest);
  }

  // ---- Metal kit (band) ------------------------------------------------------------------------------------
  // Punchy kick: beater click + pitched body; `tight` (double kick) shortens the body so 16ths stay defined.
  function mkick(rig, t, vel, dest, tight) {
    tone(rig, t, { type: 'sine', f0: 150, f1: 48, glide: 0.045, dur: tight ? 0.16 : 0.3, gain: 1.0 * vel, a: 0.001 }, dest);
    tone(rig, t, { type: 'triangle', f0: 2400, f1: 900, glide: 0.01, dur: 0.012, gain: 0.25 * vel, a: 0.0005 }, dest);
    noise(rig, t, { dur: 0.01, gain: 0.35 * vel, filter: { type: 'highpass', f: 3500 } }, dest);
  }
  // Tight snare with crack: short body, bright snappy noise, a click on top.
  function msnare(rig, t, vel, dest) {
    tone(rig, t, { type: 'triangle', f0: 240, f1: 185, glide: 0.04, dur: 0.09, gain: 0.55 * vel }, dest);
    noise(rig, t, { dur: 0.15, gain: 0.6 * vel, filter: { type: 'bandpass', f: 2600, q: 0.7 }, filter2: { type: 'highpass', f: 1200 } }, dest);
    noise(rig, t, { dur: 0.018, gain: 0.45 * vel, filter: { type: 'highpass', f: 5000 } }, dest);
  }
  // China: trashy, honky; choke = grabbed by the hand right after the hit.
  function china(rig, t, vel, dest, choke) {
    noise(rig, t, { dur: choke ? 0.14 : 1.1, gain: 0.32 * vel, filter: { type: 'bandpass', f: 3800, q: 1.4 }, filter2: { type: 'peaking', f: 5200, q: 3 } }, dest);
    tone(rig, t, { type: 'square', f0: 540, dur: choke ? 0.1 : 0.5, gain: 0.03 * vel, filter: { type: 'bandpass', f: 3000, q: 2 } }, dest);
  }
  function mcrash(rig, t, vel, dest, choke) {
    noise(rig, t, { dur: choke ? 0.16 : 1.8, gain: 0.3 * vel, filter: { type: 'highpass', f: 4200 }, filter2: { type: 'peaking', f: 6500, q: 0.8 } }, dest);
  }
  function ride(rig, t, vel, dest) {
    tone(rig, t, { type: 'square', f0: 3100, dur: 0.05, gain: 0.03 * vel, filter: { type: 'bandpass', f: 3100, q: 6 } }, dest);
    noise(rig, t, { dur: 0.5, gain: 0.1 * vel, filter: { type: 'highpass', f: 6000 }, filter2: { type: 'peaking', f: 9000, q: 1.5 } }, dest);
  }

  // ---- Amps (persistent chains, one per band): every note of a part goes through the same amp, like a real rig ----
  // Rhythm guitar: tight low-cut before the clipper, two stacked gain stages, scooped-but-not-dead mids, 4x12 cab.
  function guitarAmp(rig, dest, pan) {
    var c = rig.ctx, inp = c.createGain(), out = c.createGain();
    var ws1 = c.createWaveShaper(); ws1.curve = driveCurve(rig, 3.5); ws1.oversample = '2x';
    var ws2 = c.createWaveShaper(); ws2.curve = driveCurve(rig, 9); ws2.oversample = '2x';
    var mid = c.createGain(); mid.gain.value = 1.4;
    var nodes = [inp, filt(rig, 'highpass', 150, 0.7), filt(rig, 'peaking', 900, 0.8, 4), ws1, filt(rig, 'highpass', 70, 0.7), mid, ws2,
      filt(rig, 'peaking', 480, 0.7, -5), filt(rig, 'peaking', 1800, 1, 2.5), filt(rig, 'highpass', 75, 0.8),
      filt(rig, 'lowpass', 5200, 1.1), filt(rig, 'lowpass', 7500, 0.6), out];
    chain(nodes);
    out.gain.value = 0.16;
    if (c.createStereoPanner) { var p = c.createStereoPanner(); p.pan.value = pan || 0; out.connect(p); p.connect(dest); }
    else out.connect(dest);
    return { input: inp, out: out };
  }
  // Bass: clean low end in parallel with a distorted, mid-pushed top (locked with the kick).
  function bassAmp(rig, dest) {
    var c = rig.ctx, inp = c.createGain(), out = c.createGain(), clean = c.createGain(), dirt = c.createGain();
    var ws = c.createWaveShaper(); ws.curve = driveCurve(rig, 7); ws.oversample = '2x';
    chain([inp, filt(rig, 'lowpass', 160, 0.7), clean, out]); clean.gain.value = 1.3;
    chain([inp, filt(rig, 'highpass', 220, 0.7), ws, filt(rig, 'peaking', 1000, 1, 3), filt(rig, 'lowpass', 2600, 0.8), dirt, out]); dirt.gain.value = 0.22;
    out.gain.value = 0.9; out.connect(dest);
    return { input: inp, out: out };
  }
  // A note into a persistent amp: KS buffer, enveloped; palm mutes get a quick damp, chokes a hard stop.
  // o: { model, midi, vel, dur (s), detune (cents), damp (s release), lp (palm-mute pre-filter Hz) }
  function ampNote(rig, amp, t, o) {
    var c = rig.ctx, buf = pluckBuffer(rig, MODELS[o.model] || MODELS.electric, o.midi);
    var s = c.createBufferSource(); s.buffer = buf; if (o.detune) s.detune.value = o.detune;
    var g = c.createGain(), vel = o.vel == null ? 0.7 : o.vel, end = t + Math.min(o.dur, buf.duration);
    g.gain.setValueAtTime(vel, t);
    g.gain.setValueAtTime(vel, end);
    g.gain.setTargetAtTime(0.0001, end, o.damp || 0.02);
    if (o.lp) { var f = filt(rig, 'lowpass', o.lp, 0.7); s.connect(f); f.connect(g); } else s.connect(g);
    g.connect(amp.input);
    s.start(t); stopAfter(rig, s, end + (o.damp || 0.02) * 6 + 0.02);
  }

  // ---- Positional output --------------------------------------------------------------------------------
  // Equal-power pan + distance rolloff relative to the listener ({x,y,z,angle}). Updated per frame while alive.
  function spatial(rig, pos, listener, dest) {
    var c = rig.ctx, g = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : null;
    var lp = filt(rig, 'lowpass', 20000, 0.5);
    g.connect(lp);
    if (p) { lp.connect(p); p.connect(dest); } else lp.connect(dest);
    var node = { input: g, gain: g, pan: p, lp: lp, pos: pos };
    placeSpatial(node, listener, true);
    return node;
  }
  function placeSpatial(node, L, immediate) {
    if (!L || !node.pos) return;
    var dx = node.pos.x - L.x, dy = node.pos.y - L.y, dz = (node.pos.z || 0) - (L.z || 0);
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var rel = Math.atan2(dy, dx) - (L.angle || 0);
    var pan = d < 0.3 ? 0 : Math.max(-1, Math.min(1, Math.sin(rel))) * Math.min(1, d / 1.5) * 0.85;
    var gain = 1 / (1 + Math.max(0, d - 1.5) * 0.22);
    var behind = Math.cos(rel) < 0 ? 1 : 0;
    var cut = 20000 - behind * 13000 * Math.min(1, d / 4) - Math.min(9000, d * 250);
    var t = node.gain.context.currentTime;
    if (immediate) {
      node.gain.gain.value = gain; if (node.pan) node.pan.pan.value = pan; node.lp.frequency.value = cut;
    } else {
      node.gain.gain.setTargetAtTime(gain, t, 0.03); if (node.pan) node.pan.pan.setTargetAtTime(pan, t, 0.03);
      node.lp.frequency.setTargetAtTime(cut, t, 0.05);
    }
  }

  // Sidechain-style duck of the band (not the crowd/sfx) at time t: -depth dB, back over ~0.2 s.
  function duck(rig, t, depthDb) {
    var g = rig.duck.gain, lo = Math.pow(10, -(depthDb || 4) / 20);
    g.cancelScheduledValues(t);
    g.setTargetAtTime(lo, t, 0.004);
    g.setTargetAtTime(1, t + 0.05, 0.09);
  }

  A.synth = { duck: duck, Lcg: Lcg, makeRig: makeRig, driveCurve: driveCurve, renderPluck: renderPluck, pluckBuffer: pluckBuffer,
    MODELS: MODELS, tone: tone, noise: noise, pluck: pluck, filt: filt, env: env,
    kick: kick, snare: snare, hat: hat, crash: crash, tom: tom, sticks: sticks,
    mkick: mkick, msnare: msnare, china: china, mcrash: mcrash, ride: ride, guitarAmp: guitarAmp, bassAmp: bassAmp, ampNote: ampNote, spatial: spatial, placeSpatial: placeSpatial };
})(SD.audio);
