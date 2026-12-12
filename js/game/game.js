// SD.game (C7): start/restart a level, the 'game' system, things -> entities, debug hooks (owner: dev-combat).
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};

  function newStats() { return { kills: 0, totalKills: 0, secrets: 0, totalSecrets: 0, time: 0, bestCombo: 0, hypePeak: 0 }; }

  SD.game = {
    state: 'title',
    levelId: null,
    stats: newStats(),

    start: function (levelId) {
      var level = SD.LEVELS && SD.LEVELS[levelId];
      if (!level) throw new Error('SD.game.start: unknown level ' + levelId);
      this.levelId = levelId;
      G.endPowerups(); // a restart during an Encore must switch it off (audio/HUD listen for powerup off)
      var w = SD.engine.loadLevel(level);
      if (w) SD.world = w;
      var world = SD.world;
      world.entities = world.entities || [];
      world.entities.length = 0;
      world.phase = '';
      this.stats = newStats();
      G.nextId = 1; G.tokens = {};
      G.flowReset();
      G.buildSecrets();
      this.stats.totalSecrets = level.secrets != null ? level.secrets : G.secretCount;
      // player
      var ps = (level.things || []).filter(function (t) { return t.type === 'player_start'; })[0] || { x: 1.5, y: 1.5, angle: 0 };
      world.player = G.makePlayer(ps.x, ps.y, ps.angle || 0);
      // things (those with `appear` wait for their phase)
      (level.things || []).forEach(function (t) { if (!t.appear) G.spawnThing(t); });
      this.state = 'playing';
      G.emit('level_start', { id: levelId });
      if ((level.flow || []).length) G.advancePhase(); // no flow = sandbox level that never ends
      return world;
    },

    restart: function () { if (this.levelId) return this.start(this.levelId); },

    // Quit to title: stop the simulation and drop the level (renderer, HUD and audio all treat SD.world == null
    // as "nothing loaded"). Stats of the last run stay readable. Pausing/unpausing is the UI's job.
    quit: function () {
      G.endPowerups();
      this.state = 'title';
      G.tokens = {};
      G.flowReset();
      G.secretGroup = null;
      if (SD.world) { SD.world.entities.length = 0; SD.world.player = null; }
      SD.world = null;
    },

    debug: {
      give: function (what) {
        var p = SD.world && SD.world.player; if (!p) return false;
        if (what === 'all') {
          for (var id in SD.WEAPONS) p.weapons[id] = true;
          p.mojo = SD.PLAYER_CFG.maxMojo; p.keys.pass = true;
          return true;
        }
        if (SD.WEAPONS[what]) { p.weapons[what] = true; G.switchWeapon(p, what); return true; }
        if (SD.PICKUPS[what]) return G.applyPickup(p, what);
        if (what === 'pass') { p.keys.pass = true; return true; }
        if (what === 'mojo') { p.mojo = SD.PLAYER_CFG.maxMojo; return true; }
        if (what === 'hype') { G.addHype(SD.HYPE_CFG.max); return true; }
        return false;
      },
      god: function (on) { var p = SD.world && SD.world.player; if (p) p.god = on !== false; return p ? p.god : false; },
      spawn: function (type, x, y, angle) {
        var e = G.spawnThing({ type: type, x: x, y: y, angle: angle || 0 });
        return e ? e.id : null;
      }
    }
  };

  // Level thing -> entity.
  G.spawnThing = function (t) {
    var type = t.type, e = null, extra = t.props || {};
    if (type === 'player_start') return null;
    if (SD.ENEMIES[type]) e = G.spawnEnemy(type, t.x, t.y, t.angle || 0);
    else if (SD.NPCS[type]) {
      var n = SD.NPCS[type];
      e = G.spawn('npc', type, t.x, t.y, { angle: t.angle || 0, radius: n.radius, height: 1, solid: true, invulnerable: true });
      G.setAnim(e, n.anim);
    } else if (SD.PICKUPS[type]) {
      e = G.spawn('pickup', type, t.x, t.y, { radius: 0.2, height: 0.4, fullbright: type === 'power_encore' || type === 'key_pass' });
      if (e.fullbright) e.light = { color: type === 'key_pass' ? [1, 0.9, 0.3] : [1, 0.3, 0.9], radius: 1.5, intensity: 0.8 };
    } else if (SD.PROPS[type]) {
      var pr = SD.PROPS[type];
      e = G.spawn('prop', type, t.x, t.y, { angle: t.angle || 0, radius: pr.radius, height: 1, solid: pr.solid });
    } else return null; // markers (boss spots etc.) are not entities
    if (t.id != null) e.thingId = t.id;
    for (var k in extra) e[k] = extra[k];
    return e;
  };

  // The 'game' system: player, weapons, enemies, projectiles, fx, flow.
  G.tick = function (dt) {
    var world = SD.world;
    if (!world || !world.player || SD.game.state !== 'playing') return;
    dt = dt || SD.TICK || 1 / 60;
    var p = world.player;
    SD.game.stats.time += dt;
    G.playerTick(p, dt);
    G.weaponTick(p, dt);
    var ents = world.entities;
    for (var i = 0; i < ents.length; i++) { // entities spawned during the loop also tick this frame
      var e = ents[i];
      if (e._remove) continue;
      e.animT = (e.animT || 0) + dt;
      if (e.kind === 'enemy') G.enemyTick(e, dt);
      else if (e.kind === 'projectile') G.projectileTick(e, dt);
      else if (e.kind === 'fx') G.fxTick(e, dt);
    }
    if (SD.game.state === 'playing') G.flowTick(dt);
    G.compact();
  };

  // Register first in game order: after core input snapshot, before engine 'movers' (C2).
  SD.systems = SD.systems || [];
  (function register() {
    for (var i = 0; i < SD.systems.length; i++) if (SD.systems[i].name === 'game') return;
    var sys = { name: 'game', tick: function (dt) { G.tick(dt); } };
    var at = -1;
    for (var j = 0; j < SD.systems.length; j++) if (SD.systems[j].name === 'movers') { at = j; break; }
    if (at < 0) for (var k = 0; k < SD.systems.length; k++) if (/input/.test(SD.systems[k].name)) at = k + 1;
    if (at < 0) SD.systems.push(sys); else SD.systems.splice(at, 0, sys);
  })();
})();
