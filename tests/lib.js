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
  const page = await browser.newPage({ viewport: opts.viewport || { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const query = opts.query == null ? 'test=1' : opts.query;
  await page.goto('file://' + path.join(ROOT, 'index.html') + (query ? '?' + query : ''));
  await page.waitForFunction(() => window.SD && window.SD.ready, null, { timeout: opts.timeout || 30000 });
  return { browser, page, errors, close: () => browser.close() };
}

function check(cond, msg) { if (!cond) throw new Error(msg); }

module.exports = { open, check, ROOT, loadPlaywright };
