// Resolution-independent instrument shapes. Each instrument is laid out along u (0 = tail of the body,
// L = tip of the headstock) and v (across the neck, + = bass side). paint(u, v, px) returns a colour
// or null; px is the size of one output pixel in instrument units (keeps strings 1px wide when small).
// Used by the enemy dolls (as a flat plate), the pickups and the HUD view sprites.
'use strict';
const { P } = require('./pix');

function circ(u, v, cu, cv, r) { return (u - cu) ** 2 + (v - cv) ** 2 <= r * r; }
function inRect(u, v, u0, v0, u1, v1) { return u >= u0 && u <= u1 && v >= v0 && v <= v1; }

const DEFS = {
  // Old Faithful: battered cherry double-cut with duct tape and stickers
  electric: {
    L: 84, neck: [31, 72], neckW: 3.2, head: [72, 84], headW: 4.6, strings: 6, bridge: 6,
    body: (u, v) => circ(u, v, 10, 0, 12.5) || circ(u, v, 23, 0, 9.5) || circ(u, v, 30, 6.5, 3.6) || circ(u, v, 30, -6.5, 3.6) || inRect(u, v, 20, -9, 31, 9) && !(u > 26 && Math.abs(v) < 4 && u > 31),
    top: (u, v) => {
      if (inRect(u, v, 14, -6, 25, 9.5) && v > -6 + (u - 14) * 0.2) return P('bone', 3);          // pickguard
      const d = Math.hypot(u - 12, v) / 14; return P('red', d > 0.9 ? 1 : d > 0.65 ? 2 : 3);    // cherry burst
    },
    extra: (u, v) => {
      if (inRect(u, v, 4, -9, 11, -4)) return P('metal', 3);                       // duct tape patch
      if (circ(u, v, 7, 7, 2.4)) return P('gold', 3);                              // star sticker
      if (inRect(u, v, 10.5, -5, 12.5, 5) || inRect(u, v, 19.5, -5, 21.5, 5)) return P('grey', 1); // pickups
      if (circ(u, v, 4, -2, 1.3) || circ(u, v, 3, 3, 1.3)) return P('gold', 2);    // knobs
      return null;
    },
    neckCol: 'wood', boardCol: ['wood', 0], headCol: ['red', 2]
  },
  // Twang Gun: banjo
  banjo: {
    L: 96, neck: [26, 84], neckW: 2.6, head: [84, 96], headW: 4, strings: 5, bridge: 6,
    body: (u, v) => circ(u, v, 13, 0, 13.5),
    top: (u, v) => {
      const d = Math.hypot(u - 13, v);
      if (d > 12) return P('metal', d > 13 ? 2 : 4);       // tone ring / rim
      if (d > 11) return P('wood', 2);
      return P('bone', d < 4 ? 4 : 3);                     // drum head
    },
    extra: (u, v) => { if (inRect(u, v, 7, -4.5, 8.5, 4.5)) return P('wood', 1); if (circ(u, v, 17, 6, 1.6)) return P('red', 3); return null; },
    peg: [56, -3.4],
    neckCol: 'wood', boardCol: ['grey', 1], headCol: ['wood', 1]
  },
  // Low End: long-scale black bass with a red pickguard
  bass: {
    L: 112, neck: [33, 98], neckW: 3.4, head: [98, 112], headW: 4.4, strings: 4, bridge: 6,
    body: (u, v) => circ(u, v, 11, 0, 14) || circ(u, v, 25, -1.5, 10) || circ(u, v, 33, 8.5, 4.2) || circ(u, v, 30, -7.5, 3.5) || inRect(u, v, 22, -8, 33, 10),
    top: (u, v) => {
      if (inRect(u, v, 12, -7.5, 30, 9) && !(u > 26 && v < -2)) return P('red', 2);
      return P('grey', Math.hypot(u - 12, v) > 12 ? 0 : 1);
    },
    extra: (u, v) => { if (inRect(u, v, 16, -5, 19, 5)) return P('grey', 0); if (circ(u, v, 5, -5, 1.6) || circ(u, v, 4, 0, 1.6)) return P('metal', 4); return null; },
    neckCol: 'wood', boardCol: ['wood', 0], headCol: ['grey', 1]
  },
  // the shredder's pointy V with pink zebra stripes
  vee: {
    L: 82, neck: [34, 70], neckW: 3, head: [70, 82], headW: 5, strings: 6, bridge: 8, pointyHead: true,
    body: (u, v) => u >= 0 && u <= 38 && Math.abs(v) <= (38 - u) * 0.45 + 3 && Math.abs(v) >= (17 - u) * 0.85,
    top: (u, v) => (Math.floor((u * 0.6 + v * 1.1) / 3) % 2 === 0 ? P('pink', 3) : P('bone', 4)),
    extra: (u, v) => (inRect(u, v, 14, -4.5, 16.5, 4.5) || inRect(u, v, 22, -4, 24.5, 4) ? P('grey', 0) : null),
    neckCol: 'grey', boardCol: ['grey', 0], headCol: ['pink', 3]
  },
  // blues ghoul's sunburst hollow-body
  hollow: {
    L: 86, neck: [36, 74], neckW: 3.2, head: [74, 86], headW: 5, strings: 6, bridge: 9,
    body: (u, v) => circ(u, v, 12, 0, 14.5) || circ(u, v, 29, 0, 11.5),
    top: (u, v) => {
      if ((Math.abs(u - 16) < 6 && Math.abs(Math.abs(v) - 8) < 0.9)) return P('ink', 0); // f-holes
      const d = Math.max(Math.hypot(u - 12, v) / 14.5, Math.hypot(u - 29, v) / 11.5 * 0.9);
      return d > 0.85 ? P('wood', 1) : d > 0.6 ? P('fire', 2) : P('gold', 3);
    },
    extra: (u, v) => (inRect(u, v, 22, -4, 24.5, 4) || inRect(u, v, 30, -4, 32.5, 4) ? P('metal', 3) : null),
    neckCol: 'wood', boardCol: ['wood', 0], headCol: ['grey', 0]
  },
  // grunge zombie's taped-up offset guitar
  grunge: {
    L: 82, neck: [31, 70], neckW: 3, head: [70, 82], headW: 4.4, strings: 6, bridge: 6,
    body: (u, v) => circ(u, v, 11, 1, 12.5) || circ(u, v, 24, -1, 9) || circ(u, v, 30, 7, 3.4),
    top: (u, v) => {
      if ((u * 3 + v * 7) % 23 < 2) return P('bone', 2); // scratches
      return P('teal', Math.hypot(u - 11, v) > 11 ? 1 : 2);
    },
    extra: (u, v) => { if (inRect(u, v, 4, 2, 14, 5)) return P('metal', 3); if (circ(u, v, 20, 5, 2.2)) return P('pink', 3); return null; },
    neckCol: 'wood', boardCol: ['wood', 0], headCol: ['teal', 1]
  },
  // the boss's scorched white strat-ish guitar (always on fire in-game)
  lefty: {
    L: 86, neck: [31, 73], neckW: 3.2, head: [73, 86], headW: 4.6, strings: 6, bridge: 6,
    body: (u, v) => circ(u, v, 11, 0, 13) || circ(u, v, 24, 0, 9.5) || circ(u, v, 31, 7, 4) || circ(u, v, 30, -6, 3),
    top: (u, v) => {
      const n = Math.sin(u * 0.45 + 1) * Math.cos(v * 0.5);
      if (n > 0.6 && Math.hypot(u - 11, v) > 6) return P('grey', 0); // scorch marks
      if (inRect(u, v, 13, -8, 27, 6)) return P('bone', 2);
      return P('bone', 4);
    },
    extra: (u, v) => (inRect(u, v, 12, -5, 13.5, 5) || inRect(u, v, 18, -5, 19.5, 5) || inRect(u, v, 24, -5, 25.5, 5) ? P('grey', 0) : null),
    neckCol: 'wood', boardCol: ['wood', 0], headCol: ['bone', 3]
  }
};

function painter(name) {
  const d = DEFS[name];
  return function paint(u, v, px) {
    px = px || 1;
    const n = d.strings, sp = (d.neckW * 2 - 1) / Math.max(1, n - 1);
    // headstock
    if (u >= d.head[0] && u <= d.head[1]) {
      const t = (u - d.head[0]) / (d.head[1] - d.head[0]);
      const w = d.pointyHead ? d.headW * (1 - t * 0.85) : d.headW;
      const vv = d.pointyHead ? v - t * 3 : v;
      if (Math.abs(vv) <= w) {
        if (!d.pointyHead && Math.abs(Math.abs(vv) - (w - 1)) < Math.max(0.6, px * 0.5) && Math.floor((u - d.head[0]) / 3) % 2 === 1) return P('metal', 4); // tuners
        return P(d.headCol[0], d.headCol[1] + (vv > w * 0.5 ? 1 : 0));
      }
    }
    // neck
    if (u >= d.neck[0] - 1 && u < d.head[0] && Math.abs(v) <= d.neckW) {
      if (px < sp * 0.9) { for (let i = 0; i < n; i++) if (u >= d.bridge && Math.abs(v - (-d.neckW + 0.5 + i * sp)) < Math.max(0.28, px * 0.5)) return P('bone', 4); }
      else if (Math.abs(v) < px * 0.5 && ((u / px) | 0) % 3 !== 0) return P('bone', 2); // small: one hint of strings
      if (d.peg && u < d.peg[0] && u > d.peg[0] - 1.5 && Math.abs(v - d.peg[1]) < 1) return P('bone', 4);
      if (px < 1 && Math.abs(((u - d.neck[0]) % 5) - 2.5) < Math.max(0.3, px * 0.5)) return P('metal', 4); // frets
      if (Math.abs(v) > d.neckW - Math.max(0.6, px)) return P(d.neckCol, 1);
      return P(d.boardCol[0], d.boardCol[1]);
    }
    if (d.peg && circ(u, v, d.peg[0], d.peg[1] - 1, 1.2)) return P('bone', 3);
    // body
    if (d.body(u, v)) {
      // strings across the body from the bridge
      if (u >= d.bridge && Math.abs(v) <= d.neckW && px < sp * 0.9) for (let i = 0; i < n; i++) if (Math.abs(v - (-d.neckW + 0.5 + i * sp)) < Math.max(0.28, px * 0.5)) return P('bone', 4);
      if (u >= d.bridge - 1.5 && u < d.bridge && Math.abs(v) < d.neckW + 1) return P('metal', 3);
      // edge darkening
      const e = Math.max(0.8, px * 1.1);
      if (!d.body(u + e, v) || !d.body(u - e, v) || !d.body(u, v + e) || !d.body(u, v - e)) { const c = d.top(u, v); return [c[0] * 0.55 | 0, c[1] * 0.55 | 0, c[2] * 0.6 | 0]; }
      return d.extra(u, v) || d.top(u, v);
    }
    return null;
  };
}

// bounding box in instrument units [u0, v0, u1, v1]
function bounds(name) { const d = DEFS[name]; return [-1, -20, d.L + 1, 20]; }

module.exports = { DEFS, painter, bounds };
