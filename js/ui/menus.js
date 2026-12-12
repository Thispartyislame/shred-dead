// Menus (DOM in #ui): title, pause, options, controls (key rebinding), death, level end.
// Full keyboard (arrows/W/S move, Enter/Space pick, Left/Right change, Esc back) and mouse use.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var M = U.menu = { root: null, screen: null, stack: [], opened: 0, binding: null };
  var LEVEL = 'gig';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // Death / level-end screens ignore input for the first second, and mouse clicks must be a fresh press
  // (pointer went down after the screen was up a second), so a held fire button can't skip them.
  var GUARD_MS = 1000;
  function guarded(e) {
    if (M.screen !== 'death' && M.screen !== 'end') return false;
    var ready = M.opened + GUARD_MS;
    if (performance.now() < ready) return true;
    if (e && e.detail > 0 && !(M.lastDown > ready)) return true;     // mouse click without a fresh press
    return false;
  }
  M.guarded = guarded;
  function button(label, fn, cls) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button'; b.setAttribute('data-nav', '1');
    b.addEventListener('click', function (e) { e.stopPropagation(); if (guarded(e)) return; fn(e); });
    b.addEventListener('mouseenter', function () { b.focus({ preventScroll: true }); });
    return b;
  }
  function settings() { return SD.settings || (M._fallback || (M._fallback = { sensitivity: 1, invertY: false, fov: 90, resScale: 1, volume: { master: 0.8, music: 0.7, sfx: 0.9 }, keys: {} })); }
  function applySettings() {
    try { if (SD.saveSettings) SD.saveSettings(); } catch (e) {}
    try { if (SD.audio && SD.audio.applySettings) SD.audio.applySettings(); } catch (e) {}
    try { if (SD.engine && SD.engine.applySettings) SD.engine.applySettings(SD.settings); } catch (e) {}
    try { if (SD.emit) SD.emit('settings', SD.settings); } catch (e) {}
    if (M.applyTouchLook) M.applyTouchLook();
  }
  function lock() { try { if (SD.input && SD.input.requestLock) SD.input.requestLock(); } catch (e) {} }
  function unlockPointer() { try { if (SD.input && SD.input.exitLock) SD.input.exitLock(); else if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock(); } catch (e) {} }
  function state() { return SD.game && SD.game.state; }
  function touch() { return !!(SD.device && SD.device.touch); }
  function mobileApp() { return !!(SD.device && SD.device.mobile); }
  M.touch = touch;

  // ---- Actions -----------------------------------------------------------------------------------------
  M.play = function () {
    M.hide();
    try { if (SD.audio) SD.audio.unlock(); } catch (e) {}
    try { SD.game.start(LEVEL); } catch (e) { console.error(e); M.show('title'); M.error(String(e && e.message || e)); return; }
    lock();
  };
  M.resume = function () { M.hide(); if (SD.setPaused) SD.setPaused(false); lock(); };
  M.restart = function () {
    M.hide();
    if (SD.setPaused) SD.setPaused(false);
    try { SD.game.restart(); } catch (e) { console.error(e); }
    lock();
  };
  M.quit = function () {
    if (SD.game) { if (SD.game.quit) SD.game.quit(); else SD.game.state = 'title'; }
    try { if (SD.audio && SD.audio.resetRun) SD.audio.resetRun(); } catch (e) {}
    if (SD.setPaused) SD.setPaused(false);
    unlockPointer();
    M.stack = [];
    M.show('title');
  };
  M.error = function (msg) { var s = M.root && M.root.querySelector('.screen'); if (s) s.appendChild(el('p', 'err', msg)); };

  // ---- Screens -----------------------------------------------------------------------------------------
  var SCREENS = {};
  SCREENS.title = function (s) {
    s.classList.add('title');
    var h = el('h1', 'logo'); h.innerHTML = '<span class="l1">SHRED</span><span class="l2">DEAD</span>';
    s.appendChild(h);
    s.appendChild(el('p', 'tag', 'LIVE AT THE STICKY FLOOR - ONE NIGHT ONLY'));
    var m = el('div', 'items');
    m.appendChild(button('PLAY', M.play, 'big'));
    m.appendChild(button('OPTIONS', function () { M.push('options'); }));
    if (!mobileApp()) m.appendChild(button('CONTROLS', function () { M.push('controls'); }));
    s.appendChild(m);
    s.appendChild(el('p', 'hint', touch() ? 'LEFT THUMB MOVE - DRAG RIGHT SIDE TO AIM - BUTTONS SHRED, BASH, JUMP - II PAUSES'
      : 'WASD MOVE - MOUSE AIM - CLICK SHRED - RIGHT CLICK BASH - 1-3 INSTRUMENTS - ESC PAUSE'));
    // C10: a phone that opened the PC page gets a small link to the mobile app (no redirect)
    if (!mobileApp() && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) {
      var a = el('a', 'mobile-link', 'ON A PHONE? OPEN THE MOBILE VERSION');
      a.href = 'mobile.html'; a.setAttribute('data-nav', '1');
      s.appendChild(a);
    }
  };
  SCREENS.pause = function (s) {
    s.appendChild(el('h2', null, 'INTERMISSION'));
    s.appendChild(el('p', 'tag', 'THE BAND TAKES FIVE'));
    var m = el('div', 'items');
    m.appendChild(button('RESUME', M.resume, 'big'));
    m.appendChild(button('RESTART', M.restart));
    m.appendChild(button('OPTIONS', function () { M.push('options'); }));
    m.appendChild(button('QUIT TO TITLE', M.quit));
    s.appendChild(m);
  };
  SCREENS.options = function (s) {
    var st = settings();
    s.appendChild(el('h2', null, 'OPTIONS'));
    var m = el('div', 'items opts');
    if (!mobileApp()) {                         // the mobile app has no mouse or keyboard
      m.appendChild(slider('MOUSE SENSITIVITY', 0.2, 4, 0.05, st.sensitivity, function (v) { st.sensitivity = v; }, function (v) { return v.toFixed(2) + 'X'; }, 'sensitivity'));
    }
    m.appendChild(toggle(mobileApp() ? 'INVERT LOOK Y' : 'INVERT MOUSE Y', function () { return !!st.invertY; }, function (v) { st.invertY = v; }, 'invertY'));
    m.appendChild(slider('FIELD OF VIEW', 70, 110, 1, st.fov, function (v) { st.fov = v; }, function (v) { return Math.round(v) + ' DEG'; }, 'fov'));
    // Resolution: 50% / 720p / native (internal 1280x720 x resScale; native = the picture's size in device pixels)
    var nat = nativeScale(), RS = [0.5, 1, nat], RL = ['50%', '720P', 'NATIVE'];
    var ri = Math.abs(st.resScale - nat) < 0.01 && nat !== 1 ? 2 : st.resScale <= 0.75 ? 0 : 1;
    m.appendChild(slider('RESOLUTION', 0, 2, 1, ri, function (v) { st.resScale = RS[Math.round(v)]; },
      function (v) { var i = Math.round(v); return RL[i] + (i === 2 ? ' (' + Math.round(1280 * nat) + 'X' + Math.round(720 * nat) + ')' : ''); }, 'resScale'));
    if (touch()) {
      m.appendChild(slider('TOUCH LOOK SPEED', 0.2, 4, 0.05, st.touchSensitivity == null ? 1 : st.touchSensitivity,
        function (v) { st.touchSensitivity = v; }, function (v) { return v.toFixed(2) + 'X'; }, 'touchSensitivity'));
    }
    if (mobileApp()) {
      var tier = (SD.device && SD.device.tier) || 'lite';
      m.appendChild(toggle('GRAPHICS', function () { return tier === 'high'; }, function (v) {
        tier = v ? 'high' : 'lite';
        var q = location.search.replace(/([?&])tier=[^&]*&?/, '$1').replace(/[?&]$/, '');
        location.search = (q ? q + '&' : '?') + 'tier=' + tier;        // reloads with the other tier
      }, 'tier', ['HIGH', 'LITE']));
    }
    st.volume = st.volume || {};
    ['master', 'music', 'sfx'].forEach(function (k) {
      m.appendChild(slider((k === 'sfx' ? 'EFFECTS' : k.toUpperCase()) + ' VOLUME', 0, 1, 0.05, st.volume[k] == null ? 0.8 : st.volume[k],
        function (v) { st.volume[k] = v; }, function (v) { return Math.round(v * 100) + '%'; }, 'vol-' + k,
        function () { try { if (SD.audio && SD.audio.preview) SD.audio.preview(k === 'music' ? 'music' : 'sfx'); } catch (e) {} }));
    });
    if (!mobileApp()) m.appendChild(button('KEY BINDINGS', function () { M.push('controls'); }));
    m.appendChild(button('BACK', M.back));
    s.appendChild(m);
  };
  var LABELS = { forward: 'MOVE FORWARD', back: 'MOVE BACK', left: 'STRAFE LEFT', right: 'STRAFE RIGHT', run: 'RUN', jump: 'JUMP',
    use: 'USE', fire: 'FIRE POWER', bash: 'MELEE BASH', next: 'NEXT INSTRUMENT', prev: 'PREVIOUS INSTRUMENT', quickswap: 'QUICK SWAP', pause: 'PAUSE' };
  function keyName(c) {
    if (!c) return '-';
    var m = { Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', WheelUp: 'WHEEL UP', WheelDown: 'WHEEL DN', Space: 'SPACE', Escape: 'ESC',
      ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT',
      ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Enter: 'ENTER', Tab: 'TAB', Backspace: 'BKSP' };
    if (m[c]) return m[c];
    return c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'NUM ').toUpperCase();
  }
  M.keyName = keyName;
  SCREENS.controls = function (s) {
    var st = settings(); st.keys = st.keys || {};
    s.classList.add('wide');
    s.appendChild(el('h2', null, 'KEY BINDINGS'));
    s.appendChild(el('p', 'tag', 'PICK AN ACTION, THEN PRESS A KEY OR MOUSE BUTTON (ESC CANCELS)'));
    var grid = el('div', 'binds');
    var acts = (SD.ACTIONS || Object.keys(LABELS)).slice();
    acts.forEach(function (a) {
      var row = el('div', 'bind');
      row.appendChild(el('span', 'lbl', LABELS[a] || a.replace(/^weapon/, 'INSTRUMENT ').toUpperCase()));
      var b = button((st.keys[a] || []).map(keyName).join(' / ') || '-', function () { startBind(a, b); }, 'key');
      b.setAttribute('data-action', a);
      row.appendChild(b);
      grid.appendChild(row);
    });
    s.appendChild(grid);
    var m = el('div', 'items row');
    m.appendChild(button('RESET DEFAULTS', function () {
      if (SD.defaultSettings) { st.keys = SD.defaultSettings().keys; applySettings(); M.rebuild(); }
    }));
    m.appendChild(button('BACK', M.back));
    s.appendChild(m);
  };
  function startBind(action, btn) {
    if (M.binding) M.binding.btn.classList.remove('wait');
    M.binding = { action: action, btn: btn, t: performance.now() };
    btn.classList.add('wait'); btn.textContent = 'PRESS...';
  }
  function finishBind(code) {
    var b = M.binding; M.binding = null;
    if (!b) return;
    var st = settings(), keys = st.keys;
    if (code) {
      for (var a in keys) if (a !== b.action) keys[a] = (keys[a] || []).filter(function (c) { return c !== code; }); // steal from others
      var cur = (keys[b.action] || []).filter(function (c) { return c !== code; });
      keys[b.action] = [code].concat(cur).slice(0, 2);   // new key first, keep one alternate
      applySettings();
    }
    var keep = b.action;
    M.rebuild();
    var nb = M.root.querySelector('[data-action="' + keep + '"]'); if (nb) nb.focus({ preventScroll: true });
  }
  SCREENS.death = function (s) {
    s.classList.add('death');
    s.appendChild(el('h2', 'boo', 'YOU GOT BOOED OFF STAGE'));
    var quips = ['THE CROWD WANTS A REFUND.', 'EVEN THE DRUMMER LOOKED EMBARRASSED.', 'SOMEONE THREW A NACHO AT YOU.', 'YOUR AMP CAUGHT FIRE. NOT IN THE COOL WAY.'];
    var k = (SD.game && SD.game.stats && SD.game.stats.kills) || 0;
    s.appendChild(el('p', 'tag', quips[k % quips.length]));
    var m = el('div', 'items');
    m.appendChild(button('TRY AGAIN', M.restart, 'big'));
    m.appendChild(button('QUIT TO TITLE', M.quit));
    s.appendChild(m);
    s.appendChild(el('p', 'hint', 'CLICK ANYWHERE TO GET BACK UP THERE'));
    s.addEventListener('click', function (e) { if (e.target.tagName !== 'BUTTON' && !guarded(e)) M.restart(); });
  };
  function fmtTime(t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }
  SCREENS.end = function (s, stats) {
    stats = stats || (SD.game && SD.game.stats) || {};
    s.classList.add('end');
    s.appendChild(el('h2', null, 'THAT\'S A WRAP!'));
    s.appendChild(el('p', 'tag', 'THE STICKY FLOOR SURVIVES ANOTHER NIGHT'));
    var tb = el('div', 'stats');
    [['KILLS', (stats.kills || 0) + ' / ' + (stats.totalKills || 0)], ['SECRETS', (stats.secrets || 0) + ' / ' + (stats.totalSecrets || 0)],
     ['TIME', fmtTime(stats.time)], ['BEST COMBO', 'X' + (stats.bestCombo || 0)], ['HYPE PEAK', Math.round(stats.hypePeak || 0) + '%']]
      .forEach(function (r, i) {
        var row = el('div', 'srow'); row.style.animationDelay = (0.15 * i) + 's';
        row.appendChild(el('span', 'k', r[0])); row.appendChild(el('span', 'v', r[1])); tb.appendChild(row);
      });
    s.appendChild(tb);
    var m = el('div', 'items');
    m.appendChild(button('PLAY AGAIN', M.restart, 'big'));
    m.appendChild(button('TITLE', M.quit));
    s.appendChild(m);
  };

  // ---- Widgets -----------------------------------------------------------------------------------------
  function slider(label, min, max, step, val, set, fmt, id, onChange) {
    var row = el('label', 'opt');
    row.appendChild(el('span', 'lbl', label));
    var inp = el('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
    inp.setAttribute('data-nav', '1'); inp.id = 'opt-' + id;
    var out = el('span', 'val', fmt(+val));
    inp.addEventListener('input', function () { var v = +inp.value; set(v); out.textContent = fmt(v); applySettings(); });
    if (onChange) inp.addEventListener('change', onChange);   // on release / key step: preview the sound
    inp.addEventListener('mouseenter', function () { inp.focus({ preventScroll: true }); });
    row.appendChild(inp); row.appendChild(out);
    return row;
  }
  function nativeScale() {
    var r = U.layout && U.layout.rect, h = r ? r.h * (r.dpr || 1) : window.innerHeight * (window.devicePixelRatio || 1);
    return Math.max(0.5, Math.min(3, Math.round(h / 720 * 20) / 20));
  }
  M.nativeScale = nativeScale;
  function toggle(label, get, set, id, names) {
    names = names || ['ON', 'OFF'];
    var row = el('div', 'opt');
    row.appendChild(el('span', 'lbl', label));
    var b = button(get() ? names[0] : names[1], function () { set(!get()); b.textContent = get() ? names[0] : names[1]; applySettings(); }, 'tog');
    b.id = 'opt-' + id;
    row.appendChild(b); row.appendChild(el('span', 'val', ''));
    return row;
  }

  // ---- Show / hide / navigation ------------------------------------------------------------------------
  M.show = function (name, data) {
    if (!M.root) return;
    M.screen = name; M.data = data; M.opened = performance.now(); M.binding = null;
    M.root.innerHTML = '';
    var s = el('div', 'screen screen-' + name);
    var box = el('div', 'box');
    s.appendChild(box);
    SCREENS[name](box, data);
    if (name === 'death') { s.addEventListener('click', function (e) { if (e.target === s && !guarded(e)) M.restart(); }); }
    M.root.appendChild(s);
    M.root.classList.add('on');
    if (name !== 'title') unlockPointer();
    var first = box.querySelector('[data-nav]'); if (first) first.focus({ preventScroll: true });
  };
  M.rebuild = function () { var f = document.activeElement && document.activeElement.id; M.show(M.screen, M.data); if (f) { var e = document.getElementById(f); if (e) e.focus({ preventScroll: true }); } };
  M.hide = function () { if (!M.root) return; M.root.innerHTML = ''; M.root.classList.remove('on'); M.screen = null; M.stack = []; M.binding = null; };

  // ---- Touch (C10): pause button, first-tap fullscreen + landscape lock + audio, rotate-your-phone screen ----------
  // Touch look speed: core's drag-to-look factor (3.2 by default) times settings.touchSensitivity.
  M.applyTouchLook = function () {
    var I = SD.input; if (!I) return;
    if (I._touchLookBase == null) I._touchLookBase = I.TOUCH_LOOK || 3.2;
    var ts = SD.settings && SD.settings.touchSensitivity; I.TOUCH_LOOK = I._touchLookBase * (ts == null ? 1 : ts);
  };
  function setupTouch() {
    document.body.classList.add('touch');
    // the ui's own DOM pause button replaces core's on-canvas pause entry (the ui owns pause, C8)
    try { if (SD.input && SD.input.setTouchLayout && SD.input.TOUCH_LAYOUT) SD.input.setTouchLayout(SD.input.TOUCH_LAYOUT.filter(function (b) { return b.action !== 'pause'; })); } catch (e) {}
    M.applyTouchLook();
    if (mobileApp()) document.body.classList.add('mobile');
    var pb = el('button', 'touch-pause', 'II'); pb.type = 'button'; pb.id = 'touch-pause'; pb.setAttribute('aria-label', 'Pause');
    // pointerdown, not click: core cancels touchstart during play (no scrolling), which also cancels the click
    var doPause = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } if (state() === 'playing' && !SD.paused && SD.setPaused) SD.setPaused(true); };
    pb.addEventListener('pointerdown', doPause);
    pb.addEventListener('click', doPause);
    document.body.appendChild(pb);
    var rot = el('div', 'rotate'); rot.id = 'rotate';
    rot.appendChild(el('div', 'rotate-icon', ''));
    rot.appendChild(el('p', null, 'TURN YOUR PHONE SIDEWAYS TO ROCK'));
    document.body.appendChild(rot);
    var first = true;
    window.addEventListener('pointerdown', function () {
      if (!first) return; first = false;
      try { if (SD.audio && SD.audio.unlock) SD.audio.unlock(); } catch (e) {}
      if (SD.test) return;                                        // tests: no fullscreen
      try {
        var de = document.documentElement, rf = de.requestFullscreen || de.webkitRequestFullscreen;
        var p = rf ? rf.call(de, { navigationUI: 'hide' }) : null;
        var lockIt = function () { try { var o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(function () {}); } catch (e) {} };
        if (p && p.then) p.then(lockIt, function () {}); else lockIt();
      } catch (e) {}
    }, true);
    var upd = function () { pb.classList.toggle('show', state() === 'playing' && !SD.paused && !M.screen); };
    setInterval(upd, 200); M.updateTouch = upd;
  }
  M.push = function (name) { M.stack.push(M.screen); M.show(name); };
  M.back = function () {
    if (M.stack.length) { M.show(M.stack.pop()); return; }
    if (M.screen === 'pause') M.resume();
    else if (M.screen === 'options' || M.screen === 'controls') M.show(state() === 'playing' ? 'pause' : 'title');
  };
  function navItems() { return Array.prototype.slice.call(M.root.querySelectorAll('[data-nav]')); }
  function move(d) {
    var it = navItems(); if (!it.length) return;
    var i = it.indexOf(document.activeElement);
    i = i < 0 ? 0 : (i + d + it.length) % it.length;
    it[i].focus({ preventScroll: false });
  }
  function isPauseKey(code) {
    var k = (SD.settings && SD.settings.keys && SD.settings.keys.pause) || ['Escape', 'KeyP'];
    return k.indexOf(code) >= 0;
  }

  M.init = function (root) {
    M.root = root;
    window.addEventListener('keydown', function (e) {
      if (M.binding) {                          // capturing a key for rebinding
        e.preventDefault(); e.stopPropagation();
        finishBind(e.code === 'Escape' ? null : e.code);
        return;
      }
      if (M.screen) {
        var c = e.code;
        if (c === 'ArrowUp' || (c === 'KeyW' && e.target.tagName !== 'INPUT')) { e.preventDefault(); move(-1); }
        else if (c === 'ArrowDown' || (c === 'KeyS' && e.target.tagName !== 'INPUT') || (c === 'Tab' && !e.shiftKey)) { e.preventDefault(); move(1); }
        else if (c === 'Tab' && e.shiftKey) { e.preventDefault(); move(-1); }
        else if ((M.screen === 'death' || M.screen === 'end') && (e.repeat || guarded(e)) && (c === 'Enter' || c === 'Space' || c === 'NumpadEnter')) {
          e.preventDefault();                       // held / too-early keys don't press the focused button
        }
        else if (c === 'Escape' || (M.screen === 'pause' && isPauseKey(c))) {
          e.preventDefault();
          if (M.screen !== 'pause' || performance.now() - M.opened > 250) M.back(); // ignore the Esc that just released pointer lock
        } else if ((c === 'Enter' || c === 'NumpadEnter') && M.screen === 'death' && document.activeElement === document.body) M.restart();
        return;
      }
      // in game: pause key opens the pause menu
      if (!e.repeat && isPauseKey(e.code) && state() === 'playing' && !SD.paused) { e.preventDefault(); if (SD.setPaused) SD.setPaused(true); }
    }, true);
    window.addEventListener('pointerdown', function () { M.lastDown = performance.now(); }, true);
    if (touch()) setupTouch();
    // mouse buttons and wheel while rebinding
    window.addEventListener('mousedown', function (e) {
      if (!M.binding || performance.now() - M.binding.t < 150) return;
      e.preventDefault(); e.stopPropagation(); finishBind('Mouse' + e.button);
    }, true);
    window.addEventListener('wheel', function (e) { if (M.binding) { finishBind(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); } }, { passive: true, capture: true });
    root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    if (SD.on) {
      SD.on('pause', function (e) {
        if (e && e.paused && state() === 'playing' && !M.screen) M.show('pause');
        else if (e && !e.paused && (M.screen === 'pause' || M.screen === 'options' || M.screen === 'controls') && state() === 'playing') M.hide();
      });
      SD.on('player_dead', function () { setTimeout(function () { if (state() === 'dead' && !M.screen) M.show('death'); }, SD.test ? 0 : 1600); });
      SD.on('level_end', function (e) { var st = e && e.stats; setTimeout(function () { if (state() === 'end') M.show('end', st); }, SD.test ? 0 : 2200); });
    }
  };
})(SD.ui);
