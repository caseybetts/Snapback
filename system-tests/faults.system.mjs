import test from "node:test";
import assert from "node:assert/strict";
import { createSession } from "../dist/js/session.js";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { createTrackBuilder, stageAppend, applyAppend, stageSeal } from "../dist/js/replay.js";
import { heldPlates, reconcileDoors } from "../dist/js/puzzles.js";
import { buildScene, renderFrame } from "../dist/js/presentation.js";

const p = (x, y) => ({ x, y });
const r = (left, top, right, bottom) => ({ left, top, right, bottom });
const m = (from, to = from, stopFraction = from.x === to.x && from.y === to.y
  ? { n: 0n, d: 1n } : { n: 1n, d: 1n }) => ({ from, to, stopFraction });
const cmd = (direction = "idle", actionPressed = false) => ({ direction, actionPressed });

function room({ entry = p(3, 10), speed = 5, halfWidth = 1, halfHeight = 1, pairInset = 0,
  wall, doors = [{ id: "door-a", rect: r(7, 0, 9, 20), initialOpen: false }],
  plates = [{ id: "plate-a", rect: r(2, 9, 4, 11), doorId: "door-a" }],
  machine = r(22, 1, 26, 5), machineCenter = p(24, 3), exit = r(26, 9, 29, 11) } = {}) {
  const asset = { order: ["fault-room"], rooms: { "fault-room": {
    id: "fault-room", title: "Fault room", hint: "System fixture",
    bounds: r(0, 0, 30, 20), walls: wall ? [{ id: "wall-test", rect: wall }] : [], entry,
    machine: { id: "machine", rect: machine, activationCenter: machineCenter, rewindSeconds: 100 },
    exit: { id: "exit", rect: exit }, plates, doors,
    movement: { speed, halfWidth, halfHeight, pairInset },
  } } };
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, loaded.ok ? "" : JSON.stringify(loaded.error));
  const created = createSession(loaded.value);
  assert.equal(created.ok, true, created.ok ? "" : JSON.stringify(created.error));
  return created.value;
}

function track(id, startTick, start, motions, activation = motions.at(-1)?.to ?? start) {
  const builder = createTrackBuilder(id, startTick, start);
  for (let i = 0; i < motions.length; i++) {
    const staged = stageAppend(builder, startTick + i, motions[i]);
    assert.equal(staged.ok, true, staged.ok ? "" : staged.error.message);
    applyAppend(builder, staged.value);
  }
  const sealed = stageSeal(builder, { tick: startTick + motions.length, position: activation });
  assert.equal(sealed.ok, true, sealed.ok ? "" : sealed.error.message);
  return sealed.value;
}

function injectAtCurrentTick(session, tracks) {
  const a = session.attempt;
  a.tracks.push(...tracks);
  const live = a.avatars.find(v => v.role === "live");
  const roster = [{ id: a.liveId, role: "live", position: live.position },
    ...tracks.map(t => ({ id: t.id, role: "replay", position: t.startPosition }))];
  const held = heldPlates(a.room, roster);
  const state = reconcileDoors(a.room, a.snapshot, roster, held);
  a.avatars = roster;
  a.snapshot = { ...a.snapshot, ...state };
  a.history.snapshots.set(a.tick, a.snapshot);
}

const scene = s => buildScene(s.readView(), { width: 640, height: 480 });

function hasFailureMarker(strokes, avatar, movement, margin) {
  const x = avatar.position.x - movement.halfWidth - margin;
  const y = avatar.position.y - movement.halfHeight - margin;
  return strokes.some(c => c.path.kind === "roundRect" && c.path.args[0] === x && c.path.args[1] === y &&
    c.path.args[2] === movement.halfWidth * 2 + margin * 2 &&
    c.path.args[3] === movement.halfHeight * 2 + margin * 2);
}

// A small Canvas 2D recording double: it keeps the geometry and stroke color
// sent by the production renderer so system assertions cover actual drawing.
function recordingCanvas() {
  const calls = [];
  let path;
  const ctx = {
    measureText(text) { return { width: text.length * 6 }; },
    canvas: { width: 640, height: 480 },
    roundRect(...args) { path = { kind: "roundRect", args }; },
    rect(...args) { path = { kind: "rect", args }; },
    stroke() { calls.push({ color: this.strokeStyle, path }); },
    strokeRect(...args) { calls.push({ color: this.strokeStyle, path: { kind: "strokeRect", args } }); },
  };
  for (const name of ["setTransform", "clearRect", "fillRect", "beginPath", "fill", "arc", "ellipse", "fillText",
    "save", "restore", "clip", "moveTo", "lineTo", "quadraticCurveTo", "translate", "setLineDash"])
    ctx[name] = () => {};
  const fields = new Map();
  const document = {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, { textContent: "", hidden: false, setAttribute() {} });
      return fields.get(id);
    },
  };
  const hud = { ownerDocument: document };
  return { ctx, hud, calls };
}

function renderedStrokes(s) {
  const recording = recordingCanvas();
  renderFrame(recording.ctx, recording.hud, scene(s), 1);
  return recording.calls.filter(call => call.color === "#ff526f");
}

test("S05: live release defers door closure until the avatar clears the doorway", () => {
  const s = room({ plates: [
    { id: "plate-a", rect: r(2, 9, 4, 11), doorId: "door-a" },
    { id: "plate-b", rect: r(17, 9, 19, 11), doorId: "door-a" },
  ] });
  assert.equal(s.step(cmd("east")), "none");
  assert.deepEqual(s.readView().avatars[0].position, p(8, 10));
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: true, deferred: true });
  assert.equal(scene(s).doors[0].deferred, true);
  assert.equal(s.step(cmd("east")), "none");
  assert.deepEqual(s.readView().avatars[0].position, p(13, 10));
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: false, deferred: false });
});

test("S05: replay can clear a deferred doorway while another door changes", () => {
  const s = room({
    entry: p(22, 15),
    doors: [
      { id: "door-a", rect: r(7, 0, 9, 20), initialOpen: false },
      { id: "door-b", rect: r(14, 14, 16, 16), initialOpen: false },
    ],
    plates: [
      { id: "plate-a", rect: r(2, 9, 4, 11), doorId: "door-a" },
      { id: "plate-b", rect: r(21, 14, 23, 16), doorId: "door-b" },
    ],
  });
  const replay = track(2, 1, p(3, 10), [
    m(p(3, 10), p(8, 10)), m(p(8, 10), p(13, 10)), m(p(13, 10), p(18, 10)),
    m(p(18, 10), p(18, 3)), m(p(18, 3), p(23, 3)),
  ]);
  s.attempt.tracks.push(replay);
  assert.equal(s.step(cmd()), "none"); // replay appears on plate-a
  assert.equal(s.readView().snapshot.doors["door-b"].open, true);
  assert.equal(s.step(cmd("east")), "none"); // replay enters door-a; live releases plate-b
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: true, deferred: true });
  assert.deepEqual(s.readView().snapshot.doors["door-b"], { open: false, deferred: false });
  assert.equal(s.step(cmd()), "none"); // replay clears door-a
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: false, deferred: false });
  assert.equal(s.readView().mode, "playing");
});

test("S05: a replay hitting an already closed door freezes and renders both blocker and affected avatar", () => {
  const s = room({ entry: p(3, 15), plates: [] });
  injectAtCurrentTick(s, [track(2, 0, p(3, 10), [
    m(p(3, 10), p(8, 10)), m(p(8, 10), p(13, 10)), m(p(13, 10), p(13, 3)),
    m(p(13, 3), p(23, 3)),
  ])]);
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: false, deferred: false });
  assert.equal(s.step(cmd()), "broken");
  const view = s.readView();
  assert.equal(view.failure.blockerKind, "door");
  assert.equal(view.failure.blockerId, "door-a");
  assert.equal(view.failure.affectedId, 2);
  assert.deepEqual(view.failure.avatars.find(a => a.id === 2).position, p(6, 10));
  const redStrokes = renderedStrokes(s);
  assert.ok(redStrokes.some(c => c.path.kind === "roundRect" && c.path.args[0] === 7 && c.path.args[1] === 0),
    "renderFrame must highlight the blocking door");
  assert.ok(hasFailureMarker(redStrokes, view.failure.avatars.find(a => a.id === 2), view.room.movement, 32),
    "renderFrame must outline the affected replay at its frozen contact pose");

  const frozen = s.readView();
  assert.equal(s.step(cmd("west", true)), "none");
  assert.deepEqual(s.readView(), frozen, "simulation time and failure view remain frozen until restart");
  assert.equal(s.restart(), "restarted");
  assert.equal(s.readView().mode, "playing");
  assert.equal(s.readView().tick, 0);
  assert.deepEqual(s.readView().avatars.map(a => ({ id: a.id, role: a.role, position: a.position })),
    [{ id: 1, role: "live", position: p(3, 15) }]);
  assert.equal(s.attempt.tracks.length, 0);
  assert.equal(s.readView().failure, undefined);
});

test("S05: a solid wall blocks a recorded route", () => {
  const s = room({ entry: p(3, 15), wall: r(7, 9, 9, 11), doors: [], plates: [] });
  injectAtCurrentTick(s, [track(7, 0, p(3, 10), [
    m(p(3, 10), p(13, 10)), m(p(13, 10), p(18, 10)), m(p(18, 10), p(18, 3)),
    m(p(18, 3), p(23, 3)),
  ])]);
  assert.equal(s.step(cmd()), "broken");
  assert.equal(s.readView().failure.blockerKind, "wall");
  assert.equal(s.readView().failure.blockerId, "wall-test");
  assert.equal(s.readView().failure.affectedId, 7);
});

test("S06: a shallow avatar graze is allowed", () => {
  const s = room({ speed: 10, halfWidth: 2, halfHeight: 2, pairInset: 1, doors: [], plates: [] });
  injectAtCurrentTick(s, [track(2, 0, p(8, 12), [
    m(p(8, 12)), m(p(8, 12), p(8, 3)), m(p(8, 3), p(24, 3)),
  ])]);
  assert.equal(s.step(cmd("east")), "none");
  assert.equal(s.readView().mode, "playing");
  assert.deepEqual(s.readView().avatars.find(a => a.id === 1).position, p(13, 10));
  assert.equal(s.readView().failure, undefined);
});

test("S06: two recorded avatars crossing head-on freeze as an ordered replay pair", () => {
  const s = room({ entry: p(3, 17), doors: [], plates: [] });
  const lowerId = track(2, 0, p(3, 10), [
    m(p(3, 10), p(13, 10)), m(p(13, 10), p(13, 15)), m(p(13, 15), p(23, 15)),
  ]);
  const higherId = track(7, 0, p(13, 10), [
    m(p(13, 10), p(3, 10)), m(p(3, 10), p(3, 15)), m(p(3, 15), p(23, 15)),
  ]);
  injectAtCurrentTick(s, [higherId, lowerId]);
  assert.equal(s.step(cmd()), "broken");
  const failure = s.readView().failure;
  assert.equal(failure.blockerKind, "avatar");
  assert.equal(failure.affectedId, 2);
  assert.equal(failure.blockerId, 7);
  assert.equal(failure.affectedRole, "replay");
  assert.equal(failure.tick, 0);
  assert.ok(failure.fraction.n > 0n && failure.fraction.n < failure.fraction.d);
  assert.deepEqual(failure.avatars.map(a => a.id), [1, 2, 7]);
});

function headOn({ exit = false } = {}) {
  const machine = exit ? r(22, 1, 26, 5) : r(11, 8, 15, 12);
  const machineCenter = exit ? p(24, 3) : p(13, 10);
  const s = room({ speed: 10, halfWidth: 2, halfHeight: 2, pairInset: 1, doors: [], plates: [],
    machine, machineCenter, exit: exit ? r(11, 8, 15, 12) : r(26, 9, 29, 11) });
  const route = exit
    ? [m(p(13, 10), p(3, 10)), m(p(3, 10), p(8, 10)), m(p(8, 10), p(8, 3)), m(p(8, 3), p(24, 3))]
    : [m(p(13, 10), p(3, 10)), m(p(3, 10), p(8, 10)), m(p(8, 10), p(13, 10))];
  injectAtCurrentTick(s, [track(2, 0, p(13, 10), route, machineCenter)]);
  return s;
}

test("S06: a direct head-on replay collision freezes at contact and takes precedence over exit", () => {
  const s = headOn({ exit: true });
  assert.equal(s.step(cmd("east")), "broken");
  const failure = s.readView().failure;
  assert.equal(failure.blockerKind, "avatar");
  assert.equal(failure.affectedId, 2);
  assert.equal(failure.blockerId, 1);
  assert.ok(failure.fraction.n > 0n && failure.fraction.n < failure.fraction.d);
  assert.equal(s.readView().mode, "broken", "live exit contact cannot override the collision");
  const redStrokes = renderedStrokes(s);
  assert.ok(hasFailureMarker(redStrokes, failure.avatars.find(a => a.id === failure.affectedId), s.readView().room.movement, 32),
    "renderer outlines the affected replay");
  assert.ok(hasFailureMarker(redStrokes, failure.avatars.find(a => a.id === failure.blockerId), s.readView().room.movement, 26),
    "renderer also marks the blocking live avatar");
});

