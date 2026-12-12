// HUD on the #hud canvas, HD (1280x720 reference coordinates; the canvas backing store follows the displayed size so
// text and shapes stay sharp at 1080p and up): status bar, crosshair, damage direction, objective pointer, toasts, wave
// banner, boss bar. Show-layer colours from the art bible. Drawn every frame (SD.onFrame). Missing art -> vector shapes.
// Also drives the first-person instrument (SD.view.weapon, contract C9), which the engine draws in WebGL.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var W = 1280, H = 720, BAR_H = 96, BAR_Y = H - BAR_H;
  var PINK = '#ff2e88', CYAN = '#20e0ff', GOLD = '#ffd400', PURPLE = '#b44cff', RED = '#ff3b3b', GREEN = '#7dff6a';
  var F = function () { return U.font; };
  var hud = U.hud = { canvas: null, ctx: null, atlas: null, atlasOk: false, k: 1 };
  var st = {
    shown: null, fireT: -9, bashT: -9, switchT: -9, switchTo: null, bobPhase: 0, bobAmp: 0,
    hurtT: -9, hurts: [], toasts: [], pickups: [], banner: null, bossOn: false, bossMax: 0, lastFrameT: 0
  };
  hud.state = st;

  function now() { return (SD.world && typeof SD.world.time === 'number') ? SD.world.time : 0; }
  function player() { return SD.world && SD.world.player; }
  function region(name) { var a = SD.ASSETS && SD.ASSETS.hud; return hud.atlasOk && a && a.regions ? a.regions[name] : null; }
  function blit(g, name, x, y, w, h) {
    var r = region(name); if (!r) return false;
    g.drawImage(hud.atlas, r.x, r.y, r.w, r.h, x, y, w || r.w, h || r.h);
    return true;
  }

  // Backing store = displayed size in device pixels (at least 1280x720), drawing in reference coordinates.
  hud.resize = function (cssW, cssH, dpr) {
    var c = hud.canvas; if (!c) return;
    var bw = Math.max(W, Math.round((cssW || W) * (dpr || 1))), bh = Math.round(bw * H / W);
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    hud.k = bw / W;
    if (hud.ctx) { hud.ctx.imageSmoothingEnabled = true; hud.ctx.imageSmoothingQuality = 'high'; }
  };
  hud.init = function (canvas) {
    hud.canvas = canvas;
    if (!canvas) return;
    canvas.width = W; canvas.height = H;
    hud.ctx = canvas.getContext('2d');
    hud.resize(W, H, 1);
    if (U.layout && U.layout.rect) hud.resize(U.layout.rect.w, U.layout.rect.h, window.devicePixelRatio || 1);
    var a = SD.ASSETS && SD.ASSETS.hud, ready = [U.font && U.font.ready ? U.font.ready : Promise.resolve()];
    if (a && a.image) {
      var img = new Image();
      img.onload = function () { hud.atlas = img; hud.atlasOk = true; };
      img.onerror = function () { hud.atlasOk = false; };
      img.src = a.image;
      ready.push(img.decode ? img.decode().then(function () { hud.atlas = img; hud.atlasOk = true; }, function () {}) : Promise.resolve());
    }
    hud.atlasReady = Promise.all(ready).then(function () {}, function () {});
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
  var TOAST_CHARS = 48;
  hud.toast = toast;
  var PICK_TEXT = { nachos: ['STAMINA', '#ff5a6e'], energy_drink: ['MOJO', CYAN], picks: ['MOJO', CYAN],
    leather_jacket: ['LEATHER', '#e0a86a'], key_pass: ['BACKSTAGE PASS!', GOLD], power_encore: ['ENCORE!', PINK],
    weapon_twang_gun: ['TWANG GUN!', GREEN], weapon_low_end: ['LOW END!', GREEN] };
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
    SD.on('wave_start', function (e) { st.banner = { text: 'WAVE ' + ((e && e.index != null ? e.index : 0) + 1) + '/' + ((e && e.total) || '?'), sub: 'HERE THEY COME!', t: now(), color: PINK }; });
    SD.on('wave_clear', function (e) { st.banner = { text: 'WAVE CLEARED!', t: now(), color: GREEN }; });
    SD.on('secret', function (e) {
      var tot = SD.game && SD.game.stats && SD.game.stats.totalSecrets;
      toast('SECRET FOUND! ' + ((e && e.count) || '') + (tot ? '/' + tot : ''), { color: GOLD });
    });
    SD.on('boss_phase', function () { st.bossOn = true; });
    SD.on('player_dead', function () { st.toasts = []; st.queue = []; st.banner = null; st.pickups = []; st.hurts = []; try { hud.draw(1, 0); } catch (e) {} });
    SD.on('powerup', function (e) { if (e && e.type === 'encore' && e.on) st.banner = { text: 'ENCORE!', sub: 'THE CROWD GOES WILD', t: now(), color: GOLD }; });
    SD.on('level_start', function () {
      st.toasts = []; st.queue = []; st.pickups = []; st.hurts = []; st.banner = null; st.bossOn = false; st.bossMax = 0;
      st.fireT = st.bashT = st.switchT = st.hurtT = -9; st.switchTo = null; st.shown = null;
      vm.t = vm.x = null; vm.swayX = vm.swayY = 0; vm.landT = vm.beatT = -9; st.bobAmp = 0;
    });
  }

  // ---- View model (contract C9) ------------------------------------------------------------------------------
  // The HUD decides what the instrument does each frame (state, frame, bob, sway, raise/lower) and writes
  // SD.view.weapon = { key, dx, dy, scale, alpha }; the engine draws it in WebGL, lit by the room. Every motion is
  // driven by world time and positions (not by how often this runs), so calling it twice in a frame (engine before
  // its view pass, HUD after) changes nothing, and SD.debug.step drives it in tests. Without view art for the
  // weapon (old assets.js) the instrument is drawn on the 2D canvas as before and SD.view.weapon stays null.
  var LOWER = 0.15, RAISE = 0.15, FIRE_T = 0.15, BASH_T = 0.32, SLIDE = 280;   // px in 1280x720 reference
  var vm = st.vm = { t: null, x: null, y: null, ang: null, pitch: null, swayX: 0, swayY: 0, landT: -9, beatT: -9 };
  function viewRegions() { var v = SD.ASSETS && SD.ASSETS.view; return v && v.regions ? v.regions : null; }
  // C9: a view frame exists when the engine says so (SD.engine.hasView), else when the atlas lists it
  function hasView(key) { if (SD.engine && SD.engine.hasView) return !!SD.engine.hasView(key); var r = viewRegions(); return !!(r && r[key]); }
  function useView(id) { return hasView(id + '/idle_0'); }
  // number of frames <weapon>/<state>_0..n-1 in the view atlas (or weapons/<weapon>_<state>_n in the old hud atlas)
  var countCache = { regions: null, n: {} };
  function frameCount(id, state, view) {
    var regs = view ? viewRegions() : (SD.ASSETS && SD.ASSETS.hud && SD.ASSETS.hud.regions);
    if (!regs) return 0;
    if (countCache.regions !== regs) { countCache.regions = regs; countCache.n = {}; }
    var ck = (view ? 'v:' : 'h:') + id + '/' + state;
    if (countCache.n[ck] == null) {
      var n = 0;
      while (view ? hasView(id + '/' + state + '_' + n) : regs['weapons/' + id + '_' + state + '_' + n]) n++;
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
      var tx = Math.max(-36, Math.min(36, -dAng / dt * 10)), ty = Math.max(-20, Math.min(20, (pitch - vm.pitch) / dt * 8));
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
    else if (ft >= 0 && ft < FIRE_T) { state = 'fire'; n = frameCount(id, 'fire', view) || 3; frame = Math.min(n - 1, Math.floor(ft / FIRE_T * n)); if (ft < FIRE_T / 3) dy += 8; }
    if (state === 'idle') { n = frameCount(id, 'idle', view); if (n > 1) frame = Math.floor(t / 0.6) % n; }   // slow idle loop
    return { id: id, state: state, frame: frame, dy: dy, flash: state === 'fire' && ft < FIRE_T * 2 / 3 };
  }

  // Full offset for this frame: switch slide + walk bob + sway + landing dip + a beat pulse when hyped / Encore.
  function viewPose(p, t) {
    var wf = weaponFrame(p, t);
    var bx = Math.sin(st.bobPhase) * 14 * st.bobAmp, by = Math.abs(Math.cos(st.bobPhase)) * 12 * st.bobAmp;
    var lt = t - vm.landT, land = (lt >= 0 && lt < 0.3) ? Math.sin(lt / 0.3 * Math.PI) * 24 : 0;
    var enc = (p.powerups && p.powerups.encore) > 0, bt = t - vm.beatT, pulse = 0;
    if ((enc || p.hype >= 80) && bt >= 0 && bt < 0.2) pulse = -(enc ? 8 : 4) * (1 - bt / 0.2);   // kicks up on the beat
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
    if (!hasView(key)) key = w.id + '/idle_0';
    SD.view.weapon = { key: key, dx: Math.round(w.dx), dy: Math.round(w.dy), scale: 1, alpha: 1 };
    return w;
  };
  SD.view = SD.view || {};
  SD.view.update = hud.updateView;

  // Fallback for asset files without a view atlas: the old 2D drawing (640x360 art) on the #hud canvas, drawn at 2x.
  function drawWeapon2D(g, p, w) {
    g.save(); g.scale(2, 2);
    var id = w.id, name = 'weapons/' + id + '_' + w.state + '_' + w.frame, ox = w.dx / 2, oy = w.dy / 2;
    var r = region(name) || region('weapons/' + id + '_idle_0');
    if (r) {
      var sc = r.h <= 100 ? 2 : 1, ww = r.w * sc, h = r.h * sc;
      var x = 320 - ww / 2 + ox, y = BAR_Y / 2 + 2 - h + oy;
      blit(g, region(name) ? name : 'weapons/' + id + '_idle_0', x, y, ww, h);
    } else fallbackWeapon(g, id, w, ox, oy);
    g.restore();
  }
  var WCOL = { old_faithful: ['#b33', '#f5d0a0'], twang_gun: ['#d8c79a', '#7a4a20'], low_end: ['#2b4fbf', '#e0e0e0'] };
  function fallbackWeapon(g, id, wf, bx, by) {
    var c = WCOL[id] || ['#888', '#ddd'];
    var cx = 320 + 30 + bx, base = BAR_Y / 2 + 10 + by;
    var swing = wf.state === 'bash' ? [-0.5, -0.9, 0.3, 0.1][Math.min(3, wf.frame)] : 0;
    g.save(); g.translate(cx, base); g.rotate(-0.45 + swing);
    g.fillStyle = '#3a2614'; g.fillRect(-6, -150, 12, 110);
    g.fillStyle = '#222'; g.fillRect(-9, -170, 18, 24);
    g.fillStyle = '#ddd'; for (var i = 0; i < 6; i++) g.fillRect(-5 + i * 2, -150, 1, 110);
    if (id === 'twang_gun') { g.fillStyle = c[0]; g.beginPath(); g.arc(0, 0, 42, 0, 7); g.fill(); g.fillStyle = c[1]; g.fillRect(-44, -4, 88, 8); }
    else { g.fillStyle = c[0]; g.fillRect(-40, -45, 80, 75); g.fillRect(-30, -60, 60, 20); g.fillStyle = c[1]; g.fillRect(-20, -30, 40, 24); }
    g.restore();
  }

  // ---- Drawing --------------------------------------------------------------------------------------------
  hud.visible = function () {
    var s = SD.game && SD.game.state;
    return !!(player() && (s === 'playing' || s === 'paused' || s === 'dead'));
  };
  hud.draw = function (alpha, realDt) {
    var w = hud.updateView(alpha);
    var g = hud.ctx; if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, hud.canvas.width, hud.canvas.height);
    if (!hud.visible()) return;
    g.setTransform(hud.k, 0, 0, hud.k, 0, 0);
    var p = player(), t = now();
    if (!p.dead) { if (w && !SD.view.weapon) drawWeapon2D(g, p, w); drawCrosshair(g, p); drawHurt(g, p, t); }
    st.obj = null;
    if ((p.powerups && p.powerups.encore) > 0) drawEncoreFrame(g, t);
    hud.rects = [];
    drawBar(g, p, t);
    // The game clock stops on death / level end, so timed overlays would never expire: drop them.
    if (p.dead || (SD.game && SD.game.state === 'dead')) { st.toasts = []; st.queue = []; st.banner = null; st.pickups = []; st.hurts = []; return; }
    drawObjective(g, p, t, alpha);
    if (touchOn()) drawTouch(g);
    drawBoss(g, t);
    var ty = drawToasts(g, t);
    drawBanner(g, t, ty);
    drawPickups(g, t);
  };

  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  function drawCrosshair(g, p) {
    var cx = W / 2, cy = H / 2, col = (p.powerups && p.powerups.encore > 0) ? GOLD : '#fff';
    g.save(); g.lineCap = 'round';
    [[3.5, 'rgba(0,0,0,0.75)'], [1.6, col]].forEach(function (s) {
      g.lineWidth = s[0]; g.strokeStyle = s[1]; g.beginPath();
      g.moveTo(cx - 15, cy); g.lineTo(cx - 6, cy); g.moveTo(cx + 6, cy); g.lineTo(cx + 15, cy);
      g.moveTo(cx, cy - 15); g.lineTo(cx, cy - 6); g.moveTo(cx, cy + 6); g.lineTo(cx, cy + 15); g.stroke();
    });
    g.fillStyle = col; g.beginPath(); g.arc(cx, cy, 1.4, 0, 7); g.fill();
    g.restore();
  }

  function drawHurt(g, p, t) {
    g.save(); g.lineCap = 'round';
    for (var i = 0; i < st.hurts.length; i++) {
      var h = st.hurts[i], age = t - h.t;
      if (age < 0 || age > 0.9 || h.a == null) continue;
      var rel = h.a - (p.angle || 0), ang = Math.atan2(-Math.cos(rel), Math.sin(rel));   // forward = up
      var a = 1 - age / 0.9;
      g.strokeStyle = 'rgba(255,40,60,' + (0.85 * a).toFixed(3) + ')'; g.lineWidth = 10;
      g.shadowColor = 'rgba(255,0,40,0.8)'; g.shadowBlur = 14;
      g.beginPath(); g.ellipse(W / 2, H / 2, 120, 104, 0, ang - 0.32, ang + 0.32); g.stroke();
    }
    g.restore();
    st.hurts = st.hurts.filter(function (h) { return t - h.t <= 0.9 && t >= h.t; });
  }
  function drawEncoreFrame(g, t) {
    var a = 0.35 + 0.25 * Math.sin(t * 12), e = 28;
    g.save();
    [[0, 0, W, e, 0, 0, 0, e], [0, 0, e, BAR_Y, 0, 0, e, 0], [W - e, 0, e, BAR_Y, W, 0, W - e, 0]].forEach(function (r) {
      var gr = g.createLinearGradient(r[4], r[5], r[6], r[7]);
      gr.addColorStop(0, 'rgba(255,212,0,' + a.toFixed(3) + ')'); gr.addColorStop(1, 'rgba(255,212,0,0)');
      g.fillStyle = gr; g.fillRect(r[0], r[1], r[2], r[3]);
    });
    g.restore();
  }

  // ---- Status bar -----------------------------------------------------------------------------------------
  function rect(name, x, y, w, h, circle) { if (hud.rects) hud.rects.push({ name: name, x: x, y: y, w: w, h: h, circle: !!circle }); }
  var PY = BAR_Y + 10, PH = BAR_H - 18;                       // panel top / height
  function panel(g, x, w, accent) {
    rect('panel' + x, x, PY, w, PH);
    g.save();
    rrect(g, x, PY, w, PH, 10);
    g.fillStyle = 'rgba(16,11,22,0.82)'; g.fill();
    g.lineWidth = 1.5; g.strokeStyle = accent ? accent.replace(')', ',0.55)').replace('rgb', 'rgba') : 'rgba(180,76,255,0.4)'; g.stroke();
    g.restore();
  }
  // Vector icons (used until dev-world's HD icons are in the hud atlas)
  function icon(g, name, x, y, s, col) {
    if (blit(g, 'icons/' + name, x, y, s, s)) return;
    g.save(); g.translate(x + s / 2, y + s / 2); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = s * 0.12; g.lineJoin = 'round';
    var r = s / 2;
    g.beginPath();
    if (name === 'stamina') { g.moveTo(0, r * 0.85); g.bezierCurveTo(-r * 1.3, -r * 0.1, -r * 0.6, -r * 1.05, 0, -r * 0.4); g.bezierCurveTo(r * 0.6, -r * 1.05, r * 1.3, -r * 0.1, 0, r * 0.85); g.fill(); }
    else if (name === 'leather') { g.moveTo(-r * 0.9, -r * 0.6); g.lineTo(-r * 0.35, -r * 0.9); g.lineTo(0, -r * 0.45); g.lineTo(r * 0.35, -r * 0.9); g.lineTo(r * 0.9, -r * 0.6); g.lineTo(r * 0.7, r * 0.9); g.lineTo(-r * 0.7, r * 0.9); g.closePath(); g.fill(); }
    else if (name === 'mojo') { g.moveTo(0, -r); g.quadraticCurveTo(r, -r * 0.8, r * 0.85, 0); g.quadraticCurveTo(r * 0.5, r * 0.8, 0, r); g.quadraticCurveTo(-r * 0.5, r * 0.8, -r * 0.85, 0); g.quadraticCurveTo(-r, -r * 0.8, 0, -r); g.fill(); }   // a pick
    else if (name === 'pass') { rrect(g, -r * 0.75, -r, r * 1.5, r * 2, r * 0.2); g.fill(); g.fillStyle = '#120a1c'; g.fillRect(-r * 0.4, -r * 0.7, r * 0.8, r * 0.18); }
    else { for (var i = 0; i < 10; i++) { var a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); g.fill(); }   // star: hype / encore
    g.restore();
  }
  function meter(g, x, y, w, h, frac, c0, c1, segs) {
    g.save();
    rrect(g, x, y, w, h, h / 2); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill();
    var fw = Math.max(0, Math.min(1, frac)) * w;
    if (fw > 0.5) {
      g.save(); rrect(g, x, y, w, h, h / 2); g.clip();
      var gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, c0); gr.addColorStop(1, c1);
      g.fillStyle = gr; g.shadowColor = c1; g.shadowBlur = 10; g.fillRect(x, y, fw, h);
      g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(x, y, fw, Math.max(1, h * 0.25));
      if (segs) { g.fillStyle = 'rgba(10,6,14,0.85)'; for (var i = 1; i < segs; i++) g.fillRect(x + i * w / segs - 1, y, 2, h); }
      g.restore();
    }
    g.restore();
  }
  function stat(g, x, w, val, max, col, col0, iconName, low) {
    panel(g, x, w);
    icon(g, iconName, x + 12, PY + 16, 34, col);
    var blink = low && (Math.floor(now() * 4) % 2 === 0);
    F().draw(g, String(Math.max(0, Math.round(val))), x + 56, PY + 2, { size: 50, color: blink ? RED : '#fff' });
    meter(g, x + 56, PY + PH - 18, w - 70, 8, (val || 0) / max, col0, col);
  }
  function drawBar(g, p, t) {
    var gr = g.createLinearGradient(0, BAR_Y - 30, 0, H);
    gr.addColorStop(0, 'rgba(8,5,12,0)'); gr.addColorStop(0.35, 'rgba(8,5,12,0.55)'); gr.addColorStop(1, 'rgba(8,5,12,0.85)');
    g.fillStyle = gr; g.fillRect(0, BAR_Y - 30, W, BAR_H + 30);
    g.save(); g.shadowColor = PINK; g.shadowBlur = 12; g.fillStyle = PINK; g.fillRect(0, BAR_Y, W, 2); g.restore();
    stat(g, 16, 196, p.stamina, 100, '#ff4d6d', '#b0103a', 'stamina', p.stamina < 25);
    stat(g, 220, 176, p.leather, 100, '#f0b070', '#8a5a2a', 'leather', false);
    // face
    panel(g, 404, 88);
    var enc = p.powerups && p.powerups.encore > 0;
    var face = p.dead ? 'face_hurt' : (enc || p.hype >= 80) ? 'face_rock' : (p.stamina < 35 || t - st.hurtT < 0.4) ? 'face_hurt' : 'face_ok';
    g.save(); rrect(g, 412, PY + 5, 72, 68, 8); g.clip();
    if (!blit(g, 'faces/' + face, 412, PY + 3, 72, 72)) fallbackFace(g, face, 412, PY + 3);
    g.restore();
    // hype meter; combo (X4) or, during an Encore, the seconds left
    var hx = 500, hw = 330;
    panel(g, hx, hw);
    icon(g, enc ? 'encore' : 'hype', hx + 12, PY + 22, 30, enc ? GOLD : PINK);
    F().draw(g, enc ? 'ENCORE' : 'HYPE', hx + 52, PY + 6, { size: 22, color: enc ? GOLD : '#e9d8ff', track: 2 });
    var frac, c0, c1;
    if (enc) {
      var tot = (SD.HYPE_CFG && SD.HYPE_CFG.encoreTime) || 8;
      frac = Math.min(1, p.powerups.encore / tot); c0 = '#ff9a00'; c1 = (Math.floor(t * 10) % 2) ? GOLD : '#fff3a0';
    } else { frac = Math.max(0, Math.min(1, (p.hype || 0) / 100)); c0 = PURPLE; c1 = frac >= 0.8 ? PINK : '#d070ff'; }
    meter(g, hx + 52, PY + 40, 196, 20, frac, c0, c1, 10);
    if (enc) F().draw(g, Math.ceil(p.powerups.encore) + 's', hx + hw - 14, PY + 14, { size: 40, align: 'right', color: GOLD });
    else if (p.combo >= 2) F().draw(g, 'x' + Math.min(99, p.combo), hx + hw - 14, PY + 14, { size: 40, align: 'right', color: CYAN, glow: 'rgba(32,224,255,0.6)' });
    stat(g, 838, 176, p.mojo, 200, CYAN, '#0a6a8a', 'mojo', p.mojo < 10);
    // instrument: slot number + name
    var wx = 1022, ww = 190;
    panel(g, wx, ww);
    var wdef = SD.WEAPONS && SD.WEAPONS[p.weapon];
    var wname = wdef ? wdef.name : String(p.weapon || '').replace(/_/g, ' ');
    F().draw(g, String(wdef ? wdef.slot : '-'), wx + 14, PY + 2, { size: 50, color: PURPLE });
    var lines = F().wrap(String(wname).toUpperCase(), 10).slice(0, 2);
    var size = 26, ly = lines.length > 1 ? PY + 8 : PY + 22;
    for (var li = 0; li < lines.length; li++) {
      var tw = F().width(lines[li], size), sz = tw > ww - 60 ? Math.floor(size * (ww - 60) / tw) : size;
      F().draw(g, lines[li], wx + 50, ly + li * 30, { size: sz, color: li ? '#fff' : GOLD });
    }
    // key slot
    panel(g, 1220, 48);
    if (p.keys && p.keys.pass) icon(g, 'pass', 1228, PY + 22, 32, GOLD);
    else { g.save(); rrect(g, 1232, PY + 24, 24, 30, 5); g.strokeStyle = 'rgba(180,76,255,0.45)'; g.setLineDash([4, 3]); g.lineWidth = 2; g.stroke(); g.restore(); }
  }
  function fallbackFace(g, face, x, y) {
    g.save(); g.translate(x, y); g.scale(72 / 32, 72 / 32);
    g.fillStyle = '#2a1a2e'; g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#e8b48a'; g.beginPath(); g.ellipse(16, 17, 9, 11, 0, 0, 7); g.fill();
    g.fillStyle = '#3a1e0a'; g.beginPath(); g.ellipse(16, 8, 12, 6, 0, Math.PI, 0); g.fill(); g.fillRect(3, 8, 5, 20); g.fillRect(24, 8, 5, 20);
    g.fillStyle = '#111';
    if (face === 'face_rock') { g.fillRect(10, 13, 5, 3); g.fillRect(17, 13, 5, 3); g.beginPath(); g.ellipse(16, 22, 4, 3, 0, 0, 7); g.fill(); }
    else if (face === 'face_hurt') { g.fillRect(10, 14, 4, 1.5); g.fillRect(18, 14, 4, 1.5); g.fillRect(12, 22, 8, 2); g.fillStyle = '#c22'; g.fillRect(22, 17, 2, 4); }
    else { g.beginPath(); g.arc(12, 14, 1.6, 0, 7); g.arc(20, 14, 1.6, 0, 7); g.fill(); g.fillRect(12, 21, 8, 2); }
    g.restore();
  }

  // ---- Objective pointer -------------------------------------------------------------------------------------
  // find_pass -> the Backstage Pass pickup, return -> the 'stage' trigger, escape -> the 'exit' trigger.
  // An arrow on an ellipse around the crosshair, pointing the way relative to where the player faces, with a label
  // and distance. Fades out when the target is in view and close.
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
    var cx = W / 2, cy = H / 2, rx = 264, ry = 140;
    var ax = cx + sx * rx, ay = cy + sy * ry, ang = Math.atan2(sy * ry, sx * rx);
    g.save();
    g.globalAlpha = vis * (0.8 + 0.2 * Math.sin(t * 5));
    g.translate(ax, ay); g.rotate(ang);
    g.beginPath(); g.moveTo(22, 0); g.lineTo(-10, -16); g.lineTo(-3, 0); g.lineTo(-10, 16); g.closePath();
    g.shadowColor = 'rgba(255,212,0,0.8)'; g.shadowBlur = 14; g.fillStyle = GOLD; g.fill();
    g.shadowBlur = 0; g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.stroke();
    g.restore();
    var txt = o.label + ' ' + Math.round(dist) + 'm', size = 26;
    var tw = F().width(txt, size), lx = cx + sx * (rx - 50) - tw / 2 - sx * tw * 0.5, ly = cy + sy * (ry - 44) - size / 2;
    lx = Math.max(8, Math.min(W - tw - 8, lx));
    g.save(); g.globalAlpha = vis * 0.95;
    rrect(g, lx - 8, ly - 4, tw + 16, size + 12, 8); g.fillStyle = 'rgba(10,6,14,0.6)'; g.fill();
    F().draw(g, txt, lx, ly, { size: size, color: GOLD });
    g.restore();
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
    var bw = 600, x = (W - bw) / 2, y = 44;
    rect('boss', x - 4, 8, bw + 8, 56);
    F().draw(g, (def.name || boss.type).toUpperCase(), W / 2, 10, { size: 28, align: 'center', color: '#ff8a3a', track: 2 });
    meter(g, x, y, bw, 14, frac, '#a01010', (Math.floor(t * 8) % 2 && frac < 0.25) ? GOLD : '#ff5a1a');
  }
  function drawBanner(g, t, minY) {
    var b = st.banner; if (!b) return;
    var age = t - b.t; if (age < 0 || age > 1.8) { st.banner = null; return; }
    var size = age < 0.1 ? 84 - age * 120 : 72;                // slams in, then settles
    var y = Math.max(84, (minY || 0) + 16);
    var bw = Math.max(F().width(b.text, 72), b.sub ? F().width(b.sub, 30) : 0);
    rect('banner', W / 2 - bw / 2, y, bw, b.sub ? 124 : 84);
    var a = age > 1.4 ? Math.max(0, (1.8 - age) / 0.4) : 1;
    F().draw(g, b.text, W / 2, y + (72 - size) / 2, { size: size, align: 'center', color: b.color, glow: b.color, alpha: a, track: 3 });
    if (b.sub) F().draw(g, b.sub, W / 2, y + 86, { size: 30, align: 'center', color: '#fff', alpha: a, track: 2 });
  }
  function drawToasts(g, t) { // -> bottom y of the message line
    var y = st.bossOn ? 76 : 20, size = 30;
    st.toasts = st.toasts.filter(function (o) { return t - o.t <= o.life && t >= o.t; });
    if (!st.toasts.length && st.queue.length) { var nx = st.queue.shift(); nx.t = t; st.toasts.push(nx); }
    for (var i = 0; i < st.toasts.length; i++) {
      var o = st.toasts[i], lines = F().wrap(o.text, 48);
      var a = Math.max(0, Math.min(1, (o.life - (t - o.t)) / 0.4));
      var w = 0; lines.forEach(function (l) { w = Math.max(w, F().width(l, size)); });
      var bx = Math.round(W / 2 - w / 2 - 18), bh = lines.length * (size + 10) + 12;
      g.save(); g.globalAlpha = a;
      rrect(g, bx, y - 6, w + 36, bh, 12); g.fillStyle = 'rgba(10,6,14,0.66)'; g.fill();
      g.fillStyle = PINK; g.fillRect(bx + 10, y + bh - 9, w + 16, 2);
      g.restore();
      rect('toast' + i, bx, y - 6, w + 36, bh);
      for (var j = 0; j < lines.length; j++) { F().draw(g, lines[j], W / 2, y, { size: size, align: 'center', color: o.color, alpha: a, track: 1 }); y += size + 10; }
      y += 12;
    }
    return y;
  }
  function drawPickups(g, t) {
    st.pickups = st.pickups.filter(function (o) { return t - o.t <= 2 && t >= o.t; });
    var y = touchOn() ? 300 : BAR_Y - 64, size = 28;     // touch: above the move stick
    for (var i = st.pickups.length - 1; i >= 0; i--) {
      var o = st.pickups[i], a = Math.max(0, Math.min(1, (2 - (t - o.t)) / 0.4));
      F().draw(g, o.text, 24, y, { size: size, color: o.color, alpha: a, track: 1 });
      rect('pickup' + i, 24, y, F().width(o.text, size, 1), size + 4);
      y -= size + 10;
    }
  }
  // ---- Touch controls (C10; only when SD.device.touch) -------------------------------------------------------
  // Core owns the layout and the hit tests: SD.input.touchButtons [{id, action, x, y, r, label}] with x, y normalised
  // to the game view (0..1) and r a fraction of its height; SD.input.touchState {stick: {x0,y0,x,y} | null,
  // buttons: {id: true}}. The ui draws them (show-layer colours, pressed states) in 1280x720 reference pixels.
  // Pause is the ui's own DOM button (menus.js), so core's 'pause' entry is not drawn.
  var TCOL = { fire: PINK, bash: GOLD, jump: CYAN, use: CYAN, prev: PURPLE, next: PURPLE };
  var TLABEL = { fire: 'SHRED', bash: 'BASH', jump: 'JUMP', use: 'USE', prev: '\u2039', next: '\u203A' };
  function touchOn() { return !!(SD.device && SD.device.touch); }
  hud.touchOn = touchOn;
  function drawTouch(g) {
    var inp = SD.input || {}, btns = inp.touchButtons || [], ts = inp.touchState || {}, sr = (inp.STICK_R || 0.13) * H;
    g.save();
    // move stick: where the thumb is, or a faint hint where it usually lands
    var st = ts.stick, on = !!st;
    var bx = on ? st.x0 * W : 0.16 * W, by = on ? st.y0 * H : 0.66 * H, kx = on ? st.x * W : bx, ky = on ? st.y * H : by;
    g.globalAlpha = on ? 0.8 : 0.35;
    g.beginPath(); g.arc(bx, by, sr, 0, 7); g.fillStyle = 'rgba(16,11,22,0.45)'; g.fill();
    g.lineWidth = 3; g.strokeStyle = CYAN; g.stroke();
    g.beginPath(); g.arc(kx, ky, sr * 0.45, 0, 7); g.fillStyle = 'rgba(32,224,255,0.55)'; g.fill();
    g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    if (!on) rect('touch-stick', bx - sr, by - sr, sr * 2, sr * 2, true);
    btns.forEach(function (b) {
      if (b.action === 'pause') return;
      var x = b.x * W, y = b.y * H, r = b.r * H, col = TCOL[b.action] || PINK;
      var down = !!(ts.buttons && ts.buttons[b.id || b.action]);
      g.globalAlpha = down ? 0.95 : 0.5;
      g.beginPath(); g.arc(x, y, r * (down ? 0.94 : 1), 0, 7);
      g.fillStyle = down ? col : 'rgba(16,11,22,0.5)'; g.fill();
      g.lineWidth = 3; g.strokeStyle = col; if (down) { g.shadowColor = col; g.shadowBlur = 18; } g.stroke(); g.shadowBlur = 0;
      g.globalAlpha = down ? 1 : 0.85;
      var lab = TLABEL[b.action] || b.label || b.action.toUpperCase();
      F().draw(g, lab, x, y, { size: Math.max(18, Math.round(r * (lab.length === 1 ? 0.9 : 0.42))), align: 'center', baseline: 'middle', color: '#fff', shadow: false });
      rect('touch-' + b.action, x - r, y - r, r * 2, r * 2, true);
    });
    g.restore();
  }
  hud.weaponFrame = function () { var p = player(); return p ? weaponFrame(p, now()) : null; };
  hud.pose = function () { return st.pose || null; };
  hud.LAYOUT = { W: W, H: H, BAR_Y: BAR_Y, BAR_H: BAR_H };
})(SD.ui);
