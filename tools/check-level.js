// Level checker: node tools/check-level.js [levelId ...]   (default: every level in js/world/levels/)
// Exits nonzero if any level has errors. Checks: grid shape and legend, solid outer ring, textures exist in the
// packed assets, every walkable cell reachable from the player start (doors passable, locked doors only with their
// key, lifts both ways, steps <= 0.375, hops <= 0.9 marked as "jump"), each key reachable before its door, exit and
// secrets reachable, things/spawners/lights not inside walls, flow/wave references valid.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const STEP = 0.375, HOP = 0.9, PLAYER_H = 0.875, RADIUS = 0.25;
const ENEMIES = ['shredder', 'grunge', 'blues', 'windmill', 'lefty'];
const KNOWN_THINGS = new Set(['player_start', 'marker', 'drummer', 'bassist', ...ENEMIES,
  'nachos', 'energy_drink', 'picks', 'leather_jacket', 'key_pass', 'power_encore', 'weapon_twang_gun', 'weapon_low_end',
  'amp_stack', 'drum_kit', 'mic_stand', 'bar_stool', 'table', 'disco_ball', 'toilet', 'neon_sign', 'speaker', 'van', 'crate', 'trash_can', 'coat_rack', 'mixing_desk']);
const KEY_OF = { key_pass: 'pass' };

// load js/gen/assets.js, js/world/sprites.js and the levels into a sandbox (no browser needed)
function loadWorld() {
  const sb = { window: {}, console };
  sb.window.SD = {}; sb.SD = sb.window.SD; vm.createContext(sb);
  const run = f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb, { filename: f });
  run('js/gen/assets.js');
  sb.window.SD = sb.SD; // assets.js does `var SD = window.SD || {}`
  run('js/world/sprites.js');
  for (const f of fs.readdirSync(path.join(ROOT, 'js/world/levels')).filter(f => f.endsWith('.js')).sort()) run('js/world/levels/' + f);
  return sb.SD;
}

function check(L, textureNames) {
  const errors = [], warnings = [], info = [];
  const E = m => errors.push(m), Wn = m => warnings.push(m);
  const H = L.rows.length, W = L.rows[0].length;
  L.rows.forEach((r, y) => { if (r.length !== W) E(`row ${y} has ${r.length} cells, expected ${W}`); });
  const cell = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? null : L.legend[L.rows[y][x]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = L.rows[y][x], c = L.legend[ch];
    if (!c) { E(`cell (${x},${y}) uses '${ch}' which is not in the legend`); continue; }
    if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && !c.solid) E(`outer cell (${x},${y}) '${ch}' is not solid`);
  }
  // textures
  if (textureNames) {
    const have = new Set(textureNames);
    for (const [ch, c] of Object.entries(L.legend)) for (const k of ['wall', 'floor', 'ceil', 'side'])
      if (c[k] && !have.has(c[k])) E(`legend '${ch}' ${k} texture '${c[k]}' is not in art/textures`);
  }
  const walkable = c => c && !c.solid;
  // every visible face must resolve to a texture, using the engine's rules (js/engine/render.js buildLevel/buildDynamic):
  // wall next to solid: b.wall||a.wall; floor step up: b.side||b.wall||a.side||a.wall; ceiling drop: b.wall||a.wall;
  // lift sides: the step rule or a.side||a.wall||b.wall; doors: door.tex||wall; glass: wall
  {
    const bad = {};
    const miss = (kind, x, y, k) => { (bad[kind + ' ' + k] = bad[kind + ' ' + k] || []).push(`(${x},${y})`); };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = cell(x, y); if (!a || a.solid) continue; const ca = L.rows[y][x];
      if (a.door && !(a.door.tex || a.wall)) miss('door', x, y, `'${ca}'`);
      if (a.glass && !a.wall) miss('glass', x, y, `'${ca}'`);
      const afh = a.fh || 0, ach = a.ch != null ? a.ch : 2;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const b = cell(x + dx, y + dy), cb = b ? L.rows[y + dy][x + dx] : '?', k = `'${ca}'->'${cb}'`;
        if (!b || b.solid) { if (!((b && b.wall) || a.wall)) miss('wall', x, y, k); continue; }
        const bfh = b.fh || 0, bch = b.ch != null ? b.ch : 2;
        if (!a.lift && !b.lift && bfh > afh && !(b.side || b.wall || a.side || a.wall)) miss('step', x, y, k);
        if (bch < ach && !(b.wall || a.wall)) miss('ceiling drop', x, y, k);
        if (a.lift && !(b.side || b.wall || a.side || a.wall)) miss('lift side', x, y, k);
      }
    }
    for (const [k, v] of Object.entries(bad)) E(`${v.length} ${k} faces have no texture (give the legend entry a wall/side): ${v.slice(0, 6).join(' ')}`);
  }
  const levels = c => (c.lift ? [c.lift.low != null ? c.lift.low : (c.fh || 0), c.lift.high] : [c.fh || 0]);
  const headroom = (c, z) => (c.ch != null ? c.ch : 2) - z >= PLAYER_H - 1e-6;
  for (const [ch, c] of Object.entries(L.legend)) {
    if (c.solid) continue;
    for (const z of levels(c)) if (!headroom(c, z)) E(`legend '${ch}': standing at ${z} leaves less than ${PLAYER_H} headroom (ch ${c.ch})`);
  }
  // reachability over (cell, level) nodes
  function reach(keys, noJump) {
    const seen = new Map(); const jumpCells = new Set();
    const start = (L.things || []).find(t => t.type === 'player_start');
    if (!start) return { seen, jumpCells };
    const sx = Math.floor(start.x), sy = Math.floor(start.y), sc = cell(sx, sy);
    if (!walkable(sc)) return { seen, jumpCells };
    const q = [[sx, sy, levels(sc)[0]]]; seen.set(sx + ',' + sy, new Set([levels(sc)[0]]));
    while (q.length) {
      const [x, y, z] = q.shift(); const c = cell(x, y);
      const nexts = [];
      if (c.lift) for (const z2 of levels(c)) nexts.push([x, y, z2, false]); // ride the lift
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, n = cell(X, Y);
        if (!walkable(n)) continue;
        if (n.door && n.door.key && !keys.has(n.door.key)) continue;
        for (const z2 of levels(n)) {
          if (!headroom(n, z2)) continue;
          const rise = z2 - z;
          if (rise <= STEP + 1e-6) nexts.push([X, Y, z2, false]);
          else if (!noJump && rise <= HOP + 1e-6) nexts.push([X, Y, z2, true]);
        }
      }
      for (const [X, Y, Z, jump] of nexts) {
        const k = X + ',' + Y; const s = seen.get(k) || new Set();
        if (s.has(Z)) continue;
        s.add(Z); seen.set(k, s); q.push([X, Y, Z]);
        if (jump) jumpCells.add(k);
      }
    }
    return { seen, jumpCells };
  }
  const inSeen = (R, x, y) => R.seen.has(Math.floor(x) + ',' + Math.floor(y));
  // keys: grow the key set from what is reachable
  let keys = new Set(), R0 = reach(keys), R = R0;
  for (let i = 0; i < 5; i++) {
    const got = new Set(keys);
    for (const t of L.things || []) if (KEY_OF[t.type] && inSeen(R, t.x, t.y)) got.add(KEY_OF[t.type]);
    if (got.size === keys.size) break;
    keys = got; R = reach(keys);
  }
  // locked doors: their key must be reachable without them
  const lockedKeys = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = cell(x, y); if (c && c.door && c.door.key) lockedKeys.add(c.door.key); }
  for (const k of lockedKeys) {
    const keyThings = (L.things || []).filter(t => KEY_OF[t.type] === k);
    if (!keyThings.length) E(`locked door needs key '${k}' but no thing gives it`);
    else if (!keyThings.some(t => inSeen(R0, t.x, t.y))) E(`key '${k}' is not reachable before its door is opened`);
  }
  // every walkable cell reachable
  const unreachable = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = cell(x, y); if (walkable(c) && !R.seen.has(x + ',' + y)) unreachable.push(`(${x},${y})'${L.rows[y][x]}'`); }
  if (unreachable.length) E(`${unreachable.length} walkable cells are unreachable: ${unreachable.slice(0, 12).join(' ')}${unreachable.length > 12 ? ' ...' : ''}`);
  const RW = reach(keys, true); const hop = [...R.seen.keys()].filter(k => !RW.seen.has(k));
  if (hop.length) info.push(`${hop.length} cells need a hop (0.375 < rise <= ${HOP}): ${hop.slice(0, 10).join(' ')}${hop.length > 10 ? ' ...' : ''}`);
  // things
  const ids = new Set();
  const starts = (L.things || []).filter(t => t.type === 'player_start');
  if (starts.length !== 1) E(`expected exactly one player_start, found ${starts.length}`);
  const clearance = (x, y) => { // distance from the point to the nearest solid cell
    let d = Infinity; const cx = Math.floor(x), cy = Math.floor(y);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const c = cell(cx + i, cy + j); if (c && !c.solid && !(c.door)) continue;
      const nx = Math.max(cx + i, Math.min(x, cx + i + 1)), ny = Math.max(cy + j, Math.min(y, cy + j + 1));
      d = Math.min(d, Math.hypot(x - nx, y - ny));
    }
    return d;
  };
  for (const t of L.things || []) {
    const where = `${t.type}${t.id ? ' #' + t.id : ''} at (${t.x},${t.y})`;
    if (!KNOWN_THINGS.has(t.type)) Wn(`unknown thing type: ${where}`);
    if (t.id) { if (ids.has(t.id)) E(`duplicate thing id '${t.id}'`); ids.add(t.id); }
    const c = cell(Math.floor(t.x), Math.floor(t.y));
    if (!walkable(c)) { E(`${where} is inside a solid cell`); continue; }
    if (c.door) Wn(`${where} stands in a doorway`);
    if (!inSeen(R, t.x, t.y)) E(`${where} is unreachable`);
    if (t.appear && !/^phase:/.test(t.appear)) E(`${where}: appear must be 'phase:<name>'`);
    if (t.appear && !(L.flow || []).some(f => 'phase:' + f.phase === t.appear)) E(`${where}: appear '${t.appear}' matches no flow phase`);
    if (t.type !== 'marker' && t.type !== 'disco_ball' && t.type !== 'neon_sign' && clearance(t.x, t.y) < 0.2) Wn(`${where} is within 0.2 of a wall`);
  }
  // spawners
  for (const [name, pts] of Object.entries(L.spawners || {})) pts.forEach((p, i) => {
    const c = cell(Math.floor(p.x), Math.floor(p.y));
    if (!walkable(c) || c.door) E(`spawner ${name}[${i}] at (${p.x},${p.y}) is inside a wall or door`);
    else if (!inSeen(R, p.x, p.y)) E(`spawner ${name}[${i}] at (${p.x},${p.y}) is unreachable`);
    else if (clearance(p.x, p.y) < 0.45) E(`spawner ${name}[${i}] at (${p.x},${p.y}) is too close to a wall (${clearance(p.x, p.y).toFixed(2)})`);
  });
  // waves and flow
  (L.waves || []).forEach((w, i) => (w.spawns || []).forEach(s => {
    if (!(L.spawners || {})[s.spawner]) E(`wave ${i}: unknown spawner '${s.spawner}'`);
    if (!ENEMIES.includes(s.enemy)) E(`wave ${i}: unknown enemy '${s.enemy}'`);
  }));
  const trigIds = new Set((L.triggers || []).map(t => t.id));
  const actions = a => (Array.isArray(a) ? a : a ? [a] : []);
  (L.flow || []).forEach(f => {
    for (const a of actions(f.start)) {
      if (a.spawn && !ids.has(a.spawn.at)) E(`flow ${f.phase}: spawn at unknown thing id '${a.spawn.at}'`);
      if (a.spawn && !ENEMIES.includes(a.spawn.enemy)) E(`flow ${f.phase}: unknown enemy '${a.spawn.enemy}'`);
      if (a.open && !ids.has(a.open)) Wn(`flow ${f.phase}: open '${a.open}' is not a thing id (may be a mover id)`);
    }
    const n = f.next || {};
    if (n.trigger && !trigIds.has(n.trigger)) E(`flow ${f.phase}: unknown trigger '${n.trigger}'`);
    if (n.key && !lockedKeys.has(n.key) && !Object.values(KEY_OF).includes(n.key)) Wn(`flow ${f.phase}: key '${n.key}' is never given`);
    if (n.key && !(L.things || []).some(t => KEY_OF[t.type] === n.key)) E(`flow ${f.phase}: waits for key '${n.key}' but no thing gives it`);
  });
  // triggers reachable; the exit should be behind the locked door if there is one
  for (const t of L.triggers || []) {
    let any = false, anyNoKey = false;
    for (let y = t.y0; y <= t.y1; y++) for (let x = t.x0; x <= t.x1; x++) { if (R.seen.has(x + ',' + y)) any = true; if (R0.seen.has(x + ',' + y)) anyNoKey = true; }
    if (!any) E(`trigger '${t.id}' cannot be reached`);
    if (t.id === 'exit' && lockedKeys.size && anyNoKey) Wn(`trigger 'exit' can be reached without any key`);
  }
  // secrets: groups of connected secret cells
  const grp = new Map(); let groups = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = cell(x, y); if (!c || !c.secret || grp.has(x + ',' + y)) continue;
    groups++; const st = [[x, y]]; grp.set(x + ',' + y, groups); let reached = false; const cells = [];
    while (st.length) {
      const [a, b] = st.pop(); cells.push(`(${a},${b})`); if (R.seen.has(a + ',' + b)) reached = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = cell(a + dx, b + dy); const k = (a + dx) + ',' + (b + dy); if (n && n.secret && !grp.has(k)) { grp.set(k, groups); st.push([a + dx, b + dy]); } }
    }
    if (!reached) E(`secret ${groups} ${cells[0]} is unreachable`);
    info.push(`secret ${groups}: ${cells.length} cells from ${cells[0]}`);
  }
  if (L.secrets != null && L.secrets !== groups) E(`level says secrets: ${L.secrets} but the grid has ${groups} secret areas`);
  // lights
  (L.lights || []).forEach((l, i) => {
    const c = cell(Math.floor(l.x), Math.floor(l.y));
    if (!c) E(`light ${i} at (${l.x},${l.y}) is outside the map`);
    else if (c.solid) Wn(`light ${i} at (${l.x},${l.y}) is inside a wall`);
    else if (l.z != null && c.ch != null && l.z > c.ch) Wn(`light ${i} at (${l.x},${l.y}) z ${l.z} is above the ceiling ${c.ch}`);
  });
  let walk = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (walkable(cell(x, y))) walk++;
  info.push(`${W}x${H}, ${walk} walkable cells, ${(L.things || []).length} things, ${(L.lights || []).length} lights, keys found: ${[...keys].join(',') || 'none'}`);
  return { errors, warnings, info };
}

module.exports = { check, loadWorld };

if (require.main === module) {
  const SD = loadWorld();
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SD.LEVELS || {});
  const tex = SD.ASSETS && SD.ASSETS.textures && SD.ASSETS.textures.names;
  let bad = 0;
  for (const id of names) {
    const L = SD.LEVELS[id];
    if (!L) { console.log(`${id}: no such level`); bad++; continue; }
    const r = check(L, tex && tex.length ? tex : null);
    console.log(`${id} (${L.name}): ${r.errors.length} errors, ${r.warnings.length} warnings`);
    r.info.forEach(m => console.log('  info  ' + m));
    r.warnings.forEach(m => console.log('  warn  ' + m));
    r.errors.forEach(m => console.log('  ERROR ' + m));
    if (r.errors.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}
