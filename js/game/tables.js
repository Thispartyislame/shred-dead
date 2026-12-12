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
  kill: 4, smash: 10,          // base hype per kill (about one Encore per level for a normal player)
  comboWindow: 3,              // seconds to chain the next kill
  comboStep: 0.2, comboMax: 1.6,// each chained kill adds +20% hype, capped at x1.6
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
    // bash: ~40 dps (shot ~57 + splash) but double damage on enemies below 35% hp: the Smash finisher
    bash: { damage: 22, range: 1.3, arc: 1.1, cooldown: 0.55, knockback: 6, finisher: { below: 0.35, mul: 2 } }
  },
  twang_gun: {
    id: 'twang_gun', slot: 2, name: 'Twang Gun', instrument: 'banjo',
    cost: 0.25, cooldown: 0.085,                     // 4 shots per mojo: ~82 dps, 28 damage per mojo
    power: {
      kind: 'bolt', projectile: 'note_pellet', count: 1, speed: 28, damage: 7, radius: 0.1, life: 0.55, // ~15 units
      splash: 0, splashDamage: 0, knockback: 0.6, kick: 0.04, intensity: 0.3,
      spread: 0.008, spreadMax: 0.05, spreadGrow: 0.006, spreadRecover: 0.15, // bloom per shot, recovers per s idle
      light: { color: [0.6, 1.0, 0.4], radius: 1.5, intensity: 0.6 }
    },
    bash: { damage: 18, range: 1.25, arc: 1.1, cooldown: 0.45, knockback: 4, finisher: { below: 0.35, mul: 2 } }
  },
  low_end: {
    id: 'low_end', slot: 3, name: 'Low End', instrument: 'bass',
    cost: 4, cooldown: 0.8,                          // 1v1 ~62 dps; every enemy in the wave takes the full hit
    power: {
      kind: 'wave', projectile: 'bass_wave', count: 1, speed: 11, damage: 50, radius: 0.4, endRadius: 1.5,
      life: 0.87, pierce: true,  // range ~9.5 units: the crowd cannon
      splash: 0, splashDamage: 0, knockback: 5, spread: 0, kick: 0.6, intensity: 1.0,
      light: { color: [0.6, 0.25, 1.0], radius: 3.5, intensity: 1.5 }
    },
    bash: { damage: 30, range: 1.4, arc: 1.2, cooldown: 0.75, knockback: 10, finisher: { below: 0.35, mul: 2 } }
  }
};

// Enemies. attack kinds: burst, melee, homing, charge, scream, flame, summon (see enemies.js).
SD.ENEMIES = {
  shredder: {
    name: 'Hair Metal Shredder', hp: 45, speed: 2.6, radius: 0.28, height: 1.05, mass: 1, // sprite 1.13 incl. hair
    painChance: 0.6, painTime: 0.25, sight: 18, hear: 12, fov: 2.2, keepAway: 3.5,
    attacks: [{ kind: 'burst', min: 1.5, max: 11, windup: 0.45, shots: 3, gap: 0.1, projectile: 'enemy_arpeggio',
      speed: 12, damage: 8, spread: 0.06, radius: 0.1, recover: 0.5, cooldown: [1.2, 2.0],
      light: { color: [1.0, 0.3, 0.8], radius: 1.5, intensity: 0.8 } }],
    deathFx: 'fx_hairspray'
  },
  grunge: {
    name: 'Grunge Zombie', hp: 80, speed: 1.6, radius: 0.3, height: 0.97, mass: 1.3,
    painChance: 0.4, painTime: 0.3, sight: 14, hear: 12, fov: 2.2, keepAway: 0,
    attacks: [
      { kind: 'scream', min: 0, max: 3.5, chance: 0.25, windup: 0.5, stun: 0.4, damage: 0, recover: 0.6, cooldown: [6, 8] },
      { kind: 'melee', min: 0, max: 1.1, windup: 0.35, reach: 1.5, damage: 14, knockback: 3, recover: 0.5, cooldown: [0.8, 1.1] }
    ],
    deathFx: 'fx_picks'
  },
  blues: {
    name: 'Blues Ghoul', hp: 65, speed: 1.2, radius: 0.3, height: 1.0, mass: 1.2,
    painChance: 0.5, painTime: 0.35, sight: 16, hear: 10, fov: 2.0, keepAway: 4,
    attacks: [{ kind: 'homing', min: 2, max: 12, windup: 0.6, projectile: 'enemy_bent_note', speed: 5, turn: 1.3,
      damage: 11, radius: 0.15, life: 4, recover: 0.6, cooldown: [2.8, 3.8],
      light: { color: [0.25, 0.45, 1.0], radius: 2, intensity: 1.0 } }],
    deathFx: 'fx_glitter'
  },
  windmill: {
    name: 'Windmill Brute', hp: 90, speed: 2.0, radius: 0.34, height: 1.02, mass: 2,
    painChance: 0.3, painTime: 0.3, sight: 16, hear: 12, fov: 2.2, keepAway: 0,
    attacks: [
      { kind: 'melee', min: 0, max: 1.2, windup: 0.4, reach: 1.6, damage: 15, knockback: 7, recover: 0.6, cooldown: [1.0, 1.4] },
      { kind: 'charge', min: 3, max: 10, windup: 0.6, speed: 8, time: 1.2, damage: 20, knockback: 9, wallStun: 0.8,
        recover: 0.5, cooldown: [3.5, 5] }
    ],
    deathFx: 'fx_picks'
  },
  lefty: {
    // A dodge-and-hit fight: each flame volley is a fan aimed at you with gaps (spacing * distance) wide enough to
    // sidestep into; one quick strafe after the wind-up dodges it. Phase 3 adds a second volley offset by half a gap.
    name: 'The Burning Lefty', hp: 1100, speed: 2.0, radius: 0.45, height: 1.62, mass: 6, boss: true,
    painChance: 0.3, painTime: 0.25, painCooldown: 5, painNoInterrupt: true, sight: 30, hear: 30, fov: 6.3, keepAway: 4,
    // Arena leash: he only walks on cells connected to his spawn cell through open (non-door) cells with a ceiling at
    // least this high, i.e. the stage, dance floor and bar room of the gig, never the low backstage hall or side rooms.
    arena: { minCeil: 3 },
    phases: [0.66, 0.33],                // hp fractions where phase 2 and 3 start
    phase3: { speedMul: 1.3, cooldownMul: 0.75, waves: 2, extraFlames: 2 },
    attacks: [
      { kind: 'summon', min: 0, max: 30, phase: 2, windup: 1.0, count: [2, 2], types: ['shredder', 'grunge'], maxAlive: 4,
        recover: 0.6, cooldown: [9, 11] },
      { kind: 'flame', min: 0, max: 30, windup: 0.8, count: 3, spacing: 0.5, waves: 1, gap: 0.6, projectile: 'enemy_flame',
        muzzle: 0.68, speed: 6, damage: 13, radius: 0.18, life: 4, recover: 0.6, cooldown: [1.7, 2.2], // muzzle: fraction of height
        light: { color: [1.0, 0.45, 0.1], radius: 2.5, intensity: 1.2 } }
    ],
    deathFx: 'fx_glitter'
  }
};
SD.ENEMY_CFG = {
  maxAttackers: 5,     // attack tokens: at most this many non-boss enemies winding up/attacking at once
  repath: 0.6,         // seconds between path searches when the player is out of sight
  losEvery: 0.2,       // seconds between sight checks per enemy
  separation: 1.0,     // push strength between overlapping enemies
  friction: 14,        // knockback decay (units/s^2)
  deathFxCount: 10,
  painCooldown: 0.8,   // min seconds between pain flinches (per enemy, unless the enemy sets its own)
  attackKey: 0.6       // the 'attack' anim is stretched over the wind-up so this fraction of it lands on the release
};
// Waves: spawn groups of one wave start one after another (not all at once), and at most maxAlive wave enemies
// are on the floor at a time (the rest wait at the doors).
SD.WAVE_CFG = { groupStagger: 2, maxAlive: 12 };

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
  toilet: { radius: 0.2, solid: false }, neon_sign: { radius: 0.2, solid: false }, speaker: { radius: 0.38, solid: true },
  van: { radius: 0.9, solid: true }, crate: { radius: 0.4, solid: true }, trash_can: { radius: 0.28, solid: true },
  coat_rack: { radius: 0.3, solid: true }, mixing_desk: { radius: 0.4, solid: true }
};
SD.NPCS = {
  drummer: { radius: 0.4, anim: 'play' },
  bassist: { radius: 0.3, anim: 'play', hideAnim: 'hide' }
};
// Goofy debris bursts.
SD.FX_CFG = { life: [0.7, 1.4], speed: [1.5, 3.5], up: [1.5, 3.5], gravity: 9, maxFx: 160 };
