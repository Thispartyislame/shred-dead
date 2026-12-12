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
        const hc = document.getElementById('hud'), g = hc.getContext('2d'), px = g.getImageData(0, Math.round(hc.height * 0.93), hc.width, 4).data;
        let lit = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) lit++;
        return { rects, view: [view.width, view.height], hud: [hud.width, hud.height], lit, frac: lit / (hc.width * 4), font: SD.ui.font.loaded };
      });
      check(r.frac > 0.9, 'status bar not drawn: ' + r.frac);
      check(r.font, 'embedded HUD font did not load');
      check(r.view[0] === r.hud[0] && r.view[1] === r.hud[1], 'hud and view canvases differ in size ' + JSON.stringify(r));
      const names = r.rects.map(x => x.name);
      ['banner', 'toast0', 'pickup0'].forEach(n => check(names.indexOf(n) >= 0, 'missing HUD element ' + n + ' in ' + names));
      for (let i = 0; i < r.rects.length; i++) for (let j = i + 1; j < r.rects.length; j++) {
        const a = r.rects[i], b = r.rects[j];
        check(!overlaps(a, b), 'HUD overlap: ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
        check(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1280 && a.y + a.h <= 720, 'HUD element off screen: ' + JSON.stringify(a));
      }
      const d = await page.evaluate(() => SD.debug.shot({ hud: true }));
      fs.writeFileSync(path.join(OUT, `ui-hud-${w}x${h}.png`), Buffer.from(d.split(',')[1], 'base64'));
      await page.screenshot({ path: path.join(OUT, `ui-page-${w}x${h}.png`) });
      check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
    } finally { await t.close(); }
  }

  // Boss bar: only while the boss phase runs and the boss is alive. Death: timed overlays are dropped
  // (the game clock stops on death, so they would never expire).
  const tb = await open();
  try {
    const r = await tb.page.evaluate(() => {
      const H = SD.ui.hud, out = {}, p = SD.world.player;
      const boss = SD.debug.spawn('lefty', p.x + 3, p.y);
      const e = SD.world.entities.find(x => x.id === boss);
      SD.world.phase = 'boss'; SD.emit('boss_phase', { n: 1 });
      SD.debug.shot({ hud: true }); out.alive = H.rects.some(x => x.name === 'boss');
      e.hp = 0; e.dead = true; SD.debug.shot({ hud: true }); out.deadSamePhase = H.rects.some(x => x.name === 'boss');
      e.hp = 500; e.dead = false; SD.world.phase = 'escape'; SD.debug.shot({ hud: true }); out.escape = H.rects.some(x => x.name === 'boss');
      SD.emit('say', { text: 'A long message that would otherwise hang around forever after you die on stage' });
      SD.emit('wave_start', { index: 0, total: 5 }); SD.emit('pickup', { type: 'picks', amount: 15 });
      SD.emit('player_hurt', { damage: 5, fromAngle: 0 });
      SD.debug.shot({ hud: true }); out.before = H.rects.map(x => x.name).filter(n => !/^panel/.test(n));
      p.stamina = 0; p.dead = true; SD.game.state = 'dead';
      SD.debug.shot({ hud: true }); out.after = H.rects.map(x => x.name).filter(n => !/^panel/.test(n));
      out.queued = H.state.queue.length + H.state.toasts.length + H.state.hurts.length + (H.state.banner ? 1 : 0);
      return out;
    });
    check(r.alive && !r.deadSamePhase && !r.escape, 'boss bar visibility wrong: ' + JSON.stringify(r));
    check(r.before.length >= 3 && r.after.length === 0 && r.queued === 0, 'overlays not cleared on death: ' + JSON.stringify(r));
    check(tb.errors.length === 0, 'page errors: ' + tb.errors.join(' | '));
  } finally { await tb.close(); }

  // Objective pointer: points to the stage during 'return', to the pass during 'find_pass'; the arrow turns with
  // the player (target ahead -> up, target to the left -> left), and fades when the target is close and in view.
  const to = await open();
  try {
    const r = await to.page.evaluate(() => {
      const H = SD.ui.hud, p = SD.world.player, out = {};
      const tr = SD.world.level.triggers.find(x => x.id === 'stage');
      const cx = (tr.x0 + tr.x1 + 1) / 2, cy = (tr.y0 + tr.y1 + 1) / 2;
      SD.world.phase = 'return';
      const shoot = ang => { p.angle = ang; p.pangle = ang; SD.debug.shot({ hud: true }); return Object.assign({}, H.state.obj); };
      // stand 10 units west of the stage centre
      p.x = p.px = cx - 10; p.y = p.py = cy;
      out.ahead = shoot(0);                       // facing east, target ahead
      out.left = shoot(Math.PI / 2);              // facing south, target to the east = player's left
      out.right = shoot(-Math.PI / 2);            // facing north, target to the right
      out.behind = shoot(Math.PI);
      p.x = p.px = cx - 1; out.close = shoot(0);  // close and in view -> faded
      SD.world.phase = 'find_pass';
      let pass = SD.world.entities.find(e => e.type === 'key_pass' && !e.dead && !e.hidden);
      if (!pass) { const id = SD.debug.spawn('key_pass', p.x, p.y + 6); pass = SD.world.entities.find(e => e.id === id); }
      out.pass = shoot(Math.atan2(pass.y - p.y, pass.x - p.x));
      SD.world.phase = 'waves'; SD.debug.shot({ hud: true }); out.none = H.state.obj;
      return out;
    });
    check(r.ahead.label === 'STAGE' && r.ahead.dirY < -0.9 && Math.abs(r.ahead.dirX) < 0.1, 'arrow should point up when the stage is ahead: ' + JSON.stringify(r.ahead));
    check(r.left.dirX < -0.9, 'arrow should point left: ' + JSON.stringify(r.left));
    check(r.right.dirX > 0.9, 'arrow should point right: ' + JSON.stringify(r.right));
    check(r.behind.dirY > 0.9, 'arrow should point down when the target is behind: ' + JSON.stringify(r.behind));
    check(Math.abs(r.ahead.dist - 10) < 0.01 && r.ahead.alpha === 1 && r.close.alpha < 0.05, 'distance/fade wrong: ' + JSON.stringify([r.ahead, r.close]));
    check((r.pass.label === 'PASS' && r.pass.dirY < -0.9), 'pass pointer wrong: ' + JSON.stringify(r.pass));
    check(r.none === null, 'no pointer expected outside objective phases');
    check(to.errors.length === 0, 'page errors: ' + to.errors.join(' | '));
  } finally { await to.close(); }

  // View-model animation states follow combat events (deterministic through SD.debug.step). Runs twice: with the
  // packed view atlas (or a stand-in one when assets.js predates it) -> SD.view.weapon per C9, and with no view
  // atlas -> the old 2D drawing, SD.view.weapon null.
  for (const mode of ['view', 'legacy']) {
    const t = await open();
    try {
      const s = await t.page.evaluate((mode) => {
        const H = SD.ui.hud, out = { mode };
        if (mode === 'legacy') delete SD.ASSETS.view;
        else if (!(SD.ASSETS.view && SD.ASSETS.view.regions && SD.ASSETS.view.regions['old_faithful/idle_0'])) {
          const regions = {}, box = { page: 0, x: 0, y: 0, w: 8, h: 8, sx: 300, sy: 200 };
          for (const w of ['old_faithful', 'twang_gun', 'low_end']) {
            regions[w + '/idle_0'] = box;
            for (let n = 0; n < 5; n++) regions[w + '/fire_' + n] = box;     // 5 fire frames: counts must come from the atlas
            for (let n = 0; n < 4; n++) regions[w + '/bash_' + n] = box;
          }
          for (let n = 0; n < 3; n++) regions['twang_gun/raise_' + n] = box;  // only the banjo has raise frames
          SD.ASSETS.view = { pages: [], normals: [], regions };
          out.fake = true;
        }
        const key = () => SD.view.weapon ? SD.view.weapon.key : null;
        const snap = () => { SD.debug.shot({ hud: true }); return SD.view.weapon ? Object.assign({}, SD.view.weapon) : null; };
        out.fireCount = H.frameCount('old_faithful', 'fire');
        SD.debug.step(50);
        out.idle0 = snap();
        SD.emit('shot', { weapon: 'old_faithful', instrument: 'electric', intensity: 0.5 }); snap();
        out.fire = H.weaponFrame().state; out.fireKey = key();
        SD.debug.step(100); snap(); out.fireLate = key();
        SD.debug.step(500);
        SD.emit('bash', { weapon: 'old_faithful', hit: false }); snap();
        out.bash = H.weaponFrame().state; out.bashKey = key();
        SD.debug.step(500); out.idle = snap(); out.idleState = H.weaponFrame().state;
        // landing dip
        SD.emit('sfx', { name: 'land' }); SD.debug.step(150); out.land = snap();
        SD.debug.step(500); out.afterLand = snap();
        // turning right: the instrument lags to the left
        for (let i = 0; i < 6; i++) { SD.debug.look(0.05, 0); SD.debug.step(17); snap(); }
        out.turn = snap();
        for (let i = 0; i < 40; i++) { SD.debug.step(17); snap(); } out.settled = snap();
        // switch: lower then raise (twang gun has raise frames in the stand-in atlas)
        SD.debug.give('twang_gun'); SD.debug.step(50); out.lowering = snap(); out.lowerPose = H.pose();
        SD.debug.step(150); out.raising = snap(); out.raisePose = H.pose();
        SD.debug.step(400); snap(); out.shown = H.state.shown; out.afterSwitch = key();
        // hidden on death, back after restart, hidden at the end screen
        const p = SD.world.player;
        SD.game.state = 'dead'; p.dead = true; snap(); out.dead = SD.view.weapon;
        p.dead = false; SD.game.state = 'playing'; snap(); out.alive = !!SD.view.weapon || mode === 'legacy';
        SD.game.state = 'end'; snap(); out.end = SD.view.weapon;
        SD.game.state = 'title'; snap(); out.title = SD.view.weapon;
        return out;
      }, mode);
      check(s.fire === 'fire' && s.bash === 'bash' && s.idleState === 'idle', 'weapon anim states wrong: ' + JSON.stringify(s));
      check(s.shown === 'twang_gun', 'weapon switch anim wrong: ' + JSON.stringify(s));
      check(s.dead == null && s.end == null && s.title == null && s.alive, 'view model should hide on death/end/title: ' + JSON.stringify(s));
      if (mode === 'legacy') {
        check(s.idle0 === null && s.fireKey === null, 'no view atlas -> SD.view.weapon must stay null: ' + JSON.stringify(s));
        check(s.lowerPose.dy > 0, 'legacy switch should slide down: ' + JSON.stringify(s.lowerPose));
      } else {
        const w = s.idle0;
        check(w && w.key === 'old_faithful/idle_0' && w.scale === 1 && w.alpha === 1 && Math.abs(w.dx) < 1 && Math.abs(w.dy) < 1, 'idle view weapon wrong: ' + JSON.stringify(w));
        check(s.fireKey === 'old_faithful/fire_0', 'fire key wrong: ' + s.fireKey);
        if (s.fake) {
          check(s.fireCount === 5, 'frame count should come from the atlas: ' + s.fireCount);
          check(s.fireLate === 'old_faithful/fire_3', 'fire frame at 0.1 s of 5 frames over 0.15 s: ' + s.fireLate);
          check(/^old_faithful\//.test(s.lowering.key), 'old weapon (no raise frames) slides down: ' + JSON.stringify(s.lowering));
          check(s.lowerPose.dy > 0, 'lowering without raise frames should slide: ' + JSON.stringify(s.lowerPose));
          check(/^twang_gun\/raise_[0-2]$/.test(s.raising.key), 'raise frames expected for the banjo: ' + JSON.stringify(s.raising));
        }
        check(/^old_faithful\/bash_\d$/.test(s.bashKey), 'bash key wrong: ' + s.bashKey);
        check(/^old_faithful\/idle_\d$/.test(s.idle.key), 'back to idle: ' + JSON.stringify(s.idle));
        check(s.land.dy >= 12 && Math.abs(s.afterLand.dy) < 2, 'landing dip wrong: ' + JSON.stringify([s.land, s.afterLand]));
        check(s.turn.dx <= -8 && Math.abs(s.settled.dx) < 2, 'turn sway wrong: ' + JSON.stringify([s.turn, s.settled]));
        check(/^twang_gun\/idle_\d$/.test(s.afterSwitch), 'after switch: ' + s.afterSwitch);
      }
      check(t.errors.length === 0, 'page errors: ' + t.errors.join(' | '));
    } finally { await t.close(); }
  }
};
