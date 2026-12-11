// Chunky 5x7 bitmap font for the HUD (drawn in code; no font files). SD.ui.font.draw(ctx, text, x, y, opts).
var SD = window.SD || {};
SD.ui = SD.ui || {};
(function (U) {
  // Each glyph: 7 rows, 5 bits per row (bit 4 = leftmost pixel).
  var G = {
    A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14], D: [30,17,17,17,17,17,30],
    E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16], G: [14,17,16,23,17,17,15], H: [17,17,17,31,17,17,17],
    I: [14,4,4,4,4,4,14], J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31],
    M: [17,27,21,21,17,17,17], N: [17,17,25,21,19,17,17], O: [14,17,17,17,17,17,14], P: [30,17,17,30,16,16,16],
    Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4],
    U: [17,17,17,17,17,17,14], V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,21,10], X: [17,17,10,4,10,17,17],
    Y: [17,17,10,4,4,4,4], Z: [31,1,2,4,8,16,31],
    '0': [14,17,19,21,25,17,14], '1': [4,12,4,4,4,4,14], '2': [14,17,1,2,4,8,31], '3': [31,2,4,2,1,17,14],
    '4': [2,6,10,18,31,2,2], '5': [31,16,30,1,1,17,14], '6': [6,8,16,30,17,17,14], '7': [31,1,2,4,8,8,8],
    '8': [14,17,17,14,17,17,14], '9': [14,17,17,15,1,2,12],
    '.': [0,0,0,0,0,12,12], ',': [0,0,0,0,12,4,8], '!': [4,4,4,4,4,0,4], '?': [14,17,1,2,4,0,4],
    ':': [0,12,12,0,12,12,0], '-': [0,0,0,31,0,0,0], '+': [0,4,4,31,4,4,0], '/': [1,1,2,4,8,16,16],
    '%': [24,25,2,4,8,19,3], "'": [4,4,8,0,0,0,0], '"': [10,10,0,0,0,0,0], '(': [2,4,8,8,8,4,2],
    ')': [8,4,2,2,2,4,8], '#': [10,10,31,10,31,10,10], '>': [8,4,2,1,2,4,8], '<': [2,4,8,16,8,4,2],
    '=': [0,0,31,0,31,0,0], '_': [0,0,0,0,0,0,31], '*': [0,4,21,14,21,4,0], ' ': [0,0,0,0,0,0,0]
  };
  var cache = {}, cacheN = 0;
  function render(text, color, scale) { // -> canvas with the text in one colour
    var key = text + '|' + color + '|' + scale;
    if (cache[key]) return cache[key];
    if (cacheN > 400) { cache = {}; cacheN = 0; }
    var w = Math.max(1, width(text, scale)), h = 7 * scale;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.fillStyle = color;
    for (var i = 0; i < text.length; i++) {
      var gl = G[text.charAt(i)] || G['?'];
      for (var r = 0; r < 7; r++) for (var b = 0; b < 5; b++) if (gl[r] & (16 >> b)) g.fillRect((i * 6 + b) * scale, r * scale, scale, scale);
    }
    cacheN++;
    return (cache[key] = c);
  }
  function width(text, scale) { return text.length ? (String(text).length * 6 - 1) * (scale || 1) : 0; }
  // opts: { color, scale, align: left|center|right, shadow: colour|false }
  function draw(ctx, text, x, y, o) {
    o = o || {};
    text = clean(text);
    var s = o.scale || 1, w = width(text, s);
    if (o.align === 'center') x -= Math.floor(w / 2); else if (o.align === 'right') x -= w;
    x = Math.round(x); y = Math.round(y);
    if (o.shadow !== false) ctx.drawImage(render(text, o.shadow || '#000', s), x + Math.max(1, s >> 1), y + Math.max(1, s >> 1));
    ctx.drawImage(render(text, o.color || '#fff', s), x, y);
    return w;
  }
  // Upper-case and map typographic characters the font lacks (em dash, curly quotes, ellipsis) to ASCII.
  function clean(text) {
    return String(text == null ? '' : text).toUpperCase()
      .replace(/[\u2012-\u2015]/g, '-').replace(/[\u2018\u2019\u201b`]/g, "'").replace(/[\u201c\u201d]/g, '"')
      .replace(/\u2026/g, '...').replace(/\u00a0/g, ' ');
  }
  // Word wrap to lines of at most n chars.
  function wrap(text, n) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) { if ((cur + ' ' + w).trim().length > n && cur) { lines.push(cur); cur = w; } else cur = (cur ? cur + ' ' : '') + w; });
    if (cur) lines.push(cur);
    return lines;
  }
  U.font = { clean: clean, draw: draw, width: width, wrap: wrap, GLYPHS: G };
})(SD.ui);
