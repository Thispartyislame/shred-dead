// Scripted run of the real level 'gig' (js/world/levels/gig.js) in Node with dev-engine's real collision:
// a simple bot plays it start -> 'done'. The same bot (`botRun`) drives the browser run in combat-browser.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('./combat-harness');
const { check } = H;

// Runs inside the game's global scope (browser page or vm sandbox); uses only SD.* and the `api` passed in:
// api = { hold(map), step() (one tick), teleport(x, y, angle) }. God mode; mojo refilled (this tests flow, not ammo).
function botRun(api, maxSec) {
  var w = SD.world, lv = w.level, p = w.player, G = SD.G, log = [];
  SD.game.debug.god(true); SD.game.debug.give('all');
  delete p.keys.pass; // the run has to find the Backstage Pass itself
  var useLog = [];
  // Walk up to a closed door and press E (a locked one needs the pass we picked up).
  function useDoor(m) {
    var N = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    for (var i = 0; i < N.length; i++) {
      var cx = m.cx + N[i][0], cy = m.cy + N[i][1], c = SD.collide.cell(cx, cy);
      if (!c || SD.collide.hard(c) || !SD.collide.fits(cx + 0.5, cy + 0.5, c.fh, 0.25, 0.875)) continue;
      api.teleport(cx + 0.5, cy + 0.5, Math.atan2(-N[i][1], -N[i][0]));
      api.hold({ use: true }); api.step(); api.hold({}); api.step(); // release so the next E is a fresh press
      useLog.push(m.id + ':' + m.target);
      return;
    }
  }
  function aimZ(e) { return e.z + e.height * 0.5; }
  // A target the instrument can actually hit: grid line of sight and no solid prop / band member in the way.
  function clearShot(x, y, z, e) {
    if (!SD.collide.los(x, y, z, e.x, e.y, aimZ(e))) return false;
    var dx = e.x - x, dy = e.y - y, l2 = dx * dx + dy * dy, s = G.solids();
    for (var i = 0; i < s.length; i++) {
      var o = s[i], t = Math.max(0, Math.min(1, ((o.x - x) * dx + (o.y - y) * dy) / l2));
      var hx = x + dx * t - o.x, hy = y + dy * t - o.y, hz = z + (aimZ(e) - z) * t;
      if (hx * hx + hy * hy < (o.radius + 0.15) * (o.radius + 0.15) && hz >= o.z && hz <= o.z + (o.height || 1)) return false;
    }
    return true;
  }
  function target() {
    var best = null, bd = 1e9, ez = p.z + p.eye - 0.12, list = G.livingEnemies();
    for (var i = 0; i < list.length; i++) {
      var e = list[i], d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd && (d < 1.3 ? SD.collide.los(p.x, p.y, ez, e.x, e.y, aimZ(e)) : clearShot(p.x, p.y, ez, e))) { bd = d; best = e; }
    }
    return best && { e: best, d: bd };
  }
  // A free spot 1.5-4 units from (x,y) with a clear shot at e.
  var spotTry = 0;
  function spotNear(e) {
    spotTry++; // start somewhere else each time, so a blocked spot isn't picked again and again
    for (var r = 2; r <= 5; r += 0.5) for (var k = 0; k < 16; k++) {
      var a = (k + spotTry * 5) * Math.PI / 8, tx = e.x + Math.cos(a) * r, ty = e.y + Math.sin(a) * r, c = SD.collide.cellAt(tx, ty);
      if (!c || SD.collide.hard(c) || !SD.collide.fits(tx, ty, c.fh, 0.25, 0.875)) continue;
      if (Math.abs(c.fh - e.z) > 0.6) continue;
      if (clearShot(tx, ty, c.fh + 0.52, e)) return [tx, ty];
    }
    return null;
  }
  var last = '', phaseTicks = 0, idle = 0, guard = 0, lastHp = {}, stuckOn = 0;
  while (SD.game.state === 'playing' && guard++ < maxSec * 60) {
    if (w.phase !== last) { last = w.phase; phaseTicks = 0; log.push(last + '@' + w.time.toFixed(1)); }
    phaseTicks++;
    if (p.mojo < 20) p.mojo = 150;
    var v = target();
    if (v) {
      idle = 0;
      // not hurting it for 3 s (e.g. something odd in the way): go somewhere else
      if (lastHp.id !== v.e.id || lastHp.hp !== v.e.hp) { lastHp = { id: v.e.id, hp: v.e.hp }; stuckOn = 0; }
      else if (++stuckOn > 180) { var sp0 = spotNear(v.e); if (sp0) api.teleport(sp0[0], sp0[1], 0); stuckOn = 0; }
      p.angle = Math.atan2(v.e.y - p.y, v.e.x - p.x);
      p.pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(aimZ(v.e) - (p.z + p.eye - 0.12), v.d)));
      api.hold(v.d < 1.3 ? { bash: true } : { fire: true });
      api.step();
      continue;
    }
    api.hold({});
    var alive = G.livingEnemies();
    if (alive.length) {
      if (++idle % 30 === 0) { // nobody in sight: go next to the nearest one
        alive.sort(function (a, b) { return Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y); });
        var sp = spotNear(alive[(idle / 30) % alive.length | 0]); if (sp) api.teleport(sp[0], sp[1], 0);
      }
    } else if (w.phase === 'find_pass') {
      var k = w.entities.filter(function (e) { return e.type === 'key_pass' && !e._remove; })[0];
      if (k) api.teleport(k.x, k.y, 0);
    } else if (phaseTicks > 60 && phaseTicks % 60 === 1) {
      var ph = lv.flow.filter(function (f) { return f.phase === w.phase; })[0], id = ph && ph.next && ph.next.trigger;
      var tr = id && lv.triggers.filter(function (t) { return t.id === id; })[0];
      if (tr) { // the run has the pass: open the way and step into the trigger
        w.movers.forEach(function (m) { if (m.kind === 'door' && m.target !== 1) useDoor(m); });
        for (var cy = tr.y0; cy <= tr.y1; cy++) for (var cx = tr.x0; cx <= tr.x1; cx++) {
          var c = SD.collide.cell(cx, cy);
          if (c && !SD.collide.hard(c) && SD.collide.fits(cx + 0.5, cy + 0.5, c.fh, 0.25, 0.875)) { api.teleport(cx + 0.5, cy + 0.5, 0); cy = 1e9; break; }
        }
      }
    }
    api.step();
  }
  api.hold({});
  return { state: SD.game.state, phase: w.phase, log: log, doors: useLog, pass: !!p.keys.pass, stats: JSON.parse(JSON.stringify(SD.game.stats)), secs: +w.time.toFixed(1) };
}

function loadGig() {
  const box = { window: {} }; box.SD = box.window.SD = {}; vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(H.ROOT || path.resolve(__dirname, '..'), 'js/world/levels/gig.js'), 'utf8'), box);
  return box.SD.LEVELS.gig;
}

module.exports = async function () {
  const file = path.resolve(__dirname, '..', 'js/world/levels/gig.js');
  check(fs.existsSync(file) && H.hasRealEngine(), 'needs js/world/levels/gig.js and the real engine');
  const s = H.make(loadGig(), { realEngine: true });
  s.SD.botApi = { hold: m => s.hold(m), step: () => s.step(1 / 60), teleport: (x, y, a) => s.teleport(x, y, a) };
  const r = vm.runInContext('(' + botRun.toString() + ')(SD.botApi, 600)', s.ctx);
  check(r.state === 'end' && r.phase === 'done', 'bot run reaches done: ' + JSON.stringify(r));
  check(r.log.join(',').indexOf('find_pass') > 0 && r.pass, 'picked up the pass in find_pass: ' + r.log);
  check(r.doors.length > 0 && r.doors.every(d => /:1$/.test(d)), 'opened the doors with E (locked one with the pass): ' + r.doors);
  check(r.secs < 300, 'bot run takes a reasonable game time (< 300 s): ' + r.secs);
  check(r.stats.kills === r.stats.totalKills, 'everything killed: ' + JSON.stringify(r.stats));
  if (process.env.COMBAT_VERBOSE) console.log('  gig bot run:', JSON.stringify(r));
};
module.exports.botRun = botRun;
