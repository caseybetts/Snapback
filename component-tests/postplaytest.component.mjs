import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { powerUp } from "../dist/js/rooms/powerUp.js";
import { withEdgeDoors } from "../dist/js/doorways.js";
import { createSession } from "../dist/js/session.js";
import { KeyboardInput } from "../dist/js/input.js";
import { installHost } from "../dist/js/host.js";
import { buildScene, renderFrame } from "../dist/js/presentation.js";
import { browserHarness } from "../scripts/browser-harness.mjs";
import { runCurrentRoute } from "../scripts/current-campaign-routes.mjs";

const pack = loadLevelPack(levelAsset).value;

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
    const room = id === powerUp.id
      ? loadLevelPack({ order: [id], rooms: { [id]: withEdgeDoors(powerUp) } }).value.rooms[0]
      : pack.rooms.find(item => item.id === id);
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

