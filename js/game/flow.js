// Level flow (C3): phases, conditions, actions, triggers, waves, `appear` things, level end (owner: dev-combat).
var SD = window.SD || {};
(function () {
  var G = SD.G = SD.G || {};

  G.flowReset = function () {
    G.flow = { i: -1, phaseT: 0, phaseStart: 0, trig: {}, inside: {} };
    G.waves = { active: false, i: -1, t: 0, queue: [], members: [], done: false, counters: {} };
    G.bossSpawned = false;
  };

  G.thingById = function (id) {
    var t = SD.world.level.things || [];
    for (var i = 0; i < t.length; i++) if (t[i].id === id) return t[i];
    return null;
  };

  G.advancePhase = function () {
    var F = G.flow, flow = SD.world.level.flow || [];
    F.i++;
    if (F.i >= flow.length) { // ran off the end of the flow: treat as 'done'
      SD.world.phase = 'done'; G.emit('phase', { name: 'done' }); G.endLevel(); return;
    }
    var ph = flow[F.i];
    F.phaseT = 0; F.phaseStart = SD.world.time || 0; F.trig = {};
    SD.world.phase = ph.phase;
    G.emit('phase', { name: ph.phase });
    G.spawnAppearing('phase:' + ph.phase);
    if (ph.phase !== 'intro') G.bassistHides();
    if (ph.start) G.doAction(ph.start);
    if (ph.phase === 'waves' || (ph.next && ph.next.waves_clear && !G.waves.active && !G.waves.done)) G.startWaves();
    if (ph.phase === 'done') G.endLevel();
  };

  G.doAction = function (a) {
    if (Array.isArray(a)) { a.forEach(G.doAction); return; }
    if (a.say) G.say(a.say);
    if (a.spawn) {
      var t = G.thingById(a.spawn.at);
      if (t) { var e = G.spawnEnemy(a.spawn.enemy, t.x, t.y, t.angle || 0); if (e) G.alertEnemy(e); }
    }
    if (a.open) {
      var m = null, movers = SD.world.movers || [];
      for (var i = 0; i < movers.length; i++) if (movers[i].id === a.open) m = movers[i];
      if (!m) { var th = G.thingById(a.open); if (th) m = G.moverAt(Math.floor(th.x), Math.floor(th.y)); }
      if (m) { if (m.kind === 'door') G.openDoor(m); else m.target = m.high != null ? m.high : m.target; }
    }
  };

  G.cond = function (c) {
    if (!c) return false;
    var p = SD.world.player, F = G.flow;
    if (c.time != null) return F.phaseT >= c.time;
    if (c.waves_clear) return G.waves.done;
    if (c.key) return !!p.keys[c.key];
    if (c.boss_dead) return G.bossSpawned && !G.livingEnemies().some(function (e) { return SD.ENEMIES[e.type].boss; });
    if (c.trigger) return !!(F.trig[c.trigger] || F.inside[c.trigger]);
    return false;
  };

  G.checkTriggers = function (p) {
    var F = G.flow, cx = Math.floor(p.x), cy = Math.floor(p.y);
    (SD.world.level.triggers || []).forEach(function (t) {
      var x0 = Math.min(t.x0, t.x1), x1 = Math.max(t.x0, t.x1), y0 = Math.min(t.y0, t.y1), y1 = Math.max(t.y0, t.y1);
      var inside = cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
      if (inside && !F.inside[t.id]) F.trig[t.id] = true; // entered during this phase
      F.inside[t.id] = inside;
    });
  };

  G.flowTick = function (dt) {
    var F = G.flow, flow = SD.world.level.flow || [];
    F.phaseT += dt;
    G.checkTriggers(SD.world.player);
    G.wavesTick(dt);
    var guard = 0;
    while (SD.game.state === 'playing' && F.i >= 0 && F.i < flow.length && guard++ < 8 && G.cond(flow[F.i].next)) G.advancePhase();
  };

  // Things that wait for a phase: { appear: 'phase:boss' }.
  G.spawnAppearing = function (tag) {
    (SD.world.level.things || []).forEach(function (t) { if (t.appear === tag) G.spawnThing(t); });
  };

  G.bassistHides = function () {
    SD.world.entities.forEach(function (e) {
      if (e.kind === 'npc' && SD.NPCS[e.type] && SD.NPCS[e.type].hideAnim) G.setAnim(e, SD.NPCS[e.type].hideAnim);
    });
  };

  // ---------- waves ----------
  G.startWaves = function () {
    G.waves.active = true; G.waves.i = -1; G.nextWave();
  };
  G.nextWave = function () {
    var W = G.waves, list = SD.world.level.waves || [];
    W.i++;
    if (W.i >= list.length) { W.active = false; W.done = true; return; }
    var w = list[W.i];
    W.t = -(w.delay || 0); W.queue = []; W.members = [];
    var C = SD.WAVE_CFG || {}, t0 = 0;
    (w.spawns || []).forEach(function (s) { // groups enter one after another, `every` apart within a group
      for (var k = 0; k < (s.count || 1); k++) W.queue.push({ t: t0 + k * (s.every || 0), spawner: s.spawner, enemy: s.enemy });
      t0 += C.groupStagger || 0;
    });
    W.queue.sort(function (a, b) { return a.t - b.t; });
    G.emit('wave_start', { index: W.i, total: list.length });
  };
  G.wavesTick = function (dt) {
    var W = G.waves;
    if (!W.active) return;
    W.t += dt;
    var maxAlive = (SD.WAVE_CFG || {}).maxAlive || 1e9;
    var alive = W.members.filter(function (e) { return !e.dead; }).length;
    while (W.queue.length && W.queue[0].t <= W.t && alive < maxAlive) {
      alive++;
      var q = W.queue.shift(), pts = (SD.world.level.spawners || {})[q.spawner] || [];
      if (!pts.length) continue;
      var n = W.counters[q.spawner] = (W.counters[q.spawner] || 0) + 1, pt = pts[(n - 1) % pts.length];
      var x = pt.x + (SD.rand() - 0.5) * 0.3, y = pt.y + (SD.rand() - 0.5) * 0.3;
      var p = SD.world.player;
      var e = G.spawnEnemy(q.enemy, x, y, Math.atan2(p.y - y, p.x - x), { wave: W.i });
      if (e) { G.alertEnemy(e); W.members.push(e); }
    }
    if (W.t >= 0 && !W.queue.length && W.members.every(function (e) { return e.dead; })) {
      G.emit('wave_clear', { index: W.i });
      G.nextWave();
    }
  };

  G.endLevel = function () {
    if (SD.game.state === 'end') return;
    SD.game.state = 'end';
    var st = SD.game.stats;
    G.emit('level_end', { stats: JSON.parse(JSON.stringify(st)) });
  };
})();
