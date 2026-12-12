# Blender sprite pipeline (owned by dev-world)

Models for the 8-angle characters and the props are built by Python, saved as `art/blender/<name>.blend`, and rendered
to pixel-art sprites with matching normal maps. Every script runs both ways:

    python3 blender/<script>.py <args>                              # pip install bpy (Blender as a Python module)
    blender -b [art/blender/x.blend] --python blender/<script>.py -- <args>   # a desktop Blender, e.g. on Windows

| script | does |
|---|---|
| `build.py <name...\|all\|characters\|props>` | builds the model from `models/` and saves `art/blender/<name>.blend` (never over a `.blend` Steve changed) |
| `render.py <name...\|all> [anim...] [--out DIR] [--samples N] [--angles 0,2] [--frames N] [--rebuild]` | renders `.blend` -> `art/sprites/<name>/<anim>_<angle>_<frame>.png` + `_n.png` (builds a missing `.blend` first); `--out` writes elsewhere and records nothing |
| `viewmodels/` | first-person instruments (the other dev-world builder; uses its own record `art/.placeholders-view.json`) |

## How a sprite is made
- `models/human.py`: shared humanoid. Proportions -> armature (`rig`) with rigid, chunky body parts parented to bones
  (capsules/ellipsoids with smooth shading; hair and puddles are metaballs turned into meshes), guitars (`guitar()`,
  bodies as bevelled slabs: V, offset, hollow, SG, strat, bass; `lefty`/`upside` flags) and IK hands that stay on the
  guitar wherever its bone goes. Vertical bones have a pinned roll so the pose numbers mean the same on every rig.
- `models/characters.py`: the 7 characters and their actions (`P()` pose vocabulary: root offset/fall/turn/squash,
  spine/chest/head lean-twist-tilt, legs swing/knee/spread, arms when IK is off, guitar bone). Death gibs (puddles,
  wig, beanie, fedora, stars, ash pile, bonfire) hang on an `fx` bone that is scaled from 0 to 1.
- `models/props.py`: the props, one angle, mostly a camera pitched 10-35 degrees down. Lettering uses
  `kit.pixel_text` (the 3x5 pixel font as blocks on the sprite's pixel grid, so it stays crisp).
- `models/__init__.py`: the registry. `KEEP_BUILD1` lists the sprites where the build-1 pixel art is kept (with the
  reason); `all` skips them, but they can still be built and rendered by name.
- `lib/scene.py`: render settings and the orthographic eye-level camera orbiting at 45 degree steps (angle 0 = the
  model's front, 2 = its left side, 4 = its back). Cycles CPU, 4 samples, no bounces, box filter, at 4x the sprite size;
  passes: alpha, diffuse colour, normal, ambient occlusion, emission, depth -> uncompressed multilayer EXR, read by
  `lib/imgio.py` (numpy only, so it also works in Blender's own Python).
- `lib/post.py`: 4x4 area downscale; colour = albedo x (gentle baked key light + ambient occlusion) + emission;
  dark lines where a part sits in front of another; one palette per sprite (k-means in Oklab over all its frames,
  saved to `art/blender/palettes/<name>.png`); 1 px `#140c1c` outline; hard alpha. Normal map in camera space (x right,
  y up, z toward the viewer; outline pixels point outward), x/y snapped to 1/8 steps, same alpha as the colour.
- `lib/protect.py`: the shared record `art/.placeholders.json` (merged under a lock file, also used by
  `tools/art/pix.js`). `SD_ART=<dir>` points everything at another art folder (used by `tests/world-blender.js`).

Render settings per model live in the `.blend` as the scene custom property `sd_sprite` (JSON): `frame` [w, h] px,
`ppu` (80), `angles` (8 or 1), `pitch`, `palette`, `super` (4), `rig`, `actions` {anim: [timeline frames]}, `outline`,
`lines`, `light`, `shade`, `ao`, `normal_step`. Changing a default in `lib/scene.py` only affects rebuilt `.blend`s.

## Timing (2 CPU cores)
Full `render.py all` (19 models, 498 frames): about 2.5-3.5 minutes. Per character 15-30 s, the boss about 60 s,
props under a second each (the van ~1 s). `build.py all` takes ~5 s.

## Adding a character
Write a builder in `models/characters.py` (copy one; set proportions, materials, extra parts, actions, `char_spec`),
add it to `BUILDERS` and to `CHARACTERS` in `models/__init__.py`, add its `SD.SPRITES` entry in `js/world/sprites.js`,
then `python3 blender/render.py <name>` and `node tools/pack-assets.js`.
