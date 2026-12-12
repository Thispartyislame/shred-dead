// Enemy hitboxes match the art: each SD.ENEMIES height is within 10% of the opaque height of its sprite (idle,
// angles 0 and 2, measured from the packed atlas x SD.SPRITES scale), and a bolt aimed at the head (90% of the drawn
// height) hits. Runs on the PC pack and the mobile app (lite pack, same scales). Build 2 regression: the boss was
// 1.3 tall in the table but drawn 1.66, so head and shoulder shots passed through.
const { open, check } = require('./lib');

async function measure(page) {
  return page.evaluate(async () => {
    const A = SD.ASSETS.sprites, ref = A.ref, out = {};
    const imgs = await Promise.all(A.pages.map(u => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = u; })));
    for (const name of Object.keys(SD.ENEMIES)) {
      const def = SD.SPRITES[name]; if (!def) continue;
      let maxH = 0;
      for (let f = 0; f < ((def.anims.idle || {}).frames || 0); f++) for (const ang of [0, 2]) {
        const R = A.regions[name + '/idle_' + ang + '_' + f]; if (!R) continue;
        const img = imgs[R.page || 0], k = img.width / (ref ? ref[0] : img.width);
        const c = document.createElement('canvas'); c.width = Math.ceil(R.w * k); c.height = Math.ceil(R.h * k);
        const g = c.getContext('2d'); g.drawImage(img, R.x * k, R.y * k, R.w * k, R.h * k, 0, 0, c.width, c.height);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let top = c.height;
        for (let y = 0; y < c.height && top === c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 100) { top = y; break; }
        maxH = Math.max(maxH, (c.height - top) / k * (def.scale || 1 / 64));
      }
      out[name] = { art: +maxH.toFixed(3), table: SD.ENEMIES[name].height };
    }
    // head shot: bolt aimed at 90% of the drawn height from 4.5 units
    const p = SD.world.player; SD.debug.god(true);
    for (const name of Object.keys(out)) {
      SD.G.livingEnemies().forEach(e => SD.G.remove(e)); SD.G.compact();
      SD.debug.teleport(23.5, 21.0, Math.PI / 2, 0);
      const id = SD.debug.spawn(name, 23.5, 25.5, -Math.PI / 2), e = SD.G.byId(id);
      e.state = 'pain'; e.stateT = 99; e.hp = e.maxHp = 1e6;
      p.weapons.old_faithful = true; p.weapon = 'old_faithful'; p.cool = 0; p.switchT = 0; p.mojo = 200;
      p.pitch = Math.atan2(e.z + out[name].art * 0.9 - (p.z + p.eye - 0.12), 4.5);
      let hit = 0; const f = d => { if (d.id === id) hit++; }; SD.on('hit', f);
      SD.G.fire(p); SD.debug.hold({}); SD.debug.step(500); SD.off('hit', f);
      out[name].headShot = hit > 0;
      SD.G.remove(e); SD.G.compact();
    }
    return out;
  });
}

module.exports = async function () {
  for (const mobile of [false, true]) {
    const g = await open({ mobile });
    try {
      const r = await measure(g.page);
      const bad = Object.keys(r).filter(n => r[n].art > 0 && (Math.abs(r[n].table - r[n].art) / r[n].art > 0.1 || !r[n].headShot));
      check(Object.keys(r).length >= 5, (mobile ? 'mobile' : 'pc') + ': measured enemies ' + JSON.stringify(r));
      check(!bad.length, (mobile ? 'mobile' : 'pc') + ': hitbox vs art mismatch ' + JSON.stringify(r));
      check(g.errors.length === 0, 'page errors: ' + g.errors.join(' | '));
    } finally { await g.close(); }
  }
};
