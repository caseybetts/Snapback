import assert from "node:assert/strict";
import test from "node:test";
import { resolvePlatformMotion, stationary } from "../dist/js/geometry.js";
import { loadLevelPack } from "../dist/js/levels.js";
import { platformTickMotions } from "../dist/js/platforms.js";
import { buildScene } from "../dist/js/presentation.js";
import { levelAsset } from "../dist/js/rooms.js";
import { createSession } from "../dist/js/session.js";
import { simulateStep } from "../dist/js/simulation.js";

test("I30 a past ride breaks with deck attribution when the recorded plate is released", () => {
  const loaded = loadLevelPack(levelAsset);
  assert.equal(loaded.ok, true);
  const room = loaded.value.rooms.find(room => room.id === "plate-powered-pit");
  const [deck] = room.platforms;
  const session = createSession(loaded.value, room).value;
  const { presentation } = session.readView();
  session.finishPresentation(presentation.phase, presentation.generation);
  const initial = session.readView();
  const replay = { id: 2, role: "replay", position: {
    x: deck.rect.right - room.movement.halfWidth,
    y: (deck.rect.top + deck.rect.bottom) / 2,
  } };
  const path = resolvePlatformMotion(room, stationary(replay.position.x, replay.position.y),
    platformTickMotions(room, { ...initial.snapshot, heldPlateIds: [deck.plateId] }), deck.id);
  assert.equal(path.to.x - replay.position.x, deck.speed, "the recorded plate held the deck on");
  const outcome = simulateStep({ room, snapshot: initial.snapshot, avatars: [...initial.avatars, replay],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: { motions: [{ ...replay, path }], births: [], terminals: [], itemActions: [] },
  });
  assert.equal(outcome.kind, "break");
  assert.equal(outcome.failure.affectedId, replay.id);
  assert.equal(outcome.failure.blockerKind, "platform");
  assert.equal(outcome.failure.blockerId, deck.id);
  assert.deepEqual(outcome.failure.fraction, { n: 0n, d: 1n });
  assert.deepEqual(outcome.failure.snapshot.platforms[deck.id].position, initial.snapshot.platforms[deck.id].position);
  const scene = buildScene({ ...initial, mode: "broken", failure: outcome.failure }, { width: 960, height: 640 });
  assert.match(scene.detail, /Replay 2 could not follow the recorded path on the platform/);
});

test("I31 a replay that reaches the machine with the wrong item version cannot retire", () => {
  const { room, initial, replay, cells, cellVersions } = itemConflictFixture("machine");
  const outcome = simulateStep({
    room, snapshot: { ...initial.snapshot, cells, cellVersions }, avatars: [...initial.avatars, replay],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: {
      motions: [{ ...replay, path: stationary(replay.position.x, replay.position.y) }],
      births: [], terminals: [{ id: replay.id, tick: 1, position: replay.position, itemId: "amber-cell" }],
      itemActions: [],
    },
  });
  assert.equal(outcome.kind, "break");
  assert.equal(outcome.failure.affectedId, replay.id);
  assert.equal(outcome.failure.blockerId, "amber-cell");
  assert.deepEqual(outcome.failure.snapshot.cells, cells, "neither version is consumed by the failed terminal");
});

test("I32 a replayed portal send freezes at its recorded tick if another version occupies the output", () => {
  const { room, initial, replay, cells, cellVersions } = itemConflictFixture("portal");
  const portal = room.portals[0];
  const outcome = simulateStep({
    room, snapshot: { ...initial.snapshot, cells, cellVersions }, avatars: [...initial.avatars, replay],
    liveCommand: { direction: "idle", actionPressed: false },
    replay: {
      motions: [{ ...replay, path: stationary(replay.position.x, replay.position.y) }],
      births: [], terminals: [], itemActions: [
        { actorId: replay.id, kind: "portal", itemId: "amber-cell", portalId: portal.id, contact: replay.position, tick: 1 },
      ],
    },
  });
  assert.equal(outcome.kind, "break");
  assert.equal(outcome.failure.tick, 1);
  assert.equal(outcome.failure.affectedId, replay.id);
  assert.equal(outcome.failure.blockerKind, "portal");
  assert.equal(outcome.failure.blockerId, portal.id);
  assert.deepEqual(outcome.failure.snapshot.cells, cells, "failed replay leaves both locations intact");
  assert.ok(outcome.failure.targetRect);
});

function itemConflictFixture(region) {
  const loaded = loadLevelPack(levelAsset);
  assert.equal(loaded.ok, true);
  const room = loaded.value.rooms.find(room => room.id === "object-time-machine");
  const session = createSession(loaded.value, room).value;
  const { presentation } = session.readView();
  session.finishPresentation(presentation.phase, presentation.generation);
  const initial = session.readView();
  const portal = room.portals[0];
  const rect = region === "portal" ? portal.rect : room.machine.rect;
  const replay = { id: 2, role: "replay", position: { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 } };
  const id = "@rewind/3";
  const cellVersions = { [id]: { id, baseId: "amber-cell", sourceId: "amber-cell" } };
  const carried = { kind: "carried", avatarId: replay.id };
  const cells = region === "portal"
    ? { "amber-cell": carried, [id]: { kind: "ground", position: portal.output } }
    : { "amber-cell": initial.snapshot.cells["amber-cell"], [id]: carried };
  return { room, initial, replay, cells, cellVersions };
}
