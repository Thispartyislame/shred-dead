// HD text for the HUD canvas: the embedded Anton display font (fontdata.js), registered with document.fonts so the
// canvas and the DOM menus can both use it. SD.ui.font.draw(ctx, text, x, y, opts) with sizes in 1280x720 pixels.
// opts: { size (px, default 24), align 'left'|'center'|'right', color, shadow (colour|false), glow (colour), alpha,
//         baseline 'top' (default) | 'middle' | 'alphabetic', track (letter spacing px) }
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  var FAMILY = (U.FONT_DATA && U.FONT_DATA.family) || 'SD Anton';
  var STACK = '"' + FAMILY + '", "Arial Narrow", Impact, "Helvetica Neue", Arial, sans-serif';
  var F = U.font = { family: FAMILY, stack: STACK, loaded: false };

  // Register the embedded font; resolves when it can be used (or right away when there is none).
  F.ready = (function () {
    try {
      var d = U.FONT_DATA;
      if (!d || !d.base64 || typeof FontFace === 'undefined' || !document.fonts) return Promise.resolve(false);
      var bin = atob(d.base64), buf = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      var ff = new FontFace(FAMILY, buf.buffer, { weight: '400', style: 'normal' });
      document.fonts.add(ff);
      return ff.load().then(function () { F.loaded = true; return true; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  })();

  function css(size) { return Math.round(size || 24) + 'px ' + STACK; }
  F.css = css;
  var mctx = null;
  function measureCtx() { if (!mctx) mctx = document.createElement('canvas').getContext('2d'); return mctx; }
  F.width = function (text, size, track) {
    var g = measureCtx(); g.font = css(size);
    var s = String(text);
    return g.measureText(s).width + (track || 0) * Math.max(0, s.length - 1);
  };
  F.draw = function (g, text, x, y, o) {
    o = o || {};
    var s = String(text), size = o.size || 24;
    g.save();
    g.font = css(size);
    g.textBaseline = o.baseline || 'top';
    g.textAlign = o.align || 'left';
    if (o.track && 'letterSpacing' in g) { g.letterSpacing = o.track + 'px'; }
    if (o.alpha != null) g.globalAlpha *= o.alpha;
    if (o.shadow !== false) {                 // soft drop shadow for readability over any background
      g.shadowColor = o.shadow || 'rgba(0,0,0,0.85)'; g.shadowBlur = Math.max(2, size * 0.12); g.shadowOffsetY = Math.max(1, size * 0.05);
    }
    if (o.stroke) { g.lineJoin = 'round'; g.lineWidth = o.stroke; g.strokeStyle = o.strokeColor || 'rgba(0,0,0,0.9)'; g.strokeText(s, x, y); }
    g.fillStyle = o.color || '#fff';
    g.fillText(s, x, y);
    if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = size * 0.5; g.shadowOffsetY = 0; g.globalAlpha *= 0.7; g.fillText(s, x, y); }
    g.restore();
  };
  // Greedy word wrap to at most `n` characters per line (text is short HUD copy).
  F.wrap = function (text, n) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      if (!w) return;
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= n) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };
})(SD.ui);
