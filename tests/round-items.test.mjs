import test from "node:test";
import assert from "node:assert/strict";
import { createTrackBuilder, stageAppend, applyAppend, stageSeal, replayInputs } from "../dist/js/replay.js";
import { canPlaceCell, selectInteraction, applyItemEvent } from "../dist/js/interactions.js";
import { emptySnapshot } from "../dist/js/puzzles.js";
import { simulateStep } from "../dist/js/simulation.js";
import { applyDelta, createHistory, getAt, stageAppend as stageSnapshot, stageBranch } from "../dist/js/history.js";

const point = (x, y) => ({ x, y });
const motion = (from, to = from) => ({ from, to, stopFraction: from.x === to.x && from.y === to.y ? { n: 0n, d: 1n } : { n: 1n, d: 1n } });
const pose = (id, x, y, role = "live") => ({ id, role, position: point(x, y) });
const item = (kind, tick, extra = {}) => ({ kind, tick, itemId: "cell-a", contact: point(400, 400), ...extra });

const room = Object.freeze({
  id: "items", title: "Items", hint: "", bounds: { left: 0, top: 0, right: 2000, bottom: 2000 },
  walls: [], entry: point(1600, 1600),
  machine: { id: "machine", rect: { left: 100, top: 100, right: 300, bottom: 300 }, rewindTicks: 60 },
  exit: { id: "exit", rect: { left: 1800, top: 1800, right: 1900, bottom: 1900 } },
  plates: [], doors: [], passages: [], relays: [], bridges: [], shutters: [],
  cells: [{ id: "cell-a", type: "amber", initialPosition: point(400, 400) }],
  sockets: [{ id: "socket-a", rect: { left: 900, top: 300, right: 1100, bottom: 500 }, accepts: "amber", doorId: "door-a" }],
  movement: { speed: 12, halfWidth: 64, halfHeight: 64, pairInset: 16 },
});

test("U06.1 item events are copied, stored by ending tick, and replayed with actor IDs", () => {
  const builder = createTrackBuilder(7, 0, point(0, 0));
  const original = item("drop", 1, { position: point(400, 400) });
  const delta = stageAppend(builder, 0, motion(point(0, 0), point(1, 0)), original);
  assert.equal(delta.ok, true);
  original.contact.x = 999;
  original.position.x = 998;
  applyAppend(builder, delta.value);
  for (const tick of [1, 2]) {
    const next = stageAppend(builder, tick, motion(point(tick, 0), point(tick + 1, 0)));
    assert.equal(next.ok, true);
    applyAppend(builder, next.value);
  }
  const sealed = stageSeal(builder, { tick: 3, position: point(3, 0) });
  assert.equal(sealed.ok, true);
  assert.deepEqual(sealed.value.itemEvents[0], { kind: "drop", tick: 1, itemId: "cell-a", contact: point(400, 400), position: point(400, 400) });
  assert.equal(Object.isFrozen(sealed.value.itemEvents[0]), true);
  assert.equal(Object.isFrozen(sealed.value.itemEvents[0].position), true);
  const replay = replayInputs([sealed.value], 0);
  assert.equal(replay.ok, true);
  assert.deepEqual(replay.value.itemActions, [{ ...sealed.value.itemEvents[0], actorId: 7 }]);
});

test("U06.2 stageSeal rejects an item event on the activation boundary", () => {
  const builder = createTrackBuilder(2, 0, point(0, 0));
  const delta = stageAppend(builder, 0, motion(point(0, 0), point(1, 0)), item("pickup", 1));
  assert.equal(delta.ok, true);
  applyAppend(builder, delta.value);
  const bad = stageAppend(builder, 1, motion(point(1, 0), point(2, 0)), item("pickup", 2));
  assert.equal(bad.ok, true);
  applyAppend(builder, bad.value);
  const sealed = stageSeal(builder, { tick: 2, position: point(2, 0) });
  assert.equal(sealed.ok, false);
  assert.match(sealed.error.message, /precede activation/);
});

test("U09.4 machine priority, closest ID tie, and blocked socket cues are deterministic", () => {
  const empty = emptySnapshot(room, 0);
  assert.deepEqual(selectInteraction(room, empty.cells, pose(1, 200, 200)), { kind: "rewind" });
  const tieRoom = { ...room, cells: [
    { id: "cell-b", type: "amber", initialPosition: point(450, 400) },
    { id: "cell-a", type: "amber", initialPosition: point(350, 400) },
  ] };
  const tie = emptySnapshot(tieRoom, 0);
  assert.equal(selectInteraction(tieRoom, tie.cells, pose(1, 400, 400)).itemId, "cell-a");
  const carried = { ...empty.cells, "cell-a": { kind: "carried", avatarId: 1 } };
  assert.deepEqual(selectInteraction(room, carried, pose(1, 1000, 400)), { kind: "install", itemId: "cell-a", socketId: "socket-a", contact: point(1000, 400) });
  const occupied = { ...carried, "cell-b": { kind: "installed", socketId: "socket-a" } };
  assert.equal(selectInteraction({ ...room, cells: [...room.cells, { id: "cell-b", type: "amber", initialPosition: point(700, 700) }] }, occupied, pose(1, 1000, 400)).kind, "hold");
});

test("U09.4 drop placement rejects cell overlap and does not mutate state", () => {
  const snapshot = emptySnapshot(room, 0);
  assert.equal(canPlaceCell(room, snapshot.cells, point(400, 400)), false);
  const cells = { ...snapshot.cells, "cell-a": { kind: "carried", avatarId: 1 } };
  assert.equal(canPlaceCell(room, cells, point(400, 400)), true);
  const next = applyItemEvent(room, cells, pose(1, 400, 400), item("drop", 1, { position: point(400, 400) }));
  assert.deepEqual(next["cell-a"], { kind: "ground", position: point(400, 400) });
  assert.deepEqual(cells["cell-a"], { kind: "carried", avatarId: 1 });
});

test("U09.4 replay pickup follows the same relocated cell only while it is in reach", () => {
  const replay = pose(2, 400, 400, "replay");
  const event = item("pickup", 1);
  const movedCell = position => ({ "cell-a": { kind: "ground", position } });
  assert.deepEqual(applyItemEvent(room, movedCell(point(450, 400)), replay, event)?.["cell-a"],
    { kind: "carried", avatarId: replay.id });
  assert.equal(applyItemEvent(room, movedCell(point(496, 400)), replay, event), null,
    "edge contact alone is not reach");
  assert.equal(applyItemEvent(room, { ...movedCell(point(497, 400)),
    "cell-b": { kind: "ground", position: point(390, 400) } }, replay, event), null,
    "a different ground cell cannot serve as the recorded target");
});

test("U09.4 placement checks every reserved floor feature and ignores plate occupancy", () => {
  const position = point(650, 650);
  const rect = { left: 640, top: 640, right: 665, bottom: 665 };
  for (const key of ["walls", "doors", "passages", "bridges", "shutters", "relays", "sockets"]) {
    assert.equal(canPlaceCell({ ...room, [key]: [{ id: "blocked", rect }] }, {}, position), false, key);
  }
  for (const key of ["machine", "exit"]) {
    assert.equal(canPlaceCell({ ...room, [key]: { id: key, rect } }, {}, position), false, key);
  }
  assert.equal(canPlaceCell({ ...room, plates: [{ id: "plate", rect, doorId: "gate" }] }, {}, position), true);
  assert.equal(canPlaceCell(room, {}, point(32, 32)), true);
  assert.equal(canPlaceCell(room, {}, point(31, 32)), false);
});

test("U05.1/U05.2 snapshot history deep-copies cell locations and restores the destination branch", () => {
  const initial = emptySnapshot(room, 0);
  const history = createHistory(room, initial);
  const moved = point(450, 450);
  const delta = stageSnapshot(history, { ...initial, tick: 1, cells: { "cell-a": { kind: "ground", position: moved } } });
  assert.equal(delta.ok, true);
  moved.x = 510;
  applyDelta(history, delta.value);
  assert.deepEqual(getAt(history, 1).value.cells["cell-a"].position, point(450, 450));
  assert.ok(Object.isFrozen(getAt(history, 1).value.cells["cell-a"].position));
  assert.deepEqual(getAt(history, -1).value.cells["cell-a"], initial.cells["cell-a"]);
  const branch = stageBranch(history, 0, getAt(history, 0).value);
  assert.equal(branch.ok, true);
  applyDelta(history, branch.value);
  assert.equal(getAt(history, 1).ok, false);
  assert.deepEqual(getAt(history, 0).value.cells["cell-a"], initial.cells["cell-a"]);
});

test("U07.2 replay item actions apply in ID order and stop atomically on a blocked later action", () => {
  const snapshot = emptySnapshot(room, 0);
  const replay = {
    motions: [
      { id: 2, role: "replay", path: motion(point(400, 400)) },
      { id: 3, role: "replay", path: motion(point(800, 800)) },
    ], births: [], terminals: [],
    itemActions: [
      { ...item("pickup", 1), actorId: 3 },
      { ...item("pickup", 1), actorId: 2 },
    ],
  };
  const result = simulateStep({ room, snapshot, avatars: [pose(1, 1600, 1600), pose(2, 400, 400, "replay"), pose(3, 800, 800, "replay")], liveCommand: { direction: "idle", actionPressed: false }, replay });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.blockerKind, "item");
  assert.equal(result.failure.blockerId, "cell-a");
  assert.equal(result.failure.affectedId, 3);
  assert.deepEqual(result.failure.snapshot.cells["cell-a"], { kind: "ground", position: point(400, 400) }, "failure retains pre-action state");
});

test("U07.2 a replay's pickup takes priority over a simultaneous live pickup", () => {
  const snapshot = emptySnapshot(room, 0);
  const live = pose(1, 480, 400);
  const earlier = pose(2, 320, 400, "replay");
  assert.equal(selectInteraction(room, snapshot.cells, live).kind, "pickup");
  const replay = {
    motions: [{ id: earlier.id, role: "replay", path: motion(earlier.position) }],
    births: [], terminals: [],
    itemActions: [{ ...item("pickup", 1), actorId: earlier.id }],
  };
  const result = simulateStep({ room, snapshot, avatars: [live, earlier],
    liveCommand: { direction: "idle", actionPressed: true }, replay });
  assert.equal(result.kind, "success");
  assert.deepEqual(result.nextSnapshot.cells["cell-a"], { kind: "carried", avatarId: earlier.id });
  assert.equal(result.liveItemEvent, undefined);
});
