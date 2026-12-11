// Boot (contract C1, loaded last): engine init, audio, HUD, menus, then SD.ready = true.
// Never hangs: any missing piece is logged and recorded in SD.bootError, and SD.ready is still set.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  function param(name) { var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search); return m ? decodeURIComponent(m[1]) : null; }
  function fail(msg, e) {
    SD.bootError = (SD.bootError ? SD.bootError + '; ' : '') + msg + (e ? ': ' + (e && e.message || e) : '');
    console.error('[boot] ' + msg, e || '');
  }

  U.boot = function () {
    var view = document.getElementById('view'), hudCanvas = document.getElementById('hud'), uiRoot = document.getElementById('ui');
    var p = Promise.resolve();
    if (SD.engine && SD.engine.init) {
      p = p.then(function () { return SD.engine.init(view); }).catch(function (e) { fail('engine init failed', e); });
    } else fail('SD.engine.init missing');
    return p.then(function () {
      try { if (SD.input && SD.input.attach) SD.input.attach(view); } catch (e) { fail('input attach failed', e); }
      try { if (SD.audio && SD.audio.init) SD.audio.init(); } catch (e) { console.warn('[boot] audio unavailable', e); }
      try { U.layout.init(); } catch (e) { fail('layout init failed', e); }
      try { U.hud.init(hudCanvas); } catch (e) { fail('hud init failed', e); }
      try { U.menu.init(uiRoot); } catch (e) { fail('menu init failed', e); }
      try { if (SD.onFrame) SD.onFrame(function (a, dt) { try { U.hud.draw(a, dt); } catch (e) { if (!U._hudErr) { U._hudErr = true; console.error(e); } } }); } catch (e) { fail('onFrame missing', e); }
      return U.hud.atlasReady;
    }).then(function () {
      if (SD.test) {
        if (SD.debug && SD.debug.seed) SD.debug.seed(1);
        var level = param('level') || 'gig';
        if (param('menu') === '1') { U.menu.show('title'); }
        else if (SD.game && SD.game.start) { try { SD.game.start(level); } catch (e) { fail('game start failed', e); } }
        else fail('SD.game.start missing');
      } else {
        U.menu.show('title');
      }
    }).catch(function (e) { fail('boot failed', e); }).then(function () { SD.ready = true; });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', U.boot);
  else U.boot();
})(SD.ui);
