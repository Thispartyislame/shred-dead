// Writes a tangent-space normal map art/textures/<name>_n.png and a roughness map <name>_r.png for every texture
// art/textures/<name>.png (C6).
//   node tools/texture-normals.js            (all textures; keeps any _n/_r.png you changed by hand)
//   node tools/texture-normals.js brick_black stage_boards
//   node tools/texture-normals.js --force    (also overwrite maps that differ from what this tool wrote)
//   node tools/texture-normals.js --audit    (print steep-slope % and high-frequency energy per map, write nothing)
// Maps have the colour texture's size (at least 256). Normal: RGB = n * 0.5 + 0.5, x along u (image right), y along
// v (image UP), z out of the surface. Roughness: grey, 0 = mirror, 255 = fully rough.
//
// How. The colour textures are rendered from Blender scenes (blender/textures.py) whose shapes are known, so relief
// comes from STRUCTURE, never from the brightness of grime (grime clouds turned into height look like crumpled
// paper). Height = structure (0 in a joint/groove, 1 on the face, with a narrow bevel) + a small `detail` from the
// fine luminance only (high-passed, capped to a gentle slope so it cannot sparkle or alias at distance).
// Structure per rule (`layout`):
//   bricks [rows, cols]  running-bond brick courses (the joints' exact phase is found in the image; works whether
//                        the mortar is darker or lighter than the bricks)
//   grid n               n x n tiles with grout
//   hlines n / vlines n  n board seams per unit, horizontal / vertical
//   lines                thin lines found in the image (<= ~5 px wide, darker OR lighter than around them): panel
//                        seams, mortar behind signs; wide shapes (letters, stars, stripes) stay flat;
//                        `darkLines` only takes darker lines (neon tubes in front of brick are not grooves)
//   soft                 the low-passed brightness is the height (curtain folds, foam wedges): intentional, smooth
//   flat                 no structure (glass, mirror, sky, paint)
// `depth` = joint depth in pixels, `bevel` = bevel width in pixels, `detail` = fine detail depth in pixels.
// Roughness: `rough` on faces, + `groove` in joints (dirt), slight variation from brightness.
// Your own maps are protected: art/.placeholders-view.json remembers what this tool wrote; a file that differs is kept.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'art', 'textures');
const PROTECT = path.join(ROOT, 'art', '.placeholders-view.json');

const RULES = {
  brick_black:     { layout: { bricks: [8, 4] }, depth: 2.5, bevel: 1.5, detail: 0.8, rough: 0.9, groove: 0.05 },
  alley_brick:     { layout: { bricks: [8, 4] }, depth: 2.5, bevel: 1.5, detail: 0.8, rough: 0.9, groove: 0.05 },
  cinder_block:    { layout: { bricks: [4, 2] }, depth: 2.5, bevel: 2, detail: 0.6, rough: 0.92, groove: 0.03 },
  poster_wall:     { layout: 'lines', darkLines: true, depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.62, groove: 0.2 },
  neon_beer:       { layout: 'lines', darkLines: true, depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.6, groove: 0.25 },
  neon_guitar:     { layout: 'lines', darkLines: true, depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.6, groove: 0.25 },
  tile_bathroom:   { layout: { grid: 8 }, depth: 1.0, bevel: 1.5, detail: 0.0, rough: 0.45, groove: 0.4 },
  floor_bathroom:  { layout: { grid: 6 }, depth: 1.0, bevel: 1.5, detail: 0.1, rough: 0.45, groove: 0.4 },
  ceiling_tiles:   { layout: { grid: 2 }, depth: 2.5, bevel: 2, detail: 0.15, rough: 0.92, groove: 0.0 },
  checker_floor:   { layout: 'flat', detail: 0.15, rough: 0.4, groove: 0 },
  stage_boards:    { layout: { hlines: 5 }, depth: 1.5, bevel: 1.5, detail: 0.3, rough: 0.6, groove: 0.25 },
  bar_wood:        { layout: { vlines: 4 }, depth: 1.5, bevel: 1.5, detail: 0.3, rough: 0.45, groove: 0.3 },
  bar_top:         { layout: 'flat', detail: 0.1, rough: 0.25, groove: 0 },
  wood_door:       { layout: 'lines', depth: 1.5, bevel: 2, detail: 0.25, rough: 0.5, groove: 0.25 },
  front_doors:     { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.45, groove: 0.25 },
  metal_door:      { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.48, groove: 0.1 },
  stall_metal:     { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.1, rough: 0.4, groove: 0.1 },
  dock_door:       { layout: 'lines', depth: 2, bevel: 2, detail: 0.2, rough: 0.55, groove: 0.1 },
  lift_plate:      { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.3, rough: 0.5, groove: 0.1 },
  truss:           { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.5, groove: 0.1 },
  hazard_stripe:   { layout: 'flat', detail: 0.15, rough: 0.6, groove: 0 },
  amp_grille:      { layout: 'lines', depth: 1, bevel: 1.5, detail: 0.15, rough: 0.88, groove: 0.05 },
  acoustic_foam:   { layout: 'soft', depth: 5, blur: 6, detail: 0.2, rough: 0.97, groove: 0 },
  curtain_red:     { layout: 'soft', depth: 6, blur: 6, detail: 0.0, rough: 0.85, groove: 0 },
  stage_skirt:     { layout: 'soft', depth: 1.5, blur: 3, detail: 0.0, rough: 0.92, groove: 0 },
  carpet_sticky:   { layout: 'flat', detail: 0.3, rough: 0.96, groove: 0 },
  asphalt:         { layout: 'flat', detail: 0.4, rough: 0.92, groove: 0 },
  concrete:        { layout: 'flat', detail: 0.3, rough: 0.86, groove: 0 },
  ceiling_black:   { layout: 'flat', detail: 0.15, rough: 0.9, groove: 0 },
  green_room_wall: { layout: 'flat', detail: 0.15, rough: 0.78, groove: 0 },
  bar_mirror:      { layout: 'flat', detail: 0, rough: 0.05, groove: 0 },
  glass_window:    { layout: 'flat', detail: 0, rough: 0.05, groove: 0 },
  sky_night:       { layout: 'flat', detail: 0, rough: 1.0, groove: 0 },
};
const DEFAULT = { layout: 'lines', depth: 1.5, bevel: 1.5, detail: 0.2, rough: 0.8, groove: 0.1 };
const DETAIL_MAX = 0.18;   // fine detail never tilts the normal more than ~10 degrees (no sparkle, no aliasing)
const SLOPE_MAX = 0.9;     // joints/bevels at most ~42 degrees

function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }
function loadProtect() { try { return JSON.parse(fs.readFileSync(PROTECT, 'utf8')); } catch (e) { return {}; } }
function saveProtect(p) {
  const keys = Object.keys(p).sort();
  fs.writeFileSync(PROTECT, '{' + keys.map(k => JSON.stringify(k) + ':' + JSON.stringify(p[k])).join(',\n') + '}\n');
}

// ---------------------------------------------------------------- image helpers (square, wrapped: maps tile)
let S = 256;
const wrap = i => ((i % S) + S) % S;
const at = (a, x, y) => a[wrap(y) * S + wrap(x)];
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function boxBlur(a, r) {
  if (r <= 0) return a;
  let o = a;
  for (const horiz of [true, false]) {
    const n = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += horiz ? at(o, x + d, y) : at(o, x, y + d);
      n[y * S + x] = s / (2 * r + 1);
    }
    o = n;
  }
  return o;
}
const blur = (a, r) => boxBlur(boxBlur(a, Math.ceil(r / 2)), Math.floor(r / 2)); // ~gaussian
function morph(a, r, fn) {
  let o = a;
  for (const horiz of [true, false]) {
    const n = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let m = o[y * S + x];
      for (let d = -r; d <= r; d++) m = fn(m, horiz ? at(o, x + d, y) : at(o, x, y + d));
      n[y * S + x] = m;
    }
    o = n;
  }
  return o;
}

function channels(png) {
  const ch = [0, 1, 2].map(() => new Float32Array(S * S)), lum = new Float32Array(S * S), alpha = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const x = i % S, y = (i / S) | 0;
    const j = ((Math.floor(y * png.height / S)) * png.width + Math.floor(x * png.width / S)) * 4;
    for (let k = 0; k < 3; k++) ch[k][i] = png.data[j + k] / 255;
    lum[i] = 0.3 * ch[0][i] + 0.55 * ch[1][i] + 0.15 * ch[2][i];
    alpha[i] = png.data[j + 3] / 255;
  }
  return { ch, lum, alpha };
}

// "lineness": how much a pixel belongs to a thin line (<= ~2r+1 px) that is darker or lighter than its surroundings,
// in any colour channel. Wide areas (letters, stripes, grime clouds) score ~0.
function lineness(ch, r, darkOnly) {
  const out = new Float32Array(S * S);
  for (const c of ch) {
    const close = morph(morph(c, r, Math.max), r, Math.min);
    const open = darkOnly ? null : morph(morph(c, r, Math.min), r, Math.max);
    for (let i = 0; i < S * S; i++) out[i] = Math.max(out[i], close[i] - c[i], open ? c[i] - open[i] : 0);
  }
  return out;
}

// best phase of a periodic set of lines: profile p (length S) of lineness, period P (float) -> offset in [0, P)
function phase(p, P) {
  let best = 0, bs = -1;
  for (let o = 0; o < P; o += 0.5) {
    let s = 0;
    for (let k = 0; k * P < S; k++) { const x = Math.round(o + k * P); s += p[wrap(x)] + 0.5 * p[wrap(x - 1)] + 0.5 * p[wrap(x + 1)]; }
    if (s > bs) { bs = s; best = o; }
  }
  return best;
}
// distance (px) from x to the nearest line of the set { o + k * P }
const lineDist = (x, o, P) => { const t = ((x - o) % P + P) % P; return Math.min(t, P - t); };

// ---------------------------------------------------------------- height
function structure(rule, img) {
  const L = rule.layout, h = new Float32Array(S * S).fill(1);
  if (L === 'flat' || !L) return h;
  if (L === 'soft') {
    const b = blur(img.lum, rule.blur || 6);
    let lo = 1, hi = 0; for (const v of b) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < S * S; i++) h[i] = (b[i] - lo) / Math.max(1e-3, hi - lo);
    return h;
  }
  const line = lineness(img.ch, 2, !!rule.darkLines);
  const halfJoint = 1.0, bevel = rule.bevel || 1.5;
  const profile = d => smooth(halfJoint, halfJoint + bevel, d);   // 0 in the joint, 1 on the face
  if (L === 'lines') {
    // threshold relative to this texture: lines must stand out clearly from the grime
    const sorted = Float32Array.from(line).sort();
    const t = Math.max(0.04, sorted[Math.floor(S * S * 0.97)] * 0.5);
    const m = blur(Float32Array.from(line, v => smooth(t * 0.6, t * 1.4, v)), 1);
    for (let i = 0; i < S * S; i++) h[i] = 1 - m[i];
    return h;
  }
  const colProfile = (y0, y1) => { const p = new Float32Array(S); for (let y = Math.floor(y0); y < y1; y++) for (let x = 0; x < S; x++) p[x] += at(line, x, y); return p; };
  const rowProfile = () => { const p = new Float32Array(S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) p[y] += line[y * S + x]; return p; };
  if (L.bricks) {
    const [rows, cols] = L.bricks, P = S / rows, Q = S / cols;
    const oy = phase(rowProfile(), P);
    for (let r = 0; r < rows; r++) {
      const y0 = oy + r * P;
      const ox = phase(colProfile(y0 + 3, y0 + P - 3), Q);   // each course finds its own joints (running bond)
      for (let y = Math.floor(y0); y < Math.floor(y0 + P); y++) for (let x = 0; x < S; x++) {
        const d = Math.min(lineDist(y + 0.5, oy, P), lineDist(x + 0.5, ox, Q));
        h[wrap(y) * S + x] = profile(d);
      }
    }
  } else if (L.grid) {
    const P = S / L.grid;
    const oy = phase(rowProfile(), P), ox = phase(colProfile(0, S), P);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = profile(Math.min(lineDist(y + 0.5, oy, P), lineDist(x + 0.5, ox, P)));
  } else if (L.hlines) {
    const P = S / L.hlines, oy = phase(rowProfile(), P);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = profile(lineDist(y + 0.5, oy, P));
  } else if (L.vlines) {
    const P = S / L.vlines, ox = phase(colProfile(0, S), P);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = profile(lineDist(x + 0.5, ox, P));
  }
  return h;
}

function heightMap(png, rule) {
  S = Math.max(256, png.width);
  const img = channels(png);
  const hs = structure(rule, img);
  // fine detail: luminance minus its local mean (no large grime clouds), slightly smoothed, only on faces
  const hp = blur(img.lum, 1), lp = blur(img.lum, 8);
  const hd = Float32Array.from(hp, (v, i) => (v - lp[i]) * hs[i] * (img.alpha[i] < 0.5 ? 0 : 1));
  return { hs, hd, lum: img.lum, alpha: img.alpha };
}

// ---------------------------------------------------------------- maps
function slopes(h, depth, cap) {
  const gx = new Float32Array(S * S), gy = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // central differences, wrapped; image y grows down, tangent v grows up
    let sx = -(at(h, x + 1, y) - at(h, x - 1, y)) / 2 * depth, sy = (at(h, x, y + 1) - at(h, x, y - 1)) / 2 * depth;
    const m = Math.hypot(sx, sy);
    if (m > 1e-6) { const k = cap * Math.tanh(m / cap) / m; sx *= k; sy *= k; }   // soft cap
    gx[y * S + x] = sx; gy[y * S + x] = sy;
  }
  return [gx, gy];
}

function normalMap(hm, rule) {
  const out = new PNG({ width: S, height: S });
  const [ax, ay] = slopes(hm.hs, rule.depth || 0, SLOPE_MAX);
  // detail is given in px of depth for a full-range luminance step; scale up (luminance steps are small)
  const [bx, by] = slopes(hm.hd, (rule.detail || 0) * 8, DETAIL_MAX);
  for (let i = 0; i < S * S; i++) {
    let nx = ax[i] + bx[i], ny = ay[i] + by[i], nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    out.data[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    out.data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out.data[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

function roughMap(hm, rule) {
  const out = new PNG({ width: S, height: S });
  const base = rule.rough == null ? 0.8 : rule.rough, groove = rule.groove || 0;
  const lp = blur(hm.lum, 4);
  for (let i = 0; i < S * S; i++) {
    // joints collect dirt (rougher); darker grime is a little rougher (not on mirror-like surfaces)
    const r = clamp01(Math.max(0.02, base + groove * (1 - hm.hs[i]) + (0.35 - lp[i]) * 0.1 * (base > 0.1 ? 1 : 0)));
    const v = Math.round(r * 255);
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

// steep = normal tilted more than 30 degrees; hf = mean difference to the 3x3-blurred normal (sparkle risk)
function audit(png) {
  const W = png.width; let steep = 0, hf = 0;
  const g = (x, y, k) => png.data[(((y + W) % W) * W + ((x + W) % W)) * 4 + k] / 127.5 - 1;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const nx = g(x, y, 0), ny = g(x, y, 1);
    if (Math.hypot(nx, ny) > 0.5) steep++;
    let bx = 0, by = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { bx += g(x + dx, y + dy, 0); by += g(x + dx, y + dy, 1); }
    hf += Math.hypot(nx - bx / 9, ny - by / 9);
  }
  return { steep: 100 * steep / W / W, hf: hf / W / W };
}

function main(argv) {
  const want = argv.filter(a => !a.startsWith('-'));
  const names = fs.readdirSync(DIR).filter(f => /\.png$/i.test(f) && !/_[nr]\.png$/i.test(f)).map(f => f.replace(/\.png$/i, ''))
    .filter(n => !want.length || want.includes(n)).sort();
  if (argv.includes('--audit')) {
    for (const name of names) {
      const f = path.join(DIR, name + '_n.png');
      if (!fs.existsSync(f)) { console.log(name.padEnd(16) + ' no _n.png'); continue; }
      const a = audit(PNG.sync.read(fs.readFileSync(f)));
      console.log(name.padEnd(16) + ` steep ${a.steep.toFixed(1).padStart(5)}%  hf ${a.hf.toFixed(3)}`);
    }
    return;
  }
  const prot = loadProtect();
  let wrote = 0, kept = 0;
  for (const name of names) {
    const rule = RULES[name] || DEFAULT;
    if (!RULES[name]) console.log('  ' + name + ': no rule, using default');
    const png = PNG.sync.read(fs.readFileSync(path.join(DIR, name + '.png')));
    let hm = null;
    for (const [suffix, make] of [['_n', () => normalMap(hm, rule)], ['_r', () => roughMap(hm, rule)]]) {
      const dst = path.join(DIR, name + suffix + '.png');
      const key = 'textures/' + name + suffix + '.png';
      if (!argv.includes('--force') && fs.existsSync(dst) && prot[key] !== sha1(fs.readFileSync(dst))) { kept++; console.log('  keep ' + key + ' (changed by hand)'); continue; }
      hm = hm || heightMap(png, rule);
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
module.exports = { RULES, heightMap, normalMap, roughMap, audit };
