// Build 2 atlas layout and normal-mapped lighting (contracts C6, C9): sprites on a second atlas page render, texture and
// sprite normal maps turn toward the light that brightens them (walls, floors, sprites, mirrored frames), null normal
// pages are flat, the view model is drawn after the world and lit by the room (light masks respected, muzzle flash),
// and the build-1 layout still loads. Test art is procedural (made in the page). Screenshots: /tmp/shred-engine/b2-*.
const H = require('./engine-setup.js');
const { check } = H;

// Room A x 1..9, y 1..7 (north wall 'tiltu', floor 'tiltv'); wall at x=10; room B x 11..13.
const LEVEL = {
  id: 'normaltest', name: 'Normal Test', song: { bpm: 120, key: 'E', mode: 'minor', chords: ['Em'] },
  fog: { color: [0.02, 0.02, 0.03], density: 0.01 }, ambient: [0.14, 0.14, 0.14],
  legend: {
    '#': { solid: true, wall: 'white' }, 'U': { solid: true, wall: 'tiltu' },
    '.': { floor: 'tiltv', ceil: 'white', wall: 'white' }, ',': { floor: 'white', ceil: 'white', wall: 'white' }
  },
  rows: [
    '###UUUUU#######',
    '#.........#,,,#',
    '#.........#,,,#',
    '#.........#,,,#',
    '#.........#,,,#',
    '#.........#,,,#',
    '#.........#,,,#',
    '#.........#,,,#',
    '###############'
  ],
  lights: [], things: [], triggers: [], spawners: {}, waves: [], flow: [], secrets: 0
};

// Runs in the page. mode: 'full' (build 2 with normals), 'flat' (build 2, all normals null).
function art2(mode) {
  mode = mode || 'full';
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const LEFT = 'rgb(26,128,204)', RIGHT = 'rgb(230,128,204)', UP = 'rgb(128,230,204)', FLAT = 'rgb(128,128,255)';
  // textures: same grey colour, different normals
  const names = ['white', 'tiltu', 'tiltv'];
  const [tc, tg] = mk(64, 64 * names.length); tg.fillStyle = '#b4b4b4'; tg.fillRect(0, 0, 64, 64 * names.length);
  tg.fillStyle = '#909090'; for (let i = 0; i < names.length; i++) tg.fillRect(0, i * 64, 64, 2);
  const [tn, tng] = mk(64, 64 * names.length);
  [FLAT, RIGHT, UP].forEach((c, i) => { tng.fillStyle = c; tng.fillRect(0, i * 64, 64, 64); });
  // sprite page 0: nleft / nright (white, normals facing camera-left / -right) and 'dude' angles 0-4 (left normals);
  // page 1: green_p1 (normals page null -> flat)
  const regions = {};
  const [p0, g0] = mk(256, 128), [n0, ng0] = mk(256, 128), [p1, g1] = mk(256, 128);
  function put(key, page, x, w, h, col, nrm) {
    regions[key] = { page, x, y: 0, w, h };
    const g = page ? g1 : g0; g.fillStyle = col; g.fillRect(x, 0, w, h);
    if (!page && nrm) { ng0.fillStyle = nrm; ng0.fillRect(x, 0, w, h); }
  }
  put('nleft/idle_0_0', 0, 0, 32, 64, '#e0e0e0', LEFT);
  put('nright/idle_0_0', 0, 40, 32, 64, '#e0e0e0', RIGHT);
  for (let a = 0; a <= 4; a++) put('dude/idle_' + a + '_0', 0, 80 + a * 34, 32, 64, '#e0e0e0', LEFT);
  put('green_p1/idle_0_0', 1, 100, 32, 64, '#20e040', null);
  // 'ball': a 48x64 pillow with hemisphere normals (page 0) and the same albedo without normals (page 1)
  function pillow(g, ng, x0, col) {
    const cd = g.getImageData(x0, 64, 48, 64), nd = ng && ng.getImageData(x0, 64, 48, 64);
    const rgb = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
    for (let y = 0; y < 64; y++) for (let x = 0; x < 48; x++) {
      const u = (x + 0.5) / 24 - 1, v = (y + 0.5) / 32 - 1, r2 = u * u + v * v, i = (y * 48 + x) * 4;
      if (r2 > 1) continue;
      cd.data[i] = rgb[0]; cd.data[i + 1] = rgb[1]; cd.data[i + 2] = rgb[2]; cd.data[i + 3] = 255;
      if (nd) { nd.data[i] = (u * 0.5 + 0.5) * 255; nd.data[i + 1] = (-v * 0.5 + 0.5) * 255; nd.data[i + 2] = (Math.sqrt(1 - r2) * 0.5 + 0.5) * 255; nd.data[i + 3] = 255; }
    }
    g.putImageData(cd, x0, 64); if (nd) ng.putImageData(nd, x0, 64);
  }
  pillow(g0, ng0, 200, '#b05a8c'); regions['ball/idle_0_0'] = { page: 0, x: 200, y: 64, w: 48, h: 64 };
  pillow(g1, null, 150, '#b05a8c'); regions['ballflat/idle_0_0'] = { page: 1, x: 150, y: 64, w: 48, h: 64 };
  SD.SPRITES = SD.SPRITES || {};
  const one = { idle: { frames: 1, fps: 1, loop: true } };
  SD.SPRITES.nleft = { size: [32, 64], scale: 1 / 64, angles: 1, anims: one };
  SD.SPRITES.nright = { size: [32, 64], scale: 1 / 64, angles: 1, anims: one };
  SD.SPRITES.green_p1 = { size: [32, 64], scale: 1 / 64, angles: 1, anims: one };
  SD.SPRITES.dude = { size: [32, 64], scale: 1 / 64, angles: 8, anims: one };
  SD.SPRITES.ball = { size: [48, 64], scale: 1 / 64, angles: 1, anims: one };
  SD.SPRITES.ballflat = { size: [48, 64], scale: 1 / 64, angles: 1, anims: one };
  // view atlas: one frame 160x100, left half normals face left, right half face right; shown at the bottom right
  // view frames are in 1280x720 reference pixels (C9): 320x200 at (880,520) = (440,260)-(600,360) on a 640x360 canvas
  const [vp, vg] = mk(512, 256), [vn, vng] = mk(512, 256);
  vg.fillStyle = '#d0d0d0'; vg.fillRect(0, 0, 320, 200);
  vng.fillStyle = LEFT; vng.fillRect(0, 0, 160, 200); vng.fillStyle = RIGHT; vng.fillRect(160, 0, 160, 200);
  { // 'red/idle_0': a saturated red 192x192 dome at (320,0) for the saturation check
    const cd = vg.getImageData(320, 0, 192, 192), nd = vng.getImageData(320, 0, 192, 192);
    for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
      const u = (x + 0.5) / 96 - 1, v = (y + 0.5) / 96 - 1, r2 = Math.min(1, u * u + v * v), i = (y * 192 + x) * 4;
      cd.data[i] = 200; cd.data[i + 1] = 36; cd.data[i + 2] = 40; cd.data[i + 3] = 255;
      nd.data[i] = (u * 0.5 + 0.5) * 255; nd.data[i + 1] = (-v * 0.5 + 0.5) * 255; nd.data[i + 2] = (Math.sqrt(1 - r2) * 0.5 + 0.5) * 255; nd.data[i + 3] = 255;
    }
    vg.putImageData(cd, 320, 0); vng.putImageData(nd, 320, 0);
  }
  const full = mode === 'full';
  return {
    textures: { size: 64, names, image: tc.toDataURL(), normals: full ? tn.toDataURL() : null },
    sprites: { pages: [p0.toDataURL(), p1.toDataURL()], normals: full ? [n0.toDataURL(), null] : [null, null], regions },
    view: { pages: [vp.toDataURL()], normals: [full ? vn.toDataURL() : null], regions: { 'old_faithful/idle_0': { page: 0, x: 0, y: 0, w: 320, h: 200, sx: 880, sy: 520 }, 'red/idle_0': { page: 0, x: 320, y: 0, w: 192, h: 192, sx: 800, sy: 500 } } },
    hud: { image: '', regions: {} }, sounds: {}
  };
}

module.exports = async function (opts) {
  const t = await H.openEngine({ level: LEVEL, art: art2, mobile: !!(opts && opts.mobile) });
  const P = t.page;
  try {
    // page helpers: mean brightness (or colour) of a screen rect; lights; entities
    await P.evaluate(() => {
      if (SD.view) delete SD.view.update; // the HUD's pose driver; tests set SD.view.weapon directly
      SD.engine.exposure = 0.7; SD.engine.bloom = 0; // keep the probes in the tone curve's middle (ratios survive AgX)
      window.T = {
        px: () => { SD.engine.render(1); const gl = SD.engine.gl, c = document.getElementById('view'), d = new Uint8Array(c.width * c.height * 4); gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, d); return { d, w: c.width, h: c.height }; },
        // rect in top-down 640x360 coords (scaled to the canvas)
        mean(x0, y0, x1, y1, im) {
          im = im || T.px(); const s = im.w / 640; let r = 0, g = 0, b = 0, n = 0;
          for (let y = Math.round(y0 * s); y < Math.round(y1 * s); y++) for (let x = Math.round(x0 * s); x < Math.round(x1 * s); x++) {
            const i = ((im.h - 1 - y) * im.w + x) * 4; r += im.d[i]; g += im.d[i + 1]; b += im.d[i + 2]; n++;
          }
          return [r / n, g / n, b / n];
        },
        lum: c => (c[0] + c[1] + c[2]) / 3,
        light(x, y, z, color, radius, intensity) {
          SD.world.lights.length = 0;
          if (x != null) SD.world.lights.push({ index: 0, x, y, z, color: color || [1, 1, 1], radius: radius || 5, intensity: intensity || 1.5, mode: 'steady' });
          SD.engine._resetLights();
        },
        ent(sprite, x, y, angle, extra) { SD.world.entities.length = 0; SD.world.entities.push(Object.assign({ id: 1, kind: 'prop', type: sprite, sprite, anim: 'idle', animT: 0, x, y, z: 0, angle: angle || 0, radius: 0.2 }, extra || {})); }
      };
    });

    const atlas = await P.evaluate(() => SD.engine.stats.atlas);
    check(!atlas.viewMips && atlas.spriteMips, 'view pages must have no mip chain, sprite pages must: ' + JSON.stringify(atlas));
    check(atlas.spritePages === 2 && atlas.spriteNormals === 1 && atlas.texNormals && atlas.viewPages === 1 && atlas.viewNormals === 1, 'atlas stats ' + JSON.stringify(atlas));

    // ---- multi-page: a sprite on page 1 renders with its own colour; page 0 sprite next to it
    const pages = await P.evaluate(() => {
      T.light(5.5, 5.0, 1.2, [1, 1, 1], 6, 1.2);
      SD.debug.teleport(5.5, 6.5, -Math.PI / 2, 0);
      SD.world.entities.length = 0;
      SD.world.entities.push({ id: 1, kind: 'prop', sprite: 'green_p1', anim: 'idle', x: 5.0, y: 4.5, z: 0, angle: 0, radius: 0.1 },
        { id: 2, kind: 'prop', sprite: 'nleft', anim: 'idle', x: 6.0, y: 4.5, z: 0, angle: 0, radius: 0.1 });
      const im = T.px(); let green = 0, magenta = 0;
      for (let i = 0; i < im.d.length; i += 4) {
        if (im.d[i + 1] > 90 && im.d[i + 1] > im.d[i] * 1.4 && im.d[i + 1] > im.d[i + 2] * 1.4) green++;
        if (im.d[i] > 130 && im.d[i + 2] > 130 && im.d[i + 1] < Math.min(im.d[i], im.d[i + 2]) * 0.6) magenta++;
      }
      return { green, magenta };
    });
    await H.saveShot(P, 'b2-pages');
    check(pages.green > 400 && pages.magenta === 0, 'page-1 sprite should render green: ' + JSON.stringify(pages));

    // ---- sprites: camera-space normals. Camera faces north, so camera-left = west.
    const spr = await P.evaluate(() => {
      SD.debug.teleport(5.5, 6.5, -Math.PI / 2, 0);
      const box = () => T.lum(T.mean(305, 140, 335, 200));  // the sprite at (5.5, 4.5), 2 units ahead
      const out = {};
      for (const side of ['L', 'R']) {
        T.light(side === 'L' ? 4.3 : 6.7, 4.7, 0.6, [1, 1, 1], 4, 1.5);
        T.ent('nleft', 5.5, 4.5); out['nleft' + side] = box();
        T.ent('nright', 5.5, 4.5); out['nright' + side] = box();
        T.ent('nleft', 5.5, 4.5, 0, { flip: true }); out['flipped' + side] = box();
        T.ent('green_p1', 5.5, 4.5); out['flat' + side] = T.lum(T.mean(305, 140, 335, 200));
        // 8-angle 'dude': entity -> camera direction is +y (PI/2); angle index 3 is drawn, 5 mirrors 3
        T.ent('dude', 5.5, 4.5, Math.PI / 2 + 3 * Math.PI / 4); out['a3' + side] = box();
        T.ent('dude', 5.5, 4.5, Math.PI / 2 + 5 * Math.PI / 4); out['a5' + side] = box();
      }
      T.light(4.3, 4.7, 0.6, [1, 1, 1], 4, 1.5); T.ent('nleft', 5.5, 4.5);
      return out;
    });
    await H.saveShot(P, 'b2-sprite-left-light');
    console.log('  engine-normals sprites: ' + JSON.stringify(spr, (k, v) => typeof v === 'number' ? Math.round(v) : v));
    check(spr.nleftL > spr.nrightL * 1.15, 'light on the left should favour the left-facing normal: ' + JSON.stringify(spr));
    check(spr.nrightR > spr.nleftR * 1.15, 'light on the right should favour the right-facing normal: ' + JSON.stringify(spr));
    check(spr.flippedL < spr.nleftL * 0.9 && Math.abs(spr.flippedL - spr.nrightL) < 3, 'a flipped frame should flip its normal x: ' + JSON.stringify(spr));
    check(spr.a3L > spr.a5L * 1.15 && spr.a5R > spr.a3R * 1.15, 'mirrored angle 5 should flip the normal of angle 3: ' + JSON.stringify(spr));
    check(Math.abs(spr.flatL - spr.flatR) < 3, 'a null normal page should be flat (symmetric): ' + JSON.stringify(spr));
    check(spr.nrightL > 20, 'the side away from the light should not be pitch black: ' + JSON.stringify(spr));

    // ---- normal-mapped sprites are as bright on average as the same art lit flat (build-1 term), with visible shape
    const bal = await P.evaluate(() => {
      SD.debug.teleport(5.5, 6.5, -Math.PI / 2, 0);
      const box = () => T.mean(258, 120, 382, 284), out = {};  // the whole 0.75 x 1 unit sprite, 2 units ahead
      const lights = { left: [4.3, 4.7, 0.6], right: [6.7, 4.7, 0.6], front: [5.5, 5.8, 1.0], above: [5.5, 4.4, 1.9], behind: [5.6, 3.3, 0.8] };
      for (const [k, L] of Object.entries(lights)) {
        T.light(L[0], L[1], L[2], [1, 1, 1], 4, 1.0);
        T.ent('ball', 5.5, 4.5); const n = T.lum(box()), lh = T.lum(T.mean(268, 160, 312, 250)), rh = T.lum(T.mean(328, 160, 372, 250));
        T.ent('ballflat', 5.5, 4.5); const f = T.lum(box());
        out[k] = { n: +n.toFixed(1), f: +f.toFixed(1), ratio: +(n / f).toFixed(3), lh: Math.round(lh), rh: Math.round(rh) };
      }
      T.light(4.3, 4.7, 0.6, [1, 1, 1], 4, 1.0); T.ent('ball', 5.5, 4.5);
      return out;
    });
    await H.saveShot(P, 'b2-ball-left-light');
    console.log('  engine-normals normal vs flat sprite brightness: ' + JSON.stringify(bal));
    for (const k in bal) check(bal[k].ratio > 0.9 && bal[k].ratio < 1.1, 'normal-mapped sprite mean brightness should be within 10% of flat (' + k + '): ' + JSON.stringify(bal[k]));
    check(bal.left.lh > bal.left.rh * 1.15 && bal.right.rh > bal.right.lh * 1.15, 'pillow should show its shape under side light: ' + JSON.stringify(bal));

    // ---- characters (kind enemy/npc) carry a soft always-on rim + small lift; props are untouched
    const rim = await P.evaluate(() => {
      SD.debug.teleport(5.5, 6.5, -Math.PI / 2, 0);
      T.light(5.5, 5.6, 1.4, [1, 0.9, 0.8], 3, 0.5);            // a dim room: dark floor behind the sprite
      const box = () => T.lum(T.mean(258, 120, 382, 284)), edgeBox = () => T.lum(T.mean(262, 170, 278, 240));
      T.ent('ball', 5.5, 4.5, 0, { kind: 'prop' }); const prop = box(), propEdge = edgeBox();
      T.ent('ball', 5.5, 4.5, 0, { kind: 'enemy' }); const enemy = box(), enemyEdge = edgeBox();
      T.ent('ball', 5.5, 4.5, 0, { kind: 'npc' }); const npc = box();
      T.ent('ballflat', 5.5, 4.5, 0, { kind: 'prop' }); const flatProp = box();
      return { prop, enemy, npc, propEdge, enemyEdge, flatProp };
    });
    await H.saveShot(P, 'b2-char-rim');
    console.log('  engine-normals character rim: ' + JSON.stringify(rim, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v));
    check(rim.enemy > rim.prop * 1.05 && Math.abs(rim.npc - rim.enemy) < 1, 'enemies/npcs should be brighter than the same art as a prop: ' + JSON.stringify(rim));
    check(rim.enemyEdge - rim.propEdge > (rim.enemy - rim.prop), 'the lift should be strongest at the silhouette edge (a rim): ' + JSON.stringify(rim));
    check(Math.abs(rim.prop / rim.flatProp - 1) < 0.1, 'props keep the energy-balanced lighting: ' + JSON.stringify(rim));

    // ---- specular anti-aliasing: a glossy floor with per-texel random normals seen in the distance flickers less
    //      from frame to frame (camera sliding by a fraction of a texel) with spec AA on than off. Measured on the
    //      walls and ceiling away from the floor's broad highlight, where the off-case shows isolated sparkles.
    const saa = await P.evaluate(async (src) => {
      const base = new Function('return (' + src + ')()')();
      const n = base.textures.names.length, nc = document.createElement('canvas'), rc = document.createElement('canvas');
      nc.width = rc.width = 64; nc.height = rc.height = 64 * n;
      const ng = nc.getContext('2d'), id = ng.createImageData(64, 64 * n); let sd = 3;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < id.data.length; i += 4) { id.data[i] = 128 + (rnd() - 0.5) * 200; id.data[i + 1] = 128 + (rnd() - 0.5) * 200; id.data[i + 2] = 255; id.data[i + 3] = 255; }
      ng.putImageData(id, 0, 0);
      const rg = rc.getContext('2d'); rg.fillStyle = 'rgb(30,30,30)'; rg.fillRect(0, 0, 64, 64 * n);
      await SD.engine.loadAtlases(Object.assign({}, base, { textures: Object.assign({}, base.textures, { normals: nc.toDataURL(), rough: rc.toDataURL() }) }));
      SD.world.entities.length = 0;
      T.light(5.5, 1.6, 0.5, [1, 1, 1], 6, 2.0);
      const run = (k) => {
        SD.engine.specAA = k; let prev = null, sum = 0, cnt = 0, big = 0, mean = 0, mn = 0;
        for (let f = 0; f < 6; f++) {
          SD.debug.teleport(5.5 + f * 0.0037, 7.4, -Math.PI / 2, -0.12);
          const im = T.px(), s = im.w / 640, cur = [];
          for (let y = 20; y < 170; y += 2) for (let x = 0; x < 640; x += 2) { const i = ((im.h - 1 - Math.round(y * s)) * im.w + Math.round(x * s)) * 4; cur.push(im.d[i] + im.d[i + 1] + im.d[i + 2]); }
          if (prev) for (let j = 0; j < cur.length; j++) { const dd = Math.abs(cur[j] - prev[j]) / 3; sum += dd; cnt++; if (dd > 25) big++; }
          for (let j = 0; j < cur.length; j++) { mean += cur[j] / 3; mn++; }
          prev = cur;
        }
        return { diff: +(sum / cnt).toFixed(2), sparkle: +(big / cnt).toFixed(4), mean: +(mean / mn).toFixed(1) };
      };
      const off = run(0), on = run(1);
      SD.engine.specAA = 1;
      await SD.engine.loadAtlases(base);
      return { off, on };
    }, art2.toString());
    console.log('  engine-normals specular AA flicker (mean abs frame diff): ' + JSON.stringify(saa));
    check(saa.on.sparkle < saa.off.sparkle * 0.8, 'specular anti-aliasing should reduce highlight flicker: ' + JSON.stringify(saa));

    // ---- walls: tangent-space normals (north wall 'tiltu' leans toward +u = the viewer's right = east)
    const wall = await P.evaluate(() => {
      SD.world.entities.length = 0;
      SD.debug.teleport(5.5, 3.2, -Math.PI / 2, 0);
      const box = () => T.lum(T.mean(280, 150, 360, 210));
      T.light(3.5, 1.6, 1.0, [1, 1, 1], 5, 1.5); const L = box();
      T.light(7.5, 1.6, 1.0, [1, 1, 1], 5, 1.5); const R = box();
      return { L, R };
    });
    await H.saveShot(P, 'b2-wall-right-light');
    check(wall.R > wall.L * 1.15, 'wall normal tilted toward +u should be brighter with the light on its +u side: ' + JSON.stringify(wall));

    // ---- floors: 'tiltv' leans north (green = up the image = north)
    const floor = await P.evaluate(() => {
      SD.debug.teleport(5.5, 6.5, -Math.PI / 2, -0.6);
      const box = () => T.lum(T.mean(290, 160, 350, 200));
      const hitY = 6.5 - 0.64 / Math.tan(0.6);
      T.light(5.5, hitY - 1.2, 0.4, [1, 1, 1], 3, 1.5); const N = box();
      T.light(5.5, hitY + 1.2, 0.4, [1, 1, 1], 3, 1.5); const S = box();
      return { N, S };
    });
    check(floor.N > floor.S * 1.15, 'floor normal tilted north should be brighter with the light to the north: ' + JSON.stringify(floor));

    // ---- view model: drawn, hidden, lit by the room per pixel, light masks, muzzle flash, offset, alpha, resScale
    const vm = await P.evaluate(() => {
      const o = {};
      SD.debug.teleport(5.5, 5.5, -Math.PI / 2, 0);
      T.light(5.5, 3.5, 1.4, [1, 1, 1], 5, 1.0);
      const reg = () => T.mean(450, 270, 590, 350), half = (l) => T.lum(l ? T.mean(450, 270, 510, 350) : T.mean(530, 270, 590, 350));
      T.light(null);
      SD.view = { weapon: null }; o.none = reg();
      SD.view.weapon = { key: 'old_faithful/idle_0', dx: 0, dy: 0, scale: 1, alpha: 1 }; o.on = reg(); o.calls = SD.engine.stats.drawCalls; o.view = SD.engine.stats.view;
      T.light(5.5, 3.5, 1.4, [1, 1, 1], 5, 1.0);
      // red light right next to the player (same room) tints it
      T.light(5.5, 5.2, 0.9, [1, 0.1, 0.1], 3, 1.5); o.red = reg();
      // the same light behind the wall (room B, close by) must not
      T.light(11.3, 5.5, 0.9, [1, 0.1, 0.1], 3, 1.5); SD.debug.teleport(9.6, 5.5, -Math.PI / 2, 0); o.walled = reg(); o.walledNone = T.light(null) || reg();
      SD.debug.teleport(5.5, 5.5, -Math.PI / 2, 0);
      // light at the player's left vs right: per-pixel normals
      T.light(4.6, 5.3, 0.7, [1, 1, 1], 3, 1.5); o.lLeft = half(true); o.lRight = half(false);
      T.light(6.4, 5.3, 0.7, [1, 1, 1], 3, 1.5); o.rLeft = half(true); o.rRight = half(false);
      // muzzle flash (shot event at the instrument)
      T.light(null); o.dark = T.lum(reg());
      SD.emit('shot', { weapon: 'old_faithful', instrument: 'electric', x: 5.5, y: 5.3, z: 0.52, intensity: 1 }); o.flash = T.lum(reg());
      SD.debug.step(300); o.after = T.lum(reg());
      // offset and alpha
      T.light(5.5, 5.2, 1.2, [1, 1, 1], 4, 1.2);
      SD.view.weapon = { key: 'old_faithful/idle_0', dx: -400, dy: 0, scale: 1, alpha: 1 }; o.movedOld = T.lum(reg()); o.movedNew = T.lum(T.mean(250, 270, 390, 350));
      SD.view.weapon = { key: 'old_faithful/idle_0', dx: 0, dy: 0, scale: 1, alpha: 1 }; o.full = T.lum(reg());
      SD.view.weapon.alpha = 0.5; o.half = T.lum(reg());
      SD.view.weapon.alpha = 1; o.missing = 0;
      SD.view.weapon.key = 'old_faithful/nope_0'; { const im = T.px(); for (let i = 0; i < im.d.length; i += 4) if (im.d[i] > 130 && im.d[i + 2] > 130 && im.d[i + 1] < Math.min(im.d[i], im.d[i + 2]) * 0.6) o.missing++; }
      SD.view.weapon.key = 'old_faithful/idle_0';
      SD.settings.resScale = 1; SD.engine.applySettings(); o.rs2 = T.lum(reg()); o.rs2w = document.getElementById('view').width;
      SD.settings.resScale = 0.5; SD.engine.applySettings();
      return o;
    });
    await H.saveShot(P, 'b2-view-model', { hud: true });
    console.log('  engine-normals view model: ' + JSON.stringify(vm, (k, v) => typeof v === 'number' ? Math.round(v) : v));
    check(vm.view === 1 && Math.abs(T_lum(vm.on) - T_lum(vm.none)) > 12, 'view model should be drawn: ' + JSON.stringify(vm));
    check(vm.red[0] > vm.red[2] * 1.6, 'a red light by the player should tint the instrument: ' + JSON.stringify(vm.red));
    check(Math.abs(vm.walled[0] - vm.walled[2]) < 4, 'a light behind a wall must not tint the instrument: ' + JSON.stringify(vm.walled));
    check(vm.lLeft > vm.lRight * 1.2 && vm.rRight > vm.rLeft * 1.2, 'view-model normals should follow the light side: ' + JSON.stringify(vm));
    check(vm.flash > vm.dark * 1.5 && vm.after < vm.flash * 0.8, 'a muzzle flash should light the instrument briefly: ' + JSON.stringify(vm));
    check(vm.movedNew > vm.movedOld + 20, 'dx should move the frame: ' + JSON.stringify(vm));
    check(vm.half < vm.full - 15, 'alpha 0.5 should fade it: ' + JSON.stringify(vm));
    check(vm.missing > 2000, 'a missing view frame should draw a magenta box: ' + vm.missing);
    check(vm.rs2w === 1280 && Math.abs(vm.rs2 - vm.full) < 12, 'view model should keep its place at resScale 1 (1280x720): ' + JSON.stringify(vm));
    check(vm.calls <= 10, 'draw calls ' + vm.calls);

    // ---- the view model keeps its colours under a strong nearby light (no wash-out to white)
    const sat = await P.evaluate(() => {
      SD.view.weapon = { key: 'red/idle_0', dx: 0, dy: 0, scale: 1, alpha: 1 };
      SD.debug.teleport(5.5, 5.5, -Math.PI / 2, 0);
      const out = {};
      for (const [k, it] of [['normal', 1.2], ['strong', 3.0]]) {
        T.light(5.5, 5.0, 1.3, [1, 1, 1], 4, it);
        const im = T.px(), s = im.w / 640; let n = 0, sv = 0, clip = 0, r = 0;
        for (let y = 262; y < 338; y++) for (let x = 412; x < 484; x++) {
          const i = ((im.h - 1 - Math.round(y * s)) * im.w + Math.round(x * s)) * 4, R = im.d[i], G = im.d[i + 1], B = im.d[i + 2];
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B); sv += mx ? (mx - mn) / mx : 0; n++; r += R; if (mn > 200) clip++;
        }
        out[k] = { sat: +(sv / n).toFixed(3), clip: +(clip / n).toFixed(3), r: Math.round(r / n) };
      }
      SD.view.weapon = { key: 'old_faithful/idle_0', dx: 0, dy: 0, scale: 1, alpha: 1 };
      return out;
    });
    await H.saveShot(P, 'b2-view-saturation');
    console.log('  engine-normals view saturation (albedo 0.82): ' + JSON.stringify(sat));
    check(sat.normal.sat > 0.62 && sat.strong.sat > 0.55 && sat.strong.clip === 0 && sat.normal.r > 120, 'view model washed out: ' + JSON.stringify(sat));

    // ---- perf with normal maps: 32 lights + 30 normal-mapped sprites + the view model
    const perf = await P.evaluate(() => {
      const w = SD.world; w.lights.length = 0;
      for (let i = 0; i < 40; i++) w.lights.push({ index: i, x: 1.5 + (i % 9), y: 1.5 + ((i / 9) | 0) * 1.4, z: 1.5, color: [Math.abs(Math.sin(i)), Math.abs(Math.cos(i * 1.3)), 0.6], radius: 4, intensity: 0.8, mode: i % 3 ? 'steady' : 'pulse' });
      SD.engine._resetLights();
      w.entities.length = 0;
      for (let i = 0; i < 30; i++) w.entities.push({ id: 100 + i, kind: 'enemy', sprite: i % 2 ? 'dude' : 'nleft', anim: 'idle', x: 1.6 + (i % 10) * 0.8, y: 1.6 + ((i / 10) | 0) * 0.8, z: 0, angle: i, radius: 0.3 });
      SD.view.weapon = { key: 'old_faithful/idle_0', dx: 0, dy: 0, scale: 1, alpha: 1 };
      SD.debug.teleport(5.5, 7.3, -Math.PI / 2, 0);
      const gl = SD.engine.gl, px = new Uint8Array(4);
      SD.engine.render(1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const N = 10, t0 = performance.now();
      for (let i = 0; i < N; i++) { SD.debug.step(17); SD.engine.render(1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      const s = SD.engine.stats;
      const r = { ms: (performance.now() - t0) / N, cap: SD.engine.maxLights, lights: s.lights, sprites: s.sprites, calls: s.drawCalls, scene: s.sceneCalls, msaa: SD.engine.caps.msaa, view: s.view };
      w.lights.length = 0; w.entities.length = 0;
      return r;
    });
    await H.saveShot(P, 'b2-perf');
    console.log('  engine-normals perf (SwiftShader, 640x360, normal maps, ' + SD_TIER(perf) + '): ' + perf.ms.toFixed(1) + ' ms/frame, lights ' + perf.lights + ', sprites ' + perf.sprites + ', view ' + perf.view + ', draw calls ' + perf.calls);
    check(perf.lights === perf.cap && perf.sprites === 30 && perf.view === 1 && perf.scene <= 6 && perf.calls <= 10, 'perf scene ' + JSON.stringify(perf));

    // ---- HD pipeline: mipmaps on, HDR + AgX never clip to pure black or flood to white, roughness shapes the highlight
    const hd = await P.evaluate(async (src) => {
      const out = { mips: SD.engine.stats.mipmaps, float: SD.engine.caps.float };
      SD.world.entities.length = 0;
      const exp0 = SD.engine.exposure; SD.engine.exposure = 1.0; SD.engine.bloom = 0.3;
      // a normal scene: one warm light in the room, camera across the floor
      T.light(5.5, 3.0, 1.6, [1, 0.8, 0.6], 6, 1.6);
      SD.debug.teleport(8.6, 6.6, -2.4, -0.1);
      { const im = T.px(); let mn = 255, white = 0; for (let i = 0; i < im.d.length; i += 4) { mn = Math.min(mn, im.d[i], im.d[i + 1], im.d[i + 2]); if (Math.min(im.d[i], im.d[i + 1], im.d[i + 2]) > 250) white++; }
        out.min = mn; out.white = white / (im.d.length / 4); }
      // a very bright light: AgX rolls off, so even then only a small part of the frame reaches white
      T.light(5.5, 3.0, 1.6, [1, 1, 1], 6, 12);
      { const im = T.px(); let white = 0; for (let i = 0; i < im.d.length; i += 4) if (Math.min(im.d[i], im.d[i + 1], im.d[i + 2]) > 250) white++; out.hotWhite = white / (im.d.length / 4); }
      // roughness: the floor's highlight under a low light, rough 0.95 vs 0.15 (same albedo and normals)
      const base = new Function('return (' + src + ')()')();
      async function withRough(v) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 64 * base.textures.names.length;
        const g = c.getContext('2d'); g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(0, 0, c.width, c.height);
        await SD.engine.loadAtlases(Object.assign({}, base, { textures: Object.assign({}, base.textures, { normals: null, rough: c.toDataURL() }) }));   // flat floor
        SD.debug.teleport(5.5, 6.5, -Math.PI / 2, -0.35);
        T.light(5.5, 3.6, 0.35, [1, 1, 1], 4, 1.2);
        const im = T.px(), s = im.w / 640; let peak = 0, sum = 0, n = 0;
        for (let y = 120; y < 340; y++) for (let x = 200; x < 440; x++) { const i = ((im.h - 1 - Math.round(y * s)) * im.w + Math.round(x * s)) * 4, l = (im.d[i] + im.d[i + 1] + im.d[i + 2]) / 3; peak = Math.max(peak, l); sum += l; n++; }
        return { peak: Math.round(peak), mean: Math.round(sum / n) };
      }
      out.rough = await withRough(242); out.gloss = await withRough(38);
      await SD.engine.loadAtlases(base);
      SD.engine.exposure = exp0; SD.engine.bloom = 0;
      return out;
    }, art2.toString());
    console.log('  engine-normals HD: ' + JSON.stringify(hd));
    check(hd.mips, 'textures should be mipmapped');
    check(hd.min >= 9 && hd.white < 0.01, 'normal scene: no pure black (floor ~#0d0b0a) and no white flood: ' + JSON.stringify(hd));
    check(hd.hotWhite < 0.15, 'tone mapping should roll off a very bright light: ' + JSON.stringify(hd));
    check(hd.gloss.peak > hd.rough.peak + 15, 'a glossy floor should show a stronger highlight than a rough one: ' + JSON.stringify(hd));
    await H.saveShot(P, 'b2-hd-gloss-floor');

    // ---- flat fallback: build-2 layout with every normal null; walls symmetric, view model drawn
    await P.evaluate(async (src) => { const A = new Function('return (' + src + ')("flat")')(); await SD.engine.loadAtlases(A); }, art2.toString());
    const flat = await P.evaluate(() => {
      SD.world.entities.length = 0;
      SD.debug.teleport(5.5, 3.2, -Math.PI / 2, 0);
      const box = () => T.lum(T.mean(280, 150, 360, 210));
      T.light(3.5, 1.6, 1.0, [1, 1, 1], 5, 1.5); const L = box();
      T.light(7.5, 1.6, 1.0, [1, 1, 1], 5, 1.5); const R = box();
      T.ent('nleft', 5.5, 2.2); SD.debug.teleport(5.5, 4.2, -Math.PI / 2, 0);
      T.light(4.3, 2.4, 0.6, [1, 1, 1], 4, 1.5); const sL = T.lum(T.mean(305, 140, 335, 200));
      T.light(6.7, 2.4, 0.6, [1, 1, 1], 4, 1.5); const sR = T.lum(T.mean(305, 140, 335, 200));
      return { L, R, sL, sR, atlas: SD.engine.stats.atlas };
    });
    check(Math.abs(flat.L - flat.R) < 3 && Math.abs(flat.sL - flat.sR) < 3, 'null normals should light symmetrically: ' + JSON.stringify(flat));
    check(flat.atlas.spriteNormals === 0 && !flat.atlas.texNormals, 'flat atlas stats ' + JSON.stringify(flat.atlas));

    // ---- build-1 layout (sprites.image, no normals, no view): loads, sprites draw, no view model
    const old = await P.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#20e040'; g.fillRect(0, 0, 32, 64);
      const t = document.createElement('canvas'); t.width = 64; t.height = 192; const tg = t.getContext('2d'); tg.fillStyle = '#b4b4b4'; tg.fillRect(0, 0, 64, 192);
      await SD.engine.loadAtlases({ textures: { size: 64, names: ['white', 'tiltu', 'tiltv'], image: t.toDataURL() }, sprites: { image: c.toDataURL(), regions: { 'green_p1/idle_0_0': { x: 0, y: 0, w: 32, h: 64 } } }, hud: { image: '', regions: {} }, sounds: {} });
      T.light(5.5, 5.0, 1.2, [1, 1, 1], 6, 1.2); SD.debug.teleport(5.5, 6.5, -Math.PI / 2, 0); T.ent('green_p1', 5.5, 4.5);
      const m = T.mean(305, 140, 335, 200);
      return { m, view: SD.engine.stats.view, atlas: SD.engine.stats.atlas };
    });
    await H.saveShot(P, 'b2-old-layout');
    check(old.m[1] > old.m[0] * 2 && old.view === 0 && old.atlas.spritePages === 1 && old.atlas.viewPages === 0, 'build-1 layout ' + JSON.stringify(old));

    const errs = t.newErrors();
    check(!errs.length, 'page errors: ' + errs.join(' | '));
  } finally { await t.close(); }
};
function SD_TIER(p) { return p.cap === 16 ? 'lite' : 'high, msaa ' + p.msaa; }
function T_lum(c) { return (c[0] + c[1] + c[2]) / 3; }
module.exports.art2 = art2;
module.exports.LEVEL = LEVEL;
