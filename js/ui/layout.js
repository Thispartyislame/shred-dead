// Window layout for #view and #hud (both are 640x360 logical, stacked). Integer upscaling keeps chunky pixels
// even: use the largest whole factor (in device pixels) when it fills at least 85% of what fit-to-window
// would give, centred and letterboxed; otherwise (e.g. 1024x768, where 1x would leave a tiny picture) fit to the
// window with nearest-neighbour scaling.
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var L = U.layout = { scale: 1, integer: false, MIN_FILL: 0.85 };
  L.compute = function (winW, winH, dpr) {
    dpr = dpr || 1;
    var fit = Math.min(winW * dpr / 640, winH * dpr / 360);
    var k = Math.floor(fit + 1e-6);
    var integer = k >= 1 && k / fit >= L.MIN_FILL;
    var s = integer ? k : fit;                       // device pixels per logical pixel
    var w = 640 * s / dpr, h = 360 * s / dpr;
    return { integer: integer, scale: s, w: w, h: h, x: Math.round((winW - w) / 2), y: Math.round((winH - h) / 2) };
  };
  L.apply = function () {
    var r = L.compute(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    L.scale = r.scale; L.integer = r.integer; L.rect = r;
    ['view', 'hud'].forEach(function (id) {
      var c = document.getElementById(id); if (!c) return;
      var st = c.style;
      st.objectFit = 'fill';
      st.left = r.x + 'px'; st.top = r.y + 'px'; st.width = r.w + 'px'; st.height = r.h + 'px';
    });
  };
  L.init = function () { L.apply(); window.addEventListener('resize', L.apply); };
})(SD.ui);
