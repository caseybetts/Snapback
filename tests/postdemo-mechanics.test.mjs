import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { levelAsset } from "../scripts/baseline-fixtures.mjs";
import { firstForbiddenPassagePenetration, resolveLiveMotion } from "../dist/js/geometry.js";
import { emptySnapshot, resolvePuzzleBoundary, shutterPhase } from "../dist/js/puzzles.js";
import { simulateStep, validateLanding } from "../dist/js/simulation.js";

const loaded = loadLevelPack(levelAsset);
assert.equal(loaded.ok, true);
const base = loaded.value.rooms[0];
const pose = (id, role, x, y) => ({ id, role, position: { x, y } });
const idle = { direction: "idle", actionPressed: false };
const replayNone = { motions: [], births: [], terminals: [] };
const small = {
  ...base, movement: { speed: 8, halfWidth: 1, halfHeight: 1, pairInset: 0 },
  walls: [], doors: [], plates: [], relays: [], bridges: [], shutters: [], passages: [],
};
const passageRoom = { ...small, passages: [{ id: "east-only", rect: { left: 10, right: 20, top: -5, bottom: 5 }, allowedDirection: "east" }] };
const mechanicsRoom = {
  ...small,
  relays: [{ id: "relay-a", rect: { left: 10, right: 20, top: 10, bottom: 20 }, doorId: "relay-door" }],
  doors: [{ id: "relay-door", rect: { left: 30, right: 40, top: 10, bottom: 20 }, initialOpen: false }],
  bridges: [{ id: "bridge-a", rect: { left: 50, right: 70, top: 10, bottom: 20 } }],
  shutters: [{ id: "shutter-a", rect: { left: 80, right: 90, top: 10, bottom: 20 }, periodTicks: 10, openTicks: 3, phaseOffsetTicks: 2 }],
};
const at = (id, x, y, role = "live") => pose(id, role, x, y);

test("U08.4 allowed passage direction passes; forbidden approach clips at first interior penetration", () => {
  const fromWest = resolveLiveMotion(passageRoom, at(1, 0, 0), "east", []);
  assert.deepEqual(fromWest.to, { x: 8, y: 0 });
  const fromWestNear = resolveLiveMotion(passageRoom, at(1, 8, 0), "east", []);
  assert.deepEqual(fromWestNear.to, { x: 16, y: 0 });
  assert.deepEqual(fromWestNear.stopFraction, { n: 1n, d: 1n });
  const fromEast = resolveLiveMotion(passageRoom, at(1, 24, 0), "west", []);
  assert.deepEqual(fromEast.to, { x: 21, y: 0 });
  assert.deepEqual(resolveLiveMotion(passageRoom, at(1, 12, 0), "west", []).to, { x: 12, y: 0 });
});

test("U08.4 sideways penetration is forbidden but edge touch, idle, and nonpenetrating approach are legal", () => {
  assert.deepEqual(resolveLiveMotion(passageRoom, at(1, 15, -6), "south", []).to, { x: 15, y: -6 });
  assert.deepEqual(resolveLiveMotion(passageRoom, at(1, 15, -4), "south", []).to, { x: 15, y: -4 });
  assert.equal(firstForbiddenPassagePenetration({ from: { x: 0, y: -6 }, to: { x: 8, y: -6 }, stopFraction: { n: 1n, d: 1n } },
    { left: -1, right: 1, top: -1, bottom: 1 }, passageRoom.passages[0].rect, "east"), null);
  assert.equal(firstForbiddenPassagePenetration({ from: { x: 12, y: 0 }, to: { x: 12, y: 0 }, stopFraction: { n: 0n, d: 1n } },
    { left: 11, right: 13, top: -1, bottom: 1 }, passageRoom.passages[0].rect, "east"), null);
});

test("U08.4 replay keeps forbidden path and breaks at exact first penetration; placement has no direction", () => {
  const result = simulateStep({ room: passageRoom, snapshot: emptySnapshot(passageRoom, 0),
    avatars: [at(1, 100, 100), at(2, 30, 0, "replay")], liveCommand: idle,
    replay: { motions: [{ id: 2, role: "replay", path: { from: { x: 30, y: 0 }, to: { x: 14, y: 0 }, stopFraction: { n: 1n, d: 1n } } }], births: [], terminals: [] } });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.blockerKind, "passage");
  assert.equal(result.failure.blockerId, "east-only");
  assert.equal(result.failure.fraction.n * 16n, result.failure.fraction.d * 9n);
  const birth = simulateStep({ room: passageRoom, snapshot: emptySnapshot(passageRoom, 0), avatars: [at(1, 100, 100)], liveCommand: idle,
    replay: { motions: [], terminals: [], births: [at(2, 15, 0, "replay")] } });
  assert.equal(birth.kind, "success");
});

test("U09.3 relay latches from either role and from a birth, opening its dedicated door persistently", () => {
  for (const entrant of [at(2, 15, 15, "live"), at(2, 15, 15, "replay")]) {
    const initial = emptySnapshot(mechanicsRoom, 0);
    const latched = resolvePuzzleBoundary(mechanicsRoom, initial, [entrant], 1);
    assert.deepEqual(latched.latchedRelayIds, ["relay-a"]);
    assert.deepEqual(latched.doors["relay-door"], { open: true, deferred: false });
    const later = resolvePuzzleBoundary(mechanicsRoom, latched, [], 2);
    assert.deepEqual(later.latchedRelayIds, ["relay-a"]);
    assert.equal(later.doors["relay-door"].open, true);
    assert.deepEqual(resolvePuzzleBoundary(mechanicsRoom, later, [entrant], 3).latchedRelayIds, ["relay-a"]);
  }
  const born = simulateStep({ room: mechanicsRoom, snapshot: emptySnapshot(mechanicsRoom, 0), avatars: [at(1, 100, 100)], liveCommand: idle,
    replay: { motions: [], terminals: [], births: [at(2, 15, 15, "replay")] } });
  assert.equal(born.kind, "success");
  assert.deepEqual(born.nextSnapshot.latchedRelayIds, ["relay-a"]);
});

test("U09.3 bridge stays intact while occupied, collapses on clearance, and never reforms", () => {
  const empty = emptySnapshot(mechanicsRoom, 0);
  assert.deepEqual(empty.bridges["bridge-a"], { occupied: false, collapsed: false });
  const occupied = resolvePuzzleBoundary(mechanicsRoom, empty, [at(1, 60, 15)], 1);
  assert.deepEqual(occupied.bridges["bridge-a"], { occupied: true, collapsed: false });
  const handedOff = resolvePuzzleBoundary(mechanicsRoom, occupied, [at(1, 60, 15), at(2, 60, 15, "replay")], 2);
  assert.deepEqual(handedOff.bridges["bridge-a"], { occupied: true, collapsed: false });
  const collapsed = resolvePuzzleBoundary(mechanicsRoom, handedOff, [], 3);
  assert.deepEqual(collapsed.bridges["bridge-a"], { occupied: false, collapsed: true });
  assert.deepEqual(resolvePuzzleBoundary(mechanicsRoom, collapsed, [at(1, 60, 15)], 4).bridges["bridge-a"],
    { occupied: true, collapsed: true });
});

test("U09.3 shutter phase uses nonnegative modulo at negative ticks and exact boundaries", () => {
  for (const [tick, phase] of [[-3, 9], [-2, 0], [0, 2], [1, 3]]) assert.equal(shutterPhase(tick, mechanicsRoom.shutters[0]), phase);
  assert.equal(emptySnapshot(mechanicsRoom, -3).shutters["shutter-a"].open, false);
  assert.equal(emptySnapshot(mechanicsRoom, -2).shutters["shutter-a"].open, true);
  assert.equal(emptySnapshot(mechanicsRoom, 0).shutters["shutter-a"].open, true);
  assert.equal(emptySnapshot(mechanicsRoom, 1).shutters["shutter-a"].open, false);
});

test("U09.3 shutter defers closure while occupied, closes on clearance, and reopens on command", () => {
  const prior = resolvePuzzleBoundary(mechanicsRoom, emptySnapshot(mechanicsRoom, 0), [at(1, 85, 15)], 0);
  assert.deepEqual(prior.shutters["shutter-a"], { open: true, deferred: false });
  const held = resolvePuzzleBoundary(mechanicsRoom, prior, [at(1, 85, 15)], 1);
  assert.deepEqual(held.shutters["shutter-a"], { open: true, deferred: true });
  const cleared = resolvePuzzleBoundary(mechanicsRoom, held, [], 2);
  assert.deepEqual(cleared.shutters["shutter-a"], { open: false, deferred: false });
  const opensAgain = resolvePuzzleBoundary(mechanicsRoom, cleared, [at(1, 85, 15)], 8);
  assert.deepEqual(opensAgain.shutters["shutter-a"], { open: true, deferred: false });
});

test("U07.1 arrival inside a shutter closed for the starting interval breaks at the birth boundary", () => {
  assert.equal(emptySnapshot(mechanicsRoom, 7).shutters["shutter-a"].open, false);
  assert.equal(emptySnapshot(mechanicsRoom, 8).shutters["shutter-a"].open, true);
  const result = simulateStep({ room: mechanicsRoom, snapshot: emptySnapshot(mechanicsRoom, 7), avatars: [at(1, 100, 100)], liveCommand: idle,
    replay: { ...replayNone, births: [at(2, 85, 15, "replay")] } });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.tick, 8);
  assert.equal(result.failure.blockerKind, "shutter");
  assert.equal(result.failure.blockerId, "shutter-a");
});

test("U07.1 collapsed bridge and closed shutter are effective solids for movement", () => {
  const snap = { ...emptySnapshot(mechanicsRoom, 1), bridges: { "bridge-a": { occupied: false, collapsed: true } } };
  for (const [start, contact, blocker, kind] of [[46, 49, "bridge-a", "bridge"], [76, 79, "shutter-a", "shutter"]]) {
    const live = simulateStep({ room: mechanicsRoom, snapshot: snap, avatars: [at(1, start, 15)],
      liveCommand: { direction: "east", actionPressed: false }, replay: replayNone });
    assert.equal(live.kind, "success");
    assert.deepEqual(live.motions[0].path.to, { x: contact, y: 15 });
    const replay = simulateStep({ room: mechanicsRoom, snapshot: snap, avatars: [at(1, 100, 100), at(2, start, 15, "replay")],
      liveCommand: idle, replay: { ...replayNone, motions: [{ id: 2, role: "replay", path: {
        from: { x: start, y: 15 }, to: { x: start + 8, y: 15 }, stopFraction: { n: 1n, d: 1n },
      } }] } });
    assert.equal(replay.kind, "break");
    assert.equal(replay.failure.blockerKind, kind);
    assert.equal(replay.failure.blockerId, blocker);
    assert.equal(replay.failure.fraction.n * 8n, replay.failure.fraction.d * 3n);
  }
});

test("U07.3 rewind landing rejects a restored collapsed bridge before updating occupancy", () => {
  const restored = resolvePuzzleBoundary(mechanicsRoom,
    resolvePuzzleBoundary(mechanicsRoom, emptySnapshot(mechanicsRoom, 0), [at(1, 60, 15)], 1), [], 2);
  const result = validateLanding({ room: mechanicsRoom, restored, roster: [at(2, 60, 15, "replay")],
    live: at(3, 100, 100), tick: 2 });
  assert.equal(result.kind, "break");
  assert.deepEqual(result.failure.fraction, { n: 0n, d: 1n });
  assert.equal(result.failure.blockerKind, "bridge");
  assert.equal(result.failure.blockerId, "bridge-a");
  assert.deepEqual(restored.bridges["bridge-a"], { occupied: false, collapsed: true });
});

