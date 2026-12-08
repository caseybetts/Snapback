import test from "node:test";
import assert from "node:assert/strict";
import { createSession } from "../dist/js/session.js";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { createTrackBuilder, stageAppend, applyAppend, stageSeal } from "../dist/js/replay.js";
import { heldPlates, reconcileDoors } from "../dist/js/puzzles.js";
import { avatarFootprint, firstSolidPenetration } from "../dist/js/geometry.js";
import { buildScene } from "../dist/js/presentation.js";

const point = (x, y) => ({ x, y });
const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
const motion = (from, to = from, stopFraction = from.x === to.x && from.y === to.y
  ? { n: 0n, d: 1n } : { n: 1n, d: 1n }) => ({ from, to, stopFraction });
const command = (direction = "idle", actionPressed = false) => ({ direction, actionPressed });

function asset({
  entry = point(3, 10), speed = 5, halfWidth = 1, halfHeight = 1, pairInset = 0,
  wall, door = rect(7, 0, 9, 20), doorInitiallyOpen = false,
  plate = rect(2, 9, 4, 11), plates = [], doors, includePrimaryPlate = true,
  machine = rect(22, 1, 26, 5), machineCenter = point(24, 3),
  exit = rect(26, 9, 29, 11),
} = {}) {
  const allDoors = doors ?? [{ id: "door-a", rect: door, initialOpen: doorInitiallyOpen }];
  return {
    order: ["collision-room"],
    rooms: {
      "collision-room": {
        id: "collision-room", title: "Collision Room", hint: "Test room",
        bounds: rect(0, 0, 30, 20), walls: wall ? [{ id: "test-wall", rect: wall }] : [],
        entry, machine: { id: "machine", rect: machine, activationCenter: machineCenter, rewindSeconds: 100 },
        exit: { id: "exit", rect: exit },
        plates: [
          ...(includePrimaryPlate ? [{ id: "plate-a", rect: plate, doorId: "door-a" }] : []),
          ...plates,
        ],
        doors: allDoors,
        movement: { speed, halfWidth, halfHeight, pairInset },
      },
    },
  };
}

function start(options = {}) {
  const loaded = loadLevelPack(asset(options));
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const created = createSession(loaded.value);
  assert.equal(created.ok, true);
  return created.value;
}

function sealTrack(id, startTick, startPosition, motions, activationPosition) {
  const builder = createTrackBuilder(id, startTick, startPosition);
  for (let i = 0; i < motions.length; i++) {
    const delta = stageAppend(builder, startTick + i, motions[i]);
    assert.equal(delta.ok, true, delta.ok ? "" : delta.error.message);
    applyAppend(builder, delta.value);
  }
  const sealed = stageSeal(builder, { tick: startTick + motions.length, position: activationPosition });
  assert.equal(sealed.ok, true, sealed.ok ? "" : sealed.error.message);
  return sealed.value;
}

function addCurrentReplays(session, tracks) {
  const attempt = session.attempt;
  attempt.tracks.push(...tracks);
  const roster = [{ id: attempt.liveId, role: "live", position: attempt.avatars.find(a => a.role === "live").position },
    ...tracks.map(track => ({ id: track.id, role: "replay", position: track.startPosition }))];
  attempt.avatars = roster;
  const held = heldPlates(attempt.room, roster);
  const reconciled = reconcileDoors(attempt.room, attempt.snapshot, roster, held);
  attempt.snapshot = { ...attempt.snapshot, ...reconciled };
  attempt.history.snapshots.set(attempt.tick, attempt.snapshot);
}
const addCurrentReplay = (session, track) => addCurrentReplays(session, [track]);

function scene(session) {
  return buildScene(session.readView(), { width: 640, height: 480 });
}

test("I04: live releases a plate inside its open doorway, clears it, then presses the plate again", () => {
  const s = start({ plates: [{ id: "plate-b", rect: rect(17, 9, 19, 11), doorId: "door-a" }] });
  assert.deepEqual(s.readView().snapshot.heldPlateIds, ["plate-a"]);
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: true, deferred: false });

  assert.equal(s.step(command("east")), "none");
  let view = s.readView();
  assert.equal(view.tick, 1);
  assert.deepEqual(view.avatars[0].position, point(8, 10));
  assert.deepEqual(view.snapshot.heldPlateIds, []);
  assert.deepEqual(view.snapshot.doors["door-a"], { open: true, deferred: true });
  assert.equal(scene(s).doors.find(d => d.id === "door-a").deferred, true);

  assert.equal(s.step(command("east")), "none");
  view = s.readView();
  assert.deepEqual(view.avatars[0].position, point(13, 10));
  assert.deepEqual(view.snapshot.doors["door-a"], { open: false, deferred: false });

  assert.equal(s.step(command("east")), "none");
  view = s.readView();
  assert.deepEqual(view.avatars[0].position, point(18, 10));
  assert.deepEqual(view.snapshot.heldPlateIds, ["plate-b"]);
  assert.deepEqual(view.snapshot.doors["door-a"], { open: true, deferred: false });
});

test("I04: a plate pressed as the live avatar clears the doorway keeps the door open", () => {
  const s = start({ plates: [{ id: "plate-b", rect: rect(12, 9, 14, 11), doorId: "door-a" }] });
  assert.equal(s.step(command("east")), "none");
  assert.deepEqual(s.readView().snapshot.heldPlateIds, []);
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: true, deferred: true });

  assert.equal(s.step(command("east")), "none");
  assert.deepEqual(s.readView().snapshot.heldPlateIds, ["plate-b"]);
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: true, deferred: false });
  assert.equal(scene(s).doors.find(door => door.id === "door-a").open, true);

  assert.equal(s.step(command("east")), "none");
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: false, deferred: false });
});

test("I04: replay releases its last plate inside the doorway while an unrelated door closes", () => {
  const s = start({
    entry: point(22, 15),
    plate: rect(2, 9, 4, 11),
    doors: [
      { id: "door-a", rect: rect(7, 0, 9, 20), initialOpen: false },
      { id: "door-b", rect: rect(14, 14, 16, 16), initialOpen: false },
    ],
    plates: [{ id: "plate-b", rect: rect(21, 14, 23, 16), doorId: "door-b" }],
  });
  const track = sealTrack(2, 1, point(3, 10), [
    motion(point(3, 10), point(8, 10)),
    motion(point(8, 10), point(13, 10)),
    motion(point(13, 10), point(18, 10)),
    motion(point(18, 10), point(18, 3)),
    motion(point(18, 3), point(23, 3)),
  ], point(23, 3));
  s.attempt.tracks.push(track);

  assert.equal(s.step(command()), "none"); // replay birth on plate-a
  assert.equal(s.readView().snapshot.doors["door-b"].open, true);
  assert.deepEqual(s.readView().avatars.map(a => a.id), [1, 2]);
  assert.equal(s.step(command("east")), "none"); // replay enters door-a as live leaves plate-b
  let view = s.readView();
  assert.deepEqual(view.avatars.find(a => a.id === 2).position, point(8, 10));
  assert.deepEqual(view.snapshot.doors["door-a"], { open: true, deferred: true });
  assert.deepEqual(view.snapshot.doors["door-b"], { open: false, deferred: false });
  assert.equal(view.mode, "playing");
  assert.equal(s.step(command()), "none"); // replay clears door-a
  view = s.readView();
  assert.deepEqual(view.snapshot.doors["door-a"], { open: false, deferred: false });
  assert.equal(view.mode, "playing");
});

test("I04: door contact only breaks a replay when the door is already closed", () => {
  const s = start({ entry: point(3, 15), includePrimaryPlate: false });
  const track = sealTrack(2, 0, point(3, 10), [
    motion(point(3, 10), point(8, 10)),
    motion(point(8, 10), point(13, 10)),
    motion(point(13, 10), point(13, 3)),
    motion(point(13, 3), point(23, 3)),
  ], point(23, 3));
  addCurrentReplay(s, track);
  assert.deepEqual(s.readView().snapshot.doors["door-a"], { open: false, deferred: false });

  assert.equal(s.step(command()), "broken");
  const view = s.readView();
  assert.equal(view.failure.blockerKind, "door");
  assert.equal(view.failure.blockerId, "door-a");
  assert.equal(view.failure.affectedId, 2);
  assert.deepEqual(view.failure.avatars.find(a => a.id === 2).position, point(6, 10));
  const drawn = scene(s);
  assert.equal(drawn.mode, "broken");
  assert.equal(drawn.failure.affectedId, 2);
  assert.equal(drawn.avatars.find(a => a.id === 2).x, 6);
});

test("I04/I09: a wall blocks a recorded sweep and freezes the replay at first contact", () => {
  const s = start({ entry: point(3, 15), wall: rect(7, 9, 9, 11), doors: [], includePrimaryPlate: false });
  const track = sealTrack(7, 0, point(3, 10), [
    motion(point(3, 10), point(13, 10)),
    motion(point(13, 10), point(18, 10)),
    motion(point(18, 10), point(18, 3)),
    motion(point(18, 3), point(23, 3)),
  ], point(23, 3));
  addCurrentReplay(s, track);

  assert.equal(s.step(command()), "broken");
  const view = s.readView();
  assert.equal(view.failure.blockerKind, "wall");
  assert.equal(view.failure.blockerId, "test-wall");
  assert.equal(view.failure.affectedId, 7);
  assert.equal(view.failure.affectedRole, "replay");
  assert.deepEqual(view.failure.avatars.find(a => a.id === 7).position, point(6, 10));
  assert.deepEqual(scene(s).failure.avatars.find(a => a.id === 7).position, point(6, 10));
});

test("I09: a recorded clipped path that rests flush against a wall remains legal", () => {
  const s = start({ entry: point(3, 15), wall: rect(7, 9, 9, 11), doors: [], includePrimaryPlate: false });
  const track = sealTrack(2, 0, point(3, 10), [
    motion(point(3, 10), point(6, 10), { n: 3n, d: 5n }),
    motion(point(6, 10), point(6, 10)),
    motion(point(6, 10), point(6, 3)),
    motion(point(6, 3), point(23, 3)),
  ], point(23, 3));
  addCurrentReplay(s, track);
  const replayPath = track.motions[0];
  const box = avatarFootprint({ id: 2, role: "replay", position: replayPath.from }, s.readView().room);
  assert.equal(firstSolidPenetration(replayPath, box, rect(7, 9, 9, 11)), null);

  assert.equal(s.step(command()), "none");
  const view = s.readView();
  assert.equal(view.mode, "playing");
  assert.deepEqual(view.avatars.find(a => a.id === 2).position, point(6, 10));
  assert.equal(scene(s).avatars.find(a => a.id === 2).x, 6);
});

test("I09: two recorded paths freeze at their fractional crossing with ordered participant IDs", () => {
  const s = start({ entry: point(3, 15), doors: [], includePrimaryPlate: false });
  const lower = sealTrack(3, 0, point(3, 10), [
    motion(point(3, 10), point(13, 10)),
    motion(point(13, 10), point(13, 3)),
    motion(point(13, 3), point(23, 3)),
  ], point(23, 3));
  const higher = sealTrack(7, 0, point(13, 10), [
    motion(point(13, 10), point(3, 10)),
    motion(point(3, 10), point(3, 3)),
    motion(point(3, 3), point(23, 3)),
  ], point(23, 3));
  addCurrentReplays(s, [higher, lower]); // Injection order must not determine the reported pair.

  assert.equal(s.step(command()), "broken");
  const failure = s.readView().failure;
  assert.equal(failure.blockerKind, "avatar");
  assert.equal(failure.affectedId, 3);
  assert.equal(failure.blockerId, 7);
  assert.equal(failure.affectedRole, "replay");
  assert.equal(failure.tick, 0);
  assert.equal(failure.fraction.n * 5n, failure.fraction.d * 2n);
  assert.deepEqual(failure.avatars.map(a => a.id), [1, 3, 7]);
  assert.deepEqual(failure.avatars.find(a => a.id === 3).position, point(7, 10));
  assert.deepEqual(failure.avatars.find(a => a.id === 7).position, point(9, 10));
  const displayed = scene(s);
  assert.deepEqual(displayed.failure.avatars.find(a => a.id === 3).position, point(7, 10));
  assert.equal(displayed.failure.affectedId, 3);
});

function pairScenario({ action, exitWins } = {}) {
  const machine = action ? rect(11, 8, 15, 12) : rect(22, 1, 26, 5);
  const machineCenter = action ? point(13, 10) : point(24, 3);
  const exit = exitWins ? rect(11, 8, 15, 12) : rect(26, 9, 29, 11);
  const s = start({ entry: point(3, 10), speed: 10, halfWidth: 2, halfHeight: 2, pairInset: 1,
    doors: [], includePrimaryPlate: false,
    machine, machineCenter, exit });
  const path = action
    ? [motion(point(13, 10), point(3, 10)), motion(point(3, 10), point(8, 10)), motion(point(8, 10), machineCenter)]
    : [motion(point(13, 10), point(3, 10)), motion(point(3, 10), point(8, 10)),
      motion(point(8, 10), point(8, 3)), motion(point(8, 3), machineCenter)];
  const track = sealTrack(2, 0, point(13, 10), path, machineCenter);
  addCurrentReplay(s, track);
  return s;
}

test("I04/I09: a shallow pair graze is safe through the session and scene", () => {
  const s = start({ entry: point(3, 10), speed: 10, halfWidth: 2, halfHeight: 2, pairInset: 1,
    doors: [], includePrimaryPlate: false });
  const track = sealTrack(2, 0, point(8, 12), [
    motion(point(8, 12)), motion(point(8, 12), point(8, 3)), motion(point(8, 3), point(24, 3)),
  ], point(24, 3));
  addCurrentReplay(s, track);
  const before = s.readView();
  const pairInsetBoxes = before.avatars.map(a => {
    const box = avatarFootprint(a, before.room), inset = before.room.movement.pairInset;
    return { left: box.left + inset, right: box.right - inset, top: box.top + inset, bottom: box.bottom - inset };
  });
  assert.equal(pairInsetBoxes[0].bottom, pairInsetBoxes[1].top);

  assert.equal(s.step(command("east")), "none");
  assert.equal(s.readView().mode, "playing");
  assert.deepEqual(s.readView().avatars.find(a => a.id === 1).position, point(13, 10));
  assert.deepEqual(s.readView().avatars.find(a => a.id === 2).position, point(8, 12));
  assert.equal(scene(s).failure, undefined);
});

test("I04: direct crossing freezes the pair before a same-boundary live activation", () => {
  const s = pairScenario({ action: true });
  assert.equal(s.step(command("east", true)), "broken");
  const view = s.readView(), failure = view.failure;
  assert.equal(view.mode, "broken");
  assert.equal(failure.blockerKind, "avatar");
  assert.equal(failure.affectedId, 2);
  assert.equal(failure.blockerId, 1);
  assert.equal(failure.affectedRole, "replay");
  assert.equal(failure.tick, 0);
  assert.ok(failure.fraction.n > 0n && failure.fraction.n < failure.fraction.d);
  assert.deepEqual(failure.avatars.map(a => a.id), [1, 2]);
  assert.equal(scene(s).failure.blockerId, 1);
  assert.equal(scene(s).avatars.find(a => a.id === 2).x,
    Number(failure.avatars.find(a => a.id === 2).position.x));
});

test("I04: direct crossing freezes the pair before a same-boundary live exit", () => {
  const s = pairScenario({ exitWins: true });
  assert.equal(s.step(command("east")), "broken");
  const failure = s.readView().failure;
  assert.equal(failure.blockerKind, "avatar");
  assert.equal(failure.affectedId, 2);
  assert.equal(failure.blockerId, 1);
  assert.deepEqual(s.readView().avatars.map(a => a.id), [1, 2]);
  assert.equal(scene(s).mode, "broken");
});
