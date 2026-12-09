import test from "node:test";
import assert from "node:assert/strict";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset as campaignAsset } from "../dist/js/rooms.js";
import { powerUp } from "../dist/js/rooms/powerUp.js";
import { withEdgeDoors } from "../dist/js/doorways.js";
import { KeyboardInput } from "../dist/js/input.js";
import { resolveLiveMotion, avatarFootprint, firstSolidPenetration, firstPairConflict, validMotion } from "../dist/js/geometry.js";
import { scaleRoom } from "../dist/js/coordinates.js";
import { resolvePaint } from "../dist/js/paint.js";
import { emptySnapshot } from "../dist/js/puzzles.js";
import { createHistory, getAt, stageAppend, stageBranch, applyDelta } from "../dist/js/history.js";
import { createSession } from "../dist/js/session.js";
import { buildScene } from "../dist/js/presentation.js";

const levelAsset = {
  order: [...campaignAsset.order, powerUp.id],
  rooms: { ...campaignAsset.rooms, [powerUp.id]: withEdgeDoors(powerUp) },
};
const loaded = loadLevelPack(levelAsset);
assert.equal(loaded.ok, true, JSON.stringify(loaded.error));
const pack = loaded.value;
const room = pack.rooms.find(room => room.id === "power-up");
const unit = room.coordinateScale;
const pose = (x, y, id = 1, role = "live") => ({ id, role, position: { x: x * unit, y: y * unit } });
const path = (from, to) => ({ id: from.id, role: from.role,
  path: { from: from.position, to: to.position, stopFraction: { n: 1n, d: 1n } } });
const press = (input, code, down = true, time = 0) => {
  const record = input.captureKey({ code, type: down ? "keydown" : "keyup" }, time);
  if (record) input.enqueueHostEvent(record);
};

test("R36 aliases remain active until both physical keys release and opposites cancel", () => {
  const input = new KeyboardInput();
  press(input, "KeyW"); press(input, "ArrowUp"); press(input, "KeyD");
  assert.equal(input.commandForStep(1).direction, "north-east");
  press(input, "KeyW", false);
  assert.equal(input.commandForStep(2).direction, "north-east");
  press(input, "KeyS");
  assert.equal(input.commandForStep(3).direction, "east");
  press(input, "ArrowUp", false);
  assert.equal(input.commandForStep(4).direction, "south-east");
  input.focusLost();
  assert.equal(input.commandForStep(5).direction, "idle");
});

test("R38 touch and keyboard share timestamp boundaries and action coalescing", () => {
  const input = new KeyboardInput();
  input.setEpoch(0);
  input.setTouchDirection("south-west", 49000);
  press(input, "KeyD", true, 49000);
  press(input, "TouchAction", true, 49000); press(input, "Space", true, 49000);
  assert.equal(input.commandForStep(2).direction, "idle");
  assert.deepEqual(input.commandForStep(3), { direction: "south", actionPressed: true });
  input.transition("rewound");
  assert.equal(input.commandForStep(4).actionPressed, false);
  press(input, "TouchAction", false); press(input, "TouchAction");
  assert.equal(input.commandForStep(5).actionPressed, true);
});

test("R37 R41 eight directions have normalized 18-unit speed and valid integer paths", () => {
  const clear = { ...room, passages: [] };
  for (const direction of ["north","south","east","west","north-east","north-west","south-east","south-west"]) {
    const start = pose(1800, 1200);
    const motion = resolveLiveMotion(clear, start, direction, []);
    const length = Math.hypot(motion.to.x-motion.from.x, motion.to.y-motion.from.y)/unit;
    assert.ok(Math.abs(length/18-1) < .0001, direction);
    assert.ok(validMotion(motion));
  }
});

test("R37 diagonal sweeps stop at walls and corners without penetration", () => {
  const clear = { ...room, passages: [] };
  const start = pose(1000, 1000);
  for (const rect of [
    { left: 1070*unit, right: 1080*unit, top: 0, bottom: 3000*unit },
    { left: 1070*unit, right: 1080*unit, top: 1070*unit, bottom: 1080*unit },
  ]) {
    const motion = resolveLiveMotion(clear, start, "south-east", [{ id:"wall",kind:"wall",rect }]);
    assert.equal(firstSolidPenetration(motion, avatarFootprint(start, room), rect), null);
    assert.ok(motion.to.x < 1013*unit);
  }
});

test("R37 high-speed diagonal pair crossings report exact swept conflict", () => {
  const a = path(pose(500,500),pose(900,900));
  const b = path(pose(900,500,2,"replay"),pose(500,900,2,"replay"));
  const conflict = firstPairConflict(room,[a,b]);
  assert.ok(conflict);
  assert.ok(conflict.fraction.n > 0n && conflict.fraction.n < conflict.fraction.d);
});

test("R37 diagonal passages use the permitted normal rather than x-first inference", () => {
  const start = pose(1000,1000);
  const rect = { left: 900*unit, right: 1100*unit, top: 900*unit, bottom: 1100*unit };
  const clear = { ...room, passages:[{id:"north",rect,allowedDirection:"north"}] };
  assert.notDeepEqual(resolveLiveMotion(clear,start,"north-east",[]).to,start.position);
  assert.deepEqual(resolveLiveMotion(clear,start,"south-east",[]).to,start.position);
  assert.deepEqual(resolveLiveMotion(clear,start,"east",[]).to,start.position);
});

test("R39 all canonical doorways are edge-aligned and entry footprints have four-unit clearance", () => {
  for (const definition of pack.rooms) {
    assert.equal(definition.entryDoor.rect.left, definition.bounds.left);
    if(definition.exitDoor.inward==="south") assert.equal(definition.exitDoor.rect.top,definition.bounds.top);
    else assert.equal(definition.exitDoor.rect.right, definition.bounds.right);
    assert.equal(definition.entry.x-definition.movement.halfWidth-definition.bounds.left,4*unit);
    assert.equal(definition.movement.speed/unit,18);
  }
  const normalized = scaleRoom(room,1/unit);
  assert.equal(normalized.coordinateScale,1);
  assert.equal(normalized.cells[0].initialPosition.x,levelAsset.rooms["power-up"].cells[0].initialPosition.x);
});

test("R39 entry blocks simulation and stale animation acknowledgments cannot advance", () => {
  const session = createSession(pack, room).value;
  const entry = session.readView().presentation;
  assert.equal(entry.durationMs,300);
  session.step({direction:"east",actionPressed:true});
  assert.equal(session.readView().tick,0);
  session.restart();
  session.finishPresentation(entry.phase,entry.generation);
  assert.equal(session.readView().mode,"entering");
  const fresh = session.readView().presentation;
  session.finishPresentation(fresh.phase,fresh.generation);
  assert.equal(session.readView().mode,"playing");
});

test("R40 paint emits exactly 100 distance-spaced prints then stops, including diagonal travel", () => {
  const clear = { ...room, paintPatches:[] };
  const from = pose(0,0), to = pose(6400,0);
  const snapshot = { ...emptySnapshot(clear,0),paint:{1:{percent:100,distance:0,rightFoot:false}} };
  const result = resolvePaint(clear,snapshot,[to],[path(from,to)]);
  assert.equal(result.paint[1].percent,0);
  assert.equal(result.paintMarks.marks.length,100);
  assert.equal(result.paintMarks.marks[0].position.x,64*unit);
  assert.equal(result.paintMarks.marks[99].position.x,6400*unit);
  const diagonal = pose(64/Math.SQRT2,64/Math.SQRT2);
  diagonal.position.x=Math.round(diagonal.position.x); diagonal.position.y=Math.round(diagonal.position.y);
  const small = resolvePaint(clear,snapshot,[diagonal],[path(from,diagonal)]);
  assert.equal(small.paint[1].percent,99);
  const wait = resolvePaint(clear,{...snapshot,...result},[to],[path(to,to)]);
  assert.equal(wait.paintMarks,result.paintMarks);
});

test("R40 patch refill, retirement marks, historical restoration and branch replacement are immutable", () => {
  const inside = pose(300,1280);
  let snapshot = { ...emptySnapshot(room,0), ...resolvePaint(room,emptySnapshot(room,0),[inside]) };
  assert.equal(snapshot.paint[1].percent,100);
  const outside = pose(600,1280);
  const painted = resolvePaint(room,snapshot,[outside],[path(inside,outside)]);
  assert.ok(painted.paintMarks.marks.length>0);
  const history=createHistory(room,snapshot);
  const append=stageAppend(history,{...snapshot,...painted,tick:1});
  assert.equal(append.ok,true);applyDelta(history,append.value);
  const old=getAt(history,0).value;
  assert.equal(old.paint[1].percent,100);
  assert.equal(old.paintMarks,undefined);
  const retired=resolvePaint({...room,paintPatches:[]},{...snapshot,...painted},[],[path(outside,pose(900,1280))]);
  assert.deepEqual(Object.keys(retired.paint),[]);
  assert.ok(retired.paintMarks);
  const branch=stageBranch(history,0,old);applyDelta(history,branch.value);
  assert.equal(getAt(history,0).value.paintMarks,undefined);
  assert.deepEqual(Object.keys(getAt(history,-1).value.paint??{}),[]);
});

test("R40 R38 fractional fixed-point positions produce correct interaction cues without BigInt errors", () => {
  const session=createSession(pack,room).value;
  const view=session.readView();
  const actor=pose(1024.5,1280.25);
  const scene=buildScene({...view,mode:"playing",presentation:undefined,avatars:[actor]}, {width:360,height:240});
  assert.match(scene.interactionCue,/pick up/);
});
