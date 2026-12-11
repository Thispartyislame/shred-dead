// Player: movement, look, jump, jump pads, lifts, doors (use), pickups, secrets (owner: dev-combat).
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};

  G.down = function (a) { return !!(SD.input && SD.input.down && SD.input.down(a)); };
  G.pressed = function (a) { return !!(SD.input && SD.input.pressed && SD.input.pressed(a)); };

  G.makePlayer = function (x, y, angle) {
    var C = SD.PLAYER_CFG;
    var p = { id: 0, kind: 'player', x: x, y: y, z: 0, angle: angle || 0, pitch: 0, vx: 0, vy: 0, vz: 0,
      radius: C.radius, height: C.height, eye: C.eye, onGround: true,
      stamina: C.stamina, leather: C.leather, mojo: C.mojo, hype: 0,
      weapon: 'old_faithful', lastWeapon: 'old_faithful', weapons: { old_faithful: true }, keys: {},
      powerups: { encore: 0 }, combo: 0, comboT: 0, dead: false, god: false,
      cool: 0, bashCool: 0, switchT: 0, stun: 0, hurtT: 0, mojoFrac: 0 };
    p.z = G.groundZ(x, y, p.radius);
    p.px = p.x; p.py = p.y; p.pz = p.z; p.pangle = p.angle;
    return p;
  };

  G.moverAt = function (cx, cy) {
    var m = SD.world.movers || [];
    for (var i = 0; i < m.length; i++) if (m[i].cx === cx && m[i].cy === cy) return m[i];
    return null;
  };
  G.cellDef = function (cx, cy) {
    var w = SD.world;
    if (cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return null;
    return w.cells[cy * w.w + cx];
  };

  G.playerTick = function (p, dt) {
    var C = SD.PLAYER_CFG;
    if (p.dead) return;
    if (p.stun > 0) p.stun -= dt;
    if (p.hurtT > 0) p.hurtT -= dt;
    if (p.comboT > 0) { p.comboT -= dt; if (p.comboT <= 0) p.combo = 0; }

    // look
    var look = SD.input && SD.input.look;
    if (look) {
      p.angle = G.normAng(p.angle + (look.dx || 0));
      p.pitch = G.clamp(p.pitch + (look.dy || 0), -C.maxPitch, C.maxPitch);
    }

    // wish direction
    var stunned = p.stun > 0;
    var f = stunned ? 0 : (G.down('forward') ? 1 : 0) - (G.down('back') ? 1 : 0);
    var s = stunned ? 0 : (G.down('right') ? 1 : 0) - (G.down('left') ? 1 : 0);
    var ca = Math.cos(p.angle), sa = Math.sin(p.angle);
    var wx = f * ca - s * sa, wy = f * sa + s * ca, wl = Math.sqrt(wx * wx + wy * wy);
    var spd = G.down('run') ? C.run : C.walk;
    if (wl > 0) { wx = wx / wl * spd; wy = wy / wl * spd; }
    var acc = (p.onGround ? C.accel : C.airAccel) * dt;
    if (!p.onGround && wl === 0) { wx = p.vx; wy = p.vy; } // keep momentum in the air
    var dvx = wx - p.vx, dvy = wy - p.vy, dl = Math.sqrt(dvx * dvx + dvy * dvy);
    if (dl > acc) { dvx *= acc / dl; dvy *= acc / dl; }
    p.vx += dvx; p.vy += dvy;

    // horizontal move
    if (p.vx || p.vy) {
      var ox = p.x, oy = p.y;
      var r = G.move(p, p.vx * dt, p.vy * dt);
      G.pushOutOfSolids(p);
      if (r && r.hitWall) { p.vx = (p.x - ox) / dt; p.vy = (p.y - oy) / dt; }
    }

    // vertical
    var ground = G.groundZ(p.x, p.y, p.radius);
    var cell = G.cellAt(p.x, p.y) || {};
    if (p.onGround && !stunned && G.pressed('jump')) {
      p.vz = C.jump; p.onGround = false; G.emit('sfx', { name: 'jump', x: p.x, y: p.y, z: p.z });
    }
    if (p.onGround && cell.jumppad && p.z <= ground + 0.05) {
      p.vz = cell.jumppad.vz; p.onGround = false; G.emit('sfx', { name: 'jumppad', x: p.x, y: p.y, z: p.z });
    }
    if (p.onGround) {
      if (ground > p.z) p.z = ground;                         // step up / lift rising
      else if (ground < p.z - C.stepDown) p.onGround = false; // walked off a ledge
      else p.z = ground;                                      // small step down / lift lowering
      p.vz = 0;
    }
    if (!p.onGround) {
      p.vz -= C.gravity * dt;
      p.z += p.vz * dt;
      var ceil = SD.collide && SD.collide.ceilAt ? SD.collide.ceilAt(p.x, p.y) : 99;
      if (p.z + p.height > ceil && p.vz > 0) { p.vz = 0; p.z = Math.max(ground, ceil - p.height); }
      if (p.z <= ground) {
        if (p.vz < -4) G.emit('sfx', { name: 'land', x: p.x, y: p.y, z: ground });
        p.z = ground; p.vz = 0; p.onGround = true;
      }
    }

    if (!stunned && G.pressed('use')) G.playerUse(p);
    G.checkPickups(p);
    G.checkSecrets(p);
    G.tickPowerups(p, dt);
  };

  // E: doors and lifts within reach in front (or the lift you stand on).
  G.playerUse = function (p) {
    var reach = SD.PLAYER_CFG.useRange + p.radius, ca = Math.cos(p.angle), sa = Math.sin(p.angle);
    var here = G.moverAt(Math.floor(p.x), Math.floor(p.y));
    if (here && here.kind === 'lift') return G.toggleLift(here);
    for (var d = 0.2; d <= reach + 1e-6; d += 0.1) {
      var cx = Math.floor(p.x + ca * d), cy = Math.floor(p.y + sa * d);
      var m = G.moverAt(cx, cy);
      if (m) return m.kind === 'door' ? G.useDoor(p, m) : G.toggleLift(m);
      var c = G.cellDef(cx, cy);
      if (c && c.solid && !c.door) return; // wall in the way
    }
  };
  G.doorKey = function (m) {
    if (m.key) return m.key;
    var c = G.cellDef(m.cx, m.cy);
    return c && c.door && c.door.key || null;
  };
  G.useDoor = function (p, m) {
    var key = G.doorKey(m);
    if (key && !p.keys[key]) {
      G.emit('door', { cx: m.cx, cy: m.cy, open: false, locked: true });
      G.emit('sfx', { name: 'door_locked', x: m.cx + 0.5, y: m.cy + 0.5 });
      G.say('Need the Backstage Pass!');
      return false;
    }
    if (m.target !== 1) G.openDoor(m);
    return true;
  };
  G.openDoor = function (m) {
    m.target = 1;
    G.emit('door', { cx: m.cx, cy: m.cy, open: true, locked: false });
  };
  G.toggleLift = function (m) {
    var c = G.cellDef(m.cx, m.cy) || {}, L = c.lift || {};
    var low = m.low != null ? m.low : (L.low || 0), high = m.high != null ? m.high : (L.high || 1);
    var cur = m.target != null ? m.target : m.z;
    m.target = Math.abs(cur - high) < 0.01 ? low : high;
    G.emit('sfx', { name: 'lift', x: m.cx + 0.5, y: m.cy + 0.5 });
    return true;
  };

  // ---------- pickups ----------
  G.checkPickups = function (p) {
    var ents = SD.world.entities, R = SD.PLAYER_CFG.pickupRadius;
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.kind !== 'pickup' || e._remove || e.hidden) continue;
      var dx = e.x - p.x, dy = e.y - p.y;
      if (dx * dx + dy * dy > R * R || Math.abs(e.z - p.z) > 1) continue;
      if (G.applyPickup(p, e.type)) G.remove(e);
    }
  };
  // Returns true if taken (useless pickups stay on the floor, e.g. nachos at full stamina).
  G.applyPickup = function (p, type) {
    var d = SD.PICKUPS[type], C = SD.PLAYER_CFG;
    if (!d) return false;
    var amount = d.amount;
    if (d.stat) {
      var max = d.stat === 'mojo' ? C.maxMojo : d.stat === 'stamina' ? C.maxStamina : C.maxLeather;
      if (p[d.stat] >= max) return false;
      amount = Math.min(d.amount, max - p[d.stat]);
      p[d.stat] += amount;
    } else if (d.key) {
      p.keys[d.key] = true;
    } else if (d.power) {
      G.startPowerup(d.power, SD.POWERUPS[d.power].time);
    } else if (d.weapon) {
      var fresh = !p.weapons[d.weapon];
      p.weapons[d.weapon] = true;
      p.mojo = Math.min(C.maxMojo, p.mojo + (d.mojo || 0));
      if (fresh) G.switchWeapon(p, d.weapon);
    }
    G.emit('pickup', { type: type, amount: amount });
    if (d.say) G.say(d.say);
    return true;
  };

  // ---------- secrets ----------
  // Secret cells are grouped into connected areas; entering any cell of an area counts it once.
  G.buildSecrets = function () {
    var w = SD.world, n = w.w * w.h, group = new Int32Array(n).fill(-1), count = 0;
    for (var i = 0; i < n; i++) {
      if (group[i] >= 0 || !(w.cells[i] && w.cells[i].secret)) continue;
      var stack = [i]; group[i] = count;
      while (stack.length) {
        var k = stack.pop(), cx = k % w.w, cy = (k - cx) / w.w;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
          var x = cx + o[0], y = cy + o[1]; if (x < 0 || y < 0 || x >= w.w || y >= w.h) return;
          var j = y * w.w + x;
          if (group[j] < 0 && w.cells[j] && w.cells[j].secret) { group[j] = count; stack.push(j); }
        });
      }
      count++;
    }
    G.secretGroup = group; G.secretFound = {}; G.secretCount = count;
  };
  G.checkSecrets = function (p) {
    var w = SD.world, cx = Math.floor(p.x), cy = Math.floor(p.y);
    if (!G.secretGroup || cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return;
    var g = G.secretGroup[cy * w.w + cx];
    if (g < 0 || G.secretFound[g]) return;
    G.secretFound[g] = true;
    SD.game.stats.secrets++;
    G.emit('secret', { count: SD.game.stats.secrets });
  };
})();
