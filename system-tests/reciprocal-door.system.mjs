import assert from "node:assert/strict";
import test from "node:test";
import { levelAsset } from "../dist/js/rooms.js";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";
import { runReciprocalDoorRoute } from "../scripts/reciprocal-door-routes.mjs";

const ids = ["after-you", "hold-that-thought"];
const pack = loadLevelPack(levelAsset).value;
const rooms = ids.map(id => pack.rooms.find(room => room.id === id));

function fresh(room) {
  const created = createSession(pack, room);
  assert.equal(created.ok, true);
  const session = created.value;
  const presentation = session.readView().presentation;
  if (presentation) session.finishPresentation(presentation.phase, presentation.generation);
  return session;
}

function commandsFor(room) {
  return runReciprocalDoorRoute(fresh(room));
}

function play(session, commands) {
  for (const command of commands) {
    const transition = session.step(command);
    const view = session.readView();
    if (view.mode === "broken") return { view, transition };
    assert.notEqual(view.mode, "diagnostic", JSON.stringify(view.diagnostic));
  }
  return { view: session.readView() };
}

test("S37 registers After You before Hold That Thought as adjacent production Levels", () => {
  const order = pack.rooms.map(room => room.id);
  const afterYou = order.indexOf("after-you");
  assert.ok(afterYou >= 0);
  assert.equal(order[afterYou + 1], "hold-that-thought");
  assert.equal(rooms.every(Boolean), true);
});

test("S37 production After You route fails at the middle door when the live avatar omits help", () => {
  const room = rooms[0];
  const intended = commandsFor(room);
  const rewind = intended.findIndex(command => command.actionPressed);
  assert.ok(rewind >= 0, "solo preparation reaches the machine and rewinds");
  const session = fresh(room);
  const prefix = intended.slice(0, rewind + 1);
  const prepared = play(session, prefix);
  assert.equal(prepared.view.mode, "playing");
  for (const command of intended.slice(rewind + 1)) {
    play(session, [command]);
    if (session.readView().snapshot.activatedDoorTriggerIds?.length) break;
  }
  assert.ok(session.readView().snapshot.activatedDoorTriggerIds?.length);
  assert.ok(!session.readView().snapshot.heldPlateIds.includes("return-plate"));
  const outcome = play(session, Array.from({ length: 1600 }, () => ({ direction: "idle", actionPressed: false })));
  assert.equal(outcome.view.mode, "broken");
  assert.equal(outcome.view.failure?.blockerId, "middle-door");
  assert.equal(outcome.view.failure?.affectedRole, "replay");
});

test("S37 Hold That Thought fails if the live avatar releases its return plate immediately", () => {
  const room = rooms[1];
  let rewound = false;
  let closedOnFirstPass = false;
  let closedOnReturn = false;
  let openedForReplay = false;
  const intended = runReciprocalDoorRoute(fresh(room), view => {
    const closed = !view.snapshot.doors["middle-door"].open;
    rewound ||= view.avatars.some(avatar => avatar.role === "replay");
    if (!rewound) closedOnFirstPass ||= closed;
    else {
      closedOnReturn ||= closed;
      openedForReplay ||= closedOnReturn && !closed && view.snapshot.heldPlateIds.includes("return-plate");
    }
  });
  assert.ok(closedOnFirstPass, "the door closes behind the original avatar");
  assert.ok(closedOnReturn, "the door latches again on the one-way return");
  assert.ok(openedForReplay, "the switch at the jamb reopens the latched door");
  const session = fresh(room);
  let afterRewind = false;
  let heldReturnPlate = false;
  let substitutedEarlyLeave = false;
  let leavingReturnPlate = false;
  let earlyLeaveTicks = 0;
  let outcome = { view: session.readView() };
  for (const command of intended) {
    let actual = command;
    if (leavingReturnPlate && !session.readView().snapshot.heldPlateIds.includes("return-plate")) leavingReturnPlate = false;
    if (afterRewind && heldReturnPlate && command.direction === "idle" && !substitutedEarlyLeave) {
      leavingReturnPlate = true;
      substitutedEarlyLeave = true;
    }
    if (leavingReturnPlate) { actual = { direction: "east", actionPressed: false }; earlyLeaveTicks++; }
    outcome = play(session, [actual]);
    if (command.actionPressed) afterRewind = true;
    if (afterRewind && session.readView().snapshot.heldPlateIds.includes("return-plate")) heldReturnPlate = true;
    if (outcome.view.mode === "broken") break;
  }
  assert.equal(heldReturnPlate, true, "the live avatar reached the return plate after rewinding");
  assert.equal(substitutedEarlyLeave, true, "the test released the plate before the replay cleared the middle door");
  assert.ok(earlyLeaveTicks > 1, "the live avatar walks until its footprint clears the plate");
  assert.equal(outcome.view.mode, "broken");
  assert.equal(outcome.view.failure?.blockerId, "middle-door");
  assert.equal(outcome.view.failure?.affectedRole, "replay");
});
