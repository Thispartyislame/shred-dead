// Level 1: "The Gig" at The Sticky Floor nightclub (contract C3). Owner: dev-world.
// Map (north is up, 1 char = 1 cell): green room top-left, backstage hall and gear storage top-middle, loading dock
// and the tour van top-right (roll-up door needs the Backstage Pass). The stage faces south over the dance floor
// (disco ball), the bar runs down the east side (secret behind the mirror), the back alley is outside the bar's back
// door, bathrooms on the west (secret crawlspace behind a stall), lobby, coat check and front doors at the bottom,
// sound booth at the back of the room. Third secret: the lighting-rig tower at the front-left of the stage (lift).
// Check it with: node tools/check-level.js gig     Map picture: node tools/render-map.js gig
(function () {
  var SD = window.SD; SD.LEVELS = SD.LEVELS || {};
  var PI = Math.PI;
  function wall(tex) { return { solid: true, wall: tex }; }
  function door(tex, floor, ch, key) { var d = { door: key ? { key: key, speed: 1.2 } : { speed: 2 }, wall: tex, floor: floor, ceil: 'ceiling_black', fh: 0, ch: ch || 2 }; return d; }
  SD.LEVELS.gig = {
    id: 'gig', name: 'The Gig',
    song: { bpm: 140, key: 'E', mode: 'minor', chords: ['Em', 'C', 'G', 'D'] },
    fog: { color: [0.07, 0.03, 0.11], density: 0.05 },
    ambient: [0.16, 0.12, 0.2],
    legend: {
      // walls
      '#': wall('brick_black'), 'P': wall('poster_wall'), 'N': wall('neon_beer'), 'G': wall('neon_guitar'),
      'C': wall('curtain_red'), 'A': wall('amp_grille'), 'M': wall('bar_mirror'), 'T': wall('tile_bathroom'),
      'S': wall('stall_metal'), 'B': wall('alley_brick'), 'K': wall('cinder_block'), 'F': wall('front_doors'),
      'W': wall('green_room_wall'), 'O': wall('acoustic_foam'),
      // doors
      'd': door('metal_door', 'concrete', 2), 'w': door('wood_door', 'carpet_sticky', 2), 's': door('stall_metal', 'floor_bathroom', 2),
      'L': door('dock_door', 'concrete', 3, 'pass'),
      '$': { door: { speed: 1 }, wall: 'bar_mirror', floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 2.25 },   // secret: behind the bar mirror
      '%': { door: { speed: 1 }, wall: 'tile_bathroom', floor: 'floor_bathroom', ceil: 'ceiling_tiles', fh: 0, ch: 2 }, // secret: back of a stall
      // club floor
      '.': { floor: 'carpet_sticky', ceil: 'ceiling_black', fh: 0, ch: 3 },
      ',': { floor: 'checker_floor', ceil: 'ceiling_black', fh: 0, ch: 3 },
      '-': { floor: 'stage_boards', ceil: 'ceiling_black', fh: 0.25, ch: 3, side: 'stage_skirt', stage: true },
      '_': { floor: 'stage_boards', ceil: 'ceiling_black', fh: 0.5, ch: 4.5, side: 'stage_skirt', stage: true },
      '=': { floor: 'stage_boards', ceil: 'ceiling_black', fh: 0.875, ch: 4.5, side: 'stage_skirt', stage: true },
      'l': { floor: 'lift_plate', ceil: 'ceiling_black', fh: 0.5, ch: 4.5, side: 'truss', stage: true, lift: { low: 0.5, high: 2.25, speed: 1.5 } },
      'r': { floor: 'lift_plate', ceil: 'ceiling_black', fh: 2.25, ch: 4.5, side: 'truss', secret: true },
      'c': { floor: 'bar_top', ceil: 'ceiling_black', fh: 0.625, ch: 3, side: 'bar_wood' },
      'b': { floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 3 },
      'm': { floor: 'concrete', ceil: 'ceiling_tiles', fh: 0, ch: 2.25, secret: true },
      'o': { floor: 'carpet_sticky', ceil: 'acoustic_foam', fh: 0.375, ch: 2.25, side: 'acoustic_foam' },
      'x': { floor: 'carpet_sticky', ceil: 'acoustic_foam', fh: 0.375, ch: 2.25, side: 'acoustic_foam', glass: true, wall: 'glass_window' },
      'y': { floor: 'carpet_sticky', ceil: 'ceiling_tiles', fh: 0, ch: 2.5 },
      'q': { floor: 'carpet_sticky', ceil: 'ceiling_tiles', fh: 0, ch: 2.25 },
      'e': { floor: 'bar_top', ceil: 'ceiling_tiles', fh: 0.625, ch: 2.25, side: 'bar_wood' },
      // back of house
      't': { floor: 'floor_bathroom', ceil: 'ceiling_tiles', fh: 0, ch: 2 },
      'u': { floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 1.25, secret: true },
      'g': { floor: 'carpet_sticky', ceil: 'ceiling_tiles', fh: 0, ch: 2.25 },
      'h': { floor: 'concrete', ceil: 'ceiling_tiles', fh: 0, ch: 2.5 },
      'j': { floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 2.25 },
      'k': { floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 3.5 },
      'a': { floor: 'asphalt', ceil: 'sky_night', fh: 0, ch: 6, sky: true, light: [0.1, 0.09, 0.16] },
      'v': { floor: 'asphalt', ceil: 'sky_night', fh: 0, ch: 6, sky: true, light: [0.1, 0.09, 0.16] }
    },
    rows: [
    'WWWWWWWWWWWWKKKKKKKKKK#########BBBBBBBBBBBBBBBBB',
    'WggggggggggWKKKKKKKKKK#########vvvvvvvvvvvvvvvvB',
    'WggggggggggWKjjjjjjjjK#########vvvvvvvvvvvvvvvvB',
    'WggggggggggWKjjjjjjjjK#########vvvvvvvvvvvvvvvvB',
    'WggggggggggWKjjjjjjjjK########KKKKKKKKLLKKKKKKKK',
    'WggggggggggWKKKKdKKKKK########KkkkkkkkkkkkkkkkkK',
    'WggggggggggWhhhhhhhhhhhhhhhhhhKkkkkkkkkkkkkkkkkK',
    'WggggggggggwhhhhhhhhhhhhhhhhhhdkkkkkkkkkkkkkkkkK',
    'WWWWWWWWWWWWhhhhhhhhhhhhhhhhhhKkkkkkkkkkkkkkkkkK',
    'TTTTTTTTTTTC--CCCCCCCCCCCCCCCCCCCC--CKKKKKBBdBBB',
    'TTTTTTTTTTTP__AA_____======_____AA__P#####BaaaaB',
    'TTTTTTTTTTTP_________======_________P#####BaaaaB',
    'TTTTTTTTTTTP_________======_________P#####BaaaaB',
    'TTTuuuuuuTTP________________________P#####BaaaaB',
    'TTTuuuuuuTTPl_______________________P#####BaaaaB',
    'TTTuuuuuuTTPrr______________________P#####BaaaaB',
    'TTTTT%TTTTTPrr______________________P##M##BaaaaB',
    'TtStStSTTTTP..........----........--bbbM##BaaaaB',
    'TsSsSsSTtttG........................bbbM##BaaaaB',
    'TttttttTtttP....,,,,,,,,,,,,,,,,....cbbN##BaaaaB',
    'TttttttttttP....,,,,,,,,,,,,,,,,....cbbM##BaaaaB',
    'TttttttTtttN....,,,,,,,,,,,,,,,,....cbbM##BaaaaB',
    'TttttttTtttP....,,,,,,,,,,,,,,,,....cbbM##BaaaaB',
    'TttttttTtttP....,,,,,,,,,,,,,,,,....cbbMmmBaaaaB',
    'TTTTTTTTtttw....,,,,,,,,,,,,,,,,....cbb$mmBaaaaB',
    'TttttttTtttP....,,,,,,,,,,,,,,,,....cbbMmmBaaaaB',
    'TttttttTtttP....,,,,,,,,,,,,,,,,....cbbM##BaaaaB',
    'TttttttTtttN....,,,,,,,,,,,,,,,,....cbbM##BaaaaB',
    'TttttttttttP....,,,,,,,,,,,,,,,,....cbbN##BaaaaB',
    'TttttttTtttP.........OxxxxO.........bbbM##BaaaaB',
    'TsSsSsSTtttG.........OooooO.........bbbdbbbaaaaB',
    'TtStStSTTTTP.........oooooO.........bbbM##BaaaaB',
    'TTTTTTTTTTT####yyyy#P######P#yyyyP#####M##BBBBBB',
    '#########qqqqq#yyyyyyyyyyyyyyyyyy###############',
    '#########qqqqqeyyyyyyyyyyyyyyyyyy###############',
    '#########qqqqqeyyyyyyyyyyyyyyyyyy###############',
    '#########qqqqqeyyyyyyyyyyyyyyyyyy###############',
    '#########qqqqqyyyyyyyyyyyyyyyyyyy###############',
    '#####################FFFFFF#####################',
    '################################################',
    ],
    lights: [
      // stage wash: three coloured cans pulsing with the drummer, plus warm footlights
      { x: 16.5, y: 12.5, z: 3.6, color: [1, 0.2, 0.8], radius: 7, intensity: 1.4, mode: 'beat', beatSync: true },
      { x: 23.5, y: 12, z: 3.8, color: [1, 0.7, 0.2], radius: 7, intensity: 1.4, mode: 'beat', beatSync: true },
      { x: 30.5, y: 12.5, z: 3.6, color: [0.2, 0.6, 1], radius: 7, intensity: 1.4, mode: 'beat', beatSync: true },
      { x: 23.5, y: 16.3, z: 0.8, color: [1, 0.85, 0.6], radius: 5, intensity: 0.8, mode: 'steady' },
      // the disco ball throws moving spots over the dance floor; coloured floor wash
      { x: 23.5, y: 23.5, z: 2.3, color: [1, 1, 1], radius: 10, intensity: 1.2, mode: 'disco' },
      { x: 18, y: 26, z: 0.6, color: [0.9, 0.2, 0.9], radius: 6, intensity: 0.6, mode: 'pulse' },
      { x: 29, y: 21, z: 0.6, color: [0.2, 0.8, 1], radius: 6, intensity: 0.6, mode: 'pulse' },
      { x: 14, y: 30, z: 2.6, color: [0.6, 0.4, 0.7], radius: 6, intensity: 0.5, mode: 'steady' },
      // neon on the hall's west wall (guitars cyan, beer pink)
      { x: 12.1, y: 18.5, z: 1.6, color: [0.2, 0.9, 1], radius: 4, intensity: 0.9, mode: 'steady' },
      { x: 12.1, y: 30.5, z: 1.6, color: [0.2, 0.9, 1], radius: 4, intensity: 0.9, mode: 'flicker' },
      { x: 12.1, y: 21.5, z: 1.6, color: [1, 0.3, 0.7], radius: 4, intensity: 0.9, mode: 'steady' },
      { x: 12.1, y: 27.5, z: 1.6, color: [1, 0.3, 0.7], radius: 4, intensity: 0.9, mode: 'steady' },
      // bar: neon beer signs (pink steady, blue flickering) and a warm back-bar glow
      { x: 38.4, y: 19.5, z: 1.6, color: [1, 0.3, 0.7], radius: 5, intensity: 1, mode: 'steady' },
      { x: 38.4, y: 28.5, z: 1.6, color: [0.3, 0.6, 1], radius: 5, intensity: 1, mode: 'flicker' },
      { x: 37.5, y: 24, z: 2.5, color: [1, 0.75, 0.4], radius: 5, intensity: 0.8, mode: 'steady' },
      // lobby, coat check, sound booth
      { x: 24, y: 33.3, z: 1.5, color: [1, 0.2, 0.3], radius: 4, intensity: 0.9, mode: 'flicker' },
      { x: 23.5, y: 37.6, z: 1, color: [1, 0.8, 0.4], radius: 4, intensity: 0.6, mode: 'steady' },
      { x: 11, y: 35, z: 2, color: [1, 0.85, 0.5], radius: 4, intensity: 0.7, mode: 'steady' },
      { x: 23.5, y: 31, z: 1.8, color: [0.3, 1, 0.4], radius: 3, intensity: 0.7, mode: 'pulse' },
      // bathrooms: sickly flickering tubes
      { x: 3.5, y: 20.5, z: 1.8, color: [0.7, 1, 0.8], radius: 5, intensity: 0.9, mode: 'flicker' },
      { x: 3.5, y: 28, z: 1.8, color: [0.8, 1, 0.7], radius: 5, intensity: 0.8, mode: 'flicker' },
      { x: 9.5, y: 24, z: 1.8, color: [0.7, 0.9, 0.8], radius: 3, intensity: 0.5, mode: 'flicker' },
      // backstage: green room lamp + lava lamp, storage, hall
      { x: 5, y: 4, z: 1.8, color: [1, 0.7, 0.4], radius: 6, intensity: 0.9, mode: 'steady' },
      { x: 9.5, y: 1.8, z: 1, color: [1, 0.3, 0.6], radius: 3, intensity: 0.6, mode: 'pulse' },
      { x: 17, y: 3, z: 2, color: [0.8, 0.8, 0.7], radius: 4, intensity: 0.5, mode: 'flicker' },
      { x: 16, y: 7, z: 2.3, color: [0.9, 0.9, 0.8], radius: 4, intensity: 0.6, mode: 'steady' },
      { x: 25, y: 7, z: 2.3, color: [0.9, 0.9, 0.8], radius: 4, intensity: 0.6, mode: 'steady' },
      // loading dock: cold work lights, red warning light at the locked roll-up door
      { x: 35, y: 6.5, z: 3.2, color: [0.7, 0.8, 1], radius: 6, intensity: 0.8, mode: 'steady' },
      { x: 43, y: 6.5, z: 3.2, color: [0.7, 0.8, 1], radius: 6, intensity: 0.8, mode: 'steady' },
      { x: 38.5, y: 5.2, z: 2.5, color: [1, 0.1, 0.1], radius: 3, intensity: 0.9, mode: 'pulse' },
      // outside: street lights by the van, dim sodium alley
      { x: 34, y: 2, z: 3, color: [1, 0.7, 0.3], radius: 7, intensity: 0.9, mode: 'steady' },
      { x: 43, y: 2, z: 3, color: [1, 0.7, 0.3], radius: 7, intensity: 0.9, mode: 'steady' },
      { x: 43.3, y: 13, z: 2.8, color: [1, 0.6, 0.25], radius: 6, intensity: 1, mode: 'steady' },
      { x: 46.6, y: 20, z: 2.8, color: [1, 0.6, 0.25], radius: 6, intensity: 0.9, mode: 'steady' },
      { x: 43.3, y: 26, z: 2.8, color: [1, 0.6, 0.25], radius: 6, intensity: 0.9, mode: 'flicker' },
      { x: 43.4, y: 30, z: 2.2, color: [0.9, 0.9, 0.6], radius: 4, intensity: 0.9, mode: 'flicker' },
      { x: 46.5, y: 30.5, z: 0.6, color: [0.3, 1, 0.4], radius: 3, intensity: 0.6, mode: 'steady' },
      // secrets glow
      { x: 40.8, y: 24, z: 1.8, color: [1, 0.85, 0.2], radius: 3, intensity: 0.8, mode: 'pulse' },
      { x: 5.5, y: 14, z: 1, color: [1, 0.5, 0.1], radius: 3, intensity: 0.8, mode: 'pulse' },
      { x: 12.8, y: 15.8, z: 3.2, color: [1, 0.85, 0.3], radius: 3, intensity: 1, mode: 'pulse' }
    ],
    things: [
      { type: 'player_start', x: 23.5, y: 15.3, angle: PI / 2 },
      { type: 'marker', id: 'boss_spot', x: 23.5, y: 13.8, angle: PI / 2 },
      // the band
      { type: 'drummer', id: 'drummer', x: 23.5, y: 10.8, angle: PI / 2 },
      { type: 'drum_kit', x: 23.5, y: 11.8 },
      { type: 'bassist', id: 'bassist', x: 31.1, y: 11.3, angle: PI / 2 },
      { type: 'amp_stack', x: 16.6, y: 10.6 }, { type: 'amp_stack', x: 29.8, y: 10.6 },
      { type: 'mic_stand', x: 24.4, y: 16.5 }, { type: 'mic_stand', x: 19.5, y: 15.8 }, { type: 'mic_stand', x: 27.5, y: 15.8 },
      { type: 'speaker', x: 17.5, y: 16.5 }, { type: 'speaker', x: 29.5, y: 16.5 },
      { type: 'speaker', x: 12.6, y: 17.6 }, { type: 'speaker', x: 34.4, y: 19 },
      // room
      { type: 'disco_ball', x: 23.5, y: 23.5, props: { z: 2.35 } },
      { type: 'table', x: 13.5, y: 20.5 }, { type: 'table', x: 13.5, y: 25.5 }, { type: 'table', x: 13.5, y: 29.5 },
      { type: 'bar_stool', x: 35.4, y: 20.5 }, { type: 'bar_stool', x: 35.4, y: 22.5 }, { type: 'bar_stool', x: 35.4, y: 24.5 }, { type: 'bar_stool', x: 35.4, y: 26.5 },
      { type: 'neon_sign', x: 38.6, y: 23.5, props: { z: 1.3 } }, { type: 'neon_sign', x: 24, y: 33.3, props: { z: 1.2 } },
      { type: 'toilet', x: 1.5, y: 17.4 }, { type: 'toilet', x: 3.5, y: 17.4 },
      { type: 'toilet', x: 1.5, y: 31.6 }, { type: 'toilet', x: 3.5, y: 31.6 }, { type: 'toilet', x: 5.5, y: 31.6 },
      { type: 'trash_can', x: 9.5, y: 19 }, { type: 'trash_can', x: 46, y: 12 }, { type: 'trash_can', x: 43.5, y: 20 }, { type: 'trash_can', x: 46, y: 27 },
      { type: 'crate', x: 14.5, y: 2.5 }, { type: 'crate', x: 17.5, y: 2.5 }, { type: 'crate', x: 19.5, y: 3.5 },
      { type: 'crate', x: 32, y: 5.6 }, { type: 'crate', x: 41, y: 5.7 }, { type: 'crate', x: 45.5, y: 8 },
      { type: 'table', x: 3, y: 5 },
      { type: 'van', x: 38.5, y: 1.8, angle: 0 },
      // pickups
      { type: 'picks', x: 19.5, y: 14.5 }, { type: 'picks', x: 27.5, y: 14.5 },
      { type: 'nachos', x: 13.5, y: 22.8 }, { type: 'energy_drink', x: 33.5, y: 22.5 },
      { type: 'picks', x: 18, y: 30.5 }, { type: 'picks', x: 29, y: 30.5 }, { type: 'picks', x: 20, y: 21 }, { type: 'picks', x: 27, y: 26 },
      { type: 'weapon_twang_gun', x: 37.5, y: 21 }, { type: 'energy_drink', x: 37.5, y: 27.5 },
      { type: 'leather_jacket', x: 10.5, y: 35.5 }, { type: 'picks', x: 12, y: 34 },
      { type: 'nachos', x: 9.5, y: 26.5 }, { type: 'picks', x: 3.5, y: 21.5 },
      { type: 'nachos', x: 17, y: 35 }, { type: 'energy_drink', x: 31, y: 35 }, { type: 'energy_drink', x: 23.5, y: 30.8 },
      { type: 'key_pass', x: 5.5, y: 3.5, appear: 'phase:find_pass' },
      { type: 'nachos', x: 2.5, y: 2.5 }, { type: 'energy_drink', x: 9.5, y: 6.5 },
      { type: 'picks', x: 16.5, y: 3.5 }, { type: 'energy_drink', x: 19.5, y: 2.5 }, { type: 'nachos', x: 26, y: 7 },
      { type: 'energy_drink', x: 34, y: 7 }, { type: 'picks', x: 44, y: 5.5 },
      { type: 'weapon_low_end', x: 44.5, y: 18.5 }, { type: 'nachos', x: 45.5, y: 29 }, { type: 'picks', x: 43.5, y: 12 },
      // secrets
      { type: 'leather_jacket', x: 40.5, y: 24, secret: true }, { type: 'energy_drink', x: 41.5, y: 23.5, secret: true }, { type: 'energy_drink', x: 41.5, y: 25.5, secret: true },
      { type: 'nachos', x: 4, y: 14, secret: true }, { type: 'leather_jacket', x: 7.5, y: 14, secret: true }, { type: 'picks', x: 5.5, y: 13.5, secret: true },
      { type: 'power_encore', x: 12.5, y: 15.6, secret: true }, { type: 'picks', x: 13.5, y: 16.4, secret: true }
    ],
    triggers: [{ id: 'exit', x0: 31, y0: 1, x1: 46, y1: 3 }],
    spawners: {
      front: [{ x: 22.5, y: 37.5 }, { x: 25.5, y: 37.5 }, { x: 19.5, y: 36.5 }, { x: 28.5, y: 36.5 }],
      bathroom: [{ x: 3.5, y: 21.5 }, { x: 3.5, y: 26.5 }, { x: 9.5, y: 20.5 }, { x: 9.5, y: 28.5 }],
      dock: [{ x: 40.5, y: 6.5 }, { x: 44.5, y: 6.5 }, { x: 35.5, y: 6.5 }, { x: 42.5, y: 7.5 }]
    },
    waves: [
      { delay: 2, spawns: [{ spawner: 'front', enemy: 'shredder', count: 3, every: 1.2 }] },
      { delay: 3, spawns: [{ spawner: 'front', enemy: 'shredder', count: 3, every: 1.5 }, { spawner: 'bathroom', enemy: 'grunge', count: 2, every: 2 }] },
      { delay: 3, spawns: [{ spawner: 'dock', enemy: 'grunge', count: 3, every: 1.5 }, { spawner: 'front', enemy: 'blues', count: 2, every: 2 }, { spawner: 'bathroom', enemy: 'shredder', count: 2, every: 1.5 }] },
      { delay: 3, spawns: [{ spawner: 'front', enemy: 'windmill', count: 1, every: 1 }, { spawner: 'dock', enemy: 'shredder', count: 3, every: 1.2 }, { spawner: 'bathroom', enemy: 'blues', count: 2, every: 2 }, { spawner: 'front', enemy: 'grunge', count: 2, every: 1.5 }] },
      { delay: 4, spawns: [{ spawner: 'dock', enemy: 'windmill', count: 1, every: 1 }, { spawner: 'front', enemy: 'windmill', count: 1, every: 1 }, { spawner: 'front', enemy: 'shredder', count: 4, every: 1 }, { spawner: 'bathroom', enemy: 'grunge', count: 3, every: 1.5 }, { spawner: 'dock', enemy: 'blues', count: 2, every: 2 }] }
    ],
    flow: [
      { phase: 'intro', start: { say: 'The Sticky Floor. Sold out. Something out there smells like hairspray...' }, next: { time: 4 } },
      { phase: 'waves', start: { say: 'MONSTERS IN THE PIT! Play them off the floor!' }, next: { waves_clear: true } },
      { phase: 'find_pass', start: { say: 'Someone dropped the Backstage Pass in the green room. Grab it!' }, next: { key: 'pass' } },
      { phase: 'boss', start: { spawn: { enemy: 'lefty', at: 'boss_spot' } }, next: { boss_dead: true } },
      { phase: 'escape', start: { say: 'No encore tonight! Load out: the van is at the loading dock!' }, next: { trigger: 'exit' } },
      { phase: 'done' }
    ],
    secrets: 3
  };
})();
