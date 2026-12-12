// 1-angle sprites: pickups, props, projectiles and effects. Each entry: [w, h, frames, draw(pix, frame)].
'use strict';
const { Pix, P, INK, rng, text, textWidth, save, dith } = require('./pix');
const INS = require('./instruments');
const { pick, flame, sparkle } = require('./characters');

// draw an instrument flat in 2D: tail centre at the middle of the body; len = pixels from tail to head tip
function inst2D(pix, name, cx, cy, len, ang, flipV) {
  const d = INS.DEFS[name], paint = INS.painter(name), s = len / d.L, px = 1 / s;
  const c = Math.cos(ang), sn = Math.sin(ang);
  const R = Math.ceil(len) + 4;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const u = (x * c + y * sn) / s + d.L / 2, v = (-x * sn + y * c) / s * (flipV ? 1 : -1);
    if (u < -1 || u > d.L + 1 || Math.abs(v) > 20) continue;
    const col = paint(u, v, px); if (col) pix.set(Math.round(cx + x), Math.round(cy + y), col);
  }
}
function star(pix, cx, cy, r0, r1, c, rot) {
  const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (rot || 0) + i * Math.PI / 5, r = i % 2 ? r0 : r1; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  pix.poly(pts, c);
}
function glowDisc(pix, cx, cy, r, ramp) {
  pix.ellipse(cx, cy, r, r, (x, y, dx, dy, d) => (d > 0.75 ? (dith(x, y) < 0.5 ? P(ramp, 2) : null) : d > 0.4 ? P(ramp, 3) : P(ramp, 4)));
}
function note(pix, x, y, c, bent) {
  pix.ellipse(x + 2.5, y + 9.5, 2.8, 2.1, c);
  for (let j = 0; j < 9; j++) pix.set(x + 5 + (bent ? Math.round(Math.sin(j * 0.6) * 1.5) : 0), y + j, c);
  pix.line(x + 5, y, x + 8, y + 3, c); pix.line(x + 6, y, x + 9, y + 4, c);
}

const S = {};
// ---------- pickups ----------
S.nachos = [32, 24, 1, (p) => {
  p.poly([[2, 12], [30, 12], [27, 23], [5, 23]], (x, y) => (((x >> 2) + (y >> 2)) % 2 ? P('red', 2) : P('bone', 4)));
  const r = rng('nachos');
  for (let i = 0; i < 9; i++) { const x = 5 + r() * 20, y = 3 + r() * 7; p.poly([[x, y + 8], [x + 4 + r() * 3, y + 7], [x + 2 + r() * 3, y]], (a, b) => P('gold', (a + b) % 5 ? 3 : 4)); }
  for (let i = 0; i < 6; i++) { const x = 6 + r() * 20 | 0; p.vline(x, 9, 12 + (r() * 5 | 0), P('gold', 4)); }
  p.ellipse(12, 7, 1.6, 1.2, P('lime', 3)); p.ellipse(21, 9, 1.6, 1.2, P('lime', 3));
  p.outline(INK);
}];
S.energy_drink = [16, 28, 1, (p) => {
  p.rect(2, 3, 12, 23, (x, y, i) => P('lime', i < 3 ? 4 : i > 9 ? 2 : 3));
  p.rect(2, 1, 12, 2, P('metal', 4)); p.rect(3, 26, 10, 1, P('metal', 2));
  p.rect(2, 10, 12, 9, (x, y, i) => P('grey', i < 3 ? 2 : 0));
  text(p, 'AMP', 2, 12, P('lime', 4));
  p.poly([[9, 4], [5, 8], [8, 8], [6, 11], [11, 6], [8, 6]], P('gold', 4));
  p.outline(INK);
}];
S.picks = [24, 20, 1, (p) => {
  [[2, 10, 'pink'], [8, 12, 'gold'], [14, 9, 'cyan'], [6, 5, 'lime'], [12, 3, 'red'], [16, 13, 'bone']].forEach(([x, y, c], i) => {
    p.poly([[x, y], [x + 7, y], [x + 3.5, y + 7]], (a, b) => P(c, (a + b) % 4 === 0 ? 4 : 3));
  });
  p.outline(INK);
}];
S.leather_jacket = [36, 32, 1, (p) => {
  p.poly([[8, 2], [28, 2], [34, 26], [27, 27], [25, 14], [25, 31], [11, 31], [11, 14], [9, 27], [2, 26]], (x, y) => P('grey', x < 18 ? 1 : 0));
  p.poly([[13, 2], [18, 14], [14, 18], [11, 6]], P('grey', 2)); p.poly([[23, 2], [18, 14], [22, 18], [25, 6]], P('grey', 2));
  p.line(18, 12, 18, 30, P('metal', 4)); p.line(13, 22, 15, 22, P('metal', 3));
  for (const [x, y] of [[9, 6], [27, 6], [6, 14], [30, 14]]) p.set(x, y, P('metal', 4));
  p.rect(26, 18, 4, 3, P('red', 3));
  p.outline(INK);
}];
S.key_pass = [20, 30, 2, (p, f) => {
  p.line(4, 0, 9, 11, P('red', 3), 2); p.line(16, 0, 11, 11, P('red', 3), 2); p.hline(4, 16, 0, P('red', 2));
  p.rect(7, 10, 6, 3, P('metal', 3));
  p.rect(2, 12, 16, 17, (x, y, i, j) => (j < 6 ? P('pink', 3) : P('bone', 4)));
  text(p, 'ALL', 4, 13, P('bone', 4)); star(p, 10, 23, 2, 4.5, P('gold', 3));
  if (f) { p.line(4, 26, 8, 20, P('bone', 4)); p.line(5, 27, 9, 21, P('bone', 4)); }
  p.outline(INK);
}];
S.power_encore = [32, 32, 4, (p, f) => {
  glowDisc(p, 16, 16, 14, 'gold');
  star(p, 16, 16, 5.5, 12, P('gold', 4), f * Math.PI / 10);
  star(p, 16, 16, 3, 6, P('bone', 4), f * Math.PI / 10);
  for (let i = 0; i < 3; i++) { const a = f * 0.8 + i * 2.1; sparkle(p, Math.round(16 + Math.cos(a) * 13), Math.round(16 + Math.sin(a) * 13), P('bone', 4)); }
  p.outline(P('fire', 1));
}];
S.weapon_twang_gun = [52, 24, 1, (p) => { inst2D(p, 'banjo', 26, 12, 50, -0.25); p.outline(INK); }];
S.weapon_low_end = [64, 26, 1, (p) => { inst2D(p, 'bass', 32, 13, 62, -0.25); p.outline(INK); }];

// ---------- props ----------
S.amp_stack = [44, 88, 1, (p) => {
  const cab = (y, h) => {
    p.rect(2, y, 40, h, (x, yy, i, j) => (i < 2 || j < 2 || i > 37 || j > h - 3 ? P('grey', i < 2 || j < 2 ? 2 : 0) : ((x + yy) % 2 ? P('grey', 2) : P('wood', 1))));
    for (const [x, yy] of [[2, y], [38, y], [2, y + h - 4], [38, y + h - 4]]) p.rect(x, yy, 4, 4, P('metal', 3));
    p.hline(4, 39, y + 2, P('bone', 2)); p.hline(4, 39, y + h - 3, P('bone', 2));
  };
  cab(53, 35); cab(22, 30);
  p.rect(0, 2, 44, 18, (x, y, i, j) => P('grey', j < 2 ? 2 : 1));
  p.rect(3, 5, 38, 6, P('gold', 2)); for (let i = 0; i < 6; i++) p.ellipse(7 + i * 6, 8, 1.5, 1.5, P('grey', 0));
  text(p, 'AMP', 4, 13, P('gold', 3)); p.rect(36, 13, 3, 3, P('red', 4));
  p.hline(16, 28, 0, P('grey', 3)); p.vline(16, 0, 2, P('grey', 3)); p.vline(28, 0, 2, P('grey', 3));
  p.outline(INK);
}];
S.drum_kit = [96, 64, 1, (p) => {
  const cym = (cx, cy, r) => { p.ellipse(cx, cy, r, r * 0.28, (x, y, dx, dy) => P('gold', dy < 0 ? 4 : 2)); p.vline(cx, cy + 1, 62, P('metal', 3)); };
  cym(14, 12, 13); cym(84, 10, 14); cym(10, 30, 9);
  p.ellipse(10, 32, 9, 2.2, P('gold', 3));
  // toms
  for (const [cx, cy] of [[36, 24], [60, 24]]) { p.rect(cx - 9, cy, 18, 12, (x, y, i) => P('purple', i < 4 ? 3 : 2)); p.ellipse(cx, cy, 9, 3, P('bone', 3)); }
  p.rect(70, 34, 20, 26, (x, y, i) => P('purple', i < 5 ? 3 : 2)); p.ellipse(80, 34, 10, 3, P('bone', 3)); // floor tom
  p.rect(14, 38, 20, 9, (x, y, i) => P('metal', i < 4 ? 4 : 3)); p.ellipse(24, 38, 10, 3, P('bone', 4)); // snare
  // bass drum
  p.ellipse(48, 46, 17, 17, (x, y, dx, dy, d) => (d > 0.82 ? P('purple', 1) : d > 0.72 ? P('metal', 3) : P('bone', dy < -0.2 && dx < 0 ? 4 : 3)));
  text(p, 'STICKY', 37, 42, P('pink', 2)); text(p, 'FLOOR', 39, 48, P('pink', 2));
  p.outline(INK);
}];
S.mic_stand = [20, 68, 1, (p) => {
  p.line(10, 58, 2, 66, P('metal', 2), 2); p.line(10, 58, 18, 66, P('metal', 2), 2); p.vline(10, 58, 67, P('metal', 1));
  p.rect(9, 22, 2, 38, (x, y, i) => P('metal', i ? 2 : 4));
  p.line(10, 22, 4, 13, P('metal', 3), 2);
  p.ellipse(4, 9, 3.5, 4.5, (x, y, dx, dy) => (((x + y) % 2) ? P('metal', 4) : P('metal', 2)));
  p.rect(3, 13, 3, 3, P('grey', 0));
  p.outline(INK);
}];
S.bar_stool = [24, 36, 1, (p) => {
  p.ellipse(12, 5, 11, 4.5, (x, y, dx, dy) => P('red', dy < -0.2 ? 4 : dy > 0.4 ? 1 : 3));
  p.rect(1, 5, 22, 3, P('red', 1));
  p.rect(11, 9, 3, 24, (x, y, i) => P('metal', i === 0 ? 4 : 2));
  p.ellipse(12.5, 24, 8, 2, (x, y, dx, dy, d) => (d > 0.45 ? P('metal', 3) : null));
  p.ellipse(12.5, 33, 9, 2.5, P('metal', 2));
  p.outline(INK);
}];
S.table = [46, 36, 1, (p) => {
  p.ellipse(23, 10, 21, 6, (x, y, dx, dy) => P('wood', dy < -0.1 ? 3 : 2)); p.rect(2, 10, 42, 3, P('wood', 1));
  p.rect(21, 13, 4, 19, (x, y, i) => P('metal', i ? 1 : 3)); p.ellipse(23, 32, 11, 3, P('metal', 1));
  p.rect(10, 0, 6, 9, (x, y, i, j) => (j < 2 ? P('bone', 4) : P('gold', i ? 3 : 4)));
  p.rect(30, 3, 4, 6, P('lime', 2)); p.rect(31, 0, 2, 3, P('lime', 1));
  p.outline(INK);
}];
S.disco_ball = [32, 40, 4, (p, f) => {
  p.vline(16, 0, 7, P('metal', 2));
  p.ellipse(16, 22, 14, 14, (x, y, dx, dy, d) => {
    const lon = Math.floor((Math.atan2(dx, Math.sqrt(Math.max(0, 1 - d))) * 6 / Math.PI + f * 0.5 + 12)) , lat = Math.floor((y - 8) / 3);
    if ((y - 8) % 3 === 0 || ((x + f) % 3 === 0)) return P('grey', 1);
    const k = (lon * 7 + lat * 3) % 5; const lit = -(dx * 0.6 + dy * 0.8) + (k - 2) * 0.25;
    return lit > 0.7 ? P('bone', 4) : lit > 0.2 ? P('lilac', 3) : lit > -0.4 ? P('metal', 3) : P('metal', 1);
  });
  sparkle(p, [8, 20, 24, 12][f], [15, 12, 26, 30][f], P('bone', 4));
  p.outline(INK);
}];
S.toilet = [26, 32, 1, (p) => {
  p.rect(4, 2, 18, 10, (x, y, i, j) => P('bone', i < 3 ? 4 : i > 14 ? 2 : 3)); p.rect(3, 1, 20, 2, P('bone', 4));
  p.ellipse(13, 16, 10, 4, P('bone', 4)); p.ellipse(13, 16, 7, 2.5, P('teal', 2));
  p.poly([[5, 18], [21, 18], [18, 31], [8, 31]], (x, y) => P('bone', x < 11 ? 3 : 2));
  p.rect(18, 5, 3, 2, P('metal', 4));
  p.outline(INK);
}];
S.neon_sign = [48, 28, 2, (p, f) => {
  p.rect(0, 0, 48, 28, (x, y, i, j) => (i === 0 || j === 0 || i === 47 || j === 27 ? P('grey', 2) : P('grey', 0)));
  const tube = new Pix(48, 28); text(tube, 'ROCK', 5, 5, P('pink', 4), 2);
  if (f) for (let y = 0; y < 28; y++) for (let x = 29; x < 37; x++) if (tube.alpha(x, y)) tube.set(x, y, P('pink', 1));
  const halo = tube.clone(); halo.outline(P('pink', 2));
  p.blit(halo, 0, 0); p.blit(tube, 0, 0);
  text(p, 'N ROLL', 12, 19, P('cyan', 4));
  p.outline(INK);
}];
S.speaker = [32, 48, 1, (p) => {
  p.rect(1, 1, 30, 46, (x, y, i, j) => P('grey', i < 2 || j < 2 ? 2 : 1));
  p.ellipse(16, 30, 11, 11, (x, y, dx, dy, d) => (d > 0.8 ? P('grey', 3) : d < 0.15 ? P('grey', 3) : P('grey', d > 0.5 ? 0 : 1)));
  p.poly([[6, 6], [26, 6], [21, 15], [11, 15]], P('grey', 0)); p.rect(14, 9, 4, 4, P('metal', 3));
  for (const [x, y] of [[2, 2], [28, 2], [2, 44], [28, 44]]) p.rect(x, y, 2, 2, P('metal', 4));
  p.outline(INK);
}];
S.van = [160, 96, 1, (p) => {
  p.poly([[4, 30], [8, 14], [118, 12], [128, 14], [146, 36], [156, 44], [156, 78], [4, 78]], (x, y) => P('purple', y < 20 ? 3 : y > 68 ? 1 : 2));
  p.poly([[121, 18], [129, 18], [142, 38], [121, 38]], P('ghoul', 2)); p.line(123, 20, 130, 34, P('ghoul', 4));
  for (const x of [20, 52, 84]) p.rect(x, 20, 26, 16, (a, b, i, j) => (j < 3 || i < 2 ? P('ghoul', 1) : P('ghoul', 0)));
  // flame decal
  for (let x = 10; x < 120; x += 12) p.poly([[x, 66], [x + 16, 66], [x + 22, 52 + (x % 3) * 3], [x + 10, 60]], (a, b) => P(b < 58 ? 'gold' : 'fire', b < 58 ? 3 : 3));
  p.rect(4, 64, 152, 3, P('fire', 2));
  text(p, 'SHRED DEAD', 26, 42, P('gold', 4), 2); text(p, 'WORLD TOUR', 40, 54, P('bone', 4));
  p.rect(146, 56, 10, 6, P('gold', 4)); p.rect(4, 56, 5, 6, P('red', 3));
  for (const cx of [32, 126]) { p.ellipse(cx, 80, 13, 13, P('grey', 0)); p.ellipse(cx, 80, 6, 6, P('metal', 3)); p.ellipse(cx, 80, 2, 2, P('metal', 1)); }
  p.rect(30, 4, 70, 8, (x, y, i, j) => (i % 10 === 0 ? P('metal', 2) : j === 0 ? P('metal', 4) : null)); // roof rack
  p.rect(40, 0, 18, 8, P('grey', 1)); p.rect(62, 2, 14, 6, P('wood', 2)); // gear on the roof
  p.outline(INK);
}];
S.crate = [32, 32, 1, (p) => {
  p.rect(1, 1, 30, 30, (x, y, i, j) => P('grey', i < 2 || j < 2 ? 2 : 1));
  for (let i = 1; i < 31; i++) { p.set(i, 15, P('metal', 3)); p.set(i, 16, P('metal', 1)); }
  for (const [x, y] of [[1, 1], [25, 1], [1, 25], [25, 25]]) p.rect(x, y, 6, 6, (a, b, i, j) => P('metal', i + j < 4 ? 4 : 3));
  p.rect(12, 6, 8, 4, P('metal', 3)); text(p, 'FRAGILE', 2, 20, P('bone', 3));
  p.outline(INK);
}];
S.trash_can = [28, 36, 1, (p) => {
  p.poly([[4, 10], [24, 10], [22, 35], [6, 35]], (x, y) => P('metal', x < 10 ? 3 : (x % 4 === 0 ? 1 : 2)));
  p.ellipse(10, 12, 3, 2, P('lime', 3)); p.rect(16, 5, 6, 6, P('bone', 3)); p.rect(18, 2, 2, 4, P('gold', 3));
  p.poly([[1, 8], [26, 3], [27, 6], [2, 11]], P('metal', 3)); p.rect(12, 3, 4, 3, P('metal', 2));
  p.outline(INK);
}];

S.coat_rack = [40, 80, 1, (p) => {
  p.line(20, 72, 6, 79, P('wood', 1), 2); p.line(20, 72, 34, 79, P('wood', 1), 2); p.line(20, 72, 20, 79, P('wood', 1), 2);
  p.rect(19, 6, 3, 68, (x, y, i) => P('wood', i ? 2 : 3)); p.ellipse(20.5, 5, 3, 3, P('gold', 3));
  for (const s of [-1, 1]) p.line(20, 12, 20 + s * 9, 8, P('wood', 3), 2);
  // hanging coats: a leather jacket, a flannel, a denim jacket with a pin
  const coat = (x, top, w, h, fill) => { p.poly([[x - w / 2 + 2, top], [x + w / 2 - 2, top], [x + w / 2, top + h], [x - w / 2, top + h]], fill); p.vline(x, top + 2, top + h - 1, P('ink', 0)); };
  coat(11, 10, 14, 34, (x, y) => P('grey', x < 9 ? 2 : 1));
  coat(29, 10, 14, 30, (x, y) => P('red', 2 + (((x % 6) < 2 || (y % 6) < 2) ? -1 : 0)));
  coat(20, 14, 12, 24, (x, y) => P('denim', x < 18 ? 3 : 2)); p.set(17, 22, P('pink', 4)); p.set(22, 26, P('gold', 4));
  p.ellipse(20.5, 10, 5, 2.5, P('red', 3)); // a scarf hook
  p.outline(INK);
}];
S.mixing_desk = [64, 40, 1, (p) => {
  p.poly([[2, 12], [62, 12], [64, 26], [0, 26]], (x, y) => P('grey', y < 15 ? 3 : 2));
  p.rect(0, 26, 64, 14, (x, y, i, j) => P('grey', j < 2 ? 1 : 0));
  for (let i = 0; i < 12; i++) { const x = 5 + i * 5; p.vline(x, 14, 24, P('grey', 0)); p.rect(x - 1, 16 + ((i * 7) % 7), 3, 2, P('bone', 4)); p.set(x, 13, [P('lime', 4), P('gold', 4), P('red', 4)][i % 3]); }
  for (let i = 0; i < 8; i++) p.set(8 + i * 7, 29, P('cyan', 4));
  p.rect(22, 2, 20, 10, P('grey', 1)); p.rect(23, 3, 18, 8, (x, y, i, j) => (j > 7 - (i % 7) ? P('lime', 3) : P('cyan', 0))); // meter screen
  p.rect(4, 31, 10, 6, P('bone', 3)); text(p, 'MIX', 3, 32, P('red', 2));
  p.outline(INK);
}];

// ---------- projectiles & effects (fullbright) ----------
S.bolt_chord = [24, 24, 3, (p, f) => {
  glowDisc(p, 12, 12, 10, 'pink');
  p.ellipse(12, 12, 4.5, 4.5, P('bone', 4));
  const r = rng('bolt' + f); for (let i = 0; i < 4; i++) { let x = 12, y = 12; const a = r() * 6.28; for (let j = 0; j < 9; j++) { x += Math.cos(a) * 1.2 + (r() - 0.5) * 1.5; y += Math.sin(a) * 1.2 + (r() - 0.5) * 1.5; p.set(Math.round(x), Math.round(y), P('gold', 4)); } }
}];
S.note_pellet = [12, 14, 2, (p, f) => { note(p, 1, 1, P('gold', 4)); if (f) p.ellipse(3.5, 10.5, 1, 1, P('bone', 4)); p.outline(P('fire', 2)); }];
S.bass_wave = [48, 32, 3, (p, f) => {
  const r = 10 + f * 5;
  p.ellipse(24, 16, r + 3, r * 0.6 + 2, (x, y, dx, dy, d) => (d > 0.72 ? P('purple', d > 0.9 ? 3 : 4) : d > 0.6 ? (dith(x, y) < 0.5 ? P('lilac', 4) : null) : null));
  p.ellipse(24, 16, r * 0.5, r * 0.3, (x, y, dx, dy, d) => (d > 0.6 ? P('lilac', 4) : null));
}];
S.enemy_arpeggio = [14, 14, 2, (p, f) => {
  const pts = f ? [[7, 0], [13, 7], [7, 13], [1, 7]] : [[7, 1], [12, 7], [7, 12], [2, 7]];
  p.poly(pts, P('pink', 3)); p.poly(pts.map(([x, y]) => [7 + (x - 7) * 0.5, 7 + (y - 7) * 0.5]), P('bone', 4));
  p.outline(P('pink', 1));
}];
S.enemy_bent_note = [16, 18, 2, (p, f) => { glowDisc(p, 6, 12, 5, 'cyan'); note(p, 2 + f, 2, P('cyan', 4), true); p.outline(P('ghoul', 1)); }];
S.enemy_flame = [24, 32, 3, (p, f) => { flame(p, 12, 31, 20, 28, 'ef' + f); p.ellipse(12, 24, 6, 6, P('fire', 4)); p.ellipse(12, 25, 3, 3, P('bone', 4)); }];
S.fx_puff = [24, 24, 4, (p, f) => {
  const r = rng('puff'); const rad = 4 + f * 2.5;
  for (let i = 0; i < 5; i++) { const a = i * 1.3, d = rad * 0.5; p.ball(12 + Math.cos(a) * d, 12 + Math.sin(a) * d, rad * 0.6, rad * 0.6, 'grey', 3 - (f > 2 ? 1 : 0)); }
  if (f === 3) for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (dith(x, y) < 0.5) p.clear(x, y);
}];
S.fx_spark = [16, 16, 3, (p, f) => {
  const L = [3, 6, 7][f];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4 * (f % 2); p.line(8, 8, 8 + Math.cos(a) * L, 8 + Math.sin(a) * L, P(f === 2 ? 'fire' : 'gold', f === 2 ? 3 : 4)); }
  if (f < 2) p.ellipse(8, 8, 2, 2, P('bone', 4));
}];
S.fx_picks = [32, 32, 4, (p, f) => {
  const r = rng('fxp'); const cols = ['pink', 'gold', 'cyan', 'lime', 'red'];
  for (let i = 0; i < 9; i++) { const a = r() * 6.28, d = 3 + f * 3.5 * (0.6 + r() * 0.4); pick(p, 15 + Math.cos(a) * d, 14 + Math.sin(a) * d + f * f * 0.5, cols[i % 5], (i + f) % 4); }
}];
S.fx_glitter = [32, 32, 4, (p, f) => {
  const r = rng('glit'); const cols = ['pink', 'gold', 'cyan', 'bone', 'lime'];
  for (let i = 0; i < 18; i++) { const a = r() * 6.28, d = 2 + f * 4 * (0.4 + r() * 0.6); const x = Math.round(16 + Math.cos(a) * d), y = Math.round(16 + Math.sin(a) * d + f); if (i % 3 === 0 && f < 3) sparkle(p, x, y, P(cols[i % 5], 4)); else p.set(x, y, P(cols[i % 5], 4)); }
}];
S.fx_hairspray = [32, 32, 4, (p, f) => {
  const r = rng('hs'); const rad = 5 + f * 3;
  for (let i = 0; i < 6; i++) { const a = r() * 6.28, d = rad * 0.55 * r(); p.ball(16 + Math.cos(a) * d, 16 + Math.sin(a) * d - f, rad * 0.55, rad * 0.5, i % 2 ? 'pink' : 'bone', 3); }
  if (f >= 2) for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (dith(x, y) < (f - 1) * 0.3) p.clear(x, y);
}];

// things that stand on the floor get their lowest pixel on the bottom row (the feet line)
const CENTRED = /^(fx_|enemy_)|^(bolt_chord|note_pellet|bass_wave)$/;
function ground(p) {
  let low = -1;
  for (let y = p.h - 1; y >= 0 && low < 0; y--) for (let x = 0; x < p.w; x++) if (p.alpha(x, y)) { low = y; break; }
  const dy = p.h - 1 - low; if (low < 0 || !dy) return p;
  const q = new Pix(p.w, p.h); q.blit(p, 0, dy); return q;
}
function generate() {
  const prefixes = [];
  for (const name of Object.keys(S)) {
    if (require('./pix').blenderOwns(name)) continue; // made by blender/render.py from art/blender/<name>.blend
    const [w, h, frames, draw] = S[name];
    for (let f = 0; f < frames; f++) { let p = new Pix(w, h); draw(p, f); if (!CENTRED.test(name)) p = ground(p); save(`sprites/${name}/idle_0_${f}.png`, p); }
    prefixes.push(`sprites/${name}/`);
  }
  return prefixes;
}
module.exports = { generate, S, inst2D, star, glowDisc, note, ground };
