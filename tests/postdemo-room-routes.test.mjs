import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { levelAsset } from "../scripts/baseline-fixtures.mjs";
import { createSession } from "../dist/js/session.js";

const directions = { E: "east", W: "west", N: "north", S: "south", I: "idle" };

function openRoom(id) {
  const loaded = loadLevelPack({ order: [id], rooms: { [id]: levelAsset.rooms[id] } });
  assert.ok(loaded.ok, JSON.stringify(loaded.error));
  const session = createSession(loaded.value);
  assert.ok(session.ok, JSON.stringify(session.error));
  return session.value;
}

function move(session, direction, count, end = "none") {
  for (let index = 1; index <= count; index++) {
    const tick = session.readView().tick + 1;
    const transition = session.step({
      direction: directions[direction],
      actionPressed: end === "rewound" && index === count,
    });
    assert.equal(transition, index === count ? end : "none",
      `${direction} step ${index}/${count} at ${tick}: ${JSON.stringify(session.readView().avatars)}`);
  }
}

function route(session, segments) {
  for (const segment of segments) move(session, ...segment);
}

function waitUntil(session, tick) {
  const steps = tick - session.readView().tick;
  assert.ok(steps >= 0, "Missed the scheduled wait");
  move(session, "I", steps);
}

function finishEast(session, limit = 700) {
  for (let i = 0; i < limit; i++) {
    const transition = session.step({ direction: "east", actionPressed: false });
    if (transition === "game-complete") return;
    assert.equal(transition, "none", `Exit approach interrupted at ${session.readView().tick}`);
  }
  const view = session.readView();
  assert.fail(`No exit at tick ${view.tick}. Avatars: ${JSON.stringify(view.avatars)}`);
}

function checkBridgeHandoff(session, id) {
  const view = session.readView();
  assert.deepEqual(view.snapshot.bridges[id], { occupied: true, collapsed: false });
  const bounds = view.room.bridges.find(bridge => bridge.id === id).rect;
  const { halfWidth, halfHeight } = view.room.movement;
  const occupants = view.avatars.filter(({ position: { x, y } }) =>
    x + halfWidth > bounds.left && x - halfWidth < bounds.right &&
    y + halfHeight > bounds.top && y - halfHeight < bounds.bottom);
  assert.deepEqual(occupants.map(avatar => avatar.role).sort(), ["live", "replay"]);
}

test("U03.4 The Crossing clears with one replay and the known timing margin", () => {
  const session = openRoom("crossing");
  route(session, [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, "rewound"]]);
  assert.equal(session.readView().tick, -9);
  route(session, [["I", 276], ["E", 64], ["N", 64], ["E", 102]]);
  assert.equal(session.readView().snapshot.doors["door-upper"].deferred, true);
  finishEast(session);
});

test("U03.4 Return Route reaches the plate and returns through separate directional passages", () => {
  const session = openRoom("return-route");
  route(session, [["E", 107], ["N", 75], ["W", 53]]);
  assert.deepEqual(session.readView().snapshot.heldPlateIds, ["plate-upper"]);
  route(session, [["I", 220], ["W", 53], ["S", 128], ["W", 12, "rewound"]]);
  route(session, [["E", 140], ["N", 53]]);
  finishEast(session);
});

test("U03.4 Double Lock requires both replay-held gate halves at the shared speed", () => {
  const session = openRoom("double-lock");
  route(session, [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, "rewound"]]);
  assert.equal(session.readView().tick, 51);
  route(session, [["E", 43], ["N", 21], ["I", 365], ["W", 43], ["S", 21, "rewound"]]);
  assert.equal(session.readView().tick, -56);
  route(session, [["E", 64], ["N", 64], ["E", 102]]);
  assert.equal(session.readView().tick, 174);
  assert.deepEqual(session.readView().snapshot.heldPlateIds, ["plate-lower", "plate-upper"]);
  assert.equal(session.readView().avatars.filter(avatar => avatar.role === "replay").length, 2);
  move(session, "E", 117, "game-complete");
});

test("U03.4 either closed Double Lock gate half blocks a live crossing", () => {
  for (const plate of ["upper", "lower"]) {
    const session = openRoom("double-lock");
    if (plate === "upper") {
      route(session, [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, "rewound"]]);
    } else {
      route(session, [["S", 43], ["E", 43], ["I", 500], ["W", 43], ["S", 21, "rewound"]]);
    }
    route(session, [["E", 64], ["N", 64], ["E", 102]]);
    const view = session.readView();
    assert.deepEqual(view.snapshot.heldPlateIds, [`plate-${plate}`]);
    assert.equal(view.avatars.find(avatar => avatar.role === "live").position.x, 2496);
  }
});

test("U03.4 Relay Lab keeps the relay door latched on the route to the exit", () => {
  const session = openRoom("relay-lab");
  route(session, [["E", 64], ["N", 64], ["S", 64]]);
  assert.deepEqual(session.readView().snapshot.latchedRelayIds, ["floor-relay"]);
  assert.equal(session.readView().snapshot.doors["relay-door"].open, true);
  finishEast(session);
});

test("U03.4 Service Tunnel restores a closed relay and replays the eastbound loop", () => {
  const session = openRoom("service-tunnel");
  route(session, [["E", 64], ["N", 64], ["E", 64], ["S", 128], ["W", 128, "rewound"]]);
  assert.equal(session.readView().snapshot.doors["relay-door"].open, false);
  route(session, [["N", 128], ["E", 149], ["S", 64]]);
  finishEast(session);
  assert.deepEqual(session.readView().snapshot.latchedRelayIds, ["service-relay"]);
});

test("U03.4 Service Tunnel's relay is behind its one-way approach", () => {
  const session = openRoom("service-tunnel");
  // Reach the relay's former bypass location without crossing the service wall.
  route(session, [["E", 64], ["N", 40]]);
  move(session, "E", 30);
  assert.equal(session.readView().avatars[0].position.x, 1472);
  assert.deepEqual(session.readView().snapshot.latchedRelayIds, [],
    "The relay should require crossing the one-way approach");
});

test("U03.4 Test Span collapses, offers a westbound return, and restores the span", () => {
  const session = openRoom("test-span");
  move(session, "E", 214);
  assert.equal(session.readView().snapshot.bridges["fragile-span"].collapsed, true);
  route(session, [["S", 64], ["W", 214, "rewound"]]);
  assert.equal(session.readView().snapshot.bridges["fragile-span"].collapsed, false);
  route(session, [["N", 85], ["E", 182]]);
  waitUntil(session, 185);
  checkBridgeHandoff(session, "fragile-span");
  route(session, [["E", 53], ["S", 21]]);
  finishEast(session);
});

test("U03.4 Load Test shares the span across two lanes and clears the far plate door", () => {
  const session = openRoom("load-test");
  route(session, [["N", 21], ["E", 213], ["N", 43], ["I", 240], ["S", 128], ["W", 213, "rewound"]]);
  route(session, [["N", 43], ["E", 184]]);
  waitUntil(session, 200);
  checkBridgeHandoff(session, "wide-span");
  route(session, [["E", 51], ["N", 21]]);
  finishEast(session);
});

test("U03.4 Pulse Chamber holds an eastward approach until the shutter opens", () => {
  const session = openRoom("pulse-chamber");
  move(session, "E", 175);
  const view = session.readView();
  assert.equal(view.snapshot.shutters["pulse-shutter"].open, false);
  assert.equal(view.avatars[0].position.x, 2496);
  finishEast(session);
});

test("U03.4 Phase Shift clears the replay door and a separately timed shutter", () => {
  const session = openRoom("phase-shift");
  route(session, [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, "rewound"]]);
  route(session, [["E", 64], ["N", 64]]);
  finishEast(session);
});

test("U03.4 Final Experiment clears the relay loop, bridge handoff, plate door, and shutter", () => {
  const session = openRoom("final-experiment");
  route(session, [
    ["N", 21], ["E", 64], ["N", 43], ["W", 21], ["E", 21], ["S", 64],
    ["E", 64], ["N", 21], ["E", 85], ["N", 43], ["I", 240], ["S", 128],
    ["W", 85], ["N", 64], ["W", 128], ["S", 64, "rewound"],
  ]);
  route(session, [["N", 64], ["E", 128], ["S", 21], ["E", 54]]);
  waitUntil(session, 380);
  checkBridgeHandoff(session, "handoff-span");
  route(session, [["E", 46], ["N", 21]]);
  finishEast(session);
});
