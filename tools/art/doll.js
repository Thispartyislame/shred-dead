// "Paper doll" renderer: characters are built from simple 3D primitives (balls, capsules, cylinders,
// flat plates, dots) in model space and rasterised orthographically for any of the 8 view angles.
// That keeps all angles of a character consistent. Model space (pixels): x = character's left
// (screen-right when facing the viewer), y = up from the feet, z = towards the viewer at angle 0.
// View angle k (0..4): 0 faces the viewer, 2 faces screen-left, 4 shows the back (see yawOf).
'use strict';
const { Pix, P, INK, dith } = require('./pix');

function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vmul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function vlen(a) { return Math.hypot(a[0], a[1], a[2]); }
function vnorm(a) { const l = vlen(a) || 1; return vmul(a, 1 / l); }
function lerp(a, b, t) { return a + (b - a) * t; }
function vlerp(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
// rotate a vector about the x axis (pitch, + tips the top backwards, away from the character's front)
function rotX(v, t) { const c = Math.cos(t), s = Math.sin(t); return [v[0], v[1] * c + v[2] * s, -v[1] * s + v[2] * c]; }
// rotate about the z axis (roll, + tips the top towards the character's right side = -x)
function rotZ(v, t) { const c = Math.cos(t), s = Math.sin(t); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; }
function rotY(v, t) { const c = Math.cos(t), s = Math.sin(t); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }

// View angle k turns the character clockwise seen from above (counter-clockwise on the y-down map), matching the
// engine's E.angleIndex: angle 2 faces screen-left (we see its left side), 6 (mirror of 2) faces screen-right.
function yawOf(cam) { return -cam.angle * Math.PI / 4 + (cam.spin || 0); }
// cam: { w, h, angle (0..7), cx, gy (ground y in px), pitch, roll, sx, sy (squash), lift, spin }
function makeProj(cam) {
  const yaw = yawOf(cam);
  const sx = cam.sx || 1, sy = cam.sy || 1, sc = cam.scale || 1;
  return function (p) {
    let v = [p[0] * sx, p[1] * sy, p[2] * sx];
    if (cam.pitch) v = rotX(v, cam.pitch);
    if (cam.roll) v = rotZ(v, cam.roll);
    if (cam.dz) v = [v[0], v[1], v[2] + cam.dz];
    v = rotY(v, yaw);
    return [cam.cx + v[0] * sc, cam.gy - (v[1] + (cam.lift || 0)) * sc, v[2] * sc];
  };
}

function lightLevel(nx, ny, x, y) {
  const l = -(nx * 0.55 + ny * 0.8);
  let s = 0;
  if (l > 0.5) s = 1; else if (l > 0.28 && dith(x, y) < 0.5) s = 1;
  if (l < -0.3) s = -1;
  return s;
}

// render primitives into a Pix. Each prim: { k: 'ball'|'cap'|'cyl'|'plate'|'dot', ramp, lv, g (group) ... }
function render(prims, cam) {
  const W = cam.w, H = cam.h;
  const pix = cam.into || new Pix(W, H);
  const zb = new Float32Array(W * H).fill(-1e9);
  const gb = new Int32Array(W * H).fill(-1);
  const proj = makeProj(cam);
  const sc = (cam.scale || 1) * (cam.sx || 1);
  const groups = {}; let gid = 0;
  const gidOf = g => (g in groups ? groups[g] : (groups[g] = gid++));
  const dots = []; let anon = 0;
  function plot(x, y, z, col, g) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x; if (z < zb[i]) return;
    zb[i] = z; gb[i] = g; pix.set(x, y, col);
  }
  for (const pr of prims) {
    const g = gidOf(pr.g || ('_' + (anon++)));
    const lv = pr.lv == null ? 2 : pr.lv;
    const col = (s, x, y) => pr.rgb ? pr.rgb : P(pr.ramp, lv + s);
    if (pr.k === 'ball') {
      const c = proj(pr.p);
      const r = Array.isArray(pr.r) ? pr.r : [pr.r, pr.r, pr.r];
      const yaw = yawOf(cam);
      const rx = Math.hypot(r[0] * Math.cos(yaw), r[2] * Math.sin(yaw)) * sc;
      const ry = r[1] * sc * (cam.sy || 1), rz = (r[0] + r[2]) / 2 * sc;
      for (let y = Math.floor(c[1] - ry - 1); y <= Math.ceil(c[1] + ry + 1); y++)
        for (let x = Math.floor(c[0] - rx - 1); x <= Math.ceil(c[0] + rx + 1); x++) {
          const dx = (x + 0.5 - c[0]) / rx, dy = (y + 0.5 - c[1]) / ry, d = dx * dx + dy * dy;
          if (d > 1) continue;
          let s = lightLevel(dx, dy, x, y); if (d > 0.8 && -(dx * 0.55 + dy * 0.8) < 0) s -= 1;
          const cc = pr.paint ? pr.paint(dx, dy, x, y, s) : col(s, x, y);
          if (cc) plot(x, y, c[2] + rz * Math.sqrt(1 - d), cc, g);
        }
    } else if (pr.k === 'cap' || pr.k === 'cyl') {
      const a = proj(pr.a), b = proj(pr.b);
      const r0 = (pr.r0 != null ? pr.r0 : pr.r) * sc, r1 = (pr.r1 != null ? pr.r1 : pr.r) * sc;
      const ax = b[0] - a[0], ay = b[1] - a[1], L2 = ax * ax + ay * ay || 1e-6;
      const rm = Math.max(r0, r1);
      for (let y = Math.floor(Math.min(a[1], b[1]) - rm - 1); y <= Math.ceil(Math.max(a[1], b[1]) + rm + 1); y++)
        for (let x = Math.floor(Math.min(a[0], b[0]) - rm - 1); x <= Math.ceil(Math.max(a[0], b[0]) + rm + 1); x++) {
          const px = x + 0.5 - a[0], py = y + 0.5 - a[1];
          let t = (px * ax + py * ay) / L2;
          if (pr.k === 'cyl' && (t < -0.02 || t > 1.02)) {
            // flat ends: elliptical cap at the end facing up the screen
            const e = t < 0 ? a : b; const rr = t < 0 ? r0 : r1;
            const ex = (x + 0.5 - e[0]) / rr, ey = (y + 0.5 - e[1]) / (rr * 0.35);
            if (ex * ex + ey * ey > 1) continue;
            const top = (t < 0 ? a[1] < b[1] : b[1] < a[1]);
            plot(x, y, e[2] + rr, top ? col(1, x, y) : col(-1, x, y), g);
            continue;
          }
          t = Math.max(0, Math.min(1, t));
          const qx = px - ax * t, qy = py - ay * t, d = Math.hypot(qx, qy), r = lerp(r0, r1, t);
          if (d > r) continue;
          const nx = qx / r, ny = qy / r;
          let s = lightLevel(nx, ny, x, y); if (d > r * 0.8 && -(nx * 0.55 + ny * 0.8) < 0) s -= 1;
          const cc = pr.paint ? pr.paint(t, nx, ny, x, y, s) : col(s, x, y);
          if (cc) plot(x, y, lerp(a[2], b[2], t) + r * Math.sqrt(Math.max(0, 1 - (d / r) ** 2)), cc, g);
        }
    } else if (pr.k === 'plate') {
      // flat plate: origin o, axes u, v (unit vectors * 1), polygon in (u,v) or a paint(u,v) over a box
      // thickness th (px) is drawn by stacking layers along the normal
      const n = vnorm(cross(pr.u, pr.v)); const th = pr.th || 2;
      const layers = Math.max(1, Math.round(th));
      const box = pr.box; // [u0,v0,u1,v1]
      for (let li = 0; li < layers; li++) {
        const off = (li / Math.max(1, layers - 1) - 0.5) * th;
        const o = vadd(pr.o, vmul(n, off));
        const O = proj(o), U = vsub(proj(vadd(o, pr.u)), O), V = vsub(proj(vadd(o, pr.v)), O);
        const det = U[0] * V[1] - U[1] * V[0];
        const front = (li === layers - 1) === (n_dot_view(n, cam) >= 0);
        const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([u, v]) => [O[0] + U[0] * u + V[0] * v, O[1] + U[1] * u + V[1] * v]);
        const minx = Math.floor(Math.min(...corners.map(c => c[0]))) - 1, maxx = Math.ceil(Math.max(...corners.map(c => c[0]))) + 1;
        const miny = Math.floor(Math.min(...corners.map(c => c[1]))) - 1, maxy = Math.ceil(Math.max(...corners.map(c => c[1]))) + 1;
        if (Math.abs(det) > 0.25) {
          for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
            const qx = x + 0.5 - O[0], qy = y + 0.5 - O[1];
            const u = (qx * V[1] - qy * V[0]) / det, v = (U[0] * qy - U[1] * qx) / det;
            if (u < box[0] || u > box[2] || v < box[1] || v > box[3]) continue;
            const cc = pr.paint(u, v, front);
            if (!cc) continue;
            const z = O[2] + U[2] * u + V[2] * v;
            plot(x, y, z, front ? cc : darker(cc), g);
          }
        } else {
          // edge-on: sample the plate along its visible axis and draw it as a line
          const steps = Math.ceil((box[2] - box[0]) + (box[3] - box[1])) * 2;
          for (let i = 0; i <= steps; i++) for (let j = 0; j <= 12; j++) {
            const u = lerp(box[0], box[2], i / steps), v = lerp(box[1], box[3], j / 12);
            const cc = pr.paint(u, v, true); if (!cc) continue;
            const x = Math.floor(O[0] + U[0] * u + V[0] * v), y = Math.floor(O[1] + U[1] * u + V[1] * v);
            plot(x, y, O[2] + U[2] * u + V[2] * v, darker(cc), g);
          }
        }
      }
    } else if (pr.k === 'dot') {
      dots.push(pr);
    }
  }
  // part separation: darken the front part's edge where it overlaps a farther part
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (gb[i] < 0) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X; if (gb[j] < 0 || gb[j] === gb[i]) continue;
      if (zb[i] - zb[j] > (cam.selout || 2.5)) { out.push(i); break; }
    }
  }
  for (const i of out) { const c = pix.get(i % W, (i / W) | 0); pix.set(i % W, (i / W) | 0, darker(darker(c))); }
  // dots (eyes, mouths, buttons): drawn if not hidden behind something nearer
  for (const pr of dots) {
    const c = proj(pr.p); const w = pr.w || 1, h = pr.h || 1;
    const x0 = Math.round(c[0] - w / 2), y0 = Math.round(c[1] - h / 2);
    const fx = Math.min(W - 1, Math.max(0, Math.round(c[0]))), fy = Math.min(H - 1, Math.max(0, Math.round(c[1])));
    if (zb[fy * W + fx] > c[2] + (pr.tol || 3)) continue;
    if (pr.facing != null) { // only when the surface normal faces the viewer
      const nz = makeProj(Object.assign({}, cam, { cx: 0, gy: 0, lift: 0, scale: 1 }))(pr.n || [0, 0, 1])[2];
      if (nz < pr.facing) continue;
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = x0 + i, Y = y0 + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      if (pr.mask && !pr.mask(i, j)) continue;
      pix.set(X, Y, pr.rgb); zb[Y * W + X] = c[2] + 0.1;
    }
  }
  if (cam.outline !== false) pix.outline(INK);
  return pix;
}
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function n_dot_view(n, cam) {
  let v = n; if (cam.pitch) v = rotX(v, cam.pitch); if (cam.roll) v = rotZ(v, cam.roll);
  v = rotY(v, yawOf(cam)); return v[2];
}
function darker(c) {
  // step a colour one shade down by finding it in the palette; fall back to scaling
  const pal = require('./pix').RGB;
  for (const k in pal) { const r = pal[k]; for (let i = 0; i < 5; i++) if (r[i][0] === c[0] && r[i][1] === c[1] && r[i][2] === c[2]) return r[Math.max(0, i - 1)]; }
  return [c[0] * 0.7 | 0, c[1] * 0.7 | 0, c[2] * 0.7 | 0];
}

module.exports = { render, vadd, vsub, vmul, vnorm, vlerp, lerp, rotX, rotY, rotZ, cross, darker, makeProj };
