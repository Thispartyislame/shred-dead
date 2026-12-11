// Shred Dead gameplay tuning. ALL gameplay numbers live in these tables (owner: dev-combat).
// Units: distances in cells (1 cell = 1 unit), speeds in units/s, times in seconds, angles in radians.
var SD = window.SD || {};

// Player movement and stats.
SD.PLAYER_CFG = {
  radius: 0.25, height: 0.875, eye: 0.64,
  walk: 4, run: 7,             // top speeds
  accel: 40,                   // ground acceleration / braking (units/s^2); also bleeds off knockback
  airAccel: 12,                // steering in the air
  gravity: 18, jump: 4.6,      // small hop (~0.6 units high)
  stepDown: 0.4,               // snap down small ledges while walking instead of falling
  maxPitch: 35 * Math.PI / 180,
  stamina: 100, leather: 0, mojo: 60, maxMojo: 200, maxStamina: 100, maxLeather: 100,
  leatherAbsorb: 2 / 3,        // share of each hit the jacket soaks while it lasts
  useRange: 1.2,               // E reach for doors and lifts
  pickupRadius: 0.65,          // generous pickup grab
  switchTime: 0.22,            // weapon raise time after a switch
  bashFireLock: 0.2,           // after a bash, can't fire for this long
  hurtShake: 0.25, hurtFlash: 0.35
};

// Hype meter and combos.
SD.HYPE_CFG = {
  kill: 8, smash: 15,          // base hype per kill
  comboWindow: 3,              // seconds to chain the next kill
  comboStep: 0.25, comboMax: 2,// each chained kill adds +25% hype, capped at x2
  max: 100,
  encoreTime: 8                // full hype auto-starts an Encore this long, then hype resets to 0
};

// Power-ups.
SD.POWERUPS = {
  encore: { time: 10, damageMul: 2, invincible: true }
};

// Instruments. power.kind: 'bolt' (single projectile, optional splash), 'wave' (wide piercing shockwave).
SD.WEAPONS = {
  old_faithful: {
    id: 'old_faithful', slot: 1, name: 'Old Faithful', instrument: 'electric',
    cost: 1, cooldown: 0.35,
    power: {
      kind: 'bolt', projectile: 'bolt_chord', count: 1, speed: 22, damage: 20, radius: 0.12, life: 1.6,
      splash: 1.0, splashDamage: 10, knockback: 2.5, spread: 0, kick: 0.12, intensity: 0.6,
      light: { color: [1.0, 0.55, 0.15], radius: 3, intensity: 1.3 }
    },
    bash: { damage: 32, range: 1.3, arc: 1.1, cooldown: 0.5, knockback: 6 }
  },
  twang_gun: {
    id: 'twang_gun', slot: 2, name: 'Twang Gun', instrument: 'banjo',
    cost: 0.5, cooldown: 0.09,                       // 1 mojo per 2 shots
    power: {
      kind: 'bolt', projectile: 'note_pellet', count: 1, speed: 26, damage: 7, radius: 0.08, life: 1.2,
      splash: 0, splashDamage: 0, knockback: 0.8, spread: 0.045, kick: 0.04, intensity: 0.3,
      light: { color: [0.6, 1.0, 0.4], radius: 1.5, intensity: 0.6 }
    },
    bash: { damage: 25, range: 1.25, arc: 1.1, cooldown: 0.4, knockback: 4 }
  },
  low_end: {
    id: 'low_end', slot: 3, name: 'Low End', instrument: 'bass',
    cost: 5, cooldown: 0.9,
    power: {
      kind: 'wave', projectile: 'bass_wave', count: 1, speed: 10, damage: 45, radius: 0.35, endRadius: 1.3,
      life: 0.8, pierce: true,  // short range (~8 units): a close-quarters cannon
      splash: 0, splashDamage: 0, knockback: 9, spread: 0, kick: 0.6, intensity: 1.0,
      light: { color: [0.6, 0.25, 1.0], radius: 3.5, intensity: 1.5 }
    },
    bash: { damage: 40, range: 1.4, arc: 1.2, cooldown: 0.7, knockback: 10 }
  }
};

// Enemies. attack kinds: burst, melee, homing, charge, scream, flame, summon (see enemies.js).
SD.ENEMIES = {
  shredder: {
    name: 'Hair Metal Shredder', hp: 40, speed: 2.6, radius: 0.28, height: 0.95, mass: 1,
    painChance: 0.6, painTime: 0.25, sight: 18, hear: 12, fov: 2.2, keepAway: 3.5,
    attacks: [{ kind: 'burst', min: 1.5, max: 11, windup: 0.45, shots: 3, gap: 0.1, projectile: 'enemy_arpeggio',
      speed: 12, damage: 6, spread: 0.07, radius: 0.1, recover: 0.5, cooldown: [1.4, 2.4],
      light: { color: [1.0, 0.3, 0.8], radius: 1.5, intensity: 0.8 } }],
    deathFx: 'fx_hairspray'
  },
  grunge: {
    name: 'Grunge Zombie', hp: 70, speed: 1.6, radius: 0.3, height: 0.95, mass: 1.3,
    painChance: 0.4, painTime: 0.3, sight: 14, hear: 12, fov: 2.2, keepAway: 0,
    attacks: [
      { kind: 'scream', min: 0, max: 3.5, chance: 0.25, windup: 0.5, stun: 0.4, damage: 0, recover: 0.6, cooldown: [6, 8] },
      { kind: 'melee', min: 0, max: 1.1, windup: 0.35, reach: 1.5, damage: 12, knockback: 3, recover: 0.5, cooldown: [0.8, 1.1] }
    ],
    deathFx: 'fx_picks'
  },
  blues: {
    name: 'Blues Ghoul', hp: 60, speed: 1.2, radius: 0.3, height: 0.95, mass: 1.2,
    painChance: 0.5, painTime: 0.35, sight: 16, hear: 10, fov: 2.0, keepAway: 4,
    attacks: [{ kind: 'homing', min: 2, max: 12, windup: 0.6, projectile: 'enemy_bent_note', speed: 5, turn: 1.6,
      damage: 14, radius: 0.15, life: 5, recover: 0.6, cooldown: [2.4, 3.4],
      light: { color: [0.25, 0.45, 1.0], radius: 2, intensity: 1.0 } }],
    deathFx: 'fx_glitter'
  },
  windmill: {
    name: 'Windmill Brute', hp: 90, speed: 2.0, radius: 0.34, height: 1.0, mass: 2,
    painChance: 0.3, painTime: 0.3, sight: 16, hear: 12, fov: 2.2, keepAway: 0,
    attacks: [
      { kind: 'melee', min: 0, max: 1.2, windup: 0.4, reach: 1.6, damage: 15, knockback: 7, recover: 0.6, cooldown: [1.0, 1.4] },
      { kind: 'charge', min: 3, max: 10, windup: 0.6, speed: 8, time: 1.2, damage: 20, knockback: 9, wallStun: 0.8,
        recover: 0.5, cooldown: [3.5, 5] }
    ],
    deathFx: 'fx_picks'
  },
  lefty: {
    name: 'The Burning Lefty', hp: 1200, speed: 2.0, radius: 0.45, height: 1.3, mass: 6, boss: true,
    painChance: 0.08, painTime: 0.25, sight: 30, hear: 30, fov: 6.3, keepAway: 4,
    phases: [0.66, 0.33],                // hp fractions where phase 2 and 3 start
    phase3: { speedMul: 1.4, cooldownMul: 0.6, waves: 2 },
    attacks: [
      { kind: 'summon', min: 0, max: 30, phase: 2, windup: 1.0, count: [2, 3], types: ['shredder', 'grunge'], maxAlive: 6,
        recover: 0.6, cooldown: [8, 10] },
      { kind: 'flame', min: 0, max: 30, windup: 0.7, count: 5, fan: 0.6, waves: 1, gap: 0.35, projectile: 'enemy_flame',
        speed: 7, damage: 12, radius: 0.2, life: 3, recover: 0.6, cooldown: [2.0, 2.6],
        light: { color: [1.0, 0.45, 0.1], radius: 2.5, intensity: 1.2 } }
    ],
    deathFx: 'fx_glitter'
  }
};
SD.ENEMY_CFG = {
  maxAttackers: 3,     // attack tokens: at most this many non-boss enemies winding up/attacking at once
  repath: 0.6,         // seconds between path searches when the player is out of sight
  losEvery: 0.2,       // seconds between sight checks per enemy
  separation: 1.0,     // push strength between overlapping enemies
  friction: 14,        // knockback decay (units/s^2)
  deathFxCount: 10
};

// Pickups (C6 amounts).
SD.PICKUPS = {
  nachos: { stat: 'stamina', amount: 20 },
  energy_drink: { stat: 'mojo', amount: 40 },
  picks: { stat: 'mojo', amount: 15 },
  leather_jacket: { stat: 'leather', amount: 50 },
  key_pass: { key: 'pass', amount: 1, say: 'Got the Backstage Pass!' },
  power_encore: { power: 'encore', amount: 1 },
  weapon_twang_gun: { weapon: 'twang_gun', mojo: 20, amount: 1, say: 'Twang Gun! Pick it, pick it good.' },
  weapon_low_end: { weapon: 'low_end', mojo: 20, amount: 1, say: 'Low End! Feel it in your chest.' }
};

// Props: radius and whether they block movement (entity collision on top of SD.collide.move).
SD.PROPS = {
  amp_stack: { radius: 0.4, solid: true }, drum_kit: { radius: 0.55, solid: true }, mic_stand: { radius: 0.12, solid: false },
  bar_stool: { radius: 0.2, solid: true }, table: { radius: 0.42, solid: true }, disco_ball: { radius: 0.3, solid: false },
  toilet: { radius: 0.28, solid: true }, neon_sign: { radius: 0.2, solid: false }, speaker: { radius: 0.38, solid: true },
  van: { radius: 0.9, solid: true }, crate: { radius: 0.4, solid: true }, trash_can: { radius: 0.28, solid: true }
};
SD.NPCS = {
  drummer: { radius: 0.4, anim: 'play' },
  bassist: { radius: 0.3, anim: 'play', hideAnim: 'hide' }
};
// Goofy debris bursts.
SD.FX_CFG = { life: [0.7, 1.4], speed: [1.5, 3.5], up: [1.5, 3.5], gravity: 9, maxFx: 160 };
