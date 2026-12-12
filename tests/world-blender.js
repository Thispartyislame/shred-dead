// World: the Blender sprite pipeline (blender/). Renders one small model headless into a temporary art folder
// (SD_ART) and checks the colour/normal/roughness set, then that Steve's edits are never overwritten: a hand-edited sprite PNG
// survives a re-render and a hand-edited .blend survives a rebuild. Skips (passes with a note) when the `bpy` Python
// module is not installed (pip install bpy). Nothing in the repo's art/ is touched.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { PNG } = require('pngjs');
const { check, ROOT } = require('./lib.js');

function py(args, env) {
  return execFileSync('python3', args, { cwd: ROOT, env: Object.assign({}, process.env, env), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
}
const sha = f => require('crypto').createHash('sha1').update(fs.readFileSync(f)).digest('hex');

module.exports = async function () {
  try { py(['-c', 'import bpy']); } catch (e) { console.log('    skip: python3 has no bpy module (pip install bpy); Blender pipeline not tested'); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-blender-'));
  const art = path.join(tmp, 'art'); fs.mkdirSync(art);
  const env = { SD_ART: art };
  try {
    // 1. render one prop headless to a separate folder: colour + normal map with the same shape
    const out = path.join(tmp, 'out');
    const log = py(['blender/render.py', 'crate', '--out', out], env);
    check(/crate: 1 frames/.test(log), 'render.py rendered the crate: ' + log.slice(-300));
    const c = PNG.sync.read(fs.readFileSync(path.join(out, 'crate/idle_0_0.png')));
    const n = PNG.sync.read(fs.readFileSync(path.join(out, 'crate/idle_0_0_n.png')));
    const rg = PNG.sync.read(fs.readFileSync(path.join(out, 'crate/idle_0_0_r.png')));
    check(c.width === n.width && c.height === n.height && rg.width === c.width && rg.height === c.height, 'normal and roughness maps are the colour PNG size');
    let px = 0, diff = 0, front = 0, bottom = 0, partial = 0;
    for (let i = 0; i < c.width * c.height; i++) {
      const a = c.data[i * 4 + 3], b = n.data[i * 4 + 3];
      if (a !== 0 && a !== 255) partial++;
      if (a !== b || a !== rg.data[i * 4 + 3]) diff++;
      if (!a) continue;
      px++;
      if (n.data[i * 4 + 2] > 160) front++;  // z toward the viewer
      if (Math.floor(i / c.width) === c.height - 1) bottom++;
    }
    check(px > 200, 'crate has pixels (' + px + ')');
    check(!diff, `normal alpha matches colour alpha (${diff} px differ)`);
    check(partial > 10, 'soft anti-aliased edges (HD: straight alpha with partial coverage)');
    check(front > px * 0.6, `normals mostly face the camera (${front}/${px})`);
    check(bottom > 0, 'feet (the crate\'s base) on the bottom row');
    // 2. render into the (temporary) art folder, edit the sprite by hand, render again: the edit survives
    py(['blender/render.py', 'crate'], env);
    const spr = path.join(art, 'sprites/crate/idle_0_0.png'), sprN = spr.replace('.png', '_n.png');
    check(fs.existsSync(spr.replace('.png', '_r.png')), 'roughness map written');
    const rec = JSON.parse(fs.readFileSync(path.join(art, '.placeholders.json'), 'utf8'));
    check(rec['sprites/crate/idle_0_0.png'] === sha(spr) && rec['blender/crate.blend'] === sha(path.join(art, 'blender/crate.blend')), 'generated PNG and .blend are recorded');
    const edited = PNG.sync.read(fs.readFileSync(spr)); edited.data[0] = 255; edited.data[3] = 255; // Steve paints a pixel
    fs.writeFileSync(spr, PNG.sync.write(edited));
    const mine = sha(spr), nBefore = sha(sprN);
    const log2 = py(['blender/render.py', 'crate'], env);
    check(sha(spr) === mine, 'a hand-edited sprite PNG is not overwritten by a re-render');
    check(sha(sprN) === nBefore, 'its normal map is left alone too');
    check(/hand-drawn frames kept/.test(log2), 'render.py reports the kept frame: ' + log2.slice(-200));
    // 3. a hand-edited .blend is not rebuilt from the script
    const blend = path.join(art, 'blender/crate.blend');
    fs.appendFileSync(blend, Buffer.from('steve was here'));
    const b0 = sha(blend);
    const log3 = py(['blender/build.py', 'crate'], env);
    check(sha(blend) === b0, 'a hand-edited .blend is not overwritten by build.py');
    check(/changed by hand; kept/.test(log3), 'build.py says it kept the .blend: ' + log3.slice(-200));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
