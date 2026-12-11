// The page loads, SD and its debug hooks exist, no page errors, the tick is deterministic.
const { open, check } = require('./lib');
module.exports = async function () {
  const g = await open();
  try {
    const a = await g.page.evaluate(() => { SD.debug.seed(7); SD.debug.step(1000); return [SD.debug.state().ticks, SD.rand()]; });
    const b = await g.page.evaluate(() => { SD.ticks = 0; SD.debug.seed(7); SD.debug.step(1000); return [SD.debug.state().ticks, SD.rand()]; });
    check(a[0] === 60, 'one second should be 60 ticks, got ' + a[0]);
    check(a[1] === b[1], 'same seed should give the same random numbers');
    check(g.errors.length === 0, 'page errors: ' + g.errors.join('; '));
  } finally { await g.close(); }
};
