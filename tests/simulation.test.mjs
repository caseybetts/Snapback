import test from "node:test";
import assert from "node:assert/strict";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { fixturePacks, levelAsset } from "../scripts/baseline-fixtures.mjs";
import { simulateStep, validateLanding } from "../dist/js/simulation.js";
import { avatarFootprint, contains, firstPositiveOverlap, overlapsInterior, pairHitbox, resolveLiveMotion } from "../dist/js/geometry.js";
import { canActivate, heldPlates, liveAtExit, reconcileDoors, validTerminal } from "../dist/js/puzzles.js";

const loaded = loadLevelPack(levelAsset);
assert.equal(loaded.ok, true);
const rooms = loaded.value.rooms;
const room = rooms.find(candidate => candidate.id === "crossing");
const pose = (id, role, x, y) => ({ id, role, position: { x, y } });
const stationary = (id, role, x, y) => ({
  id, role, path: { from: { x, y }, to: { x, y }, stopFraction: { n: 0n, d: 1n } },
});
const snapshot = (tick = 0, doorOpen = false, deferred = false) => ({
  tick, heldPlateIds: [], doors: { "door-upper": { open: doorOpen, deferred } }, cells: {},
});
const replayNone = { motions: [], births: [], terminals: [] };

test("U08.1 footprint geometry treats edge contact as clear and applies inset only to pair hitboxes", () => {
  const a = { left: 0, top: 0, right: 10, bottom: 10 };
  const edge = { left: 10, top: 0, right: 20, bottom: 10 };
  const oneUnitIn = { left: 9, top: 0, right: 20, bottom: 10 };
  assert.equal(overlapsInterior(a, edge), false);
  assert.equal(overlapsInterior(a, oneUnitIn), true);
  assert.equal(contains(a, { left: 0, top: 0, right: 10, bottom: 10 }), true);
  const smallRoom = { ...room, movement: { ...room.movement, halfWidth: 2, halfHeight: 3, pairInset: 1 } };
  const box = avatarFootprint(pose(1, "live", 20, 30), smallRoom);
  assert.deepEqual(box, { left: 18, right: 22, top: 27, bottom: 33 });
  assert.deepEqual(pairHitbox(box, 1), { left: 19, right: 21, top: 28, bottom: 32 });
});

test("U08.3 selected sweep: centers 0 to 4 and 4 to 0 first overlap at 1/4", () => {
  const a = { from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  const b = { from: { x: 4, y: 0 }, to: { x: 0, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  const boxA = { left: -1, right: 1, top: -1, bottom: 1 };
  const boxB = { left: 3, right: 5, top: -1, bottom: 1 };
  const actual = firstPositiveOverlap(a, boxA, b, boxB);
  assert.equal(actual.n * 4n, actual.d);
});

test("U08.3 stopped replay uses the stationary remainder when another path reaches its endpoint", () => {
  const stopped = { from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, stopFraction: { n: 1n, d: 2n } };
  const crossing = { from: { x: 6, y: 0 }, to: { x: 2, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  const a = { left: -1, right: 1, top: -1, bottom: 1 };
  const b = { left: 5, right: 7, top: -1, bottom: 1 };
  const actual = firstPositiveOverlap(stopped, a, crossing, b);
  assert.equal(actual.n * 2n, actual.d);
});

test("U08.3 isolated tangency is safe, endpoint touch is safe, and next-step inward contact is fraction zero", () => {
  const stationaryBox = { left: 3, right: 5, top: -1, bottom: 1 };
  const movingBox = { left: -1, right: 1, top: -1, bottom: 1 };
  const tangent = { from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  const opposing = { from: { x: 4, y: 0 }, to: { x: 4, y: 4 }, stopFraction: { n: 1n, d: 1n } };
  assert.equal(firstPositiveOverlap(tangent, movingBox, opposing, stationaryBox), null);

  const first = { from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  const endpointBox = { left: 3, right: 5, top: -1, bottom: 1 };
  assert.equal(firstPositiveOverlap(first, movingBox, { from: { x: 4, y: 0 }, to: { x: 4, y: 0 }, stopFraction: { n: 0n, d: 1n } }, endpointBox), null);
  const next = { from: { x: 2, y: 0 }, to: { x: 4, y: 0 }, stopFraction: { n: 1n, d: 1n } };
  assert.equal(firstPositiveOverlap(next, { left: 1, right: 3, top: -1, bottom: 1 },
    { from: { x: 4, y: 0 }, to: { x: 4, y: 0 }, stopFraction: { n: 0n, d: 1n } }, endpointBox).n, 0n);
});

test("U09.1 plates, half-overlap activation, terminal matching, and live-only exit predicate", () => {
  const plate = room.plates[0].rect;
  const edgePose = pose(1, "live", plate.left - room.movement.halfWidth, (plate.top + plate.bottom) / 2);
  assert.equal(heldPlates(room, [edgePose]).has("plate-upper"), false);
  const overlapPose = pose(1, "live", edgePose.position.x + 1, edgePose.position.y);
  assert.equal(heldPlates(room, [overlapPose]).has("plate-upper"), true);

  const machine = room.machine.rect;
  const fitCenter = { x: machine.left + room.movement.halfWidth, y: (machine.top + machine.bottom) / 2 };
  const contained = pose(1, "live", fitCenter.x, fitCenter.y);
  const halfway = pose(1, "live", machine.left, fitCenter.y);
  const outside = pose(1, "live", machine.left - 1, fitCenter.y);
  assert.equal(canActivate(room, contained, true), true);
  assert.equal(canActivate(room, contained, false), false);
  assert.equal(canActivate(room, halfway, true), true);
  assert.equal(canActivate(room, outside, true), false);
  assert.equal(canActivate(room, pose(1, "replay", fitCenter.x, fitCenter.y), true), false);

  const terminal = { id: 2, tick: 30, position: { x: (machine.left + machine.right) / 2, y: (machine.top + machine.bottom) / 2 } };
  const finalReplay = pose(2, "replay", terminal.position.x, terminal.position.y);
  assert.equal(validTerminal(room, terminal, finalReplay), true);
  assert.equal(validTerminal(room, { ...terminal, id: 3 }, finalReplay), false);
  assert.equal(validTerminal(room, { ...terminal, position: { ...terminal.position, x: terminal.position.x + 1 } }, finalReplay), false);
  assert.equal(liveAtExit(room, pose(2, "replay", room.exit.rect.left, (room.exit.rect.top + room.exit.rect.bottom) / 2)), false);
  assert.equal(liveAtExit(room, pose(1, "live", room.exit.rect.left, (room.exit.rect.top + room.exit.rect.bottom) / 2)), true);
});

test("U08.2 selected half-tick clipping and legal wall-edge travel", () => {
  const custom = { ...room, movement: { ...room.movement, speed: 8, halfWidth: 1, halfHeight: 1 } };
  const wall = { id: "test-wall", kind: "wall", rect: { left: 5, right: 8, top: -2, bottom: 2 } };
  const clipped = resolveLiveMotion(custom, pose(1, "live", 0, 0), "east", [wall]);
  assert.deepEqual(clipped.to, { x: 4, y: 0 });
  assert.equal(clipped.stopFraction.n * 2n, clipped.stopFraction.d);
  const alongEdge = resolveLiveMotion(custom, pose(1, "live", 0, -3), "east", [wall]);
  assert.deepEqual(alongEdge.to, { x: 8, y: -3 });
});

test("U07.2 terminal retirement precedes a same-boundary birth at the retired replay position", () => {
  const machine = { x: (room.machine.rect.left + room.machine.rect.right) / 2, y: (room.machine.rect.top + room.machine.rect.bottom) / 2 };
  const retiredId = 2;
  const start = { x: machine.x - 8, y: machine.y };
  const input = {
    room, snapshot: snapshot(10), avatars: [pose(1, "live", 2 * 256, 5 * 256), pose(retiredId, "replay", start.x, start.y)],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: {
      motions: [{ id: retiredId, role: "replay", path: { from: start, to: machine, stopFraction: { n: 1n, d: 1n } } }],
      terminals: [{ id: retiredId, tick: 11, position: machine }],
      births: [pose(3, "replay", machine.x, machine.y)],
    },
  };
  const result = simulateStep(input);
  assert.equal(result.kind, "success");
  assert.deepEqual(result.nextAvatars.map(a => a.id), [1, 3]);
});

test("U07.2 validates final replay approach against a wall before honoring retirement", () => {
  const wallRoom = { ...room, walls: [...room.walls, { id: "terminal-wall", rect: { left: 580, right: 620, top: 7 * 256, bottom: 9 * 256 } }] };
  const start = { x: 2 * 256, y: 8 * 256 };
  const end = { x: start.x + 8, y: start.y };
  const result = simulateStep({
    room: wallRoom, snapshot: snapshot(0), avatars: [pose(1, "live", 2 * 256, 5 * 256), pose(2, "replay", start.x, start.y)],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: { motions: [{ id: 2, role: "replay", path: { from: start, to: end, stopFraction: { n: 1n, d: 1n } } }],
      terminals: [{ id: 2, tick: 1, position: end }], births: [] },
  });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.blockerId, "terminal-wall");
});

for (const role of ["live", "replay"]) {
  test(`U09.2 open door holds while ${role} occupies it, then closes after clearance`, () => {
    const door = room.doors[0].rect;
    const insideX = Math.floor((door.left + door.right) / 2);
    const insideY = Math.floor((door.top + door.bottom) / 2);
    const outsideY = 2 * 256;
    const firstAvatars = role === "live"
      ? [pose(1, "live", insideX, insideY)]
      : [pose(1, "live", 2 * 256, 5 * 256), pose(2, "replay", insideX, insideY)];
    const held = reconcileDoors(room, snapshot(0, true), firstAvatars, new Set());
    assert.deepEqual(held.doors["door-upper"], { open: true, deferred: true });
    const clearAvatars = role === "live"
      ? [pose(1, "live", 2 * 256, outsideY)]
      : [pose(1, "live", 2 * 256, 5 * 256), pose(2, "replay", insideX, outsideY)];
    const clear = reconcileDoors(room, { ...snapshot(1, true, true), ...held }, clearAvatars, new Set());
    assert.deepEqual(clear.doors["door-upper"], { open: false, deferred: false });
  });
}

test("U07.1 and U09.2 replay crossing a closed door breaks at exact first penetration", () => {
  const door = room.doors[0].rect;
  const from = { x: door.left - 64, y: 5 * 256 };
  const to = { x: from.x + 8, y: from.y };
  const result = simulateStep({
    room, snapshot: snapshot(), avatars: [pose(1, "live", 2 * 256, 5 * 256), pose(2, "replay", from.x, from.y)],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: { motions: [{ id: 2, role: "replay", path: { from, to, stopFraction: { n: 1n, d: 1n } } }], births: [], terminals: [] },
  });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.blockerKind, "door");
  assert.equal(result.failure.blockerId, "door-upper");
  assert.equal(result.failure.fraction.n, 0n);
});

test("U07.1 selects the earliest solid contact and uses blocker ID for equal-time ties", () => {
  const narrowRoom = { ...room, movement: { ...room.movement, halfWidth: 1, halfHeight: 1, pairInset: 0 },
    walls: [
      { id: "later", rect: { left: 1006, right: 1010, top: 1398, bottom: 1402 } },
      { id: "z-tie", rect: { left: 1004, right: 1010, top: 1398, bottom: 1402 } },
      { id: "a-tie", rect: { left: 1004, right: 1010, top: 1398, bottom: 1402 } },
    ] };
  const from = { x: 1000, y: 1400 }, to = { x: 1008, y: 1400 };
  const result = simulateStep({ room: narrowRoom, snapshot: snapshot(), avatars: [pose(1, "live", 512, 1280), pose(2, "replay", from.x, from.y)],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: { motions: [{ id: 2, role: "replay", path: { from, to, stopFraction: { n: 1n, d: 1n } } }], births: [], terminals: [] } });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.blockerId, "a-tie");
  assert.equal(result.failure.fraction.n * 8n, result.failure.fraction.d * 3n);
});

test("U07.3 restored closed door rejects live landing and open occupied door defers closure", () => {
  const door = room.doors[0].rect;
  const inside = pose(10, "live", (door.left + door.right) / 2, 5 * 256);
  const closed = validateLanding({ room, restored: snapshot(4, false), roster: [], live: inside, tick: 4 });
  assert.equal(closed.kind, "break");
  assert.equal(closed.failure.affectedId, 10);
  assert.equal(closed.failure.blockerId, "door-upper");
  const opened = validateLanding({ room, restored: snapshot(4, true), roster: [], live: inside, tick: 4 });
  assert.equal(opened.kind, "success");
  assert.deepEqual(opened.snapshot.doors["door-upper"], { open: true, deferred: true });
});

test("U07.1 rejects advancing beyond the safe tick boundary", () => {
  const result = simulateStep({ room, snapshot: snapshot(Number.MAX_SAFE_INTEGER), avatars: [pose(1, "live", 2 * 256, 5 * 256)],
    liveCommand: { direction: "idle", actionPressed: false }, replay: replayNone });
  assert.equal(result.kind, "diagnostic");
  assert.equal(result.diagnostic.code, "invalid-tick");
});

test("U03.1 fixture lookup uses ordered IDs and supports nontrivial room keys", () => {
  const crossingPack = loadLevelPack(fixturePacks.closedDoorReplay);
  const earlyPack = loadLevelPack(fixturePacks.earlyReplay);
  assert.equal(crossingPack.ok, true);
  assert.equal(earlyPack.ok, true);
  assert.equal(crossingPack.value.rooms[0].id, "crossing");
  assert.equal(earlyPack.value.rooms.find(candidate => candidate.id === "crossing").machine.rewindTicks, 600);
});
