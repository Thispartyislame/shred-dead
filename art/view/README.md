# First-person instruments (view models)

What you see in your own hands: the instrument hanging on its strap, seen from your eyes looking down over it
(body lower right, neck running up-left, left hand round the neck, right hand over the strings).

## Files
`<weapon>/<state>_<n>.png` colour, `<weapon>/<state>_<n>_n.png` normal map (same size, same alpha),
`<weapon>/frames.json` = where each frame's top-left corner sits on the 640x360 screen at rest
(`{"idle_0": {"sx": 0, "sy": 180, "w": 672, "h": 212}, ...}`; `sx`/`sy` may be negative because the art runs
32 px past the screen edges so walk bob and turn sway never show an edge).

| weapon | states (frames) |
|---|---|
| `old_faithful` (battered red electric) | idle 2, fire 4, bash 5, raise 3 |
| `twang_gun` (banjo) | idle 2, fire 4, bash 5, raise 3 |
| `low_end` (bass) | idle 2, fire 4, bash 5, raise 3 |

Frames count from 0 with no gaps. `raise_0` is the lowest pose and the last raise frame equals idle. Fire is a strum
(strings flash), bash swings the body up at the screen. The HUD bar covers the bottom 40 px of the screen; idle and
fire keep the crosshair (screen centre) clear.

## Normal maps
RGB = normal * 0.5 + 0.5 in screen space: red = right, green = up, blue = toward you. Flat facing you is
(128, 128, 255). If you draw a frame by hand and skip its `_n.png`, it is lit flat.

## Making / changing them
Source: `art/blender/vm_<weapon>.blend` (open it in Blender; timeline markers name the frames).
- `python3 blender/viewmodels/build.py all` rebuilds the .blend files from the scripts (skips ones you changed).
- `python3 blender/viewmodels/render.py all` renders every marker into this folder (about 4 s per frame on 2 cores),
  then run `node tools/pack-assets.js`.
- Your own PNGs here are never overwritten: `art/.placeholders-view.json` remembers what the renderer wrote; a file
  that differs is kept (and its frames.json entry is left alone, so update it yourself if you change the size).
  Delete a PNG to get the render back.
