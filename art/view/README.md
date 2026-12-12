# First-person instruments (view models)

What you see in your own hands: the instrument hanging on its strap, seen from your eyes looking down over it
(body lower right, neck running up-left, left hand round the neck, right hand over the strings). Realistic renders
(PBR) per the art bible; the game lights them with its own lights.

## Files
For every frame `<weapon>/<state>_<n>`:
- `<state>_<n>.png` colour = albedo x ambient occlusion (no light baked in), straight alpha with soft edges
- `<state>_<n>_n.png` normal map, same size and alpha: RGB = normal * 0.5 + 0.5 in screen space
  (red = right, green = up, blue = toward you; flat facing you = 128,128,255)
- `<state>_<n>_r.png` roughness, same size and alpha (grey: black = mirror, white = fully rough)
- `<weapon>/frames.json`: where each frame's top-left corner sits on the 1280x720 reference screen at rest,
  `{"idle_0": {"sx": 457, "sy": 467, "w": 804, "h": 225}, ...}` (sx/sy may be negative; the art runs past the right
  edge and under the HUD bar so bob and sway never show an edge).

| weapon | states (frames) |
|---|---|
| `old_faithful` (battered red electric) | idle 1, fire 4, bash 5, raise 3 |
| `twang_gun` (banjo) | idle 1, fire 4, bash 5, raise 3 |
| `low_end` (bass) | idle 1, fire 4, bash 5, raise 3 |

The HUD adds the breathing bob to idle. Frame counts are kept low for the GPU budget (each 1280x720 frame is big);
the .blend has more key poses, so a frame can be added back by adding a timeline marker and re-rendering.

Frames count from 0 with no gaps. `raise_0` is the lowest pose and the last raise frame equals idle. Fire is a strum
(strings flash), bash swings the body up at the screen. Idle and fire keep the upper ~55% of the screen and the
crosshair clear, and the neck stays below y ~530 so close enemies are not hidden behind it. If you draw a frame by hand and skip its `_n`/`_r`, it is lit flat with default roughness.

## Making / changing them
Source: `art/blender/vm_<weapon>.blend` (open it in Blender). Poses are keyframes on the `Instrument` empty and
`PickArm`; the rendered frames are the **timeline markers** (`idle_0`, `fire_3`, ...), so you can re-pose, move
markers or add more (keep the numbering). Materials are ordinary Principled BSDFs; the renderer reads their Base
Color, Roughness and Normal inputs (procedural detail included).
- `python3 blender/viewmodels/build.py all` rebuilds the .blend files from the scripts (skips ones you changed).
- `python3 blender/viewmodels/render.py all` renders every marker into this folder (about 10-30 s per frame on
  2 shared cores), then run `node tools/pack-assets.js`.
- Your own PNGs here are never overwritten: `art/.placeholders-view.json` remembers what the renderer wrote; a file
  that differs is kept (and its frames.json entry is left alone, so update it yourself if you change the size).
  Delete a PNG to get the render back.
