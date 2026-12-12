// Renderer: frame not blank, coloured lights visible (incl. disco spots), no light leaking through walls, sprites with
// 8-angle selection and magenta boxes for missing art, doors/glass drawn, screen flash, and frame time with 32 lights
// + 30 sprites under SwiftShader. Screenshots go to /tmp/shred-engine.
const H = require('./engine-setup.js');
const { check } = H;

function regionMean(px, x0, y0, x1, y1) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * px.w + x) * 4; r += px.data[i]; g += px.data[i + 1]; b += px.data[i + 2]; n++;
  }
  return [r / n, g / n, b / n];
}
const lum = c => (c[0] + c[1] + c[2]) / 3;

module.exports = async function () {
  const t = await H.openEngine();
  const P = t.page;
  try {
    // ---- lower room: disco, sprites, glowing projectile, missing-art box
    await P.evaluate(() => {
      SD.world.entities.push(
        { id: 1, kind: 'enemy', type: 'shredder', sprite: 'shredder', anim: 'idle', animT: 0, x: 5.5, y: 8.5, z: 0, angle: 0, radius: 0.3, height: 1 },
        { id: 2, kind: 'enemy', type: 'shredder', sprite: 'shredder', anim: 'idle', x: 7.5, y: 9.5, z: 0, angle: Math.PI / 2, radius: 0.3 },
        { id: 3, kind: 'prop', type: 'amp_stack', sprite: 'amp_stack', anim: 'idle', x: 2.5, y: 10.3, z: 0, angle: 0 },
        { id: 4, kind: 'projectile', type: 'bolt', sprite: 'bolt_chord', anim: 'idle', x: 8.5, y: 8.6, z: 0.8, light: { color: [1, 0.9, 0.3], radius: 3, intensity: 1.5 } },
        { id: 5, kind: 'enemy', type: 'grunge', sprite: 'grunge', anim: 'walk', x: 3.5, y: 8.5, z: 0, angle: 0 });
      SD.debug.teleport(10.5, 8.2, 3.0, 0);
    });
    await H.saveShot(P, 'render-lower');
    const lower = await H.pixels(P);
    let magenta = 0, sat = 0;
    for (let i = 0; i < lower.data.length; i += 4) {
      const r = lower.data[i], g = lower.data[i + 1], b = lower.data[i + 2];
      if (r > 130 && b > 130 && g < Math.min(r, b) * 0.6) magenta++;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 90) sat++;
    }
    check(lower.w === 640 && lower.h === 360, 'frame size ' + lower.w + 'x' + lower.h);
    check(lower.lit > 0.25 && lower.colours > 40, 'frame too dark/flat: lit ' + lower.lit.toFixed(2) + ' colours ' + lower.colours);
    check(magenta > 30, 'missing sprite should draw a magenta box, got ' + magenta + ' px');
    check(sat > 2000, 'expected saturated coloured light (disco, bolt), got ' + sat + ' px');
    const dark = await P.evaluate(() => { const keep = SD.world.lights.map(l => l.intensity); SD.world.lights.forEach(l => { l.intensity = 0; }); const e = SD.world.entities.find(x => x.id === 4); const L = e.light; e.light = null; return { keep, L }; });
    const unlit = await H.pixels(P);
    await H.saveShot(P, 'render-lower-unlit');
    await P.evaluate(d => { SD.world.lights.forEach((l, i) => { l.intensity = d.keep[i]; }); SD.world.entities.find(x => x.id === 4).light = d.L; }, dark);
    check(lum(lower.mean) > lum(unlit.mean) * 1.4, 'lights should brighten the room: ' + lum(lower.mean).toFixed(1) + ' vs ' + lum(unlit.mean).toFixed(1));

    // ---- light must not leak through the wall at x=10 (top-left room looks east at it)
    const leak = await P.evaluate(async () => {
      SD.world.entities.length = 0;
      SD.world.lights.forEach(l => { l.intensity = 0; });
      SD.debug.teleport(8.6, 2.0, 0, 0);
      const probe = () => new Promise(res => {
        const img = new Image(); img.onload = () => {
          const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const d = g.getImageData(200, 120, 240, 120).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
          res(s / (d.length / 4) / 3);
        }; img.src = SD.debug.shot();
      });
      const base = await probe();
      SD.world.lights.push({ index: 99, x: 11.2, y: 2.0, z: 1, color: [1, 1, 1], radius: 6, intensity: 3, mode: 'steady' });
      const behind = await probe();
      SD.world.lights[SD.world.lights.length - 1].x = 9.4;
      SD.world.lights[SD.world.lights.length - 1]._reach = null;
      const front = await probe();
      SD.world.lights.pop();
      return { base, behind, front };
    });
    check(Math.abs(leak.behind - leak.base) < 1.5, 'light behind the wall leaked: ' + JSON.stringify(leak));
    check(leak.front - leak.base > 30, 'light in front of the wall should light it: ' + JSON.stringify(leak));

    // ---- a closed door is lit from its own side like the wall around it (not ambient-only), never from behind
    const door = await P.evaluate(async () => {
      const mean = (x0, y0, x1, y1) => new Promise(res => {
        const img = new Image(); img.onload = () => {
          const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
          res(s / (d.length / 4) / 3);
        }; img.src = SD.debug.shot();
      });
      SD.world.lights.forEach(l => { l.intensity = 0; });
      SD.debug.teleport(2.5, 5.2, Math.PI / 2, -0.15);
      const m = SD.engine.moverAt(2, 7); m.open = 0; m.target = 0;
      const probe = async () => [await mean(295, 150, 345, 210), await mean(120, 150, 170, 210)]; // panel, wall to its left
      const off = await probe();
      SD.world.lights.push({ index: 98, x: 2.5, y: 6.3, z: 1.3, color: [1, 1, 1], radius: 5, intensity: 2.5, mode: 'steady' });
      const front = await probe();
      const L = SD.world.lights[SD.world.lights.length - 1]; L.y = 8.3; L._reach = null;
      const behind = await probe();
      SD.world.lights.pop();
      return { off, front, behind };
    });
    await H.saveShot(P, 'render-door-lit');
    const panelGain = door.front[0] - door.off[0], wallGain = door.front[1] - door.off[1];
    check(panelGain > 25 && panelGain > wallGain * 0.4, 'closed door panel should be lit like its wall: ' + JSON.stringify(door));
    check(Math.abs(door.behind[0] - door.off[0]) < 1.5, 'light behind a closed door lit its front: ' + JSON.stringify(door));

    // ---- a flush secret door looks exactly like the wall it sits in (same plane, texture alignment and light)
    await P.evaluate(() => { SD.world.lights.forEach((l, i) => { l.intensity = [1.6, 1.4, 1.3, 1.2, 1.5][i]; }); SD.debug.teleport(16.2, 4.6, Math.PI / 2 + 0.25, -0.1); });
    const withDoor = await H.pixels(P);
    await H.saveShot(P, 'render-flush-door');
    await P.evaluate(() => {
      const w = SD.world, c = SD.collide.cell(16, 7);
      w._flushSave = { mover: c.mover, i: w.movers.indexOf(c.mover) };
      c.solid = true; w.movers.splice(w._flushSave.i, 1); SD.engine.buildLevel(w);
    });
    const asWall = await H.pixels(P);
    await P.evaluate(() => {
      const w = SD.world, c = SD.collide.cell(16, 7);
      c.solid = false; w.movers.splice(w._flushSave.i, 0, w._flushSave.mover); SD.engine.buildLevel(w);
      SD.engine.moverAt(16, 7).target = 1; SD.debug.step(1500);
    });
    const opened2 = await H.pixels(P);
    await H.saveShot(P, 'render-flush-door-open');
    await P.evaluate(() => { SD.engine.moverAt(16, 7).target = 0; SD.debug.step(1500); });
    let fdiff = 0, odiff = 0;
    for (let i = 0; i < withDoor.data.length; i += 4) {
      if (Math.abs(withDoor.data[i] - asWall.data[i]) + Math.abs(withDoor.data[i + 1] - asWall.data[i + 1]) + Math.abs(withDoor.data[i + 2] - asWall.data[i + 2]) > 12) fdiff++;
      if (Math.abs(withDoor.data[i] - opened2.data[i]) + Math.abs(withDoor.data[i + 1] - opened2.data[i + 1]) + Math.abs(withDoor.data[i + 2] - opened2.data[i + 2]) > 12) odiff++;
    }
    check(fdiff < 50, 'flush secret door differs from the plain wall in ' + fdiff + ' px');
    check(odiff > 3000, 'opened flush door should reveal the room behind, changed px ' + odiff); console.log('  engine-render flush door: differs from plain wall in ' + fdiff + ' px, opening changes ' + odiff + ' px');

    // ---- light through an open door falls off by path length: nothing beyond the radius around the corner
    const corner = await P.evaluate(async () => {
      const w = SD.world, m = SD.engine.moverAt(10, 4); m.open = 1; m.target = 1;
      const R = SD.engine._reach(w, 12.5, 2.5, 6), f = {};
      R.cells.forEach((idx, i) => { f[(idx % w.w) + ',' + ((idx / w.w) | 0)] = R.f[i]; });
      const mean = () => new Promise(res => {
        const img = new Image(); img.onload = () => {
          const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const d = g.getImageData(200, 100, 240, 120).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
          res(s / (d.length / 4) / 3);
        }; img.src = SD.debug.shot();
      });
      SD.debug.teleport(6.5, 1.8, 0, 0);
      const off = await mean();
      w.lights.push({ index: 97, x: 12.5, y: 2.5, z: 1.2, color: [1, 1, 1], radius: 6, intensity: 3, mode: 'steady' });
      const on = await mean();
      w.lights.pop(); m.open = 0; m.target = 0;
      return { f, off, on };
    });
    check(!corner.f['8,2'] && !corner.f['8,1'] && !corner.f['7,2'], 'cells past the radius by path still lit: ' + JSON.stringify(corner.f));
    check(corner.f['11,2'] === 15 && corner.f['9,4'] > 0 && (corner.f['9,3'] || 0) <= 6, 'reach factors ' + JSON.stringify(corner.f));
    check(Math.abs(corner.on - corner.off) < 1.5, 'light leaked round the corner onto the far wall: ' + JSON.stringify([corner.off, corner.on]));

    // ---- over the 32-light cap, lights fade in/out instead of popping
    const pops = await P.evaluate(() => {
      const w = SD.world, keep = w.lights.length;
      for (let i = 0; i < 44; i++) w.lights.push({ index: 200 + i, x: 1.5 + (i % 9), y: 1.5 + ((i / 9) | 0) * 2.2, z: 1.6, color: [1, 0.6, 0.3], radius: 3 + (i % 4), intensity: 1, mode: 'steady' });
      let prev = null, popOut = 0, popIn = 0, flips = 0;
      for (let k = 0; k < 150; k++) {
        SD.debug.step(17);
        SD.debug.teleport(1.6 + 7 * (0.5 + 0.5 * Math.sin(k / 25)), 1.6 + 4 * (0.5 - 0.5 * Math.cos(k / 31)), k * 0.09, 0);
        SD.engine.render(1);
        const cur = {}; SD.engine.stats.selected.forEach((key, i) => { cur[key] = SD.engine.stats.fades[i]; });
        if (prev) {
          for (const key in prev) if (!(key in cur) && prev[key] > 0.3) popOut++;
          for (const key in cur) if (!(key in prev) && cur[key] > 0.6 && key[0] === 's') popIn++;
          for (const key in cur) if ((key in prev) !== true) flips++;
        }
        prev = cur;
      }
      w.lights.length = keep;
      return { popOut, popIn, flips };
    });
    check(pops.popOut === 0 && pops.popIn === 0, 'lights popped at the cap: ' + JSON.stringify(pops));
    console.log('  engine-render light cap: ' + JSON.stringify(pops) + ' (selection changes over 150 frames, all faded)');

    // ---- sprite angle convention and door/glass drawing
    const ang = await P.evaluate(() => {
      const e = { x: 0, y: 0, angle: 0 }, A = SD.engine.angleIndex;
      return [A(e, 1, 0), A(e, 0, -1), A(e, -1, 0), A(e, 0, 1), A({ x: 0, y: 0, angle: Math.PI / 2 }, 0, 1)];
    });
    check(JSON.stringify(ang) === '[0,2,4,6,0]', 'angle index ' + ang);
    await P.evaluate(() => { SD.world.lights.forEach((l, i) => { l.intensity = [1.6, 1.4, 1.3, 1.2, 1.5][i]; }); SD.debug.teleport(8.6, 6.0, 2.8, -0.1); });
    const closed = await H.pixels(P);
    await H.saveShot(P, 'render-door-glass');
    await P.evaluate(() => { SD.engine.moverAt(2, 7).target = 1; SD.debug.step(2000); SD.engine.breakGlass(6, 7); });
    const opened = await H.pixels(P);
    await H.saveShot(P, 'render-door-glass-open');
    let diff = 0; for (let i = 0; i < closed.data.length; i += 4) diff += Math.abs(closed.data[i] - opened.data[i]) > 30 ? 1 : 0;
    check(diff > 3000, 'opening the door / breaking glass should change the view, changed px ' + diff);

    // ---- stage view, looking up at the limit
    await P.evaluate(() => { SD.debug.teleport(8.5, 5.5, 3.6, 0.1); });
    await H.saveShot(P, 'render-stage');
    await P.evaluate(() => { SD.debug.look(0, 1); });
    await H.saveShot(P, 'render-look-up');

    // ---- screen flash
    await P.evaluate(() => { SD.debug.teleport(8.5, 5.5, 3.6, 0); SD.emit('flash', { color: [1, 0, 0], amount: 0.8 }); });
    const fl = await H.pixels(P);
    check(fl.mean[0] > fl.mean[1] * 2.5 && fl.mean[0] > 150, 'red flash ' + fl.mean.map(Math.round));
    await P.evaluate(() => { SD.debug.step(500); });
    const fl2 = await H.pixels(P);
    check(fl2.mean[0] < fl.mean[0] - 60, 'flash decays ' + fl2.mean.map(Math.round));

    // ---- perf: 32 lights + 30 sprites
    const perf = await P.evaluate(() => {
      const w = SD.world;
      for (let i = 0; w.lights.length < 40; i++) {
        w.lights.push({ index: 100 + i, x: 1.5 + (i % 9), y: 8.2 + ((i / 9) | 0) * 0.8, z: 1.5, color: [Math.abs(Math.sin(i)), Math.abs(Math.cos(i * 1.3)), 0.6], radius: 4, intensity: 0.8, mode: i % 3 ? 'steady' : 'pulse' });
      }
      for (let i = 0; i < 30; i++) w.entities.push({ id: 100 + i, kind: 'enemy', type: 'shredder', sprite: 'shredder', anim: 'idle', x: 1.6 + (i % 10) * 0.9, y: 8.4 + ((i / 10) | 0) * 0.8, z: 0, angle: i, radius: 0.3, height: 1 });
      SD.debug.teleport(10.6, 9.5, Math.PI, 0);
      const gl = SD.engine.gl, px = new Uint8Array(4);
      SD.engine.render(1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const N = 10, t0 = performance.now();
      for (let i = 0; i < N; i++) { SD.debug.step(17); SD.engine.render(1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      const ms = (performance.now() - t0) / N;
      return { ms, cpuMs: SD.engine.stats.cpuMs, lights: SD.engine.stats.lights, sprites: SD.engine.stats.sprites, calls: SD.engine.stats.drawCalls, scene: SD.engine.stats.sceneCalls, msaa: SD.engine.caps.msaa };
    });
    await H.saveShot(P, 'render-perf');
    console.log('  engine-render perf (SwiftShader, 640x360): ' + perf.ms.toFixed(1) + ' ms/frame, cpu ' + perf.cpuMs.toFixed(2) +
      ' ms, lights ' + perf.lights + ', sprites ' + perf.sprites + ', draw calls ' + perf.calls);
    check(perf.lights >= 28 && perf.lights <= 32 && perf.sprites === 30, 'perf scene should use 32 lights and 30 sprites: ' + JSON.stringify(perf));
    check(perf.scene <= 6 && perf.calls <= 10, 'draw calls ' + JSON.stringify(perf));
    const errs = t.newErrors();
    check(!errs.length, 'page errors: ' + errs.join(' | '));
  } finally { await t.close(); }
};
