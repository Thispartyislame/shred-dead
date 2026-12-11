// Node harness for combat tests: loads js/game/*.js into a vm sandbox with small fakes of the core
// (event bus, seeded RNG, input, systems loop), SD.collide (grid collision, los, sweep, BFS path) and
// SD.engine (loadLevel, movers, breakGlass). Exported function = a smoke test; `.make(level)` builds a sim.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

// A small test level. Legend: # wall, . floor, D door, L locked door (pass), S stage (fh .5), P jump pad,
// T lift (0..1), X secret, G glass.
const TEST_LEVEL = {
  id: 'test', name: 'Test Club', song: { bpm: 120, key: 'E', mode: 'minor', chords: ['Em'] },
  legend: {
    '#': { solid: true }, '.': {}, 'D': { door: {} }, 'L': { door: { key: 'pass' } }, 'S': { fh: 0.5, stage: true },
    'P': { jumppad: { vz: 9 } }, 'T': { lift: { low: 0, high: 1, speed: 2 } }, 'X': { secret: true }, 'G': { glass: true }
  },
  rows: [
    '####################',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#########D######L###',
    '#XX.....#.....#....#',
    '#XX.....#.....#....#',
    '####################'
  ],
  things: [{ type: 'player_start', x: 3.5, y: 3.5, angle: 0 }, { type: 'boss_spot', id: 'boss_spot', x: 15.5, y: 2.5 }],
  triggers: [{ id: 'exit', x0: 15, y0: 7, x1: 18, y1: 8 }],
  spawners: { front: [{ x: 17.5, y: 1.5 }, { x: 17.5, y: 4.5 }] },
  waves: [], flow: [], secrets: 1
};

function make(level, opts) {
  opts = opts || {};
  level = JSON.parse(JSON.stringify(level || TEST_LEVEL));
  const events = [];
  const held = {}, pressed = {};
  const ctx = { console, Math, JSON, Object, Array, Int32Array, Number, String, Error, isFinite, setTimeout };
  ctx.window = ctx;
  const SD = ctx.SD = {};
  // ---- core fake (C2)
  SD.TICK = 1 / 60;
  let seed = 1;
  SD.rand = function () { let t = (seed += 0x6D2B79F5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  SD.randInt = n => Math.floor(SD.rand() * n);
  const listeners = {};
  SD.on = (n, f) => { (listeners[n] = listeners[n] || []).push(f); };
  SD.off = (n, f) => { listeners[n] = (listeners[n] || []).filter(g => g !== f); };
  SD.emit = (n, d) => { events.push({ name: n, data: d, t: SD.world ? SD.world.time : 0 }); (listeners[n] || []).forEach(f => f(d)); };
  SD.hitstops = [];
  SD.hitstop = ms => SD.hitstops.push(ms);
  SD.input = { down: a => !!held[a], pressed: a => !!pressed[a], look: { dx: 0, dy: 0 } };
  SD.systems = [{ name: 'input', tick() {} }, { name: 'movers', tick(dt) { moversTick(dt); } }];
  SD.LEVELS = { test: level };

  // ---- grid helpers
  let W = null;
  const cell = (cx, cy) => (W = SD.world, cx < 0 || cy < 0 || cx >= W.w || cy >= W.h) ? { solid: true, cx, cy } : W.cells[cy * W.w + cx];
  const mover = (cx, cy) => SD.world.movers.find(m => m.cx === cx && m.cy === cy);
  function blocked(cx, cy) {
    const c = cell(cx, cy); if (c.solid && !c.door) return true;
    if (c.door) { const m = mover(cx, cy); return !m || m.open < 0.9; }
    if (c.glass && !c.broken) return true;
    return false;
  }
  function floorC(cx, cy) { const c = cell(cx, cy); if (c.lift) return mover(cx, cy).z; return c.fh || 0; }
  function ceilC(cx, cy) { const c = cell(cx, cy); return c.ch != null ? c.ch : 2; }
  // ---- collide fake (C4)
  SD.collide = {
    cellAt: (x, y) => { const cx = Math.floor(x), cy = Math.floor(y), c = cell(cx, cy); return Object.assign({}, c, { solid: blocked(cx, cy) || c.solid }); },
    floorAt: (x, y) => floorC(Math.floor(x), Math.floor(y)),
    ceilAt: (x, y) => ceilC(Math.floor(x), Math.floor(y)),
    groundZ(x, y, r) {
      let g = -99;
      for (const [ox, oy] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) {
        const cx = Math.floor(x + ox), cy = Math.floor(y + oy); if (blocked(cx, cy)) continue; g = Math.max(g, floorC(cx, cy));
      }
      return g === -99 ? floorC(Math.floor(x), Math.floor(y)) : g;
    },
    move(e, dx, dy) {
      let hit = false;
      const free = (x, y) => {
        const r = e.radius || 0.25;
        for (let cy = Math.floor(y - r); cy <= Math.floor(y + r - 1e-9); cy++)
          for (let cx = Math.floor(x - r); cx <= Math.floor(x + r - 1e-9); cx++) {
            if (blocked(cx, cy)) return false;
            if (floorC(cx, cy) > (e.z || 0) + 0.375) return false;
          }
        return true;
      };
      if (free(e.x + dx, e.y)) e.x += dx; else hit = true;
      if (free(e.x, e.y + dy)) e.y += dy; else hit = true;
      return { hitWall: hit };
    },
    los(x0, y0, z0, x1, y1, z1) {
      const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0), n = Math.ceil(d / 0.05);
      for (let i = 1; i < n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
        const cx = Math.floor(x), cy = Math.floor(y);
        if (blocked(cx, cy) || z < floorC(cx, cy) || z > ceilC(cx, cy)) return false;
      }
      return true;
    },
    sweep(x, y, z, dx, dy, dz) {
      const len = Math.hypot(dx, dy, dz), n = Math.max(1, Math.ceil(len / 0.02));
      for (let i = 1; i <= n; i++) {
        const t = i / n, px = x + dx * t, py = y + dy * t, pz = z + dz * t, cx = Math.floor(px), cy = Math.floor(py);
        if (blocked(cx, cy)) return { dist: len * (i - 1) / n, x: x + dx * (i - 1) / n, y: y + dy * (i - 1) / n, z: pz, entity: null, cx, cy };
      }
      return null;
    },
    near: () => [],
    path(fx, fy, tx, ty) {
      const s = [Math.floor(fx), Math.floor(fy)], g = [Math.floor(tx), Math.floor(ty)], key = (a, b) => b * W.w + a;
      const prev = new Map([[key(s[0], s[1]), -1]]), q = [s];
      while (q.length) {
        const [cx, cy] = q.shift();
        if (cx === g[0] && cy === g[1]) break;
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + ox, ny = cy + oy, c = cell(nx, ny), k = key(nx, ny);
          if ((c.solid && !c.door) || prev.has(k)) continue;
          prev.set(k, key(cx, cy)); q.push([nx, ny]);
        }
      }
      let k = key(g[0], g[1]); if (!prev.has(k)) return [];
      const out = []; while (k !== -1) { out.unshift({ x: k % W.w + 0.5, y: Math.floor(k / W.w) + 0.5 }); k = prev.get(k); }
      return out;
    }
  };
  // ---- engine fake
  SD.engine = {
    loadLevel(lv) {
      const h = lv.rows.length, w = lv.rows[0].length, cells = [], movers = [];
      for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
        const c = Object.assign({ fh: 0, ch: 2 }, lv.legend[lv.rows[cy][cx]], { cx, cy });
        cells.push(c);
        if (c.door) movers.push({ id: 'door_' + cx + '_' + cy, kind: 'door', cx, cy, key: c.door.key, open: 0, target: 0, speed: 3 });
        if (c.lift) movers.push({ id: 'lift_' + cx + '_' + cy, kind: 'lift', cx, cy, z: c.lift.low, target: c.lift.low, speed: c.lift.speed });
      }
      W = SD.world = { level: lv, w, h, cells, movers, lights: [], entities: [], player: null, time: 0, phase: '' };
      return W;
    },
    breakGlass(cx, cy) { cell(cx, cy).broken = true; SD.glassBroken = (SD.glassBroken || 0) + 1; }
  };
  function moversTick(dt) {
    for (const m of W.movers) {
      if (m.kind === 'door') m.open += Math.max(-m.speed * dt, Math.min(m.speed * dt, m.target - m.open));
      else m.z += Math.max(-m.speed * dt, Math.min(m.speed * dt, m.target - m.z));
    }
  }
  vm.createContext(ctx);
  if (opts.realEngine) { // use dev-engine's real collision + runtime world instead of the fakes
    SD.systems = SD.systems.filter(x => x.name !== 'movers');
    for (const f of ['collide', 'world']) {
      const file = path.join(ROOT, 'js/engine', f + '.js');
      vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
    }
  }
  for (const f of ['tables', 'common', 'player', 'weapons', 'enemies', 'flow', 'game']) {
    const file = path.join(ROOT, 'js/game', f + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  SD.game.start('test');
  if (!opts.keepThings) { /* nothing */ }

  const sim = {
    SD, ctx, events, level,
    get p() { return SD.world.player; },
    // advance whole ticks (like core: copy prev positions, run systems while playing, clear 'pressed')
    step(sec) {
      const n = Math.round(sec * 60);
      for (let i = 0; i < n; i++) {
        if (SD.game.state !== 'playing') break;
        for (const s of SD.systems) s.tick(SD.TICK);
        SD.world.time += SD.TICK;
        for (const k in pressed) delete pressed[k];
        SD.input.look.dx = SD.input.look.dy = 0;
      }
    },
    // like core: 'pressed' only on the tick an action goes from up to down
    hold(map) { map = map || {}; for (const k in map) if (map[k] && !held[k]) pressed[k] = true; for (const k in held) delete held[k]; Object.assign(held, map); },
    press(a) { pressed[a] = true; held[a] = true; sim.step(1 / 60); delete held[a]; },
    teleport(x, y, a) { const p = SD.world.player; p.x = x; p.y = y; p.z = SD.collide.groundZ(x, y, p.radius); if (a != null) p.angle = a; p.vx = p.vy = 0; },
    spawn(type, x, y, a) { return SD.G.byId(SD.game.debug.spawn(type, x, y, a)); },
    count(name) { return events.filter(e => e.name === name).length; },
    last(name) { const l = events.filter(e => e.name === name); return l.length ? l[l.length - 1].data : null; },
    clear() { events.length = 0; },
    cell, mover
  };
  return sim;
}

function check(c, msg) { if (!c) throw new Error(msg); }
const near = (a, b, eps, msg) => check(Math.abs(a - b) <= (eps || 1e-6), (msg || 'near') + ': got ' + a + ' expected ' + b);

module.exports = async function () { // smoke test: loads and ticks without errors
  const s = make();
  check(s.SD.game.state === 'playing', 'game playing after start');
  check(s.SD.systems.map(x => x.name).join(',') === 'input,game,movers', 'game system sits before movers: ' + s.SD.systems.map(x => x.name));
  s.step(2);
  check(s.count('level_start') === 1, 'level_start emitted');
};
module.exports.make = make;
module.exports.ROOT = ROOT;
module.exports.hasRealEngine = () => ['collide', 'world'].every(f => fs.existsSync(path.join(ROOT, 'js/engine', f + '.js')));
module.exports.check = check;
module.exports.near = near;
module.exports.TEST_LEVEL = TEST_LEVEL;
