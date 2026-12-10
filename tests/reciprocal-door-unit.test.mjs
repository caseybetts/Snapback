import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack, levelAsset } from "../scripts/baseline-fixtures.mjs";
import { campaignRooms } from "../dist/js/rooms.js";
import { loadLevelPack as loadScaledPack } from "../dist/js/levels.js";
import { emptySnapshot, resolvePuzzleBoundary } from "../dist/js/puzzles.js";

const afterYouAsset = campaignRooms.find(room => room.id === "after-you");
assert.ok(afterYouAsset);
const packFor = room => ({ order: [room.id], rooms: { [room.id]: room } });
const validRoom = () => structuredClone(afterYouAsset);
const loadedRoom = (asset = validRoom()) => {
  const result = loadLevelPack(packFor(asset));
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value.rooms[0];
};
const rejected = (asset, field) => {
  const result = loadLevelPack(packFor(asset));
  assert.equal(result.ok, false, "invalid trigger asset must be rejected");
  assert.equal(result.error[0].code, "invalid-level");
  assert.equal(result.error[0].roomId, "after-you");
  assert.equal(result.error[0].field, field);
};
const pose = (id, role, x, y) => ({ id, role, position: { x, y } });

test("R61 loader normalizes and scales the authored trigger exactly once", () => {
  const authored = validRoom();
  const trigger = authored.doorTriggers[0];
  const result = loadScaledPack(packFor(authored));
  assert.equal(result.ok, true, JSON.stringify(result));
  const loaded = result.value.rooms[0];
  const normalized = loaded.doorTriggers.find(item => item.id === trigger.id);
  assert.deepEqual(normalized.rect, {
    left: trigger.rect.left * 1024, right: trigger.rect.right * 1024,
    top: trigger.rect.top * 1024, bottom: trigger.rect.bottom * 1024,
  });
  assert.equal(normalized.doorId, "middle-door");
  assert.ok(Object.isFrozen(loaded.doorTriggers));
  assert.ok(Object.isFrozen(normalized.rect));
});

test("R61 loader rejects invalid trigger identities, door links, and duplicate targets", () => {
  let asset = validRoom();
  asset.doorTriggers[0].id = "first-door";
  rejected(asset, "doorTriggers.0.id");

  asset = validRoom();
  asset.doorTriggers[0].doorId = "missing-door";
  rejected(asset, "doorTriggers.0.doorId");

  asset = validRoom();
  asset.doorTriggers.push({ ...asset.doorTriggers[0], id: "second-trigger" });
  rejected(asset, "doorTriggers");
});

test("R61 and R68 loader enforces initially open triggered doors and accepts an optional plate", () => {
  let asset = validRoom();
  asset.doors.find(door => door.id === "middle-door").initialOpen = false;
  rejected(asset, "doorTriggers.0.doorId");

  asset = validRoom();
  asset.plates = asset.plates.filter(plate => plate.doorId !== "middle-door");
  const plateFree = loadLevelPack({ order: [asset.id], rooms: { [asset.id]: asset } });
  assert.equal(plateFree.ok, true, JSON.stringify(plateFree.error));

  asset = validRoom();
  asset.doorTriggers[0].rect.right = asset.doorTriggers[0].rect.left + asset.movement.speed;
  rejected(asset, "doorTriggers.0.rect");

  asset = validRoom();
  asset.doorTriggers[0].rect.left = -1;
  rejected(asset, "doorTriggers.0.rect");
});

test("R61 trigger latch uses strict interior footprint overlap for live and replay avatars", () => {
  const room = loadedRoom();
  const trigger = room.doorTriggers[0];
  const y = Math.floor((trigger.rect.top + trigger.rect.bottom) / 2);
  const tangentX = trigger.rect.left - room.movement.halfWidth;
  const initial = emptySnapshot(room, -1);
  assert.deepEqual(initial.activatedDoorTriggerIds, []);

  for (const role of ["live", "replay"]) {
    const tangent = resolvePuzzleBoundary(room, initial, [pose(1, role, tangentX, y)], 0);
    assert.deepEqual(tangent.activatedDoorTriggerIds, []);
    assert.equal(tangent.doors["middle-door"].open, true);

    const entered = resolvePuzzleBoundary(room, initial, [pose(1, role, tangentX + 1, y)], 0);
    assert.deepEqual(entered.activatedDoorTriggerIds, [trigger.id]);
    assert.equal(entered.doors["middle-door"].open, false);

    const left = resolvePuzzleBoundary(room, entered, [], 1);
    assert.deepEqual(left.activatedDoorTriggerIds, [trigger.id], "leaving cannot clear the latch");
    assert.equal(left.doors["middle-door"].open, false);
    const repeated = resolvePuzzleBoundary(room, left, [pose(2, role, tangentX + 1, y)], 2);
    assert.deepEqual(repeated.activatedDoorTriggerIds, [trigger.id], "repeated occupancy stays idempotent");
  }
});

test("R61 trigger and linked plate occupancy resolve together; last plate release defers occupied closure", () => {
  const room = loadedRoom();
  const trigger = room.doorTriggers[0];
  const cy = Math.floor((trigger.rect.top + trigger.rect.bottom) / 2);
  const triggerPose = pose(1, "live", trigger.rect.left - room.movement.halfWidth + 1, cy);
  const plate = room.plates.find(item => item.id === "return-plate");
  const platePose = pose(2, "replay", Math.floor((plate.rect.left + plate.rect.right) / 2), Math.floor((plate.rect.top + plate.rect.bottom) / 2));
  const door = room.doors.find(item => item.id === "middle-door");
  const occupant = pose(3, "live", Math.floor((door.rect.left + door.rect.right) / 2), Math.floor((door.rect.top + door.rect.bottom) / 2));

  const simultaneous = resolvePuzzleBoundary(room, emptySnapshot(room, 0), [triggerPose, platePose], 1);
  assert.deepEqual(simultaneous.activatedDoorTriggerIds, [trigger.id]);
  assert.deepEqual(simultaneous.heldPlateIds, [plate.id]);
  assert.deepEqual(simultaneous.doors[door.id], { open: true, deferred: false });

  const occupiedAndHeld = resolvePuzzleBoundary(room, simultaneous, [occupant, platePose], 2);
  assert.deepEqual(occupiedAndHeld.doors[door.id], { open: true, deferred: false });
  const lastPlateClears = resolvePuzzleBoundary(room, occupiedAndHeld, [occupant], 3);
  assert.deepEqual(lastPlateClears.doors[door.id], { open: true, deferred: true });
  const occupantClears = resolvePuzzleBoundary(room, lastPlateClears, [], 4);
  assert.deepEqual(occupantClears.doors[door.id], { open: false, deferred: false });
});

test("R61 ordinary rooms tolerate snapshots without optional trigger state", () => {
  const ordinary = loadLevelPack(levelAsset);
  assert.equal(ordinary.ok, true);
  const room = ordinary.value.rooms[0];
  const snapshot = { ...emptySnapshot(room, -2) };
  assert.equal(Object.hasOwn(snapshot, "activatedDoorTriggerIds"), false);
  const next = resolvePuzzleBoundary(room, snapshot, [], -1);
  assert.equal(Object.hasOwn(next, "activatedDoorTriggerIds"), false);
  assert.equal(next.tick, -1);
});
