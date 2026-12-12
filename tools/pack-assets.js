// Packs art/ and audio/ into js/gen/assets.js (SD.ASSETS, contract C6 "build 2 layout") as data URLs.
//   node tools/pack-assets.js
// Picks up every PNG by its path, so new or replaced art needs no code changes:
//   art/textures/<name>.png (+ <name>_n.png)        -> textures.names, vertical strip + normals strip (64x64 layers)
//   art/sprites/<thing>/<anim>_<angle>_<frame>.png (+ _n.png) -> sprites.regions (pages + normal pages)
//   art/view/<weapon>/<state>_<frame>.png (+ _n.png), art/view/<weapon>/frames.json -> view.regions (with sx, sy)
//   art/hud/<dir>/<name>.png                        -> hud.regions['<dir>/<name>'] (hud/weapons/ is left out once
//                                                      art/view/ has frames: the instruments are drawn from `view`)
//   audio/<name>.(wav|ogg|mp3)                      -> sounds[name]
// Normal maps (`_n.png`, RGB = normal * 0.5 + 0.5): sprites and view frames in camera space, textures in tangent
// space. A sprite or view frame without one is packed as flat (facing the camera). A texture without one gets a
// normal map derived from its brightness (bright = raised), so hand-painted walls still catch the light.
// A `_n.png` whose shape differs from its colour PNG (e.g. Steve redrew the colour) is masked to the colour's shape
// and filled flat where it has nothing; the packer warns. Identical frames are stored once.
// Atlases: pages of at most 2048x2048; all pages of one atlas share one size (the engine loads them as a
// TEXTURE_2D_ARRAY). Sprite frames are cropped: empty rows from the top and empty columns equally from both sides, so
// the bottom centre (the feet) is unchanged. Sprites marked `centered` in js/world/sprites.js (projectiles, fx) are not
// cropped. View frames are cropped on all sides and their sx, sy moved to match. Your PNGs in art/ are never modified.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const ART = path.join(ROOT, 'art');
const OUT = path.join(ROOT, 'js', 'gen', 'assets.js');
const MAX = 2048, PAD = 1; // every atlas side must be <= MAX (weak laptop GPUs)
const FLAT = [128, 128, 255];

function readPng(file) {
  try { return PNG.sync.read(fs.readFileSync(file)); }
  catch (e) { throw new Error('cannot read ' + path.relative(ROOT, file) + ': ' + e.message); }
}
// colour PNGs (not *_n.png) under dir; each with its normal map file if there is one
function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, base, out);
    else if (/\.png$/i.test(f) && !/_n\.png$/i.test(f)) {
      const n = p.replace(/\.png$/i, '_n.png');
      out.push({ file: p, nfile: fs.existsSync(n) ? n : null, key: path.relative(base, p).replace(/\\/g, '/').replace(/\.png$/i, '') });
    }
  }
  return out;
}
function dataUrl(png) { return 'data:image/png;base64,' + PNG.sync.write(png, { colorType: 6 }).toString('base64'); }
const warnings = [];
function warn(msg) { warnings.push(msg); console.warn('  warning: ' + msg); }
function blank(w, h, fill) {
  const p = new PNG({ width: w, height: h });
  if (fill) for (let i = 0; i < w * h; i++) { p.data[i * 4] = fill[0]; p.data[i * 4 + 1] = fill[1]; p.data[i * 4 + 2] = fill[2]; p.data[i * 4 + 3] = fill[3] == null ? 255 : fill[3]; }
  return p;
}

// ---- textures: vertical strips (colour + normals) ----
function deriveNormal(src) { // tangent space from brightness: x along u, y up the image, z out
  const S = src.width, H = src.height, out = blank(S, H), k = 2.2;
  const lum = (x, y) => { x = (x + S) % S; y = (y + H) % H; const i = (y * S + x) * 4; return (src.data[i] * 0.3 + src.data[i + 1] * 0.59 + src.data[i + 2] * 0.11) / 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < S; x++) {
    const dx = (lum(x + 1, y) - lum(x - 1, y)) * k, dy = (lum(x, y - 1) - lum(x, y + 1)) * k; // dy: up the image
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    out.data[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); out.data[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255);
    out.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); out.data[i + 3] = 255;
  }
  return out;
}
function resize64(src, key) {
  const S = 64;
  if (src.width === S && src.height === S) return src;
  warn(`texture ${key} is ${src.width}x${src.height}, resized to 64x64 (nearest)`);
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
  // uploaded as a TEXTURE_2D_ARRAY of 64x64 layers, so the strip height is not a 2D size limit (>= 256 layers guaranteed)
  if (list.length > 256) throw new Error(`${list.length} textures; WebGL2 only guarantees 256 array layers`);
  const S = 64, png = blank(S, Math.max(1, S * list.length)), npng = blank(S, Math.max(1, S * list.length));
  let own = 0;
  list.forEach((t, i) => {
    const src = resize64(readPng(t.file), t.key);
    const nsrc = t.nfile ? resize64(readPng(t.nfile), t.key + '_n') : deriveNormal(src);
    if (t.nfile) own++;
    PNG.bitblt(src, png, 0, 0, S, S, 0, i * S);
    PNG.bitblt(nsrc, npng, 0, 0, S, S, 0, i * S);
  });
  return { tex: { size: S, names, image: list.length ? dataUrl(png) : '', normals: list.length ? dataUrl(npng) : null }, own, total: list.length };
}

// ---- frames: colour + normal, cropped, deduplicated ----
function spriteDefs() {
  const sb = { window: { SD: { ASSETS: { sprites: { regions: {} } } } } }; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/world/sprites.js'), 'utf8'), sb);
  return sb.window.SD.SPRITES;
}
// the normal map, masked to the colour's alpha (flat where the colour has pixels the normal map lacks)
function matchNormal(col, nrm, key) {
  const out = blank(col.width, col.height);
  if (nrm && (nrm.width !== col.width || nrm.height !== col.height)) { warn(`${key}_n.png is ${nrm.width}x${nrm.height}, its colour PNG ${col.width}x${col.height}; using a flat normal map`); nrm = null; }
  let diff = 0;
  for (let i = 0; i < col.width * col.height; i++) {
    const a = col.data[i * 4 + 3];
    if (!a) continue;
    const has = nrm && nrm.data[i * 4 + 3];
    if (nrm && !has) diff++;
    for (let k = 0; k < 3; k++) out.data[i * 4 + k] = has ? nrm.data[i * 4 + k] : FLAT[k];
    out.data[i * 4 + 3] = a;
  }
  if (nrm) for (let i = 0; i < col.width * col.height; i++) if (!col.data[i * 4 + 3] && nrm.data[i * 4 + 3]) diff++;
  if (diff) warn(`${key}_n.png does not match the shape of ${key}.png (${diff} pixels differ; redrawn by hand?): masked to the colour, flat where missing. Re-render or delete the _n.png`);
  return out;
}
function bbox(png) {
  const W = png.width, H = png.height; let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (png.data[(y * W + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}
function cut(png, x, y, w, h) { const o = blank(w, h); PNG.bitblt(png, o, x, y, w, h, 0, 0); return o; }
// crop empty space from the top and symmetrically from the sides; keeps the bottom row and the centre column
function cropFeet(png) {
  const W = png.width, H = png.height, b = bbox(png);
  let top = b ? b.y0 : H - 1, half = 1;
  if (b) half = Math.max(Math.abs(b.x0 - W / 2), Math.abs(b.x1 + 1 - W / 2));
  let nw = Math.min(W, Math.ceil(half) * 2 + (W % 2)); if ((W - nw) % 2) nw++;
  return { x: (W - nw) / 2, y: top, w: nw, h: H - top };
}
function cropAll(png) { // all four sides (view frames)
  const b = bbox(png); if (!b) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 };
}

function loadFrames(list, cropFn, label) {
  const uniq = new Map(), items = [], extra = {};
  let withN = 0;
  for (const t of list) {
    const col = readPng(t.file);
    const nrm = matchNormal(col, t.nfile ? readPng(t.nfile) : null, `art/${label}/${t.key}`);
    if (t.nfile) withN++;
    const c = cropFn ? cropFn(t, col) : { x: 0, y: 0, w: col.width, h: col.height };
    const cc = cut(col, c.x, c.y, c.w, c.h), nn = cut(nrm, c.x, c.y, c.w, c.h);
    extra[t.key] = { cx: c.x, cy: c.y, hasN: !!t.nfile };
    const h = crypto.createHash('sha1').update(c.w + 'x' + c.h).update(cc.data).update(t.nfile ? nn.data : Buffer.from('flat')).digest('hex');
    if (!uniq.has(h)) { const it = { png: cc, npng: nn, hasN: !!t.nfile, keys: [], w: c.w, h: c.h }; uniq.set(h, it); items.push(it); }
    uniq.get(h).keys.push(t.key);
  }
  return { items, extra, files: list.length, withN };
}

// shelf packing, tallest first, into pages of at most MAX x MAX; all pages padded to the same size
function packPages(items, what) {
  if (!items.length) return { pages: [], normals: [], regions: {}, stats: { pages: 0, w: 0, h: 0, area: 0 } };
  for (const it of items) if (it.w > MAX || it.h > MAX) throw new Error(`${what}: frame ${it.keys[0]} is ${it.w}x${it.h}, larger than a ${MAX}x${MAX} page`);
  const order = items.slice().sort((a, b) => b.h - a.h || b.w - a.w);
  const area = items.reduce((a, it) => a + (it.w + PAD) * (it.h + PAD), 0);
  const shelf = (AW, AH) => { // -> [{page, x, y}] for every item in order
    let x = 0, y = 0, rowH = 0, page = 0; const pos = [];
    for (const it of order) {
      if (x + it.w + PAD > AW) { x = 0; y += rowH; rowH = 0; }
      if (y + it.h > AH) { page++; x = 0; y = 0; rowH = 0; }
      pos.push({ page, x, y }); x += it.w + PAD; rowH = Math.max(rowH, it.h + PAD);
    }
    return pos;
  };
  // one page if it fits (smallest square-ish), otherwise full-width pages
  let best = null;
  for (let AW = 64; AW <= MAX; AW += 32) {
    const pos = shelf(AW, MAX); if (pos.some(p => p.page > 0)) continue;
    const w = Math.max(...order.map((it, i) => pos[i].x + it.w)), h = Math.max(...order.map((it, i) => pos[i].y + it.h));
    if (!best || Math.max(w, h) < Math.max(best.w, best.h) || (Math.max(w, h) === Math.max(best.w, best.h) && w * h < best.w * best.h)) best = { pos, w, h };
  }
  if (!best) {
    const pos = shelf(MAX, MAX);
    best = { pos, w: Math.max(...order.map((it, i) => pos[i].x + it.w)), h: Math.max(...order.map((it, i) => pos[i].y + it.h)) };
  }
  const n = Math.max(...best.pos.map(p => p.page)) + 1;
  const pages = [], npages = [], hasN = new Array(n).fill(false);
  for (let i = 0; i < n; i++) { pages.push(blank(best.w, best.h)); npages.push(blank(best.w, best.h)); }
  const regions = {};
  order.forEach((it, i) => {
    const p = best.pos[i];
    PNG.bitblt(it.png, pages[p.page], 0, 0, it.w, it.h, p.x, p.y);
    PNG.bitblt(it.npng, npages[p.page], 0, 0, it.w, it.h, p.x, p.y);
    if (it.hasN) hasN[p.page] = true;
    for (const k of it.keys) regions[k] = { page: p.page, x: p.x, y: p.y, w: it.w, h: it.h };
  });
  const sorted = {}; Object.keys(regions).sort().forEach(k => sorted[k] = regions[k]);
  return { pages: pages.map(dataUrl), normals: npages.map((p, i) => hasN[i] ? dataUrl(p) : null), regions: sorted,
    stats: { pages: n, w: best.w, h: best.h, area } };
}

function checkSpriteKeys(regions, defs) {
  const counts = {}; // thing/anim -> angle -> frames
  for (const k of Object.keys(regions)) {
    const m = /^([a-z0-9_]+\/[a-z0-9_]+)_([0-7])_(\d+)$/.exec(k);
    if (!m) { warn(`sprite file name not in <thing>/<anim>_<angle>_<frame> form: art/sprites/${k}.png`); continue; }
    const c = counts[m[1]] = counts[m[1]] || {}; c[m[2]] = Math.max(c[m[2]] || 0, +m[3] + 1);
  }
  for (const [k, c] of Object.entries(counts)) {
    const drawn = Object.keys(c).filter(a => a <= 4).map(a => c[a]);
    if (new Set(drawn).size > 1) warn(`art/sprites/${k}: angles have different frame counts (${Object.entries(c).map(([a, n]) => 'angle ' + a + ': ' + n).join(', ')}); the game uses the smallest`);
  }
}

function packSprites() {
  const defs = spriteDefs();
  const list = walk(path.join(ART, 'sprites'), path.join(ART, 'sprites'), []);
  const fr = loadFrames(list, (t, png) => {
    const thing = t.key.split('/')[0];
    if (!defs[thing] || defs[thing].centered) return { x: 0, y: 0, w: png.width, h: png.height };
    const y = png.height - 1; let low = !/_0_0$/.test(t.key); // first frames only: later ones may jump or fly
    for (let x = 0; x < png.width && !low; x++) if (png.data[(y * png.width + x) * 4 + 3]) low = true;
    if (!low) warn(`art/sprites/${t.key}.png: nothing on the bottom row, so it will float above the floor (feet go on the last row)`);
    return cropFeet(png);
  }, 'sprites');
  const out = packPages(fr.items, 'sprites');
  checkSpriteKeys(out.regions, defs);
  return { out, fr };
}

function packView() {
  const dir = path.join(ART, 'view');
  const list = walk(dir, dir, []);
  const pos = {}; // weapon -> frames.json
  if (fs.existsSync(dir)) for (const w of fs.readdirSync(dir)) {
    const f = path.join(dir, w, 'frames.json');
    if (fs.existsSync(f)) { try { pos[w] = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { warn(`art/view/${w}/frames.json: ${e.message}`); } }
  }
  const fr = loadFrames(list, (t, png) => cropAll(png), 'view');
  const out = packPages(fr.items, 'view');
  for (const [k, r] of Object.entries(out.regions)) {
    const [w, name] = k.split('/'), e = fr.extra[k];
    const src = readPng(path.join(dir, k + '.png'));
    let p = pos[w] && pos[w][name];
    if (!p) { warn(`art/view/${k}.png has no entry in art/view/${w}/frames.json; placed at the bottom centre of the screen`); p = { sx: Math.round((640 - src.width) / 2), sy: 360 - src.height }; }
    r.sx = p.sx + e.cx; r.sy = p.sy + e.cy;
  }
  return { out, fr };
}

function packHud(skipWeapons) {
  const dir = path.join(ART, 'hud');
  const list = walk(dir, dir, []).filter(t => !(skipWeapons && t.key.startsWith('weapons/')));
  const fr = loadFrames(list, null, 'hud');
  const out = packPages(fr.items, 'hud');
  if (out.pages.length > 1) throw new Error('hud atlas does not fit one 2048x2048 page');
  const regions = {};
  for (const [k, r] of Object.entries(out.regions)) regions[k] = { x: r.x, y: r.y, w: r.w, h: r.h };
  return { hud: { image: out.pages[0] || '', regions }, files: fr.files };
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

function main() {
  const t = packTextures();
  const s = packSprites();
  const v = packView();
  const hasView = Object.keys(v.out.regions).length > 0;
  const h = packHud(hasView);
  const sounds = packSounds();
  const sprites = { pages: s.out.pages, normals: s.out.normals, regions: s.out.regions };
  const view = { pages: v.out.pages, normals: v.out.normals, regions: v.out.regions };
  const assets = { textures: t.tex, sprites, view, hud: h.hud, sounds };
  // transition aid: engines that still read the build-1 layout (sprites.image) keep working while the art fits one page
  const compat = sprites.pages.length === 1 ? 'SD.ASSETS.sprites.image = SD.ASSETS.sprites.pages[0];\n' : '';
  const body = '// GENERATED by tools/pack-assets.js from art/ and audio/; never edit by hand.\n' +
    'var SD = window.SD || {};\nSD.ASSETS = ' + JSON.stringify(assets) + ';\n' + compat;
  fs.writeFileSync(OUT, body);
  const pct = st => Math.round(st.area / (st.pages * MAX * MAX) * 100);
  const sst = s.out.stats, vst = v.out.stats;
  console.log(`textures: ${t.total} (${t.own} with their own _n.png, the rest derived from brightness)`);
  console.log(`sprites:  ${s.fr.files} files (${s.fr.withN} with _n.png), ${s.fr.items.length} unique, ${sst.pages} page(s) of ${sst.w}x${sst.h} (limit ${MAX}x${MAX}, frames use ${pct(sst)}% of the pages)`);
  console.log(`view:     ${v.fr.files} files (${v.fr.withN} with _n.png), ${vst.pages} page(s) of ${vst.w}x${vst.h}`);
  console.log(`hud:      ${h.files} files${hasView ? ' (weapons/ left out: art/view has the instruments)' : ''}`);
  console.log(`sounds:   ${Object.keys(sounds).length}`);
  console.log(`wrote ${path.relative(ROOT, OUT)} (${(body.length / 1024 / 1024).toFixed(2)} MB)${warnings.length ? ', ' + warnings.length + ' warning(s)' : ''}`);
}
if (require.main === module) main();
module.exports = { cropFeet, cropAll, matchNormal, deriveNormal, packPages };
