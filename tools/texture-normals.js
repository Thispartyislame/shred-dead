// Writes a tangent-space normal map art/textures/<name>_n.png and a roughness map <name>_r.png for every texture
// art/textures/<name>.png (C6).
//   node tools/texture-normals.js            (all textures; keeps any _n/_r.png you changed by hand)
//   node tools/texture-normals.js brick_black stage_boards
//   node tools/texture-normals.js --force    (also overwrite maps that differ from what this tool wrote)
// Maps are 256x256 (or the colour texture's size if larger). Normal: RGB = n * 0.5 + 0.5, x along u (image right),
// y along v (image UP), z out of the surface. Roughness: grey, 0 = mirror, 255 = fully rough.
// How: a height map is derived from the colour image with a rule per texture (below), lightly blurred so pixel-art
// dithering does not turn into noise, then turned into normals with a wrapped Sobel filter (tiles seamlessly).
// Rules:  lum    height = brightness (raised light parts: wood grain, foam, curtain folds, rivets)
//         mortar dark lines/gaps are recessed, faces are flat with a little brightness detail (brick, tiles, boards)
//         edges  only colour edges are recessed as grout, the faces stay flat (checker floor: black is not lower)
//         flat   (almost) flat: glass, mirror, neon, sky, posters
// Roughness: each rule has a base `rough`; recessed parts (mortar, grout, gaps) get `groove` added, and the texture's
// own brightness varies it slightly (grime). A texture without a rule uses `lum` at low strength, roughness 0.8. Your own _n.png files are protected the same way as the
// view-model renders: art/.placeholders-view.json remembers what this tool wrote; a file that differs is kept.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'art', 'textures');
const PROTECT = path.join(ROOT, 'art', '.placeholders-view.json');

// strength: slope multiplier; blur: box-blur passes; pct: brightness percentile below which counts as mortar/gap
const RULES = {
  brick_black:     { mode: 'mortar', strength: 3.0, blur: 1, pct: 0.22, rough: 0.9, groove: 0.05 },
  alley_brick:     { mode: 'mortar', strength: 3.0, blur: 1, grain: 0.08, rough: 0.9, groove: 0.05 },
  cinder_block:    { mode: 'mortar', strength: 2.6, blur: 1, pct: 0.16, rough: 0.92, groove: 0.03 },
  green_room_wall: { mode: 'lum', strength: 0.6, blur: 2, rough: 0.75, groove: 0 },
  neon_beer:       { mode: 'mortar', strength: 1.6, blur: 1, pct: 0.18, flatBright: 0.75, rough: 0.5, groove: 0.3 },
  neon_guitar:     { mode: 'mortar', strength: 1.6, blur: 1, pct: 0.18, flatBright: 0.75, rough: 0.5, groove: 0.3 },
  tile_bathroom:   { mode: 'mortar', strength: 2.2, blur: 1, pct: 0.12, rough: 0.22, groove: 0.55 },
  floor_bathroom:  { mode: 'edges', strength: 1.2, blur: 1, rough: 0.3, groove: 0.5 },
  ceiling_tiles:   { mode: 'mortar', strength: 2.0, blur: 1, pct: 0.08, rough: 0.85, groove: 0.1 },
  checker_floor:   { mode: 'edges', strength: 1.6, blur: 0, rough: 0.35, groove: 0.4 },
  stage_boards:    { mode: 'mortar', strength: 2.2, blur: 1, pct: 0.10, grain: 0.35, rough: 0.55, groove: 0.3 },
  bar_wood:        { mode: 'mortar', strength: 2.0, blur: 1, pct: 0.10, grain: 0.35, rough: 0.42, groove: 0.35 },
  bar_top:         { mode: 'lum', strength: 0.8, blur: 2, rough: 0.22, groove: 0 },
  wood_door:       { mode: 'mortar', strength: 2.0, blur: 1, pct: 0.08, grain: 0.3, rough: 0.45, groove: 0.3 },
  front_doors:     { mode: 'mortar', strength: 2.0, blur: 1, pct: 0.12, rough: 0.4, groove: 0.3 },
  metal_door:      { mode: 'lum', strength: 1.4, blur: 1, rough: 0.45, groove: 0 },
  stall_metal:     { mode: 'lum', strength: 1.8, blur: 1, rough: 0.35, groove: 0 },
  dock_door:       { mode: 'lum', strength: 2.4, blur: 1, rough: 0.5, groove: 0 },
  lift_plate:      { mode: 'lum', strength: 2.2, blur: 1, rough: 0.45, groove: 0 },
  truss:           { mode: 'lum', strength: 2.4, blur: 1, rough: 0.45, groove: 0 },
  hazard_stripe:   { mode: 'flat', strength: 0.3, blur: 2, rough: 0.6, groove: 0 },
  amp_grille:      { mode: 'mortar', strength: 1.6, blur: 1, pct: 0.10, rough: 0.85, groove: 0.1 },
  acoustic_foam:   { mode: 'lum', strength: 3.2, blur: 2, rough: 0.97, groove: 0 },
  curtain_red:     { mode: 'lum', strength: 3.0, blur: 2, rough: 0.85, groove: 0 },
  stage_skirt:     { mode: 'lum', strength: 2.2, blur: 2, rough: 0.9, groove: 0 },
  carpet_sticky:   { mode: 'lum', strength: 0.7, blur: 2, rough: 0.95, groove: 0 },
  asphalt:         { mode: 'lum', strength: 1.0, blur: 2, rough: 0.9, groove: 0 },
  concrete:        { mode: 'lum', strength: 0.8, blur: 2, rough: 0.85, groove: 0 },
  ceiling_black:   { mode: 'lum', strength: 1.2, blur: 1, rough: 0.85, groove: 0 },
  poster_wall:     { mode: 'flat', strength: 0.35, blur: 2, rough: 0.6, groove: 0 },
  bar_mirror:      { mode: 'flat', strength: 0.0, blur: 0, rough: 0.05, groove: 0 },
  glass_window:    { mode: 'flat', strength: 0.0, blur: 0, rough: 0.05, groove: 0 },
  sky_night:       { mode: 'flat', strength: 0.0, blur: 0, rough: 1.0, groove: 0 },
};
const DEFAULT = { mode: 'lum', strength: 0.8, blur: 2, rough: 0.8, groove: 0 };

function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }
function loadProtect() { try { return JSON.parse(fs.readFileSync(PROTECT, 'utf8')); } catch (e) { return {}; } }
function saveProtect(p) {
  const keys = Object.keys(p).sort();
  fs.writeFileSync(PROTECT, '{' + keys.map(k => JSON.stringify(k) + ':' + JSON.stringify(p[k])).join(',\n') + '}\n');
}

let S = 256;        // current working size; rules are written for 64 px textures and scale with KS = S / 64
let KS = 4;
const wrap = i => ((i % S) + S) % S;
function at(a, x, y) { return a[wrap(y) * S + wrap(x)]; }

function blur(h, passes) {
  for (let p = 0; p < passes; p++) {
    const o = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += at(h, x + dx, y + dy) * (dx || dy ? (dx && dy ? 1 : 2) : 4);
      o[y * S + x] = s / 16;
    }
    h = o;
  }
  return h;
}
function morph(h, r, fn) {
  const o = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let m = h[y * S + x];
    for (let d = -r; d <= r; d++) { m = fn(m, at(h, x + d, y)); }
    o[y * S + x] = m;
  }
  const o2 = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let m = o[y * S + x];
    for (let d = -r; d <= r; d++) { m = fn(m, at(o, x, y + d)); }
    o2[y * S + x] = m;
  }
  return o2;
}
const dilate = (h, r) => morph(h, r, Math.max), erode = (h, r) => morph(h, r, Math.min);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// height map in 0..1 from the colour image, per rule
function heightMap(png, rule) {
  const lum = new Float32Array(S * S), alpha = new Float32Array(S * S);
  const W = png.width, H = png.height;
  const L = (px, py) => { const i = ((((py % H) + H) % H) * W + (((px % W) + W) % W)) * 4;
    return [0.3 * png.data[i] / 255 + 0.55 * png.data[i + 1] / 255 + 0.15 * png.data[i + 2] / 255, png.data[i + 3] / 255]; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // bilinear, wrapped (a 64 px texture upscaled to 256 gets smooth slopes instead of stair steps)
    const fx = (x + 0.5) * W / S - 0.5, fy = (y + 0.5) * H / S - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const a = L(x0, y0), b = L(x0 + 1, y0), c = L(x0, y0 + 1), d = L(x0 + 1, y0 + 1);
    for (let k = 0; k < 2; k++) {
      const v = (a[k] * (1 - tx) + b[k] * tx) * (1 - ty) + (c[k] * (1 - tx) + d[k] * tx) * ty;
      (k ? alpha : lum)[y * S + x] = v;
    }
  }
  const sorted = Array.from(lum).sort((a, b) => a - b);
  const pct = p => sorted[Math.min(S * S - 1, Math.floor(p * S * S))];
  const lo = pct(0.02), hi = pct(0.98), span = Math.max(1e-3, hi - lo);
  const norm = Float32Array.from(lum, v => Math.min(1, Math.max(0, (v - lo) / span)));
  let h;
  if (rule.mode === 'mortar') {
    // thin dark lines (mortar, grout, board gaps) sink: black top-hat = closing(lum) - lum, which finds dark lines up
    // to ~2*r px wide but ignores big dark patches (grime); faces keep a little of their own brightness as grain
    const r = Math.round((rule.r || 2) * KS);
    const closing = erode(dilate(norm, r), r);
    const g = rule.grain == null ? 0.2 : rule.grain;
    const k = rule.depth || 4;
    h = Float32Array.from(norm, (v, i) => (1 - Math.min(1, Math.max(0, closing[i] - v - 0.03) * k)) * (1 - g) + v * g);
  } else if (rule.mode === 'edges') {
    // grout only where the colour changes sharply (between squares), faces flat
    const b = blur(norm, KS);
    h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const gx = at(b, x + KS, y) - at(b, x - KS, y), gy = at(b, x, y + KS) - at(b, x, y - KS);
      h[y * S + x] = 1 - Math.min(1, Math.hypot(gx, gy) * 2.2);
    }
  } else {
    h = norm;
  }
  if (rule.flatBright) {
    // bright glowing parts (neon tubes) and everything on them: keep flat-ish at mid height
    for (let i = 0; i < S * S; i++) if (norm[i] > rule.flatBright) h[i] = 0.8;
  }
  // fully transparent texels (glass) have no relief
  for (let i = 0; i < S * S; i++) if (alpha[i] < 0.5) h[i] = 0.5;
  return { h: blur(h, Math.round(rule.blur * KS)), norm };
}

function normalMap(h, strength) {
  const out = new PNG({ width: S, height: S });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // Sobel, wrapped so the map tiles; image y grows down, tangent v grows up
    const dx = (at(h, x + 1, y - 1) + 2 * at(h, x + 1, y) + at(h, x + 1, y + 1)) - (at(h, x - 1, y - 1) + 2 * at(h, x - 1, y) + at(h, x - 1, y + 1));
    const dyImg = (at(h, x - 1, y + 1) + 2 * at(h, x, y + 1) + at(h, x + 1, y + 1)) - (at(h, x - 1, y - 1) + 2 * at(h, x, y - 1) + at(h, x + 1, y - 1));
    let nx = -dx * strength / 8, ny = dyImg * strength / 8, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4;
    out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
    out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out.data[i + 3] = 255;
  }
  return out;
}

function upsample(a, n) {
  // bilinear, wrapped, from n x n to S x S
  if (n === S) return a;
  const o = new Float32Array(S * S);
  const g = (x, y) => a[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = (x + 0.5) * n / S - 0.5, fy = (y + 0.5) * n / S - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    o[y * S + x] = (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
  }
  return o;
}

function roughMap(hm, rule) {
  const out = new PNG({ width: S, height: S });
  const base = rule.rough == null ? 0.8 : rule.rough, groove = rule.groove || 0;
  for (let i = 0; i < S * S; i++) {
    // recesses collect dirt (rougher); darker grime is a little rougher, bright worn spots a little smoother
    const r = Math.min(1, Math.max(0.02, base + groove * (1 - hm.h[i]) + (0.5 - hm.norm[i]) * 0.12 * (base > 0.1 ? 1 : 0)));
    const v = Math.round(r * 255);
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

function main(argv) {
  const want = argv.filter(a => !a.startsWith('-'));
  const names = fs.readdirSync(DIR).filter(f => /\.png$/i.test(f) && !/_[nr]\.png$/i.test(f)).map(f => f.replace(/\.png$/i, ''))
    .filter(n => !want.length || want.includes(n)).sort();
  const prot = loadProtect();
  let wrote = 0, kept = 0;
  for (const name of names) {
    const rule = RULES[name] || DEFAULT;
    if (!RULES[name]) console.log('  ' + name + ': no rule, using default');
    const png = PNG.sync.read(fs.readFileSync(path.join(DIR, name + '.png')));
    // height is worked out at the colour texture's own resolution (so its texel-sized detail and dithering are
    // smoothed at the right scale), then upsampled to the output size (at least 256)
    const OUT = Math.max(256, png.width);
    let hm = null;
    const height = () => {
      S = png.width; KS = S / 64;
      const src = heightMap(png, rule), n = S;
      S = OUT; KS = OUT / 64;
      return { h: upsample(src.h, n), norm: upsample(src.norm, n) };
    };
    for (const [suffix, make] of [['_n', () => normalMap(hm.h, rule.strength * KS)], ['_r', () => roughMap(hm, rule)]]) {
      const dst = path.join(DIR, name + suffix + '.png');
      const key = 'textures/' + name + suffix + '.png';
      if (!argv.includes('--force') && fs.existsSync(dst) && prot[key] !== sha1(fs.readFileSync(dst))) { kept++; console.log('  keep ' + key + ' (changed by hand)'); continue; }
      hm = hm || height();
      const buf = PNG.sync.write(make(), { colorType: suffix === '_r' ? 0 : 2 });
      fs.writeFileSync(dst, buf);
      prot[key] = sha1(buf);
      wrote++;
    }
  }
  saveProtect(prot);
  console.log('texture normal/roughness maps: ' + wrote + ' written' + (kept ? ', ' + kept + ' kept' : ''));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { RULES, heightMap, normalMap, roughMap };
