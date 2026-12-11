// Tiny room for tests (contract C3): a step, a raised platform, a door into a side room, 3 lights, no flow.
(function () {
  var SD = window.SD; SD.LEVELS = SD.LEVELS || {};
  SD.LEVELS.test_room = {
    id: 'test_room', name: 'Test Room',
    song: { bpm: 120, key: 'E', mode: 'minor', chords: ['Em', 'C', 'G', 'D'] },
    fog: { color: [0.05, 0.03, 0.08], density: 0.03 },
    ambient: [0.3, 0.28, 0.34],
    legend: {
      '#': { solid: true, wall: 'brick_black' },
      'P': { solid: true, wall: 'poster_wall' },
      '.': { wall: 'brick_black', floor: 'checker_floor', ceil: 'ceiling_tiles', fh: 0, ch: 2.5 },
      '-': { wall: 'brick_black', floor: 'stage_boards', ceil: 'ceiling_tiles', fh: 0.25, ch: 2.5, side: 'stage_skirt' },
      '_': { wall: 'brick_black', floor: 'stage_boards', ceil: 'ceiling_tiles', fh: 0.5, ch: 2.5, side: 'stage_skirt', stage: true },
      'd': { door: { speed: 2 }, wall: 'metal_door', floor: 'concrete', ceil: 'ceiling_tiles', fh: 0, ch: 2 },
      'c': { wall: 'brick_black', floor: 'concrete', ceil: 'ceiling_black', fh: 0, ch: 2.5 }
    },
    rows: [
      '##########',
      '#........#',
      '#........#',
      '#...-__..#',
      '#...-__..#',
      '#........#',
      '#........#',
      'P####d####',
      '#cccccccc#',
      '##########'
    ],
    lights: [
      { x: 2.5, y: 2.5, z: 2, color: [1, 0.3, 0.8], radius: 5, intensity: 1, mode: 'steady' },
      { x: 7, y: 5, z: 2, color: [0.3, 0.7, 1], radius: 5, intensity: 1, mode: 'steady' },
      { x: 5, y: 8.5, z: 2, color: [1, 0.8, 0.3], radius: 4, intensity: 1, mode: 'flicker' }
    ],
    things: [
      { type: 'player_start', x: 2.5, y: 5.5, angle: 0 },
      { type: 'marker', id: 'center', x: 5.5, y: 3.5 },
      { type: 'picks', x: 7.5, y: 1.5 }
    ],
    triggers: [{ id: 'side_room', x0: 1, y0: 8, x1: 8, y1: 8 }],
    spawners: { test: [{ x: 7.5, y: 5.5 }] },
    waves: [],
    flow: [],
    secrets: 0
  };
})();
