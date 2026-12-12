// Instruments: firing powers, melee bash, switching; projectiles for player and enemies (owner: dev-combat).
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};

  G.ownedSlots = function (p) {
    return Object.keys(SD.WEAPONS).filter(function (id) { return p.weapons[id]; })
      .sort(function (a, b) { return SD.WEAPONS[a].slot - SD.WEAPONS[b].slot; });
  };
  G.switchWeapon = function (p, id) {
    if (!SD.WEAPONS[id] || !p.weapons[id] || p.weapon === id) return false;
    p.lastWeapon = p.weapon; p.weapon = id; p.bloom = 0;
    p.switchT = SD.PLAYER_CFG.switchTime;
    G.emit('weapon_switch', { weapon: id });
    return true;
  };

  G.weaponTick = function (p, dt) {
    if (p.dead) return;
    if (p.cool > 0) p.cool -= dt;
    if (p.bashCool > 0) p.bashCool -= dt;
    if (p.switchT > 0) p.switchT -= dt;
    var wpw = SD.WEAPONS[p.weapon].power;
    if (p.bloom > 0 && !G.down('fire')) p.bloom = Math.max(0, p.bloom - (wpw.spreadRecover || 1) * dt);
    // switching
    for (var s = 1; s <= 9; s++) {
      if (!G.pressed('weapon' + s)) continue;
      for (var id in SD.WEAPONS) if (SD.WEAPONS[id].slot === s) G.switchWeapon(p, id);
    }
    var owned = G.ownedSlots(p), cur = owned.indexOf(p.weapon);
    if (G.pressed('next') && owned.length > 1) G.switchWeapon(p, owned[(cur + 1) % owned.length]);
    if (G.pressed('prev') && owned.length > 1) G.switchWeapon(p, owned[(cur - 1 + owned.length) % owned.length]);
    if (G.pressed('quickswap')) G.switchWeapon(p, p.lastWeapon);

    if (p.stun > 0 || p.switchT > 0) return;
    // bash repeats while held (like fire): input 'pressed' is edge-triggered, so holding it must not stall
    if ((G.pressed('bash') || G.down('bash')) && p.bashCool <= 0) G.bash(p);
    else if (G.down('fire') && p.cool <= 0) G.fire(p);
  };

  // Where shots leave the instrument, and the aim direction (with pitch).
  G.aim = function (p) {
    var cp = Math.cos(p.pitch);
    return { x: p.x + Math.cos(p.angle) * 0.2, y: p.y + Math.sin(p.angle) * 0.2, z: p.z + p.eye - 0.12,
      dx: Math.cos(p.angle) * cp, dy: Math.sin(p.angle) * cp, dz: Math.sin(p.pitch) };
  };

  G.fire = function (p) {
    var w = SD.WEAPONS[p.weapon], pw = w.power;
    if (p.mojo + 1e-9 < w.cost) {
      G.emit('sfx', { name: 'empty', x: p.x, y: p.y, z: p.z }); // dry click, repeats while held
      p.cool = 0.3;
      return false;
    }
    p.mojo = Math.max(0, p.mojo - w.cost);
    p.cool = Math.max(p.cool, -(SD.TICK || 1 / 60)) + w.cooldown; // carry the sub-tick remainder: exact fire rates
    var o = G.aim(p);
    var spread = pw.spread + (pw.spreadGrow ? Math.min((pw.spreadMax || pw.spread) - pw.spread, p.bloom || 0) : 0);
    if (pw.spreadGrow) p.bloom = (p.bloom || 0) + pw.spreadGrow; // first shots tight, sustained fire blooms
    for (var i = 0; i < pw.count; i++) {
      var ya = p.angle + (SD.rand() - 0.5) * 2 * spread, pa = p.pitch + (SD.rand() - 0.5) * spread;
      var cp = Math.cos(pa);
      G.spawnProjectile(pw, o.x, o.y, o.z, Math.cos(ya) * cp, Math.sin(ya) * cp, Math.sin(pa), { fromPlayer: true, owner: 0, weapon: w.id });
    }
    G.emit('shot', { weapon: w.id, instrument: w.instrument, x: o.x, y: o.y, z: o.z, intensity: pw.intensity });
    if (pw.kick) G.emit('shake', { amount: pw.kick });
    G.emit('flash', { color: pw.light.color, amount: 0.08 * pw.intensity });
    if (G.hearShot) G.hearShot(p.x, p.y);
    return true;
  };

  // Melee: every living enemy in an arc in front, within reach, with line of sight.
  G.bash = function (p) {
    var w = SD.WEAPONS[p.weapon], b = w.bash;
    p.bashCool = b.cooldown;
    p.cool = Math.max(p.cool, SD.PLAYER_CFG.bashFireLock);
    var hits = 0, ez = p.z + p.eye;
    G.livingEnemies().forEach(function (e) {
      var dx = e.x - p.x, dy = e.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > b.range + e.radius) return;
      if (Math.abs(G.angDiff(p.angle, Math.atan2(dy, dx))) > b.arc && d > e.radius + p.radius) return;
      if (e.z > p.z + p.height + 0.3 || e.z + e.height < p.z - 0.3) return;
      if (!G.los(p.x, p.y, ez, e.x, e.y, e.z + e.height * 0.6)) return;
      hits++;
      var nx = d > 1e-4 ? dx / d : Math.cos(p.angle), ny = d > 1e-4 ? dy / d : Math.sin(p.angle);
      var fin = b.finisher && e.hp <= e.maxHp * b.finisher.below ? b.finisher.mul : 1; // finisher on weakened foes
      var killed = G.damageEnemy(e, b.damage * fin, { kx: nx * b.knockback, ky: ny * b.knockback, smash: true });
      G.fxBurst('fx_spark', e.x - nx * e.radius, e.y - ny * e.radius, e.z + e.height * 0.6, killed ? 0 : 3, 0.6);
    });
    G.emit('bash', { weapon: w.id, hit: hits > 0 });
    if (hits) G.emit('shake', { amount: 0.15 });
    if (G.hearShot) G.hearShot(p.x, p.y, 0.5);
    return hits;
  };

  // ---------- projectiles ----------
  // C6: projectile and fx sprites are drawn centred on their z, so a projectile's z is its centre (no offset).
  G.halfH = function () { return 0; };
  // def: { projectile, speed, damage, radius, life, splash, splashDamage, knockback, pierce, endRadius, light, turn }
  G.spawnProjectile = function (def, x, y, z, dx, dy, dz, o) {
    var hh = G.halfH(def.projectile);
    var e = G.spawn('projectile', def.projectile, x, y, {
      z: z - hh, zc: z, hh: hh, angle: Math.atan2(dy, dx),
      vx: dx * def.speed, vy: dy * def.speed, vz: dz * def.speed, speed: def.speed,
      radius: def.radius, r0: def.radius, endRadius: def.endRadius || def.radius, life: def.life || 2, life0: def.life || 2,
      damage: def.damage, splash: def.splash || 0, splashDamage: def.splashDamage || 0, knockback: def.knockback || 0,
      pierce: !!def.pierce, turn: def.turn || 0, hitIds: {}, fromPlayer: !!o.fromPlayer, owner: o.owner, weapon: o.weapon,
      height: hh * 2, fullbright: true,
      light: def.light ? { color: def.light.color.slice(), radius: def.light.radius, intensity: def.light.intensity } : null
    });
    return e;
  };

  // Closest approach of segment a->b (2D) to point c; returns t in [0,1].
  function segT(ax, ay, bx, by, cx, cy) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return 0;
    return G.clamp(((cx - ax) * dx + (cy - ay) * dy) / l2, 0, 1);
  }

  G.projectileTick = function (e, dt) {
    e.life -= dt;
    if (e.life <= 0) { G.remove(e); return; }
    var p = SD.world.player;
    if (e.turn && p && !p.dead) { // homing toward the player's chest
      var want = Math.atan2(p.y - e.y, p.x - e.x), cur = Math.atan2(e.vy, e.vx);
      var d = G.clamp(G.angDiff(cur, want), -e.turn * dt, e.turn * dt), na = cur + d;
      var hs = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
      e.vx = Math.cos(na) * hs; e.vy = Math.sin(na) * hs;
      e.vz = G.clamp((p.z + 0.5 - e.zc) * 2, -2, 2);
      e.angle = na;
    }
    if (e.endRadius !== e.r0) {
      var k = 1 - e.life / e.life0;
      e.radius = e.r0 + (e.endRadius - e.r0) * k;
      e.scale = e.radius / e.r0;
    }
    if (e.levelZ != null && e.vz < 0 && e.zc + e.vz * dt <= e.levelZ) { // levels out (boss flames skim at waist height)
      var sp3 = Math.sqrt(e.vx * e.vx + e.vy * e.vy + e.vz * e.vz), sp2 = Math.sqrt(e.vx * e.vx + e.vy * e.vy) || 1;
      e.vx *= sp3 / sp2; e.vy *= sp3 / sp2; e.vz = 0; e.zc = e.levelZ; e.z = e.zc - e.hh;
    }
    var dx = e.vx * dt, dy = e.vy * dt, dz = e.vz * dt, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // terrain
    var wallT = 1, wallHit = null;
    if (SD.collide && SD.collide.sweep) {
      var h = SD.collide.sweep(e.x, e.y, e.zc, dx, dy, dz, Math.min(e.radius, 0.1), { entities: [], filter: function () { return false; } });
      if (h && h.dist != null && h.dist < len) { wallT = len > 0 ? h.dist / len : 0; wallHit = h; }
    }
    var nzc = e.zc + dz * wallT, nx = e.x + dx * wallT, ny = e.y + dy * wallT;
    if (!wallHit && SD.collide && SD.collide.floorAt) {
      var f = SD.collide.floorAt(nx, ny), c = SD.collide.ceilAt(nx, ny);
      if (nzc < f || nzc > c) wallHit = { x: nx, y: ny, z: G.clamp(nzc, f, c), cx: null, cy: null };
    }
    // targets along the segment (before the wall)
    var targets = e.fromPlayer ? G.livingEnemies() : (p && !p.dead ? [p] : []);
    targets = targets.concat(G.solids()); // solid props and band members stop shots (no damage)
    var hits = [];
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      if (e.hitIds[t.id]) continue;
      var s = segT(e.x, e.y, e.x + dx, e.y + dy, t.x, t.y);
      if (s > wallT) continue;
      var hx = e.x + dx * s, hy = e.y + dy * s, hz = e.zc + dz * s;
      // props and the band stop only the core of a shot: a widening bass wave rolls past an amp at its edge
      var pr = t.solid && t.kind !== 'enemy' ? Math.min(e.radius, e.r0 || e.radius) : e.radius;
      var ddx = t.x - hx, ddy = t.y - hy, rr = pr + t.radius;
      if (ddx * ddx + ddy * ddy > rr * rr) continue;
      if (hz < t.z - e.radius || hz > t.z + t.height + e.radius) continue;
      hits.push({ t: t, s: s, x: hx, y: hy, z: hz });
    }
    hits.sort(function (a, b) { return a.s - b.s; });
    for (var j = 0; j < hits.length; j++) {
      var H = hits[j];
      if (H.t.solid && H.t.kind !== 'enemy') { G.projectileImpact(e, H.x, H.y, H.z, null); return; }
      e.hitIds[H.t.id] = true;
      G.projectileHit(e, H.t);
      if (!e.pierce) { G.projectileImpact(e, H.x, H.y, H.z, H.t); return; }
    }
    if (wallHit) {
      if (wallHit.cx != null) {
        var cd = G.cellDef(wallHit.cx, wallHit.cy);
        if (cd && cd.glass && !cd.broken && SD.engine && SD.engine.breakGlass) {
          SD.engine.breakGlass(wallHit.cx, wallHit.cy);
          G.emit('sfx', { name: 'glass_break', x: wallHit.cx + 0.5, y: wallHit.cy + 0.5, z: wallHit.z });
        }
      }
      G.projectileImpact(e, wallHit.x != null ? wallHit.x : nx, wallHit.y != null ? wallHit.y : ny, wallHit.z != null ? wallHit.z : nzc, null);
      return;
    }
    e.x += dx; e.y += dy; e.zc += dz; e.z = e.zc - e.hh;
  };

  G.projectileHit = function (e, t) {
    var sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy) || 1, nx = e.vx / sp, ny = e.vy / sp;
    if (e.fromPlayer) G.damageEnemy(t, e.damage, { kx: nx * e.knockback, ky: ny * e.knockback, fromPlayer: true });
    else G.hurtPlayer(e.damage, e.x - nx, e.y - ny, e.knockback);
  };

  G.projectileImpact = function (e, x, y, z, direct) {
    G.remove(e);
    G.fxBurst('fx_puff', x, y, z, 2, 0.4);
    if (!(e.splash > 0) || !e.fromPlayer) return;
    // pull the blast point back a little so LOS from a wall hit is not blocked by the wall itself
    var sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy) || 1, bx = x - e.vx / sp * 0.08, by = y - e.vy / sp * 0.08;
    G.livingEnemies().forEach(function (t) {
      if (t === direct) return;
      var dx = t.x - bx, dy = t.y - by, d = Math.sqrt(dx * dx + dy * dy) - t.radius;
      if (d > e.splash) return;
      if (!G.los(bx, by, z, t.x, t.y, t.z + t.height * 0.5)) return;
      var f = 1 - 0.5 * Math.max(0, d) / e.splash, n = Math.max(1e-4, d + t.radius);
      G.damageEnemy(t, e.splashDamage * f, { kx: dx / n * e.knockback * f, ky: dy / n * e.knockback * f, fromPlayer: true });
    });
  };
})();
