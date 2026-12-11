// Shred Dead core (owner: dev-engine). Contract C2 in CLAUDE.md.
// Namespace, event bus, seeded RNG, fixed 60 Hz loop with render interpolation, systems, pause,
// hit-stop, beat clock, input (keys, mouse, pointer lock), settings and the SD.debug test hooks.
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
  return { sensitivity: 1, invertY: false, fov: 90, resScale: 1, volume: { master: 0.8, music: 0.7, sfx: 0.9 }, keys: keys };
};

SD.loadSettings = function () {
  var s = SD.defaultSettings(), saved = null;
  try { saved = JSON.parse(localStorage.getItem('shreddead.settings') || 'null'); } catch (e) { saved = null; }
  if (saved && typeof saved === 'object') {
    ['sensitivity', 'invertY', 'fov', 'resScale'].forEach(function (k) { if (saved[k] != null) s[k] = saved[k]; });
    if (saved.volume) for (var v in s.volume) if (typeof saved.volume[v] === 'number') s.volume[v] = saved.volume[v];
    if (saved.keys) for (var a in s.keys) if (Array.isArray(saved.keys[a])) s.keys[a] = saved.keys[a].slice();
  }
  return s;
};
SD.settings = SD.loadSettings();
SD.saveSettings = function () {
  try { localStorage.setItem('shreddead.settings', JSON.stringify(SD.settings)); } catch (e) { /* storage blocked: ignore */ }
};

// ---------------------------------------------------------------- input
(function () {
  var held = {};       // code -> true while physically down
  var hit = {};        // code -> true if it went down since the last snapshot (catches taps between ticks)
  var lookAcc = { dx: 0, dy: 0 };
  var cur = {}, prev = {};
  var debugHeld = {};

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
      cur[a] = d;
      if (t && !prev[a]) tapped[a] = true;
    }
    input._tapped = tapped;
    hit = {};
    // wheel "keys" are momentary
    held.WheelUp = held.WheelDown = false;
    var sens = 0.0022 * (SD.settings.sensitivity || 1);
    input.look = { dx: lookAcc.dx * sens, dy: -lookAcc.dy * sens * (SD.settings.invertY ? -1 : 1) };
    lookAcc.dx = lookAcc.dy = 0;
  };
  input.setDebugHeld = function (o) { debugHeld = o || {}; };
  input.clear = function () { for (var k in held) held[k] = false; hit = {}; lookAcc.dx = lookAcc.dy = 0; };

  function playing() { return SD.game && SD.game.state === 'playing' && !SD.paused; }

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    press(e.code);
    if (playing() && /^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { release(e.code); });
  window.addEventListener('blur', function () { input.clear(); });
  window.addEventListener('mousedown', function (e) { if (input.locked || SD.test) press('Mouse' + e.button); });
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
      g.imageSmoothingEnabled = false;
      g.drawImage(view, 0, 0);
      if (hud) g.drawImage(hud, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    }
  };
})();
