// Mobile app (C10): mobile.html on a landscape phone. Tap PLAY on the title, touch controls drawn only on touch
// devices (never on the PC page), the HUD fits without overlaps at 844x390, the pause button pauses, a "rotate your
// phone" screen in portrait. Screenshots go to $SHOTS or /tmp/shred-ui.
const fs = require('fs');
const path = require('path');
const { open, check } = require('./lib');
const OUT = process.env.SHOTS || '/tmp/shred-ui';
async function snap(page, file) {   // DOM screenshots for review; a slow software renderer must not fail the test
  try { await page.screenshot({ path: file, timeout: 60000, animations: 'disabled' }); } catch (e) { console.log('  (screenshot skipped: ' + String(e.message || e).split('\n')[0] + ')'); }
}
function overlaps(a, b) {
  if (a.circle && b.circle) { const dx = a.x + a.w / 2 - b.x - b.w / 2, dy = a.y + a.h / 2 - b.y - b.h / 2; return Math.hypot(dx, dy) < (a.w + b.w) / 2; }
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

module.exports = async function () {
  fs.mkdirSync(OUT, { recursive: true });
  // 1. Title -> tap PLAY -> playing; HUD with touch controls; no overlaps; pause button
  const t = await open({ mobile: true, query: 'test=1&menu=1' });
  try {
    const page = t.page;
    const dev = await page.evaluate(() => ({ device: SD.device, touchClass: document.body.classList.contains('touch'), screen: SD.ui.menu.screen }));
    check(dev.device && dev.device.touch && dev.device.mobile && dev.touchClass && dev.screen === 'title', 'mobile app should start touch on the title: ' + JSON.stringify(dev));
    await snap(page, path.join(OUT, 'mobile-title-844x390.png'));
    await page.evaluate(() => SD.ui.menu.push('options'));
    await snap(page, path.join(OUT, 'mobile-options-844x390.png'));
    await page.setViewportSize({ width: 390, height: 844 });
    await snap(page, path.join(OUT, 'mobile-portrait.png'));
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => SD.ui.menu.show('title'));
    const playBox = await page.locator('.btn.big').first().boundingBox();
    check(playBox && playBox.height >= 34, 'PLAY tap target too small for a thumb: ' + JSON.stringify(playBox));   // >= 9 mm
    await page.tap('.btn.big');
    await page.waitForFunction(() => SD.game.state === 'playing');
    const hud = await page.evaluate(() => {
      SD.debug.step(200);
      const p = SD.world.player; p.hype = 85; p.combo = 3;
      SD.emit('say', { text: 'Monsters in the bathrooms!' }); SD.emit('pickup', { type: 'picks', amount: 15 });
      SD.debug.step(200);
      SD.debug.shot({ hud: true });
      const rects = SD.ui.hud.rects.slice();
      const pb = document.getElementById('touch-pause');
      SD.ui.menu.updateTouch && SD.ui.menu.updateTouch();
      return { rects, pauseShown: !!pb && getComputedStyle(pb).display !== 'none', pauseBox: pb && pb.getBoundingClientRect().toJSON() };
    });
    const names = hud.rects.map(r => r.name);
    ['touch-fire', 'touch-bash', 'touch-jump', 'touch-use', 'touch-next', 'touch-prev', 'touch-stick'].forEach(n => check(names.indexOf(n) >= 0, 'touch control missing: ' + n));
    for (let i = 0; i < hud.rects.length; i++) for (let j = i + 1; j < hud.rects.length; j++) {
      const a = hud.rects[i], b = hud.rects[j];
      check(!overlaps(a, b), 'mobile HUD overlap: ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
      check(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1280 && a.y + a.h <= 720, 'HUD element off screen: ' + JSON.stringify(a));
    }
    // smallest touch button >= 9 mm (34 CSS px) on the phone
    const gw = await page.evaluate(() => SD.ui.layout.rect.w);
    const minBtn = Math.min(...hud.rects.filter(r => /^touch-/.test(r.name)).map(r => r.w * gw / 1280));
    check(minBtn >= 34, 'touch button smaller than 9 mm: ' + minBtn.toFixed(1) + ' px');
    const d = await page.evaluate(() => SD.debug.shot({ hud: true }));
    fs.writeFileSync(path.join(OUT, 'mobile-hud-844x390.png'), Buffer.from(d.split(',')[1], 'base64'));
    check(hud.pauseShown && hud.pauseBox.width >= 34, 'pause button should show while playing: ' + JSON.stringify(hud));
    await page.touchscreen.tap(hud.pauseBox.x + hud.pauseBox.width / 2, hud.pauseBox.y + hud.pauseBox.height / 2);   // a real finger tap at the button
    const paused = await page.evaluate(() => ({ paused: SD.paused, screen: SD.ui.menu.screen }));
    check(paused.paused && paused.screen === 'pause', 'pause button did not pause: ' + JSON.stringify(paused));
    await snap(page, path.join(OUT, 'mobile-pause-844x390.png'));
    { const b = await page.locator('.btn.big').first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }   // RESUME
    check(await page.evaluate(() => !SD.paused && !SD.ui.menu.screen), 'resume by tap failed');
    // options on mobile: touch look speed + graphics tier
    await page.evaluate(() => { SD.setPaused(true); SD.ui.menu.push('options'); });
    const opts = await page.evaluate(() => ({ touch: !!document.getElementById('opt-touchSensitivity'), tier: !!document.getElementById('opt-tier'), res: !!document.getElementById('opt-resScale') }));
    check(opts.touch && opts.tier && opts.res, 'mobile options missing: ' + JSON.stringify(opts));
    // portrait -> rotate screen
    await page.setViewportSize({ width: 390, height: 844 });
    const rot = await page.evaluate(() => getComputedStyle(document.getElementById('rotate')).display);
    await page.setViewportSize({ width: 844, height: 390 });
    const rot2 = await page.evaluate(() => getComputedStyle(document.getElementById('rotate')).display);
    check(rot === 'flex' && rot2 === 'none', 'rotate screen wrong: portrait ' + rot + ', landscape ' + rot2);
    const bad = t.errors.filter(e => !/assets-lite\.js|ERR_FILE_NOT_FOUND/.test(e));
    check(bad.length === 0, 'page errors: ' + bad.join(' | '));
  } finally { await t.close(); }

  // 2. PC page: no touch controls, no pause button, no rotate screen
  const pc = await open();
  try {
    const r = await pc.page.evaluate(() => { SD.debug.step(100); SD.debug.shot({ hud: true });
      return { names: SD.ui.hud.rects.map(x => x.name).filter(n => /^touch/.test(n)), pause: !!document.getElementById('touch-pause'), rotate: !!document.getElementById('rotate'), device: SD.device }; });
    check(r.names.length === 0 && !r.pause && !r.rotate && r.device.tier === 'high' && !r.device.mobile, 'PC page must not show touch UI: ' + JSON.stringify(r));
    check(pc.errors.length === 0, 'page errors: ' + pc.errors.join(' | '));
  } finally { await pc.close(); }
};
