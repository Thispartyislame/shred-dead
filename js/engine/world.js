// Runtime world (owner: dev-engine). Contract C3: SD.engine.loadLevel(level) -> SD.world, the 'movers' system,
// SD.engine.breakGlass(cx, cy).
(function () {
  var E = SD.engine = SD.engine || {};

  function resolveCell(level, ch, cx, cy) {
    var def = level.legend && level.legend[ch];
    var c = { fh: 0, ch: 2 };
    if (!def) {
      if (ch !== ' ' && ch !== '#' && ch !== undefined && !resolveCell.warned) {
        resolveCell.warned = true;
        console.warn('loadLevel: legend has no entry for "' + ch + '", treating as solid');
      }
      c.solid = true;
    } else {
      for (var k in def) c[k] = def[k];
    }
    c.cx = cx; c.cy = cy;
    return c;
  }

  // Which way a thin panel (door, glass) runs: 'x' = spans along x (passage runs north-south).
  function panelAxis(w, c) {
    var e = cellAt(w, c.cx + 1, c.cy), wst = cellAt(w, c.cx - 1, c.cy);
    var n = cellAt(w, c.cx, c.cy - 1), s = cellAt(w, c.cx, c.cy + 1);
    var solidEW = (!e || e.solid ? 1 : 0) + (!wst || wst.solid ? 1 : 0);
    var solidNS = (!n || n.solid ? 1 : 0) + (!s || s.solid ? 1 : 0);
    return solidEW >= solidNS ? 'x' : 'y';
  }
  function cellAt(w, cx, cy) { return cx < 0 || cy < 0 || cx >= w.w || cy >= w.h ? null : w.cells[cy * w.w + cx]; }

  E.loadLevel = function (level) {
    var rows = level.rows || [];
    var h = rows.length, wd = 0;
    for (var i = 0; i < h; i++) wd = Math.max(wd, rows[i].length);
    var world = {
      level: level, w: wd, h: h, cells: new Array(wd * h), movers: [],
      lights: (level.lights || []).map(function (l, idx) {
        var o = {}; for (var k in l) o[k] = l[k];
        o.index = idx;
        if (o.z == null) o.z = 1.6;
        if (o.radius == null) o.radius = 6;
        if (o.intensity == null) o.intensity = 1;
        if (!o.color) o.color = [1, 1, 1];
        if (!o.mode) o.mode = 'steady';
        return o;
      }),
      entities: [], player: null, time: 0, phase: '', _beat: -1, version: 0
    };
    for (var cy = 0; cy < h; cy++) for (var cx = 0; cx < wd; cx++) {
      world.cells[cy * wd + cx] = resolveCell(level, rows[cy][cx], cx, cy);
    }
    world.cells.forEach(function (c) {
      if (c.solid) return;
      if (c.door) {
        var d = c.door === true ? {} : c.door;
        c.mover = { id: 'door_' + c.cx + '_' + c.cy, kind: 'door', cx: c.cx, cy: c.cy, key: d.key, open: 0, target: 0, speed: d.speed || 1.5 };
        // flush: 'n'|'s'|'e'|'w' = panel sits flush with the wall face on that side (secret doors)
        c.flush = /^[nsew]$/.test(d.flush) ? d.flush : null;
        c.axis = c.flush ? (c.flush === 'n' || c.flush === 's' ? 'x' : 'y') : panelAxis(world, c);
        world.movers.push(c.mover);
      } else if (c.lift) {
        var lo = c.lift.low != null ? c.lift.low : c.fh, hi = c.lift.high != null ? c.lift.high : lo + 1;
        c.mover = { id: 'lift_' + c.cx + '_' + c.cy, kind: 'lift', cx: c.cx, cy: c.cy, z: lo, target: lo, speed: c.lift.speed || 1, low: lo, high: hi };
        c.fh = lo;
        world.movers.push(c.mover);
      }
      if (c.glass) c.axis = panelAxis(world, c);
    });
    SD.world = world;
    if (E.ready && E.buildLevel) E.buildLevel(world);
    return world;
  };

  E.moverAt = function (cx, cy) { var c = SD.collide.cell(cx, cy); return c && c.mover || null; };

  E.breakGlass = function (cx, cy) {
    var c = SD.collide.cell(cx, cy);
    if (!c || !c.glass || c.broken) return false;
    c.broken = true;
    SD.world.version++;
    return true;
  };

  function occupied(cx, cy) {
    var w = SD.world, list = w.entities.concat(w.player ? [w.player] : []);
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.dead || e.kind === 'fx' || e.kind === 'projectile') continue;
      var r = e.radius || 0.25;
      if (e.x + r > cx && e.x - r < cx + 1 && e.y + r > cy && e.y - r < cy + 1) return true;
    }
    return false;
  }

  function tickMovers(dt) {
    var w = SD.world; if (!w) return;
    for (var i = 0; i < w.movers.length; i++) {
      var m = w.movers[i];
      if (m.kind === 'door') {
        var tgt = m.target;
        if (tgt < m.open && occupied(m.cx, m.cy)) tgt = m.open; // never close on someone
        if (m.open !== tgt) {
          var s = m.speed * dt;
          m.open = Math.abs(tgt - m.open) <= s ? tgt : m.open + (tgt > m.open ? s : -s);
        }
      } else if (m.kind === 'lift') {
        if (m.z === m.target) continue;
        var st = m.speed * dt, old = m.z;
        m.z = Math.abs(m.target - m.z) <= st ? m.target : m.z + (m.target > m.z ? st : -st);
        var c = w.cells[m.cy * w.w + m.cx];
        c.fh = m.z;
        // carry anything standing on the lift
        var list = w.entities.concat(w.player ? [w.player] : []);
        for (var j = 0; j < list.length; j++) {
          var e = list[j];
          if (Math.floor(e.x) !== m.cx || Math.floor(e.y) !== m.cy) continue;
          if (Math.abs((e.z || 0) - old) < 0.06 || (m.z > old && e.z < m.z && e.z > old - 0.06)) e.z = m.z;
        }
      }
    }
  }
  SD.systems.push({ name: 'movers', tick: tickMovers });
})();
