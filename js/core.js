// Shred Dead core (owner: dev-engine). Contract C2 in CLAUDE.md.
// Namespace, event bus, seeded RNG, fixed 60 Hz loop with render interpolation, systems, pause,
// hit-stop, beat clock, input (keys, mouse, pointer lock, touch), device profile (C10), settings and the SD.debug
// test hooks.
var SD = window.SD || {};
window.SD = SD;

SD.TICK = 1 / 60;
SD.TICK_MS = 1000 / 60;
SD.test = /[?&]test=1(&|$)/.test(location.search);
SD.ready = false;
SD.paused = false;
SD.ticks = 0;

// ---------------------------------------------------------------- event bus
(function () {
  var handlers = {};
  SD.on = function (name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); };
  SD.off = function (name, fn) {
    var l = handlers[name]; if (!l) return;
    var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
  };
  SD.emit = function (name, data) {
    var l = handlers[name]; if (!l) return;
    l = l.slice(); // handlers may unsubscribe while we iterate
    for (var i = 0; i < l.length; i++) l[i](data);
  };
})();

// ---------------------------------------------------------------- seeded RNG (mulberry32)
SD._seed = 1;
SD.rand = function () {
  var t = (SD._seed = (SD._seed + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
SD.randInt = function (n) { return Math.floor(SD.rand() * n); };

// ---------------------------------------------------------------- device (C10)
// The entry page sets SD.device before core runs (index.html = PC, high; mobile.html = mobile app, lite + touch).
// If it is missing (older entry page, tools) core detects it: high tier unless ?tier=lite, touch from a coarse pointer.
// ?tier=lite|high and ?touch=1|0 override either way (tests).
(function () {
  var q = location.search, d = SD.device;
  if (!d || typeof d !== 'object') {
    var coarse = false;
    try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { /* ignore */ }
    d = { touch: coarse && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0),
      mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''), tier: 'high' };
  }
  var mt = /[?&]tier=(lite|high)(&|$)/.exec(q), mo = /[?&]touch=(0|1)(&|$)/.exec(q);
  if (mt) d.tier = mt[1];
  if (mo) d.touch = mo[1] === '1';
  d.tier = d.tier === 'lite' ? 'lite' : 'high';
  d.touch = !!d.touch; d.mobile = !!d.mobile;
  SD.device = d;
})();

// ---------------------------------------------------------------- settings
SD.ACTIONS = ['forward', 'back', 'left', 'right', 'run', 'jump', 'use', 'fire', 'bash',
  'weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5', 'weapon6', 'weapon7', 'weapon8', 'weapon9',
  'next', 'prev', 'quickswap', 'pause'];

SD.defaultSettings = function () {
  var keys = {
    forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    run: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], use: ['KeyE'], fire: ['Mouse0'], bash: ['Mouse2', 'KeyV'],
    next: ['WheelDown'], prev: ['WheelUp'], quickswap: ['KeyQ'], pause: ['Escape', 'KeyP']
  };
  for (var i = 1; i <= 9; i++) keys['weapon' + i] = ['Digit' + i];
  // the mobile app (lite tier) starts at half resolution; the PC default is never changed by it (C10)
  return { sensitivity: 1, touchSensitivity: 1, invertY: false, fov: 90, resScale: SD.device.tier === 'lite' ? 0.5 : 1, volume: { master: 0.8, music: 0.7, sfx: 0.9 }, keys: keys };
};

// PC and mobile app keep separate saved settings, so the phone's choices never change the PC game.
SD.settingsKey = SD.device.tier === 'lite' ? 'shreddead.settings.lite' : 'shreddead.settings';
SD.loadSettings = function () {
  var s = SD.defaultSettings(), saved = null;
  try { saved = JSON.parse(localStorage.getItem(SD.settingsKey) || 'null'); } catch (e) { saved = null; }
  if (saved && typeof saved === 'object') {
    ['sensitivity', 'touchSensitivity', 'invertY', 'fov', 'resScale'].forEach(function (k) { if (saved[k] != null) s[k] = saved[k]; });
    if (saved.volume) for (var v in s.volume) if (typeof saved.volume[v] === 'number') s.volume[v] = saved.volume[v];
    if (saved.keys) for (var a in s.keys) if (Array.isArray(saved.keys[a])) s.keys[a] = saved.keys[a].slice();
  }
  return s;
};
SD.settings = SD.loadSettings();
SD.saveSettings = function () {
  try { localStorage.setItem(SD.settingsKey, JSON.stringify(SD.settings)); } catch (e) { /* storage blocked: ignore */ }
};

// ---------------------------------------------------------------- input
(function () {
  var held = {};       // code -> true while physically down
  var hit = {};        // code -> true if it went down since the last snapshot (catches taps between ticks)
  var lookAcc = { dx: 0, dy: 0 };
  var cur = {}, prev = {};
  var debugHeld = {};
  var touchHeld = {}, touchHit = {};   // action -> held / went down since the last snapshot (touch controls)

  var input = SD.input = {
    look: { dx: 0, dy: 0 },
    down: function (action) { return !!cur[action]; },
    pressed: function (action) { return !!cur[action] && !prev[action] || !!input._tapped[action]; },
    _tapped: {},
    locked: false,
    held: held
  };

  function press(code) { if (!held[code]) hit[code] = true; held[code] = true; }
  function release(code) { held[code] = false; }

  // Called once per fixed tick as the first system.
  input.snapshot = function () {
    var keys = SD.settings.keys, tapped = {};
    prev = cur; cur = {};
    for (var i = 0; i < SD.ACTIONS.length; i++) {
      var a = SD.ACTIONS[i], codes = keys[a] || [], d = !!debugHeld[a], t = false;
      for (var j = 0; j < codes.length; j++) { if (held[codes[j]]) d = true; if (hit[codes[j]]) t = true; }
      if (touchHeld[a]) d = true;
      if (touchHit[a]) t = true;
      cur[a] = d;
      if (t && !prev[a]) tapped[a] = true;
    }
    input._tapped = tapped;
    hit = {}; touchHit = {};
    // wheel "keys" are momentary
    held.WheelUp = held.WheelDown = false;
    var sens = 0.0022 * (SD.settings.sensitivity || 1);
    input.look = { dx: lookAcc.dx * sens, dy: -lookAcc.dy * sens * (SD.settings.invertY ? -1 : 1) };
    var aiming = lookAcc.dx !== 0 || lookAcc.dy !== 0;
    lookAcc.dx = lookAcc.dy = 0;
    input.assist = null;
    if (SD.device.touch) aimAssist(input.look, aiming || cur.fire);
  };

  // Aim assist, touch only (C10: thumbs aim worse than a mouse; never on PC). While the player is aiming or firing and
  // an enemy in line of sight sits within AIM.cone of the crosshair: look slows down near it (friction) and the view
  // is pulled gently toward it (magnetism, capped per tick). Deterministic: it only reads world state.
  input.AIM = { cone: 6 * Math.PI / 180, slowCone: 2.5 * Math.PI / 180, slow: 0.6, pull: 0.12, maxPull: 0.012 };
  function wrapA(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
  function aimAssist(look, active) {
    var w = SD.world, p = w && w.player, A = input.AIM;
    if (!p || p.dead || !w.entities) return;
    var ex = p.x, ey = p.y, ez = (p.z || 0) + (p.eye != null ? p.eye : 0.64), best = null, bestD = A.cone;
    for (var i = 0; i < w.entities.length; i++) {
      var e = w.entities[i];
      if (e.kind !== 'enemy' || e.dead || e.hidden || (e.hp != null && e.hp <= 0)) continue;
      var dx = e.x - ex, dy = e.y - ey, dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.3 || dist > 20) continue;
      var tz = (e.z || 0) + (e.height || 1) * 0.6;
      var oy = wrapA(Math.atan2(dy, dx) - (p.angle || 0)), op = Math.atan2(tz - ez, dist) - (p.pitch || 0);
      var d = Math.sqrt(oy * oy + op * op);
      if (d >= bestD) continue;
      if (SD.collide && SD.collide.los && !SD.collide.los(ex, ey, ez, e.x, e.y, tz)) continue;
      best = { id: e.id, oy: oy, op: op, d: d }; bestD = d;
    }
    if (!best) return;
    input.assist = best;
    if (best.d < A.slowCone) { look.dx *= A.slow; look.dy *= A.slow; }
    if (active) {
      var cl = function (v) { return Math.max(-A.maxPull, Math.min(A.maxPull, v)); };
      look.dx += cl(best.oy * A.pull); look.dy += cl(best.op * A.pull);
    }
  }
  input.setDebugHeld = function (o) { debugHeld = o || {}; };
  input.clear = function () { for (var k in held) held[k] = false; hit = {}; lookAcc.dx = lookAcc.dy = 0; touchHeld = {}; touchHit = {}; touches = {}; if (input.touchState) { input.touchState.stick = null; input.touchState.buttons = {}; } };
  var touches = {};

  function playing() { return SD.game && SD.game.state === 'playing' && !SD.paused; }

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    press(e.code);
    if (playing() && /^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { release(e.code); });
  window.addEventListener('blur', function () { input.clear(); });
  var lastTouch = -1e9;   // browsers send emulated mouse events after a tap: ignore those (a tap is not a click-to-fire)
  function fromTouch() { return performance.now() - lastTouch < 1000; }
  window.addEventListener('mousedown', function (e) { if (fromTouch()) return; if (input.locked || SD.test) press('Mouse' + e.button); });
  window.addEventListener('mouseup', function (e) { release('Mouse' + e.button); });
  window.addEventListener('contextmenu', function (e) { if (input.locked) e.preventDefault(); });
  window.addEventListener('wheel', function (e) {
    if (!input.locked) return;
    press(e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
  }, { passive: true });
  window.addEventListener('mousemove', function (e) {
    if (!input.locked) return;
    // Clamp absurd spikes some browsers produce when lock engages.
    lookAcc.dx += Math.max(-300, Math.min(300, e.movementX || 0));
    lookAcc.dy += Math.max(-300, Math.min(300, e.movementY || 0));
  });

  input.attach = function (canvas) {
    if (!canvas || canvas._sdInput) return;
    canvas._sdInput = true;
    canvas.addEventListener('click', function () {
      if (SD.device.touch && fromTouch()) return;   // no pointer lock on touch (C10)
      if (SD.game && SD.game.state === 'playing' && !SD.paused && document.pointerLockElement !== canvas && canvas.requestPointerLock) {
        try { var p = canvas.requestPointerLock(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
      }
    });
  };
  document.addEventListener('pointerlockchange', function () {
    var was = input.locked;
    input.locked = !!document.pointerLockElement;
    if (was && !input.locked) {
      input.clear();
      // Losing the lock (Esc) while playing pauses the game.
      if (!SD.test && SD.game && SD.game.state === 'playing' && !SD.paused) SD.setPaused(true);
    }
  });
  input.requestLock = function () {
    var c = document.getElementById('view');
    if (c && c.requestPointerLock) { try { var p = c.requestPointerLock(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ } }
  };
  input.exitLock = function () { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); };

  // ---- touch (C10): only when SD.device.touch. Coordinates are normalised to the game view (#view's box):
  // x in [0,1] across its width, y in [0,1] down its height, r = radius as a fraction of its height.
  // Left half: a virtual stick appears where the thumb lands (move; pushed to the edge = run). Right half outside the
  // buttons: drag to look. Buttons hold their action while touched. The ui draws touchButtons and touchState.stick.
  input.TOUCH_LAYOUT = [
    { id: 'fire', action: 'fire', x: 0.865, y: 0.60, r: 0.105, label: 'FIRE' },
    { id: 'bash', action: 'bash', x: 0.735, y: 0.75, r: 0.075, label: 'BASH' },
    { id: 'jump', action: 'jump', x: 0.950, y: 0.76, r: 0.065, label: 'JUMP' },
    { id: 'use', action: 'use', x: 0.630, y: 0.80, r: 0.060, label: 'USE' },
    { id: 'prev', action: 'prev', x: 0.840, y: 0.36, r: 0.055, label: '<' },
    { id: 'next', action: 'next', x: 0.940, y: 0.36, r: 0.055, label: '>' },
    { id: 'pause', action: 'pause', x: 0.960, y: 0.09, r: 0.050, label: 'II' }
  ];
  input.touchButtons = input.TOUCH_LAYOUT.slice();
  input.setTouchLayout = function (list) { input.touchButtons = (list || input.TOUCH_LAYOUT).slice(); };
  input.STICK_R = 0.13;          // stick travel radius (fraction of view height)
  input.TOUCH_LOOK = 3.2;        // look: CSS px of drag -> mouse-px equivalents (then settings.sensitivity applies)
  input.touchState = { stick: null, buttons: {} };   // stick: {x0,y0,x,y} normalised while a thumb is on it
  function viewBox() {
    var c = document.getElementById('view'), r = c && c.getBoundingClientRect();
    return r && r.width > 0 ? r : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  }
  function norm(t, b) { return { x: (t.clientX - b.left) / b.width, y: (t.clientY - b.top) / b.height, px: t.clientX, py: t.clientY }; }
  function buttonAt(p, b) {
    var asp = b.width / b.height;
    for (var i = 0; i < input.touchButtons.length; i++) {
      var B = input.touchButtons[i], dx = (p.x - B.x) * asp, dy = p.y - B.y;
      if (dx * dx + dy * dy <= B.r * B.r * 1.3) return B;
    }
    return null;
  }
  function stickActions(st) {
    var b = viewBox(), asp = b.width / b.height, dx = (st.x - st.x0) * asp, dy = st.y - st.y0;
    var len = Math.sqrt(dx * dx + dy * dy), R = input.STICK_R, dead = R * 0.25;
    touchHeld.forward = dy < -dead && -dy > Math.abs(dx) * 0.4;
    touchHeld.back = dy > dead && dy > Math.abs(dx) * 0.4;
    touchHeld.left = dx < -dead && -dx > Math.abs(dy) * 0.4;
    touchHeld.right = dx > dead && dx > Math.abs(dy) * 0.4;
    touchHeld.run = len > R * 0.92;
    ['forward', 'back', 'left', 'right', 'run'].forEach(function (a) { if (touchHeld[a] && !st.on[a]) touchHit[a] = true; st.on[a] = touchHeld[a]; });
  }
  // Only touches that land on the game view (#view / #hud canvases, or nothing in particular) are game input; touches on
  // DOM UI (pause button, menus, links) keep their normal events.
  function onGameSurface(t) {
    var el = t.target;
    return !el || el === document || el === document.body || el === document.documentElement || el.id === 'view' || el.id === 'hud';
  }
  function onTouch(e) {
    if (!SD.device.touch) return;
    lastTouch = performance.now();
    var game = false;
    var b = viewBox(), list = e.changedTouches, active = SD.game && SD.game.state === 'playing' && !SD.paused;
    for (var i = 0; i < list.length; i++) {
      var t = list[i], id = t.identifier, p = norm(t, b), T = touches[id];
      if (T) game = true;
      if (e.type === 'touchstart') {
        if (!active || !onGameSurface(t)) continue;   // menus and DOM buttons get their taps (ui)
        game = true;
        var B = buttonAt(p, b);
        // fire and bash also aim: dragging a thumb that started on them turns the view (one thumb fires and aims)
        if (B) { touches[id] = { kind: 'button', b: B, look: B.action === 'fire' || B.action === 'bash', px: p.px, py: p.py }; touchHeld[B.action] = true; touchHit[B.action] = true; input.touchState.buttons[B.id] = true; }
        else if (p.x < 0.5 && !input.touchState.stick) { touches[id] = { kind: 'stick' }; input.touchState.stick = { x0: p.x, y0: p.y, x: p.x, y: p.y, on: {} }; }
        else touches[id] = { kind: 'look', px: p.px, py: p.py };
      } else if (e.type === 'touchmove') {
        if (!T) continue;
        if (T.kind === 'stick') {
          var st = input.touchState.stick, asp = b.width / b.height, dx = (p.x - st.x0) * asp, dy = p.y - st.y0, len = Math.sqrt(dx * dx + dy * dy), R = input.STICK_R;
          if (len > R) { dx *= R / len; dy *= R / len; }
          st.x = st.x0 + dx / asp; st.y = st.y0 + dy;
          stickActions(st);
        } else if (T.kind === 'look' || (T.kind === 'button' && T.look)) {
          lookAcc.dx += (p.px - T.px) * input.TOUCH_LOOK; lookAcc.dy += (p.py - T.py) * input.TOUCH_LOOK;
          T.px = p.px; T.py = p.py;
        }
      } else {   // touchend / touchcancel
        if (!T) continue;
        if (T.kind === 'button') { touchHeld[T.b.action] = false; input.touchState.buttons[T.b.id] = false; }
        else if (T.kind === 'stick') { input.touchState.stick = null; ['forward', 'back', 'left', 'right', 'run'].forEach(function (a) { touchHeld[a] = false; }); }
        delete touches[id];
      }
    }
    if (game && active && e.cancelable && e.type !== 'touchend') e.preventDefault();   // no scrolling / zooming on the game view
  }
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (n) { window.addEventListener(n, onTouch, { passive: false }); });
})();

// ---------------------------------------------------------------- systems, pause, hit-stop, beat clock
SD.systems = [];
SD.SYSTEM_ORDER = { input: 0, game: 10, movers: 20, beat: 30 };
SD._frameFns = [];
SD.onFrame = function (fn) { SD._frameFns.push(fn); };
SD._hitstopTicks = 0;
SD.hitstop = function (ms) { SD._hitstopTicks = Math.max(SD._hitstopTicks, Math.round(ms / SD.TICK_MS)); };
SD.setPaused = function (p) {
  p = !!p;
  if (p === SD.paused) return;
  SD.paused = p;
  if (p) SD.input.exitLock(); else SD._acc = 0;
  SD.emit('pause', { paused: p });
};

SD.systems.push({ name: 'input', tick: function () { SD.input.snapshot(); } });
SD.systems.push({
  name: 'beat',
  tick: function (dt) {
    var w = SD.world; if (!w) return;
    w.time += dt;
    var bpm = (w.level && w.level.song && w.level.song.bpm) || 120;
    var n = Math.floor(w.time * bpm / 60);
    if (w._beat == null) w._beat = -1;
    if (n > w._beat) {
      w._beat = n;
      SD.emit('beat', { n: n, bar: Math.floor(n / 4), beatInBar: n % 4 });
    }
  }
});

// Beat phase 0..1 within the current beat, for renderer effects (lights). Uses an interpolated time.
SD.beatInfo = function (time) {
  var w = SD.world, bpm = (w && w.level && w.level.song && w.level.song.bpm) || 120;
  var b = time * bpm / 60;
  return { beat: Math.floor(b), phase: b - Math.floor(b), bpm: bpm };
};

// Systems are kept sorted in place (input -> game -> movers -> beat; unknown names between game and movers).
// Re-sorted only when the array or its members change.
var sdSysCache = { arr: null, list: [] };
function sdSystemsChanged() {
  var s = SD.systems, c = sdSysCache.list;
  if (sdSysCache.arr !== s || s.length !== c.length) return true;
  for (var i = 0; i < s.length; i++) if (s[i] !== c[i]) return true;
  return false;
}
function sdSortSystems() {
  var order = SD.SYSTEM_ORDER;
  var list = SD.systems.map(function (s, i) { return { s: s, i: i }; });
  list.sort(function (a, b) {
    var pa = order[a.s.name] != null ? order[a.s.name] : 15, pb = order[b.s.name] != null ? order[b.s.name] : 15;
    return pa - pb || a.i - b.i;
  });
  SD.systems.length = 0;
  for (var k = 0; k < list.length; k++) SD.systems.push(list[k].s);
  sdSysCache.arr = SD.systems; sdSysCache.list = SD.systems.slice();
}

function sdSaveInterp(o) { o.px = o.x; o.py = o.y; o.pz = o.z; o.pangle = o.angle; }
function sdSaveAll(w) {
  if (!w) return;
  if (w.player) sdSaveInterp(w.player);
  var es = w.entities;
  for (var i = 0; i < es.length; i++) sdSaveInterp(es[i]);
}

// One fixed simulation tick.
SD.tick = function () {
  var w = SD.world;
  // Hit-stop: nothing moves, and prev = current so rendering does not oscillate with alpha.
  if (SD._hitstopTicks > 0) { SD._hitstopTicks--; sdSaveAll(w); return; }
  sdSaveAll(w);
  if (sdSystemsChanged()) sdSortSystems();
  var sys = sdSysCache.list;
  for (var j = 0; j < sys.length; j++) sys[j].tick(SD.TICK);
  SD.ticks++;
};

SD.canTick = function () { return !!(SD.game && SD.game.state === 'playing' && SD.world); };

// ---------------------------------------------------------------- main loop
SD._acc = 0;
SD._alpha = 1;
(function () {
  var last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var realDt = last ? Math.min((now - last) / 1000, 0.25) : 0;
    last = now;
    if (SD.test) return; // tests drive everything through SD.debug.step / shot
    if (SD.canTick() && !SD.paused) {
      SD._acc += realDt;
      var n = 0;
      while (SD._acc >= SD.TICK && n < 8) { SD.tick(); SD._acc -= SD.TICK; n++; }
      if (n >= 8) SD._acc = 0; // fell far behind: drop time rather than spiral
      SD._alpha = SD._acc / SD.TICK;
    } else {
      SD._alpha = 1;
    }
    if (SD.engine && SD.engine.ready && SD.world) {
      try { SD.engine.render(SD._alpha, realDt); } catch (e) { if (!frame._err) { frame._err = true; console.error(e); } }
    }
    for (var i = 0; i < SD._frameFns.length; i++) SD._frameFns[i](SD._alpha, realDt);
  }
  requestAnimationFrame(frame);
})();

// ---------------------------------------------------------------- debug / test hooks
(function () {
  function plain(v, depth) {
    if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v !== 'object' || depth > 3) return undefined;
    if (Array.isArray(v)) return v.map(function (x) { return plain(x, depth + 1); });
    var o = {};
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k) || k.charAt(0) === '_') continue;
      var p = plain(v[k], depth + 1);
      if (p !== undefined) o[k] = p;
    }
    return o;
  }
  function fwd(name) {
    return function () {
      var d = SD.game && SD.game.debug;
      if (d && typeof d[name] === 'function') return d[name].apply(d, arguments);
      console.warn('SD.debug.' + name + ': SD.game.debug.' + name + ' not available');
      return null;
    };
  }
  var PITCH_MAX = 35 * Math.PI / 180;

  SD.debug = {
    seed: function (n) { SD._seed = (n >>> 0) | 0; },
    step: function (ms) {
      var n = Math.max(1, Math.round((ms == null ? SD.TICK_MS : ms) / SD.TICK_MS)), done = 0;
      for (var i = 0; i < n; i++) {
        if (!SD.canTick()) break;
        if (!SD.test && SD.paused) break;
        SD.tick(); done++;
      }
      SD._alpha = 1;
      return done;
    },
    teleport: function (x, y, angle, pitch) {
      var p = SD.world && SD.world.player; if (!p) return false;
      p.x = x; p.y = y;
      if (SD.collide) p.z = SD.collide.groundZ(x, y, p.radius || 0.25);
      if (angle != null) p.angle = angle;
      if (pitch != null) p.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch));
      p.vz = 0;
      sdSaveInterp(p);
      return true;
    },
    give: fwd('give'),
    god: fwd('god'),
    spawn: fwd('spawn'),
    hold: function (o) { SD.input.setDebugHeld(o); },
    look: function (dAngle, dPitch) {
      var p = SD.world && SD.world.player; if (!p) return;
      p.angle = (p.angle || 0) + (dAngle || 0);
      p.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, (p.pitch || 0) + (dPitch || 0)));
      p.pangle = p.angle;
    },
    state: function () {
      var w = SD.world;
      return {
        gameState: SD.game ? SD.game.state : null,
        phase: w ? w.phase : '',
        player: w && w.player ? plain(w.player, 0) : null,
        entities: w ? w.entities.map(function (e) {
          return { id: e.id, kind: e.kind, type: e.type, x: e.x, y: e.y, z: e.z, hp: e.hp, anim: e.anim };
        }) : [],
        time: w ? w.time : 0
      };
    },
    shot: function (opts) {
      opts = opts || {};
      var view = document.getElementById('view');
      if (SD.engine && SD.engine.ready && SD.world) SD.engine.render(SD._alpha, 0);
      for (var i = 0; i < SD._frameFns.length; i++) { try { SD._frameFns[i](SD._alpha, 0); } catch (e) { console.error(e); } }
      if (!opts.hud) return view.toDataURL('image/png');
      var hud = document.getElementById('hud');
      var c = document.createElement('canvas');
      c.width = view.width; c.height = view.height;
      var g = c.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.drawImage(view, 0, 0);
      if (hud) g.drawImage(hud, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    }
  };
})();
