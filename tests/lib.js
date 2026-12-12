// Test helpers: open the game in Chromium with software WebGL and collect page errors.
const path = require('path');
const fs = require('fs');

// Use the repo's Playwright if its browser is installed; otherwise any other Playwright on NODE_PATH
// or the global npm folder whose browser is (cloud sessions ship a fixed browser build).
function loadPlaywright() {
  const dirs = (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean);
  try { dirs.push(require('child_process').execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch (e) { /* no npm */ }
  const cands = ['playwright'].concat(dirs.map(d => path.join(d, 'playwright')));
  for (const c of cands) {
    try { const pw = require(c); if (fs.existsSync(pw.chromium.executablePath())) return pw; } catch (e) { /* try next */ }
  }
  return require('playwright');
}
const { chromium } = loadPlaywright();
const ROOT = path.resolve(__dirname, '..');

async function open(opts = {}) {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
  });
  // opts.mobile: a landscape phone (touch, mobile, lite assets). C10 in CLAUDE.md.
  const ctxOpts = opts.mobile
    ? { viewport: opts.viewport || { width: 844, height: 390 }, deviceScaleFactor: opts.deviceScaleFactor || 2, hasTouch: true, isMobile: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' }
    : { viewport: opts.viewport || { width: 1280, height: 720 }, deviceScaleFactor: opts.deviceScaleFactor || 1 };
  const page = await (await browser.newContext(ctxOpts)).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  let query = opts.query == null ? 'test=1' : opts.query;
  // The mobile app is its own entry page (C10); fall back to index.html with overrides until it exists.
  const fs2 = require('fs');
  const page_ = opts.page || (opts.mobile && fs2.existsSync(path.join(ROOT, 'mobile.html')) ? 'mobile.html' : 'index.html');
  if (opts.mobile && page_ === 'index.html' && !/tier=/.test(query)) query += (query ? '&' : '') + 'tier=lite&touch=1';
  await page.goto('file://' + path.join(ROOT, page_) + (query ? '?' + query : ''));
  await page.waitForFunction(() => window.SD && window.SD.ready, null, { timeout: opts.timeout || 30000 });
  return { browser, page, errors, close: () => browser.close() };
}

function check(cond, msg) { if (!cond) throw new Error(msg); }

module.exports = { open, check, ROOT, loadPlaywright };
