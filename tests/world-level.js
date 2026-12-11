// World: every level passes tools/check-level.js (reachability, keys before doors, spawners, secrets, textures).
// Pure Node: loads the level files in a sandbox, no browser.
const { check, loadWorld } = require('../tools/check-level.js');
const { check: ok } = require('./lib.js');
module.exports = async function () {
  const SD = loadWorld();
  ok(SD.LEVELS && SD.LEVELS.gig && SD.LEVELS.test_room, 'gig and test_room levels exist');
  const tex = SD.ASSETS.textures.names;
  for (const id of Object.keys(SD.LEVELS)) {
    const r = check(SD.LEVELS[id], tex);
    ok(!r.errors.length, `${id}: ${r.errors.join('; ')}`);
  }
  const L = SD.LEVELS.gig;
  ok(L.rows.length >= 36 && L.rows[0].length >= 44, 'gig is about 48x40');
  ok(L.things.some(t => t.id === 'boss_spot'), 'boss_spot marker');
  ok(L.things.some(t => t.type === 'key_pass' && t.appear === 'phase:find_pass'), 'pass appears in find_pass');
  ok(['front', 'bathroom', 'dock'].every(s => (L.spawners[s] || []).length), 'front, bathroom and dock spawners');
  ok(L.flow.map(f => f.phase).join(',') === 'intro,waves,find_pass,return,boss,escape,done', 'flow phases in order');
  ok(L.secrets === 3, 'three secrets');
  ok(L.flow.find(f => f.phase === 'return').next.trigger === 'stage' && L.triggers.some(t => t.id === 'stage'), 'return phase waits for the stage trigger');
  ok(L.things.filter(t => t.appear === 'phase:boss').length >= 2, 'boss-fight supplies appear with the boss');
  ok(L.lights.some(l => l.mode === 'disco') && L.lights.some(l => l.mode === 'beat') && L.lights.some(l => l.mode === 'flicker'), 'disco, beat and flicker lights');
};
