import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";
import { POSITION_SCALE } from "../dist/js/types.js";
import {
  copyRoomAsset, createDraftObject, createEmptyDraft, getDraftObject,
  listDraftObjects, parseDraftJson, serializeDraft, setDraftGeometry, updateDraftField,
} from "../dist/js/editor-data.js";
import { campaignRooms } from "../dist/js/rooms.js";

const roomFixture = () => ({
  id: "editor-fixture", title: "Editor fixture", hint: "Follow the linked plate.",
  bounds: { left: 0, top: 0, right: 2000, bottom: 1200 },
  entry: { x: 180, y: 300 },
  entryDoor: { id: "entry-door", rect: { left: 0, right: 128, top: 230, bottom: 370 }, inward: "east" },
  exit: { id: "exit", rect: { left: 1872, right: 2000, top: 790, bottom: 930 } },
  exitDoor: { id: "exit-door", rect: { left: 1872, right: 2000, top: 790, bottom: 930 }, inward: "west" },
  machine: { id: "machine", rect: { left: 120, right: 300, top: 800, bottom: 980 }, activationCenter: { x: 210, y: 890 }, rewindSeconds: 5 },
  walls: [{ id: "wall-a", rect: { left: 500, top: 200, right: 540, bottom: 700 } }],
  doors: [{ id: "door-a", rect: { left: 1000, top: 300, right: 1040, bottom: 420 }, initialOpen: true }],
  plates: [{ id: "plate-a", rect: { left: 700, top: 800, right: 820, bottom: 920 }, doorId: "door-a" }],
  cells: [{ id: "cell-a", type: "copper", initialPosition: { x: 600, y: 500 } }],
  doorTriggers: [{ id: "trigger-a", rect: { left: 1200, top: 600, right: 1320, bottom: 720 }, doorId: "door-a", showConnector: false }],
  movement: { speed: 18, halfWidth: 64, halfHeight: 64, pairInset: 16 },
});

function validPack(room) {
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, loaded.ok ? "" : JSON.stringify(loaded.error));
  return loaded.value;
}

test("I36 R63-R64 draft palette, map geometry, inspector links, and diagnostics share one asset", () => {
  const room = roomFixture();
  const original = copyRoomAsset(room);
  const wallKey = "walls:\"wall-a\"";
  const wall = getDraftObject(room, wallKey);
  assert.deepEqual(wall.geometry.value, room.walls[0].rect);

  // Map drag/resize and inspector field changes both write the geometry consumed by list/map views.
  const moved = setDraftGeometry(room, wallKey, { kind: "rect", value: { left: 600, top: 220, right: 640, bottom: 720 } });
  const resized = updateDraftField(moved, wallKey, "rect.right", 660);
  assert.deepEqual(getDraftObject(resized, wallKey).geometry.value, { left: 600, top: 220, right: 660, bottom: 720 });
  assert.deepEqual(resized.walls[0].rect, getDraftObject(resized, wallKey).geometry.value);

  const cell = createDraftObject(resized, "cells", { kind: "point", value: { x: 900, y: 500 } });
  const addedCell = cell.cells.find(item => item.id !== "cell-a");
  assert.ok(addedCell?.id);
  const cellKey = `cells:${JSON.stringify(addedCell.id)}`;
  const movedCell = setDraftGeometry(cell, cellKey, { kind: "point", value: { x: 940, y: 540 } });
  assert.deepEqual(getDraftObject(movedCell, cellKey).geometry.value, { x: 940, y: 540 });
  assert.equal(listDraftObjects(movedCell).some(item => item.key === "doors:\"door-a\""), true);

  const brokenLink = updateDraftField(movedCell, "plates:\"plate-a\"", "doorId", "missing-door");
  const invalid = loadLevelPack({ order: [brokenLink.id], rooms: { [brokenLink.id]: brokenLink } });
  assert.equal(invalid.ok, false);
  assert.equal(JSON.stringify(invalid.error).includes("plate"), true);
  assert.deepEqual(original, room, "editing the working copy leaves its source unchanged");

  const copied = copyRoomAsset(campaignRooms[0]);
  assert.deepEqual(copied, campaignRooms[0], "campaign copy starts from the assembled authored asset");
  assert.notEqual(copied, campaignRooms[0]);
});

test("I37 R64-R65 edited draft enters a fresh session and restart returns to the edited room state", () => {
  const draft = roomFixture();
  const movedWall = setDraftGeometry(draft, "walls:\"wall-a\"", {
    kind: "rect", value: { left: 500, top: 400, right: 540, bottom: 900 },
  });
  const pack = validPack(movedWall);
  const made = createSession(pack);
  assert.equal(made.ok, true, made.ok ? "" : JSON.stringify(made.error));
  const session = made.value;
  assert.equal(session.readView().room.id, movedWall.id);
  assert.deepEqual(session.readView().room.walls.find(wall => wall.id === "wall-a").rect,
    Object.fromEntries(Object.entries(movedWall.walls[0].rect).map(([key, value]) => [key, value * POSITION_SCALE])));
  const entering = session.readView().presentation;
  assert.ok(entering);
  session.finishPresentation("entering", entering.generation);
  session.step({ direction: "east", actionPressed: false });
  assert.equal(session.readView().tick, 1);
  session.restart();
  assert.equal(session.readView().tick, 0);
  assert.deepEqual(session.readView().room.walls.find(wall => wall.id === "wall-a").rect,
    Object.fromEntries(Object.entries(movedWall.walls[0].rect).map(([key, value]) => [key, value * POSITION_SCALE])));
});

test("I38 R66 export/import preserves precise geometry, links, optional fields and explicit openings", () => {
  const room = roomFixture();
  const json = serializeDraft(room);
  const parsed = parseDraftJson(json);
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.error.message);
  assert.deepEqual(parsed.value, room);
  assert.deepEqual(validPack(parsed.value).rooms[room.id], validPack(room).rooms[room.id]);
  assert.deepEqual(parsed.value.entryDoor, room.entryDoor);
  assert.deepEqual(parsed.value.exitDoor, room.exitDoor);
  assert.equal(parsed.value.doorTriggers[0].showConnector, false);
  assert.deepEqual(parsed.value.cells[0].initialPosition, { x: 600, y: 500 });

  const activeDraft = roomFixture();
  for (const text of ["{", JSON.stringify({ format: "snapback-room", version: 2, room }), JSON.stringify({ format: "snapback-room", version: 1, room: { ...room, walls: [{ id: "bad", rect: { left: 1.5, top: 0, right: 2, bottom: 3 } }] } })]) {
    const rejected = parseDraftJson(text);
    assert.equal(rejected.ok, false);
    assert.deepEqual(activeDraft, room, "a rejected import cannot mutate the active editor draft");
  }
  const structurallyValidBrokenLink = { ...room, plates: [{ ...room.plates[0], doorId: "absent" }] };
  const reopened = parseDraftJson(serializeDraft(structurallyValidBrokenLink));
  assert.equal(reopened.ok, true, reopened.ok ? "" : reopened.error.message);
  assert.equal(loadLevelPack({ order: [reopened.value.id], rooms: { [reopened.value.id]: reopened.value } }).ok, false,
    "semantic link validation remains distinct from structural file parsing");
  assert.deepEqual(activeDraft, room);
});

