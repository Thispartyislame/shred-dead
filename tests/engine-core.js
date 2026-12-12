// Core loop (contract C2): determinism, systems order, interpolation copies, hit-stop, pause, beat clock,
// input actions through SD.debug.hold, pitch clamp, test mode does not advance on its own.
const H = require('./engine-setup.js');
const { check } = H;

// A scripted run: wandering entities using SD.rand + SD.collide.move, doors and the lift cycling, a held action.
async function scriptedRun() {
  const t = await H.openEngine();
  try {
    return await t.page.evaluate(() => {
      const beats = [];
      SD.on('beat', b => beats.push(b.n));
      SD.debug.seed(42);
      for (let i = 0; i < 6; i++) SD.world.entities.push({ id: i + 1, kind: 'enemy', type: 'shredder', x: 2.5 + i, y: 1.5, z: 0, angle: 0, radius: 0.3, height: 1 });
      const order = [];
      SD.systems.push({
        name: 'game',
        tick(dt) {
          if (order.length < 4) order.push(SD.systems.map(s => s.name).join(','));
          for (const e of SD.world.entities) {
            if (SD.rand() < 0.05) e.angle = SD.rand() * Math.PI * 2;
            SD.collide.move(e, Math.cos(e.angle) * 3 * dt, Math.sin(e.angle) * 3 * dt);
          }
          const w = SD.world;
          if (Math.floor(w.time) % 2 === 0) { w.movers.forEach(m => { m.target = m.kind === 'door' ? 1 : 1; }); }
          else w.movers.forEach(m => { m.target = 0; });
          if (SD.input.down('forward')) w.player.x = Math.min(w.player.x + 0.01, 9);
        }
      });
      SD.debug.hold({ forward: true });
      SD.debug.step(10000);
      const s = SD.debug.state();
      s.movers = SD.world.movers.map(m => [m.id, m.open, m.z]);
      s.beats = beats.length; s.lastBeat = beats[beats.length - 1];
      s.order = order[0];
      s.ticks = SD.ticks;
      s.rand = SD.rand();
      return s;
    });
  } finally { await t.close(); }
}

module.exports = async function () {
  const a = await scriptedRun();
  const b = await scriptedRun();
  check(JSON.stringify(a) === JSON.stringify(b), 'two identical runs differ:\n' + JSON.stringify(a).slice(0, 400) + '\n' + JSON.stringify(b).slice(0, 400));
  check(a.ticks === 600, 'step(10000) should run 600 ticks, ran ' + a.ticks);
  check(a.order === 'input,game,movers,beat', 'system order ' + a.order);
  check(a.beats === 21 && a.lastBeat === 20, 'beat clock at 120 bpm over 10 s: ' + a.beats + ' beats, last ' + a.lastBeat);
  check(Math.abs(a.time - 10) < 1e-9, 'world time ' + a.time);
  check(a.entities.length === 6 && a.entities.some(e => Math.abs(e.x - 2.5) > 0.5), 'entities moved');
  check(Math.abs(a.player.x - 7.5) < 1e-6, 'held forward moved the player: ' + a.player.x);

  const t = await H.openEngine();
  try {
    const r = await t.page.evaluate(async () => {
      const out = {};
      // test mode: nothing advances on its own
      const t0 = SD.world.time; await new Promise(res => setTimeout(res, 300)); out.idle = SD.world.time - t0;
      // interpolation copies before each tick
      const e = { id: 1, kind: 'enemy', type: 'shredder', hp: 10, anim: 'idle', x: 3.5, y: 1.5, z: 0, angle: 0.5, radius: 0.3, height: 1 };
      SD.world.entities.push(e);
      SD.systems.push({ name: 'game', tick() { e.x += 0.1; } });
      SD.debug.step(17); out.interp = [e.px, e.x];
      // hit-stop freezes ticks
      SD.hitstop(100); const tb = SD.world.time, xb = e.x;
      SD.debug.step(100); out.hitstop = [SD.world.time - tb, e.x - xb];
      SD.debug.step(100); out.after = SD.world.time - tb > 0;
      // hit-stop also re-saves every entity's previous position (no oscillation with render alpha)
      SD.world.entities.push({ id: 2, kind: 'enemy', x: 5.5, y: 1.5, z: 0, angle: 0, radius: 0.3, height: 1 });
      SD.debug.step(17); SD.hitstop(100); SD.debug.step(34);
      out.hitstopInterp = SD.world.entities.every(en => en.px === en.x && en.py === en.y);
      SD.debug.step(200);
      // systems are sorted only when the list changes
      let nameReads = 0;
      const counted = { tick() {} }; Object.defineProperty(counted, 'name', { get() { nameReads++; return 'counted'; } });
      SD.systems.push(counted); SD.debug.step(17);
      const afterFirst = nameReads; SD.debug.step(170);
      out.sortOnce = afterFirst > 0 && nameReads === afterFirst;
      SD.systems.splice(SD.systems.indexOf(counted), 1);
      // pause: real loop ignores; step() still ticks in test mode
      SD.setPaused(true); const tp = SD.world.time; SD.debug.step(50); out.pausedStep = SD.world.time > tp; SD.setPaused(false);
      // not playing: no ticks
      SD.game.state = 'dead'; const td = SD.world.time; out.deadSteps = SD.debug.step(100); out.deadTime = SD.world.time - td; SD.game.state = 'playing';
      // input: pressed only on the first tick, down while held
      const seen = [];
      SD.systems.push({ name: 'probe', tick() { seen.push([SD.input.down('fire'), SD.input.pressed('fire')]); } });
      SD.debug.hold({ fire: true }); SD.debug.step(50); SD.debug.hold({}); SD.debug.step(17);
      out.fire = seen.slice(-4);
      // look + pitch clamp
      SD.debug.look(0.5, 2); out.pitch = SD.world.player.pitch; out.angle = SD.world.player.angle;
      SD.debug.look(0, -5); out.pitchMin = SD.world.player.pitch;
      // teleport puts the player on the ground
      SD.debug.teleport(4.5, 3.5, 1, 0); out.tele = [SD.world.player.x, SD.world.player.y, SD.world.player.z, SD.world.player.angle];
      // rng
      SD.debug.seed(7); const r1 = [SD.rand(), SD.randInt(10)]; SD.debug.seed(7); const r2 = [SD.rand(), SD.randInt(10)];
      out.rng = JSON.stringify(r1) === JSON.stringify(r2) && r1[0] >= 0 && r1[0] < 1;
      // event bus
      let got = 0; const fn = d => { got += d.v; }; SD.on('x', fn); SD.emit('x', { v: 2 }); SD.off('x', fn); SD.emit('x', { v: 5 }); out.bus = got;
      // settings
      out.settings = [SD.settings.fov, SD.defaultSettings().resScale, SD.settings.keys.forward[0], typeof SD.saveSettings];
      SD.saveSettings();
      // state() shape
      const st = SD.debug.state(); out.stateKeys = Object.keys(st).sort().join(',');
      out.entKeys = Object.keys(st.entities[0]).sort().join(',');
      return out;
    });
    check(r.idle === 0, 'time advanced in test mode without step: ' + r.idle);
    check(Math.abs(r.interp[0] - 3.5) < 1e-9 && Math.abs(r.interp[1] - 3.6) < 1e-9, 'interp copy ' + r.interp);
    check(r.hitstop[0] === 0 && r.hitstop[1] === 0 && r.after, 'hitstop ' + r.hitstop);
    check(r.hitstopInterp, 'hitstop must keep px == x for every entity');
    check(r.sortOnce, 'systems re-sorted every tick');
    check(r.pausedStep, 'step ticks while paused in test mode');
    check(r.deadSteps === 0 && r.deadTime === 0, 'no ticks when not playing');
    check(JSON.stringify(r.fire) === JSON.stringify([[true, true], [true, false], [true, false], [false, false]]), 'input down/pressed ' + JSON.stringify(r.fire));
    const P = 35 * Math.PI / 180;
    check(Math.abs(r.pitch - P) < 1e-9 && Math.abs(r.pitchMin + P) < 1e-9 && r.angle === 0.5, 'pitch clamp ' + r.pitch + ' ' + r.pitchMin);
    check(r.tele[0] === 4.5 && r.tele[2] === 0.5 && r.tele[3] === 1, 'teleport ' + r.tele);
    check(r.rng && r.bus === 2, 'rng / bus');
    check(r.settings[0] === 90 && r.settings[1] === 1 && r.settings[2] === 'KeyW' && r.settings[3] === 'function', 'settings ' + r.settings);
    check(r.stateKeys === 'entities,gameState,phase,player,time', 'state keys ' + r.stateKeys);
    check(r.entKeys === 'anim,hp,id,kind,type,x,y,z', 'entity keys ' + r.entKeys);
    const errs = t.newErrors();
    check(!errs.length, 'page errors: ' + errs.join(' | '));
  } finally { await t.close(); }
};
