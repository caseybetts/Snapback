import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../scripts/baseline-fixtures.mjs";
import { buildScene } from "../dist/js/presentation.js";
import { applyAppend, createTrackBuilder, stageAppend, stageSeal } from "../dist/js/replay.js";
import { levelAsset } from "../scripts/baseline-fixtures.mjs";
import { createSession } from "../dist/js/session.js";
import { expansionRoomIds, expansionRoutes } from "../scripts/round-campaign-routes.mjs";

const viewport = { width: 960, height: 540 };
const gateX = 2496;
const machine = { x: 512, y: 2048 };
const exitCenter = { x: 4096, y: 1280 };
const idle = { direction: "idle", actionPressed: false };

function createGame(asset = levelAsset, roomIndex = 0) {
  const loaded = loadLevelPack(asset);
  assert.ok(loaded.ok, JSON.stringify(loaded.ok ? null : loaded.error));
  const created = createSession(loaded.value, loaded.value.rooms[roomIndex]);
  assert.ok(created.ok, JSON.stringify(created.ok ? null : created.error));
  return created.value;
}

function move(game, direction, count, end = "none") {
  for (let index = 1; index <= count; index++) {
    const tick = game.readView().tick + 1;
    const transition = game.step({ direction, actionPressed: end === "rewound" && index === count });
    assert.equal(transition, index === count ? end : "none",
      `${direction} step ${index}/${count} at ${tick}: ${JSON.stringify(game.readView().avatars)}`);
  }
}

function route(game, segments) {
  for (const [direction, count, end] of segments) move(game, direction, count, end);
}

function waitUntil(game, tick) {
  const steps = tick - game.readView().tick;
  assert.ok(steps >= 0, "Missed the scheduled wait");
  move(game, "idle", steps);
}

function finishEast(game, limit = 700, expected = "game-complete") {
  for (let i = 0; i < limit; i++) {
    const transition = game.step({ direction: "east", actionPressed: false });
    if (transition === expected) return;
    assert.equal(transition, "none", `Exit approach interrupted at ${game.readView().tick}`);
  }
  assert.fail(`No ${expected} transition at tick ${game.readView().tick}`);
}

function advanceTo(game, end, direction, finalTransition = "none", activate = false) {
  const start = game.readView().tick;
  assert.ok(end > start, `Invalid schedule ${start} to ${end}`);
  for (let tick = start + 1; tick <= end; tick++) {
    const transition = game.step({ direction, actionPressed: activate && tick === end });
    assert.equal(transition, tick === end ? finalTransition : "none", `Unexpected transition at tick ${tick}`);
  }
  return game.readView();
}

function recordUpper(game, landing, holdUntil = 480) {
  const { speed } = game.readView().room.movement;
  const horizontal = Math.round(512 / speed);
  const climb = 768 / speed;
  advanceTo(game, horizontal, "east");
  const plate = advanceTo(game, horizontal + climb, "north");
  assert.deepEqual(plate.snapshot.heldPlateIds, ["plate-upper"]);
  advanceTo(game, holdUntil, "idle");
  advanceTo(game, holdUntil + horizontal, "west");
  assert.equal(advanceTo(game, holdUntil + horizontal + 2 * climb, "south", "rewound", true).tick, landing);
}

function approachCrossing(game, delay = 0) {
  const start = game.readView().tick;
  if (delay) advanceTo(game, start + delay, "idle");
  advanceTo(game, start + delay + 64, "east");
  advanceTo(game, start + delay + 128, "north");
  return advanceTo(game, start + delay + 230, "east");
}

function approachGate(game, delay = 0) {
  const start = game.readView().tick;
  if (delay) advanceTo(game, start + delay, "idle");
  advanceTo(game, start + delay + 64, "east");
  advanceTo(game, start + delay + 128, "north");
  return advanceTo(game, start + delay + 230, "east");
}

function activePosition(game) {
  return game.readView().avatars.find(avatar => avatar.role === "live").position;
}

test("I06 clears The Crossing with one replay and advances to the next authored room", () => {
  const game = createGame();
  assert.equal(game.readView().room.id, "crossing");
  assert.equal(game.readView().room.movement.speed, 12);
  recordUpper(game, -9);
  const firstGate = approachCrossing(game);
  assert.equal(firstGate.tick, 221);
  assert.equal(activePosition(game).x, 2504);
  assert.equal(firstGate.avatars.filter(avatar => avatar.role === "replay").length, 1);
  assert.equal(firstGate.snapshot.doors["door-upper"].open, true);
  const firstExit = advanceTo(game, 338, "east", "room-complete");
  assert.equal(buildScene(firstExit, viewport).status, "Room cleared");
  assert.equal(game.advanceRoom(), "room-changed");
  const second = game.readView();
  assert.equal(second.room.id, "return-route");
  assert.equal(second.room.movement.speed, 12);
  assert.equal(second.levelIndex, 1);
  assert.equal(second.tick, 0);
  assert.deepEqual(second.avatars.map(avatar => avatar.role), ["live"]);
});

test("I06 a solo live avatar or a single Double Lock replay cannot pass a closed gate half", () => {
  const intro = createGame();
  advanceTo(intro, 280, "east");
  assert.equal(activePosition(intro).x, gateX);
  assert.equal(intro.readView().snapshot.doors["door-upper"].open, false);

  const upperOnly = createGame(levelAsset, 2);
  route(upperOnly, [["east", 43], ["north", 64], ["idle", 373], ["west", 43], ["south", 128, "rewound"]]);
  assert.equal(upperOnly.readView().tick, 51);
  const upperGate = approachGate(upperOnly);
  assert.deepEqual(Object.values(upperGate.snapshot.doors).map(door => door.open), [true, false]);
  assert.equal(activePosition(upperOnly).x, gateX);

  const lowerOnly = createGame(levelAsset, 2);
  route(lowerOnly, [["south", 43], ["east", 43], ["idle", 500], ["west", 43], ["south", 21, "rewound"]]);
  assert.equal(lowerOnly.readView().tick, 50);
  const lowerGate = approachGate(lowerOnly);
  assert.deepEqual(Object.values(lowerGate.snapshot.doors).map(door => door.open), [false, true]);
  assert.equal(activePosition(lowerOnly).x, gateX);
});

test("I06 The Crossing accepts 276 ticks of delay and clips the first entry at 277", () => {
  const onTime = createGame();
  recordUpper(onTime, -9);
  const lastEntry = approachCrossing(onTime, 276);
  assert.equal(lastEntry.tick, 497);
  assert.equal(activePosition(onTime).x, 2504);
  assert.deepEqual(lastEntry.snapshot.heldPlateIds, []);
  assert.deepEqual(lastEntry.snapshot.doors["door-upper"], { open: true, deferred: true });
  const cleared = advanceTo(onTime, 529, "east");
  assert.equal(activePosition(onTime).x, 2888);
  assert.deepEqual(cleared.snapshot.doors["door-upper"], { open: false, deferred: false });

  const late = createGame();
  recordUpper(late, -9);
  const blocked = approachCrossing(late, 277);
  assert.equal(blocked.tick, 498);
  assert.equal(activePosition(late).x, gateX);
  assert.equal(blocked.mode, "playing");
  assert.deepEqual(blocked.snapshot.doors["door-upper"], { open: false, deferred: false });
});

test("I06 after a three-second hold the player can wait at the door for the replay to open it", () => {
  const game = createGame();
  recordUpper(game, -202, 287);
  const waiting = approachCrossing(game);
  assert.equal(activePosition(game).x, gateX);
  assert.equal(waiting.snapshot.doors["door-upper"].open, false);
  const open = advanceTo(game, 92, "east");
  assert.equal(open.snapshot.doors["door-upper"].open, true);
  assert.equal(activePosition(game).x, gateX);
  advanceTo(game, 210, "east", "room-complete");
});

function sealReplay(start, waypoints) {
  const builder = createTrackBuilder(0, 0, start);
  let tick = 0;
  let from = start;
  for (const target of waypoints) {
    // A repeated waypoint intentionally contributes one stationary interval.
    do {
      const dx = target.x - from.x;
      const dy = target.y - from.y;
      assert.ok(dx === 0 || dy === 0, "Fixture waypoints must be cardinal");
      const to = {
        x: from.x + Math.sign(dx) * Math.min(8, Math.abs(dx)),
        y: from.y + Math.sign(dy) * Math.min(8, Math.abs(dy)),
      };
      const next = stageAppend(builder, tick++, {
        from, to,
        stopFraction: { n: dx || dy ? 1n : 0n, d: 1n },
      });
      assert.ok(next.ok, JSON.stringify(next.ok ? null : next.error));
      applyAppend(builder, next.value);
      from = to;
    } while (from.x !== target.x || from.y !== target.y);
  }
  assert.deepEqual(from, machine);
  const sealed = stageSeal(builder, { tick, position: machine });
  assert.ok(sealed.ok, JSON.stringify(sealed.ok ? null : sealed.error));
  return sealed.value;
}

function attachReplay(game, track) {
  game.attempt.tracks.push(track);
  game.attempt.avatars = Object.freeze([
    ...game.readView().avatars,
    Object.freeze({ id: track.id, role: "replay", position: track.startPosition }),
  ]);
}

test("I06 a recorded avatar touching the exit cannot complete the room", () => {
  const game = createGame();
  const replay = sealReplay(exitCenter, [exitCenter, { x: 512, y: 1280 }, machine]);
  attachReplay(game, replay);
  assert.equal(game.step(idle), "none");
  const scene = buildScene(game.readView(), viewport);
  assert.equal(scene.mode, "playing");
  assert.equal(scene.replayCount, "1");
  assert.deepEqual(game.readView().avatars.find(avatar => avatar.role === "replay").position, exitCenter);
  assert.equal(game.advanceRoom(), "none");
});

test("I06 a live win stands when a still-pending replay would hit a door one tick later", () => {
  const asset = structuredClone(levelAsset);
  asset.order = ["crossing"];
  asset.rooms.crossing.exit.rect = { left: 580, right: 620, top: 1260, bottom: 1300 };
  const replay = sealReplay({ x: 2488, y: 1280 }, [
    { x: 2504, y: 1280 }, { x: 512, y: 1280 }, machine,
  ]);

  const control = createGame(asset);
  attachReplay(control, replay);
  assert.equal(control.step(idle), "none");
  assert.equal(control.readView().tick, 1);
  assert.equal(control.step(idle), "broken");
  assert.equal(control.readView().failure.blockerId, "door-upper");
  assert.equal(control.readView().failure.affectedId, replay.id);

  const winner = createGame(asset);
  attachReplay(winner, replay);
  assert.equal(winner.step({ direction: "east", actionPressed: false }), "game-complete");
  assert.equal(winner.readView().tick, 1);
  assert.equal(winner.step(idle), "none");
  assert.equal(winner.readView().mode, "game-complete");
  assert.equal(winner.readView().failure, undefined);
  assert.equal(winner.readView().tick, 1);
});

test("I11 the original ten rooms clear at shared speed, and restart resets the relay room", () => {
  const game = createGame();
  const roomIds = [
    "crossing", "return-route", "double-lock", "relay-lab", "service-tunnel",
    "test-span", "load-test", "pulse-chamber", "phase-shift", "final-experiment", "power-up",
  ];
  const expectRoom = index => {
    const view = game.readView();
    assert.equal(view.levelIndex, index);
    assert.equal(view.room.id, roomIds[index]);
    assert.equal(view.room.movement.speed, 12, `${view.room.id} uses the campaign speed`);
  };
  const clearAndAdvance = index => {
    finishEast(game, 700, "room-complete");
    assert.equal(game.advanceRoom(), "room-changed");
    expectRoom(index + 1);
    assert.equal(game.readView().tick, 0);
    assert.deepEqual(game.readView().avatars.map(avatar => avatar.role), ["live"]);
  };

  expectRoom(0);
  route(game, [["east", 43], ["north", 64], ["idle", 373], ["west", 43], ["south", 128, "rewound"]]);
  assert.equal(game.readView().tick, -9);
  route(game, [["idle", 276], ["east", 64], ["north", 64], ["east", 102]]);
  clearAndAdvance(0);

  route(game, [["east", 107], ["north", 75], ["west", 53], ["idle", 220], ["west", 53], ["south", 128], ["west", 12, "rewound"]]);
  route(game, [["east", 140], ["north", 53]]);
  clearAndAdvance(1);

  route(game, [["east", 43], ["north", 64], ["idle", 373], ["west", 43], ["south", 128, "rewound"]]);
  route(game, [["east", 43], ["north", 21], ["idle", 365], ["west", 43], ["south", 21, "rewound"]]);
  route(game, [["east", 64], ["north", 64], ["east", 102]]);
  assert.deepEqual(game.readView().snapshot.heldPlateIds, ["plate-lower", "plate-upper"]);
  assert.equal(game.readView().avatars.filter(avatar => avatar.role === "replay").length, 2);
  clearAndAdvance(2);

  route(game, [["east", 64], ["north", 64], ["south", 64]]);
  assert.deepEqual(game.readView().snapshot.latchedRelayIds, ["floor-relay"]);
  assert.equal(game.restart(), "restarted");
  assert.equal(game.readView().tick, 0);
  assert.deepEqual(game.readView().avatars.map(avatar => avatar.role), ["live"]);
  assert.deepEqual(game.readView().snapshot.latchedRelayIds, []);
  route(game, [["east", 64], ["north", 64], ["south", 64]]);
  clearAndAdvance(3);

  route(game, [["east", 64], ["north", 64], ["east", 64], ["south", 128], ["west", 128, "rewound"]]);
  route(game, [["north", 128], ["east", 149], ["south", 64]]);
  clearAndAdvance(4);

  move(game, "east", 214);
  assert.equal(game.readView().snapshot.bridges["fragile-span"].collapsed, true);
  route(game, [["south", 64], ["west", 214, "rewound"], ["north", 85], ["east", 182]]);
  waitUntil(game, 185);
  route(game, [["east", 53], ["south", 21]]);
  clearAndAdvance(5);

  route(game, [["north", 21], ["east", 213], ["north", 43], ["idle", 240], ["south", 128], ["west", 213, "rewound"]]);
  route(game, [["north", 43], ["east", 184]]);
  waitUntil(game, 200);
  route(game, [["east", 51], ["north", 21]]);
  clearAndAdvance(6);

  move(game, "east", 175);
  assert.equal(game.readView().snapshot.shutters["pulse-shutter"].open, false);
  clearAndAdvance(7);

  route(game, [["east", 43], ["north", 64], ["idle", 373], ["west", 43], ["south", 128, "rewound"]]);
  route(game, [["east", 64], ["north", 64]]);
  clearAndAdvance(8);

  route(game, [
    ["north", 21], ["east", 64], ["north", 43], ["west", 21], ["east", 21], ["south", 64],
    ["east", 64], ["north", 21], ["east", 85], ["north", 43], ["idle", 240], ["south", 128],
    ["west", 85], ["north", 64], ["west", 128], ["south", 64, "rewound"],
  ]);
  route(game, [["north", 64], ["east", 128], ["south", 21], ["east", 54]]);
  waitUntil(game, 380);
  assert.equal(game.readView().snapshot.bridges["handoff-span"].occupied, true);
  assert.deepEqual(game.readView().avatars.map(avatar => avatar.role).sort(), ["live", "replay"]);
  route(game, [["east", 46], ["north", 21]]);
  clearAndAdvance(9);
  assert.equal(game.readView().room.id, "power-up");
  assert.equal(game.readView().mode, "playing");
  assert.equal(game.advanceRoom(), "none");
});

test("I17 authored expansion routes progress through the production pack and finish with a resettable final room", () => {
  const directions = { E: "east", W: "west", N: "north", S: "south", I: "idle" };
  const game = createGame(levelAsset, 10);
  for (const [index, id] of expansionRoomIds.entries()) {
    const before = game.readView();
    assert.equal(before.room.id, id);
    assert.equal(before.tick, 0);
    assert.equal(before.levelIndex, 10 + index);
    assert.equal(before.levelCount, 20);
    assert.equal(before.avatars.length, 1);
    assert.ok(Object.values(before.snapshot.cells).every(location => location.kind === "ground"));
    const finalRoom = index === expansionRoomIds.length - 1;
    const fixture = expansionRoutes[id];
    const steps = [fixture.courier, fixture.courierOne, fixture.courierTwo, fixture.liveAfterRewind].flatMap(part => part ?? []);
    for (const [segment, [direction, count, press]] of steps.entries()) {
      for (let tick = 1; tick <= count; tick++) {
        const transition = game.step({ direction: directions[direction], actionPressed: Boolean(press) && tick === count });
        const endOfRoom = segment === steps.length - 1 && tick === count;
        if (endOfRoom) assert.equal(transition, finalRoom ? "game-complete" : "room-complete", id);
        else assert.ok(["none", "rewound"].includes(transition), `${id} interrupted at tick ${game.readView().tick}: ${transition}`);
      }
    }
    assert.equal(game.readView().tick, fixture.checkpoints.exitTick);
    assert.equal(buildScene(game.readView(), viewport).status, finalRoom ? "Escaped" : "Room cleared");
    assert.equal(game.advanceRoom(), finalRoom ? "none" : "room-changed");
  }
  assert.equal(game.restart(), "restarted");
  const fresh = game.readView();
  assert.equal(fresh.room.id, "last-light");
  assert.equal(fresh.tick, 0);
  assert.equal(fresh.snapshot.cells["last-cell"].kind, "ground");
  assert.equal(fresh.snapshot.doors["socket-gate"].open, false);
  assert.equal(fresh.avatars.length, 1);
});
