# Shred Dead art

Every PNG here is a placeholder drawn by `node tools/gen-art.js` until you replace it. To replace one, save your
own PNG over it with the **same name**, then run `node tools/pack-assets.js` (that rebuilds `js/gen/assets.js`,
which is what the game loads). The generator never overwrites a file you changed: `art/.placeholders.json`
remembers what it wrote, and anything that differs is kept. Delete a PNG and run `node tools/gen-art.js` to get
the placeholder back.

Rules for all sprites: transparent background, pixels fully opaque or fully transparent, feet at the bottom centre of
the frame. Frame size is up to you (the packer reads it), but keep every frame of one sprite the same size.
Placeholders use one limited palette (20 five-shade ramps in `tools/art/pix.js`, outline colour `#140c1c`).

## Atlas budget (read this before drawing lots of frames)
All sprites are packed into ONE image that must stay within 2048x2048 (weak laptop GPUs), and the packer stops with
an error if it does not fit. `node tools/pack-assets.js` prints how full it is (now about 65%). The packer trims
empty space above and beside each figure, and identical frames are stored once, so what counts is the drawn area.
- Draw angles 0-4 only. Adding 5-7 for every character adds about 60% more frames and will NOT fit.
  (Multi-page atlases are planned for a later build.)
- The boss (128x144 frames) uses a third of the space; enemies about a seventh each.
- Leave the feet on the bottom row and keep the figure centred; keep extra space out of the frame.

## Textures: `textures/<name>.png`, 64x64, tileable
`brick_black poster_wall neon_beer neon_guitar curtain_red amp_grille stage_boards stage_skirt checker_floor carpet_sticky
bar_wood bar_top bar_mirror tile_bathroom floor_bathroom stall_metal alley_brick cinder_block asphalt concrete dock_door
metal_door wood_door front_doors ceiling_tiles ceiling_black acoustic_foam truss green_room_wall hazard_stripe lift_plate
sky_night glass_window` (`glass_window` has a semi-transparent pane). A new texture is picked up automatically;
use its name in a level legend.

## Sprites: `sprites/<thing>/<anim>_<angle>_<frame>.png`
Characters have 8 view angles; draw 0-4, the game mirrors 5-7 from 3-1:
`0` facing you, `1` turned a little to the screen-left, `2` facing screen-left (you see its left side),
`3` back three-quarter, `4` back. Frames count from 0. Adding frames (e.g. `walk_0_4.png`) makes the anim longer
and a new anim name appears in `SD.SPRITES` automatically (8 fps, no loop; tune it in `js/world/sprites.js`).

| thing | frame | anims (frames) |
|---|---|---|
| `shredder` `grunge` `blues` | 80x96 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `windmill` | 96x96 | idle 2, walk 4, attack 3, pain 1, death 7 |
| `lefty` (boss) | 128x144 | idle 2, walk 4, attack 4, pain 1, death 8 |
| `drummer` | 64x80 | play 4 (sits on his stool; the kit is a separate prop) |
| `bassist` | 64x96 | play 4, hide 2 |

Characters are drawn at 80 px per world unit (a 96 px frame is 1.2 units tall). Death endings: the shredder pops
into a cloud of picks leaving a wig and his V, the grunge zombie deflates into a steaming flannel heap, the blues
ghoul melts into a puddle with his fedora floating on it, the windmill brute keels over seeing stars, the boss burns
down to a smoking ash pile with his guitar still on fire.

One-angle sprites use angle 0 and the anim `idle`:
- Pickups (64 px per unit): `nachos` 32x24, `energy_drink` 16x28, `picks` 24x20, `leather_jacket` 36x32, `key_pass` 20x30 (2 frames),
  `power_encore` 32x32 (4), `weapon_twang_gun` 52x24, `weapon_low_end` 64x26.
- Props are 80 px per unit like the characters (the player is 0.875 units = 70 px tall): `amp_stack` 44x88,
  `drum_kit` 96x64, `mic_stand` 20x68, `bar_stool` 24x36, `table` 46x36, `disco_ball` 32x40 (4), `toilet` 26x32,
  `neon_sign` 48x28 (2, flicker), `speaker` 32x48, `crate` 32x32, `trash_can` 28x36, `coat_rack` 40x80,
  `mixing_desk` 64x40, and `van` 160x96 at 48 px per unit.
- Projectiles (loop, 64 px per unit, drawn centred on their position, not standing on the floor): `bolt_chord` 24x24 (3), `note_pellet` 12x14 (2), `bass_wave` 48x32 (3), `enemy_arpeggio` 14x14 (2),
  `enemy_bent_note` 16x18 (2), `enemy_flame` 24x32 (3). Effects (play once): `fx_puff` 24x24, `fx_spark` 16x16 (3),
  `fx_picks`, `fx_glitter`, `fx_hairspray` 32x32 (4 each).

## HUD: `hud/...`
- `weapons/<weapon>_<state>_<frame>.png`, 320x200, drawn at the bottom centre of the 640x360 screen:
  `old_faithful`, `twang_gun`, `low_end`; states `idle` 1 frame, `fire` 3, `bash` 4.
- `icons/<name>.png` 18x18: `stamina leather mojo hype pass encore`.
- `faces/<name>.png` 32x32: `face_ok face_hurt face_rock`.

## Looking at the art
`node tools/contact-sheet.js /tmp/shred-world` writes sheets of every sprite (angles side by side), the HUD and the
textures; `node tools/render-map.js gig` draws the level from above.
