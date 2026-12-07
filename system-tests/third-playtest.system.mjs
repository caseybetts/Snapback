import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { createSession } from "../dist/js/session.js";
import { finishAnimation, runCurrentRoute } from "../scripts/current-campaign-routes.mjs";

test("S28 a second rewind replays the original object's arrival without replenishing the booth", () => {
  const id = "object-time-machine";
  const loaded = loadLevelPack({ order: [id], rooms: { [id]: levelAsset.rooms[id] } });
  assert.equal(loaded.ok, true);
  const newSession = () => createSession(loaded.value).value;
  const commands = runCurrentRoute(newSession());
  const session = newSession();
  finishAnimation(session);
  let firstRewind;
  for (const command of commands) {
    const transition = session.step(command);
    assert.notEqual(transition, "broken");
    assert.notEqual(transition, "diagnostic");
    if (transition === "rewound") { firstRewind = session.readView(); break; }
  }
  assert.equal(firstRewind?.objectTransfer?.phase, "armed");
  const transfer = firstRewind.objectTransfer;
  assert.ok(firstRewind.tick < transfer.arrivalTick);

  assert.equal(session.step({ direction: "idle", actionPressed: true }), "rewound");
  assert.equal(session.readView().rewindPulse.sequence, 2);
  assert.deepEqual(session.readView().objectTransfer, transfer);
  assert.ok(session.readView().tick < firstRewind.tick);
  assert.equal(session.readView().snapshot.objectArrivalApplied, undefined);

  // Leave the machine and both courier lanes before the original track starts.
  for (let i = 0; i < 25; i++) assert.equal(session.step({ direction: "north", actionPressed: false }), "none");
  const stepsToArrival = transfer.arrivalTick - session.readView().tick;
  for (let i = 0; i < stepsToArrival; i++) {
    assert.equal(session.step({ direction: "idle", actionPressed: false }), "none");
  }
  const arrival = session.readView();
  assert.equal(arrival.tick, transfer.arrivalTick);
  assert.equal(arrival.snapshot.objectArrivalApplied, true);
  assert.deepEqual(Object.entries(arrival.snapshot.cells), [
    [transfer.itemId, { kind: "ground", position: transfer.output }],
  ]);
  for (let i = arrival.tick; i <= transfer.sendTick; i++) {
    assert.equal(session.step({ direction: "idle", actionPressed: false }), "none");
  }
  assert.equal(session.readView().tick, transfer.sendTick + 1);
  assert.deepEqual(session.readView().snapshot.cells, arrival.snapshot.cells);
  assert.deepEqual(session.readView().objectTransfer, transfer);
});
