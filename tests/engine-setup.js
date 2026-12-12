// Engine test helpers + a smoke test. Engine tests run against a small inline level with procedural test art, so they
// do not depend on the real level or art (other areas). The exported function is itself a test: the page loads in
// test mode, the engine initialises under SwiftShader and the test level builds with no page errors.
const path = require('path');
const fs = require('fs');
// Use a Playwright whose browser build is installed (a repo-local install can be newer than the installed browsers).
function loadPlaywright() {
  const cands = ['playwright'].concat((process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean).map(p => path.join(p, 'playwright')));
  for (const c of cands) {
    try { const pw = require(c); if (fs.existsSync(pw.chromium.executablePath())) return pw; } catch (e) { /* try next */ }
  }
  return require('playwright');
}
const { chromium } = loadPlaywright();
const ROOT = path.resolve(__dirname, '..');
const SHOTS = '/tmp/shred-engine';

// Legend: # wall, . floor, r riser (fh .25), S stage (fh .5), H high block (fh 1), D door, K locked door,
// G glass, T lift (0..1), c low ceiling (0.8), n neon wall, F secret door flush with the wall seen from the north.
const TEST_LEVEL = {
  id: 'enginetest', name: 'Engine Test', song: { bpm: 120, key: 'E', mode: 'minor', chords: ['Em'] },
  fog: { color: [0.06, 0.03, 0.09], density: 0.05 }, ambient: [0.16, 0.14, 0.2],
  legend: {
    '#': { solid: true, wall: 'brick' }, 'n': { solid: true, wall: 'poster' },
    '.': { floor: 'checker', ceil: 'ceiling', wall: 'brick' },
    'r': { fh: 0.25, floor: 'boards', ceil: 'ceiling', side: 'boards_side' },
    'S': { fh: 0.5, floor: 'boards', ceil: 'ceiling', side: 'boards_side', stage: true, light: [0.08, 0.0, 0.06] },
    'H': { fh: 1.0, floor: 'boards', ceil: 'ceiling', side: 'boards_side' },
    'D': { door: {}, floor: 'checker', ceil: 'ceiling', wall: 'metal_door' },
    'K': { door: { key: 'pass' }, floor: 'checker', ceil: 'ceiling', wall: 'metal_door' },
    'F': { door: { flush: 'n', key: 'pass' }, floor: 'checker', ceil: 'ceiling', wall: 'brick' }, // secret door flush with the north wall
    'G': { glass: true, floor: 'checker', ceil: 'ceiling', wall: 'glass' },
    'T': { lift: { low: 0, high: 1, speed: 1 }, floor: 'boards', ceil: 'ceiling', side: 'boards_side' },
    'c': { ch: 0.8, floor: 'checker', ceil: 'ceiling', wall: 'brick' }
  },
  rows: [
    '##########n#########',
    '#.........#........#',
    '#.rrrrrr..#........#',
    '#.rSSSSr..#...HH...#',
    '#.rSSSSr..D...HH...#',
    '#.rrrrrr..#........#',
    '#.........#........#',
    '##D###G#####K###F###',
    '#..........#.......#',
    '#...T......#..c....#',
    '#..........#.......#',
    '####################'
  ],
  lights: [
    { x: 3.5, y: 3.5, z: 1.8, color: [1.0, 0.25, 0.35], radius: 5, intensity: 1.6, mode: 'steady' },
    { x: 6.5, y: 3.5, z: 1.8, color: [0.3, 0.5, 1.0], radius: 5, intensity: 1.4, mode: 'beat' },
    { x: 15, y: 4, z: 1.7, color: [0.2, 1.0, 0.5], radius: 6, intensity: 1.3, mode: 'steady' },
    { x: 6, y: 9, z: 1.8, color: [1, 1, 1], radius: 7, intensity: 1.2, mode: 'disco' },
    { x: 10.5, y: 0.98, z: 1.3, color: [1.0, 0.3, 0.9], radius: 3, intensity: 1.5, mode: 'flicker' }
  ],
  things: [], triggers: [], spawners: {}, waves: [], flow: [], secrets: 0
};

// Runs in the page: procedural textures/sprites, so screenshots show real lighting instead of magenta checkers.
function pageArt() {
  function tex(name, draw) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d'); draw(g); return [name, c];
  }
  let seed = 7;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  function noise(g, n, a) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${a * rnd()})`; g.fillRect((rnd() * 32 | 0) * 2, (rnd() * 32 | 0) * 2, 2, 2); } }
  const list = [
    tex('brick', g => { g.fillStyle = '#5a2a24'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#2a1512';
      for (let y = 0; y < 64; y += 16) { g.fillRect(0, y, 64, 2); for (let x = (y / 16) % 2 ? 0 : 16; x < 64; x += 32) g.fillRect(x, y, 2, 16); } noise(g, 120, 0.4); }),
    tex('poster', g => { g.fillStyle = '#333'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#e04da0'; g.fillRect(8, 6, 48, 52); g.fillStyle = '#ffe14d'; g.fillRect(14, 14, 36, 10); g.fillStyle = '#222'; g.fillRect(18, 32, 28, 18); }),
    tex('checker', g => { for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? '#1c1c1c' : '#d8d0c0'; g.fillRect(x * 32, y * 32, 32, 32); } noise(g, 80, 0.5); }),
    tex('ceiling', g => { g.fillStyle = '#4a4a50'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#2c2c30'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64); g.fillRect(0, 32, 64, 1); g.fillRect(32, 0, 1, 64); noise(g, 60, 0.3); }),
    tex('boards', g => { g.fillStyle = '#7a5230'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#4a2f18'; for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 1, 64); noise(g, 100, 0.3); }),
    tex('boards_side', g => { g.fillStyle = '#222'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#c8a040'; g.fillRect(0, 0, 64, 4); g.fillStyle = '#333'; for (let x = 0; x < 64; x += 16) g.fillRect(x, 4, 2, 60); }),
    tex('metal_door', g => { g.fillStyle = '#6d7a80'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#9aa8ad'; g.fillRect(4, 4, 56, 56); g.fillStyle = '#556066'; for (let y = 10; y < 64; y += 12) g.fillRect(6, y, 52, 3); g.fillStyle = '#ffd400'; g.fillRect(50, 30, 6, 6); }),
    tex('glass', g => { g.fillStyle = 'rgba(140,200,255,0.5)'; g.fillRect(0, 0, 64, 64); g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(10, 8, 3, 30); g.fillRect(16, 8, 2, 16); g.strokeStyle = '#555'; g.lineWidth = 3; g.strokeRect(0, 0, 64, 64); })
  ];
  const strip = document.createElement('canvas'); strip.width = 64; strip.height = 64 * list.length;
  const sg = strip.getContext('2d'); list.forEach(([n, c], i) => sg.drawImage(c, 0, i * 64));
  // sprites: shredder idle angles 0-4 (5-7 mirrored), amp_stack, bolt_chord
  const atlas = document.createElement('canvas'); atlas.width = 512; atlas.height = 128;
  const ag = atlas.getContext('2d'); const regions = {};
  for (let a = 0; a <= 4; a++) {
    const x = a * 48; regions['shredder/idle_' + a + '_0'] = { x, y: 0, w: 40, h: 72 };
    ag.fillStyle = '#2b1a55'; ag.fillRect(x + 12, 40, 7, 32); ag.fillRect(x + 21, 40, 7, 32);   // legs
    ag.fillStyle = '#e0408a'; ag.fillRect(x + 10, 20, 20, 22);                                    // body
    ag.fillStyle = '#f2c79a'; ag.fillRect(x + 13, 8, 14, 13);                                     // face
    ag.fillStyle = '#ffe24a'; ag.fillRect(x + 6, 0, 28, 9); ag.fillRect(x + 4, 6, 6, 18); ag.fillRect(x + 30, 6, 6, 18); // hair
    // facing marker: a guitar neck pointing toward where it faces (0 front, 2 = screen-left, 4 back)
    ag.fillStyle = '#ffffff';
    if (a === 0) ag.fillRect(x + 16, 28, 8, 6);
    if (a === 1 || a === 2 || a === 3) ag.fillRect(x + 0, 28, 14, 4);
    ag.fillStyle = '#000'; ag.font = '10px monospace'; ag.fillText(String(a), x + 16, 52);
  }
  regions['amp_stack/idle_0_0'] = { x: 256, y: 0, w: 48, h: 80 };
  ag.fillStyle = '#111'; ag.fillRect(256, 0, 48, 80); ag.fillStyle = '#d8c070'; ag.fillRect(258, 2, 44, 10);
  ag.fillStyle = '#333'; ag.fillRect(260, 16, 40, 28); ag.fillRect(260, 48, 40, 28);
  regions['bolt_chord/idle_0_0'] = { x: 320, y: 0, w: 16, h: 16 };
  ag.fillStyle = '#ffee66'; ag.beginPath(); ag.arc(328, 8, 7, 0, 7); ag.fill();
  SD.SPRITES = SD.SPRITES || {};
  SD.SPRITES.shredder = { size: [40, 72], scale: 1 / 64, angles: 8, anims: { idle: { frames: 1, fps: 1, loop: true } } };
  SD.SPRITES.amp_stack = { size: [48, 80], scale: 1 / 64, angles: 1, anims: { idle: { frames: 1, fps: 1, loop: true } } };
  SD.SPRITES.bolt_chord = { size: [16, 16], scale: 1 / 64, angles: 1, anims: { idle: { frames: 1, fps: 1, loop: true } }, fullbright: true };
  return {
    textures: { size: 64, names: list.map(t => t[0]), image: strip.toDataURL() },
    sprites: { image: atlas.toDataURL(), regions },
    hud: { image: '', regions: {} }, sounds: {}
  };
}

// Opens index.html?test=1, initialises the engine, swaps in test art (opts.art: a page function returning SD.ASSETS)
// and the test level (opts.level), isolates the engine from
// other areas (only input/movers/beat systems run; no HUD frame hooks), and adds a simple player.
async function openEngine(opts = {}) {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
  });
  // opts.mobile: the mobile app profile (C10): landscape phone, touch, lite tier
  const page = opts.mobile
    ? await (await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })).newPage()
    : await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.stack || e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(ROOT, 'index.html') + '?test=1' + (opts.mobile ? '&tier=lite&touch=1' : ''));
  await page.waitForFunction(() => window.SD && SD.engine && SD.engine.init && SD.collide, null, { timeout: 15000 });
  // let a UI boot (if present) finish first so it does not race our setup
  await page.waitForFunction(() => SD.ready, null, { timeout: 4000 }).catch(() => {});
  await page.evaluate(async ({ level, art }) => {
    await SD.engine.init(document.getElementById('view'));
    SD.settings.resScale = 0.5; // 640x360 internal: SwiftShader speed; tests use 640x360 screen coordinates
    SD.engine.applySettings();
    // eslint-disable-next-line no-new-func
    const assets = new Function('return (' + art + ')()')();
    await SD.engine.loadAtlases(assets);
    SD.systems = SD.systems.filter(s => s.name === 'input' || s.name === 'movers' || s.name === 'beat');
    SD._frameFns.length = 0;
    SD.game = { state: 'playing', debug: {} };
    SD.paused = false;
    SD.debug.seed(1);
    SD.ticks = 0;
    SD.LEVELS = SD.LEVELS || {};
    SD.LEVELS.enginetest = level;
    SD.engine.loadLevel(JSON.parse(JSON.stringify(level)));
    SD.world.player = { x: 1.5, y: 1.5, z: 0, angle: 0, pitch: 0, vz: 0, radius: 0.25, height: 0.875 };
  }, { level: opts.level || TEST_LEVEL, art: (opts.art || pageArt).toString() });
  const errStart = errors.length;
  return {
    browser, page, errors,
    newErrors: () => errors.slice(errStart),
    close: () => browser.close()
  };
}

async function saveShot(page, name, opts) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const url = await page.evaluate(o => SD.debug.shot(o), opts || {});
  const file = path.join(SHOTS, name + '.png');
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  return file;
}

// Pixel stats of the current frame: returns { mean:[r,g,b], lit (fraction of non-dark pixels), colours (distinct
// coarse colours), at(x,y) }.
async function pixels(page) {
  return page.evaluate(() => new Promise(res => {
    const url = SD.debug.shot();
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let r = 0, gg = 0, b = 0, lit = 0; const set = new Set();
      for (let i = 0; i < d.length; i += 4) {
        r += d[i]; gg += d[i + 1]; b += d[i + 2];
        if (d[i] + d[i + 1] + d[i + 2] > 90) lit++;
        set.add((d[i] >> 5) + '_' + (d[i + 1] >> 5) + '_' + (d[i + 2] >> 5));
      }
      const n = d.length / 4;
      res({ w: c.width, h: c.height, mean: [r / n, gg / n, b / n], lit: lit / n, colours: set.size, data: Array.from(d) });
    };
    img.src = url;
  }));
}

function check(cond, msg) { if (!cond) throw new Error(msg); }

module.exports = async function () {
  const t = await openEngine();
  try {
    const info = await t.page.evaluate(() => ({
      ready: SD.engine.ready, w: SD.world.w, h: SD.world.h, movers: SD.world.movers.map(m => m.id),
      verts: SD.engine.stats.staticVerts, canvas: [document.getElementById('view').width, document.getElementById('view').height]
    }));
    check(info.ready, 'engine not ready');
    check(info.w === 20 && info.h === 12, 'grid size wrong: ' + info.w + 'x' + info.h);
    check(info.movers.length === 5, 'expected 4 doors + 1 lift, got ' + info.movers.join(','));
    check(info.verts > 1000, 'static geometry too small: ' + info.verts);
    check(info.canvas[0] === 640 && info.canvas[1] === 360, 'canvas not 640x360: ' + info.canvas);
    await saveShot(t.page, 'setup');
    const errs = t.newErrors();
    check(!errs.length, 'page errors: ' + errs.join(' | '));
  } finally { await t.close(); }
};
module.exports.openEngine = openEngine;
module.exports.saveShot = saveShot;
module.exports.pixels = pixels;
module.exports.check = check;
module.exports.TEST_LEVEL = TEST_LEVEL;
module.exports.SHOTS = SHOTS;
