// Window layout for #view and #hud (stacked, 16:9). HD from build 2: the picture is scaled smoothly to the largest
// 16:9 rectangle that fits the window, centred and letterboxed (no integer steps, no pixelated scaling). The HUD
// canvas backing store follows the displayed size (device pixels) so its text and shapes stay sharp.
// On phones (mobile.html) the same rectangle sits inside the notch-safe area.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var L = U.layout = { scale: 1, ASPECT: 16 / 9 };
  // safe: {l,t,r,b} insets in CSS px (env(safe-area-inset-*)), only applied on touch devices
  L.compute = function (winW, winH, dpr, safe) {
    safe = safe || { l: 0, t: 0, r: 0, b: 0 };
    var aw = Math.max(1, winW - safe.l - safe.r), ah = Math.max(1, winH - safe.t - safe.b);
    var w = Math.min(aw, ah * L.ASPECT), h = w / L.ASPECT;
    return { scale: w * (dpr || 1) / 1280, w: w, h: h, x: Math.round(safe.l + (aw - w) / 2), y: Math.round(safe.t + (ah - h) / 2), dpr: dpr || 1 };
  };
  var probe = null;
  function safeInsets() {
    if (!(SD.device && SD.device.touch)) return null;
    if (!probe) {
      probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;left:0;top:0;' +
        'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
      document.body.appendChild(probe);
    }
    var cs = getComputedStyle(probe);
    return { l: parseFloat(cs.paddingLeft) || 0, t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0 };
  }
  L.apply = function () {
    var r = L.compute(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, safeInsets());
    L.scale = r.scale; L.rect = r;
    ['view', 'hud'].forEach(function (id) {
      var c = document.getElementById(id); if (!c) return;
      var st = c.style;
      st.objectFit = 'fill';
      st.left = r.x + 'px'; st.top = r.y + 'px'; st.width = r.w + 'px'; st.height = r.h + 'px';
    });
    var ui = document.getElementById('ui');
    if (ui) { ui.style.setProperty('--gw', r.w + 'px'); ui.style.setProperty('--gh', r.h + 'px'); }
    if (U.hud && U.hud.resize) U.hud.resize(r.w, r.h, r.dpr);
  };
  // Map a client (CSS px) point to 1280x720 HUD reference coordinates (touch controls).
  L.toRef = function (cx, cy) {
    var r = L.rect || L.compute(window.innerWidth, window.innerHeight, 1);
    return { x: (cx - r.x) * 1280 / r.w, y: (cy - r.y) * 720 / r.h };
  };
  L.init = function () { L.apply(); window.addEventListener('resize', L.apply); window.addEventListener('orientationchange', L.apply); };
})(SD.ui);
