import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { levelAsset } from "../scripts/baseline-fixtures.mjs";
import { createSession } from "../dist/js/session.js";
import { resolveLiveMotion } from "../dist/js/geometry.js";
import { expansionRoomIds, expansionRoutes } from "../scripts/round-campaign-routes.mjs";

const directions = { E: "east", W: "west", N: "north", S: "south", I: "idle" };
function openRoom(id) {
  const loaded = loadLevelPack({ order: [id], rooms: { [id]: levelAsset.rooms[id] } });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.error));
  const session = createSession(loaded.value);
  assert.equal(session.ok, true, JSON.stringify(session.error));
  return session.value;
}
const live = view => view.avatars.find(avatar => avatar.role === "live");

function route(session, schedule, observe = () => {}) {
  for (const [direction, count, pressOnLast = false] of schedule) {
    for (let index = 1; index <= count; index++) {
      const transition = session.step({ direction: directions[direction], actionPressed: pressOnLast && index === count });
      const view = session.readView();
      assert.notEqual(view.mode, "broken", JSON.stringify(view.failure, (_, value) => typeof value === "bigint" ? String(value) : value));
      assert.notEqual(view.mode, "diagnostic", view.diagnostic?.message);
      observe(view, transition);
    }
  }
}

function fullSchedule(fixture) {
  return [fixture.courier, fixture.courierOne, fixture.courierTwo, fixture.liveAfterRewind].flatMap(steps => steps ?? []);
}

test("R35 expansion route fixtures cover rooms 11–20", () => {
  assert.deepEqual(expansionRoomIds, [
    "power-up", "matching-circuit", "handoff", "return-service", "power-and-pressure",
    "timed-delivery", "bridge-relay", "two-deliveries", "keep-the-route-clear", "last-light",
  ]);
  for (const id of expansionRoomIds) {
    const room = openRoom(id).readView().room;
    assert.equal(room.id, id);
    const fixture = expansionRoutes[id];
    assert.equal(fixture.rewindTicks, room.machine.rewindTicks);
    assert.ok(fullSchedule(fixture).length > 0, `${id} has no authored route`);
  }
});

for (const id of expansionRoomIds) {
  test(`R35 ${id} has an exact executable solution`, () => {
    const session = openRoom(id);
    const fixture = expansionRoutes[id];
    let steps = 0;
    let completionStep;
    const schedule = fullSchedule(fixture);
    route(session, schedule, (view, transition) => {
      steps++;
      if (transition === "game-complete") completionStep = steps;
    });
    assert.equal(session.readView().mode, "game-complete", `${id} never cleared`);
    assert.equal(completionStep, steps, "exit is reached at the last scheduled input tick");
    assert.equal(session.readView().tick, fixture.checkpoints.exitTick);
    assert.ok(Object.values(session.readView().snapshot.cells).every(location => location.kind === "installed"),
      "each authored cell is installed on the intended solution");
  });
}

test("R35 Handoff follows the authored drop, plate hold, rewind, pickup, and install route", () => {
  const session = openRoom("handoff");
  const fixture = expansionRoutes.handoff;
  route(session, fixture.courier.slice(0, 5));
  let view = session.readView();
  assert.equal(view.tick, 180);
  assert.deepEqual(view.snapshot.cells["exchange-cell"], { kind: "ground", position: { x: 2048, y: 1020 } });
  route(session, fixture.courier.slice(5, 7));
  assert.equal(session.readView().tick, 440);
  assert.deepEqual(session.readView().snapshot.heldPlateIds, ["distant-plate"]);
  route(session, fixture.courier.slice(7));
  view = session.readView();
  assert.equal(view.tick, -120);
  route(session, [...fixture.liveAfterRewind.slice(0, 3), ["I", 32]]);
  assert.equal(session.readView().tick, 179);
  assert.equal(session.readView().snapshot.cells["exchange-cell"].kind, "carried");
  route(session, [["I", 1]]);
  assert.equal(session.readView().snapshot.cells["exchange-cell"].kind, "ground");
  route(session, [["I", 24], ...fixture.liveAfterRewind.slice(4, 6)]);
  view = session.readView();
  assert.equal(view.tick, 237);
  assert.deepEqual(view.snapshot.cells["exchange-cell"], { kind: "carried", avatarId: live(view).id });
  route(session, fixture.liveAfterRewind.slice(6));
  view = session.readView();
  assert.equal(view.snapshot.cells["exchange-cell"].kind, "installed");
  assert.equal(view.snapshot.cells["exchange-cell"].socketId, "amber-socket");
  assert.equal(view.snapshot.doors["plate-gate"].open, true);
  assert.equal(view.snapshot.doors["socket-gate"].open, true);
  assert.equal(view.mode, "game-complete");
});

test("R35 Handoff solo detour stops at the closed plate gate", () => {
  const session = openRoom("handoff");
  route(session, [["E", 80], ["I", 20, true], ["E", 48], ["S", 21], ["I", 11, true], ["S", 85], ["N", 85], ["E", 200]]);
  const view = session.readView();
  assert.equal(view.mode, "playing");
  assert.equal(view.snapshot.doors["plate-gate"].open, false);
  assert.equal(view.avatars[0].position.x, 3264);
});

test("R35 Power Up stops at the socket gate when the avatar carries an uninstalled cell", () => {
  const session = openRoom("power-up");
  route(session, [["E", 43], ["I", 1, true], ["E", 180]]);
  const view = session.readView();
  assert.equal(view.mode, "playing");
  assert.equal(view.snapshot.cells["amber-cell"].kind, "carried");
  assert.equal(view.snapshot.doors["socket-gate"].open, false);
  assert.equal(live(view).position.x, 2496);
});

test("R35 Matching Circuit blocks both a mismatched installation and a route with just one socket filled", () => {
  const session = openRoom("matching-circuit");
  route(session, [["S", 64], ["E", 21], ["I", 1, true], ["E", 107], ["N", 107], ["I", 1, true]]);
  let view = session.readView();
  assert.equal(view.snapshot.cells["blue-cell"].kind, "carried");
  assert.equal(view.snapshot.doors["amber-gate"].open, false);
  assert.equal(session.restart(), "restarted");
  const fixture = expansionRoutes["matching-circuit"];
  route(session, [...fixture.courier.slice(0, 6), ["S", 43], ["E", 150]]);
  view = session.readView();
  assert.equal(view.snapshot.doors["amber-gate"].open, true);
  assert.equal(view.snapshot.doors["blue-gate"].open, false);
  assert.equal(live(view).position.x, 3264);
});

test("R35 Timed Delivery clips the occupied route while its shutter is closed, and the return is inbound only", () => {
  const session = openRoom("timed-delivery");
  const fixture = expansionRoutes["timed-delivery"];
  route(session, fixture.courier.slice(0, 3));
  let view = session.readView();
  assert.equal(view.tick, 151);
  assert.equal(view.snapshot.cells["timed-cell"].kind, "carried");
  assert.equal(view.snapshot.shutters["periodic-shutter"].open, false);
  assert.equal(live(view).position.x, 2240);
  route(session, fixture.courier.slice(3, 4));
  view = session.readView();
  assert.equal(view.tick, 360);
  assert.equal(view.snapshot.shutters["periodic-shutter"].open, true);
  assert.equal(session.restart(), "restarted");
  route(session, [["S", 85], ["E", 200]]);
  assert.equal(live(session.readView()).position.x, 2240);
});

test("R35 Bridge Relay shares the span for a second and clips when the live version waits too long", () => {
  const session = openRoom("bridge-relay");
  const fixture = expansionRoutes["bridge-relay"];
  route(session, fixture.courier);
  assert.equal(session.readView().tick, -68);
  let sharedBoundaries = 0;
  route(session, fixture.liveAfterRewind.slice(0, 5), view => {
    if (view.tick < 198 || view.tick > 258) return;
    const [first, second] = view.avatars;
    for (const avatar of [first, second]) assert.equal(avatar.position.x, 2432);
    assert.ok(Math.abs(first.position.y - second.position.y) >= 256);
    assert.equal(view.snapshot.bridges["shared-bridge"].occupied, true);
    sharedBoundaries++;
  });
  assert.equal(sharedBoundaries, 61);
  assert.equal(session.restart(), "restarted");
  route(session, [...fixture.courier, ...fixture.liveAfterRewind.slice(0, 2), ["I", 205], ["E", 100]]);
  const view = session.readView();
  assert.equal(view.snapshot.bridges["shared-bridge"].collapsed, true);
  assert.equal(live(view).position.x, 2240);
});

test("R35 Return Service preserves the carried cell, blocks outbound return and leaves a second of gate slack", () => {
  const session = openRoom("return-service");
  route(session, [["S", 64], ["E", 200]]);
  assert.equal(live(session.readView()).position.x, 1216, "westbound return blocks eastward entry");
  assert.equal(session.restart(), "restarted");
  const fixture = expansionRoutes["return-service"];
  route(session, [...fixture.courier.slice(0, 7), ["E", 300]]);
  let view = session.readView();
  assert.equal(view.snapshot.doors["socket-gate"].open, true);
  assert.equal(view.snapshot.doors["pressure-gate"].open, false);
  assert.equal(live(view).position.x, 4288, "socket installation alone does not reach the exit");
  assert.equal(session.restart(), "restarted");
  let closes;
  route(session, fixture.courier, current => {
    if (current.tick > 641 && !current.snapshot.doors["pressure-gate"].open) closes ??= current.tick;
  });
  view = session.readView();
  assert.equal(view.tick, 207);
  assert.equal(view.snapshot.doors["socket-gate"].open, false);
  const carrier = view.avatars.find(avatar => avatar.role === "replay");
  assert.deepEqual(view.snapshot.cells["service-cell"], { kind: "carried", avatarId: carrier.id });
  let enters;
  route(session, fixture.liveAfterRewind, current => {
    if (live(current).position.x > 4288) enters ??= current.tick;
  });
  assert.ok(closes - enters >= 60, `pressure-gate window closes at ${closes}, live enters at ${enters}`);
});

test("R35 Power and Pressure restores the installed socket while the remote pressure gate remains independent", () => {
  const session = openRoom("power-and-pressure");
  const fixture = expansionRoutes["power-and-pressure"];
  route(session, [...fixture.courier.slice(0, 4), ["E", 300]]);
  assert.equal(live(session.readView()).position.x, 4032, "without a plate hold the second gate stops travel");
  assert.equal(session.restart(), "restarted");
  route(session, fixture.courier);
  const view = session.readView();
  assert.equal(view.tick, 225);
  assert.deepEqual(view.snapshot.cells["hub-cell"], { kind: "installed", socketId: "hub-socket" });
  assert.equal(view.snapshot.doors["socket-gate"].open, true);
  assert.equal(view.snapshot.doors["plate-gate"].open, false);
});

test("R35 Two Deliveries requires both socket gates and both split gate halves", () => {
  const session = openRoom("two-deliveries");
  const fixture = expansionRoutes["two-deliveries"];
  route(session, fixture.courierOne);
  assert.equal(session.readView().tick, -65);
  route(session, fixture.courierTwo);
  assert.equal(session.readView().tick, -263);
  assert.ok(Object.values(session.readView().snapshot.cells).every(location => location.kind === "ground"));
  route(session, fixture.liveAfterRewind.slice(0, 3));
  const view = session.readView();
  assert.deepEqual(view.snapshot.heldPlateIds, ["north-plate", "south-plate"]);
  assert.equal(view.avatars.filter(avatar => avatar.role === "replay").length, 2);
  for (const door of view.room.doors) {
    assert.equal(view.snapshot.doors[door.id].open, true, door.id);
    const pose = { ...live(view), position: { x: door.rect.left - view.room.movement.halfWidth, y: 1792 } };
    const closed = { ...door, kind: "door" };
    const crossing = resolveLiveMotion(view.room, pose, "east", [closed]);
    assert.deepEqual(crossing.to, pose.position, `closing just ${door.id} blocks the intended center line`);
  }
});

test("R35 Keep the Route Clear blocks without the relay and detects both courier interference types", () => {
  const session = openRoom("keep-the-route-clear");
  const fixture = expansionRoutes["keep-the-route-clear"];
  route(session, [...fixture.courier, ["E", 112], ["N", 32], ["E", 37], ["I", 13], ["N", 96],
    ...fixture.liveAfterRewind.slice(4, 6), ["E", 180]]);
  const view = session.readView();
  assert.equal(view.snapshot.doors["relay-gate"].open, false);
  assert.equal(live(view).position.x, 4032);
  assert.equal(session.restart(), "restarted");
  route(session, [...fixture.courier, ["N", 128], ["E", 13]]);
  assert.equal(session.step({ direction: "east", actionPressed: false }), "broken");
  assert.equal(session.readView().failure.blockerKind, "avatar");
  assert.equal(session.restart(), "restarted");

  const earlierLanding = fixture.courier.map((part, index) => index === 8 ? ["I", 150] : part);
  route(session, [...earlierLanding, ["E", 21], ["N", 149], ["I", 1, true], ["S", 50]]);
  assert.equal(session.step({ direction: "south", actionPressed: false }), "broken");
  const failure = session.readView().failure;
  assert.equal(failure.tick, 86);
  assert.equal(failure.blockerKind, "item");
  assert.equal(failure.blockerId, "route-cell");
});

test("R35 Last Light blocks a missed socket or a closed shutter and allows an immediate crossing on an earlier phase", () => {
  const session = openRoom("last-light");
  const fixture = expansionRoutes["last-light"];
  const beforeInstall = [...fixture.courier, ...fixture.liveAfterRewind.slice(0, 7)];
  route(session, [...beforeInstall, ["E", 90]]);
  let view = session.readView();
  assert.equal(view.snapshot.doors["socket-gate"].open, false);
  assert.equal(live(view).position.x, 3776);
  assert.equal(session.restart(), "restarted");
  route(session, [...beforeInstall, ...fixture.liveAfterRewind.slice(7, 10)]);
  view = session.readView();
  assert.equal(view.tick, 585);
  assert.equal(view.snapshot.shutters["last-shutter"].open, false);
  assert.equal(live(view).position.x, 4288);
  assert.equal(session.restart(), "restarted");
  route(session, [...beforeInstall, ["I", 1, true], ["E", 113]]);
  view = session.readView();
  assert.equal(view.mode, "game-complete");
  assert.equal(view.tick, 479, "the faster route reaches the shutter during its existing open interval");
});
