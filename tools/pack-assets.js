// Packs art/ and audio/ into the game's asset files (SD.ASSETS, contracts C6 and C10), as data URLs:
//   js/gen/assets.js       PC (index.html): full quality, budget ~384 MB GPU / ~60 MB download
//   js/gen/assets-lite.js  mobile (mobile.html): every atlas page at half resolution, budget ~128 MB GPU / ~20 MB
//   node tools/pack-assets.js
// Picks up every PNG by its path, so new or replaced art needs no code changes:
//   art/textures/<name>.png (+ _n.png normal, _r.png roughness)  -> textures (256x256 layers; other sizes are resized)
//   art/sprites/<thing>/<anim>_<angle>_<frame>.png (+ _n, _r)    -> sprites.regions (pages + normal + rough pages)
//   art/view/<weapon>/<state>_<frame>.png (+ _n, _r), frames.json -> view.regions (with sx, sy)
//   art/hud/<dir>/<name>.png                                      -> hud.regions (hud/weapons/ left out once art/view exists)
//   audio/<name>.(wav|ogg|mp3)                                    -> sounds[name]
// Missing maps: a sprite/view frame without _n is flat (facing the camera), without _r is 0.8 rough; a texture without
// _n gets one derived from its brightness, without _r 0.8. A map whose shape differs from its colour PNG is masked to
// the colour's shape (flat/0.8 where it has nothing) with a warning. Identical frames are stored once.
// Colour is straight alpha (soft edges kept). Pages are WebP (sharp): colour lossy q90 with exact alpha, normals
// lossless, roughness lossy; PNG if sharp is missing. Atlas pages are at most 2048x2048 and all pages of one atlas
// share one size (TEXTURE_2D_ARRAY): `ref` [w, h] is that size in region pixels; frames have a 16 px gutter. Regions are identical in both
// packs (PC pixels): the lite pages are exactly half of ref (frames sit on even pixels with even sizes), so UVs
// are region / ref in both, and sprite sizes in the world do not change.
// Sprite frames are cropped (empty rows from the top, empty columns equally from both sides: the feet stay at the
// bottom centre); `centered` sprites (projectiles, fx) are not cropped; view frames are cropped on all sides and
// sx/sy moved to match (negative values pass through). Your PNGs in art/ are never modified.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { PNG } = require('pngjs');
let sharp = null;
try { sharp = require('sharp'); } catch (e) { /* PNG fallback */ }

const ROOT = path.resolve(__dirname, '..');
const ART = path.join(ROOT, 'art');
const OUT = path.join(ROOT, 'js', 'gen', 'assets.js');
const OUT_LITE = path.join(ROOT, 'js', 'gen', 'assets-lite.js');
const MAX = 2048, PAD = 16, TEX = 256; // PAD: gutter between frames (mipmaps sample that far)
const FLAT = [128, 128, 255], ROUGH = [204, 204, 204];
const BUDGET = { pc: { gpu: 384, disk: 60 }, lite: { gpu: 128, disk: 20 } };
const MB = 1024 * 1024;

function readPng(file) {
  try { return PNG.sync.read(fs.readFileSync(file)); }
  catch (e) { throw new Error('cannot read ' + path.relative(ROOT, file) + ': ' + e.message); }
}
// colour PNGs (not *_n / *_r) under dir, each with its map files if present
function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, base, out);
    else if (/\.png$/i.test(f) && !/_[nr]\.png$/i.test(f)) {
      const n = p.replace(/\.png$/i, '_n.png'), r = p.replace(/\.png$/i, '_r.png');
      out.push({ file: p, nfile: fs.existsSync(n) ? n : null, rfile: fs.existsSync(r) ? r : null,
        key: path.relative(base, p).replace(/\\/g, '/').replace(/\.png$/i, '') });
    }
  }
  return out;
}
const warnings = [];
function warn(msg) { warnings.push(msg); console.warn('  warning: ' + msg); }
function blank(w, h, fill) {
  const p = new PNG({ width: w, height: h });
  if (fill) for (let i = 0; i < w * h; i++) { p.data[i * 4] = fill[0]; p.data[i * 4 + 1] = fill[1]; p.data[i * 4 + 2] = fill[2]; p.data[i * 4 + 3] = fill[3] == null ? 255 : fill[3]; }
  return p;
}

// ---- image encoding (kind: 'color' | 'normal' | 'rough') ----
async function encode(png, kind) {
  if (!sharp) return 'data:image/png;base64,' + PNG.sync.write(png, { colorType: 6 }).toString('base64');
  const img = sharp(png.data, { raw: { width: png.width, height: png.height, channels: 4 } });
  // normals lossless: near-lossless WebP nudges tiny soft-edge alpha values across 0, so the map no longer covers
  // exactly the colour's pixels (C6)
  const opt = kind === 'normal' ? { lossless: true, effort: 4 } :
    kind === 'rough' ? { quality: 80, alphaQuality: 100, effort: 4 } : { quality: 90, alphaQuality: 100, effort: 4, smartSubsample: true };
  return 'data:image/webp;base64,' + (await img.webp(opt).toBuffer()).toString('base64');
}
// half size, 2x2 area filter; colour weighted by alpha so soft edges stay clean
function half(png, kind) {
  const w = png.width >> 1, h = png.height >> 1, o = blank(w, h), s = png.data, d = o.data, W = png.width;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i0 = ((2 * y) * W + 2 * x) * 4, idx = [i0, i0 + 4, i0 + W * 4, i0 + W * 4 + 4];
    let a = 0; for (const i of idx) a += s[i + 3];
    const o4 = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      let v = 0, wsum = 0;
      for (const i of idx) { const wt = kind === 'color' ? s[i + 3] : (s[i + 3] ? 1 : 0); v += s[i + c] * wt; wsum += wt; }
      d[o4 + c] = wsum ? Math.round(v / wsum) : Math.round((s[idx[0] + c] + s[idx[1] + c] + s[idx[2] + c] + s[idx[3] + c]) / 4);
    }
    d[o4 + 3] = Math.round(a / 4);
  }
  return o;
}

// ---- textures: vertical strips (colour + normals + roughness) ----
function deriveNormal(src) { // tangent space from brightness: x along u, y up the image, z out
  const S = src.width, H = src.height, out = blank(S, H), k = 0.6 * S / 64;
  const lum = (x, y) => { x = (x + S) % S; y = (y + H) % H; const i = (y * S + x) * 4; return (src.data[i] * 0.3 + src.data[i + 1] * 0.59 + src.data[i + 2] * 0.11) / 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < S; x++) {
    const dx = (lum(x + 1, y) - lum(x - 1, y)) * k, dy = (lum(x, y - 1) - lum(x, y + 1)) * k;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    out.data[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); out.data[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255);
    out.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); out.data[i + 3] = 255;
  }
  return out;
}
function resizeTo(src, S, key) {
  if (src.width === S && src.height === S) return src;
  if (src.width !== 64 || src.height !== 64) warn(`texture ${key} is ${src.width}x${src.height}, resized to ${S}x${S}`);
  const p = blank(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const si = (Math.floor(y * src.height / S) * src.width + Math.floor(x * src.width / S)) * 4, di = (y * S + x) * 4;
    for (let k = 0; k < 4; k++) p.data[di + k] = src.data[si + k];
  }
  return p;
}
function packTextures() {
  const list = walk(path.join(ART, 'textures'), path.join(ART, 'textures'), []);
  const names = list.map(t => t.key);
  if (list.length > 256) throw new Error(`${list.length} textures; WebGL2 only guarantees 256 array layers`);
  if (list.length * TEX > 16383) warn(`texture strip is ${list.length * TEX} px tall; WebP stops at 16383 (split it or use PNG)`);
  const n = Math.max(1, list.length);
  const col = blank(TEX, TEX * n), nrm = blank(TEX, TEX * n), rgh = blank(TEX, TEX * n, ROUGH);
  let ownN = 0, ownR = 0;
  list.forEach((t, i) => {
    const src = resizeTo(readPng(t.file), TEX, t.key);
    const ns = t.nfile ? resizeTo(readPng(t.nfile), TEX, t.key + '_n') : deriveNormal(src);
    if (t.nfile) ownN++;
    PNG.bitblt(src, col, 0, 0, TEX, TEX, 0, i * TEX);
    PNG.bitblt(ns, nrm, 0, 0, TEX, TEX, 0, i * TEX);
    if (t.rfile) { ownR++; PNG.bitblt(resizeTo(readPng(t.rfile), TEX, t.key + '_r'), rgh, 0, 0, TEX, TEX, 0, i * TEX); }
  });
  return { names, col, nrm, rgh: ownR ? rgh : null, ownN, ownR, total: list.length };
}

// ---- frames: colour + normal + rough, cropped, deduplicated ----
function spriteDefs() {
  const sb = { window: { SD: { ASSETS: { sprites: { regions: {} } } } } }; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/world/sprites.js'), 'utf8'), sb);
  return sb.window.SD.SPRITES;
}
// a map masked to the colour's alpha (`fill` where the colour has pixels the map lacks)
function matchMap(col, map, key, fill, what) {
  const out = blank(col.width, col.height);
  if (map && (map.width !== col.width || map.height !== col.height)) { warn(`${key}_${what}.png is ${map.width}x${map.height}, its colour PNG ${col.width}x${col.height}; ignored`); map = null; }
  let diff = 0;
  for (let i = 0; i < col.width * col.height; i++) {
    const a = col.data[i * 4 + 3], has = map && map.data[i * 4 + 3];
    if (map && (a > 0) !== (has > 0)) diff++;
    for (let k = 0; k < 3; k++) out.data[i * 4 + k] = has ? map.data[i * 4 + k] : (a ? fill[k] : 0);
    out.data[i * 4 + 3] = a;
  }
  if (diff) warn(`${key}_${what}.png does not match the shape of ${key}.png (${diff} pixels differ; redrawn by hand?): masked to the colour. Re-render or delete it`);
  return out;
}
function bbox(png) {
  const W = png.width, H = png.height; let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (png.data[(y * W + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}
// box (x, y, w, h) of src; parts outside the source are transparent
function cut(png, x, y, w, h) {
  const o = blank(w, h), sx = Math.max(0, x), sy = Math.max(0, y), dx = sx - x, dy = sy - y;
  const cw = Math.min(w - dx, png.width - sx), ch = Math.min(h - dy, png.height - sy);
  if (cw > 0 && ch > 0) PNG.bitblt(png, o, sx, sy, cw, ch, dx, dy);
  return o;
}
// crop empty space from the top and symmetrically from the sides (bottom row and centre column kept); even sizes
function cropFeet(png) {
  const W = png.width, H = png.height, b = bbox(png);
  const top = b ? b.y0 : H - 1;
  let hw = 1;
  if (b) hw = Math.max(Math.abs(b.x0 - W / 2), Math.abs(b.x1 + 1 - W / 2));
  let w = Math.min(W + (W % 2), Math.ceil(hw) * 2 + 2);
  if ((W - w) % 2) w++;                              // keep the centre: crop the same from both sides
  let h = H - top; h += h % 2;                       // even height: one more empty row on top
  if (w % 2) w++;
  return { x: (W - w) / 2, y: H - h, w, h };
}
function cropAll(png) { // all four sides (view frames), even sizes (padding right/bottom)
  const b = bbox(png); if (!b) return { x: 0, y: 0, w: 2, h: 2 };
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
  return { x: b.x0, y: b.y0, w: w + (w % 2), h: h + (h % 2) };
}

function loadFrames(list, cropFn, label) {
  const uniq = new Map(), items = [], extra = {};
  let withN = 0, withR = 0;
  for (const t of list) {
    const col = readPng(t.file);
    const nrm = matchMap(col, t.nfile ? readPng(t.nfile) : null, `art/${label}/${t.key}`, FLAT, 'n');
    const rgh = matchMap(col, t.rfile ? readPng(t.rfile) : null, `art/${label}/${t.key}`, ROUGH, 'r');
    if (t.nfile) withN++;
    if (t.rfile) withR++;
    const c = cropFn ? cropFn(t, col) : { x: 0, y: 0, w: col.width + (col.width % 2), h: col.height + (col.height % 2) };
    const cc = cut(col, c.x, c.y, c.w, c.h), nn = cut(nrm, c.x, c.y, c.w, c.h), rr = cut(rgh, c.x, c.y, c.w, c.h);
    extra[t.key] = { cx: c.x, cy: c.y };
    const h = crypto.createHash('sha1').update(c.w + 'x' + c.h).update(cc.data).update(nn.data).update(rr.data).digest('hex');
    if (!uniq.has(h)) { const it = { png: cc, npng: nn, rpng: rr, hasN: !!t.nfile, hasR: !!t.rfile, keys: [], w: c.w, h: c.h }; uniq.set(h, it); items.push(it); }
    uniq.get(h).keys.push(t.key);
  }
  return { items, extra, files: list.length, withN, withR };
}

// shelf packing, tallest first, into pages of at most MAX x MAX on even pixels; all pages one (even) size
function packPages(items, what) {
  if (!items.length) return { pages: [], regions: {}, stats: { pages: 0, w: 0, h: 0, area: 0 } };
  for (const it of items) if (it.w > MAX || it.h > MAX) throw new Error(`${what}: frame ${it.keys[0]} is ${it.w}x${it.h}, larger than a ${MAX}x${MAX} page`);
  const order = items.slice().sort((a, b) => b.h - a.h || b.w - a.w);
  const area = items.reduce((a, it) => a + (it.w + PAD) * (it.h + PAD), 0);
  const shelf = (AW, AH) => {
    let x = 0, y = 0, rowH = 0, page = 0; const pos = [];
    for (const it of order) {
      if (x + it.w > AW) { x = 0; y += rowH; rowH = 0; }
      if (y + it.h > AH) { page++; x = 0; y = 0; rowH = 0; }
      pos.push({ page, x, y }); x += it.w + PAD; rowH = Math.max(rowH, it.h + PAD);
    }
    return pos;
  };
  let best = null;
  for (let AW = 64; AW <= MAX; AW += 32) {
    const pos = shelf(AW, MAX); if (pos.some(p => p.page > 0)) continue;
    const w = Math.max(...order.map((it, i) => pos[i].x + it.w)), h = Math.max(...order.map((it, i) => pos[i].y + it.h));
    if (!best || Math.max(w, h) < Math.max(best.w, best.h) || (Math.max(w, h) === Math.max(best.w, best.h) && w * h < best.w * best.h)) best = { pos, w, h };
  }
  if (!best) {
    const pos = shelf(MAX, MAX);
    const pg = Math.max(...pos.map(p => p.page));
    // full pages are MAX wide; size every page to the largest one
    best = { pos, w: Math.max(...order.map((it, i) => pos[i].x + it.w)), h: pg > 0 ? Math.max(...order.map((it, i) => pos[i].y + it.h)) : 0 };
  }
  best.w += best.w % 2; best.h += best.h % 2;
  const n = Math.max(...best.pos.map(p => p.page)) + 1;
  const pages = [];
  for (let i = 0; i < n; i++) pages.push({ col: blank(best.w, best.h), nrm: blank(best.w, best.h), rgh: blank(best.w, best.h), hasN: false, hasR: false });
  const regions = {};
  order.forEach((it, i) => {
    const p = best.pos[i], pg = pages[p.page];
    PNG.bitblt(it.png, pg.col, 0, 0, it.w, it.h, p.x, p.y);
    PNG.bitblt(it.npng, pg.nrm, 0, 0, it.w, it.h, p.x, p.y);
    PNG.bitblt(it.rpng, pg.rgh, 0, 0, it.w, it.h, p.x, p.y);
    if (it.hasN) pg.hasN = true;
    if (it.hasR) pg.hasR = true;
    for (const k of it.keys) regions[k] = { page: p.page, x: p.x, y: p.y, w: it.w, h: it.h };
  });
  const sorted = {}; Object.keys(regions).sort().forEach(k => sorted[k] = regions[k]);
  return { pages, regions: sorted, stats: { pages: n, w: best.w, h: best.h, area } };
}

function checkSpriteKeys(keys) {
  const counts = {};
  for (const k of keys) {
    const m = /^([a-z0-9_]+\/[a-z0-9_]+)_([0-7])_(\d+)$/.exec(k);
    if (!m) { warn(`sprite file name not in <thing>/<anim>_<angle>_<frame> form: art/sprites/${k}.png`); continue; }
    const c = counts[m[1]] = counts[m[1]] || {}; c[m[2]] = Math.max(c[m[2]] || 0, +m[3] + 1);
  }
  for (const [k, c] of Object.entries(counts)) {
    const drawn = Object.keys(c).filter(a => a <= 4).map(a => c[a]);
    if (new Set(drawn).size > 1) warn(`art/sprites/${k}: angles have different frame counts (${Object.entries(c).map(([a, n]) => 'angle ' + a + ': ' + n).join(', ')}); the game uses the smallest`);
  }
}

function loadSprites() {
  const defs = spriteDefs();
  const list = walk(path.join(ART, 'sprites'), path.join(ART, 'sprites'), []);
  const fr = loadFrames(list, (t, png) => {
    const thing = t.key.split('/')[0];
    if (!defs[thing] || defs[thing].centered) return { x: 0, y: 0, w: png.width + (png.width % 2), h: png.height + (png.height % 2) };
    const y = png.height - 1; let low = !/_0_0$/.test(t.key); // first frames only: later ones may jump or fly
    for (let x = 0; x < png.width && !low; x++) if (png.data[(y * png.width + x) * 4 + 3]) low = true;
    if (!low) warn(`art/sprites/${t.key}.png: nothing on the bottom row, so it will float above the floor (feet go on the last row)`);
    return cropFeet(png);
  }, 'sprites');
  checkSpriteKeys(list.map(t => t.key));
  return fr;
}

function loadView() {
  const dir = path.join(ART, 'view');
  const list = walk(dir, dir, []);
  const pos = {};
  if (fs.existsSync(dir)) for (const w of fs.readdirSync(dir)) {
    const f = path.join(dir, w, 'frames.json');
    if (fs.existsSync(f)) { try { pos[w] = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { warn(`art/view/${w}/frames.json: ${e.message}`); } }
  }
  const fr = loadFrames(list, (t, png) => cropAll(png), 'view');
  fr.place = (k) => {
    const [wp, name] = k.split('/'), e = fr.extra[k];
    let p = pos[wp] && pos[wp][name];
    if (!p) {
      const src = readPng(path.join(dir, k + '.png'));
      warn(`art/view/${k}.png has no entry in art/view/${wp}/frames.json; placed at the bottom centre of the screen`);
      p = { sx: Math.round((1280 - src.width) / 2), sy: 720 - src.height };
    }
    return { sx: p.sx + e.cx, sy: p.sy + e.cy };
  };
  return fr;
}

function loadHud(skipWeapons) {
  const dir = path.join(ART, 'hud');
  const list = walk(dir, dir, []).filter(t => !(skipWeapons && t.key.startsWith('weapons/')));
  return loadFrames(list, null, 'hud');
}

function packSounds() {
  const dir = path.join(ROOT, 'audio'); const out = {};
  if (!fs.existsSync(dir)) return out;
  const mime = { wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' };
  for (const f of fs.readdirSync(dir).sort()) {
    const m = f.match(/^(.+)\.(wav|ogg|mp3)$/i); if (!m) continue;
    out[m[1]] = 'data:' + mime[m[2].toLowerCase()] + ';base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
  }
  return out;
}

// ---- one pack: scale 1 = PC, 0.5 = lite (pages halved, regions unchanged) ----
// GPU memory the way the engine allocates it: colour RGBA8, normals RG8, roughness R8; mipmaps (x4/3) on sprites and
// textures, none on the view pages; plus its render targets (measured by dev-engine at 1280x720: ~50 MB PC, less on lite)
const BYTES = { color: 4, normal: 2, rough: 1 }, TARGETS = { pc: 50, lite: 15 };
function gpuBytes(w, h, ch, mips) { return w * h * (ch || 4) * (mips === false ? 1 : 4 / 3); }
async function encodeAtlas(packed, scale, mips) {
  const out = { pages: [], normals: [], rough: [], ref: [packed.stats.w, packed.stats.h], regions: {} };
  const anyN = packed.pages.some(p => p.hasN), anyR = packed.pages.some(p => p.hasR);
  for (const pg of packed.pages) {
    const sh = (img, kind) => (scale < 1 ? half(img, kind) : img);
    out.pages.push(await encode(sh(pg.col, 'color'), 'color'));
    out.normals.push(pg.hasN ? await encode(sh(pg.nrm, 'normal'), 'normal') : null);
    out.rough.push(pg.hasR ? await encode(sh(pg.rgh, 'rough'), 'rough') : null);
  }
  // the engine keeps one array per map for all pages, so a normal/rough array exists if any page has one
  const one = gpuBytes(packed.stats.w * scale, packed.stats.h * scale, 1, mips) * packed.pages.length;
  out.gpu = one * (BYTES.color + (anyN ? BYTES.normal : 0) + (anyR ? BYTES.rough : 0));
  for (const [k, r] of Object.entries(packed.regions)) out.regions[k] = Object.assign({}, r);
  return out;
}

async function buildPack(scale, P) {
  const lite = scale < 1;
  const T = P.tex, sh = (img, kind) => (lite ? half(img, kind) : img);
  const S = lite ? TEX / 2 : TEX;
  const textures = { size: S, names: T.names, image: await encode(sh(T.col, 'color'), 'color'),
    normals: await encode(sh(T.nrm, 'normal'), 'normal'), rough: T.rgh ? await encode(sh(T.rgh, 'rough'), 'rough') : null };
  let gpu = gpuBytes(S, S * Math.max(1, T.names.length), 1) * (BYTES.color + BYTES.normal + (T.rgh ? BYTES.rough : 0));
  const sp = await encodeAtlas(P.sprites, scale, true), vw = await encodeAtlas(P.view, scale, false);
  gpu += sp.gpu + vw.gpu;
  for (const k of Object.keys(vw.regions)) Object.assign(vw.regions[k], P.viewFrames.place(k));
  const hudPng = P.hud.pages[0] ? P.hud.pages[0].col : blank(2, 2); // HUD stays full size (it is tiny)
  const hud = { image: await encode(hudPng, 'color'), regions: {} };
  for (const [k, r] of Object.entries(P.hud.regions)) hud.regions[k] = { x: r.x, y: r.y, w: r.w, h: r.h };
  gpu += gpuBytes(hudPng.width, hudPng.height);
  const clean = a => ({ pages: a.pages, normals: a.normals, rough: a.rough, ref: a.ref, regions: a.regions });
  const assets = { tier: lite ? 'lite' : 'high', textures, sprites: clean(sp), view: clean(vw), hud, sounds: P.sounds };
  const body = '// GENERATED by tools/pack-assets.js from art/ and audio/; never edit by hand.\n' +
    (lite ? '// Mobile pack (mobile.html): every atlas page at half size; regions are in ref pixels like the PC pack.\n' : '') +
    'var SD = window.SD || {};\nSD.ASSETS = ' + JSON.stringify(assets) + ';\n';
  return { body, gpu, parts: { sprites: sp.gpu, view: vw.gpu } };
}

async function main() {
  const tex = packTextures();
  const sf = loadSprites();
  const viewFrames = loadView();
  const hasView = viewFrames.files > 0;
  const hf = loadHud(hasView);
  const P = { tex, sprites: packPages(sf.items, 'sprites'), view: packPages(viewFrames.items, 'view'), viewFrames,
    hud: packPages(hf.items, 'hud'), sounds: packSounds() };
  if (P.hud.pages.length > 1) throw new Error('hud atlas does not fit one 2048x2048 page');
  const pc = await buildPack(1, P), lite = await buildPack(0.5, P);
  fs.writeFileSync(OUT, pc.body);
  fs.writeFileSync(OUT_LITE, lite.body);
  const st = P.sprites.stats, vst = P.view.stats;
  console.log(`textures: ${tex.total} at ${TEX}x${TEX} (${tex.ownN} with _n.png, ${tex.ownR} with _r.png; the rest derived / 0.8)`);
  console.log(`sprites:  ${sf.files} files (${sf.withN} with _n, ${sf.withR} with _r), ${sf.items.length} unique, ${st.pages} page(s) of ${st.w}x${st.h} (frames fill ${Math.round(st.area / Math.max(1, st.pages * st.w * st.h) * 100)}%)`);
  console.log(`view:     ${viewFrames.files} files (${viewFrames.withN} with _n, ${viewFrames.withR} with _r), ${vst.pages} page(s) of ${vst.w}x${vst.h}`);
  console.log(`hud:      ${hf.files} files${hasView ? ' (weapons/ left out: art/view has the instruments)' : ''}`);
  console.log(`encoding: ${sharp ? 'WebP (sharp)' : 'PNG (npm install sharp for WebP)'}`);
  const report = {};
  for (const [name, t, file] of [['pc', pc, OUT], ['lite', lite, OUT_LITE]]) {
    const atl = t.gpu / MB, gpu = atl + TARGETS[name], disk = t.body.length / MB, b = BUDGET[name];
    report[name] = { disk, gpu, atlases: atl, sprites: t.parts.sprites / MB, view: t.parts.view / MB, targets: TARGETS[name] };
    const over = (gpu > b.gpu ? ` OVER the ${b.gpu} MB GPU budget` : '') + (disk > b.disk ? ` OVER the ${b.disk} MB download budget` : '');
    console.log(`${name.padEnd(5)} ${path.relative(ROOT, file)}: ${disk.toFixed(1)} MB download (budget ${b.disk}), ~${Math.round(gpu)} MB GPU (atlases ${Math.round(atl)}: sprites ${Math.round(t.parts.sprites / MB)}, view ${Math.round(t.parts.view / MB)}; + ~${TARGETS[name]} render targets; budget ${b.gpu})${over}`);
    if (over) warn(`${name} pack${over}: cut animation frames first, resolution last (see art/README.md)`);
  }
  fs.writeFileSync(path.join(ROOT, 'js', 'gen', 'assets-report.json'), JSON.stringify(report, null, 1) + '\n');
  if (warnings.length) console.log(`${warnings.length} warning(s)`);
}
if (require.main === module) main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
module.exports = { cropFeet, cropAll, matchMap, deriveNormal, packPages, half };
