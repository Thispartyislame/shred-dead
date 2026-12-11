# Next /build: Level 1 vertical slice — "The Gig"

Status: **built 2026-12-11** (see CLAUDE.md "Build history"). Next: a human playtest, then build 2.

## What the user asked for (their words, lightly tidied)

"A goofy guitar-based first-person shooter. Your weapons are different stringed instruments that shoot
special magic powers to damage enemies, or can be used as a melee weapon to bash. Graphics like Rise of
the Triad: better than Doom but not full 3D. The first level is a night club where you're playing on
stage with a band and the room starts to flood with monsters that look like famous guitar players."

## Goal of this build

One complete, playable, good-looking level from title screen to level-end screen. Quality over
quantity: three instruments that feel great beat nine that feel flat.

## Scope

1. **Contracts** (orchestrator, first): level format, entity/thing shape, sprite definition, weapon and
   enemy data tables, event names (shot, hit, kill, smash, pickup, wave, beat, door, boss phase),
   sound cue names. Write them into CLAUDE.md.
2. **dev-engine:** the WebGL2 renderer with variable floor/ceiling heights, doors, one lift, billboard
   sprites with 8 angles, coloured dynamic lights incl. moving disco-ball spots and beat-synced stage
   lights, fog, 640x360 nearest upscale, look up/down; collision, hitscan, swept projectiles, line of
   sight; fixed tick, input with pointer lock, `SD.debug` hooks and `?test=1`.
3. **dev-world:** "The Gig" at The Sticky Floor (stage, dance floor, bar, bathrooms, green room, sound
   booth, coat check, back alley, loading dock; 2-3 secrets; Backstage Pass key), placeholder textures
   and sprites (player instruments' view sprites, 4 enemy types + the boss, band NPCs, pickups, props),
   the packer and the level checker.
4. **dev-combat:** player movement and stats; instruments 1-3 (Old Faithful, Twang Gun, Low End) with
   fire and bash; 4 enemy types (Hair Metal Shredder, Grunge Zombie, Blues Ghoul, Windmill Brute) and
   The Burning Lefty boss; mojo/stamina/leather pickups, the Encore power-up, hype meter; waves through
   the front doors, bathrooms and loading dock; key door; boss on the stage; exit to the tour van.
5. **dev-audio-hud:** synthesized instrument sounds (shots in the song's key), drummer + bar-band song
   with calm/fight/boss intensity, enemy cues with positional audio, mixer + limiter; HUD with the
   view-model instrument; title, pause, options (sensitivity, FOV, volumes), level-end stats.

## Done means

- `node tests/run-all.js` passes: boots with no page errors; renders (screenshot not blank, lights visible);
  collision and determinism; each instrument damages; waves complete; key opens its door; boss dies;
  level ends; level checker passes.
- Screenshots from the stage, dance floor, bar, alley and boss fight look like a lit, readable,
  chunky-pixel 2.5D club, not flat or muddy.
- A scripted run plays the level start to finish.
- CLAUDE.md updated (contracts, what was built, how to replace art).
