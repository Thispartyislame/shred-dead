# Tools (owned by dev-world)

Node only, run from the repo root (`npm install` once for `pngjs`).

- `node tools/gen-art.js [textures|chars|items|hud]`: draws the placeholder art into `art/` (see `art/README.md`).
  Never overwrites hand-drawn files (tracked in `art/.placeholders.json`); deletes placeholders it no longer makes.
  Deterministic: running it twice changes nothing. Leaves alone every sprite that has an `art/blender/<name>.blend`
  (those are rendered by `blender/render.py`, see `blender/README.md`), and makes `art/hud/weapons/` only while
  `art/view/` is empty.
  - `art/pix.js` pixel canvas, palette ramps, 3x5 font, safe `save()`
  - `art/doll.js` 3D "paper doll" rasteriser used for the 8-angle characters
  - `art/characters.js` enemies, boss, band: skeleton, outfits, poses per anim, death endings
  - `art/instruments.js` guitar/banjo/bass shapes shared by characters, pickups and the HUD
  - `art/textures.js`, `art/items.js`, `art/hud.js`
- `node tools/pack-assets.js`: packs `art/` and `audio/` into `js/gen/assets.js` (contract C6, build-2 layout). Run
  after any art change. Sprite and view atlases as pages of at most 2048x2048 (all one size) with matching normal-map
  pages (`<name>_n.png`; missing -> flat; a mismatched shape is masked and warned about), texture colour + normal
  strips (a texture without `_n.png` gets one derived from its brightness), view regions with their screen position
  from `art/view/<weapon>/frames.json` (frames cropped on all sides, `sx/sy` moved to match, negatives kept), HUD
  icons/faces. Picks up new files by name, shares identical frames, warns on odd names or texture sizes.
- `node tools/check-level.js [levelId...]`: checks levels (reachability with keys/doors/lifts/hops, key before its door,
  exit and secrets reachable, things/spawners/lights not in walls, textures exist, flow/wave references).
  Nonzero exit on errors. Also `require`-able (`check(level, textureNames)`, `loadWorld()`), used by `tests/world-level.js`.
- `node tools/render-map.js [levelId] [out.png]`: top-down picture of a level with things, lights and spawners.
- `node tools/contact-sheet.js [outDir] [filter]`: contact sheets of sprites, HUD and textures for eyeballing
  (colour PNGs only).
- Blender models and sprite renders: `blender/` (`build.py`, `render.py`), documented in `blender/README.md`.
