# Shred Dead art

From build 2 the game is HD and realistic (CLAUDE.md "The look" and "Art bible": funny content, serious rendering).
Kinds of art here, all replaceable by hand:
1. **Blender renders** (characters, props): `blender/<name>.blend` is the model; `python3 blender/render.py` turns it
   into `sprites/<name>/` PNGs: colour + `_n.png` normal map + `_r.png` roughness map. You can also drop in your own
   rigged model (MPFB2 + Mixamo): see "Blender workflow" below and `blender/README.md`.
2. **Textures**: `textures/<name>.png` 256x256 colour, rendered by `python3 blender/textures.py`; `_n.png` and
   `_r.png` next to them come from `node tools/texture-normals.js`.
3. **First-person instruments**: `view/<weapon>/` from `blender/vm_<weapon>.blend`; see `view/README.md`.
4. **Pixel-art leftovers from build 1** (`node tools/gen-art.js`): HUD icons and faces only. Pickups, projectiles and
   effects are Blender renders now (`blender/models/pickups.py`, `fx.py`, 128 px per unit).

To replace any PNG, save your own over it with the **same name**, then run `node tools/pack-assets.js` (that rebuilds
`js/gen/assets.js` for PC and `js/gen/assets-lite.js` for phones). No script ever overwrites a file you changed:
`.placeholders.json` (and `.placeholders-view.json` for `view/`) remember what each script wrote, and anything that
differs is kept. That goes for `.blend` files too. Delete a file and re-run its script to get the generated one back.
Credits and licences of everything here: `CREDITS.md` (own work or CC0 only).

Rules for sprites: transparent background with **soft anti-aliased edges** (straight, not premultiplied, alpha),
feet at the bottom centre of the frame, every frame of one sprite the same size. Colour is the surface colour
(albedo) with only ambient occlusion baked in: no highlights or shadows from lights; the game lights every sprite with
its own coloured lights through the normal and roughness maps.

## Normal and roughness maps (`<name>_n.png`, `<name>_r.png`)
- Normal map: which way each pixel faces. RGB = direction * 0.5 + 0.5: red = right, green = up, blue = toward you;
  flat "facing you" is `#8080ff`. Sprites use that screen-space convention; textures use tangent space (green = up
  the wall, or north on floors).
- Roughness map: greyscale, black = mirror-glossy (lacquer, chrome), white = matte (cloth, brick).
- Both must have the same size and shape (alpha) as the colour PNG; Blender renders always match.
- **Missing is fine**: no `_n.png` = lit as flat; no `_r.png` = 0.8 rough. A texture without `_n.png` gets one made
  from its brightness by the packer.
- If you repaint a rendered colour PNG and change its outline, **delete its `_n.png` and `_r.png`** (render.py keeps
  them next to your edit, and they no longer fit: the packer masks them to your shape and warns).

## Sizes, budgets and the two packs
- Density: characters 136 px per world unit (the art bible's 160 did not fit the PC memory budget with 8 angles), props 128, textures 256 per unit.
- Frames per animation (art bible): idle 6, walk 8, attack 6 (boss 8), pain 3, death 10 (boss 12); band: play 8,
  hide 4. Angles 0-4 (5-7 are mirrored by the game).
- The packer puts frames on pages of at most 2048x2048 (16 px gutter between frames, more pages as needed) and
  reports both packs against their budgets: **PC** (`assets.js`) ~384 MB GPU / ~60 MB download, **mobile**
  (`assets-lite.js`, every page at half size) ~128 MB GPU / ~20 MB download. When a pack is over: cut animation
  frames first, resolution last; the mobile pack may be cut on its own, the PC pack never for mobile's sake.

## Textures: `textures/<name>.png`, 256x256, tileable (+ `_n.png`, `_r.png`)
`brick_black poster_wall neon_beer neon_guitar curtain_red amp_grille stage_boards stage_skirt checker_floor carpet_sticky
bar_wood bar_top bar_mirror tile_bathroom floor_bathroom stall_metal alley_brick cinder_block asphalt concrete dock_door
metal_door wood_door front_doors ceiling_tiles ceiling_black acoustic_foam truss green_room_wall hazard_stripe lift_plate
sky_night glass_window` (`glass_window` is semi-transparent). Grimy and desaturated; colour only in neon and signage.
A texture repeats every unit across a wall or floor (a 3-unit wall shows it 3 times), so textures that cover big
areas carry no one-off decals; `neon_beer` / `neon_guitar` are a neon tube trim band for that reason.
64x64 PNGs still work (scaled up). A new texture is picked up automatically; use its name in a level legend.

## Sprites: `sprites/<thing>/<anim>_<angle>_<frame>.png` (+ `_n`, `_r`)
Characters have 8 view angles; draw 0-4, the game mirrors 5-7 from 3-1: `0` facing you, `1` turned a little to the
screen-left, `2` facing screen-left (you see its left side), `3` back three-quarter, `4` back. Frames count from 0.
Adding frames makes the anim longer; a new anim name appears in `SD.SPRITES` automatically (tune fps in
`js/world/sprites.js`).

| thing | anims (frames) | the joke |
|---|---|---|
| `shredder` | idle 6, walk 8, attack 6, pain 3, death 10 | hair-metal spandex and a hairsprayed blonde mane; dies by deflating into a hairspray puddle with his wig on top |
| `grunge` | same | zombie in flannel, ripped jeans and a beanie; face-plants and melts into slime |
| `blues` | same | sad blue ghoul in a pinstripe suit and fedora; sinks through the floor, leaving the hat |
| `windmill` | same | brute in a boiler suit; windmills so hard he takes off and crashes, seeing stars |
| `lefty` (boss) | idle 6, walk 8, attack 8, pain 3, death 12 | devil with flame hair, upside-down left-handed burning strat; burns down to ash and horns |
| `drummer` | play 8 | on his throne (the kit is a prop) |
| `bassist` | play 8, hide 4 | beanie and beard; cowers behind the amps |

Props (1 angle, `idle`): `amp_stack drum_kit mic_stand bar_stool table disco_ball (4 frames) toilet neon_sign (2,
flicker) speaker van crate trash_can coat_rack mixing_desk`. Pickups (`nachos energy_drink picks leather_jacket
key_pass power_encore weapon_twang_gun weapon_low_end`), projectiles and effects: Blender, 128 px per unit, soft glow.
Frame sizes are measured from the art by the packer; sizes in the PNGs are free.

## HUD: `hud/...`
`icons/<name>.png` (`stamina leather mojo hype pass encore`) and `faces/<name>.png` (`face_ok face_hurt face_rock`).

## Blender workflow (Windows)
You need Blender 4.2 or newer (blender.org). Open a Command Prompt in the game folder (in Explorer: click the address
bar, type `cmd`, Enter). `blender` below means the full path, e.g. `"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe"`.
1. **Open** `art\blender\shredder.blend`. The armature is `rig`; each animation is an Action named like the anim.
   Hair is a Curves object (comb it in Sculpt mode).
2. **Edit**: sculpt, repaint (each part has a Principled material: Base Color and Roughness are what end up in the
   sprite), re-pose keys (keys sit on frames 1, 5, 9, ...; sprite frames are sampled evenly between them; the list
   is in Scene Properties > Custom Properties > `sd_sprite` > `actions`). Save.
3. **Render**: `blender -b art\blender\shredder.blend --python blender\render.py -- shredder`
   (one anim: `... -- shredder walk`). Or with Python and `pip install bpy`: `python blender\render.py shredder`.
4. **Pack**: `node tools\pack-assets.js` (`npm install` once, for WebP), then open `index.html`.
**Your own character**: build it with MPFB2, animate it with Mixamo, name the actions `idle walk attack pain death`,
save it as `art\blender\<name>.blend` and render as above, no script edits; step by step in `blender\README.md`.
Textures: `blender -b --python blender\textures.py -- brick_black` (or all), then `node tools\texture-normals.js`.

## Looking at the art
`node tools/contact-sheet.js /tmp/shred-world` writes sheets of every sprite, the HUD and the textures.
