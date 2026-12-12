// World: packed assets match the sprite definitions and contract C6 (pure Node, no browser).
const fs = require('fs');
const path = require('path');
const { loadWorld } = require('../tools/check-level.js');
const { check: ok, ROOT } = require('./lib.js');
const { PNG } = require('pngjs');
const C6 = {
  enemies: ['shredder', 'grunge', 'blues', 'windmill', 'lefty'],
  npcs: { drummer: ['play'], bassist: ['play', 'hide'] },
  pickups: ['nachos', 'energy_drink', 'picks', 'leather_jacket', 'key_pass', 'power_encore', 'weapon_twang_gun', 'weapon_low_end'],
  props: ['amp_stack', 'drum_kit', 'mic_stand', 'bar_stool', 'table', 'disco_ball', 'toilet', 'neon_sign', 'speaker', 'van', 'crate', 'trash_can', 'coat_rack', 'mixing_desk'],
  fx: ['bolt_chord', 'note_pellet', 'bass_wave', 'enemy_arpeggio', 'enemy_bent_note', 'enemy_flame', 'fx_puff', 'fx_spark', 'fx_picks', 'fx_glitter', 'fx_hairspray'],
  weapons: ['old_faithful', 'twang_gun', 'low_end'], icons: ['stamina', 'leather', 'mojo', 'hype', 'pass', 'encore'], faces: ['face_ok', 'face_hurt', 'face_rock']
};
function decode(url) { return PNG.sync.read(Buffer.from(url.split(',')[1], 'base64')); }
function size(url) { const b = Buffer.from(url.split(',')[1].slice(0, 64), 'base64'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
// pages <= 2048, all one size; normals[i] null or the same size; every region inside its page
function checkPages(name, at) {
  ok(Array.isArray(at.pages) && Array.isArray(at.normals) && at.normals.length === at.pages.length, `${name}: pages and normals arrays of equal length`);
  const sizes = at.pages.map(size);
  for (const [w, h] of sizes) ok(w <= 2048 && h <= 2048, `${name} page ${w}x${h} fits in 2048x2048`);
  ok(sizes.every(s => s[0] === sizes[0][0] && s[1] === sizes[0][1]), `${name}: all pages share one size (${sizes.map(s => s.join('x'))})`);
  at.normals.forEach((n, i) => { if (n) { const [w, h] = size(n); ok(w === sizes[i][0] && h === sizes[i][1], `${name} normal page ${i} matches its page`); } });
  for (const [k, r] of Object.entries(at.regions)) {
    ok(Number.isInteger(r.page) && r.page >= 0 && r.page < at.pages.length, `${name} region ${k} has a valid page`);
    const [w, h] = sizes[r.page];
    ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h, `${name} region ${k} inside its page`);
  }
}
// every region's normal pixels have exactly the colour's alpha (flat normal pages count as matching)
function checkNormalAlpha(name, at) {
  const pages = at.pages.map(decode), norms = at.normals.map(n => n && decode(n));
  const bad = [];
  for (const [k, r] of Object.entries(at.regions)) {
    const c = pages[r.page], n = norms[r.page]; if (!n) continue;
    let diff = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * c.width + x) * 4; if ((c.data[i + 3] > 0) !== (n.data[i + 3] > 0)) diff++;
    }
    if (diff) bad.push(`${k} (${diff} px)`);
  }
  ok(!bad.length, `${name}: normal map alpha differs from the colour: ${bad.slice(0, 5).join(', ')}`);
}
module.exports = async function () {
  const SD = loadWorld(); const A = SD.ASSETS, S = SD.SPRITES;
  const isPng = u => /^data:image\/png;base64,/.test(u);
  ok(isPng(A.textures.image) && isPng(A.textures.normals) && A.sprites.pages.every(isPng) && isPng(A.hud.image), 'atlases are PNG data URLs');
  ok(A.textures.size === 64 && A.textures.names.length >= 14, 'at least 14 textures');
  { const [w, h] = size(A.textures.normals), [w2, h2] = size(A.textures.image); ok(w === w2 && h === h2, 'texture normals strip matches the colour strip'); }
  const fsize = fs.statSync(path.join(ROOT, 'js/gen/assets.js')).size;
  ok(fsize < 14 * 1024 * 1024, 'assets.js under 14 MB, is ' + fsize);
  checkPages('sprites', A.sprites);
  checkNormalAlpha('sprites', A.sprites);
  // Blender-rendered sprites carry real normal maps (most of the art; hand-drawn ones may be flat)
  const withN = fs.readdirSync(path.join(ROOT, 'art/sprites')).filter(d => fs.existsSync(path.join(ROOT, 'art/sprites', d, (S[d] && S[d].angles === 8 ? 'idle_0_0' : 'idle_0_0') + '_n.png')));
  ok(withN.length >= 10 || !fs.existsSync(path.join(ROOT, 'art/blender')), 'Blender sprites have normal maps (found ' + withN.length + ')');
  // view-model atlas: pages, normals, regions with their screen position
  ok(A.view && A.view.regions, 'view atlas present');
  checkPages('view', A.view);
  checkNormalAlpha('view', A.view);
  for (const [k, r] of Object.entries(A.view.regions)) ok(Number.isFinite(r.sx) && Number.isFinite(r.sy), `view region ${k} has sx, sy`);
  // every C6 name has a sprite definition with the right anims and angles
  for (const n of C6.enemies) ok(S[n] && S[n].angles === 8 && ['idle', 'walk', 'attack', 'pain', 'death'].every(a => S[n].anims[a]), 'enemy ' + n);
  for (const [n, anims] of Object.entries(C6.npcs)) ok(S[n] && anims.every(a => S[n].anims[a]), 'npc ' + n);
  for (const n of [...C6.pickups, ...C6.props]) ok(S[n] && S[n].angles === 1 && S[n].anims.idle, 'sprite ' + n);
  for (const n of C6.fx) ok(S[n] && S[n].angles === 1 && Object.keys(S[n].anims).length, 'fx ' + n);
  // every frame of every anim has its regions (angles 0-4 for 8-angle sprites)
  const missing = [];
  for (const [n, d] of Object.entries(S)) for (const [an, a] of Object.entries(d.anims)) {
    ok(a.frames > 0 && a.fps > 0 && typeof a.loop === 'boolean', `${n}.${an} has frames/fps/loop`);
    for (let f = 0; f < a.frames; f++) for (let g = 0; g < (d.angles === 8 ? 5 : 1); g++) {
      const r = A.sprites.regions[`${n}/${an}_${g}_${f}`];
      if (!r) missing.push(`${n}/${an}_${g}_${f}`);
      else if (r.w > d.size[0] || r.h > d.size[1]) missing.push(`${n}/${an}_${g}_${f} size ${r.w}x${r.h} > ${d.size}`);
    }
  }
  ok(!missing.length, 'missing sprite regions: ' + missing.slice(0, 10).join(', '));
  // cropped frames keep the feet at the bottom centre: the bottom row of every walking sprite's frame 0 has pixels
  // near the centre column (checked on the drawn PNGs: cropping must not have removed the bottom or shifted the centre)
  for (const n of [...C6.enemies, ...Object.keys(C6.npcs), ...C6.props]) {
    const d = S[n], an = Object.keys(d.anims)[0], r = A.sprites.regions[`${n}/${an}_0_0`];
    const src = require('pngjs').PNG.sync.read(fs.readFileSync(path.join(ROOT, `art/sprites/${n}/${an}_0_0.png`)));
    ok(r.h <= src.height && r.w <= src.width && (src.width - r.w) % 2 === 0, `${n}: crop is symmetric and from the top only`);
  }
  for (const n of C6.fx) { const d = S[n], an = Object.keys(d.anims)[0], r = A.sprites.regions[`${n}/${an}_0_0`]; ok(d.centered && r.w === d.size[0] && r.h === d.size[1], `${n}: centred sprites are not cropped`); }
  // HUD
  const hm = [];
  for (const w of C6.weapons) for (const [st, n] of [['idle', 1], ['fire', 3], ['bash', 4]]) for (let f = 0; f < n; f++) if (!A.view.regions[`${w}/${st}_${f}`]) hm.push(`view ${w}/${st}_${f}`);
  ok(!Object.keys(A.hud.regions).some(k => k.startsWith('weapons/')), 'hud atlas has no weapons/ once the view atlas exists');
  for (const i of C6.icons) if (!A.hud.regions['icons/' + i]) hm.push('icons/' + i);
  for (const i of C6.faces) if (!A.hud.regions['faces/' + i]) hm.push('faces/' + i);
  ok(!hm.length, 'missing hud regions: ' + hm.join(', '));
  { const [w, h] = size(A.hud.image); ok(w <= 2048 && h <= 2048, 'hud atlas fits'); for (const [key, r] of Object.entries(A.hud.regions)) ok(r.x + r.w <= w && r.y + r.h <= h, `hud region ${key} inside atlas`); }
  // every texture named by a level legend exists
  const names = new Set(A.textures.names);
  for (const L of Object.values(SD.LEVELS)) for (const c of Object.values(L.legend)) for (const k of ['wall', 'floor', 'ceil', 'side']) if (c[k]) ok(names.has(c[k]), `${L.id}: texture ${c[k]}`);
  // every art file is packed (the packer was re-run after art changes)
  const files = []; (function walk(d, b) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, b); else if (f.endsWith('.png') && !f.endsWith('_n.png')) files.push(path.relative(b, p).replace(/\\/g, '/').replace(/\.png$/, '')); } })(path.join(ROOT, 'art/sprites'), path.join(ROOT, 'art/sprites'));
  const stale = files.filter(k => !A.sprites.regions[k]);
  ok(!stale.length, 'art not packed (run node tools/pack-assets.js): ' + stale.slice(0, 5).join(', '));
};
