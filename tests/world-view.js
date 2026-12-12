// View-model art (art/view/<weapon>/) and texture normal/roughness maps (art/textures/<name>_n.png, _r.png) are
// complete and sane. Node only (no browser): reads the PNGs with pngjs.
// View frames are placed on the 1280x720 reference screen (C9); the HUD bar covers the bottom 80 px there.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { check, ROOT } = require('./lib');

const WEAPONS = ['old_faithful', 'twang_gun', 'low_end'];
const NEED = { idle: 1, fire: 3, bash: 4 };
const SW = 1280, SH = 720, HUD = 80;

function read(p) { return PNG.sync.read(fs.readFileSync(p)); }

// share of (mostly) opaque pixels whose decoded normal is far from unit length or faces away from the viewer
function normalStats(png, alphaFrom) {
  let n = 0, bad = 0, back = 0;
  for (let i = 0; i < png.width * png.height; i++) {
    const a = (alphaFrom || png).data[i * 4 + 3];
    if (a < 200) continue;
    const x = png.data[i * 4] / 127.5 - 1, y = png.data[i * 4 + 1] / 127.5 - 1, z = png.data[i * 4 + 2] / 127.5 - 1;
    const len = Math.hypot(x, y, z);
    n++;
    if (Math.abs(len - 1) > 0.08) bad++;
    if (z < -0.05) back++;
  }
  return { n, bad, back };
}

module.exports = async function () {
  // ---- view models
  for (const w of WEAPONS) {
    const dir = path.join(ROOT, 'art', 'view', w);
    check(fs.existsSync(dir), `art/view/${w} missing`);
    const frames = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
    const files = fs.readdirSync(dir).filter(f => /\.png$/.test(f) && !/_[nr]\.png$/.test(f)).map(f => f.slice(0, -4));
    const states = {};
    for (const k of files) { const m = /^([a-z]+)_(\d+)$/.exec(k); check(m, `${w}/${k}.png: name must be <state>_<n>`); (states[m[1]] = states[m[1]] || []).push(+m[2]); }
    for (const s in NEED) check((states[s] || []).length >= NEED[s], `${w}: needs ${NEED[s]}+ ${s} frames, has ${(states[s] || []).length}`);
    for (const s in states) {
      const ns = states[s].sort((a, b) => a - b);
      ns.forEach((n, i) => check(n === i, `${w}: ${s} frames must be numbered 0..${ns.length - 1} without gaps`));
    }
    for (const k of files) {
      const c = read(path.join(dir, k + '.png'));
      for (const suf of ['_n', '_r']) {
        const f = path.join(dir, k + suf + '.png');
        check(fs.existsSync(f), `${w}/${k}${suf}.png missing`);
        const m = read(f);
        check(c.width === m.width && c.height === m.height, `${w}/${k}${suf}: size differs from the colour frame`);
        let diff = 0;
        for (let i = 3; i < c.data.length; i += 4) if (Math.abs(c.data[i] - m.data[i]) > 1) diff++;
        check(diff === 0, `${w}/${k}${suf}: alpha differs from the colour frame in ${diff} pixels`);
      }
      let opaque = 0, soft = 0;
      for (let i = 3; i < c.data.length; i += 4) { if (c.data[i] >= 128) opaque++; if (c.data[i] > 0 && c.data[i] < 255) soft++; }
      check(opaque > (/^(idle|fire)_/.test(k) ? 8000 : 500), `${w}/${k}: almost empty (${opaque} px)`);
      check(soft > 0, `${w}/${k}: edges should be soft (anti-aliased alpha)`);
      const st = normalStats(read(path.join(dir, k + '_n.png')), c);
      check(st.bad / st.n < 0.01, `${w}/${k}_n: ${st.bad}/${st.n} normals not unit length`);
      check(st.back / st.n < 0.02, `${w}/${k}_n: ${st.back}/${st.n} normals face away from the viewer`);
      const f = frames[k];
      check(f && Number.isInteger(f.sx) && Number.isInteger(f.sy), `${w}: frames.json has no sx/sy for ${k}`);
      check(f.w === c.width && f.h === c.height, `${w}: frames.json size for ${k} does not match the PNG`);
      check(f.sx < SW && f.sy < SH && f.sx + c.width > 0 && f.sy + c.height > 0, `${w}/${k}: entirely off screen`);
    }
    for (const k in frames) check(files.includes(k), `${w}: frames.json lists ${k} but there is no PNG`);
    // idle/fire: crosshair clear, upper 55% of the screen clear, sits in the lower right, runs off the right edge and
    // down under the HUD bar
    for (const k of files.filter(k => /^(idle|fire)_/.test(k))) {
      const c = read(path.join(dir, k + '.png')), f = frames[k];
      const cx = SW / 2 - f.sx, cy = SH / 2 - f.sy;
      let blocked = 0;
      for (let y = cy - 48; y <= cy + 48; y++) for (let x = cx - 48; x <= cx + 48; x++) {
        if (x >= 0 && y >= 0 && x < c.width && y < c.height && c.data[(y * c.width + x) * 4 + 3] > 0) blocked++;
      }
      check(blocked === 0, `${w}/${k} covers the crosshair area`);
      // the neck (left of the body) stays low so close enemies' bodies are not hidden (review: y ~540 of 720)
      let high = 0;
      for (let y = 0; y < Math.min(c.height, 528 - f.sy); y++) for (let x = 0; x < Math.min(c.width, 880 - f.sx); x++) {
        if (c.data[(y * c.width + x) * 4 + 3] > 64) high++;
      }
      check(high < 40, `${w}/${k}: the neck/hand rises above y 528 left of x 880 (${high} px)`);
      check(f.sy >= SH * 0.55 - 8, `${w}/${k}: the upper 55% of the screen must stay clear (top at ${f.sy})`);
      check(f.sx >= SW * 0.15, `${w}/${k}: should sit in the lower-right two thirds (left edge at ${f.sx})`);
      check(f.sx + c.width >= SW * 0.92, `${w}/${k} should reach the right side of the screen`);
      check(f.sy + c.height >= SH - HUD + 16, `${w}/${k} must reach down under the HUD bar (bob margin)`);
    }
  }

  // ---- texture normal and roughness maps
  const tdir = path.join(ROOT, 'art', 'textures');
  const tex = fs.readdirSync(tdir).filter(f => /\.png$/.test(f) && !/_[nr]\.png$/.test(f)).map(f => f.slice(0, -4));
  check(tex.length > 10, 'no textures found');
  for (const t of tex) {
    const col = read(path.join(tdir, t + '.png'));
    const size = Math.max(256, col.width);
    for (const suf of ['_n', '_r']) {
      const f = path.join(tdir, t + suf + '.png');
      check(fs.existsSync(f), `art/textures/${t}${suf}.png missing (run node tools/texture-normals.js)`);
      const m = read(f);
      check(m.width === size && m.height === size, `${t}${suf}.png must be ${size}x${size}`);
    }
    const st = normalStats(read(path.join(tdir, t + '_n.png')));
    check(st.n === size * size, `${t}_n.png must be fully opaque`);
    check(st.bad / st.n < 0.01 && st.back === 0, `${t}_n.png: normals not unit length / facing into the wall`);
  }
};
