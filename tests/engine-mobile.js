// PC and mobile (C10): the PC page stays high tier (MSAA, 32 lights, resScale 1, its own settings key); the mobile
// profile (landscape phone, touch, ?tier=lite) gets the lite engine (no MSAA, 16 lights, eighth-res bloom, resScale
// 0.5) and touch input that produces the same actions as keyboard/mouse: the left-half stick moves, a right-half drag
// turns, the FIRE button fires. Also: a half-size "lite" atlas with `ref` page coordinates draws sprites in the same
// place, GPU memory is reported for both packs, and the engine's normal-map tests pass in the mobile profile.
// Screenshots: /tmp/shred-engine/b2-mobile-*.png
const fs = require('fs');
const path = require('path');
const { open, check } = require('./lib.js');
const SHOTS = '/tmp/shred-engine';

async function save(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const url = await page.evaluate(() => SD.debug.shot({ hud: true }));
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
}

module.exports = async function () {
  // ---- PC page: high tier, never limited by mobile
  const pc = await open();
  try {
    const r = await pc.page.evaluate(() => ({ dev: SD.device, tier: SD.engine.tier, msaa: SD.engine.caps.msaa, cap: SD.engine.maxLights,
      res: SD.defaultSettings().resScale, key: SD.settingsKey, mem: SD.engine.stats.mem, canvas: document.getElementById('view').width,
      atlas: SD.engine.stats.atlas }));
    console.log('  engine-mobile PC: ' + JSON.stringify(r));
    check(r.dev.tier === 'high' && !r.dev.touch && r.tier === 'high' && r.cap === 32 && r.res === 1 && r.key === 'shreddead.settings', 'PC profile ' + JSON.stringify(r));
    check(r.canvas === 1280, 'PC renders 1280x720 at resScale 1: ' + r.canvas);
    // view frames are drawn about 1:1: no mip chain (memory); sprites and textures keep theirs
    check(r.atlas.viewPages > 0 && !r.atlas.viewMips && r.atlas.spriteMips, 'view pages without mips, sprites with: ' + JSON.stringify(r.atlas));
    console.log('  engine-mobile PC GPU memory (MB): ' + JSON.stringify(r.mem));
    check(r.mem.total < 384, 'PC pack over the 384 MB GPU budget: ' + JSON.stringify(r.mem));
    // aim assist is touch-only: on PC an enemy just off the crosshair never pulls the view
    const pa = await pc.page.evaluate(() => {
      SD.debug.god(true); SD.debug.teleport(23.5, 24.5, -Math.PI / 2, 0);
      SD.world.entities.filter(e => e.kind === 'enemy').forEach(e => { e.hidden = true; e.dead = true; });
      const p = SD.world.player, a = p.angle + 3 * Math.PI / 180;
      SD.debug.spawn('shredder', p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4, Math.PI / 2);
      const a0 = p.angle; SD.debug.hold({ fire: true }); SD.debug.step(300); SD.debug.hold({});
      let t = p.angle - a0; while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI;
      return { turned: t, assist: SD.input.assist };
    });
    check(Math.abs(pa.turned) < 1e-9 && !pa.assist, 'aim assist must never act on PC: ' + JSON.stringify(pa));
    check(!pc.errors.length, 'PC page errors: ' + pc.errors.join(' | '));
  } finally { await pc.close(); }

  // ---- mobile profile
  const m = await open({ mobile: true });
  const P = m.page;
  try {
    const r = await P.evaluate(() => ({ dev: SD.device, tier: SD.engine.tier, msaa: SD.engine.caps.msaa, cap: SD.engine.maxLights,
      res: SD.settings.resScale, key: SD.settingsKey, canvas: document.getElementById('view').width, buttons: SD.input.touchButtons.map(b => b.id),
      mem: SD.engine.stats.mem, atlas: SD.engine.stats.atlas, dpr: devicePixelRatio, ch: document.getElementById('view').height }));
    console.log('  engine-mobile lite: ' + JSON.stringify(r));
    check(r.ch === 360 && !r.atlas.viewMips, 'lite: canvas is the internal size (not devicePixelRatio-scaled), no view mips: ' + JSON.stringify(r));
    check(r.dev.tier === 'lite' && r.dev.touch && r.tier === 'lite' && r.msaa === 0 && r.cap === 16 && r.res === 0.5 && r.key === 'shreddead.settings.lite', 'lite profile ' + JSON.stringify(r));
    check(r.canvas === 640, 'lite renders 640x360 at its default resScale 0.5: ' + r.canvas);
    check(['fire', 'bash', 'jump', 'use'].every(b => r.buttons.includes(b)), 'touch buttons ' + r.buttons);

    // touch helpers: synthetic TouchEvents at normalised view coordinates
    await P.evaluate(() => {
      window.TT = {
        at(nx, ny) { const b = document.getElementById('view').getBoundingClientRect(); return { x: b.left + nx * b.width, y: b.top + ny * b.height }; },
        ev(type, id, nx, ny) {
          const p = TT.at(nx, ny), t = new Touch({ identifier: id, target: document.getElementById('view'), clientX: p.x, clientY: p.y });
          document.getElementById('view').dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], bubbles: true, cancelable: true }));
        }
      };
      SD.debug.god(true);
    });

    // stick: push up on the left half -> the player walks forward
    const walk = await P.evaluate(() => {
      const p = SD.world.player; SD.debug.teleport(23.5, 24.5, -Math.PI / 2, 0);
      const x0 = p.x, y0 = p.y, a = p.angle;
      TT.ev('touchstart', 1, 0.2, 0.65); TT.ev('touchmove', 1, 0.2, 0.55);
      const held = SD.input.touchState.stick && Object.assign({}, SD.input.touchState.stick.on);
      SD.debug.step(500);
      TT.ev('touchend', 1, 0.2, 0.55);
      const fwd = (p.x - x0) * Math.cos(a) + (p.y - y0) * Math.sin(a), side = -(p.x - x0) * Math.sin(a) + (p.y - y0) * Math.cos(a);
      SD.debug.step(100);
      const x1 = p.x, y1 = p.y; SD.debug.step(300);
      return { fwd, side, held, stopped: Math.hypot(p.x - x1, p.y - y1) };
    });
    console.log('  engine-mobile stick: ' + JSON.stringify(walk));
    check(walk.fwd > 0.5 && Math.abs(walk.side) < 0.2, 'stick up should walk forward: ' + JSON.stringify(walk));
    check(walk.stopped < 0.05, 'releasing the stick should stop: ' + JSON.stringify(walk));

    // look: drag right on the right half (away from the buttons) -> the view turns right (angle grows)
    const look = await P.evaluate(() => {
      const p = SD.world.player, a0 = p.angle;
      TT.ev('touchstart', 2, 0.55, 0.25); TT.ev('touchmove', 2, 0.65, 0.25);
      SD.debug.step(17);
      TT.ev('touchend', 2, 0.65, 0.25);
      SD.debug.step(17);
      return { d: p.angle - a0, pitch: p.pitch };
    });
    console.log('  engine-mobile look: ' + JSON.stringify(look));
    check(look.d > 0.05 && Math.abs(look.pitch) < 0.01, 'dragging right should turn right: ' + JSON.stringify(look));

    // fire button: hold -> shots (mojo spent, a projectile out); a tap that lands on the button is not a look drag
    const fire = await P.evaluate(() => {
      const p = SD.world.player, B = SD.input.touchButtons.find(b => b.id === 'fire'), m0 = p.mojo, a0 = p.angle;
      let shots = 0; const fn = () => shots++; SD.on('shot', fn);
      TT.ev('touchstart', 3, B.x, B.y);
      const lit = !!SD.input.touchState.buttons.fire;
      SD.debug.step(400);
      TT.ev('touchend', 3, B.x, B.y);
      SD.debug.step(17);
      SD.off('shot', fn);
      return { shots, mojo: m0 - p.mojo, lit, turned: p.angle - a0, still: SD.input.down('fire'), assist: !!SD.input.assist };
    });
    console.log('  engine-mobile fire: ' + JSON.stringify(fire));
    check(fire.shots >= 1 && fire.mojo > 0 && fire.lit && (fire.assist || Math.abs(fire.turned) < 1e-9) && !fire.still, 'fire button ' + JSON.stringify(fire));
    // one thumb fires and aims: a drag that starts on FIRE turns the view while it keeps firing
    const fdrag = await P.evaluate(() => {
      SD.world.entities.filter(e => e.kind === 'enemy').forEach(e => { e.hidden = true; e.dead = true; });
      const p = SD.world.player, B = SD.input.touchButtons.find(b => b.id === 'fire'), a0 = p.angle;
      let shots = 0; const fn = () => shots++; SD.on('shot', fn);
      TT.ev('touchstart', 4, B.x, B.y); SD.debug.step(50);
      TT.ev('touchmove', 4, B.x - 0.08, B.y); SD.debug.step(17);
      const turned = p.angle - a0, firing = SD.input.down('fire');
      SD.debug.step(250); TT.ev('touchend', 4, B.x - 0.08, B.y); SD.debug.step(17); SD.off('shot', fn);
      return { turned, firing, shots };
    });
    console.log('  engine-mobile drag from FIRE: ' + JSON.stringify(fdrag));
    check(fdrag.turned < -0.05 && fdrag.firing && fdrag.shots >= 1, 'dragging from FIRE should turn while firing: ' + JSON.stringify(fdrag));

    // aim assist on touch: holding FIRE with an enemy 3 degrees off the crosshair pulls the view toward it
    const assist = await P.evaluate(() => {
      const p = SD.world.player; SD.debug.teleport(23.5, 24.5, -Math.PI / 2, 0);
      const a = p.angle + 3 * Math.PI / 180;
      const id = SD.debug.spawn('shredder', p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4, Math.PI / 2);
      const e = SD.world.entities.find(x => x.id === id);
      const off = () => { let d = Math.atan2(e.y - p.y, e.x - p.x) - p.angle; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
      const o0 = off(), B = SD.input.touchButtons.find(b => b.id === 'fire');
      TT.ev('touchstart', 5, B.x, B.y); SD.debug.step(300); TT.ev('touchend', 5, B.x, B.y); SD.debug.step(17);
      const o1 = off(); e.hidden = true; e.dead = true;
      return { before: o0, after: o1, target: SD.input.assist && SD.input.assist.id };
    });
    console.log('  engine-mobile aim assist: ' + JSON.stringify(assist));
    check(Math.abs(assist.after) < Math.abs(assist.before) * 0.5, 'touch aim assist should pull toward the enemy: ' + JSON.stringify(assist));

    // touches on DOM UI (not the game canvas) are left alone: no action, not cancelled (so buttons get their click)
    const dom = await P.evaluate(() => {
      const el = document.createElement('button'); el.style.cssText = 'position:fixed;left:10px;top:10px;width:80px;height:40px;z-index:99'; document.body.appendChild(el);
      const B = SD.input.touchButtons.find(b => b.id === 'fire'), p = TT.at(B.x, B.y);
      const t = new Touch({ identifier: 9, target: el, clientX: p.x, clientY: p.y });
      const ev = new TouchEvent('touchstart', { changedTouches: [t], touches: [t], bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      SD.debug.step(17);
      const out = { prevented: ev.defaultPrevented, fire: SD.input.down('fire') };
      el.dispatchEvent(new TouchEvent('touchend', { changedTouches: [t], touches: [], bubbles: true, cancelable: true }));
      el.remove();
      // touch look speed is saved with the settings (mobile key)
      const keep = SD.settings.touchSensitivity; SD.settings.touchSensitivity = 2.5; SD.saveSettings();
      out.saved = SD.loadSettings().touchSensitivity; SD.settings.touchSensitivity = keep; SD.saveSettings();
      return out;
    });
    console.log('  engine-mobile DOM touch: ' + JSON.stringify(dom));
    check(!dom.prevented && !dom.fire, 'a touch on DOM UI must not be game input: ' + JSON.stringify(dom));
    check(dom.saved === 2.5, 'touchSensitivity should survive a reload: ' + JSON.stringify(dom));
    await save(P, 'b2-mobile-play');

    // lite pack: half-size pages with `ref` = the PC page size keep every sprite where it was
    const lite = await P.evaluate(async () => {
      const A = SD.ASSETS, memHigh = SD.engine.stats.mem;
      const load = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.src = src; });
      async function half(src) {
        const im = await load(src); if (!im) return null;
        const c = document.createElement('canvas'); c.width = Math.ceil(im.width / 2); c.height = Math.ceil(im.height / 2);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return { url: c.toDataURL(), w: im.width, h: im.height };
      }
      async function pack(P) {
        if (!P) return P;
        const pages = await Promise.all(P.pages.map(half)), norms = await Promise.all((P.normals || []).map(half));
        const rough = await Promise.all((P.rough || []).map(half));
        return Object.assign({}, P, { pages: pages.map(x => x && x.url), normals: norms.map(x => x && x.url), rough: rough.map(x => x && x.url), ref: P.ref || [pages[0].w, pages[0].h] });   // keep the pack's own ref (the lite pack already has one)
      }
      SD.debug.teleport(23.5, 22, -Math.PI / 2, 0.05);
      ['shredder', 'grunge', 'blues'].forEach((t, i) => SD.debug.spawn(t, 22 + i * 1.5, 19.5, Math.PI / 2));
      SD.debug.step(17);
      const grab = () => { SD.engine.render(1); const gl = SD.engine.gl, c = document.getElementById('view'), d = new Uint8Array(c.width * c.height * 4); gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, d); return d; };
      const before = grab();
      const L = Object.assign({}, A, { sprites: await pack(A.sprites), view: await pack(A.view) });
      await SD.engine.loadAtlases(L);
      const after = grab(), memLite = SD.engine.stats.mem;
      const cmp = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) n++; return n / (a.length / 4); };
      const diffFrac = cmp(before, after);
      // control: the same half-size pages without `ref` put every sprite in the wrong place
      const noRef = Object.assign({}, L, { sprites: Object.assign({}, L.sprites, { ref: null }) });
      await SD.engine.loadAtlases(noRef);
      const wrongFrac = cmp(before, grab());
      await SD.engine.loadAtlases(L);
      return { memHigh, memLite, diffFrac, wrongFrac };
    });
    console.log('  engine-mobile memory (MB): mobile app pack ' + JSON.stringify(lite.memHigh) + ' | half-size pack ' + JSON.stringify(lite.memLite) + ' | px changed ' + (lite.diffFrac * 100).toFixed(2) + '% (without ref: ' + (lite.wrongFrac * 100).toFixed(2) + '%)');
    check(lite.memLite.sprites < lite.memHigh.sprites * 0.3, 'half-size pages should use about a quarter of the memory: ' + JSON.stringify(lite));
    check(lite.diffFrac < 0.03 && lite.wrongFrac > lite.diffFrac * 3, 'sprites with ref coordinates should stay in place on half-size pages: ' + JSON.stringify([lite.diffFrac, lite.wrongFrac]));
    await save(P, 'b2-mobile-lite-pack');
    // until the packer writes js/gen/assets-lite.js, mobile.html falls back to assets.js after a 404 for it
    const liteMissing = !fs.existsSync(path.join(__dirname, '..', 'js', 'gen', 'assets-lite.js'));
    const errs = m.errors.filter(e => !(liteMissing && /ERR_FILE_NOT_FOUND/.test(e)));
    check(!errs.length, 'mobile page errors: ' + errs.join(' | '));
  } finally { await m.close(); }

  // ---- the engine's lighting / atlas / view-model tests in the mobile profile (no MSAA, 16 lights)
  await require('./engine-normals.js')({ mobile: true });
};
