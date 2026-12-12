# Shred Dead art

Three kinds of art live here, and all of them can be replaced by hand:
1. **Blender renders** (characters and most props): `blender/<name>.blend` is the model; `python3 blender/render.py`
   turns it into the PNGs in `sprites/<name>/` (colour + `_n.png` normal map). See "Blender workflow" below.
2. **First-person instruments**: `view/<weapon>/` from `blender/vm_<weapon>.blend`; see `view/README.md`.
3. **Pixel-art placeholders** drawn by `node tools/gen-art.js`: textures, HUD icons/faces, pickups, projectiles and
   effects, and the props `disco_ball` and `coat_rack` (the hand-pixelled versions read better than renders).

To replace any PNG, save your own over it with the **same name**, then run `node tools/pack-assets.js` (that rebuilds
`js/gen/assets.js`, which is what the game loads). No script ever overwrites a file you changed: `.placeholders.json`
(and `.placeholders-view.json` for `view/`) remember what each script wrote, and anything that differs is kept. That
goes for `.blend` files too. Delete a file and re-run its script to get the generated version back.

Rules for all sprites: transparent background, pixels fully opaque or fully transparent, feet at the bottom centre of
the frame. Frame size is up to you (the packer reads it), but keep every frame of one sprite the same size.
Placeholders use one limited palette (20 five-shade ramps in `tools/art/pix.js`, outline colour `#140c1c`); each
Blender sprite gets its own 24-40 colour palette, saved as `blender/palettes/<name>.png` (see below).

## Normal maps (`<name>_n.png`)
A normal map next to a PNG tells the game which way each pixel faces, so coloured lights (stage wash, disco spots,
your muzzle flash) shade it properly. RGB = direction * 0.5 + 0.5: red = right, green = up, blue = toward you; flat
"facing you" is `#8080ff`. Sprites use that screen-space convention; textures use tangent space (green = up the wall,
or north on floors). Rules:
- Same size and the same shape (alpha) as its colour PNG. Blender renders always match.
- **No `_n.png` is fine**: the frame is lit as flat. A texture without one gets a normal map made from its
  brightness by the packer (bright = raised).
- If you repaint a rendered colour PNG and change its outline, the old `_n.png` no longer fits: the packer masks it to
  your shape, fills the rest flat and warns. Delete the `_n.png` (flat) or re-render the model to fix it properly.

## Atlases (how much fits)
The packer puts all sprite frames on pages of at most 2048x2048 and adds pages as needed (all pages share one size),
so drawing angles 5-7 or more frames no longer breaks anything; it just costs memory and load time. Same for the
first-person instruments (`view`). `node tools/pack-assets.js` prints pages and fill; `js/gen/assets.js` is about
10 MB now (the normal maps roughly double the sprite pages). The packer trims empty space above and beside each
figure and stores identical frames once.

## Textures: `textures/<name>.png`, 64x64, tileable (+ optional `<name>_n.png`)
`brick_black poster_wall neon_beer neon_guitar curtain_red amp_grille stage_boards stage_skirt checker_floor carpet_sticky
bar_wood bar_top bar_mirror tile_bathroom floor_bathroom stall_metal alley_brick cinder_block asphalt concrete dock_door
metal_door wood_door front_doors ceiling_tiles ceiling_black acoustic_foam truss green_room_wall hazard_stripe lift_plate
sky_night glass_window` (`glass_window` has a semi-transparent pane). A new texture is picked up automatically;
use its name in a level legend. The `_n.png` files come from `tools/texture-normals.js`.

## Sprites: `sprites/<thing>/<anim>_<angle>_<frame>.png` (+ `_n.png`)
Characters have 8 view angles; draw 0-4, the game mirrors 5-7 from 3-1 (you may add 5-7 too):
`0` facing you, `1` turned a little to the screen-left, `2` facing screen-left (you see its left side),
`3` back three-quarter, `4` back. Frames count from 0. Adding frames (e.g. `walk_0_4.png`) makes the anim longer
and a new anim name appears in `SD.SPRITES` automatically (8 fps, no loop; tune it in `js/world/sprites.js`).

| thing | made by | frame | anims (frames) |
|---|---|---|---|
| `shredder` | Blender | 96x120 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `grunge` | Blender | 96x112 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `blues` | Blender | 96x120 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `windmill` | Blender | 120x112 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `lefty` (boss) | Blender | 160x176 | idle 2, walk 4, attack 4, pain 1, death 8 |
| `drummer` | Blender | 88x96 | play 4 (on his drum throne; the kit is a separate prop) |
| `bassist` | Blender | 96x104 | play 4, hide 2 |

Characters are 80 px per world unit (a 120 px frame is 1.5 units tall). Goofy deaths: the shredder's hair explodes,
he spins and deflates into a pink hairspray puddle with his wig on top; the grunge zombie face-plants and melts into
green slime with his beanie; the blues ghoul sinks sadly through the floor leaving his fedora on a blue puddle; the
windmill brute windmills so hard he takes off like a helicopter and crashes on his back seeing stars; the boss
burns up in a bonfire down to an ash pile with his horns on top.

One-angle sprites use angle 0 and the anim `idle`:
- Pickups (gen-art, 64 px per unit): `nachos` 32x24, `energy_drink` 16x28, `picks` 24x20, `leather_jacket` 36x32,
  `key_pass` 20x30 (2 frames), `power_encore` 32x32 (4), `weapon_twang_gun` 52x24, `weapon_low_end` 64x26.
- Props, 80 px per unit (the player is 0.875 units = 70 px tall). Blender: `amp_stack` 48x96, `drum_kit` 112x88,
  `mic_stand` 32x76, `bar_stool` 32x40, `table` 56x48, `toilet` 32x48, `neon_sign` 64x40 (2, the K flickers),
  `speaker` 40x56, `crate` 40x40 (a road case), `trash_can` 36x44, `mixing_desk` 72x64, `van` 256x160.
  gen-art: `disco_ball` 32x40 (4), `coat_rack` 40x80.
- Projectiles (gen-art, loop, 64 px per unit, drawn centred on their position): `bolt_chord` 24x24 (3),
  `note_pellet` 12x14 (2), `bass_wave` 48x32 (3), `enemy_arpeggio` 14x14 (2), `enemy_bent_note` 16x18 (2),
  `enemy_flame` 24x32 (3). Effects (play once): `fx_puff` 24x24, `fx_spark` 16x16 (3), `fx_picks`, `fx_glitter`,
  `fx_hairspray` 32x32 (4 each). These glow (fullbright), so they have no normal maps.

## HUD: `hud/...`
- `icons/<name>.png` 18x18: `stamina leather mojo hype pass encore`.
- `faces/<name>.png` 32x32: `face_ok face_hurt face_rock`.
- The instruments moved to `view/` (build 2). `hud/weapons/` placeholders are only made when `view/` is empty.

## Blender workflow (characters and props)
You need Blender 4.2 or newer (free, blender.org). On Windows, open a Command Prompt in the game folder (in Explorer:
click the address bar, type `cmd`, Enter). Below, `blender` means the full path to Blender, for example
`"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe"`.

1. **Open** `art\blender\shredder.blend` (double-click). The model faces the front view (numpad 1). The armature is
   called `rig`; each animation is an Action named like the anim (`idle`, `walk`, `attack`, `pain`, `death`, `play`,
   `hide`). Pick one in the Action editor (Dope Sheet > Action Editor) to see and edit it.
2. **Edit**: sculpt or move vertices, repaint (each part has a simple material; the Base Color is what shows), re-pose
   keys. Sprite frames are the keys at timeline frames 1, 5, 9, ... The list per anim is in Scene Properties >
   Custom Properties > `sd_sprite` (`"actions": {"walk": [1, 5, 9, 13], ...}`): add a frame number to add a sprite
   frame. The same property holds the frame size, pixels per unit, palette size and camera pitch. Save.
3. **Render**: `blender -b art\blender\shredder.blend --python blender\render.py -- shredder`
   (one anim only: `... -- shredder walk`). With Python and `pip install bpy` instead: `python blender\render.py shredder`.
   About 15-60 s per character, 3 minutes for everything (`all`) on 2 cores.
4. **Pack**: `node tools\pack-assets.js`, then open `index.html`.

Your saved `.blend` is never replaced by the scripts. To get the scripted model back, delete the `.blend` and run
`python blender\build.py shredder` (or just render: a missing `.blend` is built first). The palette of every sprite is
saved as `blender\palettes\<name>.png` (one row of colours, dark to light); recolour it in any paint program and the
next render uses yours (a full render otherwise picks a fresh palette).

## Looking at the art
`node tools/contact-sheet.js /tmp/shred-world` writes sheets of every sprite (angles side by side), the HUD and the
textures; `node tools/render-map.js gig` draws the level from above.
