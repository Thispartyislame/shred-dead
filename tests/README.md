# Tests

`npm install` once (and `npx playwright install chromium` if Chromium is missing), then:

- `node tests/run-all.js` runs every test file here.
- `node tests/run-all.js boot render` runs just those.

Each test file exports one async function that throws on failure. `lib.js` has `open()`, which loads
`index.html?test=1` in Chromium with software WebGL (SwiftShader, works without a GPU), waits for `SD.debug`
and collects page errors. Use `SD.debug` (`seed`, `step`, `teleport`, `give`, `god`, `spawn`, `state`, `shot`)
for deterministic checks: with `?test=1` the loop is paused and nothing moves unless you `step`.
Screenshots: save `SD.debug.shot()` (a PNG data URL) to a temp folder outside the repo and look at it.
