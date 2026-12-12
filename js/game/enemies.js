// Enemies and their AI: sight/hearing, pathing, attack tokens, telegraphed attacks, pain, death (owner: dev-combat).
// States: idle -> chase -> windup -> (burst | charge | strike) -> recover -> chase; pain interrupts; dead is final.
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};

  G.spawnEnemy = function (type, x, y, angle, extra) {
    var d = SD.ENEMIES[type];
    if (!d) return null;
    var e = G.spawn('enemy', type, x, y, { angle: angle || 0, radius: d.radius, height: d.height, hp: d.hp, maxHp: d.hp,
      state: 'idle', stateT: 0, alerted: false, see: false, losT: SD.rand() * SD.ENEMY_CFG.losEvery,
      pathT: 0, path: null, cds: d.attacks.map(function () { return 0.5 + SD.rand(); }), phase: 1,
      lastX: x, lastY: y, stuckT: 0, homeX: x, homeY: y });
    if (extra) for (var k in extra) e[k] = extra[k];
    if (!(extra && extra.summoner)) SD.game.stats.totalKills++; // boss summons don't count toward 100%
    if (d.boss) { G.bossSpawned = true; G.emit('boss_phase', { n: 1 }); }
    if (d.arena) e.arena = G.buildArena(e.x, e.y, d.arena, d.height);
    return e;
  };

  // ---------- arena (boss leash) ----------
  // Flood fill from the spawn cell over open cells (no doors, glass or walls) with ceil >= minCeil. Returns a mask.
  G.buildArena = function (x, y, cfg, h) {
    var w = SD.world, mask = new Uint8Array(w.w * w.h), sx = Math.floor(x), sy = Math.floor(y), stack = [sy * w.w + sx];
    var ok = function (c) { return c && !c.solid && !c.door && !c.glass && (c.ch == null ? 2 : c.ch) >= cfg.minCeil && (c.sky || (c.ch - (c.fh || 0)) >= h); };
    if (!ok(w.cells[stack[0]])) return null;
    mask[stack[0]] = 1;
    while (stack.length) {
      var k = stack.pop(), cx = k % w.w, cy = (k - cx) / w.w;
      for (var i = 0; i < 4; i++) {
        var nx = cx + [1, -1, 0, 0][i], ny = cy + [0, 0, 1, -1][i];
        if (nx < 0 || ny < 0 || nx >= w.w || ny >= w.h) continue;
        var j = ny * w.w + nx;
        if (!mask[j] && ok(w.cells[j])) { mask[j] = 1; stack.push(j); }
      }
    }
    return mask;
  };
  G.inArena = function (e, x, y) {
    if (!e.arena) return true;
    var w = SD.world, cx = Math.floor(x), cy = Math.floor(y);
    return cx >= 0 && cy >= 0 && cx < w.w && cy < w.h && e.arena[cy * w.w + cx] === 1;
  };

  // ---------- attack tokens ----------
  G.tokens = {};
  G.tokenCount = function () { return Object.keys(G.tokens).length; };
  G.takeToken = function (e) {
    if (SD.ENEMIES[e.type].boss) return true;
    if (G.tokens[e.id]) return true;
    if (G.tokenCount() >= SD.ENEMY_CFG.maxAttackers) return false;
    G.tokens[e.id] = true; return true;
  };
  G.releaseToken = function (e) { delete G.tokens[e.id]; };

  // ---------- awareness ----------
  G.alertEnemy = function (e) {
    if (e.dead || e.alerted) return;
    e.alerted = true;
    if (e.state === 'idle') e.state = 'chase';
    G.emit('enemy_alert', { id: e.id, type: e.type, x: e.x, y: e.y, z: e.z + e.height });
  };
  G.hearShot = function (x, y, mul) {
    G.livingEnemies().forEach(function (e) {
      var r = SD.ENEMIES[e.type].hear * (mul || 1), dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy <= r * r) G.alertEnemy(e);
    });
  };
  G.enemyHurt = function (e, d) {
    if (d.boss) G.bossPhaseCheck(e, d);
    if (e.state === 'charge' || e.painCd > 0 || SD.rand() >= d.painChance) return;
    if (d.painNoInterrupt && (e.state === 'windup' || e.state === 'burst')) return; // the boss finishes his attacks
    e.painCd = d.painCooldown != null ? d.painCooldown : SD.ENEMY_CFG.painCooldown; // no stun-lock by rapid fire
    G.releaseToken(e);
    e.state = 'pain'; e.stateT = d.painTime; e.pending = null;
    G.setAnim(e, 'pain');
  };
  G.bossPhaseCheck = function (e, d) {
    var f = e.hp / e.maxHp, n = 1;
    for (var i = 0; i < d.phases.length; i++) if (f <= d.phases[i]) n = i + 2;
    if (n > e.phase && e.hp > 0) {
      e.phase = n;
      G.emit('boss_phase', { n: n });
      G.emit('shake', { amount: 0.6 });
      G.emit('flash', { color: [1, 0.4, 0.1], amount: 0.4 });
      G.say(n === 2 ? 'The Burning Lefty calls his roadies!' : 'The Burning Lefty plays it UPSIDE DOWN!');
    }
  };

  function speedOf(e, d) { return d.speed * (d.boss && e.phase >= 3 ? d.phase3.speedMul : 1); }
  function cdMul(e, d) { return d.boss && e.phase >= 3 ? d.phase3.cooldownMul : 1; }

  // ---------- per tick ----------
  G.enemyTick = function (e, dt) {
    var d = SD.ENEMIES[e.type], C = SD.ENEMY_CFG, p = SD.world.player;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.painCd > 0) e.painCd -= dt;
    // knockback velocity decays and moves the body (corpses slide too)
    var kv = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    if (kv > 0.01) {
      G.move(e, e.vx * dt, e.vy * dt);
      var nk = Math.max(0, kv - C.friction * dt);
      e.vx *= nk / kv; e.vy *= nk / kv;
    } else { e.vx = e.vy = 0; }
    var gz = G.groundZ(e.x, e.y, e.radius);
    e.z = e.z > gz ? Math.max(gz, e.z - 6 * dt) : gz;
    if (e.dead) return;
    for (var i = 0; i < e.cds.length; i++) if (e.cds[i] > 0) e.cds[i] -= dt;
    if (!p || p.dead) { e.state = e.state === 'dead' ? e.state : 'idle'; G.setAnim(e, 'idle'); return; }

    var dx = p.x - e.x, dy = p.y - e.y, dist = Math.sqrt(dx * dx + dy * dy), toP = Math.atan2(dy, dx);
    // sight (throttled)
    e.losT -= dt;
    if (e.losT <= 0) {
      e.losT = C.losEvery;
      var inFov = e.alerted || Math.abs(G.angDiff(e.angle, toP)) <= d.fov / 2;
      e.see = dist <= d.sight && inFov && G.los(e.x, e.y, e.z + e.height * 0.85, p.x, p.y, p.z + p.eye);
      if (e.see) { G.alertEnemy(e); e.lastSeenX = p.x; e.lastSeenY = p.y; }
    }

    switch (e.state) {
      case 'idle':
        G.setAnim(e, 'idle');
        break;
      case 'chase':
        G.chase(e, d, dt, dist, toP);
        G.pickAttack(e, d, dist, toP);
        break;
      case 'windup':
        e.angle = e.atk.kind === 'charge' ? e.angle + G.clamp(G.angDiff(e.angle, toP), -6 * dt, 6 * dt) : toP;
        G.setAnim(e, 'attack');
        e.stateT -= dt;
        G.windupAnim(e, 1 - Math.max(0, e.stateT) / e.atk.windup);
        if (e.stateT <= 0) G.strike(e, d, dist, toP);
        break;
      case 'burst':
        e.angle = toP;
        e.stateT -= dt;
        if (e.stateT <= 0) {
          G.fireAttack(e, d, e.atk, toP);
          G.setAnim(e, 'attack'); G.windupAnim(e, 1); // each shot/volley shows the release frame
          e.shotsLeft--;
          if (e.shotsLeft > 0) e.stateT = e.atk.gap; else G.recover(e);
          if (e.shotsLeft > 0 && e.atk.kind === 'flame') G.emit('enemy_windup', { id: e.id, type: e.type, x: e.x, y: e.y, z: e.z + e.height * 0.6, attack: 'flame' });
        }
        break;
      case 'charge':
        G.chargeTick(e, d, dt);
        break;
      case 'recover':
      case 'pain':
        e.stateT -= dt;
        if (e.state === 'recover') G.setAnim(e, e.stateT > e.atk.recover * 0.5 ? 'attack' : 'idle');
        if (e.stateT <= 0) { G.releaseToken(e); e.state = 'chase'; e.pathT = 0; }
        break;
    }
  };

  // Walk toward the player: straight when seen, along a grid path otherwise; ranged enemies keep some distance.
  G.chase = function (e, d, dt, dist, toP) {
    var p = SD.world.player, C = SD.ENEMY_CFG, tx, ty, mx = 0, my = 0, spd = speedOf(e, d);
    if (e.see) {
      e.path = null;
      // ranged enemies keep some distance, but only step to spots that still see the player (no hiding by mistake)
      var keeps = function (x, y) { return G.los(x, y, e.z + e.height * 0.85, p.x, p.y, p.z + p.eye); };
      tx = p.x; ty = p.y;
      if (d.keepAway && dist < d.keepAway * 0.6 && keeps(e.x - Math.cos(toP), e.y - Math.sin(toP))) { tx = e.x - Math.cos(toP); ty = e.y - Math.sin(toP); } // back off
      else if (d.keepAway && dist < d.keepAway) { // strafe, flipping side when that side loses sight
        var side = e.strafeSide || (e.id % 2 ? 1 : -1), sa = toP + side * 1.57;
        if (!keeps(e.x + Math.cos(sa) * 0.6, e.y + Math.sin(sa) * 0.6)) { side = -side; sa = toP + side * 1.57; }
        e.strafeSide = side;
        if (keeps(e.x + Math.cos(sa) * 0.6, e.y + Math.sin(sa) * 0.6)) { tx = e.x + Math.cos(sa); ty = e.y + Math.sin(sa); spd *= 0.5; }
        else { tx = e.x; ty = e.y; }
      }
    } else {
      e.pathT -= dt;
      if (e.pathT <= 0 || !e.path) {
        e.pathT = C.repath * (0.8 + 0.4 * SD.rand());
        e.path = SD.collide && SD.collide.path ? SD.collide.path(e.x, e.y, p.x, p.y) : null;
        e.pathI = 0;
      }
      if (e.path && e.path.length) {
        while (e.pathI < e.path.length - 1) {
          var w = e.path[e.pathI];
          var wx = w.x != null ? w.x : w[0], wy = w.y != null ? w.y : w[1];
          if (Math.floor(wx) === Math.floor(e.x) && Math.floor(wy) === Math.floor(e.y) || Math.hypot(wx - e.x, wy - e.y) < 0.3) e.pathI++;
          else break;
        }
        var wp = e.path[e.pathI];
        tx = wp.x != null ? wp.x : wp[0]; ty = wp.y != null ? wp.y : wp[1];
        G.openDoorAhead(e, tx, ty);
      } else { tx = p.x; ty = p.y; }
    }
    if (e.arena && !G.inArena(e, p.x, p.y)) { // player left the arena: hold position if he's in sight, else go home
      if (e.see) { tx = e.x; ty = e.y; }
      else if (Math.hypot(e.homeX - e.x, e.homeY - e.y) > 0.5) {
        if (!e.homePath || e.pathT <= 0) { e.homePath = SD.collide.path ? SD.collide.path(e.x, e.y, e.homeX, e.homeY) : null; e.pathT = C.repath; }
        var hp = e.homePath && e.homePath[0];
        while (hp && Math.hypot(hp.x - e.x, hp.y - e.y) < 0.3) { e.homePath.shift(); hp = e.homePath[0]; }
        tx = hp ? hp.x : e.homeX; ty = hp ? hp.y : e.homeY;
      } else { tx = e.x; ty = e.y; }
    } else e.homePath = null;
    var ax = tx - e.x, ay = ty - e.y, al = Math.sqrt(ax * ax + ay * ay);
    var minGap = e.radius + p.radius + 0.05;
    if (al > 0.05 && !(e.see && tx === p.x && dist <= minGap + 0.2)) { mx = ax / al * spd * dt; my = ay / al * spd * dt; }
    // separation from other enemies
    var others = G.livingEnemies();
    for (var i = 0; i < others.length; i++) {
      var o = others[i]; if (o === e) continue;
      var ox = e.x - o.x, oy = e.y - o.y, od = Math.sqrt(ox * ox + oy * oy), min = e.radius + o.radius;
      if (od < min && od > 1e-4) { var push = (min - od) * C.separation * 0.5; mx += ox / od * push; my += oy / od * push; }
      else if (od <= 1e-4) { mx += (e.id % 2 ? 0.02 : -0.02); }
    }
    if (e.sideT > 0) { // unsticking: sidestep around whatever the grid path doesn't know about (props, the band)
      e.sideT -= dt; mx = Math.cos(e.sideA) * spd * dt; my = Math.sin(e.sideA) * spd * dt;
    }
    if (mx || my) {
      var ox0 = e.x, oy0 = e.y, oz0 = e.z;
      G.move(e, mx, my);
      G.pushOutOfSolids(e);
      if (e.arena && !G.inArena(e, e.x, e.y)) { e.x = ox0; e.y = oy0; e.z = oz0; } // never step out of the arena
      // never overlap the player
      var px = e.x - p.x, py = e.y - p.y, pd = Math.sqrt(px * px + py * py);
      if (pd < minGap && pd > 1e-4 && Math.abs(e.z - p.z) < 0.6) G.move(e, px / pd * (minGap - pd), py / pd * (minGap - pd));
      var moved = Math.hypot(e.x - ox0, e.y - oy0);
      G.setAnim(e, moved > 0.2 * spd * dt ? 'walk' : 'idle');
      if (moved < 0.1 * spd * dt) {
        e.stuckT += dt;
        if (e.stuckT > 0.8) {
          e.stuckT = 0; e.pathT = 0; e.path = null;
          e.sideT = 0.5; e.sideA = Math.atan2(my, mx) + (SD.rand() < 0.5 ? 1.9 : -1.9);
        }
      } else e.stuckT = 0;
    } else G.setAnim(e, 'idle');
    e.angle = e.see ? toP : (mx || my ? Math.atan2(my, mx) : e.angle);
  };

  // Enemies open unlocked doors on their path.
  G.openDoorAhead = function (e, tx, ty) {
    var m = G.moverAt(Math.floor(tx), Math.floor(ty));
    if (m && m.kind === 'door' && m.target !== 1 && !G.doorKey(m) && Math.hypot(tx - e.x, ty - e.y) < 1.6) G.openDoor(m);
  };

  G.pickAttack = function (e, d, dist, toP) {
    if (!e.see) return;
    var p = SD.world.player;
    if (Math.abs(p.z - e.z) > 1.2 && dist < 2) return; // can't reach (player on the stage above)
    for (var i = 0; i < d.attacks.length; i++) {
      var a = d.attacks[i];
      if (e.cds[i] > 0 || dist < a.min || dist > a.max) continue;
      if (a.phase && e.phase < a.phase) continue;
      if (a.kind === 'summon' && G.summonsAlive(e) >= a.maxAlive) continue;
      if (a.chance != null && SD.rand() >= a.chance) { e.cds[i] = 1; continue; }
      if (!G.takeToken(e)) return;
      e.atk = a; e.atkI = i;
      e.cds[i] = G.range(a.cooldown) * cdMul(e, d);
      e.state = 'windup'; e.stateT = a.windup;
      G.setAnim(e, 'attack');
      G.emit('enemy_windup', { id: e.id, type: e.type, x: e.x, y: e.y, z: e.z + e.height * 0.6, attack: a.kind });
      return;
    }
  };

  G.recover = function (e) { e.state = 'recover'; e.stateT = e.atk.recover; };

  // Map wind-up progress k (0..1) onto the 'attack' anim so its key frame (ENEMY_CFG.attackKey of the anim) lands
  // exactly on the release; after the release the anim plays on at its own fps.
  G.windupAnim = function (e, k) {
    var sp = SD.SPRITES && SD.SPRITES[e.sprite], an = sp && sp.anims && sp.anims.attack;
    if (!an || !an.fps) return;
    var dur = an.frames / an.fps, key = SD.ENEMIES[e.type].attackKey || SD.ENEMY_CFG.attackKey;
    e.animT = Math.min(dur * key, Math.max(0, k) * dur * key);
  };

  G.strike = function (e, d, dist, toP) {
    var a = e.atk, p = SD.world.player;
    G.emit('enemy_attack', { id: e.id, type: e.type, x: e.x, y: e.y, z: e.z + e.height * 0.6, attack: a.kind });
    switch (a.kind) {
      case 'burst':
        e.shotsLeft = a.shots; e.state = 'burst'; e.stateT = 0;
        return;
      case 'flame':
        e.shotsLeft = e.volleys = a.waves * (d.boss && e.phase >= 3 ? d.phase3.waves : 1); e.state = 'burst'; e.stateT = 0;
        return;
      case 'charge':
        e.state = 'charge'; e.stateT = a.time; e.chargeHit = false;
        return;
      case 'melee':
        if (dist <= a.reach && Math.abs(p.z - e.z) < 0.8 && G.los(e.x, e.y, e.z + 0.6, p.x, p.y, p.z + 0.5)) {
          G.hurtPlayer(a.damage, e.x, e.y, a.knockback);
        }
        break;
      case 'scream':
        if (dist <= a.max && G.los(e.x, e.y, e.z + 0.8, p.x, p.y, p.z + p.eye) && !(p.powerups.encore > 0) && !p.god) {
          p.stun = Math.max(p.stun, a.stun);
          G.emit('shake', { amount: 0.3 });
          G.emit('flash', { color: [0.6, 1, 0.3], amount: 0.25 });
        }
        break;
      case 'homing':
        G.fireAttack(e, d, a, toP);
        break;
      case 'summon':
        G.summon(e, a);
        break;
    }
    G.recover(e);
  };

  // Ranged shots: burst (single aimed bolt with spread), homing (one slow note), flame (fan).
  G.fireAttack = function (e, d, a, toP) {
    var p = SD.world.player, z = e.z + e.height * (a.muzzle || 0.6);
    var tz = p.z + 0.45, dist = Math.max(0.1, Math.hypot(p.x - e.x, p.y - e.y));
    var pitch = Math.atan2(tz - z, dist), levelZ = null;
    if (a.muzzle && a.kind === 'flame') levelZ = tz; // straight down to your waist where you stand, then level (no undershoot)
    var dirs = [];
    if (a.kind === 'flame') {
      // fan aimed at the player with `spacing` rad gaps; later volleys of a burst are offset by half a gap
      var p3 = d.boss && e.phase >= 3 ? d.phase3 : null, n = a.count + (p3 ? p3.extraFlames || 0 : 0);
      var vol = (e.volleys || 1) - e.shotsLeft, off = vol % 2 ? a.spacing / 2 : 0;
      for (var i = 0; i < n; i++) dirs.push(toP + (i - (n - 1) / 2) * a.spacing + off);
    } else dirs.push(toP + (SD.rand() - 0.5) * 2 * (a.spread || 0));
    dirs.forEach(function (ang) {
      var cp = Math.cos(pitch);
      var pr = G.spawnProjectile(a, e.x + Math.cos(ang) * e.radius, e.y + Math.sin(ang) * e.radius, z,
        Math.cos(ang) * cp, Math.sin(ang) * cp, Math.sin(pitch), { fromPlayer: false, owner: e.id });
      if (levelZ != null) pr.levelZ = levelZ;
    });
  };

  G.chargeTick = function (e, d, dt) {
    var a = e.atk, p = SD.world.player;
    G.setAnim(e, 'walk');                               // sprinting: the walk cycle sped up to the charge speed
    e.animT += dt * (a.speed / d.speed - 1);
    e.stateT -= dt;
    var r = G.move(e, Math.cos(e.angle) * a.speed * dt, Math.sin(e.angle) * a.speed * dt);
    G.pushOutOfSolids(e);
    if (!e.chargeHit && Math.hypot(p.x - e.x, p.y - e.y) < e.radius + p.radius + 0.25 && Math.abs(p.z - e.z) < 0.8) {
      e.chargeHit = true;
      G.hurtPlayer(a.damage, e.x, e.y, a.knockback);
      G.emit('shake', { amount: 0.5 });
      G.recover(e);
      return;
    }
    if (r && r.hitWall) { // bonked a wall: dazed
      G.emit('shake', { amount: 0.2 });
      G.emit('sfx', { name: 'bonk', x: e.x, y: e.y, z: e.z });
      G.releaseToken(e);
      e.state = 'pain'; e.stateT = a.wallStun; G.setAnim(e, 'pain');
      return;
    }
    if (e.stateT <= 0) G.recover(e);
  };

  G.summonsAlive = function (boss) {
    return G.livingEnemies().filter(function (o) { return o.summoner === boss.id; }).length;
  };
  G.summon = function (e, a) {
    var n = Math.round(G.range(a.count));
    for (var i = 0; i < n; i++) {
      var ang = e.angle + Math.PI * (0.5 + i) / n * 2 + SD.rand() * 0.3, placed = false;
      for (var r = 1.5; r >= 0.8 && !placed; r -= 0.35) {
        var x = e.x + Math.cos(ang) * r, y = e.y + Math.sin(ang) * r, c = G.cellAt(x, y);
        if (c && c.solid) continue;
        if (!G.los(e.x, e.y, e.z + 0.5, x, y, e.z + 0.5)) continue;
        var t = a.types[Math.floor(SD.rand() * a.types.length)];
        var m = G.spawnEnemy(t, x, y, e.angle, { summoner: e.id });
        G.alertEnemy(m);
        G.fxBurst('fx_glitter', x, y, m.z + 0.5, 6);
        placed = true;
      }
    }
  };
})();
