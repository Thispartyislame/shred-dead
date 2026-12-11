// Collision, movers, rays, sweeps, line of sight and paths (contract C3/C4) on the inline engine test level.
const H = require('./engine-setup.js');
const { check } = H;

module.exports = async function () {
  const t = await H.openEngine();
  try {
    const r = await t.page.evaluate(() => {
      const C = SD.collide, out = {};
      const ent = (x, y, z) => ({ x, y, z: z == null ? C.groundZ(x, y, 0.25) : z, radius: 0.25, height: 0.875 });
      const mover = (cx, cy) => SD.engine.moverAt(cx, cy);

      // walls: slide and stop at radius
      let e = ent(1.5, 1.5); out.wall = C.move(e, -2, 0); out.wallX = e.x;
      e = ent(1.5, 1.5); C.move(e, -1, -0.5); out.cornerX = e.x; out.cornerY = e.y;
      e = ent(1.5, 2.5); C.move(e, -1, 0.4); out.slideY = e.y; out.slideX = e.x; // slides along the west wall
      // step up 0.25 then 0.25 again; floor -> stage (0.5) directly is too high
      e = ent(1.5, 4.5); C.move(e, 1.0, 0); out.riserZ = e.z; out.riserX = e.x;
      C.move(e, 1.0, 0); out.stageZ = e.z; out.stageX = e.x;
      e = ent(12.5, 3.5); out.high = C.move(e, 2, 0); out.highX = e.x; out.highZ = e.z;
      // a jumping entity (feet at 0.8) can land on the 1.0 block
      e = ent(12.5, 3.5, 0.8); C.move(e, 2, 0); out.jumpX = e.x; out.jumpZ = e.z;
      // low ceiling 0.8 < height 0.875
      e = ent(13.5, 9.5); C.move(e, 2, 0); out.lowX = e.x;
      out.floorAt = [C.floorAt(4.5, 3.5), C.floorAt(2.5, 2.5), C.floorAt(1.5, 1.5)];
      out.ceilAt = C.ceilAt(14.5, 9.5);
      out.cellAt = C.cellAt(10.5, 4.5).door ? 'door' : 'x';
      out.groundEdge = C.groundZ(1.9, 4.5, 0.25); // overlaps the riser
      // fast mover cannot pass a wall in one call
      e = ent(8.5, 1.5); C.move(e, 30, 0); out.fastX = e.x;

      // door (10,4): blocks closed, opens over time, never closes on someone
      e = ent(9.5, 4.5); C.move(e, 2, 0); out.doorClosedX = e.x;
      // shots land on the panel (drawn at the cell centre), not the cell edge
      let hp = C.ray(9.5, 4.5, 1, 1, 0, 0, 10); out.rayDoor = hp && [+hp.x.toFixed(3), hp.cx, hp.cy, hp.surface, hp.panel, hp.normal];
      hp = C.ray(12.5, 4.5, 1, -1, 0, 0, 10); out.rayDoorBack = hp && +hp.x.toFixed(3);
      hp = C.sweep(9.5, 4.5, 1, 2, 0, 0, 0.1); out.sweepDoor = hp && [+hp.x.toFixed(3), hp.cx, hp.surface];
      hp = C.sweep(10.2, 4.5, 1, 1, 0, 0, 0.1); out.sweepDoorInside = hp && +hp.x.toFixed(3); // starts in the recess
      out.recessFits = C.fits(10.15, 4.5, 0, 0.25, 0.875);
      mover(10, 4).target = 1; SD.debug.step(1000); out.doorOpen = mover(10, 4).open;
      e = ent(9.5, 4.5); C.move(e, 2, 0); out.doorOpenX = e.x;
      SD.world.entities.push(Object.assign(ent(10.5, 4.5), { id: 77, kind: 'enemy' }));
      mover(10, 4).target = 0; SD.debug.step(1000); out.doorHeld = mover(10, 4).open;
      SD.world.entities.length = 0; SD.debug.step(1000); out.doorClosed = mover(10, 4).open;

      // flush secret door (16,7), flush 'n': panel against the north wall face (y = 7)
      e = ent(16.5, 5.5); C.move(e, 0, 3); out.flushStop = e.y;
      hp = C.ray(16.5, 5.5, 1, 0, 1, 0, 10); out.flushRay = hp && [+hp.y.toFixed(3), hp.cx, hp.cy, hp.panel, hp.normal];
      hp = C.ray(16.5, 9.5, 1, 0, -1, 0, 10); out.flushRayBack = hp && +hp.y.toFixed(3);
      hp = C.sweep(16.5, 5.5, 1, 0, 3, 0, 0.1); out.flushSweep = hp && [+hp.y.toFixed(3), hp.cx, hp.cy];
      out.flushLos = C.los(16.5, 6.5, 1, 16.5, 8.5, 1);
      mover(16, 7).target = 1; SD.debug.step(1000); out.flushOpen = mover(16, 7).open;
      e = ent(16.5, 5.5); C.move(e, 0, 3); out.flushPass = e.y;
      out.flushLosOpen = C.los(16.5, 6.5, 1, 16.5, 8.5, 1);
      SD.world.entities.length = 0;
      mover(16, 7).target = 0; SD.debug.step(1000);

      // lift (4,9) carries what stands on it
      const rider = Object.assign(ent(4.5, 9.5), { id: 5, kind: 'enemy' }); SD.world.entities.push(rider);
      mover(4, 9).target = 1; SD.debug.step(500); out.liftMid = [mover(4, 9).z, rider.z, C.floorAt(4.5, 9.5)];
      SD.debug.step(1000); out.liftTop = [mover(4, 9).z, rider.z];
      SD.world.entities.length = 0;
      mover(4, 9).target = 0; SD.debug.step(1500);

      // glass (6,7) blocks until broken; los sees through it, ray reports it
      e = ent(6.5, 6.5); C.move(e, 0, 1); out.glassY = e.y;
      out.losGlass = C.los(6.5, 6.5, 1, 6.5, 8.5, 1);
      const rg = C.ray(6.5, 6.5, 1, 0, 1, 0, 10); out.rayGlass = rg && [rg.glass, rg.cx, rg.cy, +rg.dist.toFixed(3)];
      const sg = C.sweep(6.5, 6.5, 1, 0, 2, 0, 0.1); out.sweepGlass = sg && [sg.glass, +sg.y.toFixed(3)];
      out.broke = SD.engine.breakGlass(6, 7); out.broke2 = SD.engine.breakGlass(6, 7);
      e = ent(6.5, 6.5); C.move(e, 0, 1); out.glassBrokenY = e.y;

      // rays: wall, entity, ignoreId, filter, floor
      let h = C.ray(1.5, 1.5, 0.6, 1, 0, 0, 50); out.rayWall = [+h.dist.toFixed(3), h.cx, h.cy, h.entity];
      const tgt = { id: 9, kind: 'enemy', x: 5.5, y: 1.5, z: 0, radius: 0.3, height: 1 };
      SD.world.entities.push(tgt);
      h = C.ray(1.5, 1.5, 0.6, 1, 0, 0, 50, { entities: true }); out.rayEnt = [h.entity && h.entity.id, +h.dist.toFixed(3), h.cx];
      h = C.ray(1.5, 1.5, 0.6, 1, 0, 0, 50, { entities: true, ignoreId: 9 }); out.rayIgnore = h.entity;
      h = C.ray(1.5, 1.5, 0.6, 1, 0, 0, 50, { entities: true, filter: en => en.kind === 'npc' }); out.rayFilter = h.entity;
      h = C.ray(1.5, 1.5, 1.2, 1, 0, 0, 50, { entities: true }); out.rayOver = h.entity; // above the 1.0 tall target
      h = C.ray(1.5, 1.5, 0.6, 1, 0, 0, 3); out.rayShort = h;
      h = C.ray(1.5, 1.5, 0.6, 1, 0, -1, 50); out.rayFloor = [h.surface, +h.z.toFixed(3), +h.x.toFixed(3)];
      h = C.ray(1.5, 1.5, 0.6, 0, 0, 1, 50); out.rayCeil = [h.surface, +h.z.toFixed(3)];
      h = C.ray(1.5, 4.5, 0.1, 1, 0, 0, 50); out.rayStep = [h.surface, +h.x.toFixed(3)]; // hits the riser's side
      out.near = C.near(5, 1.5, 2).map(x => x.id);
      SD.world.entities.length = 0;

      // swept projectile at 40 u/s never tunnels; big displacements stop at the first wall
      let px = 8.0, tunnel = false, stopped = null;
      for (let i = 0; i < 120; i++) {
        const s = C.sweep(px, 1.5, 1, 40 / 60, 0, 0, 0.1);
        if (s) { stopped = s; break; }
        px += 40 / 60; if (px > 10) tunnel = true;
      }
      out.sweepTunnel = tunnel; out.sweepStop = stopped && [+stopped.x.toFixed(3), stopped.cx, stopped.cy];
      h = C.sweep(1.5, 1.5, 1, 20, 0, 0, 0.1); out.sweepBig = h && +h.x.toFixed(3);
      h = C.sweep(1.5, 1.5, 1, 1, 0, 0, 0.1); out.sweepFree = h;
      h = C.sweep(8.0, 5.0, 1, 4, -4, 0, 0.1); out.sweepDiag = h && [h.cx, h.cy, +h.x.toFixed(2), +h.y.toFixed(2)];
      SD.world.entities.push({ id: 11, kind: 'enemy', x: 5.5, y: 1.5, z: 0, radius: 0.3, height: 1 });
      h = C.sweep(1.5, 1.5, 0.5, 10, 0, 0, 0.1, { entities: true }); out.sweepEnt = h && [h.entity && h.entity.id, +h.x.toFixed(3)];
      h = C.sweep(1.5, 1.5, 0.5, 0, 0, -2, 0.1); out.sweepFloor = h && [h.surface, +h.z.toFixed(3)];
      SD.world.entities.length = 0;

      // line of sight
      out.losOpen = C.los(1.5, 1.5, 1, 8.5, 5.5, 1);
      out.losWall = C.los(5.5, 1.5, 1, 15.5, 1.5, 1);
      out.losDoorClosed = C.los(9.5, 4.5, 1, 12.5, 4.5, 1);
      out.losStage = C.los(1.5, 3.5, 0.2, 8.5, 3.5, 0.2); // low line blocked by the stage

      // path: through the (closed, unlocked) door; not through the locked one
      const p1 = C.path(1.5, 1.5, 16.5, 1.5);
      out.path1 = p1 && p1.length; out.path1Door = !!(p1 && p1.find(c => c.x === 10.5 && c.y === 4.5));
      out.path1Last = p1 && p1[p1.length - 1];
      out.pathLocked = C.path(16.5, 1.5, 15.5, 9.5);
      mover(12, 7).target = 1; mover(12, 7).open = 1;
      const p2 = C.path(16.5, 1.5, 15.5, 9.5); out.pathUnlocked = p2 && p2.length;
      out.pathHigh = C.path(12.5, 3.5, 14.5, 3.5) && C.path(12.5, 3.5, 14.5, 3.5).length; // 1.0 block not walkable onto
      const p3 = C.path(1.5, 6.5, 3.5, 3.5); out.pathStage = p3 && p3.length;      // via the riser
      return out;
    });
    const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;
    check(r.wall.hitWall && near(r.wallX, 1.25), 'wall stop ' + JSON.stringify([r.wall, r.wallX]));
    check(near(r.cornerX, 1.25) && near(r.cornerY, 1.25), 'corner ' + r.cornerX + ',' + r.cornerY);
    check(near(r.slideX, 1.25) && near(r.slideY, 2.9), 'slide along wall ' + r.slideX + ',' + r.slideY);
    check(near(r.riserZ, 0.25) && near(r.riserX, 2.5), 'step up to riser ' + r.riserZ + ' x ' + r.riserX);
    check(near(r.stageZ, 0.5) && near(r.stageX, 3.5), 'step up to stage ' + r.stageZ);
    check(r.high.hitWall && near(r.highX, 13.75) && r.highZ === 0, 'too-high block ' + JSON.stringify([r.highX, r.highZ]));
    check(near(r.jumpZ, 1) && r.jumpX > 14, 'jump onto block ' + r.jumpX + ' ' + r.jumpZ);
    check(near(r.lowX, 13.75), 'low ceiling blocks ' + r.lowX);
    check(JSON.stringify(r.floorAt) === '[0.5,0.25,0]' && r.ceilAt === 0.8 && r.cellAt === 'door', 'floorAt/ceilAt/cellAt ' + JSON.stringify([r.floorAt, r.ceilAt]));
    check(near(r.groundEdge, 0.25), 'groundZ under circle ' + r.groundEdge);
    check(near(r.fastX, 9.75), 'fast move through wall ' + r.fastX);
    check(near(r.doorClosedX, 10.18), 'closed door blocks at its panel ' + r.doorClosedX);
    check(r.rayDoor && near(r.rayDoor[0], 10.43, 0.002) && r.rayDoor[1] === 10 && r.rayDoor[2] === 4 && r.rayDoor[3] === 'wall' && r.rayDoor[4] === true &&
      JSON.stringify(r.rayDoor[5]) === '[-1,0,0]', 'ray hits the door panel ' + JSON.stringify(r.rayDoor));
    check(near(r.rayDoorBack, 10.57, 0.002), 'ray from the other side hits the far panel face ' + r.rayDoorBack);
    check(r.sweepDoor && near(r.sweepDoor[0], 10.33, 0.005) && r.sweepDoor[1] === 10 && r.sweepDoor[2] === 'wall', 'sweep hits the door panel ' + r.sweepDoor);
    check(near(r.sweepDoorInside, 10.33, 0.005), 'sweep from inside the recess ' + r.sweepDoorInside);
    check(r.recessFits, 'can stand in the door recess');
    check(r.doorOpen >= 0.9 && near(r.doorOpenX, 11.5), 'open door passes ' + r.doorOpen + ' ' + r.doorOpenX);
    check(r.doorHeld === 1 && r.doorClosed === 0, 'door holds for occupant then closes ' + r.doorHeld + ' ' + r.doorClosed);
    check(near(r.flushStop, 6.75), 'flush door blocks at the wall face ' + r.flushStop);
    check(r.flushRay && near(r.flushRay[0], 7, 0.002) && r.flushRay[1] === 16 && r.flushRay[2] === 7 && r.flushRay[3] === true &&
      JSON.stringify(r.flushRay[4]) === '[0,-1,0]', 'ray hits the flush face ' + JSON.stringify(r.flushRay));
    check(near(r.flushRayBack, 7.14, 0.002), 'ray from behind hits the back of the flush panel ' + r.flushRayBack);
    check(r.flushSweep && near(r.flushSweep[0], 6.9, 0.005) && r.flushSweep[1] === 16, 'sweep hits the flush face ' + r.flushSweep);
    check(!r.flushLos && r.flushLosOpen && r.flushOpen >= 0.9 && near(r.flushPass, 8.5), 'flush door opens and passes ' + JSON.stringify([r.flushOpen, r.flushPass]));
    check(near(r.liftMid[0], 0.5, 0.02) && near(r.liftMid[1], r.liftMid[0]) && near(r.liftMid[2], r.liftMid[0]), 'lift moving ' + r.liftMid);
    check(r.liftTop[0] === 1 && r.liftTop[1] === 1, 'lift top carries rider ' + r.liftTop);
    check(near(r.glassY, 7.18) && r.losGlass && r.rayGlass[0] === true && r.rayGlass[1] === 6 && r.rayGlass[2] === 7 && near(r.rayGlass[3], 0.93, 0.002),
      'glass blocks at its pane ' + JSON.stringify([r.glassY, r.losGlass, r.rayGlass]));
    check(r.sweepGlass && r.sweepGlass[0] === true && near(r.sweepGlass[1], 7.33, 0.005), 'sweep hits the glass pane ' + r.sweepGlass);
    check(r.broke === true && r.broke2 === false && near(r.glassBrokenY, 7.5), 'broken glass passes ' + r.glassBrokenY);
    check(near(r.rayWall[0], 8.5) && r.rayWall[1] === 10 && r.rayWall[2] === 1 && r.rayWall[3] === null, 'ray wall ' + r.rayWall);
    check(r.rayEnt[0] === 9 && near(r.rayEnt[1], 3.7) && r.rayEnt[2] === null, 'ray entity ' + r.rayEnt);
    check(r.rayIgnore === null && r.rayFilter === null && r.rayOver === null, 'ray ignore/filter/over');
    check(r.rayShort === null, 'ray miss within maxDist returns null');
    check(r.rayFloor[0] === 'floor' && r.rayFloor[1] === 0 && near(r.rayFloor[2], 2.1), 'ray floor ' + r.rayFloor);
    check(r.rayCeil[0] === 'ceil' && r.rayCeil[1] === 2, 'ray ceil ' + r.rayCeil);
    check(r.rayStep[0] === 'wall' && near(r.rayStep[1], 2), 'ray step side ' + r.rayStep);
    check(JSON.stringify(r.near) === '[9]', 'near ' + r.near);
    check(!r.sweepTunnel && r.sweepStop && r.sweepStop[0] <= 9.9 + 1e-3 && r.sweepStop[0] > 9.8 && r.sweepStop[1] === 10, 'sweep tunnel ' + JSON.stringify(r.sweepStop));
    check(near(r.sweepBig, 9.9, 0.005), 'big sweep stops at first wall ' + r.sweepBig);
    check(r.sweepFree === null, 'free sweep returns null');
    check(r.sweepDiag && r.sweepDiag[0] === 10, 'diagonal sweep hits wall column 10 ' + r.sweepDiag);
    check(r.sweepEnt && r.sweepEnt[0] === 11 && near(r.sweepEnt[1], 5.1, 0.01), 'sweep entity ' + r.sweepEnt);
    check(r.sweepFloor && r.sweepFloor[0] === 'floor' && near(r.sweepFloor[1], 0.1, 0.01), 'sweep floor ' + r.sweepFloor);
    check(r.losOpen && !r.losWall && !r.losDoorClosed && !r.losStage, 'los ' + JSON.stringify([r.losOpen, r.losWall, r.losDoorClosed, r.losStage]));
    check(r.path1 > 10 && r.path1Door && r.path1Last.x === 16.5 && r.path1Last.y === 1.5, 'path through door ' + r.path1);
    check(r.pathLocked === null && r.pathUnlocked > 5, 'locked door path ' + r.pathLocked + ' ' + r.pathUnlocked);
    check(r.pathHigh === null || r.pathHigh === undefined, 'path onto too-high block should fail ' + r.pathHigh);
    check(r.pathStage >= 3, 'path onto stage via riser ' + r.pathStage);
    const errs = t.newErrors();
    check(!errs.length, 'page errors: ' + errs.join(' | '));
  } finally { await t.close(); }
};
