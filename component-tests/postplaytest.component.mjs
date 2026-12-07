import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { createSession } from "../dist/js/session.js";
import { KeyboardInput } from "../dist/js/input.js";
import { installHost } from "../dist/js/host.js";
import { buildScene, renderFrame } from "../dist/js/presentation.js";
import { browserHarness } from "../scripts/browser-harness.mjs";
import { runCurrentRoute } from "../scripts/current-campaign-routes.mjs";

const pack = loadLevelPack(levelAsset).value;
const tile = 256;
const point = (x, y) => ({ x: x * tile, y: y * tile });
const square = (x, y) => ({ left: (x - .25) * tile, right: (x + .25) * tile,
  top: (y - .25) * tile, bottom: (y + .25) * tile });

function transferSession({ machineTicks = 30, boothTicks = 4, outputX = 15 } = {}) {
  const room = {
    id: "transfer-fixture", title: "Transfer Fixture", hint: "A compact object transfer test room.",
    bounds: { left: 0, top: 0, right: 20 * tile, bottom: 12 * tile }, walls: [],
    entry: point(2, 5), machine: { id: "machine", rect: square(5.5, 5), activationCenter: point(5.5, 5), rewindSeconds: machineTicks / 60 },
    exit: { id: "exit", rect: square(18, 5) }, plates: [], doors: [], passages: [], relays: [], bridges: [], shutters: [],
    cells: [{ id: "amber-cell", type: "amber", initialPosition: point(3, 5) }], sockets: [],
    objectBooth: { id: "object-booth", rect: square(4, 5), accepts: "amber", output: point(outputX, 5), rewindTicks: boothTicks },
    movement: { speed: 18, halfWidth: 64, halfHeight: 64, pairInset: 16 },
  };
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  return createSession(loaded.value, loaded.value.rooms[0]).value;
}

function stepMany(session, direction, count, actionAtEnd = false) {
  for (let index = 0; index < count; index++) {
    const result = session.step({ direction, actionPressed: actionAtEnd && index === count - 1 });
    assert.equal(result, "none");
    assert.equal(session.readView().mode, "playing");
  }
}

function sendTransfer(session, waitBeforeSend = 0) {
  stepMany(session, "east", 9, true);
  assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "carried");
  stepMany(session, "east", 16);
  if (waitBeforeSend) stepMany(session, "idle", waitBeforeSend);
  const beforeSend = session.readView().tick;
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "none");
  const transfer = session.readView().objectTransfer;
  assert.equal(transfer.phase, "pending");
  assert.equal(transfer.arrivalTick, beforeSend + 1 - session.readView().room.objectBooth.rewindTicks);
  assert.equal(session.readView().tick, beforeSend + 1, "sending advances normal room time");
  return { transfer, sendTick: beforeSend + 1 };
}

function hostFor(roomId = "crossing", clearedRoomIds = []) {
  const browser = browserHarness();
  const room = pack.rooms.find(item => item.id === roomId);
  const session = createSession(pack, room, clearedRoomIds).value;
  const changed = [];
  const saves = [];
  const dispose = installHost(browser.canvas, browser.hud, session, new KeyboardInput(), browser.clock, undefined,
    id => changed.push(id), { save(activeRoomId, cleared) { saves.push({ activeRoomId, clearedRoomIds: [...cleared] }); } });
  return { browser, session, changed, saves, close() { dispose(); browser.restore(); } };
}

test("I23 level grid renders numbered access states and selection starts one fresh room entry", () => {
  const h = hostFor("crossing", ["crossing"]);
  try {
    const staleEntry = h.session.readView().presentation;
    h.browser.frame(); h.browser.frame(300);
    const trigger = h.browser.element("open-levels");
    trigger.dispatch("click");
    const dialog = h.browser.element("levels-dialog");
    const tiles = h.browser.element("level-grid").children;
    assert.equal(dialog.open, true);
    assert.equal(tiles.length, pack.rooms.length);
    assert.match(tiles[0].textContent, /^1\./);
    assert.equal(tiles[0].dataset.locked, "false");
    assert.equal(tiles[2].dataset.locked, "true", "playtest access permits clicking a visually locked tile");
    assert.equal(tiles[1].dataset.locked, "false", "clearing crossing unlocks its successor");

    h.browser.frame(5000);
    assert.equal(h.session.readView().tick, 0, "the open grid suspends fixed-step time");
    const target = tiles.find(tile => tile.textContent.includes("Return Route"));
    target.dispatch("click");
    assert.equal(dialog.open, false);
    assert.equal(h.session.readView().room.id, "return-route");
    assert.equal(h.session.readView().mode, "entering");
    assert.equal(h.session.readView().tick, 0);
    assert.deepEqual(h.changed, ["return-route"]);
    assert.equal(h.browser.document.activeElement, trigger, "selection restores focus to the grid control");
    assert.equal(h.session.finishPresentation(staleEntry.phase, staleEntry.generation), "none",
      "a stale transition acknowledgment cannot replace the selected room entry");
    assert.deepEqual(h.saves.at(-1), { activeRoomId: "return-route", clearedRoomIds: ["crossing"] },
      "active selection and campaign clear progress persist in distinct fields");
  } finally { h.close(); }
});

test("I24 rewind pulse is attempt-scoped and advances while the restored room keeps stepping", () => {
  const asset = structuredClone(levelAsset);
  asset.order = ["crossing"];
  asset.rooms = { crossing: { ...asset.rooms.crossing, entry: { ...asset.rooms.crossing.machine.activationCenter } } };
  const localPack = loadLevelPack(asset).value;
  const room = localPack.rooms[0];
  const session = createSession(localPack, room).value;
  const opening = session.readView().presentation;
  session.finishPresentation(opening.phase, opening.generation);
  const before = session.readView().rewindPulse;
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "rewound");
  const rewound = session.readView();
  assert.ok(rewound.rewindPulse.sequence > before.sequence);
  const sequence = rewound.rewindPulse.sequence;
  assert.equal(session.step({ direction: "idle", actionPressed: false }), "none");
  assert.equal(session.readView().tick, rewound.tick + 1, "the visual pulse does not pause simulation time");
  assert.equal(session.readView().rewindPulse.sequence, sequence);
  session.restart();
  assert.equal(session.readView().rewindPulse.sequence, 0, "restart replaces the pulse attempt");
});

test("I25 revised paint routes clear and boundary apertures remain open in artwork geometry", () => {
  const drawCalls = [];
  const context = new Proxy({ canvas: { width: 960, height: 640 }, fillStyle: "", measureText: () => ({ width: 80 }) }, {
    get(target, key) { return key in target ? target[key] : (...args) => {
      if (key === "fillRect") drawCalls.push({ color: target.fillStyle, rect: args });
    }; },
    set(target, key, value) { target[key] = value; return true; },
  });
  const hud = { ownerDocument: { getElementById() { return null; } } };
  for (const id of ["power-up", "return-route", "bridge-relay"]) {
    const room = pack.rooms.find(item => item.id === id);
    assert.ok(room, `${id} is present in the campaign`);
    const game = createSession({ rooms: [room] }, room).value;
    let sawPaint = false;
    runCurrentRoute(game, () => { sawPaint ||= !!game.readView().snapshot.paintMarks?.marks.length; });
    assert.equal(game.readView().mode, "game-complete", `${id} intended route remains solvable`);
    assert.ok(sawPaint, `${id} route shows its paint trail before the final transition`);

    for (const opening of [room.entryDoor, room.exitDoor]) {
      assert.ok(opening, `${id} has an authored boundary opening`);
      drawCalls.length = 0;
      renderFrame(context, hud, buildScene(game.readView(), { width: 960, height: 640 }), 0);
      const perimeter = drawCalls.filter(call => call.color === "#253d50" || call.color === "#52758c");
      assert.ok(perimeter.length > 0, `${id} perimeter wall artwork is rendered`);
      for (const { rect: [x, y, width, height] } of perimeter) {
        const touchesOpening = opening.inward === "east" || opening.inward === "west"
          ? x < opening.rect.right && x + width > opening.rect.left && y < opening.rect.bottom && y + height > opening.rect.top
          : x < opening.rect.right && x + width > opening.rect.left && y < opening.rect.bottom && y + height > opening.rect.top;
        assert.equal(touchesOpening, false, `${id} perimeter artwork leaves ${opening.id} clear`);
      }
    }
  }
});

test("I26 object booth send continues time, exact rewind places the original cell, and restart resets usage", () => {
  const session = transferSession();
  const { transfer, sendTick } = sendTransfer(session);
  assert.equal(transfer.itemId, "amber-cell");
  stepMany(session, "east", 25);
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "rewound");
  assert.equal(session.readView().tick, transfer.arrivalTick, "the authored 30 tick rewind lands on the scheduled arrival");
  assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "ground");
  assert.deepEqual(session.readView().snapshot.cells["amber-cell"].position, transfer.output);
  assert.equal(session.readView().objectTransfer.phase, "armed");
  assert.ok(session.readView().tick < sendTick);

  let pickedUp = false;
  for (let i = 0; i < 170 && !pickedUp; i++) {
    const cue = buildScene(session.readView(), { width: 960, height: 640 }).interactionCue;
    if (cue.toLowerCase().includes("pick up")) {
      assert.equal(session.step({ direction: "idle", actionPressed: true }), "none");
      pickedUp = session.readView().snapshot.cells["amber-cell"].kind === "carried";
    } else stepMany(session, "east", 1);
  }
  assert.equal(pickedUp, true, "the live avatar can collect the returned cell");
  session.restart();
  assert.equal(session.readView().objectTransfer, undefined);
  assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "ground");
  assert.deepEqual(session.readView().snapshot.cells["amber-cell"].position,
    session.readView().room.cells.find(cell => cell.id === "amber-cell").initialPosition);
  assert.equal(session.attempt.tracks.length, 0);
});

test("I26 late retrieval leaves the pending transfer intact and cannot create a replay branch", () => {
  const session = transferSession();
  const { transfer, sendTick } = sendTransfer(session);
  stepMany(session, "idle", 25);
  stepMany(session, "east", 25);
  const before = session.readView().tick;
  assert.ok(before + 1 - session.readView().room.machine.rewindTicks > transfer.arrivalTick,
    "the requested landing is later than the scheduled arrival");
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "none");
  assert.equal(session.readView().objectTransfer.phase, "pending");
  assert.equal(session.readView().tick, before + 1);
  assert.equal(session.attempt.tracks.length, 0, "rejected retrieval does not commit a branch");
  assert.ok(session.readView().tick > sendTick);
});

test("I26 an earlier landing that reaches the tray at arrival freezes with booth attribution", () => {
  const session = transferSession({ machineTicks: 43, boothTicks: 10, outputX: 6 });
  const { transfer } = sendTransfer(session, 14);
  stepMany(session, "east", 25);
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "rewound");
  assert.equal(session.readView().tick, transfer.arrivalTick - 7);
  let arrivalResult = "none";
  for (let index = 0; index < 7; index++) {
    const result = session.step({ direction: "east", actionPressed: false });
    if (result === "broken") { arrivalResult = result; break; }
    assert.equal(result, "none");
  }
  assert.equal(arrivalResult, "broken", JSON.stringify({ view: session.readView(), avatars: session.readView().avatars,
    transfer, output: session.readView().room.objectBooth.output }, (_, value) => typeof value === "bigint" ? String(value) : value));
  const failed = session.readView();
  assert.equal(failed.tick, transfer.arrivalTick);
  assert.equal(failed.failure.blockerKind, "item");
  assert.equal(failed.failure.blockerId, "object-booth");
  assert.match(failed.failure.reason, /tray is blocked/);
});
