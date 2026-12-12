// Tiny pixel-art canvas for the placeholder art generators (Node only).
// Pixels are either fully opaque or fully transparent (the engine alpha-tests sprites).
'use strict';
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

// ---- palette: every placeholder uses these ramps (5 shades, dark -> light) ----
const RAMPS = {
  ink:    ['#140c1c', '#140c1c', '#140c1c', '#140c1c', '#140c1c'],
  purple: ['#1f1530', '#2e1f45', '#45305f', '#634a80', '#8a70a8'],
  grey:   ['#141418', '#22222a', '#34343e', '#4a4a56', '#66667a'],
  brick:  ['#2a1212', '#4a1c1a', '#6e2b24', '#93402f', '#b8603f'],
  wood:   ['#2a170c', '#4a2a14', '#6e4220', '#94602e', '#ba8445'],
  skin:   ['#5a2e22', '#8a4a32', '#c07a52', '#e0a678', '#f4cfa0'],
  zombie: ['#1c2a14', '#2e4420', '#4a6a2c', '#6e9038', '#9cb85a'],
  ghoul:  ['#141c38', '#1f2e5a', '#2e4a84', '#4a72b0', '#7aa2d8'],
  pink:   ['#3a0f2a', '#6a1848', '#a0286a', '#d84a96', '#ff88c8'],
  gold:   ['#4a3008', '#7a5410', '#b08418', '#e0b830', '#fff070'],
  fire:   ['#4a1406', '#8a2a08', '#d0500c', '#ff8a1e', '#ffc850'],
  cyan:   ['#0a2a3a', '#0e4a60', '#1a7a94', '#3ab8d0', '#90f0ff'],
  lime:   ['#0a3014', '#145a20', '#22902e', '#4ad04a', '#a0ff90'],
  bone:   ['#6a6070', '#8a8494', '#b0aab8', '#d8d4dc', '#ffffff'],
  denim:  ['#141e30', '#1e2e4a', '#2e4670', '#48669a', '#7090c0'],
  red:    ['#3a0c10', '#681418', '#9a2020', '#c83a30', '#e86a50'],
  metal:  ['#202428', '#383e46', '#565e68', '#7c8692', '#aab4c0'],
  leather:['#24140e', '#3e2216', '#5e3620', '#82502e', '#a8703e'],
  lilac:  ['#3a2848', '#5a4070', '#7e6298', '#a68cc0', '#d0bce4'],
  teal:   ['#0c2624', '#16403a', '#24605a', '#3a8a80', '#66b8a8']
};
function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
const RGB = {};
for (const k in RAMPS) RGB[k] = RAMPS[k].map(hex);
// P('wood', 2) -> [r,g,b]; level is clamped to 0..4
function P(ramp, lv) { const r = RGB[ramp]; if (!r) throw new Error('no ramp ' + ramp); return r[Math.max(0, Math.min(4, Math.round(lv)))]; }
const INK = hex('#140c1c');

// ---- deterministic RNG (per asset) ----
function rng(seed) {
  let s = (typeof seed === 'string') ? [...seed].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7) : seed | 0;
  return function () {
    s = (s + 0x6D2B79F5) | 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// smooth value noise (tileable over period p)
function noise2(seed, p) {
  const r = rng(seed); const g = []; for (let i = 0; i < p * p; i++) g.push(r());
  const at = (x, y) => g[((y % p + p) % p) * p + ((x % p + p) % p)];
  return function (x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}
// 4x4 ordered dither threshold in [0,1)
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function dith(x, y) { return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16; }

class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); this.wrap = false; }
  idx(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (this.wrap) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; }
    else if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return (y * this.w + x) * 4;
  }
  set(x, y, c) { const i = this.idx(x, y); if (i < 0 || !c) return; this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = c.length > 3 ? c[3] : 255; }
  get(x, y) { const i = this.idx(x, y); if (i < 0) return null; return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]]; }
  alpha(x, y) { const i = this.idx(x, y); return i < 0 ? 0 : this.d[i + 3]; }
  clear(x, y) { const i = this.idx(x, y); if (i >= 0) this.d[i + 3] = 0; }
  fill(c) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, c); return this; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, typeof c === 'function' ? c(x + i, y + j, i, j) : c); }
  hline(x0, x1, y, c) { for (let x = x0; x <= x1; x++) this.set(x, y, c); }
  vline(x, y0, y1, c) { for (let y = y0; y <= y1; y++) this.set(x, y, c); }
  line(x0, y0, x1, y1, c, th) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      if (th && th > 1) this.disc(x, y, th / 2, c); else this.set(Math.round(x), Math.round(y), c);
    }
  }
  disc(cx, cy, r, c) { this.ellipse(cx, cy, r, r, c); }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry, d = dx * dx + dy * dy;
        if (d <= 1) this.set(x, y, typeof c === 'function' ? c(x, y, dx, dy, d) : c);
      }
  }
  // shaded ball: light from the top-left
  ball(cx, cy, rx, ry, ramp, lv) {
    this.ellipse(cx, cy, rx, ry, (x, y, dx, dy, d) => P(ramp, lv + shadeOf(dx, dy, x, y)));
  }
  poly(pts, c) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const yc = y + 0.5; const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) this.set(x, y, typeof c === 'function' ? c(x, y) : c);
    }
  }
  // outline every transparent pixel touching an opaque one (4-neighbour)
  outline(c, diag) {
    c = c || INK; const add = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.alpha(x, y)) continue;
      const n = this.alpha(x - 1, y) || this.alpha(x + 1, y) || this.alpha(x, y - 1) || this.alpha(x, y + 1) ||
        (diag && (this.alpha(x - 1, y - 1) || this.alpha(x + 1, y - 1) || this.alpha(x - 1, y + 1) || this.alpha(x + 1, y + 1)));
      if (n) add.push([x, y]);
    }
    for (const [x, y] of add) this.set(x, y, c);
    return this;
  }
  // draw src onto this; opts: flipX, flipY, only opaque pixels
  blit(src, dx, dy, o) {
    o = o || {};
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const sx = o.flipX ? src.w - 1 - x : x, sy = o.flipY ? src.h - 1 - y : y;
      const c = src.get(sx, sy); if (c && c[3] > 0) this.set(dx + x, dy + y, o.tint ? o.tint(c) : c);
    }
  }
  // affine blit: place src so that its point (ax,ay) lands at (px,py), rotated by rot (rad), scaled by sx,sy
  blitT(src, ax, ay, px, py, rot, sx, sy) {
    sy = sy == null ? sx : sy;
    const c = Math.cos(rot), s = Math.sin(rot);
    const corners = [[0, 0], [src.w, 0], [0, src.h], [src.w, src.h]].map(([x, y]) => {
      const lx = (x - ax) * sx, ly = (y - ay) * sy; return [px + lx * c - ly * s, py + lx * s + ly * c];
    });
    const x0 = Math.floor(Math.min(...corners.map(p => p[0]))), x1 = Math.ceil(Math.max(...corners.map(p => p[0])));
    const y0 = Math.floor(Math.min(...corners.map(p => p[1]))), y1 = Math.ceil(Math.max(...corners.map(p => p[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const qx = x + 0.5 - px, qy = y + 0.5 - py;
      const lx = (qx * c + qy * s) / sx + ax, ly = (-qx * s + qy * c) / sy + ay;
      if (lx < 0 || ly < 0 || lx >= src.w || ly >= src.h) continue;
      const col = src.get(Math.floor(lx), Math.floor(ly)); if (col && col[3]) this.set(x, y, col);
    }
  }
  clone() { const p = new Pix(this.w, this.h); p.d.set(this.d); return p; }
  png() { const png = new PNG({ width: this.w, height: this.h }); png.data = Buffer.from(this.d.buffer.slice(0)); return PNG.sync.write(png); }
  static load(file) { const png = PNG.sync.read(fs.readFileSync(file)); const p = new Pix(png.width, png.height); p.d.set(png.data); return p; }
}

// shading offset for a pixel on a round surface (normal dx,dy in [-1,1]); light from the top-left
function shadeOf(dx, dy, x, y) {
  const d = Math.sqrt(dx * dx + dy * dy);
  const l = -(dx * 0.6 + dy * 0.8);
  let s = 0;
  if (l > 0.55) s = 1; else if (l > 0.3 && dith(x | 0, y | 0) < 0.5) s = 1;
  if (l < -0.25) s = -1;
  if (d > 0.82 && l < 0.1) s -= 1;
  return s;
}

// ---- tiny 3x5 pixel font for labels ----
const FONT = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111',
  '9': '111101111001110', '!': '010010010000010', '?': '110001010000010', '.': '000000000000010', '-': '000000111000000',
  '+': '000010111010000', ' ': '000000000000000', '&': '010101010101011', "'": '010010000000000', '*': '101010101000000'
};
function text(pix, str, x, y, c, scale) {
  scale = scale || 1; let cx = x;
  for (const ch of str.toUpperCase()) {
    const g = FONT[ch] || FONT['?'];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') pix.rect(cx + i * scale, y + j * scale, scale, scale, c);
    cx += 4 * scale;
  }
  return cx - x;
}
function textWidth(str, scale) { return str.length * 4 * (scale || 1) - (scale || 1); }

// ---- writing generated placeholders without clobbering hand-drawn art ----
// art/.placeholders.json records the hash of every generated file. A file is (re)written only if it is
// missing or still byte-identical to what the generator last wrote; anything else is Steve's art and is kept.
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');
const ART = path.join(ROOT, 'art');
const RECORD = path.join(ART, '.placeholders.json');
let record = null, written = new Set(), stats = { wrote: 0, same: 0, kept: 0 };
function loadRecord() { if (!record) { try { record = JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch (e) { record = {}; } } return record; }
function sha(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }
function save(rel, pix) {
  loadRecord(); rel = rel.replace(/\\/g, '/'); written.add(rel);
  const file = path.join(ART, rel); const buf = pix.png(); const h = sha(buf);
  if (fs.existsSync(file)) {
    const cur = sha(fs.readFileSync(file));
    if (cur === h) { record[rel] = h; stats.same++; return; }
    if (record[rel] !== cur) { stats.kept++; return; } // hand-made: keep it
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf); record[rel] = h; stats.wrote++;
}
// Sprites made in Blender: once art/blender/<name>.blend exists, blender/render.py owns art/sprites/<name>/ and the
// generators here leave that sprite alone (see blender/README.md).
function blenderOwns(name) { return fs.existsSync(path.join(ART, 'blender', name + '.blend')); }
// First-person instruments rendered into art/view/<weapon>/ replace the old art/hud/weapons placeholders.
function hasView() {
  const d = path.join(ART, 'view');
  return fs.existsSync(d) && fs.readdirSync(d).some(w => fs.existsSync(path.join(d, w)) && fs.statSync(path.join(d, w)).isDirectory() &&
    fs.readdirSync(path.join(d, w)).some(f => /\.png$/.test(f)));
}
// remove placeholders we generated earlier but no longer produce (only if untouched)
function finish(prefixes) {
  loadRecord(); let removed = 0; const dropped = new Set();
  for (const rel of Object.keys(record)) {
    if (written.has(rel)) continue;
    if (prefixes && !prefixes.some(p => rel.startsWith(p))) continue;
    const file = path.join(ART, rel);
    if (fs.existsSync(file) && sha(fs.readFileSync(file)) === record[rel]) { fs.unlinkSync(file); removed++; }
    delete record[rel]; dropped.add(rel);
  }
  // merge into the record on disk (blender/render.py may have recorded its files meanwhile): only the keys this run
  // wrote or removed change; same lock file as blender/lib/protect.py
  const lock = RECORD + '.lock', t0 = Date.now();
  let fd = null;
  while (fd === null) {
    try { fd = fs.openSync(lock, 'wx'); } catch (e) {
      if (Date.now() - t0 > 30000) { try { fs.unlinkSync(lock); } catch (e2) { /* gone */ } }
      const until = Date.now() + 50; while (Date.now() < until) { /* wait */ }
    }
  }
  try {
    let disk = {}; try { disk = JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch (e) { disk = {}; }
    for (const k of dropped) delete disk[k];
    for (const k of written) if (record[k]) disk[k] = record[k];
    const sorted = {}; Object.keys(disk).sort().forEach(k => sorted[k] = disk[k]);
    fs.writeFileSync(RECORD, JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"') + '\n');
  } finally { fs.closeSync(fd); try { fs.unlinkSync(lock); } catch (e) { /* gone */ } }
  return Object.assign({ removed }, stats);
}

module.exports = { blenderOwns, hasView, Pix, RAMPS, RGB, P, INK, hex, rng, noise2, dith, shadeOf, text, textWidth, save, finish, ROOT, ART };
