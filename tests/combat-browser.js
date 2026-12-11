// Browser checks for gameplay on the real level ('gig') once engine/world/ui are integrated:
// weapons damage through the real renderer build, bash/smash, and a scripted run start -> 'done' via SD.debug.
// Screenshots go to $SD_SHOTS or /tmp/shred-combat-shots (outside the repo).
const fs = require('fs');
const path = require('path');
const { open, check } = require('./lib');
const SHOTS = process.env.SD_SHOTS || '/tmp/shred-combat-shots';

async function save(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const url = await page.evaluate(() => SD.debug.shot({ hud: true }));
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
}

module.exports = async function () {
  const g = await open();
  try {
    const { page, errors } = g;
    const info = await page.evaluate(() => ({
      state: SD.game && SD.game.state, hasPlayer: !!(SD.world && SD.world.player), level: SD.world && SD.world.level && SD.world.level.id,
      systems: SD.systems.map(s => s.name)
    }));
    check(info.state === 'playing' && info.hasPlayer && info.level === 'gig', 'game started on gig: ' + JSON.stringify(info));

    // Each weapon damages an enemy placed in front of the player (wherever the level puts us).
    const dmg = await page.evaluate(() => {
      const out = {}, p = SD.world.player;
      SD.debug.god(true); SD.debug.give('all');
      for (const w of ['old_faithful', 'twang_gun', 'low_end']) {
        SD.G.switchWeapon(p, w); SD.debug.step(400);
        // find a free spot 3 units ahead (try a few directions)
        let id = null;
        for (let k = 0; k < 16 && id == null; k++) {
          const a = p.angle + k * Math.PI / 8, x = p.x + Math.cos(a) * 3, y = p.y + Math.sin(a) * 3;
          const c = SD.collide.cellAt(x, y);
          if (!c || c.solid || !SD.collide.los(p.x, p.y, p.z + 0.6, x, y, SD.collide.floorAt(x, y) + 0.5)) continue;
          if (Math.abs(SD.collide.floorAt(x, y) - p.z) > 0.3) continue;
          SD.debug.look(a - p.angle, 0); id = SD.debug.spawn('windmill', x, y, p.angle + Math.PI);
        }
        const e = SD.G.byId(id); e.state = 'pain'; e.stateT = 999;
        p.pitch = Math.atan2(e.z + e.height * 0.5 - (p.z + p.eye - 0.12), 3);
        SD.debug.hold({ fire: true }); SD.debug.step(17); SD.debug.hold({}); SD.debug.step(800);
        out[w] = e.maxHp - e.hp;
        e.hp = 0; SD.G.killEnemy(e, false);
      }
      return out;
    });
    check(dmg.old_faithful >= 20 && dmg.twang_gun >= 7 && dmg.low_end >= 45, 'each instrument damages: ' + JSON.stringify(dmg));
    await save(page, 'combat-after-weapons');

    // Scripted run with the shared bot (tests/combat-gigrun.js): fights, finds the pass, uses the doors, escapes.
    const src = require('./combat-gigrun').botRun.toString();
    const run = await page.evaluate(src => {
      const api = { hold: m => SD.debug.hold(m), step: () => SD.debug.step(1000 / 60), teleport: (x, y, a) => SD.debug.teleport(x, y, a) };
      return (0, eval)('(' + src + ')')(api, 600);
    }, src);
    if (process.env.COMBAT_VERBOSE) console.log('  browser bot run:', JSON.stringify(run));
    check(run.state === 'end' && run.phase === 'done', 'scripted run reaches done: ' + JSON.stringify(run));
    check(run.pass && run.secs < 300, 'found the pass, reasonable time: ' + run.secs + ' s');
    check(run.doors.length > 0 && run.doors.every(d => /:1$/.test(d)), 'opened doors with E: ' + run.doors);
    await save(page, 'combat-level-end');
    check(errors.length === 0, 'page errors: ' + errors.join(' | '));
  } finally { await g.close(); }
};
