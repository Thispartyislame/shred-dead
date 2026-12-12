// View-model art (art/view/<weapon>/) and texture normal maps (art/textures/<name>_n.png) are complete and sane.
// Node only (no browser): reads the PNGs with pngjs.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { check, ROOT } = require('./lib');

const WEAPONS = ['old_faithful', 'twang_gun', 'low_end'];
const NEED = { idle: 1, fire: 3, bash: 4 };

function read(p) { return PNG.sync.read(fs.readFileSync(p)); }

// mean |n| - 1 and the share of opaque pixels whose decoded normal is far from unit length or faces away
function normalStats(png, alphaFrom) {
  let n = 0, bad = 0, back = 0;
  for (let i = 0; i < png.width * png.height; i++) {
    const a = (alphaFrom || png).data[i * 4 + 3];
    if (a < 128) continue;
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
    const files = fs.readdirSync(dir).filter(f => /\.png$/.test(f) && !/_n\.png$/.test(f)).map(f => f.slice(0, -4));
    const states = {};
    for (const k of files) { const m = /^([a-z]+)_(\d+)$/.exec(k); check(m, `${w}/${k}.png: name must be <state>_<n>`); (states[m[1]] = states[m[1]] || []).push(+m[2]); }
    for (const s in NEED) check((states[s] || []).length >= NEED[s], `${w}: needs ${NEED[s]}+ ${s} frames, has ${(states[s] || []).length}`);
    for (const s in states) {
      const ns = states[s].sort((a, b) => a - b);
      ns.forEach((n, i) => check(n === i, `${w}: ${s} frames must be numbered 0..${ns.length - 1} without gaps`));
    }
    for (const k of files) {
      const c = read(path.join(dir, k + '.png'));
      const nf = path.join(dir, k + '_n.png');
      check(fs.existsSync(nf), `${w}/${k}_n.png missing`);
      const nm = read(nf);
      check(c.width === nm.width && c.height === nm.height, `${w}/${k}: normal map size differs`);
      let diff = 0, opaque = 0, soft = 0;
      for (let i = 3; i < c.data.length; i += 4) {
        if ((c.data[i] >= 128) !== (nm.data[i] >= 128)) diff++;
        if (c.data[i] >= 128) opaque++;
        if (c.data[i] > 0 && c.data[i] < 255) soft++;
      }
      check(diff === 0, `${w}/${k}: ${diff} pixels where colour and normal alpha differ`);
      check(soft === 0, `${w}/${k}: alpha must be hard (0 or 255)`);
      check(opaque > 2000, `${w}/${k}: almost empty (${opaque} px)`);
      const st = normalStats(nm, c);
      check(st.bad / st.n < 0.01, `${w}/${k}_n: ${st.bad}/${st.n} normals not unit length`);
      check(st.back / st.n < 0.02, `${w}/${k}_n: ${st.back}/${st.n} normals face away from the viewer`);
      const f = frames[k];
      check(f && Number.isInteger(f.sx) && Number.isInteger(f.sy), `${w}: frames.json has no sx/sy for ${k}`);
      check(f.w === c.width && f.h === c.height, `${w}: frames.json size for ${k} does not match the PNG`);
      check(f.sx < 640 && f.sy < 360 && f.sx + c.width > 0 && f.sy + c.height > 0, `${w}/${k}: entirely off screen`);
    }
    for (const k in frames) check(files.includes(k), `${w}: frames.json lists ${k} but there is no PNG`);
    // idle/fire must leave the crosshair clear and rise above the 40 px HUD bar
    for (const k of files.filter(k => /^(idle|fire)_/.test(k))) {
      const c = read(path.join(dir, k + '.png')), f = frames[k];
      const cx = 320 - f.sx, cy = 180 - f.sy;
      let blocked = 0;
      for (let y = cy - 24; y <= cy + 24; y++) for (let x = cx - 24; x <= cx + 24; x++) {
        if (x >= 0 && y >= 0 && x < c.width && y < c.height && c.data[(y * c.width + x) * 4 + 3] >= 128) blocked++;
      }
      check(blocked === 0, `${w}/${k} covers the crosshair area`);
      check(f.sy < 320 - 60, `${w}/${k} does not rise far enough above the HUD bar (top at ${f.sy})`);
      check(f.sy >= 110, `${w}/${k} reaches too high (top at ${f.sy}); stray pixels?`);
      check(f.sx + c.width >= 640 + 16, `${w}/${k} must run off the right edge (sway margin)`);
      check(f.sy + c.height >= 340, `${w}/${k} must reach down under the HUD bar (bob margin)`);
      check(f.sy >= 360 * 0.55 - 4, `${w}/${k}: the upper 55% of the screen must stay clear (top at ${f.sy})`);
    }
  }

  // ---- texture normal maps
  const tdir = path.join(ROOT, 'art', 'textures');
  const tex = fs.readdirSync(tdir).filter(f => /\.png$/.test(f) && !/_n\.png$/.test(f)).map(f => f.slice(0, -4));
  check(tex.length > 10, 'no textures found');
  for (const t of tex) {
    const nf = path.join(tdir, t + '_n.png');
    check(fs.existsSync(nf), `art/textures/${t}_n.png missing (run node tools/texture-normals.js)`);
    const nm = read(nf);
    check(nm.width === 64 && nm.height === 64, `${t}_n.png must be 64x64`);
    const st = normalStats(nm);
    check(st.n === 64 * 64, `${t}_n.png must be fully opaque`);
    check(st.bad / st.n < 0.01 && st.back === 0, `${t}_n.png: normals not unit length / facing into the wall`);
  }
};
