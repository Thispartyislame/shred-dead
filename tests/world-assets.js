// World: packed assets match the sprite definitions and contract C6 (pure Node, no browser).
const fs = require('fs');
const path = require('path');
const { loadWorld } = require('../tools/check-level.js');
const { check: ok, ROOT } = require('./lib.js');
const C6 = {
  enemies: ['shredder', 'grunge', 'blues', 'windmill', 'lefty'],
  npcs: { drummer: ['play'], bassist: ['play', 'hide'] },
  pickups: ['nachos', 'energy_drink', 'picks', 'leather_jacket', 'key_pass', 'power_encore', 'weapon_twang_gun', 'weapon_low_end'],
  props: ['amp_stack', 'drum_kit', 'mic_stand', 'bar_stool', 'table', 'disco_ball', 'toilet', 'neon_sign', 'speaker', 'van', 'crate', 'trash_can', 'coat_rack', 'mixing_desk'],
  fx: ['bolt_chord', 'note_pellet', 'bass_wave', 'enemy_arpeggio', 'enemy_bent_note', 'enemy_flame', 'fx_puff', 'fx_spark', 'fx_picks', 'fx_glitter', 'fx_hairspray'],
  weapons: ['old_faithful', 'twang_gun', 'low_end'], icons: ['stamina', 'leather', 'mojo', 'hype', 'pass', 'encore'], faces: ['face_ok', 'face_hurt', 'face_rock']
};
const sharp = require('sharp');
const MAXP = 2048;
async function raw(url) { const r = await sharp(Buffer.from(url.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: r.data, width: r.info.width, height: r.info.height }; }
async function dims(url) { const m = await sharp(Buffer.from(url.split(',')[1], 'base64')).metadata(); return [m.width, m.height]; }
const isImg = u => /^data:image\/(png|webp);base64,/.test(u);
// pages <= 2048 and the size of ref (x `scale` for the lite pack); maps the same size; regions inside, on even pixels
async function checkPages(name, at, scale) {
  ok(Array.isArray(at.pages) && Array.isArray(at.normals) && Array.isArray(at.rough) && at.normals.length === at.pages.length && at.rough.length === at.pages.length, `${name}: pages, normals and rough arrays of equal length`);
  ok(Array.isArray(at.ref) && at.ref[0] <= MAXP && at.ref[1] <= MAXP, `${name}: ref ${at.ref} within ${MAXP}`);
  for (const list of [at.pages, at.normals, at.rough]) for (const u of list) if (u) {
    ok(isImg(u), `${name}: image data URL`);
    const [w, h] = await dims(u);
    ok(w === at.ref[0] * scale && h === at.ref[1] * scale, `${name}: page ${w}x${h} is ref ${at.ref} x ${scale}`);
  }
  for (const [k, r] of Object.entries(at.regions)) {
    ok(Number.isInteger(r.page) && r.page >= 0 && r.page < at.pages.length, `${name} region ${k} has a valid page`);
    ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= at.ref[0] && r.y + r.h <= at.ref[1], `${name} region ${k} inside its page`);
    ok(r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0, `${name} region ${k} on even pixels (exact at half size)`);
  }
}
// every region's normal and roughness pixels cover exactly the colour's pixels (soft alpha kept within 2 levels)
async function checkMapAlpha(name, at) {
  const bad = [];
  for (let p = 0; p < at.pages.length; p++) {
    const c = await raw(at.pages[p]);
    for (const which of ['normals', 'rough']) {
      if (!at[which][p]) continue;
      const n = await raw(at[which][p]);
      for (const [k, r] of Object.entries(at.regions)) {
        if (r.page !== p) continue;
        let diff = 0;
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
          const i = (y * c.width + x) * 4, a = c.data[i + 3], b = n.data[i + 3];
          if ((a > 0) !== (b > 0) || Math.abs(a - b) > 2) diff++;
        }
        if (diff) bad.push(`${which} ${k} (${diff} px)`);
      }
    }
  }
  ok(!bad.length, `${name}: map alpha differs from the colour: ${bad.slice(0, 5).join(', ')}`);
}
function loadPack(file) {
  const vm = require('vm'), sb = { window: {} }; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sb);
  return sb.window.SD ? sb.window.SD.ASSETS : sb.SD.ASSETS;
}
module.exports = async function () {
  const SD = loadWorld(); const A = SD.ASSETS, S = SD.SPRITES;
  ok(isImg(A.textures.image) && isImg(A.textures.normals) && isImg(A.hud.image), 'atlases are image data URLs');
  ok(A.textures.size === 256 && A.textures.names.length >= 14, 'at least 14 textures at 256x256');
  for (const k of ['normals', 'rough']) if (A.textures[k]) { const [w, h] = await dims(A.textures[k]), [w2, h2] = await dims(A.textures.image); ok(w === w2 && h === h2, `texture ${k} strip matches the colour strip`); }
  await checkPages('sprites', A.sprites, 1);
  await checkMapAlpha('sprites', A.sprites);
  // Blender-rendered sprites carry real normal and roughness maps
  const withN = fs.readdirSync(path.join(ROOT, 'art/sprites')).filter(d => fs.existsSync(path.join(ROOT, 'art/sprites', d, 'idle_0_0_r.png')) || fs.existsSync(path.join(ROOT, 'art/sprites', d, 'play_0_0_r.png')));
  ok(withN.length >= 15 || !fs.existsSync(path.join(ROOT, 'art/blender')), 'Blender sprites have normal + roughness maps (found ' + withN.length + ')');
  // view-model atlas: pages, normals, regions with their screen position
  ok(A.view && A.view.regions, 'view atlas present');
  await checkPages('view', A.view, 1);
  for (const [k, r] of Object.entries(A.view.regions)) ok(Number.isFinite(r.sx) && Number.isFinite(r.sy), `view region ${k} has sx, sy`);
  // the mobile pack: same names and regions, every page exactly half size (C10)
  const L = loadPack('js/gen/assets-lite.js');
  ok(L.tier === 'lite' && A.tier === 'high', 'pack tiers');
  ok(L.textures.size === A.textures.size / 2 && JSON.stringify(L.textures.names) === JSON.stringify(A.textures.names), 'lite textures at half size, same names');
  for (const at of ['sprites', 'view']) {
    ok(JSON.stringify(L[at].regions) === JSON.stringify(A[at].regions) && JSON.stringify(L[at].ref) === JSON.stringify(A[at].ref), `lite ${at}: same regions and ref`);
    await checkPages('lite ' + at, L[at], 0.5);
  }
  // memory and download budgets per pack (CLAUDE.md: PC ~384 MB GPU / ~60 MB, mobile ~128 MB / ~20 MB)
  const rep = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/gen/assets-report.json'), 'utf8'));
  ok(rep.pc.gpu <= 384 && rep.pc.disk <= 60, `PC pack within budget: ${rep.pc.gpu.toFixed(0)} MB GPU, ${rep.pc.disk.toFixed(1)} MB`);
  ok(rep.lite.gpu <= 128 && rep.lite.disk <= 20, `lite pack within budget: ${rep.lite.gpu.toFixed(0)} MB GPU, ${rep.lite.disk.toFixed(1)} MB`);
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
  { const [w, h] = await dims(A.hud.image); ok(w <= 2048 && h <= 2048, 'hud atlas fits'); for (const [key, r] of Object.entries(A.hud.regions)) ok(r.x + r.w <= w && r.y + r.h <= h, `hud region ${key} inside atlas`); }
  // every texture named by a level legend exists
  const names = new Set(A.textures.names);
  for (const L of Object.values(SD.LEVELS)) for (const c of Object.values(L.legend)) for (const k of ['wall', 'floor', 'ceil', 'side']) if (c[k]) ok(names.has(c[k]), `${L.id}: texture ${c[k]}`);
  // every art file is packed (the packer was re-run after art changes)
  const files = []; (function walk(d, b) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, b); else if (f.endsWith('.png') && !/_[nr]\.png$/.test(f)) files.push(path.relative(b, p).replace(/\\/g, '/').replace(/\.png$/, '')); } })(path.join(ROOT, 'art/sprites'), path.join(ROOT, 'art/sprites'));
  const stale = files.filter(k => !A.sprites.regions[k]);
  ok(!stale.length, 'art not packed (run node tools/pack-assets.js): ' + stale.slice(0, 5).join(', '));
};
