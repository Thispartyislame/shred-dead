// 8-angle characters: enemies, the boss and the band NPCs, built on doll.js.
// Each character: frame size, model scale, anims { name: { frames, fps, loop } } and pose(anim, frame)
// returning everything needed to build its primitives. Death endings are partly 2D overlays.
'use strict';
const { Pix, P, INK, rng } = require('./pix');
const { render, vadd, vsub, vmul, vnorm, rotX, rotZ, cross } = require('./doll');
const INS = require('./instruments');

const PI = Math.PI;
const D2R = PI / 180;

// ---------- skeleton ----------
function ik(S, T, l1, l2, pole) {
  let d = vsub(T, S); let L = Math.hypot(...d);
  const maxL = (l1 + l2) * 0.999; if (L > maxL) { T = vadd(S, vmul(d, maxL / L)); d = vsub(T, S); L = maxL; }
  const dir = vmul(d, 1 / (L || 1));
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L || 1), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pd = pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2];
  const perp = vnorm(vsub(pole, vmul(dir, pd)));
  return { elbow: vadd(vadd(S, vmul(dir, a)), vmul(perp, h)), hand: T };
}

// dims: thigh, shin, foot, hipW, torso, shW, upper, fore, headR, neck
function skeleton(dm, po) {
  const foot = dm.foot || 3;
  const hipY = (dm.hipY != null ? dm.hipY : dm.thigh + dm.shin + foot) - (po.crouch || 0);
  const hip = [po.hipX || 0, hipY + (po.bob || 0), po.hipZ || 0];
  const lean = po.lean || 0, twist = po.twist || 0;
  const T = p => { // upper-body transform: torso-space -> model
    let v = vsub(p, [0, hipY, 0]);
    if (twist) { const c = Math.cos(twist), s = Math.sin(twist); v = [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }
    if (po.sway) v = rotZ(v, po.sway);
    v = rotX(v, -lean);
    return vadd(hip, v);
  };
  const Tv = v => { // vectors
    if (twist) { const c = Math.cos(twist), s = Math.sin(twist); v = [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }
    if (po.sway) v = rotZ(v, po.sway);
    return rotX(v, -lean);
  };
  const leg = (side, l) => {
    const hp = [hip[0] + side * dm.hipW, hip[1], hip[2]];
    const th = (l && l[0] || 0) * D2R, kn = (l && l[1] || 0) * D2R, out = (l && l[2] || 0) * D2R;
    let d1 = rotX([0, -1, 0], th); d1 = rotZ(d1, -side * out);
    const knee = vadd(hp, vmul(d1, dm.thigh));
    let d2 = rotX([0, -1, 0], th - kn); d2 = rotZ(d2, -side * out);
    const ft = vadd(knee, vmul(d2, dm.shin));
    return { hip: hp, knee, foot: ft };
  };
  const J = { dm, hipY, hip, T, Tv, lean };
  J.L = leg(1, po.legL); J.R = leg(-1, po.legR);
  J.pelvis = T([0, hipY + 2, 0]);
  J.chest = T([0, hipY + dm.torso * 0.62, 0]);
  J.neck = T([0, hipY + dm.torso, 0]);
  const nod = (po.nod || 0) * D2R, roll = (po.headRoll || 0) * D2R;
  const headBase = [0, hipY + dm.torso + dm.neck + dm.headR, 0];
  J.headPt = off => T(vadd(headBase, rotX(rotZ(off, roll), -nod)));
  J.headDir = off => Tv(rotX(rotZ(off, roll), -nod));
  J.head = J.headPt([0, 0, 0]);
  const sh = side => T([side * dm.shW, hipY + dm.torso - 3, 0]);
  J.shL = sh(1); J.shR = sh(-1);
  const arm = (side, target) => {
    const S = side > 0 ? J.shL : J.shR;
    const t = target ? T(target) : T([side * (dm.shW + 3), hipY + dm.torso - 3 - dm.upper - dm.fore + 4, 1]);
    return ik(S, t, dm.upper, dm.fore, Tv([side * 0.8, -0.4, -0.7]));
  };
  J.armL = arm(1, po.handL); J.armR = arm(-1, po.handR);
  return J;
}

// guitar plate in torso space. g: { name, s (scale), c: [x,y,z] body centre, ang (deg, neck rise), lefty }
function guitarFrame(J, g) {
  const a = (g.ang != null ? g.ang : 26) * D2R;
  let U = g.lefty ? [-Math.cos(a), Math.sin(a), 0] : [Math.cos(a), Math.sin(a), 0];
  let V = g.lefty ? [-Math.sin(a), -Math.cos(a), 0] : [-Math.sin(a), Math.cos(a), 0];
  if (g.tilt) { U = rotX(U, -g.tilt * D2R); V = rotX(V, -g.tilt * D2R); } // tip the face upwards
  if (g.yaw) { const c = Math.cos(g.yaw * D2R), s = Math.sin(g.yaw * D2R); U = [U[0] * c + U[2] * s, U[1], -U[0] * s + U[2] * c]; V = [V[0] * c + V[2] * s, V[1], -V[0] * s + V[2] * c]; }
  if (g.U) { U = g.U; V = g.V; }
  const s = g.s; const cu = 12;
  const gc = g.abs ? g.c : [g.c[0], J.hipY + g.c[1], g.c[2]];
  const c = J.T(gc);
  const Uw = J.Tv(U), Vw = J.Tv(V);
  const o = vsub(c, vmul(Uw, cu * s));
  // point on the instrument (u, v) in model space (with a small offset towards the front)
  const at = (u, v, f) => vadd(vadd(vadd(o, vmul(Uw, u * s)), vmul(Vw, v * s)), vmul(vnorm(cross(Uw, Vw)), f || 0));
  // the same in torso space (for hand targets)
  const ot = vsub(gc, vmul(U, cu * s));
  const atT = (u, v, f) => vadd(vadd(vadd(ot, vmul(U, u * s)), vmul(V, v * s)), vmul(vnorm(cross(U, V)), f || 0));
  const paint = INS.painter(g.name), px = 1 / s;
  const prim = { k: 'plate', o, u: vmul(Uw, s), v: vmul(Vw, s), box: INS.bounds(g.name), th: g.th || 3, g: 'guitar', paint: (u, v) => paint(u, v, px) };
  return { prim, at, atT, def: INS.DEFS[g.name] };
}

// ---------- body parts ----------
function limbs(J, look, prims, opt) {
  opt = opt || {};
  const dm = J.dm;
  for (const side of ['L', 'R']) {
    const lg = J[side];
    prims.push({ k: 'cap', a: lg.hip, b: lg.knee, r0: dm.thighR || 4.5, r1: (dm.thighR || 4.5) - 0.8, ramp: look.pants, lv: look.pantsLv, g: 'leg' + side, paint: look.pantsPaint });
    prims.push({ k: 'cap', a: lg.knee, b: lg.foot, r0: (dm.thighR || 4.5) - 1, r1: dm.shinR1 || (dm.thighR || 4.5) - 1.3, ramp: look.shin || look.pants, lv: look.shinLv != null ? look.shinLv : look.pantsLv, g: 'leg' + side, paint: look.shinPaint || look.pantsPaint });
    const fwd = J.lean > 0.9 ? [0, 0, 0] : [0, 0, 1];
    prims.push({ k: 'ball', p: vadd(lg.foot, [0, 1, 1.5 * fwd[2]]), r: [dm.footR || 3.6, 2.6, (dm.footR || 3.6) + 1.6], ramp: look.shoes, lv: look.shoesLv, g: 'foot' + side });
  }
  prims.push({ k: 'ball', p: J.pelvis, r: [dm.hipW + 4, 6, 6], ramp: look.pants, lv: look.pantsLv, g: 'pelvis', paint: look.pelvisPaint });
  if (!opt.noChest) prims.push({ k: 'ball', p: J.chest, r: [dm.chestR[0], dm.chestR[1], dm.chestR[2]], ramp: look.shirt, lv: look.shirtLv, g: 'chest', paint: look.shirtPaint });
  prims.push({ k: 'cap', a: J.neck, b: J.headPt([0, -dm.headR * 0.6, 0]), r: dm.neckR || 3, ramp: look.skin, g: 'neck' });
  if (!opt.noHead) prims.push({ k: 'ball', p: J.head, r: dm.headRs || dm.headR, ramp: look.skin, lv: look.skinLv, g: 'head' });
  for (const side of ['L', 'R']) {
    const S = side === 'L' ? J.shL : J.shR, A = side === 'L' ? J.armL : J.armR;
    const ur = dm.armR || 3.4;
    prims.push({ k: 'cap', a: S, b: A.elbow, r0: ur + 0.4, r1: ur, ramp: look.sleeve || look.skin, lv: look.sleeveLv, g: 'arm' + side, paint: look.sleevePaint });
    prims.push({ k: 'cap', a: A.elbow, b: A.hand, r0: ur, r1: ur - 0.6, ramp: look.fore || look.skin, lv: look.foreLv, g: 'arm' + side, paint: look.forePaint });
    prims.push({ k: 'ball', p: A.hand, r: dm.handR || 2.8, ramp: look.hands || look.skin, lv: look.handsLv, g: 'arm' + side });
    if (look.wrist) prims.push({ k: 'cap', a: vadd(A.hand, vmul(vsub(A.elbow, A.hand), 0.18)), b: vadd(A.hand, vmul(vsub(A.elbow, A.hand), 0.32)), r: ur + 0.2, ramp: look.wrist, lv: 2, g: 'arm' + side });
  }
}

// eyes / mouth helpers (dots on the head surface)
function eyes(J, prims, o) {
  const r = J.dm.headR; const sp = o.spread || 2.8, y = o.y || 0.5;
  const kinds = o.kind || 'glow';
  for (const side of [1, -1]) {
    const off = [side * sp, y, r * 0.9];
    const n = J.headDir(vnorm(off));
    if (kinds === 'x') {
      prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.15, w: 3, h: 3, rgb: o.col || INK, mask: (i, j) => i === j || i === 2 - j });
    } else if (kinds === 'shades') {
      prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.05, w: 3, h: 2, rgb: o.col || P('ink', 0) });
      if (o.glint && side === 1) prims.push({ k: 'dot', p: J.headPt([side * sp - 0.6, y + 0.4, r * 0.95]), n, facing: 0.3, w: 1, h: 1, rgb: P('bone', 4) });
    } else if (kinds === 'sad') {
      prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.15, w: 2, h: 1, rgb: o.col || P('bone', 4) });
      prims.push({ k: 'dot', p: J.headPt([side * (sp + 0.6), y + 1.6, r * 0.88]), n, facing: 0.15, w: 2, h: 1, rgb: INK, mask: (i) => side > 0 ? true : true });
    } else {
      prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.15, w: o.w || 2, h: o.h || 2, rgb: o.col || P('gold', 4) });
    }
  }
  if (o.brow) for (const side of [1, -1]) {
    const off = [side * (sp + 0.3), y + 2, r * 0.86];
    prims.push({ k: 'dot', p: J.headPt(off), n: J.headDir(vnorm(off)), facing: 0.15, w: 3, h: 1, rgb: INK, mask: o.brow === 'angry' ? (i) => true : null });
  }
}
function mouth(J, prims, o) {
  const r = J.dm.headR; const off = [0, o.y != null ? o.y : -3.4, r * 0.88];
  const n = J.headDir(vnorm(off)); const w = o.w || 4, h = o.h || 1;
  let mask = null, rgb = o.col || INK;
  if (o.kind === 'grin') { // teeth
    prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.2, w: w + 2, h: 3, rgb: INK });
    prims.push({ k: 'dot', p: J.headPt([0, off[1] + 0.3, off[2] + 0.2]), n, facing: 0.2, w: w, h: 1, rgb: P('bone', 4), tol: 4 });
    return;
  }
  if (o.kind === 'open') { prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.2, w: w, h: o.h || 4, rgb: P('red', 0) }); prims.push({ k: 'dot', p: J.headPt([0, off[1] - 1.2, off[2] + 0.3]), n, facing: 0.2, w: w - 2, h: 1, rgb: P('pink', 3), tol: 4 }); return; }
  if (o.kind === 'frown') mask = (i, j) => (j === 0 ? i > 0 && i < w - 1 : (i === 0 || i === w - 1));
  prims.push({ k: 'dot', p: J.headPt(off), n, facing: 0.2, w, h: o.kind === 'frown' ? 2 : h, rgb, mask });
}
// a cloud of balls around the head (hair) given as [x,y,z,r] offsets
function hairCloud(J, prims, list, ramp, lv, g) {
  for (const [x, y, z, r, l] of list) prims.push({ k: 'ball', p: J.headPt([x, y, z]), r, ramp, lv: l != null ? l : lv, g: g || 'hair' });
}

// plaid / stripe paints
const plaid = (ramp) => (dx, dy, x, y, s) => {
  const a = ((x + 64) % 6) < 2, b = ((y + 64) % 6) < 2;
  return P(ramp, 2 + s + (a && b ? -2 : a || b ? -1 : 0));
};
const plaidCap = (ramp) => (t, nx, ny, x, y, s) => plaid(ramp)(0, 0, x, y, s);
const stripesCap = (ramp, ink) => (t, nx, ny, x, y, s) => ((t * 4 + nx * 0.6 + 8) % 1 < 0.2 ? ink : P(ramp, 3 + s));

// ---------- the cast ----------
const ENEMY_ANIMS = {
  idle: { frames: 2, fps: 2, loop: true },
  walk: { frames: 4, fps: 8, loop: true },
  attack: { frames: 3, fps: 8, loop: false },
  pain: { frames: 1, fps: 6, loop: false },
  death: { frames: 7, fps: 10, loop: false }
};

// common walk cycle: frame 0..3
function walkLegs(f, amp, knee) {
  amp = amp || 28; knee = knee || 30;
  const ph = f / 4 * 2 * PI;
  const s = Math.sin(ph);
  return {
    legL: [amp * s, s < 0 ? knee * 0.3 : knee * Math.max(0, Math.sin(ph + 0.9))],
    legR: [-amp * s, -s < 0 ? knee * 0.3 : knee * Math.max(0, Math.sin(ph + PI + 0.9))],
    bob: Math.abs(Math.cos(ph)) * 1.5 - 0.5
  };
}

// ---------- 2D death overlays ----------
function burstPicks(pix, cx, cy, n, spread, seed, fall) {
  const r = rng(seed); const cols = ['pink', 'gold', 'cyan', 'lime', 'red', 'bone'];
  for (let i = 0; i < n; i++) {
    const a = r() * PI * 2, d = spread * (0.3 + r() * 0.7);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.8 + (fall || 0) * (0.5 + r());
    pick(pix, x, y, cols[i % cols.length], r() * 4 | 0);
  }
}
function pick(pix, x, y, ramp, rot) {
  x = Math.round(x); y = Math.round(y);
  const shapes = [[[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [1, 2]], [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [2, 1]], [[1, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]], [[2, 0], [2, 1], [2, 2], [1, 0], [1, 1], [0, 1]]];
  const s = shapes[rot % 4];
  for (const [i, j] of s) pix.set(x + i, y + j, P(ramp, (i + j) % 3 === 0 ? 4 : 3));
}
function sparkle(pix, x, y, c) { pix.set(x, y, c); pix.set(x - 1, y, c); pix.set(x + 1, y, c); pix.set(x, y - 1, c); pix.set(x, y + 1, c); }
function puddle(pix, cx, gy, rx, ry, ramp, seed) {
  const r = rng(seed);
  pix.ellipse(cx, gy - ry, rx, ry, (x, y, dx, dy) => P(ramp, dy < -0.3 && dx < 0.2 ? 3 : dy > 0.4 ? 1 : 2));
  for (let i = 0; i < 4; i++) pix.ellipse(cx + (r() - 0.5) * rx * 1.6, gy - ry + (r() - 0.3) * ry, rx * 0.25, ry * 0.5, (x, y, dx, dy) => P(ramp, dy < 0 ? 3 : 2));
  pix.hline(Math.round(cx - rx * 0.4), Math.round(cx - rx * 0.1), Math.round(gy - ry * 1.5), P(ramp, 4));
}
function stars(pix, cx, cy, n, rad, t) {
  for (let i = 0; i < n; i++) { const a = t + i * 2 * PI / n; sparkle(pix, Math.round(cx + Math.cos(a) * rad), Math.round(cy + Math.sin(a) * rad * 0.35), P('gold', 4)); }
}
function flame(pix, cx, by, w, h, seed) {
  const r = rng(seed);
  for (let i = 0; i < 6; i++) {
    const x = cx + (r() - 0.5) * w, hh = h * (0.5 + r() * 0.5), ww = w * (0.18 + r() * 0.12);
    pix.poly([[x - ww, by], [x + ww, by], [x + (r() - 0.5) * ww, by - hh]], P('fire', 2));
  }
  for (let i = 0; i < 5; i++) {
    const x = cx + (r() - 0.5) * w * 0.7, hh = h * (0.3 + r() * 0.4), ww = w * (0.1 + r() * 0.08);
    pix.poly([[x - ww, by], [x + ww, by], [x + (r() - 0.5) * ww, by - hh]], P('fire', 3));
  }
  for (let i = 0; i < 3; i++) { const x = cx + (r() - 0.5) * w * 0.4, ww = w * 0.07; pix.poly([[x - ww, by], [x + ww, by], [x, by - h * 0.25]], P('fire', 4)); }
}

// ---------------- character definitions ----------------
const CHARS = {};

// Hair Metal Shredder: undead lilac rocker, huge teased hair, zebra spandex, pointy V
CHARS.shredder = {
  size: [80, 96], scale: 1 / 80, anims: ENEMY_ANIMS,
  dims: { thigh: 18, shin: 17, foot: 3, hipW: 4.2, torso: 25, shW: 10.5, upper: 12, fore: 12, headR: 7.5, neck: 3, chestR: [9.5, 11, 6.5], thighR: 3.8, shinR1: 3.2, armR: 2.8 },
  look: {
    skin: 'lilac', shirt: 'lilac', shirtLv: 2, pants: 'pink', pantsLv: 3, shoes: 'bone', shoesLv: 4, shin: 'bone', shinLv: 3,
    pantsPaint: stripesCap('pink', INK), wrist: 'metal', sleeve: 'lilac'
  },
  pose(anim, f) {
    const g = { name: 'vee', s: 0.72, c: [-4, 0, 9], ang: 30 };
    let p = { g, face: 'grin', eyes: 'glow' };
    if (anim === 'idle') Object.assign(p, { nod: f ? 14 : -4, bob: f ? -1 : 0, legL: [4, 4, 8], legR: [-4, 4, 8], strum: f });
    if (anim === 'walk') Object.assign(p, walkLegs(f, 30, 40), { lean: 0.08, nod: f % 2 ? 6 : -2, strum: f % 2 });
    if (anim === 'attack') {
      const L = [{ lean: -0.25, ang: 55, nod: -18, face: 'open' }, { lean: 0.15, ang: 40, nod: 10, face: 'open', zap: true }, { lean: 0.05, ang: 32, nod: 4 }][f];
      Object.assign(p, L, { legL: [10, 6, 14], legR: [-16, 10, 14] }); g.ang = L.ang;
    }
    if (anim === 'pain') Object.assign(p, { lean: -0.3, nod: -25, face: 'open', eyes: 'x', legL: [12, 20], legR: [-6, 4], g: Object.assign(g, { ang: 10 }), dropHands: true });
    if (anim === 'death') return deathShredder(p, f);
    return p;
  },
  build(J, p, prims) {
    const gf = guitarFrame(J, p.g);
    prims.push(gf.prim);
    // vest (black leather) open at the front
    for (const s of [1, -1]) prims.push({ k: 'ball', p: J.T([s * 4.8, J.hipY + 16, -1]), r: [6.5, 10, 6.5], ramp: 'grey', lv: 1, g: 'vest' });
    prims.push({ k: 'ball', p: J.T([0, J.hipY + 3, 0.5]), r: [8.5, 2, 6.5], ramp: 'gold', lv: 2, g: 'belt' });
    // big teased hair
    hairCloud(J, prims, [[0, 8, -1, 8], [6.5, 6, -1, 7], [-6.5, 6, -1, 7], [9.5, 0, -2, 6], [-9.5, 0, -2, 6], [9, -7, -3, 6], [-9, -7, -3, 6],
      [0, 2, -6, 9], [0, -7, -5, 8], [4, 10, 3, 5, 3], [-4, 10, 3, 5, 3], [12.5, 7, -3, 4, 3], [-12.5, 7, -3, 4, 3], [0, 13, -2, 5, 3], [7, -13, -4, 5], [-7, -13, -4, 5]], 'gold', 3);
    prims.push({ k: 'ball', p: J.headPt([0, 4.2, 0.6]), r: [7.8, 1.4, 7.8], ramp: 'pink', lv: 3, g: 'band' }); // headband
    eyes(J, prims, { kind: p.eyes === 'x' ? 'x' : 'glow', col: P('gold', 4), spread: 2.6, y: 0.8, brow: 'angry' });
    mouth(J, prims, { kind: p.face, w: 4, y: -3.4 });
    if (p.zap) prims.push({ k: 'ball', p: gf.at(78, 0, 3), r: 3.5, rgb: P('pink', 4), g: 'zap' });
    return gf;
  },
  hands(J0, p, gf) {
    if (p.dropHands) return { handL: [13, J0.hipY + 30, 6], handR: [-13, J0.hipY + 28, 6] };
    return { handL: gf.atT(46 + (p.strum ? 4 : 0), 0, 2), handR: gf.atT(16, p.strum ? -4 : 5, 3) };
  }
};
function deathShredder(p, f) {
  const base = Object.assign(p, { face: 'open', eyes: 'x', dropHands: true });
  if (f === 0) return Object.assign(base, { lean: -0.35, nod: -30, legL: [14, 20], legR: [-8, 4], g: Object.assign(p.g, { ang: 5 }) });
  if (f === 1) return Object.assign(base, { lean: -0.2, nod: -10, cam: { sx: 1.15, sy: 1.08 }, legL: [8, 10], legR: [-8, 10] });
  if (f === 2) return Object.assign(base, { lean: -0.1, nod: 0, cam: { sx: 1.35, sy: 1.12 }, flashWhite: true, legL: [20, 10, 20], legR: [20, 10, 20] });
  return { only2D: true, f };
}

// Grunge Zombie: green, stringy hair over the face, beanie, flannel, ripped jeans, drags his guitar
CHARS.grunge = {
  size: [80, 96], scale: 1 / 80, anims: ENEMY_ANIMS,
  dims: { thigh: 18, shin: 16, foot: 3, hipW: 4.6, torso: 24, shW: 11, upper: 13, fore: 13, headR: 7.5, neck: 2, chestR: [10.5, 11, 7], thighR: 4.6, shinR1: 4, armR: 3.4 },
  look: {
    skin: 'zombie', shirt: 'grey', shirtLv: 3, pants: 'denim', pantsLv: 3, shoes: 'bone', shoesLv: 2, sleeve: 'red', sleevePaint: plaidCap('red'),
    fore: 'red', forePaint: plaidCap('red'), hands: 'zombie',
    shinPaint: (t, nx, ny, x, y, s) => (t < 0.18 && Math.abs(nx) < 0.6 ? P('zombie', 3) : P('denim', 3 + s))
  },
  pose(anim, f) {
    const g = { name: 'grunge', s: 0.7, drag: true };
    let p = { g, face: 'frown', lean: 0.32, nod: 18, headRoll: 10 };
    if (anim === 'idle') Object.assign(p, { bob: f ? -1.5 : 0, nod: f ? 26 : 16, legL: [6, 10], legR: [-4, 6], sway: f ? 0.05 : -0.03 });
    if (anim === 'walk') Object.assign(p, walkLegs(f, 22, 20), { sway: [0.08, 0, -0.08, 0][f], legR: [[-10, 4], [0, 8], [10, 2], [2, 6]][f] });
    if (anim === 'attack') {
      const L = [{ lean: -0.15, nod: -10, swing: 0, face: 'open' }, { lean: 0.45, nod: 25, swing: 1, face: 'open' }, { lean: 0.5, nod: 30, swing: 2, face: 'open', scream: true }][f];
      Object.assign(p, L, { legL: [16, 14], legR: [-14, 8] });
    }
    if (anim === 'pain') Object.assign(p, { lean: -0.1, nod: -15, headRoll: -15, face: 'open', legL: [10, 20], legR: [-8, 6] });
    if (anim === 'death') return deathGrunge(p, f);
    return p;
  },
  build(J, p, prims) {
    // open flannel over a grey tee
    for (const s of [1, -1]) prims.push({ k: 'ball', p: J.T([s * 5.5, J.hipY + 14, -1]), r: [7, 12, 7.2], ramp: 'red', g: 'flannel', paint: plaid('red') });
    // hair hanging over the face, beanie on top
    hairCloud(J, prims, [[0, 2, -2, 8.2]], 'wood', 1, 'hair');
    for (const [x, z] of [[-6, 2], [6, 2], [-6.5, -3], [6.5, -3], [-3, 6], [3.5, 6], [0, -6]])
      prims.push({ k: 'cap', a: J.headPt([x, 2, z]), b: J.headPt([x * 1.1, -12, z * 1.05]), r0: 2.6, r1: 1.6, ramp: 'wood', lv: 1, g: 'hair' });
    prims.push({ k: 'ball', p: J.headPt([0, 4.5, -0.5]), r: [8.4, 5.5, 8.6], ramp: 'denim', lv: 1, g: 'beanie' });
    prims.push({ k: 'ball', p: J.headPt([0, 2.2, 0]), r: [8.8, 1.6, 8.9], ramp: 'denim', lv: 2, g: 'beanie' });
    eyes(J, prims, { kind: p.eyes === 'x' ? 'x' : 'glow', col: P('lime', 4), spread: 1.8, y: -0.5, w: 1, h: 2 });
    mouth(J, prims, { kind: p.face, w: 4, y: -3.8, h: 5 });
    // guitar: held by the neck in the right hand
    const g = p.g; let gf;
    const hand = p.swing === 0 ? [-6, J.hipY + 46, 2] : p.swing === 1 ? [-4, J.hipY + 24, 18] : p.swing === 2 ? [-6, J.hipY + 4, 16] : [-15, J.hipY - 4, 4];
    const dir = p.swing === 0 ? [0.3, 1, -0.6] : p.swing === 1 ? [0, -0.6, 1] : p.swing === 2 ? [0, -1, 0.5] : [0, 1, 0.15];
    if (p.swing != null || g.drag) {
      const s = g.s; const Uu = vnorm(dir); // from tail to head: neck points to the hand
      const side = vnorm(cross(Uu, [0, 0, 1]).every(v => v === 0) ? [1, 0, 0] : cross(Uu, [0.3, 0, 1]));
      g.U = Uu; g.V = side; g.abs = true;
      const neckU = 60; // hand holds the neck here
      g.c = vsub(hand, vmul(Uu, (neckU - 12) * s));
      gf = guitarFrame(J, g);
      prims.push(gf.prim);
      p._hand = hand;
    }
    if (p.scream) for (let i = 0; i < 3; i++) prims.push({ k: 'ball', p: J.headPt([0, -3, 10 + i * 6]), r: [2 + i * 2, 2 + i * 2, 0.6], rgb: P('lime', 4 - i), g: 'scream' + i });
    return gf;
  },
  hands(J0, p) {
    const h = p.swing === 0 ? [-6, J0.hipY + 46, 2] : p.swing === 1 ? [-4, J0.hipY + 24, 18] : p.swing === 2 ? [-6, J0.hipY + 4, 16] : [-15, J0.hipY - 4, 4];
    const l = p.swing != null ? [h[0] + 6, h[1] - 2, h[2]] : [12, J0.hipY + 12, 16]; // zombie reach
    return { handR: h, handL: l };
  }
};
function deathGrunge(p, f) {
  const base = Object.assign(p, { face: 'open', eyes: 'x' });
  if (f === 0) return Object.assign(base, { lean: -0.2, nod: -20, headRoll: 20, legL: [10, 20], legR: [-6, 10] });
  if (f === 1) return Object.assign(base, { lean: 0.6, nod: 30, crouch: 8, legL: [40, 70], legR: [30, 60] });
  if (f === 2) return Object.assign(base, { lean: 0.5, nod: 20, cam: { sy: 0.7, sx: 1.12 }, legL: [40, 60], legR: [30, 60] });
  if (f === 3) return Object.assign(base, { lean: 0.4, nod: 10, cam: { sy: 0.45, sx: 1.25 }, legL: [60, 90], legR: [50, 80] });
  return { only2D: true, f };
}

// Blues Ghoul: blue, sad, fedora and round shades, baggy suit, sunburst hollow-body
CHARS.blues = {
  size: [80, 96], scale: 1 / 80, anims: ENEMY_ANIMS,
  dims: { thigh: 17, shin: 16, foot: 3, hipW: 4.8, torso: 24, shW: 10.5, upper: 12, fore: 12, headR: 8, neck: 2, chestR: [10.5, 11.5, 7.5], thighR: 5, shinR1: 4.6, armR: 3.6 },
  look: { skin: 'ghoul', shirt: 'purple', shirtLv: 1, pants: 'purple', pantsLv: 1, shoes: 'bone', shoesLv: 3, sleeve: 'purple', sleeveLv: 1, fore: 'purple', foreLv: 1, hands: 'ghoul' },
  pose(anim, f) {
    const g = { name: 'hollow', s: 0.66, c: [-4, 0, 10], ang: 22 };
    let p = { g, face: 'frown', lean: 0.14, nod: 14 };
    if (anim === 'idle') Object.assign(p, { nod: f ? 22 : 12, bob: f ? -1 : 0, legL: [3, 2], legR: [-3, 2], bend: f });
    if (anim === 'walk') Object.assign(p, walkLegs(f, 16, 14), { nod: 18, lean: 0.2 });
    if (anim === 'attack') { const L = [{ nod: -5, lean: -0.05, ang: 30 }, { nod: -30, lean: -0.25, ang: 48, face: 'open', bend: 1, zap: true }, { nod: 0, lean: 0.05, ang: 26, bend: 1 }][f]; Object.assign(p, L, { legL: [6, 4], legR: [-6, 4] }); g.ang = L.ang; }
    if (anim === 'pain') Object.assign(p, { lean: -0.25, nod: -20, face: 'open', legL: [12, 16], legR: [-6, 4] });
    if (anim === 'death') return deathBlues(p, f);
    return p;
  },
  build(J, p, prims) {
    const gf = guitarFrame(J, p.g); prims.push(gf.prim);
    prims.push({ k: 'cap', a: J.T([0, J.hipY + 22, 6.6]), b: J.T([0, J.hipY + 9, 7.6]), r0: 1.2, r1: 2, ramp: 'red', lv: 3, g: 'tie' });
    prims.push({ k: 'ball', p: J.T([0, J.hipY + 23, 4]), r: [4, 2, 3], ramp: 'bone', lv: 3, g: 'collar' });
    // fedora
    prims.push({ k: 'ball', p: J.headPt([0, 5, 0]), r: [13, 1.5, 13], ramp: 'grey', lv: 2, g: 'hat' });
    prims.push({ k: 'cyl', a: J.headPt([0, 5, 0]), b: J.headPt([0, 14, 0]), r0: 8, r1: 7, ramp: 'grey', lv: 2, g: 'hat' });
    prims.push({ k: 'cyl', a: J.headPt([0, 5.4, 0]), b: J.headPt([0, 7.4, 0]), r0: 8.2, r1: 8, ramp: 'red', lv: 2, g: 'hatband' });
    eyes(J, prims, { kind: p.eyes === 'x' ? 'x' : 'shades', spread: 2.9, y: 1, glint: true });
    mouth(J, prims, { kind: p.face, w: 4, y: -3.5, h: 3 });
    if (p.eyes !== 'x') prims.push({ k: 'dot', p: J.headPt([2.6, -1.5, 7.4]), n: J.headDir([0.3, -0.2, 0.9]), facing: 0.3, w: 1, h: 2, rgb: P('cyan', 4) }); // a single tear
    if (p.zap) prims.push({ k: 'ball', p: gf.at(70, 0, 3), r: 3.5, rgb: P('cyan', 4), g: 'zap' });
    return gf;
  },
  hands(J0, p, gf) { return { handL: gf.atT(48 + (p.bend ? 3 : 0), p.bend ? 4 : 0, 2), handR: gf.atT(18, 4, 3) }; }
};
function deathBlues(p, f) {
  const base = Object.assign(p, { face: 'open', eyes: 'x' });
  if (f === 0) return Object.assign(base, { lean: -0.2, nod: -25, legL: [8, 12], legR: [-6, 4] });
  if (f === 1) return Object.assign(base, { lean: 0.1, nod: 10, cam: { sy: 0.8, sx: 1.05 }, melt: 1 });
  if (f === 2) return Object.assign(base, { lean: 0.2, nod: 20, cam: { sy: 0.55, sx: 1.15 }, melt: 2 });
  if (f === 3) return Object.assign(base, { lean: 0.25, nod: 25, cam: { sy: 0.32, sx: 1.3 }, melt: 3 });
  return { only2D: true, f };
}

// Windmill Brute: huge ruddy bruiser, boilersuit, giant arms that spin
CHARS.windmill = {
  size: [96, 96], scale: 1 / 80, anims: ENEMY_ANIMS,
  dims: { thigh: 15, shin: 14, foot: 3.5, hipW: 6, torso: 26, shW: 15, upper: 16, fore: 17, headR: 7, neck: 1, chestR: [15, 13, 9.5], thighR: 6, shinR1: 5.4, armR: 5, handR: 4.6, footR: 4.6 },
  look: { skin: 'brick', skinLv: 3, shirt: 'bone', shirtLv: 2, pants: 'bone', pantsLv: 2, shoes: 'red', shoesLv: 1, sleeve: 'bone', sleeveLv: 2, fore: 'brick', foreLv: 3, hands: 'brick', handsLv: 3, wrist: 'grey' },
  pose(anim, f) {
    const g = { name: 'electric', s: 0.62, c: [-6, 2, 13], ang: 18 };
    let p = { g, face: 'grin', lean: 0.12, spin: 0 };
    if (anim === 'idle') Object.assign(p, { bob: f ? -1 : 0, legL: [4, 4, 10], legR: [-4, 4, 10], arm: f ? 200 : 190 });
    if (anim === 'walk') Object.assign(p, walkLegs(f, 22, 24), { arm: 180 + f * 90, lean: 0.2 });
    if (anim === 'attack') { const L = [{ arm: 0, lean: -0.1 }, { arm: 120, lean: 0.3, face: 'open' }, { arm: 200, lean: 0.35, face: 'open', zap: true }][f]; Object.assign(p, L, { legL: [20, 10, 10], legR: [-18, 8, 10] }); }
    if (anim === 'pain') Object.assign(p, { lean: -0.25, face: 'open', eyes: 'x', arm: 60, legL: [8, 10, 10], legR: [-8, 10, 10] });
    if (anim === 'death') return deathWindmill(p, f);
    return p;
  },
  build(J, p, prims) {
    const gf = guitarFrame(J, p.g); prims.push(gf.prim);
    for (const s of [1, -1]) prims.push({ k: 'cap', a: J.T([s * 6, J.hipY + 25, 8.5]), b: J.T([s * 6, J.hipY + 2, 7]), r: 1.2, ramp: 'red', lv: 3, g: 'braces' });
    // jaw, brow, buzzcut
    prims.push({ k: 'ball', p: J.headPt([0, -4.5, 1.5]), r: [7, 4.5, 6], ramp: 'brick', lv: 3, g: 'head' });
    prims.push({ k: 'ball', p: J.headPt([0, 3, -0.5]), r: [7.3, 4.6, 7.3], ramp: 'grey', lv: 1, g: 'buzz' });
    prims.push({ k: 'ball', p: J.headPt([0, 7, -0.5]), r: [1.6, 2.5, 6], ramp: 'fire', lv: 3, g: 'mohawk' });
    eyes(J, prims, { kind: p.eyes === 'x' ? 'x' : 'glow', col: P('red', 4), spread: 2.4, y: 0.6, w: 2, h: 1, brow: 'angry' });
    mouth(J, prims, { kind: p.face, w: 5, y: -5, h: 3 });
    if (p.zap) for (let i = 0; i < 3; i++) prims.push({ k: 'ball', p: J.T([-10 + i * 6, J.hipY + 6, 16 + i]), r: 2, rgb: P('gold', 4), g: 'zap' + i });
    return gf;
  },
  hands(J0, p, gf) {
    // right arm windmills in a big circle in the character's side plane, left hand frets
    const a = (p.arm || 0) * D2R, R = 27;
    const c = [-J0.dm.shW - 3, J0.hipY + J0.dm.torso - 3, 6];
    return { handR: [c[0] - Math.sin(a) * R * 0.45, c[1] + Math.cos(a) * R, c[2] + Math.sin(a) * R * 0.6 + 4], handL: gf.atT(46, 0, 2) };
  }
};
function deathWindmill(p, f) {
  const base = Object.assign(p, { face: 'open', eyes: 'x' });
  if (f === 0) return Object.assign(base, { arm: 90, lean: -0.2, legL: [10, 10, 10], legR: [-8, 6, 10] });
  if (f === 1) return Object.assign(base, { arm: 270, lean: 0, cam: { roll: 0.3, spin: 0.6 }, legL: [10, 10, 14], legR: [-8, 6, 14] });
  if (f === 2) return Object.assign(base, { arm: 60, cam: { pitch: 0.7, dz: 14 }, legL: [10, 10, 14], legR: [-8, 6, 14] });
  if (f === 3) return Object.assign(base, { arm: 180, cam: { pitch: 1.45, dz: 36, lift: 7 }, legL: [10, 10, 14], legR: [-8, 6, 14] });
  return Object.assign(base, { arm: 120 + f * 40, cam: { pitch: 1.5, dz: 36, lift: 7 }, legL: [10 + f * 3, 10, 14], legR: [-8, 6, 14], stars: true });
}

// The Burning Lefty (boss): towering red demon, horns, hair made of fire, psychedelic fringe jacket,
// flared trousers, plays a flaming guitar upside-down and left-handed
CHARS.lefty = {
  size: [128, 144], scale: 1 / 80, anims: {
    idle: { frames: 2, fps: 3, loop: true }, walk: { frames: 4, fps: 7, loop: true }, attack: { frames: 4, fps: 8, loop: false },
    pain: { frames: 1, fps: 6, loop: false }, death: { frames: 8, fps: 8, loop: false }
  },
  dims: { thigh: 22, shin: 21, foot: 4, hipW: 7.5, torso: 40, shW: 18, upper: 19, fore: 19, headR: 12, neck: 3, chestR: [17, 18, 11], thighR: 6.5, shinR1: 8.5, armR: 5.5, handR: 4.8, footR: 6 },
  look: {
    skin: 'red', skinLv: 3, shirt: 'purple', shirtLv: 3, pants: 'lilac', pantsLv: 2, shoes: 'gold', shoesLv: 2, sleeve: 'purple', sleeveLv: 3, fore: 'purple', foreLv: 3, hands: 'red', handsLv: 3,
    shirtPaint: (dx, dy, x, y, s) => { const w = Math.floor((Math.sin(x * 0.35) * 4 + y * 0.5 + Math.cos(y * 0.3) * 3) / 3); return P(['pink', 'gold', 'lime', 'cyan', 'purple'][((w % 5) + 5) % 5], 2 + s); },
    pantsPaint: (t, nx, ny, x, y, s) => P('lilac', 2 + s + ((y >> 2) % 2))
  },
  pose(anim, f) {
    const g = { name: 'lefty', s: 1.15, c: [6, 6, 16], ang: 24, lefty: true };
    let p = { g, face: 'grin', lean: 0.05, fire: f };
    if (anim === 'idle') Object.assign(p, { bob: f ? -1.5 : 0, nod: f ? 10 : 0, legL: [3, 2, 10], legR: [-3, 2, 10], strum: f });
    if (anim === 'walk') Object.assign(p, walkLegs(f, 22, 26), { lean: 0.12, strum: f % 2 });
    if (anim === 'attack') {
      const L = [{ lean: -0.25, ang: 60, nod: -15, face: 'open', bigFire: 1 }, { lean: 0.2, ang: 30, nod: 10, face: 'open', bigFire: 2 },
        { lean: -0.1, ang: 80, nod: -25, face: 'open', armsUp: true, bigFire: 2 }, { lean: 0.05, ang: 28, nod: 0, bigFire: 1 }][f];
      Object.assign(p, L, { legL: [12, 6, 12], legR: [-14, 8, 12] }); g.ang = L.ang;
    }
    if (anim === 'pain') Object.assign(p, { lean: -0.3, nod: -25, face: 'open', eyes: 'x', legL: [14, 18, 8], legR: [-6, 4, 8] });
    if (anim === 'death') return deathLefty(p, f);
    return p;
  },
  build(J, p, prims) {
    const gf = guitarFrame(J, p.g); prims.push(gf.prim);
    // fringe on the sleeves and jacket hem
    for (const s of [1, -1]) {
      const A = s > 0 ? J.armL : J.armR, S = s > 0 ? J.shL : J.shR;
      for (let i = 1; i < 5; i++) { const q = vadd(S, vmul(vsub(A.elbow, S), i / 5)); prims.push({ k: 'cap', a: q, b: vadd(q, [s * 3, -5, -1]), r: 0.9, ramp: 'gold', lv: 3, g: 'fringe' + s }); }
    }
    for (let i = -3; i <= 3; i++) prims.push({ k: 'cap', a: J.T([i * 3.2, J.hipY + 6, 9]), b: J.T([i * 3.4, J.hipY - 1, 9.5]), r: 0.9, ramp: 'gold', lv: 3, g: 'fringeH' });
    prims.push({ k: 'ball', p: J.T([0, J.hipY + 30, 3]), r: [7, 3, 6], ramp: 'gold', lv: 3, g: 'scarf' });
    // horns
    for (const s of [1, -1]) {
      prims.push({ k: 'cap', a: J.headPt([s * 7, 5, 2]), b: J.headPt([s * 15, 12, 2]), r0: 3.6, r1: 2.4, ramp: 'bone', lv: 3, g: 'horn' + s });
      prims.push({ k: 'cap', a: J.headPt([s * 15, 12, 2]), b: J.headPt([s * 16, 21, 1]), r0: 2.4, r1: 0.6, ramp: 'bone', lv: 4, g: 'horn' + s });
    }
    // flaming hair (flickers per frame)
    const r = rng('lefty-hair' + (p.fire || 0));
    for (let i = 0; i < 14; i++) {
      const a = r() * PI * 2, y = 4 + r() * 10;
      prims.push({ k: 'ball', p: J.headPt([Math.cos(a) * 8, y, Math.sin(a) * 7 - 2]), r: 3.5 + r() * 3, ramp: 'fire', lv: 2 + (y > 9 ? 1 : 0), g: 'firehair' });
    }
    prims.push({ k: 'cap', a: J.headPt([0, 10, -2]), b: J.headPt([(r() - 0.5) * 6, 24 + r() * 4, -3]), r0: 5, r1: 0.5, ramp: 'fire', lv: 3, g: 'firehair' });
    // shades + grin
    eyes(J, prims, { kind: p.eyes === 'x' ? 'x' : 'shades', spread: 3.6, y: 1.2, glint: true });
    if (p.eyes !== 'x') prims.push({ k: 'dot', p: J.headPt([0, 1.4, 10]), n: J.headDir([0, 0.1, 1]), facing: 0.2, w: 3, h: 1, rgb: P('ink', 0) });
    mouth(J, prims, { kind: p.face, w: 6, y: -4.5, h: 4 });
    // the guitar burns
    const fr = rng('lefty-fire' + (p.fire || 0) + (p.bigFire || 0));
    const n = 6 + (p.bigFire || 0) * 5;
    for (let i = 0; i < n; i++) {
      const u = r() < 0.6 ? fr() * 30 : 30 + fr() * 40, v = (fr() - 0.5) * (u < 30 ? 22 : 6);
      const q = gf.at(u, v, 3);
      const h = 4 + fr() * 6 + (p.bigFire || 0) * 3;
      prims.push({ k: 'cap', a: q, b: vadd(q, [(fr() - 0.5) * 4, h, 0]), r0: 2.5 + fr() * 2, r1: 0.5, ramp: 'fire', lv: 3 + (fr() < 0.3 ? 1 : 0), g: 'gfire' });
    }
    return gf;
  },
  hands(J0, p, gf) {
    if (p.armsUp) return { handL: [20, J0.hipY + 78, 6], handR: [-20, J0.hipY + 78, 6] };
    // left-handed: fretting hand is the right one, strumming is the left
    return { handR: gf.atT(48 + (p.strum ? 5 : 0), 0, 2), handL: gf.atT(16, p.strum ? 5 : -4, 3) };
  }
};
function deathLefty(p, f) {
  const base = Object.assign(p, { face: 'open', eyes: 'x' });
  if (f === 0) return Object.assign(base, { lean: -0.35, nod: -30, bigFire: 2, legL: [14, 18, 8], legR: [-6, 4, 8] });
  if (f === 1) return Object.assign(base, { lean: -0.1, nod: -10, bigFire: 3, cam: { spin: 0.8 }, armsUp: true });
  if (f === 2) return Object.assign(base, { lean: 0, bigFire: 3, cam: { spin: 1.9, sy: 0.9 }, armsUp: true, flames2D: 1 });
  if (f === 3) return Object.assign(base, { lean: 0.3, bigFire: 3, cam: { spin: 3.0, sy: 0.7, sx: 1.05 }, flames2D: 2, crouch: 10, legL: [40, 60, 10], legR: [30, 60, 10] });
  return { only2D: true, f };
}

// ---------- band NPCs ----------
// drummer: bearded, headband, sleeveless shirt, sits on a stool and pounds away
CHARS.drummer = {
  size: [64, 80], scale: 1 / 80, anims: { play: { frames: 4, fps: 9.33, loop: true } },
  dims: { thigh: 14, shin: 15, foot: 3, hipW: 4.5, hipY: 24, torso: 24, shW: 11, upper: 11, fore: 11, headR: 7.5, neck: 2, chestR: [10.5, 11, 7], thighR: 4.6, armR: 3.4 },
  look: { skin: 'skin', shirt: 'grey', shirtLv: 1, pants: 'denim', pantsLv: 1, shoes: 'grey', shoesLv: 0, wrist: 'red' },
  pose(anim, f) {
    const up = [[1, 0], [0, 1], [1, 0], [1, 1]][f];
    return { legL: [80, 85, 14], legR: [80, 85, 14], lean: 0.08, nod: f % 2 ? 14 : 0, sticks: up, seat: true };
  },
  build(J, p, prims) {
    prims.push({ k: 'cyl', a: [0, 0, -4], b: [0, J.hipY - 4, -4], r: 2, ramp: 'metal', lv: 2, g: 'stool' });
    prims.push({ k: 'cyl', a: [0, J.hipY - 5, -3], b: [0, J.hipY - 2, -3], r: 7, ramp: 'grey', lv: 1, g: 'seat' });
    // beard + headband
    prims.push({ k: 'ball', p: J.headPt([0, -4, 3.5]), r: [6, 5, 5], ramp: 'wood', lv: 2, g: 'beard' });
    prims.push({ k: 'ball', p: J.headPt([0, 2.5, -1]), r: [7.9, 6.2, 7.9], ramp: 'wood', lv: 1, g: 'hair' });
    prims.push({ k: 'ball', p: J.headPt([0, 3, 0]), r: [8.1, 1.4, 8.1], ramp: 'red', lv: 3, g: 'band' });
    prims.push({ k: 'ball', p: J.T([0, J.hipY + 16, 6.6]), r: [4.5, 3.5, 1], ramp: 'bone', lv: 3, g: 'logo' });
    eyes(J, prims, { kind: 'glow', col: INK, spread: 2.6, y: 0.6, w: 1, h: 2 });
    mouth(J, prims, { kind: 'open', w: 3, y: -3.5, h: 2 });
    for (const [s, up] of [[1, p.sticks[0]], [-1, p.sticks[1]]]) {
      const A = s > 0 ? J.armL : J.armR;
      const dir = vnorm(vsub(A.hand, A.elbow));
      const tip = vadd(A.hand, vmul(vnorm(vadd(dir, up ? [0, 0.9, 0] : [0, -0.6, 0.6])), 13));
      prims.push({ k: 'cap', a: A.hand, b: tip, r: 1, ramp: 'wood', lv: 4, g: 'stick' + s });
    }
    return null;
  },
  hands(J0, p) {
    const [l, r] = p.sticks;
    return { handL: [9, J0.hipY + (l ? 22 : 12), 14], handR: [-9, J0.hipY + (r ? 22 : 12), 14] };
  }
};

// bassist: beanie, hoodie, long bass; cowers behind the amps when things get hairy
CHARS.bassist = {
  size: [64, 96], scale: 1 / 80, anims: { play: { frames: 4, fps: 4.67, loop: true }, hide: { frames: 2, fps: 8, loop: true } },
  dims: { thigh: 18, shin: 17, foot: 3, hipW: 4.2, torso: 24, shW: 10, upper: 12, fore: 12, headR: 7.5, neck: 2, chestR: [10, 11, 7], thighR: 4.4, armR: 3.4 },
  look: { skin: 'skin', shirt: 'teal', shirtLv: 2, pants: 'grey', pantsLv: 2, shoes: 'red', shoesLv: 2, sleeve: 'teal', fore: 'teal', hands: 'skin' },
  pose(anim, f) {
    const g = { name: 'bass', s: 0.6, c: [-4, 2, 9], ang: 22 };
    if (anim === 'hide') return { g: Object.assign(g, { c: [0, 26, 22], ang: 80, tilt: -20 }), crouch: 16, lean: 0.75, nod: 30, legL: [80, 120, 10], legR: [70, 120, 10], hide: true, hipX: f ? 0.7 : -0.7, face: 'open' };
    return { g, nod: [0, 10, 0, 6][f], bob: f % 2 ? -1 : 0, legL: [3, 3, 8], legR: [-3, 3, 8], strum: f % 2, face: 'flat' };
  },
  build(J, p, prims) {
    const gf = guitarFrame(J, p.g); prims.push(gf.prim);
    prims.push({ k: 'ball', p: J.headPt([0, 3.8, -0.6]), r: [8.3, 5.8, 8.4], ramp: 'red', lv: 2, g: 'beanie' });
    prims.push({ k: 'ball', p: J.headPt([0, 7.5, -1]), r: 2.4, ramp: 'bone', lv: 3, g: 'pom' });
    prims.push({ k: 'ball', p: J.T([0, J.hipY + 23, -6]), r: [7, 5, 4], ramp: 'teal', lv: 1, g: 'hood' });
    eyes(J, prims, { kind: 'glow', col: p.hide ? P('bone', 4) : INK, spread: 2.6, y: 0.4, w: p.hide ? 2 : 1, h: 2 });
    mouth(J, prims, { kind: p.face === 'open' ? 'open' : 'flat', w: 3, y: -3.6, h: 2 });
    if (p.hide) for (const s of [1, -1]) prims.push({ k: 'ball', p: J.headPt([s * 9, 4, 3]), r: [1, 1.6, 1], rgb: P('cyan', 4), g: 'sweat' + s });
    return gf;
  },
  hands(J0, p, gf) {
    if (p.hide) return { handL: [7, J0.hipY + 42 - 16, 10], handR: [-7, J0.hipY + 42 - 16, 10] };
    return { handL: gf.atT(54, 0, 2), handR: gf.atT(18, p.strum ? -3 : 4, 3) };
  }
};

// ---------- frame rendering ----------
function frame(name, anim, angle, f) {
  const C = CHARS[name]; const [W, H] = C.size;
  const p = C.pose(anim, f);
  const gy = H - 2;
  if (p.only2D) return ending(name, anim, angle, p.f, W, H, gy);
  // two passes: build the skeleton with default arms to find the guitar, then aim the hands
  let J = skeleton(C.dims, p);
  const prims0 = [];
  const gf0 = C.build(J, p, prims0);
  Object.assign(p, C.hands(J, p, gf0));
  J = skeleton(C.dims, p);
  const prims = [];
  limbs(J, C.look, prims);
  C.build(J, p, prims);
  const cam = Object.assign({ w: W, h: H, angle, cx: W / 2, gy, scale: 1 }, p.cam || {});
  const pix = render(prims, cam);
  if (p.flashWhite) { // shredder about to pop: white-hot outline glow
    const o = pix.clone();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (o.alpha(x, y) && o.get(x, y)[0] === 0x14 && o.get(x, y)[2] === 0x1c) pix.set(x, y, P('bone', 4));
    pix.outline(P('pink', 4));
  }
  if (p.stars) stars(pix, W / 2, gy - 24, 4, 16, f * 0.9);
  if (p.flames2D) { flame(pix, W / 2 - 18, gy, 28, 40 + p.flames2D * 15, 'lf' + f); flame(pix, W / 2 + 18, gy, 28, 36 + p.flames2D * 15, 'rf' + f); flame(pix, W / 2, gy, 40, 60 + p.flames2D * 20, 'cf' + f); pix.outline(INK); }
  if (p.melt) { const r = rng('melt' + f + angle); puddle(pix, W / 2, gy + 1, 12 + p.melt * 6, 2 + p.melt, 'ghoul', 'mp' + f); for (let i = 0; i < 4 + p.melt * 2; i++) { const x = W / 2 + (r() - 0.5) * 30, y = gy - 10 - r() * 30; pix.vline(Math.round(x), Math.round(y), Math.round(y + 3 + r() * 4), P('ghoul', 3)); } }
  return pix;
}

// final death frames: mostly 2D and identical for every angle (the packer deduplicates them)
function ending(name, anim, angle, f, W, H, gy) {
  const pix = new Pix(W, H); const cx = W / 2;
  if (name === 'shredder') {
    // 3: pop! a cloud of hairspray and picks, 4-5: picks rain down, 6: pile of picks, wig and the V
    if (f === 3) { pix.ellipse(cx, gy - 44, 26, 22, (x, y, dx, dy) => P('bone', dy < 0 ? 4 : 3)); pix.ellipse(cx, gy - 44, 16, 13, P('pink', 4)); burstPicks(pix, cx, gy - 44, 36, 34, 'sp3'); }
    if (f === 4) { burstPicks(pix, cx, gy - 30, 40, 36, 'sp4', 6); wig(pix, cx + 6, gy - 52); }
    if (f === 5) { burstPicks(pix, cx, gy - 12, 40, 30, 'sp5', 3); wig(pix, cx + 2, gy - 26); }
    if (f === 6) { lyingGuitar(pix, 'vee', cx - 4, gy - 3, 0.5); for (let i = 0; i < 26; i++) { const r = rng('pile' + i); pick(pix, cx - 22 + r() * 44, gy - 3 - r() * 6 * (1 - Math.abs(r() - 0.5)), ['pink', 'gold', 'cyan', 'lime', 'red'][i % 5], i % 4); } wig(pix, cx + 10, gy - 10); }
  }
  if (name === 'grunge') {
    // 4: heap of flannel and jeans, 5: same heap, steaming, beanie on top
    flannelHeap(pix, cx, gy, f);
  }
  if (name === 'blues') {
    // 4-6: a blue puddle, the fedora and shades floating on it
    puddle(pix, cx, gy + 1, 26 + (f - 4) * 2, 4, 'ghoul', 'bp' + f);
    fedora(pix, cx - 4 + (f - 4), gy - 5);
    pix.rect(cx + 10, gy - 4, 3, 2, P('ink', 0)); pix.rect(cx + 15, gy - 4, 3, 2, P('ink', 0)); pix.hline(cx + 13, cx + 14, gy - 4, P('metal', 3));
    if (f >= 5) for (let i = 0; i < 3; i++) pix.ellipse(cx - 16 + i * 9, gy - 8 - ((f + i) % 3) * 4, 1.5, 1.5, P('cyan', 4));
    if (f === 6) lyingGuitar(pix, 'hollow', cx + 2, gy - 1, 0.4);
    pix.outline(INK);
  }
  if (name === 'lefty') {
    // 4-5: pillar of fire, 6-7: smoking pile of ash, a scorched guitar still burning
    if (f <= 5) { flame(pix, cx, gy, 70, 110 - (f - 4) * 30, 'lx' + f); flame(pix, cx - 20, gy, 40, 60, 'ly' + f); flame(pix, cx + 22, gy, 40, 70, 'lz' + f); }
    else {
      pix.ellipse(cx, gy - 5, 30, 7, (x, y, dx, dy) => P('grey', dy < -0.3 ? 3 : 2));
      pix.ellipse(cx - 6, gy - 9, 14, 6, (x, y, dx, dy) => P('grey', dy < -0.3 ? 4 : 2));
      lyingGuitar(pix, 'lefty', cx + 8, gy - 4, 0.75, true);
      flame(pix, cx + 14, gy - 6, 24, 22 - (f - 6) * 6, 'lg' + f);
      for (let i = 0; i < 3; i++) pix.ellipse(cx - 10 + i * 8, gy - 22 - i * 8 - (f - 6) * 6, 4 + i, 3 + i, P('grey', 3));
      pix.rect(cx - 12, gy - 10, 4, 2, P('ink', 0)); pix.rect(cx - 6, gy - 10, 4, 2, P('ink', 0));
      for (const s of [-1, 1]) pix.line(cx - 6 + s * 12, gy - 6, cx - 6 + s * 16, gy - 14, P('bone', 3), 2);
    }
    pix.outline(INK);
  }
  if (name !== 'blues' && name !== 'lefty') pix.outline(INK);
  return pix;
}
function wig(pix, x, y) {
  for (const [dx, dy, r] of [[0, 0, 7], [-6, 2, 5], [6, 2, 5], [-8, 7, 4], [8, 7, 4], [0, -4, 5]]) pix.ball(x + dx, y + dy, r, r * 0.85, 'gold', 3);
  pix.ellipse(x, y + 1, 6, 1.2, P('pink', 3));
}
function fedora(pix, x, y) {
  pix.ellipse(x, y + 2, 13, 2.5, (a, b, dx, dy) => P('grey', dy < 0 ? 2 : 1));
  pix.rect(x - 7, y - 6, 14, 7, (a, b, i) => P('grey', i < 3 ? 3 : 2));
  pix.rect(x - 7, y - 1, 14, 2, P('red', 2));
}
function flannelHeap(pix, cx, gy, f) {
  pix.ellipse(cx, gy - 7, 26, 8, (x, y, dx, dy, d) => plaid('red')(dx, dy, x, y, dy < -0.4 ? 1 : dy > 0.4 ? -1 : 0));
  pix.ellipse(cx + 14, gy - 4, 12, 4, (x, y, dx, dy) => P('denim', dy < 0 ? 3 : 2));
  pix.rect(cx + 18, gy - 6, 3, 3, P('zombie', 3));
  pix.ellipse(cx - 18, gy - 3, 6, 3, P('bone', 2));
  pix.ellipse(cx - 2, gy - 14, 9, 6, (x, y, dx, dy) => P('denim', dy < -0.2 ? 2 : 1)); pix.ellipse(cx - 2, gy - 9, 10, 2, P('denim', 2));
  for (let i = 0; i < 5; i++) { const x = cx - 14 + i * 7; pix.line(x, gy - 4, x + (i % 2 ? 3 : -3), gy - 2, P('wood', 1)); }
  lyingGuitar(pix, 'grunge', cx + 6, gy - 1, 0.45, false, true);
  // stink lines
  for (let i = 0; i < 3; i++) { const x = cx - 10 + i * 10, y0 = gy - 22 - ((f + i) % 2) * 3; for (let j = 0; j < 10; j++) pix.set(x + Math.round(Math.sin((j + f * 2) * 0.9) * 2), y0 - j, P('lime', 3)); }
}
function lyingGuitar(pix, name, cx, by, s, flip, broken) {
  const paint = INS.painter(name), d = INS.DEFS[name];
  const L = d.L * s, x0 = cx - L / 2;
  for (let y = -12; y <= 12; y++) for (let x = 0; x < L; x++) {
    const u = flip ? d.L - x / s : x / s, v = y / s / 0.55;
    if (broken && u > 50 && u < 56) continue;
    const c = paint(u, v, 1 / s); if (c) pix.set(Math.round(x0 + x), Math.round(by + y * 0.55 - 6 * s), c);
  }
}

module.exports = { CHARS, frame, pick, flame, burstPicks, sparkle, puddle, stars };
