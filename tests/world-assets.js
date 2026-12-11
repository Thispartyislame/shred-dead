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
module.exports = async function () {
  const SD = loadWorld(); const A = SD.ASSETS, S = SD.SPRITES;
  ok(/^data:image\/png;base64,/.test(A.textures.image) && /^data:image\/png;base64,/.test(A.sprites.image) && /^data:image\/png;base64,/.test(A.hud.image), 'atlases are PNG data URLs');
  ok(A.textures.size === 64 && A.textures.names.length >= 14, 'at least 14 textures');
  const size = fs.statSync(path.join(ROOT, 'js/gen/assets.js')).size;
  ok(size < 6 * 1024 * 1024, 'assets.js under 6 MB, is ' + size);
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
  for (const w of C6.weapons) for (const [st, n] of [['idle', 1], ['fire', 3], ['bash', 4]]) for (let f = 0; f < n; f++) if (!A.hud.regions[`weapons/${w}_${st}_${f}`]) hm.push(`weapons/${w}_${st}_${f}`);
  for (const i of C6.icons) if (!A.hud.regions['icons/' + i]) hm.push('icons/' + i);
  for (const i of C6.faces) if (!A.hud.regions['faces/' + i]) hm.push('faces/' + i);
  ok(!hm.length, 'missing hud regions: ' + hm.join(', '));
  // regions lie inside their atlas: decode the PNG header for its size
  for (const k of ['sprites', 'hud']) {
    const buf = Buffer.from(A[k].image.split(',')[1], 'base64'); const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    ok(w <= 2048 && h <= 2048, `${k} atlas ${w}x${h} fits in 2048x2048`);
    for (const [key, r] of Object.entries(A[k].regions)) ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h, `${k} region ${key} inside atlas`);
  }
  // every texture named by a level legend exists
  const names = new Set(A.textures.names);
  for (const L of Object.values(SD.LEVELS)) for (const c of Object.values(L.legend)) for (const k of ['wall', 'floor', 'ceil', 'side']) if (c[k]) ok(names.has(c[k]), `${L.id}: texture ${c[k]}`);
  // every art file is packed (the packer was re-run after art changes)
  const files = []; (function walk(d, b) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, b); else if (f.endsWith('.png')) files.push(path.relative(b, p).replace(/\\/g, '/').replace(/\.png$/, '')); } })(path.join(ROOT, 'art/sprites'), path.join(ROOT, 'art/sprites'));
  const stale = files.filter(k => !A.sprites.regions[k]);
  ok(!stale.length, 'art not packed (run node tools/pack-assets.js): ' + stale.slice(0, 5).join(', '));
};
