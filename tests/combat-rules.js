// Gameplay rules in Node (vm sandbox with fake engine/collide): damage, mojo, weapons, bash/smash, pickups,
// doors, jumping, secrets, switching, hype/Encore, enemy tokens/telegraphs/pathing, determinism.
const H = require('./combat-harness');
const { check, near } = H;
// COMBAT_REAL_ENGINE=1 runs the same rules against dev-engine's real js/engine/collide.js + world.js.
const REAL = !!process.env.COMBAT_REAL_ENGINE;
const make = (lv, o) => H.make(lv, Object.assign({ realEngine: REAL }, o || {}));

function aimAt(s, e) {
  const p = s.p; p.angle = Math.atan2(e.y - p.y, e.x - p.x);
  const d = Math.hypot(e.x - p.x, e.y - p.y); p.pitch = Math.atan2(e.z + e.height * 0.5 - (p.z + p.eye - 0.12), d);
}
function freeze(e) { e.state = 'pain'; e.stateT = 999; } // hold an enemy still for weapon tests

const tests = {
  'leather absorbs 2/3 until gone, then stamina takes it all'() {
    const s = make(), p = s.p, G = s.SD.G;
    p.leather = 50; G.hurtPlayer(30, 10, 3.5);
    near(p.leather, 30, 1e-9, 'leather'); near(p.stamina, 90, 1e-9, 'stamina');
    p.leather = 5; G.hurtPlayer(30);
    near(p.leather, 0, 1e-9, 'leather gone'); near(p.stamina, 65, 1e-9, 'stamina after jacket');
    check(s.count('player_hurt') === 2 && s.last('player_hurt').damage === 30, 'player_hurt events');
    check(s.count('shake') >= 2 && s.count('flash') >= 2, 'hurt sends shake + flash');
  },
  'death: stamina 0 -> state dead, player_dead; restart resets'() {
    const s = make(), G = s.SD.G;
    G.hurtPlayer(500);
    check(s.p.dead && s.SD.game.state === 'dead' && s.count('player_dead') === 1, 'dead');
    s.SD.game.restart();
    check(s.SD.game.state === 'playing' && !s.p.dead && s.p.stamina === 100 && s.p.mojo === 60, 'restart fresh player');
  },
  'god mode blocks damage'() {
    const s = make(); s.SD.game.debug.god(true); s.SD.G.hurtPlayer(50); check(s.p.stamina === 100, 'no damage in god mode');
  },
  'mojo costs and cooldowns per instrument'() {
    const s = make(), p = s.p, W = s.SD.WEAPONS;
    s.SD.game.debug.give('all'); p.mojo = 100;
    const shotsIn = (w, sec) => {
      s.SD.G.switchWeapon(p, w); s.step(0.5); s.clear(); const m0 = p.mojo;
      p.angle = -Math.PI / 2; p.pitch = 0.3; // fire at the wall/ceiling, nothing to hit
      s.hold({ fire: true }); s.step(sec); s.hold({});
      const n = s.count('shot'); near(m0 - p.mojo, n * W[w].cost, 1e-6, w + ' mojo spent');
      return n;
    };
    const a = shotsIn('old_faithful', 1.0); check(a === 3, 'old faithful ~0.35 s cooldown: 3 shots in 1 s, got ' + a);
    const b = shotsIn('twang_gun', 1.0); check(b >= 11 && b <= 13, 'twang gun ~0.085 s: 11-13 shots/s, got ' + b);
    const c = shotsIn('low_end', 1.0); check(c === 2, 'low end ~0.8 s: 2 shots in 1 s, got ' + c);
    check(s.last('shot').instrument === 'bass' && s.last('shot').weapon === 'low_end', 'shot event fields');
    const need = W.low_end.cost; p.mojo = need - 1; s.step(1); s.clear(); s.hold({ fire: true }); s.step(0.5); s.hold({});
    check(s.count('shot') === 0 && p.mojo === need - 1, 'low end needs ' + need + ' mojo');
    check(s.events.some(e => e.name === 'sfx' && e.data.name === 'empty'), 'dry fire click');
  },
  'each instrument damages an enemy'() {
    for (const w of ['old_faithful', 'twang_gun', 'low_end']) {
      const s = make(); s.SD.game.debug.god(true); s.SD.game.debug.give(w); s.step(0.4);
      const e = s.spawn('windmill', 9.5, 3.5); freeze(e);
      aimAt(s, e); s.hold({ fire: true }); s.step(1 / 60); s.hold({}); s.step(1);
      const dmg = s.SD.WEAPONS[w].power.damage;
      check(e.hp <= 90 - dmg + 1e-6, w + ' should hit for >= ' + dmg + ', hp ' + e.hp);
      check(s.events.some(x => x.name === 'hit' && x.data.id === e.id && !x.data.smash), w + ' hit event');
    }
  },
  'old faithful splash hits a neighbour; low end pierces a line'() {
    let s = make(); s.SD.game.debug.god(true);
    const a = s.spawn('windmill', 9.5, 3.5), b = s.spawn('windmill', 9.5, 4.25); freeze(a); freeze(b);
    aimAt(s, a); s.press('fire'); s.step(1);
    check(a.hp === 70, 'direct 20, got ' + a.hp); check(b.hp < 90 && b.hp >= 80, 'splash 5-10, got ' + b.hp);
    s = make(); s.SD.game.debug.god(true); s.SD.game.debug.give('low_end'); s.step(0.4);
    const c = s.spawn('windmill', 6.5, 3.5), d = s.spawn('windmill', 8.0, 3.5); freeze(c); freeze(d);
    s.p.angle = 0; s.p.pitch = 0; s.press('fire'); s.step(1);
    const LD = s.SD.WEAPONS.low_end.power.damage;
    check(c.hp === 90 - LD && d.hp === 90 - LD, 'bass wave pierces both: ' + c.hp + ', ' + d.hp);
    check(c.vx > 0 || c.x > 6.5, 'knockback pushes away');
    check(s.events.some(e => e.name === 'shake' && e.data.amount >= 0.5), 'low end shakes the screen');
  },
  'bash hits in front, costs nothing; a melee kill is a Smash with hit-stop and extra hype'() {
    const s = make(); s.SD.game.debug.god(true);
    const e = s.spawn('windmill', 4.6, 3.5); freeze(e);
    s.p.angle = 0; const m0 = s.p.mojo;
    const B = s.SD.WEAPONS.old_faithful.bash;
    s.press('bash');
    check(e.hp === 90 - B.damage, 'bash damage ' + B.damage + ', hp ' + e.hp); check(s.p.mojo === m0, 'no mojo');
    check(s.last('bash').hit === true && s.last('bash').weapon === 'old_faithful', 'bash event');
    s.press('bash'); check(e.hp === 90 - B.damage, 'bash cooldown');
    const back = () => { e.x = 4.6; e.y = 3.5; e.vx = e.vy = 0; };
    s.step(B.cooldown); back(); e.maxHp = 200; e.hp = 60; s.press('bash');
    check(e.hp === 60 - B.damage * B.finisher.mul, 'finisher: double damage below 35% hp, hp ' + e.hp);
    s.step(B.cooldown); back(); e.hp = 10; s.clear(); s.press('bash');
    check(e.dead && s.last('kill').smash === true, 'smash kill');
    check(s.SD.hitstops.includes(80), 'hitstop 80 ms');
    near(s.p.hype, s.SD.HYPE_CFG.smash, 1e-9, 'smash hype');
    const behind = s.spawn('shredder', 2.4, 3.5); freeze(behind); s.step(0.6); s.press('bash');
    check(behind.hp === behind.maxHp && s.last('bash').hit === false, 'nothing behind you gets bashed');
  },
  'hype: kills +8, combos multiply, full hype starts Encore (invincible, double damage)'() {
    const s = make(), G = s.SD.G;
    const kill = () => { const e = s.spawn('shredder', 10.5, 2.5); G.damageEnemy(e, 999); };
    const HC = s.SD.HYPE_CFG, k1 = HC.kill, k2 = HC.kill * (1 + HC.comboStep);
    kill(); near(s.p.hype, k1, 1e-9, 'first kill'); kill(); near(s.p.hype, k1 + k2, 1e-9, 'combo bonus');
    s.step(HC.comboWindow + 0.1); kill(); near(s.p.hype, 2 * k1 + k2, 1e-9, 'combo expired');
    check(s.SD.game.stats.bestCombo === 2, 'best combo');
    s.p.hype = s.SD.HYPE_CFG.max - s.SD.HYPE_CFG.kill; kill();
    check(s.count('hype_full') === 1 && s.p.hype === 0 && s.p.powerups.encore > 7, 'auto Encore at full hype');
    check(s.events.some(e => e.name === 'powerup' && e.data.type === 'encore' && e.data.on), 'powerup on');
    G.hurtPlayer(50); check(s.p.stamina === 100, 'invincible');
    const e = s.spawn('windmill', 9.5, 3.5); G.damageEnemy(e, 10); check(e.hp === 70, 'double damage');
    s.step(8.1); check(s.events.some(e => e.name === 'powerup' && !e.data.on), 'powerup off');
  },
  'pickups: amounts, caps, keys, weapons, Encore; useless ones stay'() {
    const s = make(), p = s.p;
    const put = t => s.spawn(t, p.x, p.y);
    const n = put('nachos'); s.step(1 / 60); check(!n._remove && p.stamina === 100, 'nachos stay at full stamina');
    p.stamina = 50; s.step(1 / 60); check(n._remove && p.stamina === 70, 'nachos +20');
    put('picks'); s.step(1 / 60); check(p.mojo === 75, 'picks +15');
    put('energy_drink'); s.step(1 / 60); check(p.mojo === 115, 'energy drink +40');
    p.mojo = 190; put('energy_drink'); s.step(1 / 60); check(p.mojo === 200 && s.last('pickup').amount === 10, 'mojo cap 200');
    put('leather_jacket'); put('leather_jacket'); put('leather_jacket'); s.step(1 / 60); check(p.leather === 100, 'leather cap');
    put('key_pass'); s.step(1 / 60); check(p.keys.pass, 'pass');
    put('weapon_low_end'); s.step(1 / 60); check(p.weapons.low_end && p.weapon === 'low_end', 'new weapon switches');
    put('power_encore'); s.step(1 / 60); near(p.powerups.encore, 10 - 1 / 60, 1e-6, 'encore 10 s');
    check(s.last('pickup').type === 'power_encore', 'pickup event');
    const far = s.spawn('picks', p.x + 1.2, p.y); s.step(1 / 60); check(!far._remove, 'out of reach');
  },
  'doors: E opens unlocked doors; locked door needs the Backstage Pass'() {
    const s = make();
    s.teleport(9.5, 5.5, Math.PI / 2); s.press('use');
    check(s.mover(9, 6).target === 1 && s.last('door').open === true, 'unlocked door opens');
    s.step(0.5); s.hold({ forward: true }); s.step(1); s.hold({});
    check(s.p.y > 7, 'walked through the open door, y=' + s.p.y);
    s.teleport(16.5, 5.5, Math.PI / 2); s.clear(); s.press('use');
    check(s.mover(16, 6).target === 0 && s.last('door').locked === true, 'locked');
    check(s.last('say').text === 'Need the Backstage Pass!', 'say');
    check(s.events.some(e => e.name === 'sfx' && e.data.name === 'door_locked'), 'door_locked sfx');
    s.hold({ forward: true }); s.step(0.5); s.hold({}); check(s.p.y < 6, 'locked door blocks');
    s.p.keys.pass = true; s.press('use'); check(s.mover(16, 6).target === 1, 'pass opens it');
    s.teleport(11.5, 3.5, Math.PI / 2); s.clear(); s.press('use'); check(s.count('door') === 0, 'too far to use');
  },
  'jump is a small hop; jump pad launches; lifts toggle with E'() {
    const lv = JSON.parse(JSON.stringify(H.TEST_LEVEL));
    lv.rows[2] = '#..P.T.............#';
    const s = make(lv), p = s.p;
    s.teleport(2.5, 1.5, 0);
    s.press('jump'); let top = 0;
    for (let i = 0; i < 60; i++) { s.step(1 / 60); top = Math.max(top, p.z); }
    check(top > 0.4 && top < 0.8 && p.onGround && p.z === 0, 'hop height ' + top);
    s.teleport(3.5, 2.5, 0); top = 0;
    for (let i = 0; i < 90; i++) { s.step(1 / 60); top = Math.max(top, p.z); }
    check(top > 1.0, 'jump pad launch (capped by the 2.0 ceiling) ' + top);
    s.teleport(5.5, 2.5, 0); s.press('use'); check(s.mover(5, 2).target === 1, 'lift up');
    s.step(1); check(p.z > 0.95, 'ride the lift up z=' + p.z);
  },
  'secret area counts once'() {
    const s = make();
    s.teleport(1.5, 7.5); s.step(1 / 60); s.teleport(2.5, 8.5); s.step(1 / 60);
    check(s.count('secret') === 1 && s.SD.game.stats.secrets === 1 && s.SD.game.stats.totalSecrets === 1, 'one secret');
  },
  'weapon switching: slots, next/prev, quickswap'() {
    const s = make(), p = s.p;
    s.press('weapon2'); check(p.weapon === 'old_faithful', 'not owned');
    p.weapons.twang_gun = p.weapons.low_end = true;
    s.press('weapon3'); check(p.weapon === 'low_end' && s.last('weapon_switch').weapon === 'low_end', 'slot 3');
    s.press('quickswap'); check(p.weapon === 'old_faithful', 'quickswap');
    s.press('next'); check(p.weapon === 'twang_gun', 'next'); s.press('prev'); s.press('prev'); check(p.weapon === 'low_end', 'prev wraps');
    s.clear(); s.hold({ fire: true }); s.step(0.1); check(s.count('shot') === 0, 'raise time blocks firing'); s.hold({});
  },
  'enemies: telegraph, attack tokens (max 3), shots hurt the player'() {
    const s = make(), p = s.p;
    const ens = []; for (let i = 0; i < 6; i++) ens.push(s.spawn('shredder', 12.5 + (i % 3), 1.5 + i * 0.7, Math.PI));
    let maxAtk = 0;
    for (let t = 0; t < 600; t++) {
      s.step(1 / 60); p.stamina = 100;
      maxAtk = Math.max(maxAtk, ens.filter(e => ['windup', 'burst', 'recover'].includes(e.state)).length);
    }
    const MA = s.SD.ENEMY_CFG.maxAttackers;
    check(maxAtk === MA, 'at most ' + MA + ' attack at once (and they do attack), got ' + maxAtk);
    check(s.count('enemy_alert') === 6, 'all alerted');
    const wu = s.events.find(e => e.name === 'enemy_windup'), at = s.events.find(e => e.name === 'enemy_attack' && e.data.id === wu.data.id);
    check(at.t - wu.t >= 0.44, 'windup before attack ' + (at.t - wu.t));
    check(s.count('player_hurt') > 0, 'arpeggio bolts hit');
  },
  'enemies path around corners and through doors to the player'() {
    const s = make(); s.SD.game.debug.god(true);
    const e = s.spawn('grunge', 11.5, 7.5); s.SD.G.alertEnemy(e);
    s.teleport(3.5, 2.5); s.step(15);
    check(Math.hypot(e.x - s.p.x, e.y - s.p.y) < 1.5, 'grunge reached the player: ' + e.x.toFixed(2) + ',' + e.y.toFixed(2));
    check(s.mover(9, 6).target === 1, 'opened the door on the way');
    check(s.events.some(x => x.name === 'enemy_attack' && x.data.id === e.id), 'and attacked');
  },
  'pain interrupts a windup; death leaves a corpse with goofy fx'() {
    const s = make(), G = s.SD.G;
    const e = s.spawn('shredder', 8.5, 3.5, Math.PI); s.step(3);
    let tries = 0; while (e.state !== 'windup' && tries++ < 600) s.step(1 / 60);
    check(e.state === 'windup', 'reached windup');
    let pained = false; for (let i = 0; i < 20 && !pained; i++) { G.damageEnemy(e, 1); pained = e.state === 'pain'; }
    check(pained && e.anim === 'pain' && !G.tokens[e.id], 'pain releases the token');
    G.damageEnemy(e, 999); s.step(0.1);
    check(e.dead && e.anim === 'death' && !e._remove && s.SD.world.entities.some(x => x.kind === 'fx' && x.type === 'fx_hairspray'), 'corpse + hairspray');
    const hp = e.hp; G.damageEnemy(e, 10); check(e.hp === hp, 'corpses take no damage');
  },
  'grunge scream stuns; windmill charge knocks back'() {
    let s = make(), p = s.p;
    const g = s.spawn('grunge', 5.5, 3.5, Math.PI); s.SD.ENEMIES.grunge.attacks[0].chance = 1; g.cds = [0, 9];
    let stunned = false; for (let i = 0; i < 180 && !stunned; i++) { s.step(1 / 60); stunned = p.stun > 0; }
    check(stunned, 'scream stuns');
    s.clear(); s.hold({ forward: true, fire: true }); const x0 = p.x; s.step(0.15); s.hold({});
    check(p.x - x0 < 0.05 && s.count('shot') === 0, 'stunned: no move, no fire');
    s = make(); p = s.p;
    const w = s.spawn('windmill', 9.5, 3.5, Math.PI); w.cds = [9, 0];
    let hit = false; for (let i = 0; i < 240 && !hit; i++) { s.step(1 / 60); hit = s.count('player_hurt') > 0; }
    check(hit && s.last('player_hurt').damage === 20, 'charge hits for 20');
    check(p.vx < -3, 'knocked back, vx ' + p.vx);
  },
  'blues ghoul bent notes home in'() {
    const s = make(), p = s.p;
    const b = s.spawn('blues', 12.5, 1.5, Math.PI);
    for (let i = 0; i < 600 && !s.count('player_hurt'); i++) { s.step(1 / 60); if (p.y < 4.5) p.vy = 2; else p.vy = 0; b.x = 12.5; b.y = 1.5; }
    check(s.count('player_hurt') > 0 && s.last('player_hurt').damage === s.SD.ENEMIES.blues.attacks[0].damage, 'bent note hit a moving player');
  },
  'projectiles break glass'() {
    const lv = JSON.parse(JSON.stringify(H.TEST_LEVEL));
    lv.rows[3] = '#.......G..........#';
    const s = make(lv); s.p.angle = 0; s.press('fire'); s.step(1);
    check(s.cell(8, 3).broken && s.events.some(e => e.name === 'sfx' && e.data.name === 'glass_break'), 'glass broke');
  },
  'solid props and the band stop shots; NPCs cannot be hurt'() {
    const s = make(); s.SD.game.debug.god(true);
    s.spawn('amp_stack', 6.5, 3.5); const e = s.spawn('windmill', 9.5, 3.5); freeze(e);
    s.p.angle = 0; s.p.pitch = 0; s.press('fire'); s.step(1);
    check(e.hp === 90, 'amp stack blocked the bolt, hp ' + e.hp);
    s.hold({ forward: true }); s.step(1); s.hold({});
    check(s.p.x < 6.5 - 0.4 - 0.25 + 0.02, 'amp stack blocks walking, x ' + s.p.x);
    const d = s.spawn('drummer', 3.5, 5.0); s.SD.G.damageEnemy(d, 50); check(d.hp == null && !d.dead, 'drummer unhurt');
  },
  'quit() goes back to the title and drops the world; start() works again'() {
    const s = make(); s.spawn('shredder', 9.5, 3.5);
    s.SD.game.quit();
    check(s.SD.game.state === 'title' && s.SD.world === null, 'title, no world');
    s.SD.G.tick(1 / 60); // a stray tick must not throw
    s.SD.game.start('test');
    check(s.SD.game.state === 'playing' && s.SD.world.player && s.SD.world.entities.length === 0, 'fresh start after quit');
  },
  // Regression (gig bot run stuck in the loading dock): input 'pressed' is edge-triggered, so a held bash
  // used to swing once and never again while the windmill in front stayed at 39 hp.
  'holding bash keeps swinging at the bash cooldown'() {
    const s = make(); s.SD.game.debug.god(true);
    const e = s.spawn('lefty', 4.4, 3.5, Math.PI); freeze(e); // lots of hp
    const B = s.SD.WEAPONS.old_faithful.bash;
    s.p.angle = 0; s.hold({ bash: true }); s.step(2 * B.cooldown + 0.1); s.hold({});
    check(s.count('bash') === 3 && e.hp === e.maxHp - 3 * B.damage, 'held bash: 3 swings, got ' + s.count('bash') + ', hp ' + e.hp);
  },
  'bash in a doorway reaches an enemy standing in the door cell'() {
    const s = make(); s.SD.game.debug.god(true);
    s.mover(9, 6).target = 1; s.step(1);
    s.teleport(9.5, 5.3, Math.PI / 2);
    const e = s.spawn('windmill', 9.5, 6.0, -Math.PI / 2); freeze(e);
    const BD = s.SD.WEAPONS.old_faithful.bash.damage;
    s.press('bash'); check(e.hp === 90 - BD, 'doorway bash, hp ' + e.hp);
    s.teleport(9.2, 7.6, -Math.PI / 2); s.step(0.6); s.press('bash'); check(e.hp === 90 - 2 * BD, 'from the other side, hp ' + e.hp);
  },
  // Regression companion: a crowd jammed in a doorway keeps cycling attacks (no enemy holds a token or sits in
  // windup/recover/burst forever) and the token count never exceeds the limit.
  'crowded doorway: attack states always finish and tokens are released'() {
    const s = make(), p = s.p; s.SD.game.debug.god(true);
    s.mover(9, 6).target = 1; s.step(1); s.teleport(9.5, 7.5, -Math.PI / 2);
    const ens = ['windmill', 'grunge', 'shredder', 'grunge', 'shredder'].map((t, i) => s.spawn(t, 8 + i * 0.7, 4.5, Math.PI / 2));
    ens.forEach(e => s.SD.G.alertEnemy(e));
    const inAtk = {}; let worst = 0, maxTok = 0;
    for (let t = 0; t < 60 * 20; t++) {
      s.step(1 / 60);
      maxTok = Math.max(maxTok, s.SD.G.tokenCount());
      for (const e of ens) {
        const busy = ['windup', 'burst', 'recover', 'charge'].includes(e.state);
        inAtk[e.id] = busy ? (inAtk[e.id] || 0) + 1 / 60 : 0; worst = Math.max(worst, inAtk[e.id]);
        if (s.SD.G.tokens[e.id]) check(busy, 'token held outside an attack by ' + e.type + ' in ' + e.state);
      }
    }
    check(worst < 2.5, 'longest continuous attack state ' + worst.toFixed(2) + ' s');
    check(maxTok <= s.SD.ENEMY_CFG.maxAttackers, 'tokens <= maxAttackers, got ' + maxTok);
    check(s.count('enemy_attack') >= 10, 'they keep attacking: ' + s.count('enemy_attack'));
  },
  // Regression (build 2 review): restarting or quitting during an Encore left the crowd chanting into the next run.
  'restart and quit switch running power-ups off (powerup on:false)'() {
    const s = make();
    s.SD.G.startPowerup('encore', 8); s.clear();
    s.SD.game.restart();
    check(s.events.some(e => e.name === 'powerup' && e.data.type === 'encore' && e.data.on === false), 'off on restart');
    check(!(s.p.powerups.encore > 0), 'fresh run has no Encore');
    s.SD.G.startPowerup('encore', 8); s.clear(); s.SD.game.quit();
    check(s.events.some(e => e.name === 'powerup' && e.data.on === false), 'off on quit');
  },
  'attack anim is stretched over the wind-up: key frame on the release; windmill charge runs the walk cycle'() {
    const s = make(), SD = s.SD;
    SD.SPRITES = { shredder: { anims: { attack: { frames: 6, fps: 16 } } }, windmill: { anims: { attack: { frames: 6, fps: 16 }, walk: { frames: 8, fps: 16 } } } };
    const e = s.spawn('shredder', 8.5, 3.5, Math.PI);
    let atRelease = null, mid = null;
    const dur = 6 / 16, key = SD.ENEMY_CFG.attackKey;
    for (let i = 0; i < 600 && atRelease == null; i++) {
      const was = e.state; s.step(1 / 60);
      if (was === 'windup' && e.state === 'windup' && mid == null && e.stateT < e.atk.windup / 2 + 0.01 && e.stateT > e.atk.windup / 2 - 0.02) mid = e.animT;
      if (was === 'windup' && e.state !== 'windup') atRelease = e.animT;
    }
    check(atRelease != null && Math.abs(atRelease - dur * key) < 0.02, 'key frame at release: animT ' + atRelease + ' vs ' + dur * key);
    check(mid != null && Math.abs(mid - dur * key / 2) < 0.03, 'halfway through the wind-up = halfway to the key frame: ' + mid);
    const w = s.spawn('windmill', 12.5, 3.5, Math.PI); w.cds = [9, 0]; s.SD.G.alertEnemy(w);
    let seenCharge = false, t0 = 0;
    for (let i = 0; i < 300 && !seenCharge; i++) { s.step(1 / 60); if (w.state === 'charge') { seenCharge = true; s.step(1 / 60); t0 = w.animT; } }
    s.step(5 / 60);
    check(seenCharge && w.anim === 'walk' && w.animT - t0 > 5 / 60 * 3, 'charge plays walk, sped up: ' + w.anim + ' ' + (w.animT - t0));
  },
  'boss flames leave the guitar (high) and skim at waist height'() {
    const s = make(); s.SD.game.debug.god(true);
    const b = s.spawn('lefty', 12.5, 3.5, Math.PI); s.SD.G.alertEnemy(b);
    let f = null; for (let i = 0; i < 600 && !f; i++) { s.step(1 / 60); f = s.SD.world.entities.filter(e => e.type === 'enemy_flame').sort((a, c) => Math.abs(a.vy) - Math.abs(c.vy))[0]; }
    check(f && f.zc > b.z + 0.9, 'flame starts at guitar height, z ' + (f && f.zc));
    s.teleport(3.5, 1.6); // step out of its way so it flies on past where we stood
    for (let i = 0; i < 150 && f.vz !== 0 && !f._remove; i++) s.step(1 / 60);
    check(Math.abs(f.zc - (s.p.z + 0.45)) < 0.01 && f.vz === 0, 'then flies level at waist height: ' + f.zc);
  },
  'tuning tables are complete (no field lost to a stray comment)'() {
    const s = make(), E = s.SD.ENEMIES, W = s.SD.WEAPONS, num = v => typeof v === 'number' && isFinite(v);
    const rng = v => num(v) || (Array.isArray(v) && v.length === 2 && v.every(num));
    for (const k in E) {
      for (const f of ['hp', 'speed', 'radius', 'height', 'mass', 'painChance', 'painTime', 'sight', 'hear', 'fov']) check(num(E[k][f]), k + '.' + f + ' missing');
      E[k].attacks.forEach((a, i) => { for (const f of ['min', 'max', 'windup', 'recover']) check(num(a[f]), k + '.attacks[' + i + '].' + f + ' missing'); check(rng(a.cooldown), k + '.attacks[' + i + '].cooldown missing'); });
    }
    for (const k in W) {
      for (const f of ['slot', 'cost', 'cooldown']) check(num(W[k][f]), k + '.' + f);
      for (const f of ['speed', 'damage', 'radius', 'life', 'knockback', 'spread', 'kick', 'intensity']) check(num(W[k].power[f]), k + '.power.' + f + ' missing');
      for (const f of ['damage', 'range', 'arc', 'cooldown', 'knockback']) check(num(W[k].bash[f]), k + '.bash.' + f + ' missing');
    }
  },
  // Regression (build 2 browser run): the boss stood behind the drum kit and every bass wave died on the kit's edge.
  'a widening bass wave rolls past a prop at its edge; a prop dead ahead still stops it'() {
    const s = make(); s.SD.game.debug.god(true); s.SD.game.debug.give('low_end'); s.step(0.4);
    s.spawn('amp_stack', 6.5, 4.4); const e = s.spawn('windmill', 9.5, 3.5); freeze(e);
    s.p.angle = 0; s.p.pitch = 0; s.press('fire'); s.step(1);
    check(e.hp === e.maxHp - s.SD.WEAPONS.low_end.power.damage, 'wave passed the amp at its side, hp ' + e.hp);
    s.spawn('amp_stack', 6.5, 3.5); s.step(1); s.press('fire'); s.step(1);
    check(e.hp === e.maxHp - s.SD.WEAPONS.low_end.power.damage, 'amp dead ahead blocks it, hp ' + e.hp);
  },
  'deterministic: same inputs, same world'() {
    const run = () => {
      const s = make();
      for (let i = 0; i < 4; i++) s.spawn(['shredder', 'grunge', 'blues', 'windmill'][i], 12.5, 1.5 + i);
      s.hold({ fire: true, forward: true }); s.step(2); s.hold({}); s.step(3);
      return JSON.stringify(s.SD.world.entities.map(e => [e.id, e.type, +e.x.toFixed(6), +e.y.toFixed(6), e.hp, e.state])) + s.p.stamina;
    };
    check(run() === run(), 'two identical runs differ');
  }
};

module.exports = async function () {
  const fails = [];
  for (const name in tests) {
    try { tests[name](); } catch (e) { fails.push(name + ': ' + (e && e.stack || e)); }
  }
  if (fails.length) throw new Error(fails.length + ' sub-test(s) failed:\n  ' + fails.join('\n  '));
};
