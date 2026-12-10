import assert from "node:assert/strict";
import test from "node:test";
import {
  addableCollections, copyDraftObject, createClosingDoor, createEmptyDraft,
  getDraftObject, listDraftObjects, pasteDraftObject, quickTools,
} from "../dist/js/editor-data.js";

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
const keyFor = (room, collection, id) => listDraftObjects(room).find(item => item.collection === collection && item.id === id)?.key;

test("U13.5 tool catalog gives common tools and retains every dropdown tool", () => {
  assert.deepEqual(quickTools, ["", "walls", "doors", "plates", "cells"]);
  assert.equal(new Set(quickTools).size, quickTools.length);
  for (const id of quickTools.filter(Boolean)) assert.ok(addableCollections.some(tool => tool.collection === id));
  assert.ok(addableCollections.some(tool => tool.collection === "closingDoor" && tool.geometry === "rect"));
  assert.ok(addableCollections.some(tool => tool.collection === "cells" && tool.geometry === "point"));
  assert.ok(addableCollections.some(tool => tool.collection === "entryDoor"));
  assert.ok(addableCollections.some(tool => tool.collection === "exitDoor"));
});

test("U13.6 closing-door placement creates an open door with a linked trigger and fresh IDs", () => {
  const room = createEmptyDraft();
  room.doors.push({ id: "closing-door", rect: rect(100, 100, 200, 200), initialOpen: true });
  room.doorTriggers = [{ id: "closing-door-trigger", rect: rect(300, 100, 400, 200), doorId: "closing-door", showConnector: false }];
  const doorRect = rect(512, 512, 768, 768);
  const triggerRect = rect(1024, 512, 1280, 768);
  const created = createClosingDoor(room, doorRect, triggerRect);
  const door = created.room.doors.at(-1);
  const trigger = created.room.doorTriggers.at(-1);
  assert.notEqual(door.id, "closing-door");
  assert.notEqual(trigger.id, "closing-door-trigger");
  assert.equal(door.initialOpen, true);
  assert.equal(trigger.doorId, door.id);
  assert.equal(trigger.showConnector, true);
  assert.deepEqual(door.rect, doorRect);
  assert.deepEqual(trigger.rect, triggerRect);
  assert.equal(created.key, `doors:${JSON.stringify(door.id)}`);
  assert.equal(room.doors.length, 1, "the source draft is unchanged");
  assert.equal(room.doorTriggers.length, 1);
});

test("U13.8 paste applies signed quarter-tile offset, shifts absolute geometry, and assigns fresh IDs", () => {
  const room = createEmptyDraft();
  room.bounds = rect(0, 0, 1024, 1024);
  room.walls = [{ id: "wall", rect: rect(768, 768, 1024, 1024) }];
  const cell = { id: "cell", type: "portable", initialPosition: { x: 512, y: 512 } };
  const source = { ...room, cells: [cell] };
  const clipboard = copyDraftObject(source, keyFor(source, "cells", "cell"));
  assert.ok(clipboard);
  const pasted = pasteDraftObject(source, clipboard);
  assert.ok(pasted);
  const copied = pasted.room.cells.at(-1);
  assert.equal(copied.id, "cell-copy");
  assert.deepEqual(copied.initialPosition, { x: 576, y: 576 }, "first fitting offset is down-right by one quarter tile");
  assert.equal(pasted.key, `cells:${JSON.stringify("cell-copy")}`);

  const portal = { id: "portal", rect: rect(256, 256, 512, 512), accepts: "portable", output: { x: 700, y: 700 } };
  const portalRoom = { ...createEmptyDraft(), bounds: rect(0, 0, 1024, 1024), portals: [portal] };
  const portalCopy = pasteDraftObject(portalRoom, copyDraftObject(portalRoom, keyFor(portalRoom, "portals", "portal")));
  assert.ok(portalCopy);
  assert.deepEqual(portalCopy.room.portals.at(-1).rect, rect(320, 320, 576, 576));
  assert.deepEqual(portalCopy.room.portals.at(-1).output, { x: 764, y: 764 });
});

test("U13.8 door paste duplicates its closing trigger, rewires only the copied pair, and supports repeated IDs", () => {
  const room = createEmptyDraft();
  room.bounds = rect(0, 0, 2048, 1536);
  const created = createClosingDoor(room, rect(512, 512, 768, 768), rect(1024, 512, 1280, 768)).room;
  const door = created.doors[0];
  const trigger = created.doorTriggers[0];
  const clipboard = copyDraftObject(created, keyFor(created, "doors", door.id));
  assert.equal(clipboard.items.length, 2);
  const first = pasteDraftObject(created, clipboard);
  assert.ok(first);
  const copiedDoor = first.room.doors.at(-1);
  const copiedTrigger = first.room.doorTriggers.at(-1);
  assert.equal(copiedDoor.id, `${door.id}-copy`);
  assert.equal(copiedTrigger.id, `${trigger.id}-copy`);
  assert.equal(copiedTrigger.doorId, copiedDoor.id);
  assert.equal(first.room.doorTriggers[0].doorId, door.id);
  assert.deepEqual(copiedDoor.rect, rect(576, 576, 832, 832));
  assert.deepEqual(copiedTrigger.rect, rect(1088, 576, 1344, 832));
  const second = pasteDraftObject(first.room, clipboard);
  assert.ok(second);
  assert.equal(second.room.doors.at(-1).id, `${door.id}-copy-2`);
  assert.equal(second.room.doorTriggers.at(-1).doorId, second.room.doors.at(-1).id);
});

test("U13.8 clipboard is independent, preserves platform displacement, and guards singletons and impossible offsets", () => {
  const room = createEmptyDraft();
  room.bounds = rect(0, 0, 2048, 1536);
  room.platforms = [{ id: "lift", rect: rect(512, 512, 768, 768), pitId: "pit", end: { x: 384, y: 128 }, speed: 4 }];
  const clipboard = copyDraftObject(room, keyFor(room, "platforms", "lift"));
  assert.ok(clipboard);
  room.platforms[0].rect.left = 900;
  const pasted = pasteDraftObject(room, clipboard);
  assert.ok(pasted);
  const copy = pasted.room.platforms.at(-1);
  assert.deepEqual(copy.rect, rect(576, 576, 832, 832));
  assert.deepEqual(copy.end, { x: 384, y: 128 }, "relative platform displacement stays unchanged");
  assert.equal(copy.pitId, "pit");

  assert.equal(copyDraftObject(room, "bounds"), undefined);
  assert.equal(copyDraftObject(room, "entryDoor"), undefined);
  const blocked = { ...createEmptyDraft(), bounds: rect(0, 0, 256, 256), walls: [{ id: "edge", rect: rect(0, 0, 256, 256) }] };
  const blockedClip = copyDraftObject(blocked, keyFor(blocked, "walls", "edge"));
  assert.equal(pasteDraftObject(blocked, blockedClip), undefined);
  assert.equal(getDraftObject(pasted.room, pasted.key).id, copy.id);
});
