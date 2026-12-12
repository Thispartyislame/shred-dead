// Generates all placeholder art into art/ (node tools/gen-art.js [part...], parts: textures chars items hud).
// Never overwrites hand-drawn files: see tools/art/pix.js save(). Delete a PNG to get its placeholder back.
// Afterwards run: node tools/pack-assets.js
'use strict';
const pix = require('./art/pix');
const parts = process.argv.slice(2);
const want = p => !parts.length || parts.includes(p);
const prefixes = [];
// textures: from build 2 the 256x256 textures come from blender/textures.py; the old 64x64 placeholders are only made
// when asked for by name (node tools/gen-art.js textures), and then only for textures that do not exist yet
if (parts.includes('textures')) {
  const fs = require('fs'), path = require('path');
  const T = require('./art/textures');
  T.generate({ onlyMissing: (n) => !fs.existsSync(path.join(pix.ART, 'textures', n + '.png')) }); // (no stale removal here)
}
if (want('chars')) {
  const { CHARS, frame } = require('./art/characters');
  const { ground } = require('./art/items'); // feet on the bottom row
  for (const name of Object.keys(CHARS)) {
    if (pix.blenderOwns(name)) continue; // art/blender/<name>.blend exists: blender/render.py makes this sprite
    const C = CHARS[name];
    for (const anim of Object.keys(C.anims)) for (let a = 0; a <= 4; a++) for (let f = 0; f < C.anims[anim].frames; f++)
      pix.save(`sprites/${name}/${anim}_${a}_${f}.png`, ground(frame(name, anim, a, f)));
    prefixes.push(`sprites/${name}/`);
  }
}
if (want('items')) { prefixes.push(...require('./art/items').generate()); }
if (want('hud')) { require('./art/hud').generate(); prefixes.push('hud/'); }
const s = pix.finish(prefixes);
console.log(`placeholders: ${s.wrote} written, ${s.same} unchanged, ${s.kept} hand-drawn kept, ${s.removed} stale removed`);
