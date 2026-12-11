// Contact sheet of packed art for eyeballing: node tools/contact-sheet.js [outDir] [filter]
// Writes <outDir>/sheet_<thing>.png (sprites, one row per anim, angles 0-4 side by side), hud.png and textures.png.
'use strict';
const fs = require('fs');
const path = require('path');
const { Pix, P } = require('./art/pix');
const ROOT = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || '/tmp/shred-world');
const filter = process.argv[3] || '';
fs.mkdirSync(out, { recursive: true });
const SCALE = 2;
function save(pix, file) { fs.writeFileSync(path.join(out, file), up(pix).png()); }
function up(src) { const p = new Pix(src.w * SCALE, src.h * SCALE); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.set(x, y, src.get((x / SCALE) | 0, (y / SCALE) | 0)); return p; }
function bg(p) { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.set(x, y, ((x >> 3) + (y >> 3)) % 2 ? [70, 62, 80] : [56, 50, 66]); }
const sdir = path.join(ROOT, 'art', 'sprites');
const singles = [];
for (const thing of fs.readdirSync(sdir).sort()) {
  if (!fs.statSync(path.join(sdir, thing)).isDirectory()) continue;
  if (filter && !thing.includes(filter)) continue;
  const files = fs.readdirSync(path.join(sdir, thing)).filter(f => f.endsWith('.png'));
  const rows = {};
  for (const f of files) { const m = f.match(/^(.+)_(\d)_(\d+)\.png$/); if (!m) continue; (rows[m[1]] = rows[m[1]] || []).push({ a: +m[2], f: +m[3], file: f }); }
  const imgs = {}; let fw = 0, fh = 0;
  for (const f of files) { const p = Pix.load(path.join(sdir, thing, f)); imgs[f] = p; fw = Math.max(fw, p.w); fh = Math.max(fh, p.h); }
  const anims = Object.keys(rows).sort();
  const maxA = Math.max(...files.map(f => +(f.match(/_(\d)_\d+\.png$/) || [0, 0])[1]));
  if (maxA === 0) { singles.push({ thing, rows, imgs, fw, fh }); continue; }
  let maxF = 0; for (const a of anims) maxF = Math.max(maxF, ...rows[a].map(r => r.f + 1));
  const cols = maxF * 5, pad = 2;
  const sheet = new Pix(cols * (fw + pad), anims.length * (fh + pad)); bg(sheet);
  anims.forEach((an, ri) => rows[an].forEach(r => { if (r.a > 4) return; sheet.blit(imgs[r.file], (r.f * 5 + r.a) * (fw + pad), ri * (fh + pad)); }));
  save(sheet, 'sheet_' + thing + '.png');
}
if (singles.length) {
  let W = 0, H = 0, x = 0; const pad = 4; const rowsOut = []; let row = [];
  for (const s of singles) for (const an of Object.keys(s.rows).sort()) for (const r of s.rows[an].sort((a, b) => a.f - b.f)) row.push(s.imgs[r.file]);
  // simple flow layout 900px wide
  let cx = 0, cy = 0, lh = 0; const pos = [];
  for (const p of row) { if (cx + p.w > 900) { cx = 0; cy += lh + pad; lh = 0; } pos.push([cx, cy]); cx += p.w + pad; lh = Math.max(lh, p.h); }
  const sheet = new Pix(900, cy + lh); bg(sheet); row.forEach((p, i) => sheet.blit(p, pos[i][0], pos[i][1]));
  save(sheet, 'sheet_singles.png');
}
// HUD
const hdir = path.join(ROOT, 'art', 'hud');
if (fs.existsSync(hdir) && !filter) {
  const list = [];
  (function walk(d) { for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.png')) list.push(Pix.load(p)); } })(hdir);
  let cx = 0, cy = 0, lh = 0; const pos = [];
  for (const p of list) { if (cx + p.w > 1200) { cx = 0; cy += lh + 4; lh = 0; } pos.push([cx, cy]); cx += p.w + 4; lh = Math.max(lh, p.h); }
  const sheet = new Pix(1200, cy + lh); bg(sheet); list.forEach((p, i) => sheet.blit(p, pos[i][0], pos[i][1]));
  fs.writeFileSync(path.join(out, 'hud.png'), sheet.png());
}
// textures (4x)
const tdir = path.join(ROOT, 'art', 'textures');
if (fs.existsSync(tdir) && !filter) {
  const list = fs.readdirSync(tdir).filter(f => f.endsWith('.png')).sort();
  const per = 8, S = 2, cw = 64 * S + 6;
  const sheet = new Pix(per * cw, Math.ceil(list.length / per) * (cw + 8)); bg(sheet);
  list.forEach((f, i) => { const p = Pix.load(path.join(tdir, f)); const x0 = (i % per) * cw, y0 = Math.floor(i / per) * (cw + 8);
    for (let y = 0; y < 64 * S; y++) for (let x = 0; x < 64 * S; x++) sheet.set(x0 + x, y0 + y, p.get((x / S) | 0, (y / S) | 0)); });
  fs.writeFileSync(path.join(out, 'textures.png'), sheet.png());
  console.log('textures:', list.join(' '));
}
console.log('contact sheets in', out);
