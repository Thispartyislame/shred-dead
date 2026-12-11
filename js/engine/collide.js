// Collision, rays, sweeps, line of sight and grid path-finding (owner: dev-engine). Contract C4.
// Everything works on SD.world (built by SD.engine.loadLevel). Cells: SD.world.cells[cy*w+cx].
// Lift cells keep their live floor height in cell.fh (updated by the movers system), doors keep cell.mover.open.
(function () {
  var STEP = 0.375;
  var SKY_CEIL = 1e6;
  var C = SD.collide = { STEP: STEP };

  function W() { return SD.world; }
  function cellXY(cx, cy) {
    var w = SD.world;
    if (!w || cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return null;
    return w.cells[cy * w.w + cx];
  }
  C.cell = cellXY;

  // Cell blocks everything regardless of height (solid, closed door, intact glass, out of bounds)?
  function hard(c) {
    if (!c || c.solid) return true;
    if (c.door && c.mover && c.mover.open < 0.9) return true;
    if (c.glass && !c.broken) return true;
    return false;
  }
  C.hard = hard;
  // Closed doors and intact glass only block their thin panel across the cell centre (where it is drawn), so you
  // can stand in a door recess and shots hit the panel itself. c.axis 'x': panel runs along x at y = cy+0.5.
  var PANEL_T = 0.07;
  C.PANEL_T = PANEL_T;
  function panelClosed(c, seeGlass) {
    if (!c || c.solid || !c.axis) return false;
    if (c.door && c.mover && c.mover.open < 0.9) return true;
    if (c.glass && !c.broken && !seeGlass) return true;
    return false;
  }
  C.panelClosed = panelClosed;
  function panelBox(c) {
    var T2 = 2 * PANEL_T;
    switch (c.flush) { // flush secret door: panel against the wall face on that side
      case 'n': return [c.cx, c.cy, c.cx + 1, c.cy + T2];
      case 's': return [c.cx, c.cy + 1 - T2, c.cx + 1, c.cy + 1];
      case 'w': return [c.cx, c.cy, c.cx + T2, c.cy + 1];
      case 'e': return [c.cx + 1 - T2, c.cy, c.cx + 1, c.cy + 1];
    }
    return c.axis === 'x' ? [c.cx, c.cy + 0.5 - PANEL_T, c.cx + 1, c.cy + 0.5 + PANEL_T]
      : [c.cx + 0.5 - PANEL_T, c.cy, c.cx + 0.5 + PANEL_T, c.cy + 1];
  }
  C.panelBox = panelBox;
  function circleRect(x, y, r, x0, y0, x1, y1) {
    if (x > x0 && x < x1 && y > y0 && y < y1) return true;
    var nx = x < x0 ? x0 : x > x1 ? x1 : x, ny = y < y0 ? y0 : y > y1 ? y1 : y;
    var dx = x - nx, dy = y - ny;
    return dx * dx + dy * dy < r * r - 1e-9;
  }
  function ceilOf(c) { return c.sky ? SKY_CEIL : c.ch; }
  C.ceilOf = ceilOf;

  C.cellAt = function (x, y) { return cellXY(Math.floor(x), Math.floor(y)); };
  C.floorAt = function (x, y) { var c = C.cellAt(x, y); return !c || c.solid ? 0 : c.fh; };
  C.ceilAt = function (x, y) { var c = C.cellAt(x, y); return !c || c.solid ? 0 : ceilOf(c); };

  // Highest floor under a circle (ignoring hard cells). Used to stand on steps and lifts.
  C.groundZ = function (x, y, r) {
    r = r || 0;
    var best = -1e9, x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) {
      var c = cellXY(cx, cy);
      if (!c || c.solid) continue;
      if (!circleBox(x, y, r, cx, cy)) continue;
      if (panelClosed(c) && circleRect(x, y, r, panelBox(c)[0], panelBox(c)[1], panelBox(c)[2], panelBox(c)[3])) continue;
      if (c.fh > best) best = c.fh;
    }
    if (best === -1e9) best = C.floorAt(x, y);
    return best;
  };

  function circleBox(x, y, r, cx, cy) {
    var nx = x < cx ? cx : x > cx + 1 ? cx + 1 : x;
    var ny = y < cy ? cy : y > cy + 1 ? cy + 1 : y;
    var dx = x - nx, dy = y - ny;
    return dx * dx + dy * dy < r * r - 1e-9;
  }

  // How does cell c block an entity whose feet are at z with the given height? 0 no, 1 whole cell, 2 panel only.
  function blockKind(c, z, h) {
    if (!c || c.solid) return 1;
    if (c.fh > z + STEP + 1e-6) return 1;                  // too high to step onto
    var feet = Math.max(z, c.fh);
    if (feet + h > ceilOf(c) + 1e-6) return 1;             // would not fit under the ceiling
    if (panelClosed(c)) return 2;
    return 0;
  }
  function blocksEnt(c, z, h) { return blockKind(c, z, h) !== 0; }
  C.blocksEnt = blocksEnt;
  function blockRect(c, kind, cx, cy) { return kind === 2 ? panelBox(c) : [cx, cy, cx + 1, cy + 1]; }

  // Push a circle out of all blocking cells around it. Returns true if it pushed.
  function resolve(ent, r, h, ox, oy) {
    var pushed = false;
    for (var it = 0; it < 4; it++) {
      var any = false;
      var x0 = Math.floor(ent.x - r), x1 = Math.floor(ent.x + r), y0 = Math.floor(ent.y - r), y1 = Math.floor(ent.y + r);
      for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) {
        var c = cellXY(cx, cy), kind = blockKind(c, ent.z, h);
        if (!kind) continue;
        var b = blockRect(c, kind, cx, cy);
        var x = ent.x, y = ent.y;
        var nx = x < b[0] ? b[0] : x > b[2] ? b[2] : x;
        var ny = y < b[1] ? b[1] : y > b[3] ? b[3] : y;
        var dx = x - nx, dy = y - ny, d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-12) {
          var d = Math.sqrt(d2), k = (r - d + 1e-5) / d;
          ent.x += dx * k; ent.y += dy * k;
        } else {
          // centre inside the box: push out along the axis we came from
          var ex = ox < (b[0] + b[2]) / 2 ? b[0] - r - 1e-5 : b[2] + r + 1e-5;
          var ey = oy < (b[1] + b[3]) / 2 ? b[1] - r - 1e-5 : b[3] + r + 1e-5;
          if (Math.abs(ex - x) < Math.abs(ey - y)) ent.x = ex; else ent.y = ey;
        }
        any = pushed = true;
      }
      if (!any) break;
    }
    return pushed;
  }

  // Move a cylinder entity by (dx, dy) with sliding. Steps up onto ledges <= STEP. No gravity.
  C.move = function (ent, dx, dy) {
    var r = ent.radius || 0.25, h = ent.height || 0.875, hitWall = false;
    if (ent.z == null) ent.z = C.groundZ(ent.x, ent.y, r);
    var len = Math.sqrt(dx * dx + dy * dy);
    var n = Math.max(1, Math.ceil(len / (r * 0.5)));
    var sx = dx / n, sy = dy / n;
    for (var i = 0; i < n; i++) {
      var ox = ent.x, oy = ent.y;
      ent.x += sx; ent.y += sy;
      if (resolve(ent, r, h, ox, oy)) hitWall = true;
      var g = C.groundZ(ent.x, ent.y, r);
      if (g > ent.z && g - ent.z <= STEP + 1e-6) ent.z = g;
    }
    return { hitWall: hitWall };
  };

  // Is the circle at (x,y) with feet z free?
  C.fits = function (x, y, z, r, h) {
    var x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) {
      var c = cellXY(cx, cy), kind = blockKind(c, z, h);
      if (!kind) continue;
      var b = blockRect(c, kind, cx, cy);
      if (circleRect(x, y, r, b[0], b[1], b[2], b[3])) return false;
    }
    return true;
  };

  // ------------------------------------------------------------ grid ray (DDA)
  // Returns {dist, x,y,z, cx,cy, nx,ny,nz, surface:'wall'|'floor'|'ceil', glass?} or null. `seeGlass`: glass is transparent.
  function gridRay(x, y, z, dx, dy, dz, maxDist, seeGlass) {
    var w = W(); if (!w) return null;
    var cx = Math.floor(x), cy = Math.floor(y);
    var c = cellXY(cx, cy);
    if (!c || c.solid) return { dist: 0, x: x, y: y, z: z, cx: cx, cy: cy, nx: -dx, ny: -dy, nz: 0, surface: 'wall' };
    var stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    var tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    var tmx = dx !== 0 ? (dx > 0 ? (cx + 1 - x) : (x - cx)) * tdx : Infinity;
    var tmy = dy !== 0 ? (dy > 0 ? (cy + 1 - y) : (y - cy)) * tdy : Infinity;
    var t0 = 0, side = -1;
    for (var guard = 0; guard < 4096; guard++) {
      var t1 = Math.min(tmx, tmy, maxDist);
      // inside cell c from t0 to t1: door/glass panel, then floor / ceiling crossing
      var tp = Infinity, pnx = 0, pny = 0;
      if (panelClosed(c, seeGlass)) {
        var pb = panelBox(c);
        if (c.axis === 'x' && dy !== 0) { tp = ((dy > 0 ? pb[1] : pb[3]) - y) / dy; pny = dy > 0 ? -1 : 1; }
        else if (c.axis === 'y' && dx !== 0) { tp = ((dx > 0 ? pb[0] : pb[2]) - x) / dx; pnx = dx > 0 ? -1 : 1; }
        if (!(tp >= t0 - 1e-6 && tp <= t1)) tp = Infinity; else tp = Math.max(tp, 0);
      }
      var fl = c.fh, ce = ceilOf(c), tz = Infinity, nz = 0;
      if (dz < 0) { tz = (fl - z) / dz; nz = 1; } else if (dz > 0) { tz = (ce - z) / dz; nz = -1; }
      if (!(tz >= t0 - 1e-9 && tz <= t1)) tz = Infinity;
      if (tp < Infinity && tp <= tz) {
        var ph = hitAt(tp, cx, cy, pnx, pny, 0, 'wall');
        if (c.glass) ph.glass = true;
        ph.panel = true;
        return ph;
      }
      if (tz < Infinity) return hitAt(Math.max(tz, t0), cx, cy, 0, 0, nz, nz > 0 ? 'floor' : 'ceil');
      if (t1 >= maxDist) return null;
      // advance to the next cell
      if (tmx < tmy) { cx += stepX; t0 = tmx; tmx += tdx; side = 0; } else { cy += stepY; t0 = tmy; tmy += tdy; side = 1; }
      var nc = cellXY(cx, cy);
      var nx = side === 0 ? -stepX : 0, ny = side === 1 ? -stepY : 0;
      if (!nc || nc.solid) return hitAt(t0, cx, cy, nx, ny, 0, 'wall');
      // a closed door / glass cell is entered; its panel is tested on the next loop pass
      if (!nc.axis && ((nc.door && nc.mover && nc.mover.open < 0.9) || (nc.glass && !nc.broken && !seeGlass))) {
        var g = hitAt(t0, cx, cy, nx, ny, 0, 'wall'); if (nc.glass) g.glass = true; return g;
      }
      var zz = z + dz * t0;
      if (zz < nc.fh || zz > ceilOf(nc)) return hitAt(t0, cx, cy, nx, ny, 0, 'wall');
      c = nc;
    }
    return null;
    function hitAt(t, hx, hy, nx, ny, nz, surf) {
      return { dist: t, x: x + dx * t, y: y + dy * t, z: z + dz * t, cx: hx, cy: hy, nx: nx, ny: ny, nz: nz, normal: [nx, ny, nz], surface: surf };
    }
  }
  C.gridRay = gridRay;

  // ------------------------------------------------------------ entities
  function entList(opts) {
    if (!opts || !opts.entities) return null;
    if (Array.isArray(opts.entities)) return opts.entities;
    var w = W(); if (!w) return [];
    var l = w.entities.slice();
    if (w.player) l.push(w.player);
    return l;
  }
  function entId(e) { return e.id != null ? e.id : (SD.world && e === SD.world.player ? 'player' : undefined); }
  function defaultFilter(e) { return !e.dead && !e.hidden && e.kind !== 'fx' && e.kind !== 'projectile' && e.kind !== 'pickup'; }
  function accept(e, opts) {
    if (opts.ignoreId != null && entId(e) === opts.ignoreId) return false;
    return opts.filter ? !!opts.filter(e) : defaultFilter(e);
  }
  // Ray (unit dir) vs vertical cylinder grown by `grow`. Returns t or -1.
  function rayCyl(x, y, z, dx, dy, dz, e, grow, maxT) {
    var r = (e.radius || 0.25) + grow, ez0 = (e.z || 0) - grow, ez1 = (e.z || 0) + (e.height || 0.875) + grow;
    var ox = x - e.x, oy = y - e.y;
    var a = dx * dx + dy * dy, tin, tout;
    if (a < 1e-12) {
      if (ox * ox + oy * oy > r * r) return -1;
      tin = -Infinity; tout = Infinity;
    } else {
      var b = ox * dx + oy * dy, cc = ox * ox + oy * oy - r * r, disc = b * b - a * cc;
      if (disc < 0) return -1;
      var s = Math.sqrt(disc);
      tin = (-b - s) / a; tout = (-b + s) / a;
    }
    var zin, zout;
    if (Math.abs(dz) < 1e-12) { if (z < ez0 || z > ez1) return -1; zin = -Infinity; zout = Infinity; }
    else { var ta = (ez0 - z) / dz, tb = (ez1 - z) / dz; zin = Math.min(ta, tb); zout = Math.max(ta, tb); }
    if (tin <= 0 && tout >= 0 && zin <= 0 && zout >= 0) return -1; // starts inside (the shooter's own body)
    var t0 = Math.max(tin, zin, 0), t1 = Math.min(tout, zout, maxT);
    return t0 <= t1 ? t0 : -1;
  }
  function nearestEnt(x, y, z, dx, dy, dz, maxT, grow, opts) {
    var list = entList(opts); if (!list) return null;
    var best = null, bt = maxT;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!accept(e, opts)) continue;
      var t = rayCyl(x, y, z, dx, dy, dz, e, grow, bt);
      if (t >= 0 && t <= bt) { bt = t; best = e; }
    }
    return best ? { t: bt, e: best } : null;
  }

  // Hitscan. (dx,dy,dz) is a direction (normalised here). Returns first hit or null if nothing within maxDist.
  C.ray = function (x, y, z, dx, dy, dz, maxDist, opts) {
    opts = opts || {};
    var l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l < 1e-9) return null;
    dx /= l; dy /= l; dz /= l;
    maxDist = maxDist == null ? 100 : maxDist;
    var g = gridRay(x, y, z, dx, dy, dz, maxDist, false);
    var lim = g ? g.dist : maxDist;
    var en = nearestEnt(x, y, z, dx, dy, dz, lim, 0, opts);
    if (en) return { dist: en.t, x: x + dx * en.t, y: y + dy * en.t, z: z + dz * en.t, entity: en.e, cx: null, cy: null };
    if (!g) return null;
    g.entity = null;
    return g;
  };

  // Sphere of `radius` at the point blocked by the grid?
  function sphereBlocked(x, y, z, r) {
    var x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) {
      var c = cellXY(cx, cy);
      if (r > 0 && !circleBox(x, y, r, cx, cy) && !(cx === Math.floor(x) && cy === Math.floor(y))) continue;
      if (!c || c.solid) return { cx: cx, cy: cy, c: c, wall: true };
      if (panelClosed(c)) {
        var b = panelBox(c);
        if (circleRect(x, y, r, b[0], b[1], b[2], b[3])) return { cx: cx, cy: cy, c: c, wall: true };
      }
      if (z - r < c.fh || z + r > ceilOf(c)) return { cx: cx, cy: cy, c: c };
    }
    return null;
  }
  C.sphereBlocked = sphereBlocked;

  // Swept sphere along the displacement (dx,dy,dz) (e.g. velocity * dt). First hit or null.
  // Sub-steps of at most min(radius, 0.05) units, so nothing tunnels through a cell at any speed.
  C.sweep = function (x, y, z, dx, dy, dz, radius, opts) {
    opts = opts || {};
    radius = radius || 0;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-9) return null;
    var ux = dx / len, uy = dy / len, uz = dz / len;
    var en = nearestEnt(x, y, z, ux, uy, uz, len, radius, opts);
    var wallT = -1, wb = null;
    var s0 = sphereBlocked(x, y, z, radius);
    if (s0) { wallT = 0; wb = s0; }
    else {
      var step = Math.max(0.01, Math.min(radius || 0.05, 0.05)), prev = 0;
      var n = Math.ceil(len / step);
      for (var i = 1; i <= n; i++) {
        var t = Math.min(len, i * step);
        var b = sphereBlocked(x + ux * t, y + uy * t, z + uz * t, radius);
        if (b) {
          var lo = prev, hi = t;
          for (var k = 0; k < 8; k++) {
            var m = (lo + hi) / 2, bm = sphereBlocked(x + ux * m, y + uy * m, z + uz * m, radius);
            if (bm) { hi = m; b = bm; } else lo = m;
          }
          wallT = lo; wb = b; break;
        }
        prev = t;
      }
    }
    if (en && (wallT < 0 || en.t <= wallT)) {
      return { dist: en.t, x: x + ux * en.t, y: y + uy * en.t, z: z + uz * en.t, entity: en.e, cx: null, cy: null };
    }
    if (wallT < 0) return null;
    var hx = x + ux * wallT, hy = y + uy * wallT, hz = z + uz * wallT;
    var res = { dist: wallT, x: hx, y: hy, z: hz, entity: null, cx: wb.cx, cy: wb.cy };
    if (wb.c && wb.c.glass && !wb.c.broken) res.glass = true;
    var hc = wb.c;
    if (hc && !wb.wall && wb.cx === Math.floor(hx) && wb.cy === Math.floor(hy)) res.surface = hz < (hc.fh + Math.min(ceilOf(hc), hc.fh + 4)) / 2 ? 'floor' : 'ceil';
    else res.surface = 'wall';
    return res;
  };

  // Line of sight between two points (glass is see-through, closed doors and walls block).
  C.los = function (x0, y0, z0, x1, y1, z1) {
    var dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-6) return true;
    var g = gridRay(x0, y0, z0, dx / d, dy / d, dz / d, d, true);
    return !g || g.dist >= d - 1e-4;
  };

  // Entities with centre within r of (x,y), nearest first.
  C.near = function (x, y, r, filter) {
    var w = W(); if (!w) return [];
    var out = [];
    for (var i = 0; i < w.entities.length; i++) {
      var e = w.entities[i];
      if (filter && !filter(e)) continue;
      var dx = e.x - x, dy = e.y - y, d2 = dx * dx + dy * dy;
      if (d2 <= r * r) out.push({ e: e, d: d2 });
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out.map(function (o) { return o.e; });
  };

  // ------------------------------------------------------------ A* path over cells
  // Doors count as open unless locked (key) and not yet open. Steps up > STEP are impassable; drops are fine.
  function walkable(c) {
    if (!c || c.solid) return false;
    if (c.glass && !c.broken) return false;
    if (c.door && c.mover && c.mover.key && c.mover.open < 0.9 && !(c.mover.target > 0)) return false;
    return ceilOf(c) - c.fh >= 0.875;
  }
  C.walkable = walkable;
  C.path = function (fx, fy, tx, ty, maxNodes) {
    var w = W(); if (!w) return null;
    var sx = Math.floor(fx), sy = Math.floor(fy), gx = Math.floor(tx), gy = Math.floor(ty);
    var start = cellXY(sx, sy), goal = cellXY(gx, gy);
    if (!start || !walkable(goal)) return null;
    if (sx === gx && sy === gy) return [];
    maxNodes = maxNodes || 6000;
    var W_ = w.w, N = w.w * w.h;
    var g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    var heap = [], si = sy * W_ + sx, gi = gy * W_ + gx;
    function hfn(i) { var x = i % W_, y = (i / W_) | 0, ax = Math.abs(x - gx), ay = Math.abs(y - gy); return Math.max(ax, ay) + 0.4142 * Math.min(ax, ay); }
    function push(i, f) { heap.push([f, i]); var k = heap.length - 1; while (k > 0) { var p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; var t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p; } }
    function pop() {
      var top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; var k = 0; for (;;) { var l = 2 * k + 1, r = l + 1, m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; var t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } }
      return top;
    }
    g[si] = 0; push(si, hfn(si));
    var DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    var expanded = 0;
    while (heap.length) {
      var cur = pop()[1];
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === gi) break;
      if (++expanded > maxNodes) return null;
      var cx = cur % W_, cy = (cur / W_) | 0, cc = w.cells[cur];
      for (var d = 0; d < 8; d++) {
        var nx = cx + DIRS[d][0], ny = cy + DIRS[d][1], nc = cellXY(nx, ny);
        if (!walkable(nc) || nc.fh - cc.fh > STEP + 1e-6) continue;
        if (d >= 4) { // no corner cutting
          var a = cellXY(nx, cy), b = cellXY(cx, ny);
          if (!walkable(a) || !walkable(b) || a.fh - cc.fh > STEP || b.fh - cc.fh > STEP) continue;
        }
        var ni = ny * W_ + nx, ng = g[cur] + DIRS[d][2];
        if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; push(ni, ng + hfn(ni)); }
      }
    }
    if (!closed[gi]) return null;
    var out = [];
    for (var i = gi; i !== si && i >= 0; i = from[i]) out.push({ x: (i % W_) + 0.5, y: ((i / W_) | 0) + 0.5 });
    return out.reverse();
  };
})();
