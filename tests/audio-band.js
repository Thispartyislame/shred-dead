// Audio (metal band): breakdowns trigger on the big moments (wave 3+, boss phases, full hype) and have real silence
// gaps; master peaks stay < 1; shots land on the breakdown root during a breakdown; the exported tabs (ASCII and
// MusicXML) hold exactly the notes the synth plays, section by section; a 30 s demo renders to
// $AUDIO_OUT/metal-demo.wav (default /tmp/shred-audio) with peak and RMS per section printed.
const fs = require('fs');
const path = require('path');
const { open, check, ROOT } = require('./lib');
const tabs = require(path.join(ROOT, 'audio/export-tabs.js'));
const OUT = process.env.AUDIO_OUT || '/tmp/shred-audio';

// ASCII tab -> { section: { gtr: [midi...], bass: [...], drums: {piece: count} } }
function parseAscii(txt, song) {
  const out = {}, T = song.tuning;
  const names = n => n; let sec = null, part = null, rowIdx = 0;
  const DR = { CR: 'crash', CH: 'china', RD: 'ride', HH: 'hat', SN: 'snare', T1: 'tom1', T2: 'tom2', BD: 'kick' };
  for (const line of txt.split('\n')) {
    let m = /^\[([A-Z0-9]+)\]/.exec(line);
    if (m) { sec = names(m[1].toLowerCase()); out[sec] = { gtr: [], bass: [], drums: {} }; part = null; continue; }
    if (!sec) continue;
    if (line === 'GUITAR' || line === 'BASS' || line === 'DRUMS') { part = { GUITAR: 'gtr', BASS: 'bass', DRUMS: 'drums' }[line]; rowIdx = 0; continue; }
    if (!part || !/^\S\S?\d?\s*\|/.test(line) || /^ {3}\|/.test(line)) continue;
    const label = line.slice(0, 3).trim(), cells = line.slice(4).split('|').filter(c => c.length);
    if (part === 'drums') {
      const piece = DR[label]; if (!piece) continue;
      for (const c of cells) for (let k = 0; k < 16; k++) if (/[xoc]/.test(c[k * tabs.COL])) out[sec].drums[piece] = (out[sec].drums[piece] || 0) + 1;
      continue;
    }
    const strings = part === 'gtr' ? T.guitar.strings : T.bass.strings;
    const si = strings.length - 1 - (rowIdx++ % strings.length);   // rows are printed high -> low
    for (const c of cells) for (let k = 0; k < 16; k++) {
      const f = /^\d+/.exec(c.slice(k * tabs.COL, k * tabs.COL + tabs.COL));
      if (f) out[sec][part].push(strings[si] + (+f[0]));
    }
  }
  return out;
}
const sortN = a => a.slice().sort((x, y) => x - y);

module.exports = async function () {
  fs.mkdirSync(OUT, { recursive: true });
  // Export the tabs first (deterministic; the committed files must match what the exporter writes).
  const { songs } = tabs.loadSongs();
  check(songs.length >= 1, 'no songs exported');
  const files = {};
  for (const song of songs) {
    const txt = tabs.asciiTab(song), xml = tabs.musicXML(song);
    for (const [ext, body] of [['txt', txt], ['musicxml', xml]]) {
      const f = path.join(ROOT, 'audio/tabs', song.id + '.' + ext);
      check(fs.existsSync(f) && fs.readFileSync(f, 'utf8') === body, 'audio/tabs/' + song.id + '.' + ext + ' is stale: run node audio/export-tabs.js');
    }
    files[song.id] = { txt, xml, song };
  }

  const t = await open();
  try {
    const page = t.page;
    // 1. Wiring: wave 1-2 no breakdown, wave 3 yes; boss_phase and hype_full ask for 2 bars.
    const wire = await page.evaluate(() => {
      const A = SD.audio; A.unlock(true); const out = {};
      if (!A.band) return { err: 'no band' };
      A.band.intensity = 'fight';
      SD.emit('wave_start', { index: 1, total: 5 }); out.wave2 = A.band.bdReq;
      SD.emit('wave_start', { index: 2, total: 5 }); out.wave3 = A.band.bdReq; A.band.bdReq = 0;
      SD.emit('boss_phase', { n: 3 }); out.boss = A.band.bdReq; out.bossPhase = A.band.bossPhase; A.band.bdReq = 0;
      SD.emit('hype_full', {}); out.hype = A.band.bdReq; A.band.bdReq = 0;
      out.swap = typeof A.band.swap === 'function' && typeof A.swapSong === 'function';
      // Encore chant: on during an Encore, gone after a restart (even with no 'powerup off' event), and after quit
      const chants = []; const cue = A.cue; A.cue = function (n) { if (n === 'chant') chants.push(n); return cue.apply(this, arguments); };
      const beat = () => { const n0 = chants.length; SD.emit('beat', { n: 1, bar: 0, beatInBar: 1 }); return chants.length - n0; };
      const pl = SD.world.player; pl.powerups = pl.powerups || {}; pl.powerups.encore = 8;
      SD.emit('powerup', { type: 'encore', on: true });
      out.chantOn = beat();
      SD.game.restart();
      const p2 = SD.world.player; p2.powerups = p2.powerups || {}; p2.powerups.encore = 5;   // even a stale timer must not chant
      out.chantAfterRestart = beat();
      SD.emit('powerup', { type: 'encore', on: true }); out.chantAgain = beat();
      SD.ui.menu.quit(); out.chantAfterQuit = beat();
      A.cue = cue;
      try { A.ctx.close(); } catch (e) {}
      return out;
    });
    check(wire.chantOn === 1 && wire.chantAfterRestart === 0 && wire.chantAgain === 1 && wire.chantAfterQuit === 0, 'Encore chant state wrong across restart/quit: ' + JSON.stringify(wire));
    check(!wire.err && wire.wave2 === 0 && wire.wave3 >= 1 && wire.boss === 2 && wire.bossPhase === 3 && wire.hype === 2 && wire.swap, 'breakdown wiring wrong: ' + JSON.stringify(wire));

    // 2. A breakdown requested mid-bar starts on the next bar line, has silence gaps, no clipping; shots inside it land
    //    on the breakdown root (in key), shots outside it follow the chord.
    const bd = await page.evaluate(async () => {
      const A = SD.audio, song = A.songs.forLevel(SD.LEVELS.gig), sd = 60 / song.bpm / 4, bar = 16 * sd;
      const shots = [];
      for (let i = 0; i < 10; i++) shots.push({ t: 2 * bar + 0.05 + i * 0.3, instrument: ['electric', 'banjo', 'bass'][i % 3], intensity: 0.7 });
      shots.push({ t: 0.3, instrument: 'electric', intensity: 0.5 });
      const q = await A.renderOffline({ seconds: 6 * bar, intensity: 'fight', events: [{ t: bar + 0.3 * bar, breakdown: 2 }] });  // band only
      const d = A.lastRender.getChannelData(0), sr = A.lastRender.sampleRate;
      const r = await A.renderOffline({ seconds: 6 * bar, intensity: 'fight', events: [{ t: bar + 0.3 * bar, breakdown: 2 }], shots });
      const rms = (a, b) => { let s = 0, n = 0; for (let i = Math.floor(a * sr); i < Math.floor(b * sr); i++) { s += d[i] * d[i]; n++; } return Math.sqrt(s / Math.max(1, n)); };
      const w = r.windows[0] || [0, 0];
      return { peak: Math.max(r.peak, q.peak), nan: r.nan + q.nan, w, bar, sd, groove: rms(0.2, bar), gap: rms(w[0] + 11 * sd, w[0] + 15.5 * sd), notes: r.notes, root: song.breakdownRoot,
        played: r.played.filter(p => p.section && p.section.indexOf('breakdown') === 0).length };
    });
    check(bd.nan === 0 && bd.peak < 1, 'breakdown render clips: ' + bd.peak);
    check(Math.abs(bd.w[0] - 2 * bd.bar) < 1e-6 && Math.abs(bd.w[1] - 4 * bd.bar) < 1e-6, 'breakdown should start on the next bar line and last 2 bars: ' + JSON.stringify(bd.w));
    check(bd.played > 10, 'breakdown played no notes');
    check(bd.gap < 0.12 * bd.groove, 'breakdown gap is not silent enough: gap rms ' + bd.gap.toFixed(4) + ' vs groove ' + bd.groove.toFixed(4));
    const inBd = bd.notes.filter(n => n.t >= bd.w[0] && n.t < bd.w[1]), outBd = bd.notes.filter(n => n.t < bd.w[0]);
    check(inBd.length === 10 && inBd.every(n => n.notes[0] % 12 === bd.root), 'shots in a breakdown must land on its root: ' + JSON.stringify(inBd.map(n => n.notes)));
    check(outBd.length === 1 && outBd[0].notes[0] % 12 === 4, 'shot before the breakdown should follow the chord (Em): ' + JSON.stringify(outBd));
    const keyOk = await page.evaluate(notes => { const T = SD.audio.theory, s = T.songOf(SD.LEVELS.gig); return notes.every(n => n.notes.every(m => T.inScale(s, m))); }, bd.notes);
    check(keyOk, 'a shot left the key');

    // 3. Tabs match the synth: render every section once with the band logging, compare with the exported files.
    for (const id of Object.keys(files)) {
      const { txt, xml, song } = files[id];
      const synth = await page.evaluate(async (id) => {
        const A = SD.audio, song = A.songs.forLevel(SD.LEVELS[id], id), bar = 240 / song.bpm, out = {};
        for (const name of song.order) {
          const sec = song.sections[name], ev = [];
          let inten = name;
          if (name === 'blast') { inten = 'boss'; ev.push({ t: 0, bossPhase: 3 }); }
          if (sec.breakdown) { inten = 'fight'; ev.push({ t: 0, breakdown: sec.bars.length }); }
          const r = await A.renderOffline({ seconds: sec.bars.length * bar + 0.05, intensity: inten, events: ev, song: SD.LEVELS[id].song, sampleRate: 8000 });
          const p = r.played.filter(x => x.section === name && x.t < sec.bars.length * bar - 1e-6);
          out[name] = { gtr: p.filter(x => x.part === 'gtr').map(x => x.v), bass: p.filter(x => x.part === 'bass').map(x => x.v), drums: {} };
          p.filter(x => x.part === 'drums').forEach(x => { out[name].drums[x.v] = (out[name].drums[x.v] || 0) + 1; });
        }
        return out;
      }, id);
      const ascii = parseAscii(txt, song);
      // MusicXML: parse with the browser's DOMParser; every measure of every part must add up to 4/4 (16 divisions)
      const mx = await page.evaluate((xml) => {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.querySelector('parsererror')) return { err: doc.querySelector('parsererror').textContent.slice(0, 200) };
        const res = { bad: [], sections: {} };
        const kinds = { P1: 'gtr', P2: 'bass', P3: 'drums' };
        doc.querySelectorAll('part').forEach(part => {
          let sec = null; const kind = kinds[part.id];
          part.querySelectorAll('measure').forEach(m => {
            const reh = m.querySelector('rehearsal'); if (reh) sec = reh.textContent.toLowerCase();
            let tot = 0;
            m.querySelectorAll('note').forEach(n => {
              if (!n.querySelector('chord')) tot += +n.querySelector('duration').textContent;
              if (n.querySelector('rest')) return;
              const S = res.sections[sec] || (res.sections[sec] = { gtr: [], bass: [], drums: {} });
              if (kind === 'drums') { const id = n.querySelector('instrument').getAttribute('id').replace('P3-', ''); S.drums[id] = (S.drums[id] || 0) + 1; return; }
              const st = n.querySelector('pitch step').textContent, al = +(n.querySelector('pitch alter') || { textContent: 0 }).textContent, oc = +n.querySelector('pitch octave').textContent;
              const midi = 12 * (oc + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[st] + al;
              const str = +n.querySelector('technical string').textContent, fret = +n.querySelector('technical fret').textContent;
              S[kind].push(midi);
              S[kind + 'Tab'] = (S[kind + 'Tab'] || []).concat([[str, fret, midi]]);
            });
            if (tot !== 16) res.bad.push(part.id + ' m' + m.getAttribute('number') + ' = ' + tot);
          });
        });
        return res;
      }, xml);
      check(!mx.err, 'MusicXML does not parse: ' + mx.err);
      check(mx.bad.length === 0, 'MusicXML measures do not add up to 4/4: ' + mx.bad.slice(0, 5).join(', '));
      for (const name of song.order) {
        const a = synth[name], b = ascii[name], c = mx.sections[name];
        check(a && b && c, id + ': section ' + name + ' missing in synth/ascii/musicxml');
        for (const part of ['gtr', 'bass']) {
          check(a[part].length > 0, id + ' ' + name + ': synth played no ' + part);
          check(JSON.stringify(sortN(a[part])) === JSON.stringify(sortN(b[part])), id + ' ' + name + ' ' + part + ': ASCII tab differs from the synth (' + b[part].length + ' vs ' + a[part].length + ' notes)');
          check(JSON.stringify(sortN(a[part])) === JSON.stringify(sortN(c[part])), id + ' ' + name + ' ' + part + ': MusicXML differs from the synth (' + c[part].length + ' vs ' + a[part].length + ' notes)');
          const strings = part === 'gtr' ? song.tuning.guitar.strings : song.tuning.bass.strings;
          (c[part + 'Tab'] || []).forEach(([s, f, m]) => check(strings[strings.length - s] + f === m && f >= 0 && f <= 22, id + ' ' + name + ': string/fret ' + s + '/' + f + ' does not give ' + m));
        }
        check(JSON.stringify(a.drums) === JSON.stringify(Object.fromEntries(Object.keys(a.drums).map(k => [k, b.drums[k]]))) && Object.keys(b.drums).length === Object.keys(a.drums).length, id + ' ' + name + ': drum grid differs: ' + JSON.stringify([a.drums, b.drums]));
        check(Object.keys(a.drums).every(k => a.drums[k] === c.drums[k]), id + ' ' + name + ': MusicXML drums differ: ' + JSON.stringify([a.drums, c.drums]));
      }
    }

    // 4. Demo: calm -> fight -> breakdown (wave 3) -> boss (phase 1 breakdown) -> phase 3 blast, with crowd and shots.
    const demo = await page.evaluate(async () => {
      const A = SD.audio, song = A.songs.forLevel(SD.LEVELS.gig), bar = 240 / song.bpm;
      const shots = [];
      for (let tt = 6 * bar; tt < 8 * bar; tt += 0.35) shots.push({ t: tt, instrument: 'electric', intensity: 0.6 });
      for (let tt = 10 * bar; tt < 11 * bar; tt += 0.09) shots.push({ t: tt, instrument: 'banjo', intensity: 0.6 });
      for (let tt = 14 * bar; tt < 15 * bar; tt += 0.5) shots.push({ t: tt, instrument: 'bass', intensity: 1 });
      const events = [{ t: 0, intensity: 'calm' }, { t: 3.5 * bar, intensity: 'fight' }, { t: 6.5 * bar, breakdown: 1 },
        { t: 9.2 * bar, intensity: 'boss', bossPhase: 1, breakdown: 2 }, { t: 13.3 * bar, bossPhase: 3, breakdown: 2 }];
      const secs = 30;
      const r = await A.renderOffline({ seconds: secs, crowd: true, intensity: 'calm', events, shots });
      const buf = A.lastRender, sr = buf.sampleRate, L = buf.getChannelData(0), R = buf.getChannelData(1);
      const stat = (a, b) => { let s = 0, p = 0, n = 0; for (let i = Math.floor(a * sr); i < Math.min(L.length, Math.floor(b * sr)); i++) { s += L[i] * L[i] + R[i] * R[i]; n += 2; p = Math.max(p, Math.abs(L[i]), Math.abs(R[i])); } return { from: +a.toFixed(2), to: +b.toFixed(2), peak: +p.toFixed(3), rmsDb: +(10 * Math.log10(s / n)).toFixed(1) }; };
      const w = r.windows;
      const sections = { calm: stat(0, 4 * bar), fight: stat(4 * bar, w[0][0]), breakdown1: stat(w[0][0], w[0][1]),
        fight2: stat(w[0][1], w[1][0]), boss_breakdown: stat(w[1][0], w[1][1]), boss: stat(w[1][1], w[2][0]),
        phase3_breakdown: stat(w[2][0], w[2][1]), blast: stat(w[2][1], secs) };
      // 16-bit WAV
      const n = L.length, data = new DataView(new ArrayBuffer(44 + n * 4));
      const wr = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
      wr(0, 'RIFF'); data.setUint32(4, 36 + n * 4, true); wr(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true);
      data.setUint16(22, 2, true); data.setUint32(24, sr, true); data.setUint32(28, sr * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true);
      wr(36, 'data'); data.setUint32(40, n * 4, true);
      for (let i = 0; i < n; i++) { data.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); data.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
      const bytes = new Uint8Array(data.buffer); let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return { peak: r.peak, nan: r.nan, rms: r.rms, windows: w, sections, wav: btoa(bin) };
    });
    fs.writeFileSync(path.join(OUT, 'metal-demo.wav'), Buffer.from(demo.wav, 'base64'));
    console.log('  metal demo: peak ' + demo.peak.toFixed(3) + ', rms ' + (20 * Math.log10(demo.rms)).toFixed(1) + ' dBFS -> ' + path.join(OUT, 'metal-demo.wav'));
    for (const [k, v] of Object.entries(demo.sections)) console.log('    ' + k.padEnd(17) + JSON.stringify(v));
    check(demo.nan === 0 && demo.peak < 1, 'demo clips: ' + demo.peak);
    check(demo.windows.length === 3, 'demo should hold 3 breakdowns: ' + JSON.stringify(demo.windows));
    check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
  } finally { await t.close(); }

  // 5. Mobile app (C10): same band, same breakdowns, no clipping, shots on the breakdown root.
  const m = await open({ mobile: true });
  try {
    const r = await m.page.evaluate(async () => {
      const A = SD.audio, song = A.songs.forLevel(SD.LEVELS.gig), bar = 240 / song.bpm;
      const shots = [0, 1, 2].map(i => ({ t: 2 * bar + 0.2 + i * 0.4, instrument: ['electric', 'banjo', 'bass'][i], intensity: 0.8 }));
      const q = await A.renderOffline({ seconds: 4 * bar, intensity: 'boss', events: [{ t: 0.5 * bar, breakdown: 2, bossPhase: 3 }], shots, crowd: true });
      return { peak: q.peak, nan: q.nan, w: q.windows, roots: q.notes.map(n => n.notes[0] % 12), root: song.breakdownRoot, ctx: !!A.ctx };
    });
    check(!r.ctx, 'mobile: no audio context before the first tap');
    check(r.nan === 0 && r.peak < 1 && r.w.length === 1 && r.roots.every(x => x === r.root), 'mobile band render wrong: ' + JSON.stringify(r));
    check(m.errors.length === 0, 'mobile page errors: ' + m.errors.join(' | '));
  } finally { await m.close(); }
};
