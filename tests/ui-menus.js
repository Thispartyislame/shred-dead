// Menus: title -> options (keyboard) -> settings persist across reload; play; pause (Esc) / resume / options /
// quit; key rebinding; death screen click-to-restart; level-end stats. Screenshots to $SHOTS or /tmp/shred-ui.
const fs = require('fs');
const path = require('path');
const { open, check } = require('./lib');
const OUT = process.env.SHOTS || '/tmp/shred-ui';

async function screen(page) { return page.evaluate(() => SD.ui.menu.screen); }
async function snap(page, name) { await page.screenshot({ path: path.join(OUT, 'ui-' + name + '.png') }); }
async function clickText(page, text) { await page.locator('#ui button', { hasText: text }).first().click(); }

module.exports = async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const t = await open({ query: 'test=1&menu=1' });
  const page = t.page;
  try {
    await page.evaluate(() => { try { localStorage.removeItem('shreddead.settings'); } catch (e) {} });
    check(await screen(page) === 'title', 'title screen not shown');
    await snap(page, 'title');

    // Keyboard: Down -> OPTIONS, Enter opens options; FOV slider changes with Right arrow; Esc returns to title.
    await page.keyboard.press('ArrowDown');
    check(await page.evaluate(() => document.activeElement.textContent) === 'OPTIONS', 'arrow down did not move focus to OPTIONS');
    await page.keyboard.press('Enter');
    check(await screen(page) === 'options', 'options not opened with Enter');
    const fov0 = await page.evaluate(() => SD.settings.fov);
    await page.evaluate(() => document.getElementById('opt-fov').focus());
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    const fov1 = await page.evaluate(() => SD.settings.fov);
    check(fov1 === fov0 + 5, 'FOV slider did not change with arrows: ' + fov0 + ' -> ' + fov1);
    await page.locator('#opt-vol-music').fill('0.3');
    check(await page.evaluate(() => SD.settings.volume.music) === 0.3, 'music volume not applied');
    await page.locator('#opt-invertY').click();
    check(await page.evaluate(() => SD.settings.invertY) === true, 'invert Y toggle failed');
    await snap(page, 'options');

    // Key rebinding (mouse click on the binding, then a key press).
    await clickText(page, 'KEY BINDINGS');
    check(await screen(page) === 'controls', 'controls screen not opened');
    await page.locator('#ui button[data-action="jump"]').click();
    await page.keyboard.press('KeyJ');
    const keys = await page.evaluate(() => SD.settings.keys);
    check(keys.jump[0] === 'KeyJ', 'jump not rebound: ' + JSON.stringify(keys.jump));
    await page.locator('#ui button[data-action="use"]').click();
    await page.keyboard.press('KeyJ');
    const keys2 = await page.evaluate(() => SD.settings.keys);
    check(keys2.use[0] === 'KeyJ' && keys2.jump.indexOf('KeyJ') < 0, 'rebinding did not move the key: ' + JSON.stringify([keys2.use, keys2.jump]));
    await snap(page, 'controls');
    await page.keyboard.press('Escape');
    check(await screen(page) === 'options', 'Esc from controls should go back to options');
    await page.keyboard.press('Escape');
    check(await screen(page) === 'title', 'Esc from options should go back to title');

    // Settings persist across a reload.
    await page.reload();
    await page.waitForFunction(() => window.SD && SD.ready);
    const saved = await page.evaluate(() => ({ fov: SD.settings.fov, music: SD.settings.volume.music, inv: SD.settings.invertY, use: SD.settings.keys.use[0] }));
    check(saved.fov === fov1 && saved.music === 0.3 && saved.inv === true && saved.use === 'KeyJ', 'settings not persisted: ' + JSON.stringify(saved));

    // Mouse: PLAY starts the game and hides the menu.
    await clickText(page, 'PLAY');
    check(await page.evaluate(() => SD.game.state === 'playing' && !SD.ui.menu.screen), 'PLAY did not start the game');

    // Esc pauses; RESUME resumes; Esc + OPTIONS + Esc back to pause; QUIT goes to title.
    await page.keyboard.press('Escape');
    check(await page.evaluate(() => SD.paused && SD.ui.menu.screen === 'pause'), 'Esc did not open pause');
    await snap(page, 'pause');
    await page.waitForTimeout(300);
    await clickText(page, 'RESUME');
    check(await page.evaluate(() => !SD.paused && !SD.ui.menu.screen), 'RESUME did not resume');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await clickText(page, 'OPTIONS');
    check(await screen(page) === 'options', 'pause -> options failed');
    await page.keyboard.press('Escape');
    check(await screen(page) === 'pause', 'Esc from options should return to pause');
    // a rebound pause key closes the pause menu too (Esc always works)
    await page.evaluate(() => { SD.settings.keys.pause = ['KeyO']; });
    await page.waitForTimeout(300);
    await page.keyboard.press('KeyO');
    check(await page.evaluate(() => !SD.paused && !SD.ui.menu.screen), 'rebound pause key did not close pause');
    await page.keyboard.press('KeyO');
    check(await page.evaluate(() => SD.paused && SD.ui.menu.screen === 'pause'), 'rebound pause key did not open pause');
    await page.evaluate(() => { SD.settings.keys.pause = ['Escape', 'KeyP']; });
    await clickText(page, 'QUIT TO TITLE');
    check(await page.evaluate(() => SD.ui.menu.screen === 'title' && SD.game.state === 'title' && !SD.paused), 'quit to title failed');

    // Death: booed-off screen; clicking anywhere restarts.
    await clickText(page, 'PLAY');
    await page.evaluate(() => { SD.world.player.stamina = 0; SD.world.player.dead = true; SD.game.state = 'dead'; SD.emit('player_dead', {}); });
    await page.waitForFunction(() => SD.ui.menu.screen === 'death');
    // input is ignored for the first second (a held fire button must not skip the screen)
    await page.mouse.click(40, 40);
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => SD.ui.menu.screen === 'death'), 'death screen accepted input immediately');
    await page.waitForTimeout(1100);
    await snap(page, 'death');
    await page.mouse.click(40, 40);
    check(await page.evaluate(() => SD.game.state === 'playing' && !SD.ui.menu.screen && SD.world.player.stamina > 0), 'click on death screen did not restart');
    // a press that started before the screen was ready does not count (mouse held down through death)
    await page.mouse.move(60, 60); await page.mouse.down();
    await page.evaluate(() => { SD.world.player.dead = true; SD.game.state = 'dead'; SD.emit('player_dead', {}); });
    await page.waitForFunction(() => SD.ui.menu.screen === 'death');
    await page.waitForTimeout(1100);
    await page.mouse.up();
    check(await page.evaluate(() => SD.ui.menu.screen === 'death'), 'stale mouse press restarted from the death screen');
    await page.mouse.click(60, 60);
    check(await page.evaluate(() => SD.game.state === 'playing' && !SD.ui.menu.screen), 'fresh click after the guard did not restart');

    // Level end: stats shown; keyboard Enter on PLAY AGAIN restarts.
    await page.evaluate(() => { SD.game.state = 'end'; SD.emit('level_end', { stats: { kills: 42, totalKills: 50, secrets: 2, totalSecrets: 3, time: 754.2, bestCombo: 7, hypePeak: 100 } }); });
    await page.waitForFunction(() => SD.ui.menu.screen === 'end');
    const txt = await page.evaluate(() => document.getElementById('ui').textContent);
    ['42 / 50', '2 / 3', '12:34', 'X7', '100%'].forEach(s => check(txt.indexOf(s) >= 0, 'end screen missing ' + s));
    await page.waitForTimeout(1100);
    await snap(page, 'end');
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => SD.game.state === 'playing' && !SD.ui.menu.screen), 'Enter on PLAY AGAIN did not restart');
    check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
  } finally { await t.close(); }

  // Menus fit at small and large windows (nothing cut off).
  for (const [w, h] of [[1024, 768], [1920, 1080], [800, 450]]) {
    const t2 = await open({ query: 'test=1&menu=1', viewport: { width: w, height: h } });
    try {
      for (const name of ['title', 'options', 'controls']) {
        const r = await t2.page.evaluate(n => {
          SD.ui.menu.show(n);
          const b = document.querySelector('#ui .box').getBoundingClientRect();
          const items = Array.from(document.querySelectorAll('#ui [data-nav]')).map(e => e.getBoundingClientRect());
          return { b: [b.left, b.top, b.right, b.bottom], scroll: document.querySelector('#ui .box').scrollHeight > document.querySelector('#ui .box').clientHeight + 2,
            out: items.filter(r => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight).length };
        }, name);
        check(r.out === 0 && !r.scroll, name + ' does not fit at ' + w + 'x' + h + ': ' + JSON.stringify(r));
        await t2.page.screenshot({ path: path.join(OUT, `ui-${name}-${w}x${h}.png`) });
      }
    } finally { await t2.close(); }
  }
};
