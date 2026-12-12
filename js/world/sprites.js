// Sprite definitions (contract C6): SD.SPRITES[name] = { size:[w,h], scale, angles, anims:{name:{frames,fps,loop}}, fullbright? }
// Art lives in art/sprites/<name>/<anim>_<angle>_<frame>.png (+ optional _n.png normal map) and is packed into
// SD.ASSETS.sprites (pages + normal + roughness pages) by tools/pack-assets.js. Characters (136 px per unit) and props
// (128 px per unit) are rendered from art/blender/<name>.blend by blender/render.py; pickups and fx are still the
// build-1 pixel art (tools/gen-art.js, 64 px per unit). Animation timing keeps the build-1 durations with more frames.
// 8-angle sprites (same rule as the engine's E.angleIndex): angle 0 faces the viewer, angle 2 faces screen-left (you see
// its left side), angle 4 shows the back; 1 and 3 are the 3/4 views in between; 5-7 are mirrors of 3-1. Feet are at the bottom centre of the frame.
// Packed frames may be smaller than the drawn PNG: the packer trims empty space from the top and both sides equally,
// so the bottom centre (the feet) stays put and the engine places every frame the same way.
// The frame counts and sizes below are defaults: if the packed art has more (or fewer) frames for an anim, or a
// different frame size, the packed art wins (see sync() at the bottom). So Steve can add walk_0_4.png ... and the
// anim simply gets longer, and a new anim (e.g. taunt_0_0.png) appears with 8 fps, no loop.
(function () {
  var SD = window.SD;
  function A(frames, fps, loop) { return { frames: frames, fps: fps, loop: !!loop }; }
  // same durations as build 1 (idle 1 s, walk 0.5 s, attack 0.375 s, pain 0.25 s, death 0.7 s), more frames
  function enemy() { return { idle: A(6, 6, true), walk: A(8, 16, true), attack: A(6, 16, false), pain: A(3, 12, false), death: A(10, 14, false) }; }
  function one(frames, fps, loop) { return { idle: A(frames || 1, fps || 1, loop !== false) }; }
  var C = 1 / 136, PR = 1 / 128, U = 1 / 64; // characters 136 px per unit (fits the PC memory budget), props 128
  SD.SPRITES = {
    // enemies (8 angles)
    shredder: { size: [196, 250], scale: C, angles: 8, anims: enemy() },
    grunge: { size: [196, 250], scale: C, angles: 8, anims: enemy() },
    blues: { size: [196, 250], scale: C, angles: 8, anims: enemy() },
    windmill: { size: [240, 250], scale: C, angles: 8, anims: enemy() },
    lefty: { size: [340, 360], scale: C, angles: 8, anims: { idle: A(6, 9, true), walk: A(8, 14, true), attack: A(8, 16, false), pain: A(3, 12, false), death: A(12, 12, false) } },
    // band (8 angles); drummer play: 8 frames over 4 eighth notes at 140 bpm -> 140/60*8 = 18.67 fps
    drummer: { size: [176, 200], scale: C, angles: 8, anims: { play: A(8, 18.67, true) } },
    bassist: { size: [200, 210], scale: C, angles: 8, anims: { play: A(8, 9.33, true), hide: A(4, 16, true) } },
    // pickups: rendered in Blender at 128 px per unit like the props
    nachos: { size: [32, 24], scale: PR, angles: 1, anims: one() },
    energy_drink: { size: [16, 28], scale: PR, angles: 1, anims: one() },
    picks: { size: [24, 20], scale: PR, angles: 1, anims: one() },
    leather_jacket: { size: [36, 32], scale: PR, angles: 1, anims: one() },
    key_pass: { size: [20, 30], scale: PR, angles: 1, anims: one(2, 3) },
    power_encore: { size: [32, 32], scale: PR, angles: 1, anims: one(4, 8), fullbright: true },
    weapon_twang_gun: { size: [52, 24], scale: PR, angles: 1, anims: one() },
    weapon_low_end: { size: [64, 26], scale: PR, angles: 1, anims: one() },
    // props: 128 px per unit, rendered in Blender (art/blender/<name>.blend); sizes are measured from the art
    amp_stack: { size: [48, 96], scale: PR, angles: 1, anims: one() },
    drum_kit: { size: [112, 88], scale: PR, angles: 1, anims: one() },
    mic_stand: { size: [32, 76], scale: PR, angles: 1, anims: one() },
    bar_stool: { size: [32, 40], scale: PR, angles: 1, anims: one() },
    table: { size: [56, 48], scale: PR, angles: 1, anims: one() },
    disco_ball: { size: [32, 40], scale: PR, angles: 1, anims: one(4, 6), fullbright: true },
    toilet: { size: [32, 48], scale: PR, angles: 1, anims: one() },
    neon_sign: { size: [64, 40], scale: PR, angles: 1, anims: one(2, 1.5), fullbright: true },
    speaker: { size: [40, 56], scale: PR, angles: 1, anims: one() },
    van: { size: [256, 160], scale: PR, angles: 1, anims: one() },
    crate: { size: [40, 40], scale: PR, angles: 1, anims: one() },
    trash_can: { size: [36, 44], scale: PR, angles: 1, anims: one() },
    coat_rack: { size: [40, 80], scale: PR, angles: 1, anims: one() },
    mixing_desk: { size: [72, 64], scale: PR, angles: 1, anims: one() },
    // projectiles (looping) and effects (play once), rendered in Blender at 128 px per unit (blender/models/fx.py); centered: drawn centred on their position (engine rule for
    // projectile/fx entities), so the packer must not crop their frames (it crops the others from the top and sides)
    bolt_chord: { size: [48, 48], scale: PR, angles: 1, anims: one(3, 15), fullbright: true, centered: true },
    note_pellet: { size: [24, 28], scale: PR, angles: 1, anims: one(2, 10), fullbright: true, centered: true },
    bass_wave: { size: [96, 64], scale: PR, angles: 1, anims: one(3, 12), fullbright: true, centered: true },
    enemy_arpeggio: { size: [28, 28], scale: PR, angles: 1, anims: one(2, 12), fullbright: true, centered: true },
    enemy_bent_note: { size: [32, 36], scale: PR, angles: 1, anims: one(2, 6), fullbright: true, centered: true },
    enemy_flame: { size: [48, 64], scale: PR, angles: 1, anims: one(3, 12), fullbright: true, centered: true },
    fx_puff: { size: [48, 48], scale: PR, angles: 1, anims: one(4, 12, false), centered: true },
    fx_spark: { size: [32, 32], scale: PR, angles: 1, anims: one(3, 20, false), fullbright: true, centered: true },
    fx_picks: { size: [64, 64], scale: PR, angles: 1, anims: one(4, 10, false), fullbright: true, centered: true },
    fx_glitter: { size: [64, 64], scale: PR, angles: 1, anims: one(4, 10, false), fullbright: true, centered: true },
    fx_hairspray: { size: [64, 64], scale: PR, angles: 1, anims: one(4, 10, false), centered: true }
  };

  // Let the packed art decide frame counts, sizes and extra anims (hand-drawn art may differ from the placeholders).
  SD.SPRITES.sync = function () {
    var regions = (SD.ASSETS && SD.ASSETS.sprites && SD.ASSETS.sprites.regions) || {};
    var found = {}; // name -> anim -> frame count (angle 0, contiguous from 0)
    Object.keys(regions).forEach(function (k) {
      var m = /^([a-z0-9_]+)\/([a-z0-9_]+)_0_(\d+)$/.exec(k); if (!m) return;
      ((found[m[1]] = found[m[1]] || {})[m[2]] = true);
    });
    Object.keys(found).forEach(function (name) {
      var def = SD.SPRITES[name];
      if (!def) { // a whole new sprite: 1 angle unless angle 1 exists
        def = SD.SPRITES[name] = { size: [64, 64], scale: 1 / 64, angles: regions[name + '/' + Object.keys(found[name])[0] + '_1_0'] ? 8 : 1, anims: {} };
      }
      Object.keys(found[name]).forEach(function (anim) {
        // frames every drawn angle has (0-4 for 8-angle sprites; tools/pack-assets.js warns when angles disagree)
        var n = Infinity, angs = def.angles === 8 ? 5 : 1;
        for (var g = 0; g < angs; g++) {
          var c = 0; while (regions[name + '/' + anim + '_' + g + '_' + c]) c++;
          if (c || g === 0) n = Math.min(n, c);
        }
        if (!n || n === Infinity) return;
        if (!def.anims[anim]) def.anims[anim] = { frames: n, fps: 8, loop: false };
        else def.anims[anim].frames = n;
      });
      // size = the largest packed frame (the packer crops empty borders per frame, keeping the feet at bottom centre)
      var mw = 0, mh = 0, pre = name + '/';
      Object.keys(regions).forEach(function (k) { if (k.lastIndexOf(pre, 0) === 0) { mw = Math.max(mw, regions[k].w); mh = Math.max(mh, regions[k].h); } });
      if (mw) def.size = [mw, mh];
    });
  };
  Object.defineProperty(SD.SPRITES, 'sync', { enumerable: false });
  SD.SPRITES.sync();
})();
