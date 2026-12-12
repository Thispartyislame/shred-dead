// World in the browser: gig loads with no page errors, every spawned entity's sprite has packed frames, and the
// stage / dance floor / bar / alley views are lit and colourful. Screenshots go to /tmp/shred-world-test/.
const fs = require('fs');
const { PNG } = require('pngjs');
const { open, check } = require('./lib.js');
const OUT = '/tmp/shred-world-test';
function stats(dataUrl) {
  const png = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64'));
  const colours = new Set(); let lum = 0, magenta = 0; const n = png.width * png.height;
  for (let i = 0; i < n * 4; i += 4) {
    const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
    colours.add((r >> 3) << 10 | (g >> 3) << 5 | (b >> 3)); lum += (r + g + b) / 3;
    if (r > 240 && g < 20 && b > 240) magenta++;
  }
  return { colours: colours.size, lum: lum / n, magenta };
}
module.exports = async function () {
  fs.mkdirSync(OUT, { recursive: true });
  for (const mobile of [false, true]) await look(mobile); // PC and the mobile profile (C10: lite pack, touch)
};
async function look(mobile) {
  const o = await open(mobile ? { mobile: true } : {});
  try {
    const { page, errors } = o;
    const info = await page.evaluate(() => {
      const regs = SD.ASSETS.sprites.regions, bad = [];
      for (const e of SD.world.entities) if (e.sprite) {
        const d = SD.SPRITES[e.sprite]; if (!d) { bad.push(e.sprite + ' (no SD.SPRITES entry)'); continue; }
        const a = d.anims[e.anim || 'idle']; if (!a) { bad.push(e.sprite + '.' + e.anim + ' (no anim)'); continue; }
        for (let f = 0; f < a.frames; f++) if (!regs[e.sprite + '/' + (e.anim || 'idle') + '_0_' + f]) bad.push(e.sprite + '/' + e.anim + '_0_' + f);
      }
      return { level: SD.world.level.id, n: SD.world.entities.length, bad, tex: SD.ASSETS.textures.names.length };
    });
    check(info.level === 'gig', 'gig is the test level, got ' + info.level);
    check(info.n > 40, 'level things spawned (' + info.n + ')');
    check(!info.bad.length, 'entities without packed frames: ' + info.bad.join(', '));
    const views = { stage: [23.5, 15.3, Math.PI / 2, -0.05], dance: [23.5, 28.5, -Math.PI / 2, 0.1], bar: [34, 24, 0, 0], alley: [44.5, 30, -Math.PI / 2, 0], dock: [33.5, 6.5, 0, 0] };
    for (const [name, v] of Object.entries(views)) {
      await page.evaluate(v => { SD.debug.teleport(v[0], v[1], v[2], v[3]); SD.debug.step(50); }, v);
      const url = await page.evaluate(() => SD.debug.shot({ hud: false }));
      fs.writeFileSync(`${OUT}/${mobile ? 'mobile-' : ''}${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
      const s = stats(url);
      check(s.colours > 60, `${mobile ? 'mobile ' : ''}${name}: only ${s.colours} colours (flat or blank?)`);
      check(s.lum > 6, `${name}: too dark (mean ${s.lum.toFixed(1)})`);
      check(s.magenta < 50, `${name}: ${s.magenta} magenta pixels (missing art?)`);
    }
    if (mobile) check(await page.evaluate(() => SD.ASSETS.tier === 'lite'), 'mobile profile loads the lite pack');
    // GPU memory as the engine allocates it (atlases + render targets) within the pack's budget (CLAUDE.md, C10)
    const mem = await page.evaluate(() => SD.engine.stats && SD.engine.stats.mem);
    if (mem) {
      console.log(`    ${mobile ? 'mobile' : 'pc'} GPU memory: ${JSON.stringify(mem)}`);
      check(mem.total <= (mobile ? 128 : 384), `${mobile ? 'mobile' : 'PC'} GPU memory ${mem.total} MB over budget`);
    }
    check(!errors.length, (mobile ? 'mobile ' : '') + 'page errors: ' + errors.join(' | '));
  } finally { await o.close(); }
}
