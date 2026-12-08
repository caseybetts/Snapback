import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { createSession } from "../dist/js/session.js";
import { finishAnimation, runCurrentRoute } from "../scripts/current-campaign-routes.mjs";

test("S35 rewinding before a production portal send replays the same transfer in order", () => {
  const id = "object-time-machine";
  const loaded = loadLevelPack({ order: [id], rooms: { [id]: levelAsset.rooms[id] } });
  assert.equal(loaded.ok, true);
  const room = loaded.value.rooms[0];
  const portal = room.portals[0];
  const session = createSession(loaded.value).value;
  const commands = runCurrentRoute(createSession(loaded.value).value);
  finishAnimation(session);
  const live = () => session.readView().avatars.find(avatar => avatar.role === "live");
  const output = () => session.readView().snapshot.cells["amber-cell"];
  const onOutput = () => output()?.kind === "ground" && output().position.x === portal.output.x &&
    output().position.y === portal.output.y;
  const step = (direction, actionPressed = false, expected = "none") => {
    assert.equal(session.step({ direction, actionPressed }), expected);
  };
  for (const command of commands) {
    step(command.direction, command.actionPressed);
    if (onOutput()) break;
  }
  assert.ok(onOutput(), "the production route reaches the output before rewinding");
  const sendTick = session.readView().tick;
  const heldOrElsewhere = () => assert.ok(!onOutput(), "the item has not been sent yet in restored history");
  const center = { x: (room.machine.rect.left + room.machine.rect.right) / 2,
    y: (room.machine.rect.top + room.machine.rect.bottom) / 2 };
  for (const [axis, low, high] of [["x", "west", "east"], ["y", "north", "south"]]) {
    for (let i = 0; i < 120 && Math.abs(live().position[axis] - center[axis]) >= room.movement.speed; i++)
      step(live().position[axis] > center[axis] ? low : high);
  }
  step("idle", true, "rewound");
  assert.ok(session.readView().tick < sendTick);
  heldOrElsewhere();
  for (let i = 0; i < 36; i++) step("south");
  while (session.readView().tick < sendTick - 1) step("idle");
  heldOrElsewhere();
  step("idle");
  assert.equal(session.readView().tick, sendTick);
  assert.deepEqual(Object.entries(session.readView().snapshot.cells), [
    ["amber-cell", { kind: "ground", position: portal.output }],
  ]);
  while (session.readView().avatars.some(avatar => avatar.role === "replay")) step("idle");
  assert.ok(onOutput(), "the retired replay leaves the item at the portal output");
  session.restart();
  assert.deepEqual(output(), { kind: "ground", position: room.cells[0].initialPosition });
});
