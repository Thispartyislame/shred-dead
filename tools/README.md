# Tools (owned by dev-world)

Node only, run from the repo root (`npm install` once for `pngjs`).

- `node tools/gen-art.js [textures|chars|items|hud]`: draws the placeholder art into `art/` (see `art/README.md`).
  Never overwrites hand-drawn files (tracked in `art/.placeholders.json`); deletes placeholders it no longer makes.
  Deterministic: running it twice changes nothing. Leaves alone every sprite that has an `art/blender/<name>.blend`
  (those are rendered by `blender/render.py`, see `blender/README.md`), and makes `art/hud/weapons/` only while
  `art/view/` is empty. Textures come from `blender/textures.py` now: `gen-art.js textures` only fills in a texture
  that does not exist at all (64x64 pixel-art fallback).
  - `art/pix.js` pixel canvas, palette ramps, 3x5 font, safe `save()`
  - `art/doll.js` 3D "paper doll" rasteriser used for the 8-angle characters
  - `art/characters.js` enemies, boss, band: skeleton, outfits, poses per anim, death endings
  - `art/instruments.js` guitar/banjo/bass shapes shared by characters, pickups and the HUD
  - `art/textures.js`, `art/items.js`, `art/hud.js`
- `node tools/pack-assets.js`: packs `art/` and `audio/` into `js/gen/assets.js` (PC) and `js/gen/assets-lite.js`
  (mobile, every page at half size, same regions; C6/C10). Run after any art change. Sprite and view atlases as pages
  of at most 2048x2048 (one size per atlas, `ref`, 16 px gutters, frames on even pixels) with normal and roughness
  pages (`_n.png` / `_r.png`; missing -> flat / 0.8; a mismatched shape is masked with a warning); 256x256 texture
  strips (colour, normals - derived from brightness when missing - and roughness); view regions with their 1280x720
  screen position from `art/view/<weapon>/frames.json` (frames cropped, sx/sy moved to match, negatives kept); HUD
  icons/faces. WebP via `sharp` (devDependency; PNG without it). Prints download size and GPU memory (with
  mipmaps) of both packs against their budgets and writes `js/gen/assets-report.json`.
- `node tools/check-level.js [levelId...]`: checks levels (reachability with keys/doors/lifts/hops, key before its door,
  exit and secrets reachable, things/spawners/lights not in walls, textures exist, flow/wave references).
  Nonzero exit on errors. Also `require`-able (`check(level, textureNames)`, `loadWorld()`), used by `tests/world-level.js`.
- `node tools/render-map.js [levelId] [out.png]`: top-down picture of a level with things, lights and spawners.
- `node tools/contact-sheet.js [outDir] [filter]`: contact sheets of sprites, HUD and textures for eyeballing
  (colour PNGs only).
- Blender models, sprite renders and the 256x256 textures: `blender/` (`build.py`, `render.py`, `textures.py`),
  documented in `blender/README.md`.
