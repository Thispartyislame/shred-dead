// Audio: offline renders of the band + shot bursts + every cue: no clipping, no NaN, shots in key and in tune.
const { open, check } = require('./lib');

module.exports = async function () {
  const t = await open();
  try {
    const page = t.page;
    check(await page.evaluate(() => !!(SD.audio && SD.audio.renderOffline)), 'SD.audio.renderOffline missing');
    check(await page.evaluate(() => !SD.audio.ctx), 'audio context must not be created in ?test=1');

    // 1. Band (fight) + crowd + shot bursts of all three instruments + cues: no clipping, no NaN, audible.
    const shots = [];
    for (let i = 0; i < 12; i++) shots.push({ t: 0.5 + i * 0.12, instrument: 'electric', intensity: 0.4 + i * 0.05 });
    for (let i = 0; i < 24; i++) shots.push({ t: 2.2 + i * 0.07, instrument: 'banjo', intensity: 0.6 });
    for (let i = 0; i < 5; i++) shots.push({ t: 4.2 + i * 0.5, instrument: 'bass', intensity: 1 });
    const cues = ['shredder_death', 'smash', 'grunge_attack', 'lefty_attack', 'hurt', 'glass_break', 'level_start']
      .map((name, i) => ({ t: 0.3 + i * 0.8, name }));
    const r1 = await page.evaluate(o => SD.audio.renderOffline(o).then(r => ({ peak: r.peak, nan: r.nan, rms: r.rms, notes: r.notes })),
      { seconds: 7, intensity: 'fight', crowd: true, shots, cues });
    check(r1.nan === 0, 'NaN samples in fight render: ' + r1.nan);
    check(r1.peak < 1.0, 'fight render clips: peak ' + r1.peak);
    check(r1.rms > 0.02, 'fight render too quiet: rms ' + r1.rms);

    // 2. Boss intensity, full volume, dense fire: still no clipping.
    const dense = [];
    for (let i = 0; i < 60; i++) dense.push({ t: 0.2 + i * 0.06, instrument: ['electric', 'banjo', 'bass'][i % 3], intensity: 1 });
    const r2 = await page.evaluate(o => SD.audio.renderOffline(o).then(r => ({ peak: r.peak, nan: r.nan, rms: r.rms })),
      { seconds: 5, intensity: 'boss', shots: dense, volume: { master: 1 } });
    check(r2.nan === 0 && r2.peak < 1.0, 'boss render bad: ' + JSON.stringify(r2));

    // 3. Every shot note is in the song's key and is a tone of the chord playing at that moment; rapid fire varies.
    const keyCheck = await page.evaluate(notes => {
      const T = SD.audio.theory, song = T.songOf(SD.LEVELS && SD.LEVELS.gig), bad = [];
      notes.forEach(n => {
        const ch = T.chordAt(song, n.t);
        n.notes.forEach(m => { if (!T.inScale(song, m)) bad.push('out of key ' + m + ' at ' + n.t); });
        if (ch.pcs.indexOf(n.notes[0] % 12) < 0) bad.push('root ' + n.notes[0] + ' not in chord ' + ch.name + ' at ' + n.t);
      });
      return { bad, song };
    }, r1.notes);
    check(keyCheck.bad.length === 0, keyCheck.bad.slice(0, 5).join('; '));
    const banjoNotes = new Set(r1.notes.filter(n => n.instrument === 'banjo').map(n => n.notes[0]));
    check(banjoNotes.size >= 3, 'banjo rapid fire should play a riff, got notes ' + [...banjoNotes]);

    // 4. Pitch: each instrument's synthesized string sounds at the requested note (autocorrelation f0, within 3%).
    // (Electric is checked on single notes: a power chord's root+fifth has a common period an octave below.)
    const pitch = await page.evaluate(async () => {
      function f0(d, sr, from, len) {
        const x = d.subarray(from, from + len), minLag = Math.floor(sr / 1200), maxLag = Math.floor(sr / 35);
        const ac = new Float32Array(maxLag + 2);
        for (let lag = minLag; lag <= maxLag + 1; lag++) { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; ac[lag] = s / (x.length - lag); }
        let best = 0; for (let lag = minLag; lag <= maxLag; lag++) best = Math.max(best, ac[lag]);
        for (let lag = minLag + 1; lag <= maxLag; lag++) {             // first strong peak = fundamental period
          if (ac[lag] > 0.85 * best && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) {
            const a = ac[lag - 1], b = ac[lag], c = ac[lag + 1], p = 0.5 * (a - c) / (a - 2 * b + c || 1);
            return sr / (lag + p);
          }
        }
        return 0;
      }
      const T = SD.audio.theory, out = [];
      const cases = [['electric', [40]], ['electric', [55]], ['electric', [64]], ['banjo', [59]], ['banjo', [71]], ['banjo', [79]], ['bass', [28]], ['bass', [36]], ['bass', [40]]];
      for (const [inst, notes] of cases) {
        const r = await SD.audio.renderOffline({ seconds: 0.6, band: false, shots: [{ t: 0, instrument: inst, intensity: 0.5, notes }] });
        const buf = SD.audio.lastRender, d = buf.getChannelData(0), sr = buf.sampleRate;
        const want = T.mtof(notes[0]);
        const got = f0(d, sr, Math.floor(sr * 0.06), Math.floor(sr * (want < 60 ? 0.3 : 0.12)));
        out.push({ inst, note: notes[0], want, got, peak: r.peak });
      }
      return out;
    });
    const off = pitch.filter(p => !(Math.abs(p.got / p.want - 1) < 0.03));
    check(off.length === 0, 'out of tune: ' + JSON.stringify(off));

    // 5. Balance: with the boss band playing, every instrument's shots (at its real fire rate and intensity from
    // SD.WEAPONS) add about as much level as the band itself, within a few dB of each other; and rapid banjo
    // notes still have clear attacks (onset contrast) thanks to the band ducking under shots.
    const bal = await page.evaluate(async () => {
      const A = SD.audio, sr = 44100, out = {};
      await A.renderOffline({ seconds: 3.5, intensity: 'boss' }); const B = A.lastRender.getChannelData(0).slice();
      const W = Object.values(SD.WEAPONS || {});
      for (const inst of ['electric', 'banjo', 'bass']) {
        const w = W.find(x => x.instrument === inst) || {};
        const cd = Math.max(0.06, w.cooldown || 0.3), inten = (w.power && w.power.intensity) != null ? w.power.intensity : 0.5;
        const shots = []; for (let tt = 0.5; tt < 3; tt += cd) shots.push({ t: tt, instrument: inst, intensity: inten });
        const dk = A.synth.duck; A.synth.duck = () => {};          // measure the shots themselves, not the duck
        try { await A.renderOffline({ seconds: 3.5, intensity: 'boss', shots }); } finally { A.synth.duck = dk; }
        const D = A.lastRender.getChannelData(0), n = Math.floor(sr * 0.06);
        const r = shots.map(s => { const i0 = Math.floor(s.t * sr); let a = 0, b = 0; for (let i = i0; i < i0 + n; i++) { const d = D[i] - B[i]; a += d * d; b += B[i] * B[i]; } return 10 * Math.log10(a / b); }).sort((x, y) => x - y);
        out[inst] = +r[r.length >> 1].toFixed(1);
      }
      const shots = []; for (let tt = 0.1; tt < 3; tt += 1 / 11) shots.push({ t: tt, instrument: 'banjo', intensity: 0.3 });
      await A.renderOffline({ seconds: 3.4, intensity: 'boss', shots });
      const d = A.lastRender.getChannelData(0), hop = Math.floor(sr * 0.01), env = [];
      for (let i = 0; i + hop < d.length; i += hop) { let s = 0; for (let j = 0; j < hop; j++) s += d[i + j] * d[i + j]; env.push(Math.sqrt(s / hop)); }
      const cs = shots.slice(5, -2).map(s => { const k = Math.round(s.t * 100); return Math.max(...env.slice(k, k + 3)) / Math.max(1e-6, Math.min(...env.slice(k + 5, k + 8))); }).sort((a, b) => a - b);
      out.banjoOnsetContrast = +cs[cs.length >> 1].toFixed(2);
      return out;
    });
    const lv = [bal.electric, bal.banjo, bal.bass]; console.log('  audio balance (dB shot/band, onset contrast):', JSON.stringify(bal));
    check(Math.min(...lv) > -1.5, 'an instrument is buried under the boss band (dB shot/band): ' + JSON.stringify(bal));
    check(Math.max(...lv) - Math.min(...lv) < 4, 'instrument levels differ too much: ' + JSON.stringify(bal));
    check(bal.banjoOnsetContrast > 1.4, 'rapid banjo attacks vanish into the band: ' + JSON.stringify(bal));

    // 6. Every cue renders finite audio.
    const cueRes = await page.evaluate(() => {
      const names = Object.keys(SD.audio.sfx.CUES);
      return SD.audio.renderOffline({ seconds: names.length * 0.25 + 3, band: false, cues: names.map((n, i) => ({ t: i * 0.25, name: n })) })
        .then(r => ({ n: names.length, peak: r.peak, nan: r.nan }));
    });
    check(cueRes.nan === 0 && cueRes.peak > 0.01 && cueRes.peak < 1, 'cue render bad: ' + JSON.stringify(cueRes));
    check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
  } finally { await t.close(); }
};
