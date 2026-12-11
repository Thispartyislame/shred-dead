// Packs art/ and audio/ into js/gen/assets.js (SD.ASSETS, contract C6) as data URLs.
//   node tools/pack-assets.js
// Picks up every PNG by its path, so new or replaced art needs no code changes:
//   art/textures/<name>.png                 -> textures.names / vertical strip (64x64 each; other sizes are resized)
//   art/sprites/<thing>/<anim>_<angle>_<frame>.png -> sprites.regions['<thing>/<anim>_<angle>_<frame>']
//   art/hud/<dir>/<name>.png                -> hud.regions['<dir>/<name>']
//   audio/<name>.(wav|ogg|mp3)              -> sounds[name]
// Identical sprite frames are stored once (several regions may point at the same pixels).
// To fit the atlas in 2048x2048, sprite frames are cropped: empty rows are removed from the top and empty columns
// equally from both sides, so the bottom centre (the feet) is unchanged and the engine places the smaller frame
// exactly where the full one would be. Sprites marked `centered` in js/world/sprites.js (projectiles, fx) and
// sprites with no definition are not cropped. Your PNGs in art/ are never modified.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const ART = path.join(ROOT, 'art');
const OUT = path.join(ROOT, 'js', 'gen', 'assets.js');
const MAX = 2048, PAD = 1; // every atlas side must be <= MAX (weak laptop GPUs)
const vm = require('vm');

function readPng(file) {
  try { return PNG.sync.read(fs.readFileSync(file)); }
  catch (e) { throw new Error('cannot read ' + path.relative(ROOT, file) + ': ' + e.message); }
}
function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, base, out);
    else if (/\.png$/i.test(f)) out.push({ file: p, key: path.relative(base, p).replace(/\\/g, '/').replace(/\.png$/i, '') });
  }
  return out;
}
function dataUrl(png) { return 'data:image/png;base64,' + PNG.sync.write(png, { colorType: 6 }).toString('base64'); }
function warn(msg) { console.warn('  warning: ' + msg); }

// ---- textures: vertical strip ----
function packTextures() {
  const list = walk(path.join(ART, 'textures'), path.join(ART, 'textures'), []);
  const names = list.map(t => t.key);
  // the strip is uploaded as a TEXTURE_2D_ARRAY of 64x64 layers, so its height is not a 2D size limit; layers are (>= 256 guaranteed)
  if (list.length > 256) throw new Error(`${list.length} textures; WebGL2 only guarantees 256 array layers`);
  const S = 64, png = new PNG({ width: S, height: Math.max(1, S * list.length) });
  list.forEach((t, i) => {
    const src = readPng(t.file);
    if (src.width !== S || src.height !== S) warn(`texture ${t.key} is ${src.width}x${src.height}, resized to 64x64 (nearest)`);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const sx = Math.floor(x * src.width / S), sy = Math.floor(y * src.height / S);
      const si = (sy * src.width + sx) * 4, di = ((i * S + y) * S + x) * 4;
      for (let k = 0; k < 4; k++) png.data[di + k] = src.data[si + k];
    }
  });
  return { size: S, names, image: list.length ? dataUrl(png) : '' };
}

// ---- atlases: shelf packing, tallest first, duplicates shared ----
// which sprites may be cropped: defined in js/world/sprites.js and not centred
function croppable() {
  const sb = { window: { SD: { ASSETS: { sprites: { regions: {} } } } } }; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/world/sprites.js'), 'utf8'), sb);
  const S = sb.window.SD.SPRITES, ok = new Set();
  for (const k of Object.keys(S)) if (!S[k].centered) ok.add(k);
  return ok;
}
// crop empty space from the top and symmetrically from the sides; keeps the bottom row and the centre column
function cropFeet(png) {
  const W = png.width, H = png.height; let top = H, half = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (png.data[(y * W + x) * 4 + 3]) { if (y < top) top = y; half = Math.max(half, Math.abs(x + 0.5 - W / 2)); }
  if (top === H) { top = H - 1; half = 1; }
  let nw = Math.min(W, Math.ceil(half) * 2 + (W % 2)); if ((W - nw) % 2) nw++;
  const nh = H - top, x0 = (W - nw) / 2;
  if (nw === W && nh === H) return png;
  const out = new PNG({ width: nw, height: nh });
  PNG.bitblt(png, out, x0, top, nw, nh, 0, 0);
  return out;
}

function packAtlas(dir, crop) {
  const list = walk(dir, dir, []);
  const uniq = new Map(); const items = [];
  for (const t of list) {
    let png = readPng(t.file);
    if (crop && crop(t.key)) png = cropFeet(png);
    const h = crypto.createHash('sha1').update(String(png.width) + 'x' + png.height).update(png.data).digest('hex');
    if (!uniq.has(h)) { const it = { png, keys: [], w: png.width, h: png.height }; uniq.set(h, it); items.push(it); }
    uniq.get(h).keys.push(t.key);
  }
  // shelf packing, tallest first; try a few widths and keep the smallest square-ish result that fits
  const order = items.slice().sort((a, b) => b.h - a.h || b.w - a.w);
  const shelf = (AW) => {
    let x = 0, y = 0, rowH = 0; const pos = [];
    for (const it of order) {
      if (it.w + PAD > AW) return null;
      if (x + it.w + PAD > AW) { x = 0; y += rowH; rowH = 0; }
      pos.push([x, y]); x += it.w + PAD; rowH = Math.max(rowH, it.h + PAD);
    }
    return { pos, w: Math.max(1, ...order.map((it, i) => pos[i][0] + it.w)), h: Math.max(1, y + rowH) };
  };
  let best = null;
  for (let AW = 256; AW <= MAX; AW += 32) {
    const r = shelf(AW); if (!r || r.h > MAX) continue;
    if (!best || Math.max(r.w, r.h) < Math.max(best.w, best.h) || (Math.max(r.w, r.h) === Math.max(best.w, best.h) && r.w * r.h < best.w * best.h)) best = r;
  }
  if (!best) { const r = shelf(MAX); throw new Error(`atlas ${path.relative(ROOT, dir)} does not fit in ${MAX}x${MAX} (needs ${MAX}x${r ? r.h : '?'}); make frames smaller or fewer`); }
  order.forEach((it, i) => { it.x = best.pos[i][0]; it.y = best.pos[i][1]; });
  const H = best.h, usedW = best.w;
  const atlas = new PNG({ width: usedW, height: H });
  const regions = {};
  for (const it of order) {
    PNG.bitblt(it.png, atlas, 0, 0, it.w, it.h, it.x, it.y);
    for (const k of it.keys) regions[k] = { x: it.x, y: it.y, w: it.w, h: it.h };
  }
  const sorted = {}; Object.keys(regions).sort().forEach(k => sorted[k] = regions[k]);
  return { image: items.length ? dataUrl(atlas) : '', regions: sorted, _stats: { files: list.length, unique: items.length, w: usedW, h: H } };
}

function checkSpriteKeys(regions) {
  for (const k of Object.keys(regions)) if (!/^[a-z0-9_]+\/[a-z0-9_]+_[0-7]_\d+$/.test(k)) warn(`sprite file name not in <thing>/<anim>_<angle>_<frame> form: art/sprites/${k}.png`);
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
  const textures = packTextures();
  const crops = croppable();
  const sprites = packAtlas(path.join(ART, 'sprites'), key => crops.has(key.split('/')[0]));
  checkSpriteKeys(sprites.regions);
  const hud = packAtlas(path.join(ART, 'hud'));
  const sounds = packSounds();
  const st = sprites._stats, ht = hud._stats; delete sprites._stats; delete hud._stats;
  const assets = { textures, sprites, hud, sounds };
  const body = '// GENERATED by tools/pack-assets.js from art/ and audio/; never edit by hand.\n' +
    'var SD = window.SD || {};\nSD.ASSETS = ' + JSON.stringify(assets) + ';\n';
  fs.writeFileSync(OUT, body);
  console.log(`textures: ${textures.names.length}`);
  console.log(`sprites:  ${st.files} files, ${st.unique} unique, atlas ${st.w}x${st.h}`);
  console.log(`hud:      ${ht.files} files, ${ht.unique} unique, atlas ${ht.w}x${ht.h}`);
  console.log(`sounds:   ${Object.keys(sounds).length}`);
  console.log(`wrote ${path.relative(ROOT, OUT)} (${(body.length / 1024 / 1024).toFixed(2)} MB)`);
}
main();
