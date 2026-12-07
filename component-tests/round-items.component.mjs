import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { buildScene } from "../dist/js/presentation.js";
import { createSession } from "../dist/js/session.js";

const point = (x, y) => ({ x: x * 256, y: y * 256 });
const rect = (left, top, right, bottom) => {
  const start = point(left, top);
  const end = point(right, bottom);
  return { left: start.x, top: start.y, right: end.x, bottom: end.y };
};
const cellId = "amber-cell";
const socketId = "amber-socket";
const gateId = "socket-gate";
const ground = { kind: "ground", position: point(4, 2) };
const installed = { kind: "installed", socketId };

function courierSession(rewindSeconds = 12) {
  const room = {
    id: "courier", title: "Courier fixture", hint: "Deliver the cell.",
    bounds: rect(0, 0, 14, 13), walls: [],
    entry: point(2, 2),
    machine: { id: "machine", rect: rect(1.5, 7.5, 2.5, 8.5), activationCenter: point(2, 8), rewindSeconds },
    exit: { id: "exit", rect: rect(12, 1, 13, 2) },
    doors: [{ id: gateId, rect: rect(11, 1, 12, 2), initialOpen: false }],
    plates: [],
    movement: { speed: 12, halfWidth: 64, halfHeight: 64, pairInset: 16 },
    cells: [{ id: cellId, type: "amber", initialPosition: ground.position }],
    sockets: [{ id: socketId, rect: rect(8.5, 3.5, 9.5, 4.5), accepts: "amber", doorId: gateId }],
  };
  const pack = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(pack.ok, true, JSON.stringify(pack.ok ? null : pack.error));
  const session = createSession(pack.value);
  assert.equal(session.ok, true);
  return session.value;
}

function act(session, direction, ticks, press = false, transition = "none") {
  for (let index = 1; index <= ticks; index++) {
    const last = index === ticks;
    const expected = last ? transition : "none";
    assert.equal(session.step({ direction, actionPressed: last && press }), expected,
      `${direction} to tick ${session.readView().tick}: ${session.readView().diagnostic?.message ?? session.readView().failure?.reason ?? ""}`);
  }
}

function waitThrough(session, tick, press = false, transition = "none") {
  const count = tick - session.readView().tick;
  assert.ok(count > 0);
  act(session, "idle", count, press, transition);
}

const location = session => session.readView().snapshot.cells[cellId];
const doorOpen = session => session.readView().snapshot.doors[gateId].open;
const scene = session => buildScene(session.readView(), { width: 960, height: 640 });

function recordDrop(session) {
  act(session, "east", 43);
  waitThrough(session, 100, true);
  const live = session.readView().avatars[0];
  assert.deepEqual(location(session), { kind: "carried", avatarId: live.id });
  act(session, "east", 64);
  waitThrough(session, 180, true);
  const drop = location(session);
  assert.deepEqual(drop, { kind: "ground", position: session.readView().avatars[0].position });
  act(session, "south", 128);
  act(session, "west", 95);
  waitThrough(session, 588);
  act(session, "west", 12, true, "rewound");
  return { courier: live.id, drop };
}

test("I16 two negative-time rewinds replay pickup, handoff and installation of one cell", () => {
  const session = courierSession();
  const { courier, drop } = recordDrop(session);
  assert.equal(session.readView().tick, -120);
  assert.deepEqual(location(session), ground);
  assert.equal(doorOpen(session), false);
  const recipient = session.readView().avatars.find(avatar => avatar.role === "live").id;
  act(session, "north", 64);
  act(session, "east", 128);
  act(session, "north", 64);
  assert.deepEqual(location(session), { kind: "carried", avatarId: courier });
  waitThrough(session, 180);
  assert.deepEqual(location(session), drop);
  waitThrough(session, 188);
  act(session, "west", 21);
  waitThrough(session, 210, true);
  assert.deepEqual(location(session), { kind: "carried", avatarId: recipient });
  act(session, "east", 42);
  act(session, "south", 43);
  waitThrough(session, 300, true);
  assert.deepEqual(location(session), installed);
  assert.equal(doorOpen(session), true);
  act(session, "west", 149);
  act(session, "south", 85);
  waitThrough(session, 550, true, "rewound");
  assert.equal(session.readView().tick, -170);
  assert.deepEqual(location(session), ground);
  act(session, "south", 64);
  waitThrough(session, 100);
  assert.deepEqual(location(session), { kind: "carried", avatarId: courier });
  waitThrough(session, 180);
  assert.deepEqual(location(session), drop);
  waitThrough(session, 210);
  assert.deepEqual(location(session), { kind: "carried", avatarId: recipient });
  waitThrough(session, 300);
  assert.deepEqual(location(session), installed);
  assert.equal(doorOpen(session), true);
  assert.equal(scene(session).sockets[0].occupiedBy, cellId);
  assert.equal(scene(session).carryText, "");
});

test("I16 positive-time rewind restores a latched socket and restart restores the authored state", () => {
  const session = courierSession(5);
  act(session, "east", 43, true);
  act(session, "east", 106);
  act(session, "south", 43);
  waitThrough(session, 193, true);
  assert.deepEqual(location(session), installed);
  act(session, "west", 149);
  act(session, "south", 85);
  waitThrough(session, 517, true, "rewound");
  assert.equal(session.readView().tick, 217);
  assert.deepEqual(location(session), installed);
  assert.equal(doorOpen(session), true);
  assert.equal(scene(session).carryText, "");
  assert.equal(scene(session).cells[0].kind, "installed");
  assert.equal(session.restart(), "restarted");
  assert.equal(session.readView().tick, 0);
  assert.deepEqual(location(session), ground);
  assert.equal(doorOpen(session), false);
});

test("I16 taking the courier's cell causes a frozen item failure without committing the failed boundary", () => {
  const session = courierSession(14);
  const { courier } = recordDrop(session);
  assert.equal(session.readView().tick, -240);
  const live = session.readView().avatars.find(avatar => avatar.role === "live");
  act(session, "east", 43);
  act(session, "north", 128, true);
  assert.deepEqual(location(session), { kind: "carried", avatarId: live.id });
  act(session, "south", 64);
  waitThrough(session, 99);
  const previous = session.readView().snapshot;
  waitThrough(session, 100, false, "broken");
  const view = session.readView();
  assert.equal(view.failure.tick, 100);
  assert.equal(view.failure.affectedId, courier);
  assert.equal(view.failure.blockerKind, "item");
  assert.equal(view.failure.blockerId, cellId);
  assert.ok(view.failure.targetRect);
  assert.deepEqual(view.failure.snapshot.cells, previous.cells);
  assert.deepEqual(view.failure.snapshot.doors, previous.doors);
  assert.match(scene(session).detail, /recorded interaction with cell amber-cell failed/);
  assert.equal(scene(session).interactionCue, "");
  assert.equal(scene(session).carryText, "");
  assert.equal(session.restart(), "restarted");
  assert.deepEqual(location(session), ground);
  assert.equal(doorOpen(session), false);
});
