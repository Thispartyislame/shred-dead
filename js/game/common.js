// Shared gameplay helpers: entity creation/removal, damage, hype, fx bursts (owner: dev-combat).
// Internal namespace SD.G; other areas should only read SD.world / SD.game and listen to events.
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};
  var TAU = Math.PI * 2;

  G.emit = function (name, data) { if (SD.emit) SD.emit(name, data); };
  G.say = function (text) { G.emit('say', { text: text }); };
  G.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  G.angDiff = function (a, b) { // signed b - a in (-PI, PI]
    var d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d <= -Math.PI) d += TAU; return d;
  };
  G.normAng = function (a) { a %= TAU; return a < 0 ? a + TAU : a; };
  G.range = function (r) { return Array.isArray(r) ? r[0] + SD.rand() * (r[1] - r[0]) : r; };
  G.dist2 = function (a, b) { var dx = b.x - a.x, dy = b.y - a.y; return Math.sqrt(dx * dx + dy * dy); };

  G.floorAt = function (x, y) { return SD.collide && SD.collide.floorAt ? SD.collide.floorAt(x, y) : 0; };
  G.groundZ = function (x, y, r) {
    if (SD.collide && SD.collide.groundZ) return SD.collide.groundZ(x, y, r);
    return G.floorAt(x, y);
  };
  G.cellAt = function (x, y) { return SD.collide && SD.collide.cellAt ? SD.collide.cellAt(x, y) : null; };
  G.los = function (x0, y0, z0, x1, y1, z1) { return SD.collide && SD.collide.los ? SD.collide.los(x0, y0, z0, x1, y1, z1) : true; };

  // ---------- entities ----------
  G.nextId = 1;
  G.spawn = function (kind, type, x, y, extra) {
    var e = { id: G.nextId++, kind: kind, type: type, x: x, y: y, z: 0, angle: 0, vx: 0, vy: 0, vz: 0,
      radius: 0.25, height: 0.5, sprite: type, anim: 'idle', animT: 0 };
    if (extra) for (var k in extra) e[k] = extra[k];
    if (!extra || extra.z == null) e.z = G.groundZ(x, y, 0);
    e.px = e.x; e.py = e.y; e.pz = e.z; e.pangle = e.angle;
    SD.world.entities.push(e);
    return e;
  };
  G.setAnim = function (e, a) { if (e.anim !== a) { e.anim = a; e.animT = 0; } };
  G.remove = function (e) { e._remove = true; e.hidden = true; };
  G.compact = function () {
    var ents = SD.world.entities, j = 0;
    for (var i = 0; i < ents.length; i++) if (!ents[i]._remove) ents[j++] = ents[i];
    ents.length = j;
  };
  G.byId = function (id) {
    var ents = SD.world.entities;
    for (var i = 0; i < ents.length; i++) if (ents[i].id === id) return ents[i];
    return null;
  };
  G.livingEnemies = function () {
    return SD.world.entities.filter(function (e) { return e.kind === 'enemy' && !e.dead && !e._remove; });
  };
  // Solid circle blockers for entity collision (props, npcs).
  G.solids = function () {
    return SD.world.entities.filter(function (e) { return e.solid && !e._remove && !e.hidden; });
  };
  // Push a moving circle (player/enemy) out of solid props and NPCs. Uses SD.collide.move so walls still hold.
  G.pushOutOfSolids = function (m) {
    var s = G.solids();
    for (var i = 0; i < s.length; i++) {
      var o = s[i]; if (o === m) continue;
      // ignore if vertically apart (e.g. a prop on a stage you are below/above by a lot)
      if (m.z + (m.height || 0.9) < o.z || m.z > o.z + (o.height || 1)) continue;
      var dx = m.x - o.x, dy = m.y - o.y, d = Math.sqrt(dx * dx + dy * dy), min = o.radius + m.radius;
      if (d >= min) continue;
      if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
      var push = min - d;
      G.move(m, dx / d * push, dy / d * push);
    }
  };
  G.move = function (e, dx, dy) {
    if (SD.collide && SD.collide.move) return SD.collide.move(e, dx, dy) || {};
    e.x += dx; e.y += dy; return {};
  };

  // ---------- fx ----------
  G.fxBurst = function (sprite, x, y, z, n, spd) {
    var C = SD.FX_CFG, count = 0, ents = SD.world.entities;
    for (var i = 0; i < ents.length; i++) if (ents[i].kind === 'fx') count++;
    n = Math.min(n, C.maxFx - count);
    for (var k = 0; k < n; k++) {
      var a = SD.rand() * TAU, s = G.range(C.speed) * (spd || 1);
      G.spawn('fx', sprite, x, y, { z: z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: G.range(C.up),
        life: G.range(C.life), radius: 0.05, height: 0.1, angle: a, fullbright: true });
    }
  };
  G.fxTick = function (e, dt) {
    e.life -= dt;
    if (e.life <= 0) { G.remove(e); return; }
    e.vz -= SD.FX_CFG.gravity * dt;
    e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
    var f = G.floorAt(e.x, e.y);
    if (e.z < f) { e.z = f; e.vz = -e.vz * 0.35; e.vx *= 0.6; e.vy *= 0.6; }
  };

  // ---------- hype / combos / power-ups ----------
  G.startPowerup = function (type, time) {
    var p = SD.world.player, on = !(p.powerups[type] > 0);
    p.powerups[type] = Math.max(p.powerups[type] || 0, time);
    if (on) G.emit('powerup', { type: type, on: true });
  };
  // Switch every running power-up off (with its event) - used by start/restart/quit so nothing leaks into the next run.
  G.endPowerups = function () {
    var p = SD.world && SD.world.player;
    if (!p || !p.powerups) return;
    for (var k in p.powerups) if (p.powerups[k] > 0) { p.powerups[k] = 0; G.emit('powerup', { type: k, on: false }); }
  };
  G.tickPowerups = function (p, dt) {
    for (var k in p.powerups) {
      if (!(p.powerups[k] > 0)) continue;
      p.powerups[k] -= dt;
      if (p.powerups[k] <= 0) { p.powerups[k] = 0; G.emit('powerup', { type: k, on: false }); }
    }
  };
  G.addHype = function (base) {
    var p = SD.world.player, H = SD.HYPE_CFG;
    if (p.powerups.encore > 0) return; // the meter rests while the Encore plays
    var mul = Math.min(H.comboMax, 1 + H.comboStep * Math.max(0, p.combo - 1));
    p.hype = Math.min(H.max, p.hype + base * mul);
    var st = SD.game.stats; if (p.hype > st.hypePeak) st.hypePeak = p.hype;
    if (p.hype >= H.max) {
      G.emit('hype_full', {});
      p.hype = 0;
      G.startPowerup('encore', H.encoreTime);
    }
  };

  // ---------- damage ----------
  G.damageMul = function () {
    var p = SD.world.player;
    return p && p.powerups.encore > 0 ? SD.POWERUPS.encore.damageMul : 1;
  };
  // Damage an enemy. opts: { kx, ky (knockback impulse, already scaled), smash, fromPlayer }
  G.damageEnemy = function (e, dmg, opts) {
    opts = opts || {};
    if (!e || e.dead || e.kind !== 'enemy') return false;
    var def = SD.ENEMIES[e.type];
    if (opts.fromPlayer !== false) dmg *= G.damageMul();
    e.hp -= dmg;
    e.hitFlash = 0.12;
    if (opts.kx || opts.ky) { e.vx += (opts.kx || 0) / def.mass; e.vy += (opts.ky || 0) / def.mass; }
    G.emit('hit', { id: e.id, type: e.type, damage: dmg, x: e.x, y: e.y, z: e.z + e.height * 0.5, smash: !!opts.smash });
    if (G.alertEnemy) G.alertEnemy(e);
    if (e.hp <= 0) { G.killEnemy(e, !!opts.smash); return true; }
    if (G.enemyHurt) G.enemyHurt(e, def);
    return false;
  };
  G.killEnemy = function (e, smash) {
    var def = SD.ENEMIES[e.type], p = SD.world.player, H = SD.HYPE_CFG, st = SD.game.stats;
    e.hp = 0; e.dead = true; e.state = 'dead'; e.solid = false; e.light = null;
    G.setAnim(e, 'death');
    if (G.releaseToken) G.releaseToken(e);
    var z = e.z + e.height * 0.5;
    G.emit('kill', { id: e.id, type: e.type, x: e.x, y: e.y, z: z, smash: !!smash });
    if (!e.summoner) st.kills++;
    p.combo = p.comboT > 0 ? p.combo + 1 : 1;
    p.comboT = H.comboWindow;
    if (p.combo > st.bestCombo) st.bestCombo = p.combo;
    G.fxBurst(def.deathFx || 'fx_puff', e.x, e.y, z, SD.ENEMY_CFG.deathFxCount);
    if (smash) {
      if (SD.hitstop) SD.hitstop(80);
      G.fxBurst('fx_spark', e.x, e.y, z, 8, 1.4);
      G.emit('shake', { amount: 0.35 });
    }
    if (def.boss) {
      G.emit('shake', { amount: 1 });
      // his roadies vanish in a puff of glitter when the boss goes down, and his flames in the air fizzle out
      SD.world.entities.forEach(function (o) {
        if (o.kind === 'projectile' && o.owner === e.id && !o._remove) { G.fxBurst('fx_puff', o.x, o.y, o.zc || o.z, 2, 0.4); G.remove(o); }
        if (o.kind === 'enemy' && !o.dead && o.summoner === e.id) {
          o.dead = true; o.hp = 0; o.state = 'dead'; G.releaseToken && G.releaseToken(o);
          G.fxBurst('fx_glitter', o.x, o.y, o.z + o.height * 0.5, 8);
          G.remove(o);
        }
      });
    }
    G.addHype(smash ? H.smash : H.kill);
  };

  // Hurt the player. fromX/fromY: where it came from (for the HUD damage arrow and knockback).
  G.hurtPlayer = function (dmg, fromX, fromY, knock) {
    var p = SD.world.player, C = SD.PLAYER_CFG;
    if (!p || p.dead) return 0;
    if (p.god || (p.powerups.encore > 0 && SD.POWERUPS.encore.invincible)) return 0;
    var absorbed = Math.min(p.leather, dmg * C.leatherAbsorb);
    p.leather -= absorbed;
    var taken = dmg - absorbed;
    p.stamina = Math.max(0, p.stamina - taken);
    var from = fromX == null ? p.angle : Math.atan2(fromY - p.y, fromX - p.x);
    if (knock && fromX != null) { p.vx -= Math.cos(from) * knock; p.vy -= Math.sin(from) * knock; }
    p.hurtT = 0.3;
    G.emit('player_hurt', { damage: dmg, fromAngle: from });
    G.emit('shake', { amount: C.hurtShake * Math.min(2, dmg / 12) });
    G.emit('flash', { color: [1, 0.1, 0.1], amount: C.hurtFlash });
    if (p.stamina <= 0) {
      p.dead = true; p.stamina = 0;
      SD.game.state = 'dead';
      G.emit('player_dead', {});
    }
    return dmg;
  };
})();
