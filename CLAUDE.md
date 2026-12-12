# Shred Dead — handoff notes

A goofy first-person shooter where every weapon is a stringed instrument. Each one fires its own
magic power (alt-fire swings it as a melee weapon to bash). Personal project, never sold: free, no
accounts, no ads, no online anything. Steve (the owner) also draws pixel art himself, so every art
file must be easy for him to replace by hand (see "Art").

## The look: "better than Doom, not full 3D", now HD and realistic (from build 2)
Steve's direction (2026-12-11): bring in the Parole or Perish art bible: **funny content, serious rendering.**
Still a 2.5D browser game (grid levels, billboard sprites, WebGL2, runs from `file://`), but no longer pixel art.
- Levels are built from a **2D tile grid** turned into geometry (per-cell floor/ceiling heights, doors, lifts).
- Enemies, NPCs, pickups, props and projectiles are **pre-rendered 3D sprites** (the Diablo II method at modern
  fidelity): realistic proportions (about 7.5 heads), PBR materials, film lighting; 8 angles for characters
  (5 drawn + 3 mirrored), 1 for everything else.
- Real perspective, look up/down about ±35°.
- **HD**: internal resolution 1280x720 by default (options up to the window's native size), smooth filtering with
  mipmaps (no nearest-neighbour, no palette crush, no outlines).
- **Coloured dynamic lights** in HDR with normal + roughness maps, AgX-style tone mapping, a little bloom on neon,
  stage lights and magic. Cinematic, low-key, never pure black (deepest shadows ~#0d0b0a).
- ROTT-style fun stays: jump pads, lifts, breakable glass, secrets, goofy gibs (picks, strings, hairspray, glitter).

### Art bible (adapted from Parole or Perish)
1. **Funny content, serious rendering.** The parodies, props and signage are absurd; the rendering is played
   completely straight: real anatomy and cloth, PBR skin (subsurface ~0.1-0.2), metal with edge wear, fabric
   normals, grime and AO. The joke is in the content, never in cartoon proportions.
2. **Grimy club, glossy rock-show layer.** Environments are desaturated and grimy (black brick, sticky floors,
   gaffer tape, worn wood); the saturated colours belong to the show layer: neon signs, stage wash, LED, magic
   powers, pickups and the HUD (hot pink #ff2e88, cyan #20e0ff, gold #ffd400, purple #b44cff).
3. **Readability first.** Silhouette test: an enemy filled flat black at game size must still read (type and
   facing). Value rule: characters are 1-2 value steps lighter than the floor they stand on, or carry a lit rim.
4. **Lighting in renders:** warm key light from the upper left, weak cool fill from the right, AgX view transform.
   In game the engine's lights take over through the normal maps; colour maps are albedo (lighting not baked in,
   apart from ambient occlusion).
5. **Licensing:** everything our own work or CC0 (Poly Haven, ambientCG, MPFB2 humans) and noted in
   `art/CREDITS.md`. No brand names, logos or model look-alikes; parody types, never real people.

## Tone
Goofy, loud and affectionate toward guitar culture. Enemies are monster parodies of famous
guitar-player types (see the roster in "Game design"). Jokes in names, pickups and death
animations; no real gore.

### Music direction (Steve, 2026-12-11)
All music is heavy and metal: down-tuned, distorted rhythm guitars, double-kick drums, and **brutal breakdowns**
(half-time, palm-muted chugs with big gaps, cymbal chokes) at the big moments: wave starts, boss phases, full hype.
Still synthesized and original; player shots still land in key with what the band is playing.
Built (build 2): **Drop C** tuning for all guitar/bass parts (guitar C2 G2 C3 F3 A3 D4, bass C1 G1 C2 F2), every part
humanly playable. `js/audio/songs.js` is the single source of truth for synth and tabs; `SD.audio.breakdown(bars)`,
`SD.audio.swapSong(song, fadeSeconds)` (crossfade; `null` returns to the level song; for Djent Mode).
**Tabs:** `node audio/export-tabs.js` writes `audio/tabs/<song>.txt` (ASCII guitar/bass/drums) and
`audio/tabs/<song>.musicxml` (TAB staves, opens in MuseScore/Guitar Pro); a test fails if they're stale.

## Stack and hard rules
- Plain classic scripts, global namespace `SD`, **no modules, no bundler, no framework, no CDN**.
  `index.html` must run by double-clicking it (`file://`).
- Rendering is hand-written **WebGL2** (`js/engine/`). No Three.js or other engines.
- Chrome blocks WebGL textures from `file://` images. So all art and sound files are packed into
  `js/gen/assets.js` as data URLs by `node tools/pack-assets.js`. The generated file is committed,
  so the game works without running anything. Never `fetch()` or `<img src="art/...">` at runtime.
- Sound is Web Audio. Instrument sounds are synthesized (plucked string, Karplus-Strong, with a
  body/amp model per instrument). Recorded `.wav` files may be added to `audio/` and packed too.
- Deterministic simulation: fixed 60 Hz game tick and a seeded RNG (`SD.rand`). Rendering
  interpolates between ticks. Tests rely on this.
- Original code only. No assets ripped from other games.
- **PC and mobile, always together** (Steve, 2026-12-11; the game is a NAMM promo opened from a QR code): every
  feature ships working with keyboard + mouse AND touch on phones/tablets in landscape, in the same build. No
  "mobile later". Every area tests both (see C10 and Testing).
- **PC quality is never reduced for mobile** (Steve, 2026-12-11). The mobile version is a separate app: its own
  entry page (`mobile.html`), its own asset pack and settings. Mobile limits (memory, light counts, resolution,
  effects, frame counts) apply only there. If a feature can't fit on phones at PC quality, mobile gets its own
  cut-down version of that feature; the PC version stays as designed.

## Architecture (planned; builders keep this up to date)
```
index.html            canvas + script tags in load order
css/game.css
js/core.js            SD namespace, tick loop, seeded RNG, input (pointer lock, keys, mouse), settings
js/engine/            WebGL2 renderer: grid -> meshes, texture atlas, sprites, lights, fog, post (scale/palette)
js/engine/collide.js  player/enemy vs grid collision, line-of-sight, hitscan, projectile sweeps
js/game/              player, weapons, projectiles, enemies + AI, pickups, damage, hype meter, waves, triggers
js/world/levels/      one file per level: grid, heights, textures, lights, things, scripts (SD.LEVELS)
js/world/sprites.js   sprite/animation definitions (frames, angles, timing) -> atlas regions
js/gen/assets.js      GENERATED by tools/pack-assets.js; never edit by hand
js/audio/             synth instruments, sound effects, music/band engine, mixer
js/ui/                HUD, title/pause/options menus, level-end screen, subtitles/toasts
art/                  PNG source art (textures 64x64, sprites see "Art"), one folder per kind
audio/                optional recorded samples
tools/                pack-assets.js, placeholder-art generators, level-check tools
tests/                Playwright browser tests (see tests/README.md)
```
Test hooks: `SD.debug` exposes `step(ms)` (advance the fixed tick with the loop stopped),
`seed(n)`, `teleport(x, y, angle)`, `give(weapon)`, `god(on)`, `spawn(type, x, y)`, `state()`
(player, enemies, projectiles as plain JSON) and `shot()` (current frame as data URL). `?test=1`
in the URL skips the title screen, seeds the RNG with 1 and starts with the loop paused.

## Game design

### Classes and skill tree (Steve's design input, 2026-12-11; not built yet)
You choose a build (class) at the start of a campaign; each class has its own skill tree.
- **Guitar Caster**: fights with guitar magic powers (the current instrument powers are its core).
- **Instrument Brawler**: melee; beats enemies with instruments (the bash/Smash system grown into a full kit).
- **Singer**: a second caster; shouts lyrics that do damage (original goofy lines only, never real song lyrics).
- **Bass Player (secret)**: unlocked only by beating the game on its hardest difficulty with a normal class. Kills
  everything in one hit, bosses included (a joke reward class).
Decided with Steve:
- **Shared pickups, class skills**: every class finds the same instruments; the class decides how well you use them
  (damage, cost, bash) and adds its own special skills (e.g. the Singer's shouts are class abilities, not pickups).
- **Story between levels as pixel-art comic panels** (pages shown between levels).
- **Three difficulties**: Easy / Normal / Hard. Beating Hard with a normal class unlocks the Bass Player.
- **Skill points from level-ups**: kills and style (combos, Smashes, hype) give XP; each level-up gives points.
Campaign plan (5 levels, ~1 hour, story, pedal grenades, satire layer, build order): **`design/campaign.md`**.
Still to design: the trees' contents per class, XP curve, save format.


### Controls
WASD move, mouse look, Shift run, Space jump (small hop), E use, left click fire power, right click
(or V) melee bash, 1–9 / wheel switch instrument, Q quick-swap to last, Esc pause. All rebindable.

### Player
Health is **Stamina**; armour is **Leather** (jacket pickups). Ammo is **Mojo**, shared by every
instrument at different costs; picks, strings and energy drinks restore it. Melee costs nothing.
**Hype** meter: kills, combos, melee finishers and style raise it. A full meter lets you trigger an
**Encore** (short power-up). The crowd/band react to hype.

### Instruments (weapon slots; tune numbers in play)
1. **Old Faithful** (battered electric, starter): power-chord bolts, medium speed, small splash.
2. **Twang Gun** (banjo): rapid plucked-note pellets; machine gun.
3. **Low End** (bass): slow sub-bass shockwave cone, heavy knockback, shakes the screen.
4. **Tiny Terror** (ukulele): weak bouncing notes. Its melee is a fast flurry.
5. **Campfire** (12-string acoustic): short-range ember stream (flamethrower).
6. **The Bow** (cello): bow lance, a piercing beam that goes through enemies.
7. **Heaven's Harp** (harp): chain lightning between nearby enemies.
8. **The V** (pointy flying-V electric): homing "screaming solo" missiles.
9. **Twin Neck** (double-neck): two powers at once (alternating barrels), the late-game big gun.
Melee bash on every instrument; a melee kill is a **Smash** (instrument spins, sparks, extra hype).
Every shot is a **note in the key of the level's song**, so firing plays along with the band.

### Power-ups (ROTT-style goofy modes, each lasts a short time)
**Encore** (invincible, every power doubled, crowd chants), **Hair Metal Mode** (giant hair, every shot
is a screaming solo), **Unplugged** (silent stealth, enemies lose track), **Feedback** (shots ricochet), **Djent Mode** (Steve's idea: you
pull out a glossy white eight-string extended-range guitar with two black humbuckers for 15 s; every shot becomes a low palm-muted chug
doing extra damage (about double), with a floor-shaking hit; own body and headstock design, no brand names; its own super heavy djent track plays
for the 15 s and fades out when it ends, see `design/campaign.md`).

### Enemy roster (monster parodies of guitar-player types, with goofy invented names)
- **Hair Metal Shredder** (grunt): spandex and hairspray; fires fast arpeggio bolts.
- **Grunge Zombie**: flannel, shambling; melee, screams feedback (stuns briefly).
- **Blues Ghoul**: slow, sad; fires slow homing "bent notes".
- **Windmill Brute**: arms spin like windmills; charges, knockback melee.
- **Top Hat Phantom**: curly hair, top hat, sunglasses; teleports between shadows, fires solos.
- **Neoclassical Wizard** (mini-boss): cape, scalloped neck; bullet-hell sweeps of notes.
- **Surf Ghoul**: reverb-drenched; projectiles echo (each shot repeats twice).
- **The Burning Lefty** (level 1 boss): plays upside-down and left-handed, sets his guitar on
  fire; flame waves and summons smaller monsters.
**Next enemy batch (design, not built yet): extreme guitar-culture archetypes taken to the next level.**
Rule: parody the *type* (technique, gear, scene clichés), never a real, identifiable player; no lookalikes, no
names bent from real names.
- **Count Arpeggio** (mini-boss, replaces the Neoclassical Wizard): towering caped sweep-picker on a marble
  pedestal; fires spiralling arpeggio bullet-hell, summons a harpsichord choir; his cape is made of sheet music.
- **Captain Pinch Harmonic**: hard-rock brute whose every attack ends in an ear-splitting squeal; squeals stun.
- **The Djentleman**: tiny vest, eight-string guitar longer than he is; floor-shaking palm-muted chugs in odd meters
  (ground shockwaves you jump over).
- **Lord Wahrlock**: thrash demon with a giant wah pedal for a foot; shots wobble and change speed with his rocking.
- **Sir Licks-a-Lot**: smooth crooner in a silk shirt; slow sweet licks make you "swoon" (brief slow-down, pink haze).
- **Tone Snob**: boutique-blues purist; throws pedals at you, sneers at your amp, heals near his vintage amp.
- **The Faceless Virtuoso**: masked mystery shredder; glitches, teleports mid-solo, leaves decoy afterimages.
- **Funk Machine**: tight-groove rhythm player; perfectly timed sixteenth-note bursts that lock to the band's beat.
- **Doom Drone Monk**: hooded, robed, amp-wall altar; one note held forever, a slowly growing sludge field.
- **The Blues Lawyer** (boss): a weekend-warrior attorney in a three-piece suit and loosened tie, playing a
  pristine $40,000 vintage-reissue guitar he can barely play, through a boutique amp still wearing its price tag.
  Fights in a wood-panelled boardroom / blues-jam bar. Attacks: endless 12-bar solos of the same five notes (slow,
  unavoidable note streams that only hurt if you stand still), hurls subpoenas and cease-and-desist letters (homing
  paper), files "objections" that freeze your weapon for a few seconds, and summons associate lawyers in matching
  suits. Phase 2: he pulls out the gear receipts (a storm of paper and pedal boxes). Phase 3: "one more song" -
  he refuses to leave the stage and the house lights flash. Death: buries himself in billable hours; drops a
  "settlement" of mojo.
- **Gear Acquisition Syndrome** (boss): a heap of every pedal, amp and guitar ever bought, cables for limbs; spawns
  pedal minions, each phase plugs in a new effect (fuzz cloud, delay echoes, octave-down quakes).
Each has walk, attack, pain and a goofy death (explodes into picks, deflates, melts into a puddle
of hairspray).

### Level 1: "The Gig" (nightclub)
You are on stage with your band at a grimy club (**The Sticky Floor**) when monsters flood in.
Layout: stage with drum riser and amp stacks, dance floor with disco ball, bar, bathrooms, green room,
sound booth, coat check, back alley, loading dock. Waves pour in through the front doors, the bathrooms and the
loading dock. The drummer keeps playing (his beat is the music; he can't be hurt); the bassist hides
behind the amps. Survive the waves, find the **Backstage Pass** (key), fight the boss on the stage, then
escape through the loading dock to the tour van. Two or three secrets (behind the bar mirror, inside a
bathroom stall, above the stage on the lighting rig).

## Art
- Textures: 256×256 PNG (one per unit) from build 2, `art/textures/<name>.png` + optional `_n.png` (normal) and `_r.png` (roughness); 64×64 still accepted (upscaled).
- Characters: `art/sprites/<thing>/<state>_<angle>_<frame>.png`, angles 0–7 (0 = facing the
  player; **angle 2 = the thing faces screen-left, so you see its left side**; 4 = back; 5–7 may be
  omitted and are mirrored from 3–1), frames from 0. Frame size
  is free (e.g. 64×96); the bottom centre is the feet. Transparent background.
- First-person instruments (build 2): `art/view/<weapon>/<state>_<n>.png` + `_n.png` + `frames.json` (screen
  position per frame), rendered from `art/blender/vm_<weapon>.blend` by `blender/viewmodels/`; see `art/view/README.md`.
  Their generated-file hashes live in `art/.placeholders-view.json`.
- Full file list, sizes and frame counts: `art/README.md`. Commands: `node tools/gen-art.js` (regenerates
  placeholders, never overwrites a file Steve changed; delete a PNG to get its placeholder back),
  `node tools/pack-assets.js` (after any art change), `node tools/check-level.js` (level sanity).
- Placeholder art is generated by scripts in `tools/` (procedural pixel art, readable shapes and
  palette). When Steve draws a file with the same name it simply replaces the placeholder. After
  any art change run `node tools/pack-assets.js`.

### Blender pipeline (from build 2)
- Source models live in `art/blender/<name>.blend` (characters, props, view models). They are first built by
  Python scripts in `blender/` (so they can be regenerated), but the `.blend` is the source of truth once it exists:
  Steve can open it, sculpt, repaint, re-pose, and re-render. Scripts never overwrite a `.blend` Steve changed
  (same protection as PNGs, `art/.placeholders.json` records generated hashes).
- Rendering: `python3 blender/render.py <name|all>` (with the `bpy` module: `pip install bpy`), or on a desktop
  `blender -b art/blender/<name>.blend --python blender/render.py -- <name>`. Every script accepts both.
- Sprites are rendered at eye level (camera height = player eye, horizontal), angles 0-4 per the Art convention,
  with Cycles (CPU, denoised), then downscaled with a good filter (no palette, no outline). Each frame writes colour
  (albedo x AO, straight alpha with soft anti-aliased edges), `<name>_n.png` (camera-space normal) and
  `<name>_r.png` (roughness, greyscale; optional). Realistic per the art bible.
- **Steve's own models:** any `art/blender/<name>.blend` with an armature whose actions are named after the C6 anims
  (`idle walk attack pain death`, `play`, `hide`), origin at the feet, renders with the same script; it replaces the
  procedural one (MPFB2 humans + Mixamo animations recommended; see `blender/README.md`).
- Density (default, tune to the memory budget): characters 136 px per unit (160 did not fit the PC budget), props 128, pickups/fx 128; textures
  256 px per unit (`textures.size` 256). Animation frames: idle 6-8, walk 8-12, attack 6-10, pain 3-4, death 10-16.
- **Memory budget** (browser, integrated GPUs): all atlases resident for one level within ~384 MB of GPU memory
  (colour + normal + roughness), and `js/gen/assets.js` (or per-level packs) within ~60 MB on disk using WebP.
  The packer reports both; cut frames before resolution when over.
- Hand-drawn PNGs without a `_n.png` still work (lit as flat, facing the camera).

## Roadmap
1. DONE (build 1, 2026-12-11): Level 1 "The Gig" vertical slice (see "Build history").
2. DONE pending Steve's playtest (build 2): Blender art pipeline, then (mid-build, Steve's call) the move to HD realistic rendering
   from the Parole or Perish art bible: HDR lighting, AgX, bloom, PBR (normal + roughness), 1280x720, smooth
   filtering, realistic pre-rendered characters (see `.claude/next-build.md`).
3. Steve's plan: **multi-level game with a story mode, classes and skill trees** (see "Classes and skill tree"). Levels 2+ (ideas: record store, music
   festival, guitar factory, hell's own arena tour), a story that strings the levels together (cutscene/comic panels
   between levels, the band on tour), a skill tree spending points earned in play (e.g. per instrument, stamina/
   mojo/hype, Encore upgrades), saved progress. Needs its own design pass with Steve before building:
   new contracts for campaign/progression, save data, skill definitions and their hooks into combat tables.
4. Options (mouse sensitivity, FOV, resolution scale, volume) are done; still to do: difficulty levels.
5. Hosting (after development): free static hosting from this public repo with GitHub Pages, plus a QR code that
   opens the URL. Before that: decide phone support (touch controls: twin-stick move/look, fire/bash/jump buttons,
   pointer lock not needed; check frame rate on phone GPUs at resScale 0.5) or make the QR page say "play on a
   computer"; keep the first download small (per-level asset packs, compressed WebP, a loading screen with progress).
6. Known follow-ups: multi-page sprite atlases (budget is 64% used; drawing angles 5-7 for every character won't fit
   one 2048 page), human playtest of balance (bots say the waves may now be on the easy side; knobs: boss flame
   cooldown/hp, `SD.WAVE_CFG.maxAlive`), the pocket between drummer and drum kit can trap pathing.

## Build history
**Build 1: The Gig.** Four builders in parallel against the contracts, then a four-reviewer round and fixes.
- Engine: WebGL2 2.5D renderer (texture array, 4-5 draw calls), per-cell light masks with 4-bit path-distance
  strength per light (no leaks through walls/open doors), 32-light cap ranked by contribution with hysteresis and
  fades, disco/beat/strobe lights, closed doors lit from their own side, flush secret doors, hitstop-safe interpolation.
  Collision: sub-stepped move/sweep (no tunnelling), door and glass panels hit where drawn.
- World: art generated by `tools/gen-art.js` from a 3D "paper doll" (consistent 8 angles); Steve's edited PNGs are
  protected via `art/.placeholders.json`. Packer crops sprite frames (top and sides, symmetric; never bottom row or
  centred fx) to fit 2048. `tools/check-level.js` checks reachability, keys, secrets and every visible face's texture.
  Gig flow: intro -> waves (5) -> find_pass -> return (trigger `stage`) -> boss -> escape -> done.
- Combat: tuning only in `js/game/tables.js`. Roles: Old Faithful all-rounder, Twang Gun sustained DPS (4 shots/mojo,
  spread grows), Low End crowd wave (hits all in its path). Bash x2 below 35% hp = Smash finisher. Pain cooldown stops
  stun-locks. Boss leashed to a high-ceiling arena (stage/dance floor/bar); flame fans have dodgeable gaps.
  Waves: groups 3 s apart, max 7 alive. Full hype auto-starts an 8 s Encore.
- Audio/HUD: per-instrument loudness (`SD.audio.LOUD`), band ducks under shots, shots use the chord the band is
  sounding, band clock follows world time smoothly through hitstop, crowd follows hype. HUD bar 40 px with 2x/3x
  pixel font, one toast line at a time, objective pointer (PASS/STAGE/VAN), integer upscale when it fills >=85%
  (`js/ui/layout.js`). Death/end screens ignore input for 1 s.
- Tests: 16 files; bots play the level in Node and in the browser, and a dodging non-god bot beats the boss with
  each weapon (`tests/combat-boss.js`).

**Build 2: Blender + HD realistic (2026-12-11/12).** Mid-build direction change to Steve's Parole or Perish art bible.
- World: Blender pipeline (`blender/`): realistic procedural characters (`models/realbody.py`, curve hair), props,
  pickups, HD fx, 33 seamless 256 px textures (`blender/textures.py`, torus-periodic noise + wrapped geometry); post
  un-premultiplies Cycles data passes (no edge fringe); `infer_spec` renders Steve's MPFB2/Mixamo .blend files
  (tested with a fixture rig). Packer writes PC + lite packs (WebP, lossless normals), ~319 MB / ~82 MB GPU.
- View models: realistic PBR instruments seen from the player's eyes, 1280 reference coords, neck below y~540.
- Texture normals from known layouts (bricks/grids/lines), not luminance; `--audit` reports steepness.
- Engine: 1280x720, HDR RGBA16F + MSAA, AgX, bloom, GGX roughness specular, specular AA, mipmaps (none on view),
  RG8 normals, energy-balanced sprite lighting + character rim/lift (value rule), view-model pass, mobile split
  (SD.device, touch stick/look/buttons, drag-from-fire aiming, touch-only aim assist, lite tier).
- Audio/HUD: metal band in Drop C with breakdowns, tabs export, HD HUD (Anton OFL), `mobile.html`, per-run reset.
- Combat: hitboxes match the HD sprites, harder waves (one Encore per run), attack anims timed to wind-ups.
- Tests: 23 files, PC + mobile profiles. Reviewed by review-combat and review-world (both rounds fixed);
  review-engine and review-audio-hud not yet run on build 2.

## Working with agents
Specialist builders in `.claude/agents` own areas and edit only their own files:
- **dev-engine**: `js/core.js`, `js/engine/` (renderer, lights, collision, input, loop, debug hooks)
- **dev-combat**: `js/game/` (player, instruments, projectiles, enemies + AI, pickups, power-ups, hype, waves)
- **dev-world**: `js/world/`, `art/`, `tools/`, `blender/` (levels, sprites/animations, textures, Blender models and
  renders, placeholder art, asset packing). Two dev-world builders may run at once on disjoint files; the brief says
  which files each owns.
- **dev-audio-hud**: `js/audio/`, `audio/`, `js/ui/`, `index.html`, `css/` (sound, music, HUD, menus)

`/build <request>` makes the main session the orchestrator: plan by area, brief the builders
(parallel when independent, never two on one file), integrate, run the tests, look at screenshots,
run the matching reviewers for bigger changes, commit. Reviewers (`review-*`) only report; `/review`
runs them all. Shared contracts (data shapes passed between areas) are written in this file under
"Contracts" as they are agreed; change a contract only through the orchestrator.

## Contracts
Data shapes shared between areas. Change only through the orchestrator. "Owner" = who writes it.

### C1. Units, axes, loading
- 1 grid cell = 1 unit = 64 texels. Cell (cx, cy) spans x in [cx, cx+1), y in [cy, cy+1); `rows[cy][cx]`.
  x grows east, y grows south, z up. Angles in radians: direction = (cos a, sin a); a = 0 faces +x (east),
  a = PI/2 faces +y (south). Pitch: + = look up, clamp ±35°.
- Player: radius 0.25, height 0.875, eye 0.64 above feet. Max step-up 0.375. Default ceilings ~2.
- Script loading: `index.html` loads `js/core.js`, `js/gen/assets.js`, then each area's own
  `_load.js` in this order: `js/engine/_load.js`, `js/world/_load.js`, `js/game/_load.js`,
  `js/audio/_load.js`, `js/ui/_load.js`. Each `_load.js` (owned by that area) lists its files with
  `document.write('<script src="js/<area>/<file>.js"><\/script>')` in order. Add files there, never in index.html.
- Boot (owner ui, `js/ui/boot.js`, loaded last): awaits `SD.engine.init(canvas)` (decodes atlases), sets up
  audio/ui, then sets `SD.ready = true`. With `?test=1`: skips the title, calls `SD.game.start('gig')`
  (or `?level=<id>`; `?test=1&menu=1` shows the title instead), loop stays paused (`SD.debug.step` drives it), audio stays silent, then `SD.ready = true`.
- Tests: files in `tests/` prefixed by area (`engine-*.js`, `world-*.js`, `combat-*.js`, `audio-*.js`, `ui-*.js`),
  each builder writes its own; `tests/lib.js` waits for `SD.ready`.

### C2. Core (owner engine, `js/core.js`)
- `SD.on(name, fn)`, `SD.off(name, fn)`, `SD.emit(name, data)` — synchronous event bus.
- `SD.rand()` seeded [0,1); `SD.randInt(n)`; `SD.TICK = 1/60` s.
- `SD.systems`: array of `{name, tick(dt)}` run in order every fixed tick while `SD.game.state === 'playing'`
  and not paused. Order: core input snapshot → `'game'` (combat registers) → `'movers'` (engine) → core beat clock.
  Before each tick core copies `x,y,z,angle` to `px,py,pz,pangle` on the player and every entity (render interpolation).
- `SD.onFrame(fn(alpha, realDt))`: called every animation frame after rendering (audio, HUD).
- `SD.paused`, `SD.setPaused(bool)`; `SD.hitstop(ms)` freezes ticks briefly (hit-stop).
- Beat clock: while playing, `SD.world.time` advances by `SD.TICK`; core emits `beat` `{n, bar, beatInBar}` whenever
  `floor(time * level.song.bpm / 60)` increases (4 beats per bar). Audio follows this clock (never the reverse).
- Input: `SD.input.down(action)`, `SD.input.pressed(action)` (went down since last tick), `SD.input.look`
  `{dx, dy}` (radians to apply this tick, sensitivity/invert applied). Actions: `forward back left right run jump use
  fire bash weapon1..weapon9 next prev quickswap pause`. Pointer lock on canvas click.
- `SD.settings` `{sensitivity, touchSensitivity, invertY, fov (horizontal deg, default 90), resScale (1 = 1280x720 internal from build 2; options 0.5 to native), volume:{master,
  music, sfx}, keys:{action:[codes]}}`, `SD.saveSettings()` (localStorage `shreddead.settings`, try/catch).
- `SD.debug`: `seed(n)`, `step(ms)`, `teleport(x,y,angle,pitch?)`, `give(weaponId|'all')`, `god(on)`,
  `spawn(type,x,y,angle?)` → id, `hold({action:true,...})` (held actions for scripted runs, `{}` releases),
  `look(dAngle, dPitch)`, `state()` → plain JSON `{gameState, phase, player, entities:[{id,kind,type,x,y,z,hp,anim}],
  time}`, `shot({hud:true})` → PNG data URL of the frame (renders first; composites `#hud` when asked).
  `give/god/spawn` forward to `SD.game.debug.*` (combat implements them).

### C3. World and level (level data owner world; runtime world owner engine)
Level, `SD.LEVELS[id]`:
```
{ id, name,
  song: { bpm, key: 'E', mode: 'minor', chords: ['Em','C','G','D'] },
  fog: { color: [r,g,b], density },  ambient: [r,g,b],  exposure?: number (multiplier, default 1),
  legend: { '<char>': CellDef }, rows: ['<one char per cell>', ...],
  lights: [ { x, y, z, color:[r,g,b], radius, intensity, mode, beatSync? } ],   // mode: steady|flicker|pulse|beat|disco|strobe
  things: [ { type, x, y, angle?, id?, appear?: 'phase:<name>', secret?: true, props? } ],
  triggers: [ { id, x0, y0, x1, y1 } ],          // inclusive cell rects, fire when the player enters
  spawners: { '<name>': [ {x, y}, ... ] },        // points enemies enter from
  waves: [ { delay, spawns: [ { spawner, enemy, count, every } ] } ],  // run in order; next starts when previous is cleared
  flow: [ { phase, start?: Action, next: Cond } ], // phases run in order
  secrets: number }
CellDef: { solid?, wall?, floor?, ceil?, fh = 0, ch = 2, side? (texture for height steps), sky?,
           door?: { key?: 'pass', speed?, flush?: 'n'|'s'|'e'|'w' } (flush: panel drawn and collided flush with the wall on that side, for secret doors), lift?: { low, high, speed }, glass?, jumppad?: { vz },
           secret?: true, stage?, light?: [r,g,b] (sector tint) }
Thing types that are not entities: `player_start`, `marker` (named points such as `boss_spot`). `props:{z}` lifts a
prop off the floor (disco ball, neon signs). Lights may set `beatSync: true`. Glass cells draw `cell.wall` as the pane.
Cond:   { time: s } | { waves_clear: true } | { key: 'pass' } | { boss_dead: true } | { trigger: id }
Action: { spawn: { enemy, at: thingId } } | { open: thingId } | { say: 'text' }
```
Runtime, `SD.world` (created by `SD.engine.loadLevel(level)`; combat fills `player`/`entities`):
`{ level, w, h, cells: [w*h resolved CellDef + {cx,cy}], movers: [ {id, kind:'door'|'lift', cx, cy, key?, open 0..1 |
z, target, speed} ], lights (static, from level), entities: [], player: null, time: 0, phase: '' }`.
Engine animates movers toward `target` in the `'movers'` system; combat sets `target`. A door cell blocks while
`open < 0.9`. Glass cells block until `SD.engine.breakGlass(cx,cy)`.

### C4. Collision API (owner engine, `js/engine/collide.js`, `SD.collide`)
`floorAt(x,y)`, `ceilAt(x,y)`, `cellAt(x,y)` (movers included), `move(ent, dx, dy)` → `{hitWall}` (slides,
steps up ≤ 0.375, uses `ent.radius, ent.z, ent.height`, does not do gravity), `groundZ(x,y,r)`,
`los(x0,y0,z0, x1,y1,z1)` → bool, `ray(x,y,z, dx,dy,dz, maxDist, {entities, ignoreId, filter})` →
`{dist,x,y,z, entity|null, cx,cy|null, surface: 'wall'|'floor'|'ceil', normal, glass?}` or **null** when nothing is hit, `sweep(x,y,z, dx,dy,dz, radius, {entities, ignoreId, filter})` → first hit
like `ray`, `near(x,y,r, filter)` → entities, `path(fromX,fromY,toX,toY)` → array of cell centres (grid A*, doors open).
Default ray/sweep filter skips dead/hidden entities and kinds fx, projectile, pickup; passing `filter` replaces it.
The player is hit-testable with id `'player'`. `los` sees through glass; `ray`/`sweep` stop at it.

### C5. Entities (owner combat; read by engine, audio, ui)
`{ id, kind: 'enemy'|'npc'|'pickup'|'prop'|'projectile'|'fx', type, x, y, z, angle, vx, vy, vz, radius, height,
   sprite, anim, animT, flip?, scale?, hp?, fullbright?, light?: { color, radius, intensity }, hidden?, dead? }`
Engine draws every non-hidden entity with a `sprite`, choosing the frame from `SD.SPRITES[sprite].anims[anim]` and
`animT` (seconds since anim start), and the angle from entity `angle` vs camera. Entities with `light` add a light.
Player `SD.world.player`: `{ x,y,z, angle, pitch, vz, onGround, stamina, leather, mojo, hype, weapon, weapons:{id:true},
keys:{pass:true}, powerups:{encore:secondsLeft}, combo, dead, eye (0.64), bob? }`. Enemies carry `hitFlash` (seconds). (stamina 0-100, leather 0-100, mojo 0-200, hype 0-100).

### C6. Sprites and atlases (owner world)
`SD.SPRITES[name] = { size: [w,h] px, scale: units per pixel (default 1/64), angles: 1|8, anims: { <anim>: { frames,
fps, loop } }, fullbright? }`. Packed art, `SD.ASSETS` (from `js/gen/assets.js`), **build 2 layout**:
- `textures: { size: 256, names: [..], image: dataURL, normals: dataURL|null, rough: dataURL|null }` — vertical
  strips, layer i = names[i]; `rough` is greyscale roughness (null = 0.8 everywhere); images may be WebP;
  `normals` has the same layout (a texture without `art/textures/<name>_n.png` gets a flat normal layer, or one
  derived from its brightness by the packer).
- `sprites: { pages: [dataURL, ...], normals: [dataURL|null, ...], rough: [dataURL|null, ...], regions: { '<thing>/<anim>_<angle>_<frame>':
  {page, x, y, w, h} } }` — pages at most 2048x2048 each (engine loads them as one TEXTURE_2D_ARRAY, so all pages
  share one size: the packer pads to the largest); `normals[i]` matches page i pixel-for-pixel (null = flat).
  Angle omission and mirroring as before (a mirrored frame also mirrors its normal's x).
- `view: { pages: [...], normals: [...], rough: [...], regions: { '<weapon>/<state>_<frame>': {page, x, y, w, h, sx, sy} } }` —
  first-person view-model frames; `sx, sy` = where the frame's top-left sits on the 1280x720 reference screen at rest.
- `sprites.ref` / `view.ref` = `[W, H]`: the page size the region pixel coordinates refer to (the lite pack keeps the
  high pack's coordinates on half-size pages; the engine divides by `ref`, default = the page's own size).
- Frames on a page keep at least 16 px of gutter (mipmaps sample that far).
- `hud: { image, regions: { 'icons/<name>': ..., 'faces/<name>': ... } }` (weapons moved to `view`).
- `sounds: { name: dataURL }` (optional recorded audio).
Colour is straight (non-premultiplied) alpha with soft edges; the engine premultiplies on upload and samples with
mipmaps and linear filtering. Pages may be WebP. Normal maps: RGB = normal * 0.5 + 0.5. Sprites and view frames: screen/camera space (x right, y up, z toward the
viewer). Textures: tangent space (x along u, y along v up the wall / north on floors, z out of the surface).
Source files: `<name>_n.png` next to `<name>.png`.
Missing regions render as a magenta box (engine) so gaps are obvious. Each atlas page is at most 2048×2048 (more pages as needed).
Projectile and fx sprites are drawn centred on their z; everything else stands on its feet (bottom centre).
`entity.scale` multiplies sprite size.

Names (world draws all of these; combat/engine/ui use exactly these):
- Enemies: `shredder`, `grunge`, `blues`, `windmill`, `lefty` (boss). Anims: `idle walk attack pain death` (8 angles).
- NPCs: `drummer` (anim `play`), `bassist` (anims `play`, `hide`).
- Pickups (1 angle, anim `idle`): `nachos` (+20 stamina), `energy_drink` (+40 mojo), `picks` (+15 mojo),
  `leather_jacket` (+50 leather), `key_pass`, `power_encore`, `weapon_twang_gun`, `weapon_low_end`.
- Props (1 angle, `idle`): `amp_stack`, `drum_kit`, `mic_stand`, `bar_stool`, `table`, `disco_ball`, `toilet`,
  `neon_sign`, `speaker`, `van`, `crate`, `trash_can`, `coat_rack`, `mixing_desk`.
- Projectiles/fx (1 angle): `bolt_chord`, `note_pellet`, `bass_wave`, `enemy_arpeggio`, `enemy_bent_note`, `enemy_flame`,
  `fx_puff`, `fx_spark`, `fx_picks`, `fx_glitter`, `fx_hairspray`.
- Weapons (view-model frames in `view`, states `idle`(1+) `fire`(3+) `bash`(4+) `raise`(optional)): `old_faithful`,
  `twang_gun`, `low_end`. Held as a player holds the instrument, seen from your own eyes looking down over it:
  body lower right, top edge (upper bout) and strings toward you, neck running up-left, fretting hand on the neck,
  picking hand over the strings. Not the audience view.
- HUD icons: `stamina`, `leather`, `mojo`, `hype`, `pass`, `encore`; faces: `face_ok`, `face_hurt`, `face_rock`.
Textures: free names chosen by world (e.g. `brick_black`, `poster_wall`, `stage_boards`, `checker_floor`, `bar_wood`,
`tile_bathroom`, `alley_brick`, `metal_door`, `ceiling_tiles`, `carpet_sticky`), listed in the level legend.

### C7. Game, weapons, enemies (owner combat)
- `SD.game`: `start(levelId)`, `restart()`, `quit()` (back to title), `state` (`'title'|'playing'|'paused'|'dead'|'end'`), `stats`
  `{kills, totalKills, secrets, totalSecrets, time, bestCombo, hypePeak}`, `debug: {give, god, spawn}`.
- Encore: a full hype meter starts an 8 s Encore by itself (no button) and resets hype; the `power_encore` pickup gives 10 s.
- `SD.WEAPONS[id] = { id, slot, name, cost, cooldown, power: {...}, bash: { damage, range, cooldown, knockback },
  instrument: 'electric'|'banjo'|'bass' }`; `SD.ENEMIES[type] = { hp, speed, ... }`. Tuning lives only in these tables.

### C8. Events (`SD.emit`; payload fields; who emits)
combat: `shot {weapon, instrument, x,y,z, intensity}` · `bash {weapon, hit}` · `hit {id, type, damage, x,y,z, smash}` ·
`kill {id, type, x,y,z, smash}` · `player_hurt {damage, fromAngle}` · `player_dead` · `pickup {type, amount}` ·
`weapon_switch {weapon}` · `enemy_alert {id,type,x,y,z}` · `enemy_windup {id,type,x,y,z,attack}` · `enemy_attack {id,type,x,y,z,attack}`
(attack: burst melee scream homing charge flame summon) ·
`wave_start {index,total}` · `wave_clear {index}` · `phase {name}` (intro, waves, find_pass, boss, escape, done) ·
`boss_phase {n}` · `powerup {type, on}` · `hype_full` · `door {cx,cy, open, locked}` · `secret {count}` ·
`say {text}` · `level_start {id}` · `level_end {stats}` · `shake {amount}` · `flash {color:[r,g,b], amount}` ·
`sfx {name, x?,y?,z?}` (misc: `jump land jumppad glass_break lift door_locked empty bonk`).
core: `beat {n, bar, beatInBar}` · `pause {paused}` (also when pointer lock is lost). ui: `settings` (after any change;
calls `SD.engine.applySettings` if present). The **ui owns the pause key**: nothing else acts on the `pause` action. Engine handles `shake` and `flash`; audio and ui listen to whatever they need.

### C9. View model (build 2)
- dev-audio-hud decides WHAT to show each frame (weapon, state, frame, bob, sway, raise/lower) and writes
  `SD.view.weapon = { key: '<weapon>/<state>_<frame>', dx, dy, scale, alpha }` (offset in 1280x720 reference pixels
  from build 2 (sx/sy in the view atlas are 1280x720 too) from the
  region's `sx, sy`; `scale` is anchored at that top-left corner). `SD.view.weapon = null` hides it (title, death,
  end). Optional states (`raise_*`) are only used when `SD.engine.hasView(key)` is true; a missing key draws magenta.
- dev-engine draws it in WebGL after the world and before post: depth test off, lit per pixel with its normal map by
  the lights near the player (ambient + nearest lights, muzzle flash), so stage colours and the disco ball play over
  the instrument. The 2D `#hud` canvas keeps everything else (bar, text, crosshair).

### C10. PC and mobile (from build 2)
- Two apps from one codebase: **`index.html` = PC** (high tier, keyboard + mouse, never limited by mobile) and
  **`mobile.html` = mobile app** (lite tier, touch). Both load the same game scripts; each sets
  `SD.device = { touch, mobile, tier: 'high'|'lite' }` before core starts (`index.html`: high, touch only if a touch
  screen is also present; `mobile.html`: lite, touch). Overrides for testing: `?tier=`, `?touch=1`.
- Assets: the packer writes `js/gen/assets.js` (PC, full quality) and `js/gen/assets-lite.js` (mobile: half-size
  pages, same names and regions scaled by page size). `index.html` loads only `assets.js`, `mobile.html` only
  `assets-lite.js`. The PC pack's quality never depends on the lite pack's budget.
- Input: core turns touch into the same actions and look deltas as keyboard/mouse (C2 `SD.input`): left-thumb virtual
  stick = move (run at the edge), drag on the right half = look, on-screen buttons = fire (hold), bash, jump, use,
  weapon next/prev. `SD.input.touchButtons` lists the button rects the ui draws. No pointer lock on touch.
- ui draws the touch controls (only when `SD.device.touch`), fits HUD and menus to phones in landscape (a "rotate
  your phone" screen in portrait), requests fullscreen + landscape lock on first tap where allowed, and starts audio
  on that tap.
- Mobile-only settings (lite): resScale 0.5, bloom off or eighth-res, light cap 16, 30+ fps on a mid-range phone,
  ~128 MB GPU and ~20 MB download per level. None of these apply to `index.html`.
- The QR code points to `mobile.html`; a phone that opens `index.html` gets a small "Open the mobile version" link.

## Testing
`npm install` once, then `node tests/run-all.js` (Playwright + Chromium, WebGL via SwiftShader; see
tests/README.md). All must pass before committing. Every feature someone can see gets a screenshot
check; every gameplay rule gets a deterministic test through `SD.debug`. **Every area also runs its browser tests in
a mobile profile** (Playwright device emulation: landscape phone viewport, `hasTouch`, `isMobile`, `?tier=lite`) with
`tests/lib.js` `open({ mobile: true })`, and checks touch input where it applies.
