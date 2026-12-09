import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";

const command = (direction = "idle", actionPressed = false) => ({ direction, actionPressed });

function reciprocalRoom(id = "reciprocal-fixture", destinationTick = 1) {
  return {
    id, title: "Reciprocal fixture", hint: "Latch the door.",
    bounds: { left: 0, top: 0, right: 1000, bottom: 1000 },
    entry: { x: 100, y: 500 },
    machine: { id: `${id}-machine`, rect: { left: 790, top: 490, right: 810, bottom: 510 },
      activationCenter: { x: 800, y: 500 }, rewindSeconds: (8 - destinationTick) / 60 },
    exit: { id: `${id}-exit`, rect: { left: 900, top: 900, right: 950, bottom: 950 } },
    walls: [],
    doors: [{ id: `${id}-middle`, rect: { left: 500, top: 100, right: 520, bottom: 200 }, initialOpen: true }],
    plates: [{ id: `${id}-return`, rect: { left: 600, top: 600, right: 650, bottom: 650 }, doorId: `${id}-middle` }],
    doorTriggers: [{ id: `${id}-trigger`, rect: { left: 240, top: 440, right: 360, bottom: 560 }, doorId: `${id}-middle` }],
    movement: { speed: 100, halfWidth: 10, halfHeight: 10, pairInset: 1 },
  };
}

function sessionFor(rooms) {
  const pack = { order: rooms.map(room => room.id), rooms: Object.fromEntries(rooms.map(room => [room.id, room])) };
  const loaded = loadLevelPack(pack);
  assert.equal(loaded.ok, true, loaded.ok ? "" : JSON.stringify(loaded.error));
  const created = createSession(loaded.value);
  assert.equal(created.ok, true, created.ok ? "" : JSON.stringify(created.error));
  return created.value;
}

test("I34 rejected reciprocal-door rewind preserves history, tracks, builder, and rewind signal", () => {
  const room = reciprocalRoom();
  // The destination avatar at tick 1 is x=200. This initially open door is
  // changed only in the stored destination snapshot to force landing rejection.
  room.doors[0].rect = { left: 190, top: 490, right: 210, bottom: 510 };
  const s = sessionFor([room]);
  for (let i = 0; i < 7; i++) assert.equal(s.step(command("east")), "none");
  const target = s.attempt.history.snapshots.get(1);
  assert.ok(target);
  s.attempt.history.snapshots.set(1, Object.freeze({ ...target,
    doors: Object.freeze({ ...target.doors, [room.doors[0].id]: Object.freeze({ open: false, deferred: false }) }) }));

  const snapshots = [...s.attempt.history.snapshots.entries()];
  const tracks = s.attempt.tracks;
  const builder = s.attempt.builder;
  const pulse = s.readView().rewindPulse;
  assert.equal(s.step(command("idle", true)), "broken", "closed restored door rejects the landing");
  assert.deepEqual([...s.attempt.history.snapshots.entries()], snapshots);
  assert.strictEqual(s.attempt.tracks, tracks);
  assert.strictEqual(s.attempt.builder, builder);
  assert.deepEqual(s.readView().rewindPulse, pulse, "rejected landing does not advance rewind signal");
  assert.equal(s.readView().failure.blockerId, room.doors[0].id);
});

test("I34 restart and room selection seed fresh reciprocal-door latch state", () => {
  const first = reciprocalRoom("reciprocal-one");
  const second = reciprocalRoom("reciprocal-two");
  const s = sessionFor([first, second]);
  assert.equal(s.step(command("east")), "none");
  assert.equal(s.step(command("east")), "none");
  assert.deepEqual(s.readView().snapshot.activatedDoorTriggerIds, ["reciprocal-one-trigger"]);
  assert.equal(s.restart(), "restarted");
  assert.deepEqual(s.readView().snapshot.activatedDoorTriggerIds, []);
  assert.equal(s.readView().snapshot.doors["reciprocal-one-middle"].open, true);

  assert.equal(s.step(command("east")), "none");
  assert.equal(s.step(command("east")), "none");
  assert.deepEqual(s.readView().snapshot.activatedDoorTriggerIds, ["reciprocal-one-trigger"]);
  assert.equal(s.selectRoom("reciprocal-two"), "room-changed");
  assert.equal(s.readView().room.id, "reciprocal-two");
  assert.deepEqual(s.readView().snapshot.activatedDoorTriggerIds, []);
  assert.equal(s.readView().snapshot.doors["reciprocal-two-middle"].open, true);
});
