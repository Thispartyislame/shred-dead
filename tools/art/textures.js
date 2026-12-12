// 64x64 tileable wall/floor/ceiling textures for The Sticky Floor nightclub.
'use strict';
const { Pix, P, INK, rng, noise2, dith, text, textWidth, save } = require('./pix');
const { darker } = require('./doll');

function tex(fill) { const p = new Pix(64, 64); p.wrap = true; if (fill) p.fill(fill); return p; }
function shade(p, x, y, k) { let c = p.get(x, y); for (let i = 0; i < k; i++) c = darker(c); p.set(x, y, c); }
function grime(p, seed, amt, fromBottom) {
  const n = noise2(seed, 8);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    let v = n(x / 8, y / 8) * amt; if (fromBottom) v += (y / 64) * fromBottom;
    if (v > 0.55 + dith(x, y) * 0.3) shade(p, x, y, 1);
  }
}
function speckle(p, seed, n, col) { const r = rng(seed); for (let i = 0; i < n; i++) p.set(r() * 64 | 0, r() * 64 | 0, typeof col === 'function' ? col(r) : col); }

function bricks(p, ramp, lv, seed, bw, bh, mortar) {
  const r = rng(seed); bw = bw || 16; bh = bh || 8;
  for (let row = 0; row < 64 / bh; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let b = 0; b < 64 / bw; b++) {
      const l = lv + (r() < 0.25 ? -1 : r() < 0.15 ? 1 : 0); const x0 = b * bw + off, y0 = row * bh;
      for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
        const x = x0 + i, y = y0 + j;
        if (j === bh - 1 || i === bw - 1) { p.set(x, y, mortar || P(ramp, 0)); continue; }
        let s = l; if (j === 0) s += 1; if (j === bh - 2) s -= 1;
        if (r() < 0.06) s -= 1;
        p.set(x, y, P(ramp, s));
      }
      if (r() < 0.3) { const cx = x0 + 2 + r() * (bw - 5) | 0; p.set(cx, y0 + 1, P(ramp, 0)); p.set(cx + 1, y0 + 1, P(ramp, 0)); }
    }
  }
}

const T = {};
T.brick_black = () => { const p = tex(); bricks(p, 'grey', 2, 'bb', 16, 8, P('ink', 0)); grime(p, 'bbg', 1, 0.2); return p; };
T.alley_brick = () => {
  const p = tex(); bricks(p, 'brick', 2, 'ab', 16, 8, P('grey', 1)); grime(p, 'abg', 1.1, 0.4);
  const r = rng('drip'); for (let i = 0; i < 5; i++) { const x = r() * 64 | 0, l = 6 + r() * 20 | 0; for (let y = 0; y < l; y++) shade(p, x, y, 1); }
  return p;
};
T.cinder_block = () => { const p = tex(); bricks(p, 'grey', 3, 'cb', 32, 16, P('grey', 1)); speckle(p, 'cbs', 160, r => P('grey', r() < 0.5 ? 2 : 4)); grime(p, 'cbg', 0.9, 0.3); return p; };

T.poster_wall = () => {
  const p = T.brick_black(); const r = rng('posters');
  const posters = [
    { x: 2, y: 4, w: 22, h: 30, bg: ['pink', 2], fg: ['bone', 4], art: 'skull', t: 'SHRED' },
    { x: 28, y: 10, w: 20, h: 26, bg: ['cyan', 1], fg: ['gold', 4], art: 'bolt', t: 'LIVE' },
    { x: 50, y: 30, w: 22, h: 30, bg: ['gold', 3], fg: ['ink', 0], art: 'guitar', t: 'ROCK' },
    { x: 10, y: 38, w: 20, h: 24, bg: ['lime', 1], fg: ['pink', 4], art: 'eye', t: 'DOOM' },
    { x: 33, y: 40, w: 14, h: 18, bg: ['bone', 3], fg: ['red', 2], art: 'x', t: 'NO' }
  ];
  for (const q of posters) {
    for (let j = 0; j < q.h; j++) for (let i = 0; i < q.w; i++) {
      if ((i === q.w - 1 && j < 3) || (j === q.h - 1 && i > q.w - 5 && (i + j) % 2)) continue; // torn bits
      p.set(q.x + i, q.y + j, P(q.bg[0], q.bg[1] + (j < 2 ? 1 : 0) - (i === q.w - 1 || j === q.h - 1 ? 1 : 0)));
    }
    const fg = P(q.fg[0], q.fg[1]); const cx = q.x + q.w / 2, cy = q.y + q.h / 2 + 2;
    if (q.art === 'skull') { p.ellipse(cx, cy, 6, 5, fg); p.rect(cx - 3, cy + 4, 6, 3, fg); p.rect(cx - 4, cy - 1, 3, 3, P(q.bg[0], 0)); p.rect(cx + 1, cy - 1, 3, 3, P(q.bg[0], 0)); }
    if (q.art === 'bolt') p.poly([[cx + 2, cy - 8], [cx - 5, cy + 1], [cx, cy + 1], [cx - 3, cy + 9], [cx + 5, cy - 2], [cx, cy - 2]], fg);
    if (q.art === 'guitar') { p.ellipse(cx - 3, cy + 4, 5, 4, fg); p.line(cx - 2, cy + 3, cx + 6, cy - 8, fg, 2); }
    if (q.art === 'eye') { p.ellipse(cx, cy, 7, 4, fg); p.ellipse(cx, cy, 2.5, 2.5, P('ink', 0)); }
    if (q.art === 'x') { p.line(cx - 4, cy - 4, cx + 4, cy + 4, fg, 2); p.line(cx + 4, cy - 4, cx - 4, cy + 4, fg, 2); }
    const tw = textWidth(q.t); text(p, q.t, Math.round(cx - tw / 2), q.y + 2, fg);
    p.set(q.x + 1, q.y + 1, P('metal', 4)); p.set(q.x + q.w - 2, q.y + 1, P('metal', 4));
  }
  grime(p, 'pwg', 0.8, 0.25);
  return p;
};

T.stage_boards = () => {
  const p = tex(); const r = rng('sb');
  for (let row = 0; row < 8; row++) {
    const seam = (r() * 48 + 8) | 0; const l = 1 + (r() < 0.3 ? 1 : 0);
    for (let j = 0; j < 8; j++) for (let x = 0; x < 64; x++) {
      const y = row * 8 + j;
      if (j === 7) { p.set(x, y, P('ink', 0)); continue; }
      if (x === seam || x === (seam + 32) % 64) { p.set(x, y, P('wood', 0)); continue; }
      const grain = Math.sin(x * 0.4 + row * 3 + Math.sin(x * 0.11 + row) * 2) > 0.75;
      p.set(x, y, P('wood', l + (j === 0 ? 1 : 0) - (grain ? 1 : 0)));
    }
    p.set(seam + 2, row * 8 + 3, P('metal', 3)); p.set(seam - 3, row * 8 + 3, P('metal', 3));
  }
  // gaffer tape marks
  p.line(40, 12, 50, 18, P('bone', 3), 2); p.line(50, 12, 40, 18, P('bone', 3), 2);
  p.rect(6, 44, 12, 2, P('cyan', 3));
  grime(p, 'sbg', 0.7);
  return p;
};

T.checker_floor = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const w = ((x >> 4) + (y >> 4)) % 2 === 0; const ix = x & 15, iy = y & 15;
    let l = w ? 3 : 1; if (ix === 0 || iy === 0) l += 1; if (ix === 15 || iy === 15) l -= 1;
    p.set(x, y, w ? P('bone', l) : P('grey', l));
  }
  const r = rng('cf'); for (let i = 0; i < 9; i++) { const x = r() * 64, y = r() * 64; p.line(x, y, x + r() * 8 - 4, y + r() * 3, P('grey', 2)); }
  grime(p, 'cfg', 0.8);
  return p;
};

T.carpet_sticky = () => {
  const p = tex(P('purple', 1)); const r = rng('cs');
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (dith(x, y) < 0.18) p.set(x, y, P('purple', 0));
  const shapes = [['pink', 3], ['cyan', 3], ['gold', 3]];
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
    const x = gx * 16 + (gy % 2) * 8 + 4, y = gy * 16 + 4; const [rp, lv] = shapes[(gx + gy) % 3];
    if ((gx + gy) % 3 === 0) p.poly([[x, y + 6], [x + 3, y], [x + 6, y + 6]], P(rp, lv));
    else if ((gx + gy) % 3 === 1) { for (let i = 0; i < 7; i++) p.set(x + i, y + 3 + Math.round(Math.sin(i * 1.2) * 2), P(rp, lv)); }
    else p.ellipse(x + 3, y + 3, 2.5, 2.5, P(rp, lv));
  }
  // stains and gum
  const n = noise2('stain', 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (n(x / 16, y / 16) > 0.72) shade(p, x, y, 1);
  for (let i = 0; i < 5; i++) p.set(r() * 64 | 0, r() * 64 | 0, P('bone', 2));
  return p;
};

T.bar_wood = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const ix = x & 15; let l = 2;
    if (ix === 0) l = 0; else if (ix === 1) l = 3; else if (ix === 15) l = 1;
    if (Math.sin(y * 0.3 + x * 1.7 + Math.sin(y * 0.07 + x) * 3) > 0.8) l -= 1;
    p.set(x, y, P('wood', l));
  }
  for (let x = 0; x < 64; x++) { p.set(x, 0, P('gold', 4)); p.set(x, 1, P('gold', 3)); p.set(x, 2, P('gold', 1)); for (let y = 58; y < 64; y++) p.set(x, y, P('wood', y === 58 ? 0 : 1)); }
  for (let x = 4; x < 64; x += 16) p.ellipse(x + 4, 30, 2.5, 4, (a, b, dx, dy) => P('wood', dy < 0 ? 3 : 1));
  return p;
};
T.bar_top = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, P('wood', 1 + (Math.sin(x * 0.15 + Math.sin(y * 0.4) * 1.5) > 0.6 ? 1 : 0) - (Math.sin(y * 1.3 + x * 0.05) > 0.85 ? 1 : 0)));
  for (const [x, y, r] of [[18, 20, 6], [44, 40, 5], [24, 48, 4]]) for (let a = 0; a < 40; a++) p.set(Math.round(x + Math.cos(a / 40 * 6.28) * r), Math.round(y + Math.sin(a / 40 * 6.28) * r), P('wood', 3));
  p.rect(40, 10, 9, 9, P('bone', 3)); text(p, 'B', 43, 12, P('red', 2));
  return p;
};
T.bar_mirror = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const streak = ((x + y) % 32) < 3 || ((x + y + 9) % 32) < 1;
    p.set(x, y, P('ghoul', streak ? 3 : (y < 32 ? 2 : 1)));
  }
  const r = rng('bottles'); const cols = ['lime', 'gold', 'red', 'cyan', 'bone', 'wood', 'pink'];
  for (const sy of [26, 56]) {
    p.rect(0, sy, 64, 3, (x, y, i, j) => P('wood', j === 0 ? 3 : 1));
    for (let x = 1; x < 62;) {
      const w = 4 + (r() * 3 | 0), h = 10 + (r() * 8 | 0), c = cols[r() * cols.length | 0];
      p.rect(x, sy - h + 5, w, h - 5, (a, b, i) => P(c, i === 0 ? 3 : i === w - 1 ? 1 : 2));
      p.rect(x + (w >> 1) - 1, sy - h, 2, 5, P(c, 1)); p.set(x + (w >> 1) - 1, sy - h, P('metal', 3));
      p.rect(x + 1, sy - h + 9, w - 2, 3, P('bone', 3));
      x += w + 1 + (r() * 2 | 0);
    }
  }
  return p;
};

T.tile_bathroom = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const ix = x & 7, iy = y & 7; let c = P('bone', 3);
    if (ix === 7 || iy === 7) c = P('bone', 1); else if (ix === 0 || iy === 0) c = P('bone', 4);
    p.set(x, y, c);
  }
  p.rect(16, 24, 7, 7, P('teal', 3)); p.rect(40, 8, 7, 7, P('teal', 3)); // odd replacement tiles
  p.line(33, 40, 38, 47, P('grey', 2)); p.line(38, 47, 36, 52, P('grey', 2));
  text(p, 'ROCK', 6, 46, P('pink', 2)); p.line(5, 53, 22, 53, P('pink', 2));
  grime(p, 'tbg', 0.6, 0.7);
  return p;
};
T.floor_bathroom = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const ix = x & 3, iy = y & 3; const w = ((x >> 2) + (y >> 2)) % 2;
    p.set(x, y, ix === 3 || iy === 3 ? P('grey', 2) : w ? P('bone', 3) : P('teal', 2));
  }
  grime(p, 'fbg', 1.1);
  const n = noise2('puddle', 4); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (n(x / 16, y / 16) > 0.78) p.set(x, y, P('gold', 2));
  return p;
};
T.stall_metal = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, P('teal', 2 + ((x + y * 0.3) % 22 < 3 ? 1 : 0)));
  for (let i = 0; i < 64; i++) { p.set(i, 0, P('teal', 4)); p.set(i, 63, P('teal', 0)); }
  for (const [x, y] of [[3, 3], [60, 3], [3, 60], [60, 60]]) p.set(x, y, P('metal', 4));
  const r = rng('scratch'); for (let i = 0; i < 7; i++) { const x = 8 + r() * 48, y = 8 + r() * 48; p.line(x, y, x + r() * 10 - 5, y + r() * 6 - 3, P('teal', 4)); }
  text(p, 'SHRED', 8, 14, P('ink', 0)); text(p, '4 EVA', 10, 21, P('ink', 0));
  text(p, 'BOO', 38, 40, P('red', 3));
  grime(p, 'smg', 0.6, 0.3);
  return p;
};

T.asphalt = () => {
  const p = tex(); const n = noise2('asph', 16);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, P('grey', 1 + (n(x / 4, y / 4) + dith(x, y) * 0.4 > 0.85 ? 1 : 0) - (n(x / 4 + 3, y / 4) > 0.8 ? 1 : 0)));
  const r = rng('crack'); let x = 5, y = 10; for (let i = 0; i < 40; i++) { p.set(x, y, P('ink', 0)); x += r() < 0.6 ? 1 : 0; y += r() < 0.5 ? 1 : r() < 0.5 ? -1 : 0; }
  for (let i = 0; i < 4; i++) p.set(r() * 64 | 0, r() * 64 | 0, P('bone', 2));
  return p;
};
T.concrete = () => {
  const p = tex(); const n = noise2('conc', 8);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, P('grey', 2 + (n(x / 8, y / 8) + dith(x, y) * 0.3 > 0.85 ? 1 : 0)));
  speckle(p, 'concs', 120, r => P('grey', r() < 0.5 ? 1 : 3));
  const o = noise2('oil', 4); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (o(x / 16, y / 16) > 0.78) shade(p, x, y, 1);
  p.line(0, 31, 63, 32, P('grey', 1));
  return p;
};

T.dock_door = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const k = y % 6; p.set(x, y, P('metal', k === 0 ? 4 : k === 1 ? 3 : k === 5 ? 1 : 2)); }
  for (let y = 54; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, ((x + y) >> 2) % 2 ? P('gold', 3) : P('ink', 0));
  p.rect(14, 20, 36, 9, P('metal', 1)); text(p, 'LOAD IN', 18, 22, P('gold', 3));
  p.rect(28, 48, 8, 4, P('grey', 1)); p.rect(30, 49, 4, 2, P('gold', 4)); // lock
  grime(p, 'ddg', 0.6, 0.3);
  return p;
};
T.metal_door = () => {
  const p = tex(P('grey', 1));
  p.rect(4, 0, 56, 64, (x, y, i) => P('metal', i < 2 ? 3 : i > 53 ? 1 : 2));
  p.rect(22, 8, 20, 14, P('grey', 0)); p.rect(23, 9, 18, 12, (x, y) => ((x + y) % 4 === 0 ? P('metal', 3) : P('ghoul', 1)));
  p.rect(8, 34, 48, 4, (x, y, i, j) => P('metal', j === 0 ? 4 : 2)); p.rect(10, 38, 3, 3, P('metal', 1)); p.rect(51, 38, 3, 3, P('metal', 1));
  p.rect(48, 26, 6, 6, P('red', 2)); text(p, '!', 49, 26, P('bone', 4));
  grime(p, 'mdg', 0.6, 0.4);
  return p;
};
T.wood_door = () => {
  const p = tex(P('grey', 1));
  p.rect(5, 0, 54, 64, (x, y, i) => P('wood', i < 2 ? 3 : i > 51 ? 1 : 2));
  for (const [x, y, w, h] of [[10, 6, 44, 22], [10, 34, 44, 26]]) { p.rect(x, y, w, h, (a, b, i, j) => P('wood', i === 0 || j === 0 ? 1 : i === w - 1 || j === h - 1 ? 3 : 2)); }
  p.ellipse(50, 32, 2.5, 2.5, (x, y, dx, dy) => P('gold', dy < 0 ? 4 : 2));
  // star plaque
  const cx = 32, cy = 17, pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.5 : 8; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  p.poly(pts, P('gold', 3));
  return p;
};
T.front_doors = () => {
  const p = tex(P('metal', 1));
  for (const x0 of [2, 33]) {
    p.rect(x0, 0, 29, 64, (x, y, i) => P('metal', i < 2 ? 4 : i > 26 ? 1 : 2));
    p.rect(x0 + 4, 4, 21, 50, (x, y, i, j) => (((i + j) % 18) < 2 ? P('ghoul', 2) : j > 30 ? P('purple', 0) : P('ghoul', 0)));
    p.ellipse(x0 + 14, 30, 5, 3, P('gold', 4)); // street light glow outside
    p.rect(x0 + 4, 40, 21, 3, P('metal', 4));
  }
  p.rect(37, 12, 14, 18, P('gold', 3)); text(p, 'TO', 39, 14, P('ink', 0)); text(p, 'NITE', 37, 21, P('red', 2));
  text(p, 'PUSH', 7, 56, P('bone', 4)); text(p, 'PUSH', 39, 56, P('bone', 4));
  return p;
};

T.ceiling_tiles = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const ix = x & 31, iy = y & 31; let c = P('bone', 2);
    if (ix === 0 || iy === 0) c = P('metal', 2); else if ((x * 7 + y * 13) % 11 === 0) c = P('bone', 1);
    p.set(x, y, c);
  }
  for (const [x, y, r] of [[45, 14, 8], [14, 46, 5]]) p.ellipse(x, y, r, r * 0.8, (a, b, dx, dy, d) => (d > 0.7 ? P('wood', 3) : P('bone', 1)));
  return p;
};
T.ceiling_black = () => {
  const p = tex(P('grey', 0)); speckle(p, 'cbk', 60, P('grey', 1));
  for (let x = 0; x < 64; x++) { for (let j = 0; j < 4; j++) p.set(x, 18 + j, P('metal', [1, 3, 2, 0][j])); for (let j = 0; j < 8; j++) p.set(x, 40 + j, P('grey', j < 2 ? 2 : j > 6 ? 0 : 1)); }
  for (let x = 6; x < 64; x += 16) p.rect(x, 17, 2, 6, P('metal', 4));
  return p;
};
T.acoustic_foam = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const cx = x >> 4, cy = y >> 4, ix = x & 15, iy = y & 15, vert = (cx + cy) % 2;
    const k = vert ? ix % 4 : iy % 4;
    p.set(x, y, P('purple', k === 0 ? 2 : k === 3 ? 0 : 1));
  }
  return p;
};
T.curtain_red = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const f = Math.sin(x / 64 * Math.PI * 2 * 5 + Math.sin(y * 0.05) * 0.3);
    p.set(x, y, P('red', f > 0.6 ? 3 : f > 0 ? 2 : f > -0.7 ? 1 : 0));
  }
  return p;
};
T.stage_skirt = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const f = Math.sin(x / 64 * Math.PI * 2 * 8); p.set(x, y, P('grey', f > 0.5 ? 2 : f > -0.5 ? 1 : 0)); }
  return p;
};
T.truss = () => {
  const p = tex(P('ink', 0));
  const m = (x, y, l) => p.set(x, y, P('metal', l));
  for (let x = 0; x < 64; x++) { for (const [y, l] of [[3, 4], [4, 3], [5, 1], [58, 4], [59, 3], [60, 1]]) m(x, y, l); }
  for (let i = 0; i < 2; i++) { const x0 = i * 32; p.line(x0, 6, x0 + 16, 57, P('metal', 3), 2); p.line(x0 + 16, 57, x0 + 32, 6, P('metal', 2), 2); }
  return p;
};
T.amp_grille = () => {
  const p = tex(P('grey', 0));
  for (let y = 6; y < 58; y++) for (let x = 6; x < 58; x++) p.set(x, y, ((x + y) % 2 === 0) ? P('grey', 2) : ((x - y) % 4 === 0 ? P('wood', 1) : P('grey', 1)));
  for (let i = 5; i < 59; i++) { p.set(i, 5, P('bone', 2)); p.set(i, 58, P('bone', 2)); p.set(5, i, P('bone', 2)); p.set(58, i, P('bone', 2)); }
  for (const [x, y] of [[0, 0], [60, 0], [0, 60], [60, 60]]) p.rect(x, y, 4, 4, P('metal', 3));
  p.rect(10, 9, 18, 7, P('gold', 2)); text(p, 'AMP', 12, 10, P('ink', 0));
  return p;
};

function neon(p, draw, ramp) {
  // draw a glowing tube: halo (level 1) then tube (level 4) with a hot core
  const tube = new Pix(64, 64); draw(tube, P(ramp, 4));
  const halo = tube.clone(); halo.outline(P(ramp, 2), true); halo.outline(P(ramp, 1));
  p.blit(halo, 0, 0); p.blit(tube, 0, 0);
}
T.neon_beer = () => {
  const p = T.brick_black();
  neon(p, (q, c) => { text(q, 'BEER', 9, 12, c, 3); }, 'pink');
  neon(p, (q, c) => { q.rect(20, 34, 16, 18, (x, y, i, j) => (i === 0 || i === 15 || j === 17 ? c : null)); q.rect(36, 38, 5, 1, c); q.rect(40, 38, 1, 9, c); q.rect(36, 46, 5, 1, c); q.hline(20, 35, 31, c); }, 'gold');
  return p;
};
T.neon_guitar = () => {
  const p = T.brick_black();
  neon(p, (q, c) => {
    for (let a = 0; a < 60; a++) { const t = a / 60 * Math.PI * 2; q.set(Math.round(20 + Math.cos(t) * 10), Math.round(44 + Math.sin(t) * 9), c); q.set(Math.round(30 + Math.cos(t) * 7), Math.round(35 + Math.sin(t) * 6), c); }
    q.line(31, 35, 52, 10, c); q.line(34, 37, 55, 12, c); q.rect(51, 6, 6, 6, (x, y, i, j) => (i === 0 || j === 0 || i === 5 || j === 5 ? c : null));
  }, 'cyan');
  return p;
};
T.green_room_wall = () => {
  const p = tex(P('gold', 1));
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const cx = (x % 16) - 8, cy = (y % 16) - 8, d = Math.hypot(cx, cy);
    if (d < 7 && d > 4) p.set(x, y, P('fire', 2)); else if (d <= 2.5) p.set(x, y, P('wood', 1));
    else if (((x + 8) % 16 === 0 || (y + 8) % 16 === 0) && d > 7) p.set(x, y, P('gold', 2));
  }
  grime(p, 'grg', 0.7, 0.3);
  return p;
};
T.hazard_stripe = () => { const p = tex(); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, ((x + y) >> 3) % 2 ? P('gold', 3) : P('ink', 0)); grime(p, 'hzg', 0.8); return p; };
T.lift_plate = () => {
  const p = tex(P('metal', 2));
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const a = (x + y) % 8, b = (x - y + 64) % 8;
    if ((a === 0 && (y >> 3) % 2) || (b === 0 && !((y >> 3) % 2))) p.set(x, y, P('metal', 4));
    if (x < 4 || y < 4 || x > 59 || y > 59) p.set(x, y, ((x + y) >> 2) % 2 ? P('gold', 3) : P('ink', 0));
  }
  return p;
};
T.sky_night = () => {
  const p = tex(); const r = rng('stars');
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, P('purple', dith(x, y) < 0.15 ? 1 : 0));
  for (let i = 0; i < 14; i++) p.set(r() * 64 | 0, r() * 64 | 0, P('bone', r() < 0.3 ? 4 : 2));
  return p;
};
T.glass_window = () => {
  const p = tex();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    if (x < 3 || y < 3 || x > 60 || y > 60) { p.set(x, y, P('metal', x < 3 || y < 3 ? 3 : 1)); continue; }
    const streak = ((x + y) % 40) < 4 || ((x + y + 13) % 40) < 1;
    const c = P('cyan', streak ? 3 : 1); p.set(x, y, [c[0], c[1], c[2], streak ? 200 : 110]);
  }
  return p;
};

function generate(opt) {
  for (const name of Object.keys(T)) if (!opt || !opt.onlyMissing || opt.onlyMissing(name)) save('textures/' + name + '.png', T[name]());
}
module.exports = { generate, T };
