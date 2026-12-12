# Blender sprite pipeline (owned by dev-world)

Characters, props and textures are made in Blender and rendered to HD sprites with matching normal and roughness
maps (art bible in CLAUDE.md: funny content, serious rendering). Every script runs both ways:

    python3 blender/<script>.py <args>                              # pip install bpy (Blender as a Python module)
    blender -b [art/blender/x.blend] --python blender/<script>.py -- <args>   # a desktop Blender, e.g. on Windows

| script | does |
|---|---|
| `build.py <name...\|all\|characters\|props>` | builds the scripted model from `models/` and saves `art/blender/<name>.blend` (never over a `.blend` Steve changed) |
| `render.py <name...\|all> [anim...] [--out DIR] [--samples N] [--angles 0,2] [--frames N] [--rebuild]` | renders a `.blend` -> `art/sprites/<name>/<anim>_<angle>_<frame>.png` + `_n.png` + `_r.png`; works for ANY `art/blender/<name>.blend` (also Steve's own, see below); builds a missing scripted one first; `--out` writes elsewhere and records nothing |
| `textures.py [name...]` | renders the 256x256 wall/floor/ceiling colour textures into `art/textures/` |
| `render.py fx` / `pickups` | projectiles, effects (`models/fx.py`: glowing cores in soft glow shells, centred) and pickups (`models/pickups.py`) |
| `viewmodels/` | first-person instruments (the other dev-world builder; its own record `art/.placeholders-view.json`) |

## Your own characters: MPFB2 + Mixamo (no script edits needed)
`render.py` renders any `art/blender/<name>.blend` that has an armature with actions named after the game's
animations (`idle walk attack pain death` for enemies, `play hide` for the band). The reliable route keeps
**Mixamo's own skeleton** for the model and every animation, so all actions fit the same bones:
1. **Make the human** in Blender 4.2+ with the MPFB2 extension (Edit > Preferences > Get Extensions > "MPFB"):
   MPFB tab > New human, add clothes/hair, model the costume and the guitar (parent the guitar to the mesh or join
   it). No rig needed. File > Export > FBX: "Selected Objects", Path Mode "Copy" with the embed button on.
2. **Rig and animate on mixamo.com**: upload that FBX, place the markers, then for each animation:
   - the first one (e.g. an idle): Download, Format FBX Binary, Skin **With Skin**, 30 fps;
   - every other one (walk, attack, hit reaction, death): Skin **Without Skin**; for walks tick **In Place**.
3. **Import** (File > Import > FBX) the "With Skin" file first, with these options: Automatic Bone Orientation **on**,
   Ignore Leaf Bones **on**, Animation **on**, everything else default. That armature (`Armature`) is your model.
4. **Add the other animations**: import each "Without Skin" FBX the same way. Every import brings an action named
   `Armature|mixamo.com|Layer0` (they all get that name, so do one at a time): open Dope Sheet > Action Editor,
   select **your** armature, pick the new action from the list, rename it to `walk` (or `attack`, `pain`, `death`,
   `idle`), click the shield (Fake User) so it is saved. Then delete the extra armature that came with the import.
5. **Size and place**: the game is in grid units (the player is 0.875 tall). Select the armature, set its Scale so
   the character is about 0.95 tall for an enemy (a 1.8 m Mixamo human: Scale ~0.53; don't apply it), feet at the
   origin, facing -Y (Blender's front view, numpad 1). Mixamo characters already face -Y.
6. Save as `art\blender\<sprite>.blend` (e.g. `shredder.blend`: the name of the sprite it replaces).
7. **Render**: `blender -b art\blender\shredder.blend --python blender\render.py -- shredder`, then
   `node tools\pack-assets.js`. Frame size, frame counts (idle 6, walk 8, attack 6, pain 3, death 10, play 8,
   hide 4, sampled evenly over each action) and the density (136 px per unit, as in `js/world/sprites.js`) are
   worked out automatically; names like `Walking`, `Dying`, `Armature|idle` are recognised too. To change them, add
   a scene custom property `sd_sprite` (JSON, keys below). `tests/world-blender.js` renders such a file (a rig with
   no `sd_sprite`) to keep this working.
Your `.blend` is never overwritten by the scripts. Delete it to get the procedural model back.

**Repainting a rendered sprite by hand**: render.py keeps your edited colour PNG and leaves its `_n.png` / `_r.png`
alone. If you change the *shape* (outline) of the frame, delete those two maps, or they will not fit (the packer
masks them to your shape and warns; without them the frame is lit flat and 0.8 rough).

## How the procedural sprites are made
- `models/realbody.py`: a realistic adult (~7.5 heads): one continuous body made with the Skin modifier, subdivided,
  weighted to the bones by distance (soft between neighbouring bones), materials per region (skin, shirt, pants,
  boots); a head with skull, jaw, nose, ears, eyes, brows and lips; **hair as real curves** (Blender's Curves object,
  so it can be combed in Sculpt mode): guide strands grown with stiffness against gravity, kept outside the head and
  shoulders, with clumped children ('poof', 'long', 'short', 'beard', 'flame').
- `models/human.py`: the rig (`make_rig`: root, hips, spine, chest, head, arms, legs, guitar bone, IK hands that stay
  on the guitar) and the guitars (V, offset, hollow, SG, strat, bass; `lefty`/`upside`).
- `models/characters.py`: the seven characters and their actions. Key poses 4 frames apart (`P()` vocabulary: root
  offset/fall/turn/squash, spine/chest/head, legs, arms, guitar); the sprite frames are sampled evenly between the
  keys (loops get a closing key), so there are smooth in-betweens. Death gibs hang on an `fx` bone scaled 0 -> 1.
- `models/props.py`: 14 props, one angle, camera pitched 0-35 degrees down; real text (Blender font) for signage.
- `lib/kit.py`: PBR materials (`mat(...)`: subsurface skin, clear-coat lacquer, metal, fabric bump, grime, roughness
  variation, patterns: stripes, plaid, checker, dots, noise, swirl, sunburst), primitives, metaballs, `text3d`.
- `lib/scene.py`: render settings (`sd_sprite` property), the orthographic eye-level camera orbiting in 45 degree
  steps (0 = the model's front, 2 = its left side, 4 = its back), `inject_aovs` (every Principled material's base
  colour and roughness are routed into `albedo` / `rough` passes at render time), `infer_spec` for models without
  `sd_sprite`, `auto_frame` (frame size measured over all angles and frames). Cycles CPU, 8 samples, no bounces,
  2x supersampling; passes: alpha, albedo, roughness, normal, AO, emission -> uncompressed EXR read by `lib/imgio.py`.
- `lib/post.py`: 2x2 area downscale (alpha-weighted), colour = albedo x AO + emission (no other lighting baked:
  the game lights the sprite through its normal and roughness maps), straight alpha with soft edges, colour bled
  under transparent pixels, camera-space normal map (x right, y up, z toward the viewer), greyscale roughness.
- `lib/protect.py`: the record `art/.placeholders.json` (merged under a lock file, shared with `tools/art/pix.js`).
  `SD_ART=<dir>` points everything at another art folder (used by `tests/world-blender.js`).

`sd_sprite` keys: `frame` [w, h] px, `ppu` (136 characters, 128 props), `angles` (8 or 1), `pitch`, `super` (2),
`samples`, `rig`, `actions` {anim: [timeline frames]}, `action_names` {anim: Blender action name}, `ao`,
`ao_distance`, `facing` (degrees, if the model does not face -Y).

## Timing (2 CPU cores, shared with other renders)
`render.py characters` (7 characters, 1,010 frames at ~200-360 px): about 25-30 minutes (1.3-2.5 s per frame; the
boss is the slowest). `render.py props`: about 20 s. `textures.py`: about 8 minutes for 33 textures; every texture tiles by construction (noise mapped onto a 4D torus,
whole pattern counts per unit, geometry repeated at the neighbouring offsets) and it prints a seam check per texture. `build.py all`:
about 10 s. One model: `render.py shredder`; one animation: `render.py shredder walk`.

## Adding a character
Write a builder in `models/characters.py` (copy one: proportions with `RB.dims`, materials, `outfit`, extra parts,
hair, actions, `char_spec()`), add it to `BUILDERS` and to `CHARACTERS` in `models/__init__.py`, add its
`SD.SPRITES` entry in `js/world/sprites.js`, then `python3 blender/render.py <name>` and `node tools/pack-assets.js`.
