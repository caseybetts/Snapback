import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";
import { simulateStep } from "../dist/js/simulation.js";
import { emptySnapshot } from "../dist/js/puzzles.js";

const command = (direction = "idle", actionPressed = false) => ({ direction, actionPressed });
const avatar = (id, role, x, y) => ({ id, role, position: { x, y } });
const path = (from, to) => ({ from, to, stopFraction: from.x === to.x && from.y === to.y
  ? { n: 0n, d: 1n } : { n: 1n, d: 1n } });

function reciprocalRoom(destinationTick, { landingOnTrigger = false } = {}) {
  const trigger = landingOnTrigger
    ? { left: 800, top: 440, right: 920, bottom: 560 }
    : { left: 240, top: 440, right: 360, bottom: 560 };
  return {
    id: "reciprocal-fixture", title: "Reciprocal fixture", hint: "Latch the door.",
    bounds: { left: 0, top: 0, right: 1000, bottom: 1000 },
    entry: { x: 100, y: 500 },
    machine: { id: "machine", rect: landingOnTrigger
      ? { left: 770, top: 490, right: 800, bottom: 510 }
      : { left: 790, top: 490, right: 810, bottom: 510 },
      activationCenter: landingOnTrigger ? { x: 785, y: 500 } : { x: 800, y: 500 },
      rewindSeconds: (8 - destinationTick) / 60 },
    exit: { id: "exit", rect: { left: 900, top: 900, right: 950, bottom: 950 } },
    walls: [],
    doors: [{ id: "middle", rect: { left: 500, top: 100, right: 520, bottom: 200 }, initialOpen: true }],
    plates: [{ id: "return", rect: { left: 600, top: 600, right: 650, bottom: 650 }, doorId: "middle" }],
    doorTriggers: [{ id: "help-back", rect: trigger, doorId: "middle" }],
    movement: { speed: 100, halfWidth: 10, halfHeight: 10, pairInset: 1 },
  };
}

function sessionFor(room) {
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, loaded.ok ? "" : JSON.stringify(loaded.error));
  const created = createSession(loaded.value);
  assert.equal(created.ok, true, created.ok ? "" : JSON.stringify(created.error));
  return created.value;
}

function driveToActivation(s) {
  for (let i = 0; i < 7; i++) assert.equal(s.step(command("east")), "none");
  assert.equal(s.readView().tick, 7);
  assert.equal(s.step(command("idle", true)), "rewound");
}

test("I33/I34 R61-62 rewind resolves trigger latch before, at, and after its activation boundary", () => {
  for (const [destination, expectedLatch] of [[1, false], [2, true], [3, true]]) {
    const s = sessionFor(reciprocalRoom(destination));
    driveToActivation(s);
    const view = s.readView();
    assert.equal(view.tick, destination);
    assert.deepEqual(view.snapshot.activatedDoorTriggerIds ?? [], expectedLatch ? ["help-back"] : []);
    assert.equal(view.snapshot.doors.middle.open, !expectedLatch,
      "an activated door closes when no linked plate holds it");
    const storedLanding = s.attempt.history.snapshots.get(destination);
    assert.deepEqual(storedLanding.activatedDoorTriggerIds ?? [], expectedLatch ? ["help-back"] : [],
      "the branch snapshot retains the trigger latch");
    assert.equal(storedLanding.doors.middle.open, !expectedLatch,
      "the branch snapshot retains the reconciled door state");
    assert.equal(s.attempt.tracks.length, 1);
  }
});

test("I34 R61 prehistory landing stays negative and a live landing on the trigger latches atomically", () => {
  const before = sessionFor(reciprocalRoom(-1));
  driveToActivation(before);
  assert.equal(before.readView().tick, -1);
  assert.deepEqual(before.readView().snapshot.activatedDoorTriggerIds, []);

  const onTrigger = sessionFor(reciprocalRoom(-1, { landingOnTrigger: true }));
  driveToActivation(onTrigger);
  assert.equal(onTrigger.readView().tick, -1);
  assert.deepEqual(onTrigger.readView().snapshot.activatedDoorTriggerIds, ["help-back"]);
  assert.equal(onTrigger.readView().snapshot.doors.middle.open, false);
});

test("I33 R61 simulateStep reports replay obstruction by a latched closed door", () => {
  const s = sessionFor(reciprocalRoom(1));
  const room = s.readView().room;
  const base = emptySnapshot(room, 4);
  const scale = room.coordinateScale;
  const snapshot = { ...base, activatedDoorTriggerIds: ["help-back"],
    doors: { ...base.doors, middle: { open: false, deferred: false } } };
  const live = avatar(1, "live", 100 * scale, 800 * scale);
  const replay = avatar(2, "replay", 480 * scale, 150 * scale);
  const result = simulateStep({ room, snapshot, avatars: [live, replay],
    liveCommand: command(), replay: { motions: [{ id: 2, role: "replay", path: path(replay.position, { x: 540 * scale, y: 150 * scale }) }], births: [], terminals: [] } });
  assert.equal(result.kind, "break");
  assert.equal(result.failure.affectedId, 2);
  assert.equal(result.failure.blockerKind, "door");
  assert.equal(result.failure.blockerId, "middle");
});

test("I33 R61 boundary trigger sampling includes arrivals and excludes terminal retirements", () => {
  const s = sessionFor(reciprocalRoom(1));
  const original = s.readView().room;
  const scale = original.coordinateScale;
  const live = avatar(1, "live", 100 * scale, 800 * scale);
  const arriving = avatar(2, "replay", 300 * scale, 500 * scale);
  const birthState = emptySnapshot(original, 0);
  const birth = simulateStep({ room: original, snapshot: birthState, avatars: [live],
    liveCommand: command(), replay: { motions: [], births: [arriving], terminals: [] } });
  assert.equal(birth.kind, "success");
  assert.deepEqual(birth.nextSnapshot.activatedDoorTriggerIds, ["help-back"]);
  assert.equal(birth.nextSnapshot.doors.middle.open, false,
    "the arriving replay activates the threshold before the following interval");

  const retirementRoom = { ...original, doorTriggers: [{ id: "help-back",
    rect: { left: 740 * scale, top: 440 * scale, right: 860 * scale, bottom: 560 * scale }, doorId: "middle" }] };
  const retiring = avatar(3, "replay", (original.machine.rect.left + original.machine.rect.right) / 2,
    (original.machine.rect.top + original.machine.rect.bottom) / 2);
  const retireState = emptySnapshot(retirementRoom, 7);
  const retirement = simulateStep({ room: retirementRoom, snapshot: retireState, avatars: [live, retiring],
    liveCommand: command(), replay: { motions: [{ id: 3, role: "replay", path: path(retiring.position, retiring.position) }],
      births: [], terminals: [{ id: 3, tick: 8, position: retiring.position }] } });
  assert.equal(retirement.kind, "success", JSON.stringify(retirement.diagnostic));
  assert.deepEqual(retirement.nextAvatars.map(item => item.id), [1]);
  assert.deepEqual(retirement.nextSnapshot.activatedDoorTriggerIds, [],
    "a terminal replay is removed before trigger boundary occupancy is sampled");
  assert.equal(retirement.nextSnapshot.doors.middle.open, true);
});
