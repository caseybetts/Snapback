import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { machineReach } from "../dist/js/geometry.js";
import { createCampaignProgress } from "../dist/js/checkpoints.js";
import { createSession } from "../dist/js/session.js";

const loaded = loadLevelPack(levelAsset);
assert.equal(loaded.ok, true);
const pack = loaded.value;
const pose = (id, x, y, role = "live") => ({ id, role, position: { x, y } });

test("U03.1 R42/R47 authored paint routes and machine footprints validate", () => {
  const returnRoute = pack.rooms.find(room => room.id === "return-route");
  const bridge = pack.rooms.find(room => room.id === "bridge-relay");
  assert.ok(returnRoute && (returnRoute.paintPatches?.length ?? 0) > 0);
  assert.ok(bridge && (bridge.paintPatches?.length ?? 0) > 0);
  for (const room of [returnRoute, bridge]) {
    assert.ok(room.paintPatches.every(patch => !(
      patch.rect.left < room.machine.rect.right && room.machine.rect.left < patch.rect.right &&
      patch.rect.top < room.machine.rect.bottom && room.machine.rect.top < patch.rect.bottom
    )), `${room.id} paint must not cover the machine`);
    assert.ok(room.machine.rect.left < room.machine.rect.right && room.machine.rect.top < room.machine.rect.bottom);
  }
});

test("U08.1 R44 machine reach accepts exactly half, rejects less, and excludes tangency", () => {
  const base = pack.rooms[0];
  const room = { ...base, movement: { speed: 1, halfWidth: 10, halfHeight: 10, pairInset: 0 },
    machine: { ...base.machine, rect: { left: 90, right: 100, top: 90, bottom: 110 } } };
  assert.equal(machineReach(room, pose(1, 100, 100)), true); // 10*20 of a 20*20 footprint
  assert.equal(machineReach({ ...room, machine: { ...room.machine, rect: { ...room.machine.rect, left: 91 } } }, pose(1, 100, 100)), false);
  assert.equal(machineReach({ ...room, machine: { ...room.machine, rect: { ...room.machine.rect, left: 110, right: 120 } } }, pose(1, 100, 100)), false);
});

test("U03.2/U04.4 R43/R45 room locks, playtest selection, and level numbering follow pack order", () => {
  const locked = createSession(pack, undefined, [], false);
  assert.equal(locked.ok, true);
  const session = locked.value;
  assert.equal(session.isRoomUnlocked(pack.rooms[0].id), true);
  assert.equal(session.isRoomUnlocked(pack.rooms[1].id), false);
  assert.equal(session.selectRoom("missing-room"), "none");
  const playtest = createSession(pack, undefined, [], true);
  assert.equal(playtest.ok, true);
  assert.equal(playtest.value.selectRoom(pack.rooms.at(-1).id), "room-changed");
  assert.equal(playtest.value.readView().room.id, pack.rooms.at(-1).id);
  const items = playtest.value.readView().levelItems;
  assert.equal(items.at(-1).index + 1, pack.rooms.length);
});

test("U03.2 R43 campaign checkpoint migrates legacy active room and safely deduplicates known clears", () => {
  const values = new Map([["snapback:checkpoint:v1:/game", JSON.stringify({ roomId: pack.rooms[1].id })]]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const progress = createCampaignProgress("/game", () => storage);
  assert.deepEqual(progress.read(pack), { activeRoomId: pack.rooms[1].id, clearedRoomIds: [] });
  progress.save(pack.rooms[1].id, [pack.rooms[0].id, pack.rooms[0].id, "unknown"]);
  assert.deepEqual(progress.read(pack), { activeRoomId: pack.rooms[1].id, clearedRoomIds: [pack.rooms[0].id] });
});


