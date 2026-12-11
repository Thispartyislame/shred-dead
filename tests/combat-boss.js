// The Burning Lefty must be a fight you win by dodging and hitting, with ANY instrument: a non-god bot with good aim
// (sigma 0.03 rad, 0.25 s reaction, turn-rate limit) that sidesteps each telegraphed flame volley beats him in at least
// WINS of SEEDS runs per weapon, starting on the dance floor with 100 stamina, 50 leather and 200 mojo (no refills).
// Real gig level and real engine collision; flow/waves removed so only the boss (and his roadies) fight.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('./combat-harness');
const { check } = H;
const SEEDS = 4, WINS = 3;

function gig() {
  const box = { window: {} }; box.SD = box.window.SD = {}; vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(H.ROOT, 'js/world/levels/gig.js'), 'utf8'), box);
  const L = box.SD.LEVELS.gig; L.flow = []; L.waves = [];
  return L;
}

function mulberry(seed) {
  return function () { let t = (seed += 0x6D2B79F5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Returns { won, t, stamina, hits }.
function fight(weapon, seed, aim, maxSec, noDodge) {
  const s = H.make(gig(), { realEngine: true }), SD = s.SD, G = SD.G, p = s.p;
  SD.rand = mulberry(seed * 977 + 5);
  const br = mulberry(seed * 31 + 7);
  const gauss = () => { let u = 0; while (!u) u = br(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * br()); };
  s.teleport(23.5, 22.5, -Math.PI / 2);
  p.weapons = { [weapon]: true }; p.weapon = weapon; p.mojo = 200; p.leather = 50; s.step(0.3);
  const b = s.spawn('lefty', 23.5, 13.8, Math.PI / 2); G.alertEnemy(b);
  let dodgeT = 0, dodgeSide = 'left', errA = 0, errT = 0, seen = 0, hits = 0;
  // Dodge like a player: when a flame volley leaves his guitar (aimed where you stand), sidestep after a short
  // reaction time towards the side with more room. Gaps between flames are wide enough to stand in.
  const seenFlames = new Set(); let react = -1;
  const room = ang => { for (let k = 1; k <= 6; k++) { const c = SD.collide.cellAt(p.x + Math.cos(ang) * k * 0.5, p.y + Math.sin(ang) * k * 0.5); if (!c || SD.collide.hard(c)) return k; } return 7; };
  const watchFlames = () => {
    let fresh = false;
    for (const e of SD.world.entities) if (e.type === 'enemy_flame' && !seenFlames.has(e.id)) { seenFlames.add(e.id); fresh = true; }
    if (fresh && !noDodge && react < 0 && dodgeT <= 0) react = 0.15;
    if (react >= 0 && (react -= 1 / 60) < 0) {
      const a = Math.atan2(b.y - p.y, b.x - p.x), l = room(a - Math.PI / 2), r = room(a + Math.PI / 2);
      dodgeSide = l > r ? 'left' : r > l ? 'right' : (br() < 0.5 ? 'left' : 'right');
      // step about half a gap sideways (gap = spacing * distance), like a player eyeballing it
      const dist = Math.hypot(b.x - p.x, b.y - p.y), sp = SD.ENEMIES.lefty.attacks.find(a => a.kind === 'flame').spacing;
      dodgeT = G.clamp(sp * dist * 0.5 / 6, 0.12, 0.4);
    }
  };
  const src = {};
  const ph = G.projectileHit;
  G.projectileHit = function (e, t) { if (!e.fromPlayer) src[e.type] = (src[e.type] || 0) + 1; return ph.apply(this, arguments); };
  SD.on('player_hurt', () => hits++);
  let t = 0;
  while (t < maxSec && SD.game.state === 'playing' && !b.dead) {
    const keys = {};
    let tg = null, bd = 1e9;
    for (const e of G.livingEnemies()) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd && SD.collide.los(p.x, p.y, p.z + p.eye, e.x, e.y, e.z + e.height * 0.5)) { bd = d; tg = e; }
    }
    if (tg) {
      seen += 1 / 60;
      errT -= 1 / 60; if (errT <= 0) { errT = 0.4; errA = gauss() * aim; }
      const want = Math.atan2(tg.y - p.y, tg.x - p.x) + errA, diff = G.angDiff(p.angle, want);
      p.angle = G.normAng(p.angle + G.clamp(diff, -8 / 60, 8 / 60));
      p.pitch = G.clamp(Math.atan2(tg.z + tg.height * 0.55 - (p.z + p.eye - 0.12), bd) + errA * 0.5, -0.6, 0.6);
      if (seen > 0.25 && Math.abs(diff) < 0.12) keys[bd < 1.3 ? 'bash' : 'fire'] = true;
      if (bd < (tg === b ? 5 : 2.5)) keys.back = true; else if (bd > 9) keys.forward = true; // keep range on the boss
    } else { seen = 0; const a = Math.atan2(b.y - p.y, b.x - p.x); p.angle = a; keys.forward = true; }
    watchFlames();
    if (dodgeT > 0) { dodgeT -= 1 / 60; keys[dodgeSide] = true; keys.run = true; delete keys.back; delete keys.forward; }
    s.hold(keys); s.step(1 / 60); t += 1 / 60;
  }
  return { src, won: b.dead && !p.dead, t: +t.toFixed(1), stamina: Math.round(p.stamina), leather: Math.round(p.leather), hits, bossHp: Math.round(b.hp), mojo: Math.round(p.mojo) };
}

module.exports = async function () {
  check(fs.existsSync(path.join(H.ROOT, 'js/world/levels/gig.js')) && H.hasRealEngine(), 'needs gig.js and the real engine');
  const report = [], fails = [];
  for (const w of ['old_faithful', 'twang_gun', 'low_end']) {
    const rs = []; for (let seed = 1; seed <= SEEDS; seed++) rs.push(fight(w, seed, 0.03, 120));
    const wins = rs.filter(r => r.won).length;
    report.push(w + ' ' + wins + '/' + SEEDS + ' ' + JSON.stringify(rs));
    if (wins < WINS) fails.push(w + ' won only ' + wins + '/' + SEEDS);
  }
  // dodging must matter: same bot standing its ground gets hit clearly more often
  const hitsOf = nd => [1, 2, 3, 4].map(seed => fight('old_faithful', seed, 0.03, 120, nd).hits).reduce((a, b) => a + b, 0);
  const dodged = hitsOf(false), stood = hitsOf(true);
  report.push('flame hits with dodging ' + dodged + ' vs standing ' + stood);
  if (!(dodged < stood * 0.6)) fails.push('dodging does not help enough: ' + dodged + ' vs ' + stood);
  if (process.env.COMBAT_VERBOSE) console.log('  ' + report.join('\n  '));
  check(!fails.length, 'dodging bot vs boss: ' + fails.join('; ') + '\n  ' + report.join('\n  '));
};
module.exports.fight = fight;
