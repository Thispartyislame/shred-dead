// Level flow in Node: phases, waves, key/locked door, boss phases and death, escape trigger -> 'done',
// driven by a simple aim-and-fire bot. Uses dev-engine's real collide/world when present (else fakes).
const H = require('./combat-harness');
const { check } = H;

function flowLevel() {
  const lv = JSON.parse(JSON.stringify(H.TEST_LEVEL));
  lv.things.push(
    { type: 'drummer', x: 2.5, y: 1.5 }, { type: 'bassist', x: 4.5, y: 1.5 }, { type: 'amp_stack', x: 5.5, y: 1.5 },
    { type: 'key_pass', x: 11.5, y: 7.5, appear: 'phase:find_pass' },
    { type: 'weapon_low_end', x: 3.5, y: 4.5 }
  );
  lv.waves = [
    { delay: 1, spawns: [{ spawner: 'front', enemy: 'shredder', count: 3, every: 0.5 }] },
    { delay: 2, spawns: [{ spawner: 'front', enemy: 'grunge', count: 2, every: 1 }, { spawner: 'front', enemy: 'windmill', count: 1, every: 0 }, { spawner: 'front', enemy: 'blues', count: 1, every: 0 }] }
  ];
  lv.flow = [
    { phase: 'intro', start: { say: 'Good evening, Sticky Floor!' }, next: { time: 2 } },
    { phase: 'waves', next: { waves_clear: true } },
    { phase: 'find_pass', start: { say: 'Find the Backstage Pass!' }, next: { key: 'pass' } },
    { phase: 'boss', start: { spawn: { enemy: 'lefty', at: 'boss_spot' } }, next: { boss_dead: true } },
    { phase: 'escape', start: { say: 'To the van!' }, next: { trigger: 'exit' } },
    { phase: 'done' }
  ];
  return lv;
}

// Aim at the nearest visible living enemy and fire (bash when close). Returns false when nothing to shoot.
function botTick(s) {
  const p = s.p, SD = s.SD;
  let best = null, bd = 1e9;
  for (const e of SD.G.livingEnemies()) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd && SD.G.los(p.x, p.y, p.z + p.eye, e.x, e.y, e.z + e.height * 0.5)) { bd = d; best = e; }
  }
  if (!best) { s.hold({}); s.step(1 / 60); return false; }
  p.angle = Math.atan2(best.y - p.y, best.x - p.x);
  p.pitch = Math.atan2(best.z + best.height * 0.5 - (p.z + p.eye - 0.12), bd);
  s.hold(bd < 1.3 ? { bash: true } : { fire: true });
  s.step(1 / 60);
  return true;
}
function fightUntil(s, cond, maxSec) {
  for (let i = 0; i < maxSec * 60 && !cond(); i++) {
    if (s.p.mojo < 10) s.p.mojo = 100; // the test is about flow, not ammo economy
    botTick(s);
  }
  s.hold({});
}

const tests = {
  'full flow: intro -> waves -> find_pass -> boss -> escape -> done'(real) {
    const s = H.make(flowLevel(), { realEngine: real }), SD = s.SD, p = s.p;
    SD.game.debug.god(true);
    const npcs = SD.world.entities.filter(e => e.kind === 'npc');
    check(npcs.length === 2 && npcs.every(n => n.anim === 'play'), 'band playing');
    check(SD.world.phase === 'intro' && s.last('say').text.includes('Sticky'), 'intro');
    check(SD.world.entities.some(e => e.kind === 'prop' && e.solid), 'amp stack is solid');
    s.step(2.1);
    check(SD.world.phase === 'waves' && npcs.find(n => n.type === 'bassist').anim === 'hide', 'waves start, bassist hides');
    check(!SD.world.entities.some(e => e.type === 'key_pass'), 'pass waits for its phase');
    fightUntil(s, () => SD.world.phase !== 'waves', 90);
    check(SD.world.phase === 'find_pass', 'waves cleared -> find_pass (phase ' + SD.world.phase + ', alive ' + SD.G.livingEnemies().length + ')');
    const ws = s.events.filter(e => e.name === 'wave_start').map(e => e.data.index + '/' + e.data.total).join(',');
    const wc = s.events.filter(e => e.name === 'wave_clear').map(e => e.data.index).join(',');
    check(ws === '0/2,1/2' && wc === '0,1', 'wave events ' + ws + ' | ' + wc);
    check(SD.game.stats.kills === 7, 'kills 7, got ' + SD.game.stats.kills);
    // get the pass behind the unlocked door
    s.teleport(9.5, 5.5, Math.PI / 2); s.press('use'); s.step(1);
    s.hold({ forward: true }); s.step(0.6); s.hold({});
    s.teleport(11.5, 7.5); s.step(0.2);
    check(p.keys.pass && SD.world.phase === 'boss', 'pass -> boss (phase ' + SD.world.phase + ')');
    const boss = SD.world.entities.find(e => e.type === 'lefty');
    let summoned = 0; const spawnEnemy = SD.G.spawnEnemy;
    SD.G.spawnEnemy = function (t, x, y, a, extra) { if (extra && extra.summoner) summoned++; return spawnEnemy.apply(this, arguments); };
    check(boss && boss.alerted, 'boss spawned at boss_spot and alerted');
    s.teleport(4.5, 3.5, 0);
    SD.game.debug.give('all');
    fightUntil(s, () => boss.dead, 150);
    check(boss.dead, 'boss died, hp ' + boss.hp);
    const bp = s.events.filter(e => e.name === 'boss_phase').map(e => e.data.n).join(',');
    check(bp === '1,2,3', 'boss phases ' + bp);
    check(!SD.G.livingEnemies().some(e => e.summoner), 'roadies poof when the boss dies');
    fightUntil(s, () => SD.G.livingEnemies().length === 0, 30);
    s.step(0.1);
    check(SD.world.phase === 'escape', 'boss dead -> escape');
    // out through the locked door (we have the pass) into the exit trigger
    s.teleport(16.5, 5.5, Math.PI / 2); s.press('use'); s.step(1);
    s.hold({ forward: true }); s.step(1); s.hold({});
    check(SD.game.state === 'end' && SD.world.phase === 'done', 'level ends (state ' + SD.game.state + ', phase ' + SD.world.phase + ')');
    const names = s.events.filter(e => e.name === 'phase').map(e => e.data.name).join(',');
    check(names === 'intro,waves,find_pass,boss,escape,done', 'phase order ' + names);
    const le = s.last('level_end');
    check(le && le.stats.kills >= 8 && le.stats.kills === le.stats.totalKills && le.stats.time > 10, 'level_end stats ' + JSON.stringify(le && le.stats));
    const t = s.SD.world.time; s.step(1); check(s.SD.world.time === t, 'no ticks after end');
  },
  'boss phases at 66% / 33%, summons only from phase 2, dies'(real) {
    const s = H.make(flowLevel(), { realEngine: real }), SD = s.SD, G = SD.G;
    SD.game.debug.god(true);
    const b = s.spawn('lefty', 15.5, 2.5, Math.PI); G.alertEnemy(b);
    s.step(12);
    check(!SD.world.entities.some(e => e.summoner === b.id), 'no summons in phase 1');
    check(s.events.some(e => e.name === 'enemy_windup' && e.data.attack === 'flame'), 'flame waves telegraphed');
    check(SD.world.entities.filter(e => e.type === 'enemy_flame').length > 0 || s.count('player_hurt') === 0, 'flames out');
    G.damageEnemy(b, b.maxHp * 0.35); check(b.phase === 2 && s.last('boss_phase').n === 2, 'phase 2');
    s.step(12); check(SD.world.entities.some(e => e.summoner === b.id), 'summons in phase 2');
    G.damageEnemy(b, b.maxHp * 0.33); check(b.phase === 3 && s.last('boss_phase').n === 3, 'phase 3');
    G.damageEnemy(b, 2000); check(b.dead && s.last('kill').type === 'lefty', 'boss dead');
  },
  'waves with no spawn points or empty spawns still complete'(real) {
    const lv = flowLevel(); lv.waves = [{ delay: 0.5, spawns: [{ spawner: 'nowhere', enemy: 'grunge', count: 2, every: 0 }] }];
    const s = H.make(lv, { realEngine: real }); s.step(3);
    check(s.SD.world.phase === 'find_pass', 'skips to find_pass, phase ' + s.SD.world.phase);
  }
};

module.exports = async function () {
  const modes = H.hasRealEngine() ? [true, false] : [false];
  const fails = [];
  for (const real of modes) for (const name in tests) {
    try { tests[name](real); } catch (e) { fails.push((real ? '[real engine] ' : '[fake engine] ') + name + ': ' + (e && e.stack || e)); }
  }
  if (fails.length) throw new Error(fails.length + ' sub-test(s) failed:\n  ' + fails.join('\n  '));
};
