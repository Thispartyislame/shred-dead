// HUD art: first-person instrument view sprites (idle 1, fire 3, bash 4), icons and the player's face.
// View sprites are 320x200, meant to be drawn at the bottom centre of the 640x360 screen (bottom edge on the
// screen's bottom edge). The instrument is held across the body: body bottom-right, neck rising to the left.
'use strict';
const { Pix, P, INK, rng, text, save, dith } = require('./pix');
const { inst2D, star, glowDisc, note } = require('./items');
const { pick, sparkle } = require('./characters');
const INS = require('./instruments');

const W = 320, H = 200;
const VIEW = {
  old_faithful: { inst: 'electric', len: 270, glow: 'pink', glow2: 'gold', ang: 0.42 },
  twang_gun: { inst: 'banjo', len: 285, glow: 'gold', glow2: 'bone', ang: 0.38 },
  low_end: { inst: 'bass', len: 320, glow: 'purple', glow2: 'lilac', ang: 0.34 }
};

function hand(p, x, y, r, glove) {
  const k = [[0, 0, 1], [-r * 0.7, -r * 0.5, 0.65], [-r * 0.2, -r * 0.8, 0.6], [r * 0.35, -r * 0.8, 0.6], [r * 0.8, -r * 0.45, 0.55]];
  for (const [dx, dy, s] of k) p.ball(x + dx, y + dy, r * s, r * s * 0.9, 'skin', 2);
  if (glove) { p.ellipse(x, y + r * 0.3, r * 0.95, r * 0.6, (a, b, dx, dy) => P('grey', dy < 0 ? 2 : 1)); for (let i = -2; i <= 2; i++) p.set(Math.round(x + i * r * 0.3), Math.round(y + r * 0.1), P('metal', 4)); }
}
function sleeve(p, x0, y0, x1, y1, r) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let i = 0; i <= n; i++) { const t = i / n; p.ball(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, r, 'grey', 1); }
}

// idle layer: instrument + arms/hands in a big canvas; returns { pix, pivot }
function layer(id) {
  const v = VIEW[id]; const p = new Pix(W + 200, H + 200); const ox = 100, oy = 100;
  const ang = Math.PI + v.ang; // neck up and to the left
  const L = v.len, c = Math.cos(ang), s = Math.sin(ang);
  const uc = 13 / INS.DEFS[v.inst].L; // body centre along the instrument
  const bx = ox + 212, by = oy + 158; // where the body sits on screen
  const cx = bx + c * L * (0.5 - uc), cy = by + s * L * (0.5 - uc); // centre of the instrument
  // left forearm (fretting) comes in from the lower left, right arm from the bottom right
  const at = t => [cx + c * L * (t - 0.5), cy + s * L * (t - 0.5)];
  const fret = at(0.7), strum = at(id === 'twang_gun' ? 0.2 : 0.24);
  sleeve(p, fret[0] - 10, fret[1] + 90, fret[0] + 2, fret[1] + 16, 14);
  inst2D(p, v.inst, cx, cy, L, ang, true);
  hand(p, fret[0], fret[1] + 4, 12, true);
  sleeve(p, strum[0] + 70, oy + H + 40, strum[0] + 14, strum[1] + 22, 17);
  hand(p, strum[0] + 6, strum[1] + 8, 14, true);
  pick(p, strum[0] - 8, strum[1] - 2, 'gold', 0); pick(p, strum[0] - 7, strum[1] - 1, 'gold', 0);
  p.outline(INK);
  return { pix: p, ox, oy, cx: bx, cy: by, at, strum };
}

function frameAt(L, rot, dx, dy, sc) {
  const out = new Pix(W, H);
  out.blitT(L.pix, L.cx, L.cy, L.cx - L.ox + dx, L.cy - L.oy + dy, rot, sc || 1);
  return out;
}

function fireFx(out, id, f, L) {
  const v = VIEW[id]; const r = rng(id + f);
  const sx = L.strum[0] - L.ox, sy = L.strum[1] - L.oy;
  if (id === 'old_faithful') {
    // power chord: a hot flash off the strings and a bolt of energy up towards the crosshair
    const k = [1, 0.8, 0.4][f];
    glowDisc(out, sx - 10, sy - 14, 22 * k, 'pink'); glowDisc(out, sx - 10, sy - 14, 11 * k, 'gold');
    for (let i = 0; i < 6 - f * 2; i++) { let x = sx - 10, y = sy - 14; const a = -Math.PI / 2 - 0.7 + r() * 1.4; for (let j = 0; j < 14; j++) { x += Math.cos(a) * 3 + (r() - 0.5) * 3; y += Math.sin(a) * 3 + (r() - 0.5) * 3; out.set(Math.round(x), Math.round(y), P('bone', 4)); out.set(Math.round(x) + 1, Math.round(y), P(v.glow, 3)); } }
  }
  if (id === 'twang_gun') {
    // plucked notes flying out
    for (let i = 0; i < 4 - f; i++) note(out, Math.round(sx - 20 + i * 14 - f * 6), Math.round(sy - 40 - i * 12 - f * 16), P('gold', 4));
    glowDisc(out, sx - 4, sy - 6, [14, 9, 5][f], 'gold');
  }
  if (id === 'low_end') {
    // sub-bass rings
    for (let i = 0; i <= f; i++) { const rad = 14 + (f - i) * 18 + 10; out.ellipse(sx - 20, sy - 20, rad, rad * 0.55, (x, y, dx, dy, d) => (d > 0.82 ? P(i ? 'lilac' : 'purple', 4) : null)); }
    glowDisc(out, sx - 10, sy - 10, [16, 10, 6][f], 'purple');
  }
  // strings shimmer
  for (let i = 0; i < 12; i++) sparkle(out, Math.round(sx - 40 - r() * 80), Math.round(sy - 10 - r() * 60), P(v.glow2, 4));
}

function generate() {
  // the first-person instruments now come from art/view/ (Blender); these 2D placeholders are only made without it
  if (!require('./pix').hasView()) for (const id of Object.keys(VIEW)) {
    const L = layer(id);
    save(`hud/weapons/${id}_idle_0.png`, frameAt(L, 0, 0, 0));
    for (let f = 0; f < 3; f++) { const o = frameAt(L, [0.03, 0.015, 0][f], [3, 2, 1][f], [5, 3, 1][f]); fireFx(o, id, f, L); save(`hud/weapons/${id}_fire_${f}.png`, o); }
    // bash: wind up, swing, smash, recover
    const B = [[-0.45, 30, 0, 1], [0.3, -40, -20, 1.05], [0.62, -60, -35, 1.1], [0.2, -10, 8, 1]];
    B.forEach(([rot, dx, dy, sc], f) => {
      const o = frameAt(L, rot, dx, dy, sc);
      if (f === 1) for (let i = 0; i < 5; i++) { const y = 40 + i * 14; o.line(250 - i * 6, y, 300 - i * 4, y + 8, P('bone', 4)); }
      if (f === 2) { star(o, 70, 50, 10, 26, P('gold', 4), 0.2); star(o, 70, 50, 5, 13, P('bone', 4), 0.2); }
      save(`hud/weapons/${id}_bash_${f}.png`, o);
    });
  }
  icons(); faces();
}

function icons() {
  const I = {};
  I.stamina = p => { p.ellipse(5, 6, 4, 4, P('red', 3)); p.ellipse(11, 6, 4, 4, P('red', 3)); p.poly([[1, 7], [15, 7], [8, 15]], P('red', 3)); p.set(4, 4, P('bone', 4)); p.set(5, 4, P('bone', 4)); p.poly([[9, 3], [6, 9], [8, 9], [7, 13], [11, 7], [9, 7]], P('gold', 4)); };
  I.leather = p => { p.poly([[4, 1], [12, 1], [15, 12], [12, 12], [11, 8], [11, 15], [5, 15], [5, 8], [4, 12], [1, 12]], P('grey', 1)); p.poly([[6, 1], [8, 7], [10, 1]], P('grey', 3)); p.vline(8, 7, 14, P('metal', 4)); };
  I.mojo = p => { p.poly([[1, 2], [15, 2], [8, 15]], (x, y) => P('gold', x + y < 10 ? 4 : 3)); text(p, 'M', 6, 4, P('fire', 1)); };
  I.hype = p => { // rock horns hand
    p.rect(4, 7, 8, 7, P('skin', 3)); p.rect(4, 2, 2, 6, P('skin', 3)); p.rect(10, 2, 2, 6, P('skin', 3)); p.rect(6, 7, 4, 2, P('skin', 2)); p.rect(1, 9, 3, 2, P('skin', 2)); p.hline(4, 11, 13, P('skin', 1)); };
  I.pass = p => { p.line(3, 0, 6, 4, P('red', 3)); p.line(12, 0, 9, 4, P('red', 3)); p.rect(2, 4, 12, 11, (x, y, i, j) => (j < 4 ? P('pink', 3) : P('bone', 4))); star(p, 8, 10, 1.5, 3.5, P('gold', 3)); };
  I.encore = p => { glowDisc(p, 8, 8, 7.5, 'gold'); star(p, 8, 8, 3, 7, P('gold', 4)); star(p, 8, 8, 1.5, 3, P('bone', 4)); };
  for (const k of Object.keys(I)) { const p = new Pix(16, 16); I[k](p); const o = new Pix(18, 18); o.blit(p, 1, 1); o.outline(INK); save(`hud/icons/${k}.png`, o); }
}

// the player: a scruffy rocker with a red bandana and long hair
function faces() {
  const base = (p) => {
    for (const [x, y, r] of [[16, 13, 13], [6, 22, 7], [26, 22, 7], [5, 29, 6], [27, 29, 6]]) p.ball(x, y, r, r, 'wood', 1);
    p.ellipse(16, 17, 10, 12, (x, y, dx, dy) => P('skin', 3 + (dx < -0.5 && dy < 0 ? 1 : 0) - (dx > 0.6 ? 1 : 0)));
    p.rect(6, 7, 21, 4, (x, y, i, j) => P('red', j === 0 ? 4 : 3)); p.set(10, 8, P('bone', 4)); p.set(20, 9, P('bone', 4));
    p.rect(4, 10, 3, 4, P('red', 2));
  };
  const F = {
    face_ok: p => { base(p); p.rect(9, 15, 5, 3, P('ink', 0)); p.rect(18, 15, 5, 3, P('ink', 0)); p.hline(14, 17, 15, P('ink', 0)); p.set(10, 15, P('bone', 4)); p.hline(12, 20, 24, P('skin', 0)); p.set(20, 23, P('skin', 0)); },
    face_hurt: p => { base(p); p.line(9, 15, 13, 17, P('ink', 0)); p.line(13, 15, 9, 17, P('ink', 0)); p.ellipse(20, 16, 2, 2, P('bone', 4)); p.set(20, 16, P('ink', 0)); p.ellipse(19, 18, 3, 1.5, P('purple', 3)); p.rect(12, 23, 8, 3, P('ink', 0)); p.hline(13, 18, 23, P('bone', 4)); p.set(8, 21, P('cyan', 4)); p.set(8, 22, P('cyan', 4)); },
    face_rock: p => { base(p); p.line(9, 14, 13, 17, P('ink', 0), 1); p.line(23, 14, 19, 17, P('ink', 0), 1); p.rect(10, 16, 3, 2, P('gold', 4)); p.rect(19, 16, 3, 2, P('gold', 4)); p.rect(11, 21, 10, 4, P('ink', 0)); p.hline(12, 19, 21, P('bone', 4)); p.rect(14, 24, 4, 5, P('pink', 3)); p.vline(16, 25, 27, P('pink', 2)); }
  };
  for (const k of Object.keys(F)) { const p = new Pix(32, 32); F[k](p); p.outline(INK); save(`hud/faces/${k}.png`, p); }
}

module.exports = { generate, VIEW, W, H };
