// Top-down picture of a level for eyeballing: node tools/render-map.js [levelId] [out.png]
// Cells are drawn with their floor (or wall) texture, darker for walls, brighter for higher floors.
// Markers: white arrow = player start, red X = spawners, yellow = pickups, grey = props, green = NPCs,
// magenta ring = markers (boss spot), coloured dots = lights, cyan outline = triggers, gold outline = secret cells,
// orange = doors (red = locked), blue = lifts, white hatch = glass.
'use strict';
const fs = require('fs');
const path = require('path');
const { Pix, P, text } = require('./art/pix');
const { loadWorld } = require('./check-level');
const ROOT = path.resolve(__dirname, '..');
const id = process.argv[2] || 'gig';
const out = process.argv[3] || '/tmp/shred-world/map_' + id + '.png';
const S = 14;
const SD = loadWorld(); const L = SD.LEVELS[id];
const texDir = path.join(ROOT, 'art', 'textures'); const texCache = {};
const tex = n => { if (!n) return null; if (!(n in texCache)) { const f = path.join(texDir, n + '.png'); texCache[n] = fs.existsSync(f) ? Pix.load(f) : null; } return texCache[n]; };
const H = L.rows.length, W = L.rows[0].length;
const pix = new Pix(W * S, H * S);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const c = L.legend[L.rows[y][x]] || { solid: true };
  const t = tex(c.solid ? c.wall : (c.door ? c.wall : c.floor));
  const k = c.solid ? 0.45 : 0.75 + Math.min(0.6, (c.fh || 0) * 0.25);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let col = t ? t.get((i * 64 / S) | 0, (j * 64 / S) | 0) : [255, 0, 255];
    col = [Math.min(255, col[0] * k) | 0, Math.min(255, col[1] * k) | 0, Math.min(255, col[2] * k) | 0];
    const edge = i === 0 || j === 0 || i === S - 1 || j === S - 1;
    if (c.door && edge) col = c.door.key ? [255, 40, 40] : [255, 150, 30];
    if (c.lift && edge) col = [60, 120, 255];
    if (c.secret && (i + j) % 6 === 0) col = [255, 210, 60];
    if (c.glass && (i - j) % 4 === 0) col = [220, 250, 255];
    pix.set(x * S + i, y * S + j, col);
  }
}
const dot = (x, y, r, c) => pix.disc(x * S, y * S, r, c);
for (const l of L.lights || []) { const c = l.color.map(v => Math.min(255, v * 255) | 0); pix.ellipse(l.x * S, l.y * S, 3, 3, c); for (let a = 0; a < 40; a++) { const t = a / 40 * 6.283; pix.set(Math.round(l.x * S + Math.cos(t) * l.radius * S * 0.25), Math.round(l.y * S + Math.sin(t) * l.radius * S * 0.25), c); } }
for (const t of L.triggers || []) for (let x = t.x0 * S; x < (t.x1 + 1) * S; x++) for (const y of [t.y0 * S, (t.y1 + 1) * S - 1]) pix.set(x, y, [0, 255, 255]);
for (const [name, pts] of Object.entries(L.spawners || {})) for (const p of pts) { const x = p.x * S, y = p.y * S; pix.line(x - 4, y - 4, x + 4, y + 4, [255, 30, 30], 2); pix.line(x + 4, y - 4, x - 4, y + 4, [255, 30, 30], 2); }
const pickups = new Set(['nachos', 'energy_drink', 'picks', 'leather_jacket', 'key_pass', 'power_encore', 'weapon_twang_gun', 'weapon_low_end']);
for (const t of L.things || []) {
  if (t.type === 'player_start') { const a = t.angle || 0, x = t.x * S, y = t.y * S; pix.line(x, y, x + Math.cos(a) * 10, y + Math.sin(a) * 10, [255, 255, 255], 2); dot(t.x, t.y, 3.5, [255, 255, 255]); continue; }
  if (t.type === 'marker') { pix.ellipse(t.x * S, t.y * S, 5, 5, (x, y, dx, dy, d) => (d > 0.5 ? [255, 0, 255] : null)); continue; }
  if (t.type === 'drummer' || t.type === 'bassist') { dot(t.x, t.y, 3.5, [60, 255, 90]); continue; }
  if (pickups.has(t.type)) { dot(t.x, t.y, t.type === 'key_pass' || t.type.startsWith('weapon') || t.type === 'power_encore' ? 3.5 : 2, t.type === 'key_pass' ? [255, 60, 200] : [255, 230, 40]); continue; }
  dot(t.x, t.y, 2.5, [170, 170, 190]);
}
text(pix, L.name, 4, 4, [255, 255, 255], 2);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, pix.png());
console.log('wrote', out);
