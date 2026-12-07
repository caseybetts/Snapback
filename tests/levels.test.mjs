import assert from "node:assert/strict";
import test from "node:test";
import { firstRoom, loadLevelPack, successor } from "../scripts/baseline-fixtures.mjs";
import { contains, overlapsInterior } from "../dist/js/geometry.js";
import { fixturePacks, levelAsset } from "../scripts/baseline-fixtures.mjs";

function freshPack() {
  return structuredClone(levelAsset);
}

function firstAsset(asset) {
  return asset.rooms[asset.order[0]];
}

function load(asset = levelAsset) {
  const result = loadLevelPack(asset);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
}

function rejects(asset, field, roomId) {
  const result = loadLevelPack(asset);
  assert.equal(result.ok, false, "invalid asset must not yield a playable pack");
  assert.equal(result.error[0].code, "invalid-level");
  assert.equal(result.error[0].field, field);
  assert.equal(result.error[0].roomId, roomId);
  assert.ok(result.error[0].message.length);
}

test("U03.1 normalizes durations and generates four tagged perimeter walls", () => {
  const rooms = load().rooms;
  assert.equal(rooms.find(room => room.id === "crossing").machine.rewindTicks, 660);
  assert.equal(rooms.find(room => room.id === "double-lock").machine.rewindTicks, 600);
  assert.deepEqual(rooms[0].walls.slice(0, 4).map(({ kind, id }) => [kind, id]), [
    ["wall", "boundary-north"], ["wall", "boundary-south"], ["wall", "boundary-west"], ["wall", "boundary-east"],
  ]);
  const asset = freshPack();
  firstAsset(asset).machine.rewindSeconds = 0.5;
  assert.equal(load(asset).rooms[0].machine.rewindTicks, 30);
});

test("U03.1 converts an exact decimal tick multiple such as 2.05 seconds", () => {
  const asset = freshPack();
  firstAsset(asset).machine.rewindSeconds = 2.05;
  const result = loadLevelPack(asset);
  assert.equal(result.ok, true, "2.05 seconds at 60 Hz is exactly 123 ticks");
  assert.equal(result.value.rooms[0].machine.rewindTicks, 123);
});

test("U03.1 rejects fractional, zero, unsafe, and nonfinite tick durations", () => {
  for (const seconds of [0.125, 0, Number.MAX_SAFE_INTEGER, Infinity]) {
    const asset = freshPack();
    firstAsset(asset).machine.rewindSeconds = seconds;
    rejects(asset, "machine.rewindSeconds", asset.order[0]);
  }
});

test("U03.1 rejects nonpositive or noninteger tick rates", () => {
  for (const hz of [0, 60.5, Infinity]) {
    const result = loadLevelPack(levelAsset, hz);
    assert.equal(result.ok, false);
    assert.equal(result.error[0].field, "tickRateHz");
  }
});

test("U03.1 rejects missing, empty, duplicated, or nonstring ordered IDs", () => {
  const asset = freshPack();
  const first = asset.order[0];
  rejects({ ...asset, order: [] }, "order", undefined);
  rejects({ ...asset, order: ["missing"] }, "order", "missing");
  rejects({ ...asset, order: [first, first] }, "order", first);
  rejects({ ...asset, order: [false] }, "order", undefined);
});

test("U03.1 rejects a room whose ID differs from the ordered key", () => {
  const asset = freshPack();
  firstAsset(asset).id = "another-id";
  rejects(asset, "id", asset.order[0]);
});

test("U03.1 diagnoses duplicate object IDs, including reserved wall IDs", () => {
  const asset = freshPack();
  firstAsset(asset).exit.id = firstAsset(asset).machine.id;
  rejects(asset, "exit.id", asset.order[0]);
  const reserved = freshPack();
  firstAsset(reserved).walls[0].id = "boundary-west";
  rejects(reserved, "walls.0.id", reserved.order[0]);
});

test("U03.1 rejects walls outside the room and rectangles with empty area", () => {
  const asset = freshPack();
  firstAsset(asset).walls[0].rect.top = -1;
  rejects(asset, "walls.0.rect", asset.order[0]);
  const empty = freshPack();
  const wall = firstAsset(empty).walls[0].rect;
  wall.right = wall.left;
  rejects(empty, "walls.0.rect", empty.order[0]);
});

test("U03.1 rejects unsafe arithmetic when deriving perimeter walls", () => {
  const asset = freshPack();
  firstAsset(asset).bounds.right = Number.MAX_SAFE_INTEGER;
  rejects(asset, "bounds.right", asset.order[0]);
});

test("U03.1 checks plate references and empty initial state for linked doors", () => {
  const asset = freshPack();
  firstAsset(asset).plates[0].doorId = "missing-door";
  rejects(asset, "plates.0.doorId", asset.order[0]);
  const initialOpen = freshPack();
  firstAsset(initialOpen).doors[0].initialOpen = true;
  rejects(initialOpen, "plates.0.doorId", initialOpen.order[0]);
});

test("U03.1 rejects exit overlap and an activation pose spilling out of the machine", () => {
  const asset = freshPack();
  const room = firstAsset(asset);
  room.exit.rect = { ...room.machine.rect };
  rejects(asset, "exit", asset.order[0]);
  const unusable = freshPack();
  const unusableRoom = firstAsset(unusable);
  unusableRoom.machine.activationCenter.x = unusableRoom.machine.rect.left + unusableRoom.movement.halfWidth - 1;
  rejects(unusable, "machine.activationCenter", unusable.order[0]);
});

test("U03.1 permits machine flush containment and rejects a wall over the activation pose", () => {
  const asset = freshPack();
  const room = firstAsset(asset);
  room.machine.activationCenter.x = room.machine.rect.left + room.movement.halfWidth;
  assert.equal(loadLevelPack(asset).ok, true);
  room.walls.push({ id: "machine-obstruction", rect: { ...room.machine.rect } });
  rejects(asset, "machine.activationCenter", asset.order[0]);
});

test("U03.1 rejects a starting avatar inside a closed door", () => {
  const asset = freshPack();
  const room = firstAsset(asset);
  const { left, right, top, bottom } = room.doors[0].rect;
  room.entry = {x: (left + right) / 2, y: (top + bottom) / 2};
  rejects(asset, "entry", asset.order[0]);
});

test("U03.1 validates movement speed, dimensions, and grazing inset", () => {
  const badSpeed = freshPack();
  firstAsset(badSpeed).movement.speed = 0;
  rejects(badSpeed, "movement", badSpeed.order[0]);
  const badInset = freshPack();
  firstAsset(badInset).movement.pairInset = firstAsset(badInset).movement.halfWidth;
  rejects(badInset, "movement.pairInset", badInset.order[0]);
});

test("U03.1 returns recursively frozen definitions detached from the authored asset", () => {
  const asset = freshPack();
  const pack = load(asset);
  const room = pack.rooms[0];
  for (const item of [
    pack, pack.rooms, room, room.bounds, room.entry, room.walls, room.walls[0],
    room.walls[0].rect, room.machine, room.machine.rect, room.exit, room.exit.rect,
    room.movement, room.plates, room.plates[0], room.plates[0].rect,
    room.doors, room.doors[0], room.doors[0].rect,
  ]) assert.ok(Object.isFrozen(item));
  assert.throws(() => { room.machine.rect.left = -7; }, TypeError);
  const prior = room.entry.x;
  firstAsset(asset).entry.x++;
  assert.equal(room.entry.x, prior);
});

test("U03.1 normalizes missing item arrays and detaches authored cells and sockets", () => {
  const asset = freshPack();
  const powerUpId = "power-up";
  const powerAsset = asset.rooms[powerUpId];
  const pack = load(asset);
  const crossing = pack.rooms[0];
  assert.deepEqual([crossing.cells, crossing.sockets], [[], []]);
  const room = pack.rooms.find(candidate => candidate.id === powerUpId);
  const [cell] = room.cells;
  const [socket] = room.sockets;
  for (const value of [room.cells, cell, cell.initialPosition, room.sockets, socket, socket.rect]) {
    assert.ok(Object.isFrozen(value));
  }
  powerAsset.cells[0].initialPosition.x++;
  powerAsset.sockets[0].rect.left++;
  assert.notEqual(cell.initialPosition.x, powerAsset.cells[0].initialPosition.x);
  assert.notEqual(socket.rect.left, powerAsset.sockets[0].rect.left);
});

test("U03.1 rejects collisions of item IDs, obstructed placements and invalid socket links", () => {
  const roomId = "power-up";
  for (const [field, alter] of [
    ["cells.0.id", room => { room.cells[0].id = room.walls[0].id; }],
    ["cells.0.initialPosition", room => { room.cells[0].initialPosition = { x: 780, y: 780 }; }],
    ["sockets.0.accepts", room => { room.sockets[0].accepts = "blue"; }],
    ["sockets.0.doorId", room => { room.doors[0].initialOpen = true; }],
    ["sockets.0.doorId", room => { room.plates = [{ id: "linked-plate", rect: { ...room.sockets[0].rect }, doorId: room.doors[0].id }]; }],
    ["sockets.0.rect", room => { room.sockets[0].rect = { ...room.walls[0].rect }; }],
  ]) {
    const asset = freshPack();
    alter(asset.rooms[roomId]);
    const result = loadLevelPack(asset);
    assert.equal(result.ok, false, field);
    assert.equal(result.error[0].roomId, roomId);
    assert.equal(result.error[0].field, field);
  }
});

test("U03.2 progression follows the explicit asset order and returns canonical room definitions", () => {
  for (const order of [levelAsset.order, [...levelAsset.order].reverse()]) {
    const pack = load({ ...levelAsset, order });
    const start = firstRoom(pack);
    assert.equal(start.id, order[0]);
    assert.strictEqual(start, pack.rooms[0]);
    for (let index = 0; index < order.length - 1; index++) {
      const next = successor(pack, order[index]);
      assert.equal(next.kind, "room");
      assert.strictEqual(next.room, pack.rooms[index + 1]);
    }
    assert.deepEqual(successor(pack, order.at(-1)), { kind: "complete" });
    assert.deepEqual(pack.rooms.map(room => room.id), order);
  }
});

test("U03.2 distinguishes a lookup error from completion", () => {
  const result = successor(load(), "not-a-room");
  assert.equal(result.kind, "error");
  assert.equal(result.diagnostic.code, "unknown-room");
  assert.equal(result.diagnostic.roomId, "not-a-room");
});

test("U03.3 fixture packs validate and the entry-on-plate has positive occupancy", () => {
  for (const asset of Object.values(fixturePacks)) assert.equal(load(asset).rooms.length, 1);
  const { room, footprint } = entryFixture();
  assert.ok(overlapsInterior(footprint, room.plates[0].rect));
  assert.ok(!room.doors[0].initialOpen);
  const early = firstRoom(load(fixturePacks.earlyReplay));
  assert.equal(early.machine.rewindTicks, 600);
  assert.ok(contains(early.machine.rect, { left: 448, top: 1984, right: 576, bottom: 2112 }));
  const closed = firstRoom(load(fixturePacks.closedDoorReplay));
  assert.equal(closed.doors[0].initialOpen, false);
});

function entryFixture() {
  const room = firstRoom(load(fixturePacks.entryOnPlate));
  const { x, y } = room.entry;
  const { halfWidth, halfHeight } = room.movement;
  return { room, footprint: { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight } };
}

test("U03.3 the teaching sequence adds an independent plate and a second gate half", () => {
  const rooms = load().rooms;
  const intro = rooms.find(room => room.id === "crossing");
  const doubleLock = rooms.find(room => room.id === "double-lock");
  assert.equal(intro.plates.length, 1);
  assert.equal(intro.doors.length, 1);
  assert.equal(doubleLock.plates.length, 2);
  assert.equal(new Set(doubleLock.plates.map(plate => plate.doorId)).size, 2);
  const [upper, lower] = doubleLock.doors;
  assert.equal(upper.rect.bottom, lower.rect.top);
  assert.equal(upper.rect.left, lower.rect.left);
  assert.equal(upper.rect.right, lower.rect.right);
  for (const { rect } of doubleLock.doors) assert.ok(rect.bottom - rect.top < 2 * doubleLock.movement.halfHeight);
});
