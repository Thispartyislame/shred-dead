// Shred Dead core: namespace, seeded RNG, fixed-tick loop and debug hooks.
// Placeholder from setup; dev-engine owns and replaces this.
var SD = window.SD || {};
SD.TICK_MS = 1000 / 60;
SD.test = /[?&]test=1/.test(location.search);
SD._seed = 1;
SD.rand = function () { // mulberry32
  var t = (SD._seed += 0x6D2B79F5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
SD.ticks = 0;
SD.update = function () { SD.ticks++; };
SD.debug = {
  seed: function (n) { SD._seed = n >>> 0; },
  step: function (ms) { var n = Math.round(ms / SD.TICK_MS); for (var i = 0; i < n; i++) SD.update(); return SD.ticks; },
  state: function () { return { ticks: SD.ticks }; },
  shot: function () { return document.getElementById('view').toDataURL('image/png'); }
};
