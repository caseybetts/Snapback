import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { area, frame, point, standardMovement, tileRect } from "../dist/js/room-authoring.js";
import { createSession } from "../dist/js/session.js";
import { KeyboardInput } from "../dist/js/input.js";
import { installHost } from "../dist/js/host.js";
import { formatRoomClock } from "../dist/js/clock.js";
import { selectInteraction } from "../dist/js/interactions.js";
import { browserHarness } from "../scripts/browser-harness.mjs";
import { runCurrentRoute } from "../scripts/current-campaign-routes.mjs";

const pack = loadLevelPack(levelAsset).value;
const roomById = id => pack.rooms.find(room => room.id === id);
const distRoot = fileURLToPath(new URL("../dist/", import.meta.url));

function tinyClockPack() {
  const room = {
    ...frame("clock-fixture", "Clock Fixture", "Exercise the signed room clock.", 14, 12),
    entry: point(2, 5),
    machine: { id: "machine", rect: tileRect(2, 6), activationCenter: point(2, 6), rewindSeconds: 1 },
    exit: { id: "exit", rect: tileRect(12, 5) },
    walls: [], doors: [], plates: [], relays: [], bridges: [], shutters: [], cells: [], sockets: [],
    movement: { ...standardMovement, speed: 18 },
  };
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  return loaded.value;
}

test("I27 pointer controls, keyboard input, capture cancellation and Levels share fixed-step dispatch", () => {
  const browser = browserHarness();
  const room = roomById("crossing");
  const session = createSession(pack, room).value;
  const commands = [];
  const step = session.step.bind(session);
  session.step = command => { commands.push(command); return step(command); };
  const dispose = installHost(browser.canvas, browser.hud, session, new KeyboardInput(), browser.clock);
  try {
    browser.frame(); browser.frame(300);
    const joystick = browser.element("joystick");
    joystick.rect = { left: 0, top: 0, width: 112, height: 112 };
    browser.pointer("joystick", "pointerdown", 10, 56, 56);
    browser.pointerDocument("pointermove", 10, 106, 56);
    browser.pointer("touch-interact", "pointerdown", 11);
    browser.key("ArrowUp");
    browser.frame(17);
    assert.deepEqual(commands[0], { direction: "north-east", actionPressed: true },
      "one tick combines independent keyboard movement and touch action sources");
    assert.ok(joystick.hasPointerCapture(10), "the joystick owns its active pointer");

    browser.pointerDocument("pointercancel", 10);
    browser.pointerDocument("pointercancel", 11);
    assert.equal(joystick.hasPointerCapture(10), false, "pointer cancellation releases captured ownership");
    browser.key("ArrowUp", false);
    browser.frame(17);
    assert.equal(commands.at(-1).direction, "idle", "canceled gestures do not leave movement latched");

    browser.pointer("joystick", "pointerdown", 12, 56, 56);
    browser.pointerDocument("pointermove", 12, 106, 56);
    browser.element("open-levels").dispatch("click");
    const pausedAt = session.readView().tick;
    browser.frame(1500);
    assert.equal(session.readView().tick, pausedAt, "opening Levels cancels touch and suspends the simulation");
    browser.element("close-levels").dispatch("click");
    browser.frame(17);
    assert.equal(commands.at(-1).direction, "idle", "resuming Levels begins with a neutral touch state");

    browser.pointer("touch-interact", "pointerdown", 13);
    browser.visibility("hidden");
    browser.pointerDocument("pointerup", 13);
    browser.visibility("visible");
    browser.frame(10000);
    assert.ok(session.readView().tick < pausedAt + 10, "background time is discarded on return");
    browser.window.dispatch("orientationchange", {});
  } finally { dispose(); browser.restore(); }
});

test("I27 packaged modules and assets resolve under repository and local prefixes", async () => {
  const prefixes = ["/Snapback/", "/local-game/"];
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const prefix = prefixes.find(item => pathname.startsWith(item));
    if (!prefix) { response.writeHead(404).end(); return; }
    const relative = pathname.slice(prefix.length) || "index.html";
    if (!/^(index\.html|styles\.css|assets\/lab-floor\.png|js\/(?:[A-Za-z0-9-]+\/)*[A-Za-z0-9-]+\.js)$/.test(relative)) {
      response.writeHead(404).end(); return;
    }
    try {
      const body = await readFile(resolve(distRoot, relative));
      response.writeHead(200).end(body);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    for (const prefix of prefixes) {
      const base = `http://127.0.0.1:${server.address().port}${prefix}`;
      const page = await fetch(base);
      assert.equal(page.status, 200);
      const html = await page.text();
      const main = html.match(/src="(\.\/js\/main\.js)"/)?.[1];
      assert.ok(main, "entry uses a prefix-relative module path");
      const pending = [new URL(main, base)], visited = new Set();
      while (pending.length) {
        const url = pending.pop();
        if (visited.has(url.href)) continue;
        visited.add(url.href);
        const response = await fetch(url);
        assert.equal(response.status, 200, `${prefix} serves ${url.pathname}`);
        const source = await response.text();
        for (const [, relative] of source.matchAll(/from\s+["'](\.\/[^"']+\.js)["']/g)) pending.push(new URL(relative, url));
      }
      assert.ok(visited.size >= 10, "the mounted entry exposes the complete runtime graph");
      assert.equal((await fetch(new URL("assets/lab-floor.png", base))).status, 200);
    }
  } finally { server.close(); await once(server, "close"); }
});

test("I28 signed clock formatting and the host display the committed negative rewind tick", () => {
  const expected = new Map([[-3601, "-01:01"], [-3600, "-01:00"], [-60, "-00:01"], [-59, "-00:01"],
    [-1, "-00:01"], [0, "00:00"], [59, "00:00"], [60, "00:01"], [3600, "01:00"], [360000, "100:00"]]);
  for (const [tick, text] of expected) assert.equal(formatRoomClock(tick), text, `clock at tick ${tick}`);

  const browser = browserHarness();
  const session = createSession(tinyClockPack()).value;
  const dispose = installHost(browser.canvas, browser.hud, session, new KeyboardInput(), browser.clock);
  try {
    browser.frame();
    assert.equal(browser.element("room-clock").textContent, "00:00");
    for (let index = 0; index < 14; index++) session.step({ direction: "south", actionPressed: false });
    assert.equal(session.step({ direction: "south", actionPressed: true }), "rewound");
    assert.ok(session.readView().tick < 0, "machine rewind crosses zero");
    browser.frame();
    assert.equal(browser.element("room-clock").textContent, formatRoomClock(session.readView().tick));
    session.restart();
    browser.frame();
    assert.equal(browser.element("room-clock").textContent, "00:00", "restart displays the new attempt boundary");
    browser.element("open-levels").dispatch("click");
    browser.frame(2000);
    assert.equal(browser.element("room-clock").textContent, "00:00", "the modal holds the room clock while other UI remains live");
    browser.element("close-levels").dispatch("click");
    const view = session.readView();
    session.freezeAt({ tick: 12, fraction: { n: 1n, d: 2n }, affectedId: view.avatars[0].id,
      affectedRole: "live", blockerKind: "wall", blockerId: "clock-test-wall",
      snapshot: view.snapshot, avatars: view.avatars });
    browser.frame();
    assert.equal(browser.element("room-clock").textContent, "00:00", "failure keeps the committed room clock visible");
    browser.frame(3000);
    assert.equal(browser.element("room-clock").textContent, "00:00", "frozen failure animation cannot advance room time");
  } finally { dispose(); browser.restore(); }
});

test("I29 campaign and new tile-authored room pass the shared pack loader with stable order and scale", () => {
  assert.equal(pack.rooms.length, levelAsset.order.length);
  assert.deepEqual(pack.rooms.map(room => room.id), levelAsset.order);
  const authorRoom = {
    ...frame("reference-room", "Reference Room", "A small tile-authored example.", 12, 10),
    walls: [], doors: [], plates: [], relays: [], bridges: [], shutters: [], cells: [], sockets: [],
    movement: standardMovement,
  };
  const asset = { order: [...levelAsset.order, authorRoom.id], rooms: { ...levelAsset.rooms, [authorRoom.id]: authorRoom } };
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const reference = loaded.value.rooms.at(-1);
  assert.equal(reference.id, authorRoom.id);
  assert.equal(reference.coordinateScale, 1024);
  assert.equal(reference.bounds.right, 12 * 256 * 1024, "authoring geometry is scaled once into fixed units");
  assert.equal(reference.movement.speed, standardMovement.speed * 1024);

  const bad = structuredClone(authorRoom);
  bad.id = "bad-linked-room";
  bad.plates = [{ id: "orphan-plate", rect: tileRect(4, 4), doorId: "missing-door" }];
  const invalid = loadLevelPack({ order: [bad.id], rooms: { [bad.id]: bad } });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error[0].roomId, bad.id);
  assert.match(invalid.error[0].field, /doorId/);
});

test("I30 production platform routes ride, restore and restart without adding platform state to ordinary rooms", () => {
  for (const id of ["pit-crossing", "plate-powered-pit"]) {
    const room = roomById(id);
    const session = createSession({ rooms: [room] }, room).value;
    let sawMotion = false, sawRide = false, sawNegative = false;
    runCurrentRoute(session, view => {
      const platform = Object.values(view.snapshot.platforms ?? {})[0];
      sawMotion ||= !!platform && platform.progress > 0;
      sawRide ||= Object.keys(view.snapshot.rideContacts ?? {}).length > 0;
      sawNegative ||= view.tick < 0;
    });
    assert.ok(sawMotion, `${id} moves its deck during the route`);
    assert.ok(sawRide, `${id} records avatar deck contact`);
    if (id === "plate-powered-pit") assert.ok(sawNegative, "the rewind restores a negative-time platform phase");
    session.restart();
    assert.equal(session.readView().tick, 0);
    assert.equal(session.readView().snapshot.platforms[room.platforms[0].id].progress, 0);
  }
  const ordinary = createSession(pack, roomById("crossing")).value;
  ordinary.step({ direction: "east", actionPressed: false });
  assert.equal(ordinary.readView().snapshot.platforms, undefined);
});

test("I31 carried rewind versions preserve lineage and branch state through a second birth", () => {
  const room = {
    ...frame("version-fixture", "Version Fixture", "Carry an item through two rewind births.", 14, 12),
    entry: point(2, 5),
    machine: { id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 0.5 },
    exit: { id: "exit", rect: tileRect(12, 5) },
    cells: [{ id: "amber-cell", type: "amber", initialPosition: point(3, 5) }],
    walls: [], doors: [], plates: [], relays: [], bridges: [], shutters: [], sockets: [],
    movement: { ...standardMovement, speed: 18 },
  };
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const session = createSession(loaded.value).value;
  const step = (direction, actionPressed = false) => {
    const transition = session.step({ direction, actionPressed });
    assert.notEqual(session.readView().mode, "broken", JSON.stringify(session.readView().failure));
    assert.notEqual(session.readView().mode, "diagnostic", JSON.stringify(session.readView().diagnostic));
    return transition;
  };
  const move = (direction, count) => { for (let i = 0; i < count; i++) step(direction); };
  move("east", 14); step("idle", true);
  assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "carried");
  move("west", 14); move("south", 42);
  assert.equal(step("idle", true), "rewound");
  const firstView = session.readView();
  const firstLive = firstView.avatars.find(avatar => avatar.role === "live");
  const firstVersionId = `@rewind/${firstLive.id}`;
  assert.equal(firstView.snapshot.cells[firstVersionId].kind, "carried");
  assert.equal(firstView.snapshot.cellVersions[firstVersionId].baseId, "amber-cell");
  assert.equal(firstView.snapshot.cellVersions[firstVersionId].sourceId, "amber-cell");
  assert.ok(firstView.avatars.some(avatar => avatar.role === "replay" &&
    firstView.snapshot.cells["amber-cell"].avatarId === avatar.id), "the past holder retains its independent instance");

  assert.equal(step("idle", true), "rewound", "an immediate rewind can land before the prior version birth");
  const secondView = session.readView();
  const secondLive = secondView.avatars.find(avatar => avatar.role === "live");
  const secondVersionId = `@rewind/${secondLive.id}`;
  assert.equal(secondView.snapshot.cells[secondVersionId].kind, "carried");
  assert.equal(secondView.snapshot.cells[firstVersionId], undefined, "pre-birth branch state does not leak the prior clone");
  assert.equal(secondView.snapshot.cellVersions[secondVersionId].baseId, "amber-cell");
  session.restart();
  assert.deepEqual(Object.keys(session.readView().snapshot.cells), ["amber-cell"]);
  assert.equal(session.readView().snapshot.cellVersions, undefined, "restart clears attempt-local versions");
});

test("I32 the object portal route transfers the same item instance and production has no booth ledger", () => {
  assert.equal(pack.rooms.some(room => "objectBooth" in room), false, "the campaign no longer carries booth data");
  const room = roomById("object-time-machine");
  assert.ok(room.portals?.length);
  assert.equal("objectBooth" in room, false);

  const portal = room.portals[0];
  const inPortal = { id: 900, role: "live", position: {
    x: Math.floor((portal.rect.left + portal.rect.right) / 2),
    y: Math.floor((portal.rect.top + portal.rect.bottom) / 2),
  } };
  const emptyChoice = selectInteraction(room, {}, inPortal);
  assert.equal(emptyChoice.kind, "none");
  assert.match(emptyChoice.reason, /Bring a amber cell/);
  const blockedChoice = selectInteraction(room, {
    "amber-cell": { kind: "carried", avatarId: inPortal.id },
    blocker: { kind: "ground", position: portal.output },
  }, inPortal);
  assert.equal(blockedChoice.kind, "hold");
  assert.match(blockedChoice.reason, /output is occupied/);

  const session = createSession({ rooms: [room] }, room).value;
  let recordedPortalEvent;
  const step = session.step.bind(session);
  session.step = command => {
    const transition = step(command);
    const event = session.attempt.builder.itemEvents.at(-1);
    if (event?.kind === "portal") recordedPortalEvent = event;
    return transition;
  };
  let sawTransfer = false, sawOutput = false;
  runCurrentRoute(session, view => {
    const cell = view.snapshot.cells["amber-cell"];
    if (view.interactionNotice?.includes("portal output")) {
      sawTransfer = true;
      sawOutput ||= cell?.kind === "ground" && cell.position.x === room.portals[0].output.x &&
        cell.position.y === room.portals[0].output.y;
    }
  });
  assert.equal(sawTransfer, true, "the real route commits a portal action");
  assert.equal(sawOutput, true, "the original item ID is placed at the marked output");
  assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "installed");
  assert.equal(session.readView().snapshot.cellVersions, undefined, "ordinary portal use does not create item versions");
  assert.equal(recordedPortalEvent?.kind, "portal");
  assert.equal(recordedPortalEvent?.itemId, "amber-cell");
  assert.equal(recordedPortalEvent?.portalId, room.portals[0].id,
  "replay records the portal, original instance and interaction ID");
  session.restart();
  assert.deepEqual(session.readView().snapshot.cells["amber-cell"], { kind: "ground", position: room.cells[0].initialPosition });
});

test("I32 portal reuse replays the same instance from before both sends and restores after them", () => {
  const makeAsset = rewindSeconds => {
    const room = {
      ...frame("portal-repeat", "Portal Repeat", "Send and retrieve the same cell twice.", 16, 10),
      entry: point(2, 5),
      machine: { id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds },
      exit: { id: "exit", rect: tileRect(14, 5) },
      walls: [], doors: [], plates: [], passages: [], relays: [], bridges: [], shutters: [],
      cells: [{ id: "amber-cell", type: "amber", initialPosition: point(4, 5) }], sockets: [],
      portals: [{ id: "amber-pair", rect: tileRect(6, 5), accepts: "amber", output: point(10, 5) }],
      movement: { ...standardMovement, speed: 18 },
    };
    const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
    assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
    return { room: loaded.value.rooms[0], session: createSession(loaded.value).value };
  };
  const runTwice = rewindSeconds => {
    const { room, session } = makeAsset(rewindSeconds);
    const scale = room.coordinateScale;
    const tile = 256 * scale;
    const live = () => session.readView().avatars.find(avatar => avatar.role === "live");
    const step = (direction = "idle", actionPressed = false) => {
      const transition = session.step({ direction, actionPressed });
      const view = session.readView();
      assert.notEqual(view.mode, "broken", JSON.stringify(view.failure, (_, value) => typeof value === "bigint" ? String(value) : value));
      assert.notEqual(view.mode, "diagnostic", JSON.stringify(view.diagnostic));
      return transition;
    };
    const goto = (axis, target) => {
      for (let count = 0; count < 800; count++) {
        const delta = target * tile - live().position[axis];
        if (Math.abs(delta) <= room.movement.speed / 2) return;
        step(axis === "x" ? (delta > 0 ? "east" : "west") : (delta > 0 ? "south" : "north"));
      }
      assert.fail(`missed ${axis}=${target}`);
    };
    const action = () => step("idle", true);
    const entry = session.readView().presentation;
    if (entry) session.finishPresentation(entry.phase, entry.generation);

    goto("x", 4); action();
    goto("x", 6); action();
    const firstSendTick = session.attempt.builder.itemEvents.at(-1).tick;
    goto("x", 10); action();
    assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "carried");
    goto("x", 6); action();
    const secondSendTick = session.attempt.builder.itemEvents.at(-1).tick;
    assert.ok(secondSendTick > firstSendTick);
    assert.equal(session.attempt.builder.itemEvents.filter(event => event.kind === "portal").length, 2);
    assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "ground");
    assert.deepEqual(session.readView().snapshot.cells["amber-cell"].position, room.portals[0].output);
    assert.equal(session.readView().snapshot.cellVersions, undefined, "both actions retain one item ID and lineage");

    goto("x", 2); goto("y", 8); assert.equal(action(), "rewound");
    return { room, session, firstSendTick, secondSendTick };
  };

  const before = runTwice(6);
  assert.ok(before.session.readView().tick < 0, "the first landing is before both portal events");
  const live = before.session.readView().avatars.find(avatar => avatar.role === "live");
  for (let count = 0; count < 24; count++) before.session.step({ direction: "north", actionPressed: false });
  assert.ok(before.session.readView().avatars.find(avatar => avatar.role === "live").position.y < live.position.y,
    "the replacement traveler clears the machine while replay advances");
  while (before.session.readView().tick < before.secondSendTick) {
    const view = before.session.readView();
    assert.notEqual(view.mode, "broken", JSON.stringify(view.failure, (_, value) => typeof value === "bigint" ? String(value) : value));
    before.session.step({ direction: "idle", actionPressed: false });
  }
  assert.equal(before.session.readView().mode, "playing", "both recorded sends and the pickup between them replay");
  assert.equal(before.session.readView().snapshot.cells["amber-cell"].kind, "ground");
  assert.deepEqual(before.session.readView().snapshot.cells["amber-cell"].position, before.room.portals[0].output);
  assert.equal(before.session.readView().tick, before.secondSendTick);

  const after = runTwice(1);
  assert.ok(after.session.readView().tick > after.secondSendTick, "the second landing restores a boundary after both sends");
  assert.equal(after.session.readView().snapshot.cells["amber-cell"].kind, "ground");
  assert.deepEqual(after.session.readView().snapshot.cells["amber-cell"].position, after.room.portals[0].output);
  assert.equal(after.session.readView().snapshot.cellVersions, undefined);
});
