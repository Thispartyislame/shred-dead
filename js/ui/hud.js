// HUD on the #hud canvas (640x360, pixel-crisp): status bar, crosshair, damage
// direction, toasts, wave banner, boss bar. Drawn every frame (SD.onFrame). Missing art -> simple shapes.
// Also drives the first-person instrument (SD.view.weapon, contract C9), which the engine draws in WebGL.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var W = 640, H = 360, BAR_H = 40, BAR_Y = H - BAR_H;
  var F = function () { return U.font; };
  var hud = U.hud = { canvas: null, ctx: null, atlas: null, atlasOk: false };
  var st = {
    shown: null, fireT: -9, bashT: -9, switchT: -9, switchTo: null, bobPhase: 0, bobAmp: 0,
    hurtT: -9, hurts: [], toasts: [], pickups: [], banner: null, bossOn: false, bossMax: 0, lastFrameT: 0
  };
  hud.state = st;

  function now() { return (SD.world && typeof SD.world.time === 'number') ? SD.world.time : 0; }
  function player() { return SD.world && SD.world.player; }
  function region(name) { var a = SD.ASSETS && SD.ASSETS.hud; return hud.atlasOk && a && a.regions ? a.regions[name] : null; }
  function blit(g, name, x, y, w, h, flip) {
    var r = region(name); if (!r) return false;
    w = w || r.w; h = h || r.h;
    if (flip) { g.save(); g.translate(Math.round(x + w), Math.round(y)); g.scale(-1, 1); g.drawImage(hud.atlas, r.x, r.y, r.w, r.h, 0, 0, w, h); g.restore(); }
    else g.drawImage(hud.atlas, r.x, r.y, r.w, r.h, Math.round(x), Math.round(y), w, h);
    return true;
  }

  hud.init = function (canvas) {
    hud.canvas = canvas;
    if (!canvas) return;
    canvas.width = W; canvas.height = H;
    hud.ctx = canvas.getContext('2d');
    hud.ctx.imageSmoothingEnabled = false;
    var a = SD.ASSETS && SD.ASSETS.hud;
    if (a && a.image) {
      var img = new Image();
      img.onload = function () { hud.atlas = img; hud.atlasOk = true; };
      img.onerror = function () { hud.atlasOk = false; };
      img.src = a.image;
      hud.atlasReady = img.decode ? img.decode().then(function () { hud.atlas = img; hud.atlasOk = true; }, function () {}) : Promise.resolve();
    } else hud.atlasReady = Promise.resolve();
    wire();
  };

  // ---- Events -------------------------------------------------------------------------------------------
  // Messages: one line on screen at a time. Long text is split into lines that follow each other; at most
  // four lines wait in the queue (oldest dropped). Each line stays ~1-3 s depending on its length.
  st.queue = [];
  function toast(text, opts) {
    opts = opts || {};
    var sentences = String(text).toUpperCase().match(/[^.!?]+[.!?]*\s*/g) || [String(text)];
    var lines = [];                    // split at sentence ends first, so a line never stops mid-sentence if avoidable
    sentences.forEach(function (sn) {
      var cur = lines.length ? lines[lines.length - 1] : null;
      sn = sn.trim(); if (!sn) return;
      if (cur != null && (cur + ' ' + sn).length <= TOAST_CHARS && cur.length < 24) lines[lines.length - 1] = cur + ' ' + sn;
      else F().wrap(sn, TOAST_CHARS).forEach(function (l) { lines.push(l); });
    });
    lines.forEach(function (line) {
      st.queue.push({ text: line, life: opts.life || Math.min(3, 1 + 0.045 * line.length), color: opts.color || '#fff' });
    });
    while (st.queue.length > 4) st.queue.shift();
  }
  var TOAST_CHARS = 50;
  hud.toast = toast;
  var PICK_TEXT = { nachos: ['STAMINA', '#ff6a5a'], energy_drink: ['MOJO', '#5ae0ff'], picks: ['MOJO', '#5ae0ff'],
    leather_jacket: ['LEATHER', '#d9a066'], key_pass: ['BACKSTAGE PASS!', '#ffe14d'], power_encore: ['ENCORE!', '#ff4dd2'],
    weapon_twang_gun: ['TWANG GUN!', '#9dff6a'], weapon_low_end: ['LOW END!', '#9dff6a'] };
  function wire() {
    if (!SD.on) return;
    SD.on('shot', function () { st.fireT = now(); });
    SD.on('bash', function () { st.bashT = now(); });
    SD.on('sfx', function (e) { if (e && e.name === 'land') vm.landT = now(); });
    SD.on('beat', function () { vm.beatT = now(); });
    SD.on('weapon_switch', function (e) {
      if (!e || !e.weapon) return;
      if (!st.shown) { st.shown = e.weapon; return; }
      if (e.weapon === st.shown && st.switchTo == null) return;
      st.switchTo = e.weapon; st.switchT = now();
    });
    SD.on('player_hurt', function (e) { st.hurtT = now(); st.hurts.push({ a: e && e.fromAngle, t: now() }); if (st.hurts.length > 6) st.hurts.shift(); });
    SD.on('pickup', function (e) {
      if (!e) return;
      var p = PICK_TEXT[e.type] || [String(e.type || '').replace(/_/g, ' ').toUpperCase(), '#fff'];
      var amt = typeof e.amount === 'number' && e.amount > 1 && /STAMINA|MOJO|LEATHER/.test(p[0]) ? '+' + Math.round(e.amount) + ' ' : '';
      st.pickups.push({ text: amt + p[0], color: p[1], t: now() });
      if (st.pickups.length > 4) st.pickups.shift();
    });
    SD.on('say', function (e) { if (e && e.text) toast(e.text); });
    SD.on('wave_start', function (e) { st.banner = { text: 'WAVE ' + ((e && e.index != null ? e.index : 0) + 1) + '/' + ((e && e.total) || '?'), sub: 'HERE THEY COME!', t: now(), color: '#ff4dd2' }; });
    SD.on('wave_clear', function (e) { st.banner = { text: 'WAVE CLEARED!', t: now(), color: '#9dff6a' }; });
    SD.on('secret', function (e) {
      var tot = SD.game && SD.game.stats && SD.game.stats.totalSecrets;
      toast('SECRET FOUND! ' + ((e && e.count) || '') + (tot ? '/' + tot : ''), { color: '#ffe14d' });
    });
    SD.on('boss_phase', function () { st.bossOn = true; });
    SD.on('player_dead', function () { st.toasts = []; st.queue = []; st.banner = null; st.pickups = []; st.hurts = []; try { hud.draw(1, 0); } catch (e) {} });
    SD.on('powerup', function (e) { if (e && e.type === 'encore' && e.on) st.banner = { text: 'ENCORE!', sub: 'THE CROWD GOES WILD', t: now(), color: '#ffe14d' }; });
    SD.on('level_start', function () {
      st.toasts = []; st.queue = []; st.pickups = []; st.hurts = []; st.banner = null; st.bossOn = false; st.bossMax = 0;
      st.fireT = st.bashT = st.switchT = st.hurtT = -9; st.switchTo = null; st.shown = null;
      vm.t = vm.x = null; vm.swayX = vm.swayY = 0; vm.landT = vm.beatT = -9; st.bobAmp = 0;
    });
  }

  // ---- Drawing --------------------------------------------------------------------------------------------
  hud.visible = function () {
    var s = SD.game && SD.game.state;
    return !!(player() && (s === 'playing' || s === 'paused' || s === 'dead'));
  };
  hud.draw = function (alpha, realDt) {
    var w = hud.updateView(alpha);
    var g = hud.ctx; if (!g) return;
    g.clearRect(0, 0, W, H);
    if (!hud.visible()) return;
    var p = player(), t = now();
    if (!p.dead) { if (w && !SD.view.weapon) drawWeapon2D(g, p, w); drawCrosshair(g, p); drawHurt(g, p, t); }
    st.obj = null;
    if ((p.powerups && p.powerups.encore) > 0) drawEncoreFrame(g, t);
    hud.rects = [];
    drawBar(g, p, t);
    // The game clock stops on death / level end, so timed overlays would never expire: drop them.
    if (p.dead || (SD.game && SD.game.state === 'dead')) { st.toasts = []; st.queue = []; st.banner = null; st.pickups = []; st.hurts = []; return; }
    drawObjective(g, p, t, alpha);
    drawBoss(g, t);
    var ty = drawToasts(g, t);
    drawBanner(g, t, ty);
    drawPickups(g, t);
  };

  // ---- View model (contract C9) ------------------------------------------------------------------------------
  // The HUD decides what the instrument does each frame (state, frame, bob, sway, raise/lower) and writes
  // SD.view.weapon = { key, dx, dy, scale, alpha }; the engine draws it in WebGL, lit by the room. Every motion is
  // driven by world time and positions (not by how often this runs), so calling it twice in a frame (engine before
  // its view pass, HUD after) changes nothing, and SD.debug.step drives it in tests. Without view art for the
  // weapon (old assets.js) the instrument is drawn on the 2D canvas as before and SD.view.weapon stays null.
  var LOWER = 0.15, RAISE = 0.15, FIRE_T = 0.15, BASH_T = 0.32, SLIDE = 140;
  var vm = st.vm = { t: null, x: null, y: null, ang: null, pitch: null, swayX: 0, swayY: 0, landT: -9, beatT: -9 };
  function viewRegions() { var v = SD.ASSETS && SD.ASSETS.view; return v && v.regions ? v.regions : null; }
  function useView(id) { var r = viewRegions(); return !!(r && r[id + '/idle_0']); }
  // number of frames <weapon>/<state>_0..n-1 in the view atlas (or weapons/<weapon>_<state>_n in the old hud atlas)
  var countCache = { regions: null, n: {} };
  function frameCount(id, state, view) {
    var regs = view ? viewRegions() : (SD.ASSETS && SD.ASSETS.hud && SD.ASSETS.hud.regions);
    if (!regs) return 0;
    if (countCache.regions !== regs) { countCache.regions = regs; countCache.n = {}; }
    var ck = (view ? 'v:' : 'h:') + id + '/' + state;
    if (countCache.n[ck] == null) {
      var n = 0;
      while (regs[view ? id + '/' + state + '_' + n : 'weapons/' + id + '_' + state + '_' + n]) n++;
      countCache.n[ck] = n;
    }
    return countCache.n[ck];
  }
  hud.frameCount = function (id, state) { return frameCount(id, state, useView(id)); };
  function lerpA(a, b, k) { var d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; }

  function updateBob(p, alpha) {
    var a = alpha == null ? 1 : alpha, t = now();
    var x = p.px != null ? p.px + (p.x - p.px) * a : p.x;
    var y = p.py != null ? p.py + (p.y - p.py) * a : p.y;
    var ang = p.pangle != null ? lerpA(p.pangle, p.angle || 0, a) : (p.angle || 0), pitch = p.pitch || 0;
    var dt = vm.t == null ? 0 : t - vm.t;
    if (dt < 0 || dt > 0.5 || vm.x == null) {         // fresh start, teleport or a long gap: settle
      vm.x = x; vm.y = y; vm.ang = ang; vm.pitch = pitch; vm.t = t; vm.swayX = vm.swayY = 0; return;
    }
    // walk bob: phase follows distance walked, amplitude follows speed of the last tick
    var moved = Math.hypot(x - vm.x, y - vm.y);
    if (moved < 0.5) st.bobPhase += moved * 3.2;
    var sp = (p.px != null) ? Math.hypot(p.x - p.px, p.y - p.py) * 60 : 0;
    var target = (p.onGround === false) ? 0 : Math.min(1, sp / 4);
    var k = 1 - Math.exp(-dt * 12);
    st.bobAmp += (target - st.bobAmp) * k;
    // sway: the instrument lags behind turning (turn right -> it drifts left) and looking up/down
    if (dt > 0) {
      var dAng = ang - vm.ang; while (dAng > Math.PI) dAng -= 2 * Math.PI; while (dAng < -Math.PI) dAng += 2 * Math.PI;
      var tx = Math.max(-18, Math.min(18, -dAng / dt * 5)), ty = Math.max(-10, Math.min(10, (pitch - vm.pitch) / dt * 4));
      var ks = 1 - Math.exp(-dt * 10);
      vm.swayX += (tx - vm.swayX) * ks; vm.swayY += (ty - vm.swayY) * ks;
    }
    vm.x = x; vm.y = y; vm.ang = ang; vm.pitch = pitch; vm.t = t;
  }

  // -> { id, state, frame, dy, flash }: which frame to show now, plus the switch slide offset
  function weaponFrame(p, t) {
    var dy = 0, state = 'idle', frame = 0;
    var sw = st.switchTo != null ? (t - st.switchT) : 99;
    if (sw < 0) { st.switchT = t; sw = 0; }
    if (st.switchTo != null && sw >= LOWER) { st.shown = st.switchTo; st.switchTo = null; }  // switchT stays: raise runs LOWER..LOWER+RAISE
    var id = st.shown || p.weapon || 'old_faithful', view = useView(id);
    var since = t - st.switchT, n;
    if (st.switchTo != null) {                                   // lowering the old instrument
      var u = sw / LOWER; n = frameCount(id, 'raise', view);
      if (n) { state = 'raise'; frame = Math.max(0, Math.min(n - 1, n - 1 - Math.floor(u * n))); }
      else dy = u * SLIDE;
      return { id: id, state: state, frame: frame, dy: dy, flash: false };
    }
    if (since >= LOWER && since < LOWER + RAISE) {               // raising the new one
      var v = (since - LOWER) / RAISE; n = frameCount(id, 'raise', view);
      if (n) return { id: id, state: 'raise', frame: Math.min(n - 1, Math.floor(v * n)), dy: 0, flash: false };
      dy = (1 - v) * SLIDE;
    }
    var bt = t - st.bashT, ft = t - st.fireT;
    if (bt >= 0 && bt < BASH_T) { state = 'bash'; n = frameCount(id, 'bash', view) || 4; frame = Math.min(n - 1, Math.floor(bt / BASH_T * n)); }
    else if (ft >= 0 && ft < FIRE_T) { state = 'fire'; n = frameCount(id, 'fire', view) || 3; frame = Math.min(n - 1, Math.floor(ft / FIRE_T * n)); if (ft < FIRE_T / 3) dy += 4; }
    return { id: id, state: state, frame: frame, dy: dy, flash: state === 'fire' && ft < FIRE_T * 2 / 3 };
  }

  // Full offset for this frame: switch slide + walk bob + sway + landing dip + a beat pulse when hyped / Encore.
  function viewPose(p, t) {
    var wf = weaponFrame(p, t);
    var bx = Math.sin(st.bobPhase) * 7 * st.bobAmp, by = Math.abs(Math.cos(st.bobPhase)) * 6 * st.bobAmp;
    var lt = t - vm.landT, land = (lt >= 0 && lt < 0.3) ? Math.sin(lt / 0.3 * Math.PI) * 12 : 0;
    var enc = (p.powerups && p.powerups.encore) > 0, bt = t - vm.beatT, pulse = 0;
    if ((enc || p.hype >= 80) && bt >= 0 && bt < 0.2) pulse = -(enc ? 4 : 2) * (1 - bt / 0.2);   // kicks up on the beat
    wf.dx = bx + vm.swayX;
    wf.dy = wf.dy + by + vm.swayY + land + pulse;
    return wf;
  }

  // Writes SD.view.weapon (contract C9). Safe to call more than once per frame (engine may call it before its
  // view-model pass so the pose matches the frame it draws). Returns the pose, or null when hidden.
  hud.updateView = function (alpha) {
    SD.view = SD.view || {};
    var p = player(), s = SD.game && SD.game.state;
    if (!p || p.dead || !(s === 'playing' || s === 'paused') || !hud.visible()) { SD.view.weapon = null; return null; }
    if (!st.shown) st.shown = p.weapon;
    var t = now();
    if (st.switchTo == null && p.weapon && p.weapon !== st.shown) { st.switchTo = p.weapon; st.switchT = t; }
    updateBob(p, alpha);
    var w = viewPose(p, t);
    st.pose = w;
    if (!useView(w.id)) { SD.view.weapon = null; return w; }
    var key = w.id + '/' + w.state + '_' + w.frame;
    if (!viewRegions()[key]) key = w.id + '/idle_0';
    SD.view.weapon = { key: key, dx: Math.round(w.dx), dy: Math.round(w.dy), scale: 1, alpha: 1 };
    return w;
  };
  SD.view = SD.view || {};
  SD.view.update = hud.updateView;

  // Fallback for asset files without a view atlas: the old 2D drawing on the #hud canvas.
  function drawWeapon2D(g, p, w) {
    var id = w.id, name = 'weapons/' + id + '_' + w.state + '_' + w.frame;
    var r = region(name) || region('weapons/' + id + '_idle_0');
    if (r) {
      var sc = r.h <= 100 ? 2 : 1;                 // tiny sprites get doubled, big ones drawn 1:1
      var ww = r.w * sc, h = r.h * sc;
      var x = W / 2 - ww / 2 + w.dx, y = BAR_Y + 2 - h + w.dy;   // bottom edge sits on the bar's neon trim
      if (w.flash) drawMuzzle(g, W / 2 + w.dx, y + 4, id);
      blit(g, region(name) ? name : 'weapons/' + id + '_idle_0', x, y, ww, h);
    } else fallbackWeapon(g, id, w, w.dx, 0, w.flash);
  }
  var WCOL = { old_faithful: ['#b33', '#f5d0a0'], twang_gun: ['#d8c79a', '#7a4a20'], low_end: ['#2b4fbf', '#e0e0e0'] };
  function fallbackWeapon(g, id, wf, bx, by, flash) {
    var c = WCOL[id] || ['#888', '#ddd'];
    var cx = W / 2 + 30 + bx, base = BAR_Y + 10 + by + wf.dy;
    var swing = wf.state === 'bash' ? [-0.5, -0.9, 0.3, 0.1][Math.min(3, wf.frame)] : 0;
    g.save(); g.translate(Math.round(cx), Math.round(base)); g.rotate(-0.45 + swing);
    g.fillStyle = '#3a2614'; g.fillRect(-6, -150, 12, 110);                      // neck
    g.fillStyle = '#222'; g.fillRect(-9, -170, 18, 24);                          // headstock
    g.fillStyle = '#ddd'; for (var i = 0; i < 6; i++) g.fillRect(-5 + i * 2, -150, 1, 110); // strings
    if (id === 'twang_gun') { g.fillStyle = c[0]; g.beginPath(); g.arc(0, 0, 42, 0, 7); g.fill(); g.fillStyle = c[1]; g.fillRect(-44, -4, 88, 8); }
    else { g.fillStyle = c[0]; g.fillRect(-40, -45, 80, 75); g.fillRect(-30, -60, 60, 20); g.fillStyle = c[1]; g.fillRect(-20, -30, 40, 24); }
    g.restore();
    if (flash) drawMuzzle(g, W / 2 + bx, BAR_Y - 140 + wf.dy, id);
  }
  function drawMuzzle(g, x, y, id) {
    var col = id === 'low_end' ? '90,140,255' : id === 'twang_gun' ? '160,255,120' : '255,120,220';
    for (var r = 26; r > 4; r -= 7) { g.fillStyle = 'rgba(' + col + ',' + (0.18 + (26 - r) / 60) + ')'; g.fillRect(Math.round(x - r), Math.round(y - r / 2), r * 2, r); }
  }

  function drawCrosshair(g, p) {
    var cx = W / 2, cy = H / 2 - 0, col = (p.powerups && p.powerups.encore > 0) ? '#ffe14d' : '#fff';
    g.fillStyle = '#000';
    g.fillRect(cx - 7, cy - 1, 5, 3); g.fillRect(cx + 3, cy - 1, 5, 3); g.fillRect(cx - 1, cy - 7, 3, 5); g.fillRect(cx - 1, cy + 3, 3, 5);
    g.fillStyle = col;
    g.fillRect(cx - 6, cy, 4, 1); g.fillRect(cx + 3, cy, 4, 1); g.fillRect(cx, cy - 6, 1, 4); g.fillRect(cx, cy + 3, 1, 4);
  }

  function drawHurt(g, p, t) {
    for (var i = 0; i < st.hurts.length; i++) {
      var h = st.hurts[i], age = t - h.t;
      if (age < 0 || age > 0.9 || h.a == null) continue;
      var rel = h.a - (p.angle || 0);
      var dx = Math.sin(rel), dy = -Math.cos(rel);          // forward = up, right = +x
      var a = 1 - age / 0.9;
      g.fillStyle = 'rgba(255,40,40,' + (0.85 * a).toFixed(3) + ')';
      for (var k = -4; k <= 4; k++) {                        // a chunky arc of blocks around the crosshair
        var ang = Math.atan2(dy, dx) + k * 0.07, r = 58;
        var x = W / 2 + Math.cos(ang) * r, y = H / 2 + Math.sin(ang) * r * 0.85;
        var s = 5 - Math.abs(k) * 0.5;
        g.fillRect(Math.round(x - s), Math.round(y - s), Math.round(s * 2), Math.round(s * 2));
      }
    }
    st.hurts = st.hurts.filter(function (h) { return t - h.t <= 0.9 && t >= h.t; });
  }
  function drawEncoreFrame(g, t) {
    var a = 0.25 + 0.2 * Math.sin(t * 12);
    g.fillStyle = 'rgba(255,225,77,' + a.toFixed(3) + ')';
    g.fillRect(0, 0, W, 3); g.fillRect(0, 0, 3, BAR_Y); g.fillRect(W - 3, 0, 3, BAR_Y);
  }

  // ---- Status bar -----------------------------------------------------------------------------------------
  function rect(name, x, y, w, h) { if (hud.rects) hud.rects.push({ name: name, x: x, y: y, w: w, h: h }); }
  function panel(g, x, w) {
    rect('panel' + x, x, BAR_Y + 3, w, BAR_H - 5);
    g.fillStyle = '#120a1c'; g.fillRect(x, BAR_Y + 3, w, BAR_H - 5);
    g.fillStyle = '#2a1840'; g.fillRect(x, BAR_Y + 3, w, 1); g.fillRect(x, BAR_Y + 3, 1, BAR_H - 5);
    g.fillStyle = '#06030a'; g.fillRect(x, H - 3, w, 1); g.fillRect(x + w - 1, BAR_Y + 3, 1, BAR_H - 5);
  }
  function icon(g, name, x, y, col, glyph) {
    if (blit(g, 'icons/' + name, x, y, 16, 16)) return;
    g.fillStyle = col; g.fillRect(x + 1, y + 1, 14, 14); g.fillStyle = '#000'; g.fillRect(x + 1, y + 15, 14, 1);
    F().draw(g, glyph, x + 8, y + 5, { align: 'center', color: '#000', shadow: false });
  }
  // Bar: no tiny text labels; icons + big numbers (scale 3) so it reads at any window size.
  function stat(g, x, w, val, col, iconName, glyph, low) {
    panel(g, x, w);
    icon(g, iconName, x + 5, BAR_Y + 13, col, glyph);
    var blink = low && (Math.floor(now() * 4) % 2 === 0);
    F().draw(g, String(Math.max(0, Math.round(val))), x + 25, BAR_Y + 10, { scale: 3, color: blink ? '#ff2a2a' : col });
  }
  function drawBar(g, p, t) {
    g.fillStyle = '#05020a'; g.fillRect(0, BAR_Y, W, BAR_H);
    g.fillStyle = '#ff2fa0'; g.fillRect(0, BAR_Y, W, 2);                    // neon trim
    g.fillStyle = '#5a10ff'; g.fillRect(0, BAR_Y + 2, W, 1);
    stat(g, 2, 84, p.stamina, '#ff6a5a', 'stamina', '+', p.stamina < 25);
    stat(g, 88, 84, p.leather, '#d9a066', 'leather', 'L', false);
    stat(g, 174, 84, p.mojo, '#5ae0ff', 'mojo', 'M', p.mojo < 10);
    // face
    panel(g, 260, 44);
    var enc = p.powerups && p.powerups.encore > 0;
    var face = p.dead ? 'face_hurt' : (enc || p.hype >= 80) ? 'face_rock' : (p.stamina < 35 || t - st.hurtT < 0.4) ? 'face_hurt' : 'face_ok';
    if (!blit(g, 'faces/' + face, 266, BAR_Y + 5, 32, 32)) fallbackFace(g, face, 266, BAR_Y + 7);
    // hype meter; right of it the combo (X4) or, during an Encore, the seconds left
    var hx = 306;
    panel(g, hx, 166);
    icon(g, enc ? 'encore' : 'hype', hx + 5, BAR_Y + 13, '#ff4dd2', 'H');
    var bw = 100, bh = 14, by2 = BAR_Y + 14, bx2 = hx + 25;
    g.fillStyle = '#000'; g.fillRect(bx2 - 1, by2 - 1, bw + 2, bh + 2);
    g.fillStyle = '#2a1840'; g.fillRect(bx2, by2, bw, bh);
    var frac, col;
    if (enc) {
      var tot = (SD.HYPE_CFG && SD.HYPE_CFG.encoreTime) || 8;
      frac = Math.min(1, p.powerups.encore / tot);
      col = (Math.floor(t * 10) % 2) ? '#ffe14d' : '#fff7b0';
    } else { frac = Math.max(0, Math.min(1, (p.hype || 0) / 100)); col = frac >= 0.8 ? '#ff4dd2' : '#c03aff'; }
    g.fillStyle = col; g.fillRect(bx2, by2, Math.round(bw * frac), bh);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(bx2, by2, Math.round(bw * frac), 2);
    for (var i = 1; i < 10; i++) { g.fillStyle = '#05020a'; g.fillRect(bx2 + i * 10, by2, 1, bh); }
    if (enc) F().draw(g, Math.ceil(p.powerups.encore) + 'S', hx + 162, BAR_Y + 14, { scale: 2, align: 'right', color: '#ffe14d' });
    else if (p.combo >= 2) F().draw(g, 'X' + Math.min(99, p.combo), hx + 162, BAR_Y + 14, { scale: 2, align: 'right', color: '#9dff6a' });
    // instrument: slot number + name (two short lines)
    var wx = 474;
    panel(g, wx, 128);
    var wdef = SD.WEAPONS && SD.WEAPONS[p.weapon];
    var wname = wdef ? wdef.name : String(p.weapon || '').replace(/_/g, ' ');
    F().draw(g, String(wdef ? wdef.slot : '-'), wx + 5, BAR_Y + 10, { scale: 3, color: '#a58fc4' });
    var lines = F().wrap(String(wname).toUpperCase(), 8).slice(0, 2);
    var ly = lines.length > 1 ? BAR_Y + 7 : BAR_Y + 14;
    for (var li = 0; li < lines.length; li++) F().draw(g, lines[li].slice(0, 8), wx + 26, ly + li * 16, { scale: 2, color: '#9dff6a' });
    // key slot
    panel(g, 604, 34);
    if (p.keys && p.keys.pass) { if (!blit(g, 'icons/pass', 613, BAR_Y + 13, 16, 16)) { g.fillStyle = '#ffe14d'; g.fillRect(614, BAR_Y + 14, 14, 14); F().draw(g, 'P', 621, BAR_Y + 18, { align: 'center', color: '#000', shadow: false }); } }
    else { g.fillStyle = '#2a1840'; g.fillRect(614, BAR_Y + 14, 14, 14); g.fillStyle = '#120a1c'; g.fillRect(616, BAR_Y + 16, 10, 10); }
  }
  function fallbackFace(g, face, x, y) {
    g.fillStyle = '#e8b48a'; g.fillRect(x + 6, y + 3, 20, 22);
    g.fillStyle = '#3a1e0a'; g.fillRect(x + 4, y, 24, 6); g.fillRect(x + 2, y + 4, 4, 20); g.fillRect(x + 26, y + 4, 4, 20);
    g.fillStyle = '#000';
    if (face === 'face_rock') { g.fillRect(x + 9, y + 9, 6, 3); g.fillRect(x + 17, y + 9, 6, 3); g.fillRect(x + 11, y + 17, 10, 5); g.fillStyle = '#f33'; g.fillRect(x + 13, y + 19, 6, 2); }
    else if (face === 'face_hurt') { g.fillRect(x + 10, y + 10, 3, 1); g.fillRect(x + 19, y + 10, 3, 1); g.fillRect(x + 12, y + 19, 8, 2); g.fillStyle = '#c22'; g.fillRect(x + 22, y + 13, 2, 4); }
    else { g.fillRect(x + 10, y + 9, 3, 3); g.fillRect(x + 19, y + 9, 3, 3); g.fillRect(x + 12, y + 18, 8, 2); }
  }

  // ---- Objective pointer -------------------------------------------------------------------------------------
  // find_pass -> the Backstage Pass pickup, return -> the 'stage' trigger, escape -> the 'exit' trigger.
  // A chunky arrow on an ellipse around the crosshair (well clear of the centre), pointing the way relative to
  // where the player faces, with a label + distance. Fades out when the target is in view and close.
  function trigCentre(id) {
    var tr = ((SD.world && SD.world.level && SD.world.level.triggers) || []).filter(function (r) { return r.id === id; })[0];
    return tr ? { x: (tr.x0 + tr.x1 + 1) / 2, y: (tr.y0 + tr.y1 + 1) / 2 } : null;
  }
  hud.objective = function () {
    var ph = SD.world && SD.world.phase, tgt = null, label = '';
    if (ph === 'find_pass') {
      var ents = SD.world.entities || [];
      for (var i = 0; i < ents.length; i++) { var e = ents[i]; if (e.type === 'key_pass' && !e.dead && !e.hidden) { tgt = { x: e.x, y: e.y }; break; } }
      label = 'PASS';
    } else if (ph === 'return') { tgt = trigCentre('stage'); label = 'STAGE'; }
    else if (ph === 'escape') { tgt = trigCentre('exit'); label = 'VAN'; }
    return tgt ? { x: tgt.x, y: tgt.y, label: label } : null;
  };
  function drawObjective(g, p, t, alpha) {
    var o = hud.objective(); if (!o) return;
    var a = alpha == null ? 1 : alpha;
    var px = p.px != null ? p.px + (p.x - p.px) * a : p.x, py = p.py != null ? p.py + (p.y - p.py) * a : p.y;
    var dx = o.x - px, dy = o.y - py, dist = Math.sqrt(dx * dx + dy * dy);
    var rel = Math.atan2(dy, dx) - (p.angle || 0);
    while (rel > Math.PI) rel -= 2 * Math.PI;
    while (rel < -Math.PI) rel += 2 * Math.PI;
    var sx = Math.sin(rel), sy = -Math.cos(rel);              // screen: forward = up, right = +x
    var hfov = ((SD.settings && SD.settings.fov) || 90) * Math.PI / 360;
    var inView = Math.abs(rel) < hfov * 0.8;
    var vis = inView ? Math.max(0, Math.min(1, (dist - 2.5) / 4)) : 1;
    st.obj = { label: o.label, dist: dist, rel: rel, dirX: sx, dirY: sy, alpha: vis };
    if (vis <= 0.02) return;
    var cx = W / 2, cy = H / 2, rx = 132, ry = 70;
    var ax = cx + sx * rx, ay = cy + sy * ry, ang = Math.atan2(sy * ry, sx * rx);
    g.save();
    g.globalAlpha = vis * (0.75 + 0.2 * Math.sin(t * 5));
    g.translate(Math.round(ax), Math.round(ay)); g.rotate(ang); g.scale(1.6, 1.6);
    // chunky arrow: shaft blocks + head, dark outline first
    var blocks = [[-8, -2, 8, 4], [0, -6, 3, 12], [3, -4, 3, 8], [6, -2, 3, 4]];
    g.fillStyle = '#000'; blocks.forEach(function (b) { g.fillRect(b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2); });
    g.fillStyle = '#ffe14d'; blocks.forEach(function (b) { g.fillRect(b[0], b[1], b[2], b[3]); });
    g.restore();
    var txt = o.label + ' ' + Math.round(dist) + 'M';
    var tw = F().width(txt, 2), lx = Math.round(cx + sx * (rx - 18) - tw / 2 - sx * tw * 0.5), ly = Math.round(cy + sy * (ry - 20) - 7);
    lx = Math.max(4, Math.min(W - tw - 4, lx));
    g.globalAlpha = vis * 0.9;
    g.fillStyle = 'rgba(5,2,10,0.55)'; g.fillRect(lx - 3, ly - 3, tw + 6, 20);
    F().draw(g, txt, lx, ly, { scale: 2, color: '#ffe14d' });
    g.globalAlpha = 1;
  }

  // ---- Boss bar, banner, toasts ---------------------------------------------------------------------------
  function drawBoss(g, t) {
    if (!st.bossOn) return;
    var ents = (SD.world && SD.world.entities) || [], boss = null;
    if ((SD.world && SD.world.phase) !== 'boss') { st.bossOn = false; return; }
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.kind === 'enemy' && !e.dead && !(e.hp <= 0) && SD.ENEMIES && SD.ENEMIES[e.type] && SD.ENEMIES[e.type].boss) { boss = e; break; }
    }
    if (!boss) return;
    var def = SD.ENEMIES[boss.type], max = Math.max(st.bossMax, def.hp || 1, boss.hp || 0); st.bossMax = max;
    var frac = Math.max(0, Math.min(1, (boss.hp || 0) / max));
    var bw = 300, x = (W - bw) / 2, y = 16;
    rect('boss', x - 2, 4, bw + 4, 20);
    F().draw(g, (def.name || boss.type).toUpperCase(), W / 2, 5, { align: 'center', color: '#ff7a2a' });
    g.fillStyle = '#000'; g.fillRect(x - 2, y - 2, bw + 4, 10);
    g.fillStyle = '#3a0a0a'; g.fillRect(x, y, bw, 6);
    g.fillStyle = (Math.floor(t * 8) % 2 && frac < 0.25) ? '#ffe14d' : '#ff3a1a'; g.fillRect(x, y, Math.round(bw * frac), 6);
    g.fillStyle = '#ffb36a'; g.fillRect(x, y, Math.round(bw * frac), 1);
  }
  function drawBanner(g, t, minY) {
    var b = st.banner; if (!b) return;
    var age = t - b.t; if (age < 0 || age > 1.8) { st.banner = null; return; }
    var pop = age < 0.1 ? 4 : 3;                         // slams in, then settles
    var y = Math.max(40, (minY || 0) + 8);
    var bw = Math.max(F().width(b.text, 4), b.sub ? F().width(b.sub, 2) : 0);
    rect('banner', W / 2 - bw / 2, y, bw, b.sub ? 42 : 28);
    if (age > 1.5 && Math.floor(age * 12) % 2) return;   // blink out
    F().draw(g, b.text, W / 2, y, { scale: Math.round(pop), align: 'center', color: b.color, shadow: '#2b00ff' });
    if (b.sub) F().draw(g, b.sub, W / 2, y + 27, { scale: 2, align: 'center', color: '#fff' });
  }
  function drawToasts(g, t) { // -> bottom y of the message line
    var y = st.bossOn ? 32 : 10;
    st.toasts = st.toasts.filter(function (o) { return t - o.t <= o.life && t >= o.t; });
    if (!st.toasts.length && st.queue.length) { var nx = st.queue.shift(); nx.t = t; st.toasts.push(nx); }
    for (var i = 0; i < st.toasts.length; i++) {
      var o = st.toasts[i], lines = F().wrap(o.text, 48);
      var a = Math.min(1, (o.life - (t - o.t)) / 0.4);
      g.globalAlpha = Math.max(0, a);
      var w = 0; lines.forEach(function (l) { w = Math.max(w, F().width(l, 2)); });
      g.fillStyle = 'rgba(5,2,10,0.6)'; g.fillRect(Math.round(W / 2 - w / 2 - 6), y - 4, w + 12, lines.length * 18 + 6);
      rect('toast' + i, Math.round(W / 2 - w / 2 - 6), y - 4, w + 12, lines.length * 18 + 6);
      for (var j = 0; j < lines.length; j++) { F().draw(g, lines[j], W / 2, y, { scale: 2, align: 'center', color: o.color }); y += 18; }
      y += 6;
      g.globalAlpha = 1;
    }
    return y;
  }
  function drawPickups(g, t) {
    st.pickups = st.pickups.filter(function (o) { return t - o.t <= 2 && t >= o.t; });
    var y = BAR_Y - 14;
    for (var i = st.pickups.length - 1; i >= 0; i--) {
      var o = st.pickups[i], a = Math.min(1, (2 - (t - o.t)) / 0.4);
      g.globalAlpha = Math.max(0, a);
      F().draw(g, o.text, 8, y, { scale: 2, color: o.color });
      rect('pickup' + i, 8, y, F().width(o.text, 2), 14);
      g.globalAlpha = 1;
      y -= 18;
    }
  }
  hud.weaponFrame = function () { var p = player(); return p ? weaponFrame(p, now()) : null; };
  hud.pose = function () { return st.pose || null; };
  hud.LAYOUT = { W: W, H: H, BAR_Y: BAR_Y, BAR_H: BAR_H };
})(SD.ui);
