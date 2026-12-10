import assert from "node:assert/strict";
import test from "node:test";
import {
  addableCollections, copyRoomAsset, createDraftObject, createEmptyDraft,
  getDraftObject, listDraftObjects, parseDraftJson, removeDraftObject,
  serializeDraft, setDraftGeometry, updateDraftField,
} from "../dist/js/editor-data.js";

const clone = value => structuredClone(value);

test("U13.1 draft copy is isolated and edits retain stable object selection", () => {
  const source = createEmptyDraft("unit-room");
  source.walls.push({ id: "wall-a", rect: { left: 256, top: 256, right: 512, bottom: 512 } });
  const copy = copyRoomAsset(source);
  copy.walls[0].rect.left = 320;
  assert.equal(source.walls[0].rect.left, 256);

  const key = "walls:\"wall-a\"";
  const moved = setDraftGeometry(copy, key, { kind: "rect", value: { left: 320, top: 256, right: 576, bottom: 512 } });
  assert.equal(getDraftObject(moved, key)?.id, "wall-a");
  assert.equal(moved.walls[0].rect.left, 320);
  assert.equal(moved.machine.rewindSeconds, source.machine.rewindSeconds);
});

test("U13.1 catalog supports required object kinds, overlapping objects, reserved ID allocation, and retained links", () => {
  const room = createEmptyDraft();
  room.walls.push({ id: "wall-1", rect: { left: 256, top: 256, right: 512, bottom: 512 } });
  room.doors.push({ id: "door-1", rect: { left: 768, top: 256, right: 1024, bottom: 512 }, initialOpen: false });
  room.plates.push({ id: "plate-1", rect: { left: 768, top: 256, right: 1024, bottom: 512 }, doorId: "door-1" });
  const next = createDraftObject(room, "walls", { kind: "rect", value: room.walls[0].rect });
  assert.equal(next.walls[1].id, "walls-2");
  assert.deepEqual(next.walls[1].rect, room.walls[0].rect, "co-located objects remain distinct objects");
  assert.ok(addableCollections.some(item => item.collection === "cells" && item.geometry === "point"));
  assert.ok(addableCollections.some(item => item.collection === "walls" && item.geometry === "rect"));

  const removed = removeDraftObject(room, "doors:\"door-1\"");
  assert.equal(removed.doors.length, 0);
  assert.equal(removed.plates[0].doorId, "door-1", "dangling references remain editable for repair");
  for (const key of ["bounds", "entry", "exit", "machine"]) assert.equal(removeDraftObject(room, key), room);
});

test("U13.1 optional mechanics fields survive geometry edits", () => {
  const room = createEmptyDraft();
  room.doorTriggers = [{ id: "trigger-a", rect: { left: 512, top: 512, right: 768, bottom: 768 }, doorId: "missing-door", showConnector: false }];
  room.passages = [{ id: "passage-a", rect: { left: 1024, top: 512, right: 1280, bottom: 768 }, allowedDirection: "east", emptyHands: true }];
  const changed = setDraftGeometry(room, "doorTriggers:\"trigger-a\"", { kind: "rect", value: { left: 576, top: 512, right: 832, bottom: 768 } });
  assert.equal(changed.doorTriggers[0].showConnector, false);
  assert.equal(changed.doorTriggers[0].doorId, "missing-door");
  const edited = updateDraftField(changed, "passages:\"passage-a\"", "rect.left", 1088);
  assert.equal(edited.passages[0].emptyHands, true);
  assert.equal(edited.passages[0].allowedDirection, "east");
});

test("U13.4 JSON codec round-trips optional objects, fractional-tile geometry, and explicit edge openings", () => {
  const room = createEmptyDraft("codec-room");
  room.bounds = { left: 0, top: 0, right: 4096, bottom: 3072 };
  room.entryDoor = { id: "edge-entry", inward: "east", rect: { left: 0, right: 192, top: 640, bottom: 896 } };
  room.exitDoor = { id: "edge-exit", inward: "west", rect: { left: 3904, right: 4096, top: 2048, bottom: 2304 } };
  room.portals = [{ id: "portal-a", rect: { left: 777, top: 321, right: 1033, bottom: 577 }, accepts: "cell", output: { x: 2711, y: 1281 } }];
  room.platforms = [{ id: "platform-a", rect: { left: 1280, top: 1024, right: 1536, bottom: 1280 }, pitId: "pit-unresolved", end: { x: 512, y: 0 }, speed: 4 }];
  room.cells = [{ id: "cell-a", type: "portable", initialPosition: { x: 1611, y: 1409 } }];
  const parsed = parseDraftJson(serializeDraft(room));
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.error.message);
  assert.deepEqual(parsed.value, room);
  assert.deepEqual(parsed.value.entryDoor, room.entryDoor);
  assert.deepEqual(parsed.value.exitDoor, room.exitDoor);
  assert.equal(parsed.value.platforms[0].pitId, "pit-unresolved", "domain link validity belongs to the game validator");
});

test("U13.4 rejects malformed JSON, unsupported envelopes, and malformed structure", () => {
  const valid = JSON.parse(serializeDraft(createEmptyDraft()));
  assert.equal(parseDraftJson("{").error.code, "draft-json");
  assert.equal(parseDraftJson(JSON.stringify({ ...valid, version: 99 })).error.code, "draft-format");
  assert.equal(parseDraftJson(JSON.stringify({ ...valid, format: "other" })).error.code, "draft-format");
  const malformed = clone(valid);
  malformed.room.walls = [{ id: "wall", rect: { left: 0, top: 0, right: 2.5, bottom: 1 } }];
  assert.equal(parseDraftJson(JSON.stringify(malformed)).error.code, "draft-shape");
  const wrongCollection = clone(valid);
  wrongCollection.room.plates = {};
  assert.equal(parseDraftJson(JSON.stringify(wrongCollection)).error.code, "draft-shape");
});

