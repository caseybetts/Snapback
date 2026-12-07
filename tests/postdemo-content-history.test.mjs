import test from "node:test";
import assert from "node:assert/strict";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { levelAsset, fixturePacks } from "../scripts/baseline-fixtures.mjs";
import { emptySnapshot, resolvePuzzleBoundary, shutterPhase } from "../dist/js/puzzles.js";
import * as history from "../dist/js/history.js";
import { createSession } from "../dist/js/session.js";

const clone = value => structuredClone(value);
const loaded = (asset = levelAsset) => {
  const result = loadLevelPack(asset);
  assert.equal(result.ok, true, JSON.stringify(result.ok ? null : result.error));
  return result.value;
};
const avatar = (id, x, y, role = "live") => ({ id, role, position: { x, y } });

test("the original ten rooms retain their order and the full campaign shares speed 12", () => {
  const pack = loaded();
  assert.equal(pack.rooms.length, 20);
  assert.deepEqual(pack.rooms.slice(0, 10).map(room => room.id), [
    "crossing", "return-route", "double-lock", "relay-lab", "service-tunnel",
    "test-span", "load-test", "pulse-chamber", "phase-shift", "final-experiment",
  ]);
  assert.deepEqual([...new Set(pack.rooms.map(room => room.movement.speed))], [12]);
  for (const room of pack.rooms) {
    assert.ok(Array.isArray(room.passages) && Array.isArray(room.relays));
    assert.ok(Array.isArray(room.bridges) && Array.isArray(room.shutters));
  }
});

test("post-demo loader normalizes absent mechanic arrays and validates present declarations", () => {
  const legacy = clone(fixturePacks.closedDoorReplay);
  delete legacy.rooms.crossing.passages;
  delete legacy.rooms.crossing.relays;
  delete legacy.rooms.crossing.bridges;
  delete legacy.rooms.crossing.shutters;
  const room = loaded(legacy).rooms[0];
  assert.deepEqual([room.passages, room.relays, room.bridges, room.shutters], [[], [], [], []]);

  const malformed = clone(levelAsset);
  malformed.rooms.crossing.passages = [{ id: "bad", rect: { left: 100, top: 100, right: 200, bottom: 200 }, allowedDirection: "idle" }];
  const rejected = loadLevelPack(malformed);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error[0].roomId, "crossing");
  assert.equal(rejected.error[0].field, "passages.0.allowedDirection");
});

test("post-demo mechanic schema rejects duplicate relay doors and normalizes negative shutter phase", () => {
  const duplicateRelay = clone(levelAsset);
  duplicateRelay.rooms["final-experiment"].relays.push({
    id: "second-relay", rect: { left: 2048, right: 2304, top: 2048, bottom: 2304 }, doorId: "relay-door",
  });
  const rejected = loadLevelPack(duplicateRelay);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error[0].field, "relays");

  const phase = clone(levelAsset);
  phase.rooms["pulse-chamber"].shutters[0].phaseOffsetTicks = -238;
  const shutter = loaded(phase).rooms.find(item => item.id === "pulse-chamber").shutters[0];
  assert.equal(shutter.phaseOffsetTicks, 2);
  const vector = { periodTicks: 10, phaseOffsetTicks: 2 };
  assert.equal(shutterPhase(-3, vector), 9);
  assert.equal(shutterPhase(-2, vector), 0);
  assert.equal(shutterPhase(0, vector), 2);
  assert.equal(shutterPhase(1, vector), 3);
});

test("U03.1 identifies malformed mechanic geometry, links, and clock settings by field", () => {
  const safeRect = { left: 2000, top: 1700, right: 2100, bottom: 1800 };
  const cases = [
    ["crossing", room => { room.bridges = null; }, "bridges"],
    ["crossing", room => { room.relays = [{ id: "relay", rect: safeRect, doorId: "door-upper" }]; }, "relays.0.doorId"],
    ["crossing", room => { room.bridges = [{ id: "bridge", rect: { ...safeRect, right: 2012 } }]; }, "bridges.0.rect"],
    ["crossing", room => { room.bridges = [{ id: "bridge", rect: room.machine.rect }]; }, "bridges.0.rect"],
    ["crossing", room => { room.bridges = [{ id: "bridge", rect: room.walls[0].rect }]; }, "bridges.0.rect"],
    ["crossing", room => {
      room.passages = [{ id: "passage", rect: safeRect, allowedDirection: "east" }];
      room.bridges = [{ id: "bridge", rect: safeRect }];
    }, "bridges.0.rect"],
    ["pulse-chamber", room => { room.shutters[0].periodTicks = 1; }, "shutters.0"],
    ["pulse-chamber", room => { room.shutters[0].openTicks = room.shutters[0].periodTicks; }, "shutters.0"],
    ["pulse-chamber", room => { room.shutters[0].phaseOffsetTicks = 2.5; }, "shutters.0.phaseOffsetTicks"],
  ];
  for (const [id, mutate, field] of cases) {
    const asset = clone(levelAsset);
    mutate(asset.rooms[id]);
    const result = loadLevelPack(asset);
    assert.equal(result.ok, false, field);
    assert.equal(result.error[0].roomId, id);
    assert.equal(result.error[0].field, field);
  }
});

test("U09.3 resolves relay latches, bridge handoff/collapse, and shutter deferral", () => {
  const room = loaded().rooms.find(item => item.id === "final-experiment");
  const initial = emptySnapshot(room, 0);
  assert.deepEqual(initial.latchedRelayIds, []);
  assert.equal(initial.bridges["handoff-span"].collapsed, false);
  assert.equal(initial.doors["relay-door"].open, false);

  const relay = room.relays[0];
  const relayed = resolvePuzzleBoundary(room, initial, [avatar(1, (relay.rect.left + relay.rect.right) / 2, (relay.rect.top + relay.rect.bottom) / 2)], 1);
  assert.deepEqual(relayed.latchedRelayIds, [relay.id]);
  assert.equal(relayed.doors["relay-door"].open, true);
  const persisted = resolvePuzzleBoundary(room, relayed, [], 2);
  assert.deepEqual(persisted.latchedRelayIds, [relay.id]);
  assert.equal(persisted.doors["relay-door"].open, true);

  const bridge = room.bridges[0];
  const onBridge = avatar(2, (bridge.rect.left + bridge.rect.right) / 2, (bridge.rect.top + bridge.rect.bottom) / 2);
  const occupied = resolvePuzzleBoundary(room, initial, [onBridge], 1);
  assert.deepEqual(occupied.bridges[bridge.id], { occupied: true, collapsed: false });
  const handedOff = resolvePuzzleBoundary(room, occupied, [avatar(3, onBridge.position.x, onBridge.position.y, "replay")], 2);
  assert.deepEqual(handedOff.bridges[bridge.id], { occupied: true, collapsed: false });
  const collapsed = resolvePuzzleBoundary(room, handedOff, [], 3);
  assert.deepEqual(collapsed.bridges[bridge.id], { occupied: false, collapsed: true });
  assert.deepEqual(resolvePuzzleBoundary(room, collapsed, [onBridge], 4).bridges[bridge.id], { occupied: true, collapsed: true });

  const pulse = loaded().rooms.find(item => item.id === "pulse-chamber");
  const shutter = pulse.shutters[0];
  const empty = emptySnapshot(pulse, 0);
  const pulseOccupant = avatar(4, (shutter.rect.left + shutter.rect.right) / 2, (shutter.rect.top + shutter.rect.bottom) / 2);
  const deferred = resolvePuzzleBoundary(pulse, empty, [pulseOccupant], 105);
  assert.equal(deferred.shutters[shutter.id].open, true);
  assert.equal(deferred.shutters[shutter.id].deferred, true);
  const cleared = resolvePuzzleBoundary(pulse, deferred, [], 106);
  assert.equal(cleared.shutters[shutter.id].open, false);
  assert.equal(cleared.shutters[shutter.id].deferred, false);
});

test("U05 exact reads and branches preserve nested obstacle state and isolate caller aliases", () => {
  const room = loaded().rooms.find(item => item.id === "pulse-chamber");
  const initial = emptySnapshot(room, 0);
  const store = history.createHistory(room, initial);
  const shutterId = room.shutters[0].id;
  const nextInput = {
    tick: 1, heldPlateIds: [], doors: {}, latchedRelayIds: ["relay-x"],
    bridges: { span: { occupied: true, collapsed: false } },
    shutters: { [shutterId]: { open: true, deferred: true } },
  };
  const append = history.stageAppend(store, nextInput);
  assert.equal(append.ok, true);
  history.applyDelta(store, append.value);
  nextInput.bridges.span.collapsed = true;
  nextInput.shutters[shutterId].open = false;
  const exact = history.getAt(store, 1);
  assert.equal(exact.ok, true);
  assert.deepEqual(exact.value.bridges.span, { occupied: true, collapsed: false });
  assert.deepEqual(exact.value.shutters[shutterId], { open: true, deferred: true });
  assert.equal(history.getAt(store, -1).value.tick, -1);

  const replacement = { ...exact.value, tick: 0, latchedRelayIds: [], bridges: { span: { occupied: false, collapsed: true } } };
  const branch = history.stageBranch(store, 0, replacement);
  assert.equal(branch.ok, true);
  history.applyDelta(store, branch.value);
  assert.deepEqual(history.getAt(store, 0).value.bridges.span, { occupied: false, collapsed: true });
  assert.equal(history.getAt(store, 1).ok, false, "abandoned future is removed");
});

test("U04 restart rebuilds a clean obstacle snapshot after a branch", () => {
  const pack = loaded();
  const room = pack.rooms.find(item => item.id === "test-span");
  const result = createSession(pack, room);
  assert.equal(result.ok, true);
  const session = result.value;
  const activeRoom = session.readView().room;
  assert.equal(session.readView().snapshot.bridges[activeRoom.bridges[0].id].collapsed, false);
  session.attempt.snapshot = {
    ...session.attempt.snapshot,
    latchedRelayIds: [],
    bridges: { [activeRoom.bridges[0].id]: { occupied: false, collapsed: true } },
  };
  assert.equal(session.restart(), "restarted");
  const fresh = session.readView();
  assert.equal(fresh.tick, 0);
  assert.deepEqual(fresh.snapshot.latchedRelayIds, []);
  assert.equal(fresh.snapshot.bridges[activeRoom.bridges[0].id].collapsed, false);
});
