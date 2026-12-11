// HUD: drawn over the view at 1920x1080, 1280x720 and 1024x768; canvases stacked; no HUD element overlaps another;
// view-model instrument animates on shot/bash/switch. Screenshots go to $SHOTS or /tmp/shred-ui.
const fs = require('fs');
const path = require('path');
const { open, check } = require('./lib');
const OUT = process.env.SHOTS || '/tmp/shred-ui';

function overlaps(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

module.exports = async function () {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [w, h] of [[1920, 1080], [1280, 720], [1024, 768]]) {
    const t = await open({ viewport: { width: w, height: h } });
    try {
      const page = t.page;
      check(await page.evaluate(() => SD.game.state === 'playing' && !!SD.world.player), 'game not started in test mode');
      const r = await page.evaluate(() => {
        SD.debug.step(100);
        const p = SD.world.player;
        p.hype = 85; p.combo = 4; p.keys.pass = true;
        SD.emit('say', { text: 'The Backstage Pass is somewhere in the green room. Go find it before the headliner shows up!' });
        SD.emit('say', { text: 'Secret found!' });
        SD.emit('wave_start', { index: 2, total: 5 });
        SD.emit('pickup', { type: 'picks', amount: 15 });
        SD.emit('pickup', { type: 'leather_jacket', amount: 50 });
        SD.emit('pickup', { type: 'key_pass', amount: 1 });
        SD.emit('player_hurt', { damage: 8, fromAngle: p.angle + Math.PI });
        SD.emit('shot', { weapon: p.weapon, instrument: 'electric', intensity: 0.5 });
        SD.debug.step(300);
        SD.debug.shot({ hud: true });
        const rects = SD.ui.hud.rects.slice();
        const view = document.getElementById('view').getBoundingClientRect(), hud = document.getElementById('hud').getBoundingClientRect();
        // the bottom bar must actually be drawn
        const g = document.getElementById('hud').getContext('2d'), px = g.getImageData(0, 340, 640, 10).data;
        let lit = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) lit++;
        return { rects, view: [view.width, view.height], hud: [hud.width, hud.height], lit };
      });
      check(r.lit > 5000, 'status bar not drawn');
      check(r.view[0] === r.hud[0] && r.view[1] === r.hud[1], 'hud and view canvases differ in size ' + JSON.stringify(r));
      const names = r.rects.map(x => x.name);
      ['banner', 'toast0', 'toast1', 'pickup0'].forEach(n => check(names.indexOf(n) >= 0, 'missing HUD element ' + n + ' in ' + names));
      for (let i = 0; i < r.rects.length; i++) for (let j = i + 1; j < r.rects.length; j++) {
        const a = r.rects[i], b = r.rects[j];
        check(!overlaps(a, b), 'HUD overlap: ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
        check(a.x >= 0 && a.y >= 0 && a.x + a.w <= 640 && a.y + a.h <= 360, 'HUD element off screen: ' + JSON.stringify(a));
      }
      const d = await page.evaluate(() => SD.debug.shot({ hud: true }));
      fs.writeFileSync(path.join(OUT, `ui-hud-${w}x${h}.png`), Buffer.from(d.split(',')[1], 'base64'));
      await page.screenshot({ path: path.join(OUT, `ui-page-${w}x${h}.png`) });
      check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
    } finally { await t.close(); }
  }

  // View-model animation states follow combat events (deterministic through SD.debug.step).
  const t = await open();
  try {
    const s = await t.page.evaluate(() => {
      const H = SD.ui.hud, out = {};
      SD.debug.step(50);
      SD.emit('shot', { weapon: 'old_faithful', instrument: 'electric', intensity: 0.5 }); SD.debug.shot({ hud: true });
      out.fire = H.weaponFrame().state;
      SD.debug.step(500);
      SD.emit('bash', { weapon: 'old_faithful', hit: false }); SD.debug.shot({ hud: true });
      out.bash = H.weaponFrame().state;
      SD.debug.step(500); SD.debug.shot({ hud: true });
      out.idle = H.weaponFrame().state;
      SD.debug.give('twang_gun'); SD.debug.step(50); SD.debug.shot({ hud: true });
      out.lowering = H.weaponFrame().dy > 0;
      SD.debug.step(400); SD.debug.shot({ hud: true });
      out.shown = H.state.shown;
      return out;
    });
    check(s.fire === 'fire' && s.bash === 'bash' && s.idle === 'idle', 'weapon anim states wrong: ' + JSON.stringify(s));
    check(s.lowering && s.shown === 'twang_gun', 'weapon switch anim wrong: ' + JSON.stringify(s));
    check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
  } finally { await t.close(); }
};
