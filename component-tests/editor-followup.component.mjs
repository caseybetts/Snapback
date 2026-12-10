import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";
import { createClosingDoor, copyDraftObject, pasteDraftObject, serializeDraft, parseDraftJson, setDraftGeometry } from "../dist/js/editor-data.js";
import { installEditorMap } from "../dist/js/editor-map.js";

const roomFixture = () => ({
  id: "editor-followup", title: "Editor followup", hint: "Use the linked pair.",
  bounds: { left: 0, top: 0, right: 2000, bottom: 1200 }, entry: { x: 180, y: 300 },
  entryDoor: { id: "entry-door", rect: { left: 0, right: 128, top: 230, bottom: 370 }, inward: "east" },
  exit: { id: "exit", rect: { left: 1872, right: 2000, top: 790, bottom: 930 } },
  exitDoor: { id: "exit-door", rect: { left: 1872, right: 2000, top: 790, bottom: 930 }, inward: "west" },
  machine: { id: "machine", rect: { left: 120, right: 300, top: 800, bottom: 980 }, activationCenter: { x: 210, y: 890 }, rewindSeconds: 5 },
  walls: [{ id: "wall-a", rect: { left: 500, top: 200, right: 700, bottom: 400 } }],
  doors: [], plates: [], cells: [], doorTriggers: [], movement: { speed: 18, halfWidth: 64, halfHeight: 64, pairInset: 16 },
});

class FakeCanvas {
  width = 800; height = 512; listeners = new Map(); captured = new Set(); focused = false;
  context = new Proxy({}, { get: (_target, name) => name === "setTransform" ? () => {} : (..._args) => {} });
  getContext() { return this.context; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 512 }; }
  addEventListener(name, fn) { this.listeners.set(name, fn); }
  removeEventListener(name) { this.listeners.delete(name); }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  releasePointerCapture(id) { this.captured.delete(id); }
  focus() { this.focused = true; }
  send(name, event) { this.listeners.get(name)?.({ button: 0, pointerId: 1, clientX: 0, clientY: 0, ...event }); }
}

function mapEnvironment(t) {
  const oldWindow = globalThis.window, oldObserver = globalThis.ResizeObserver;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  const canvas = new FakeCanvas();
  return { canvas, restore: () => { globalThis.window = oldWindow; globalThis.ResizeObserver = oldObserver; },
    screen: (x, y) => ({ clientX: 32 + x * 0.368, clientY: 35.2 + y * 0.368 }) };
}

test("I39 map tool placement and cancellation dispatch through the editor map callbacks", t => {
  const { canvas, screen, restore } = mapEnvironment(t);
  const events = [];
  const map = installEditorMap(canvas, {
    onSelect: key => events.push(["select", key]), onPreview: (key, geometry) => events.push(["preview", key, geometry]),
    onCommit: (key, geometry) => events.push(["commit", key, geometry]), onCreate: geometry => events.push(["create", geometry]),
    onCancel: () => events.push(["cancel"]), onGestureChange: () => events.push(["gesture"]),
  });
  t.after(() => { map.dispose(); restore(); });
  const room = roomFixture();
  map.draw({ room, tool: { collection: "walls", geometry: "rect" } });
  canvas.send("pointerdown", screen(300, 500));
  assert.equal(map.isGesturing(), true);
  canvas.send("pointermove", screen(700, 700));
  assert.equal(events.some(event => event[0] === "preview"), true);
  canvas.send("pointerup", screen(700, 700));
  assert.deepEqual(events.find(event => event[0] === "create")[1], { kind: "rect", value: { left: 320, top: 512, right: 704, bottom: 704 } });
  assert.equal(map.isGesturing(), false);

  canvas.send("pointerdown", screen(300, 500));
  canvas.send("pointermove", screen(700, 700));
  canvas.send("pointercancel", {});
  assert.equal(events.at(-2)[0], "cancel");
  assert.equal(map.isGesturing(), false);
});

test("I40 two map move gestures commit through one shared draft geometry", t => {
  const { canvas, screen, restore } = mapEnvironment(t);
  const room = roomFixture();
  let draft = room;
  let commits = 0;
  const key = 'walls:"wall-a"';
  const map = installEditorMap(canvas, {
    onSelect() {}, onPreview() {},
    onCommit: (objectKey, geometry) => { commits++; draft = setDraftGeometry(draft, objectKey, geometry); },
    onCreate() {}, onCancel() {},
  });
  t.after(() => { map.dispose(); restore(); });
  map.draw({ room: draft, selectedKey: key });
  canvas.send("pointerdown", screen(600, 300));
  canvas.send("pointermove", screen(728, 428));
  canvas.send("pointerup", screen(728, 428));
  map.draw({ room: draft, selectedKey: key });
  canvas.send("pointerdown", screen(728, 428));
  canvas.send("pointermove", screen(856, 556));
  canvas.send("pointerup", screen(856, 556));
  assert.equal(commits, 2);
  assert.deepEqual(draft.walls[0].rect, { left: 756, top: 456, right: 956, bottom: 656 });
  assert.equal(loadLevelPack({ order: [draft.id], rooms: { [draft.id]: draft } }).ok, true);
});

test("I40-I41 linked pair survives copy, paste, export, restore, and session creation", () => {
  const original = roomFixture();
  const paired = createClosingDoor(original, { left: 900, top: 250, right: 960, bottom: 450 }, { left: 1200, top: 250, right: 1320, bottom: 450 }).room;
  const doorKey = `doors:${JSON.stringify(paired.doors[0].id)}`;
  const clipboard = copyDraftObject(paired, doorKey);
  assert.equal(clipboard.items.length, 2, "copying a door includes its linked trigger");
  const pasted = pasteDraftObject(paired, clipboard);
  assert.ok(pasted);
  const copiedDoor = pasted.room.doors.find(item => item.id === pasted.room.doorTriggers.at(-1).doorId);
  const copiedTrigger = pasted.room.doorTriggers.at(-1);
  assert.notEqual(copiedDoor.id, paired.doors[0].id);
  assert.equal(copiedTrigger.doorId, copiedDoor.id);
  assert.deepEqual(copiedDoor.rect, { left: 964, top: 314, right: 1024, bottom: 514 });

  const imported = parseDraftJson(serializeDraft(pasted.room));
  assert.equal(imported.ok, true);
  const validated = loadLevelPack({ order: [imported.value.id], rooms: { [imported.value.id]: imported.value } });
  assert.equal(validated.ok, true, validated.ok ? "" : JSON.stringify(validated.error));
  const session = createSession(validated.value);
  assert.equal(session.ok, true, session.ok ? "" : session.error.message);
  assert.equal(session.value.readView().room.doors.some(item => item.id === copiedDoor.id), true);
});

test("I40 editor-authored trigger latches, defers occupied closure, rewinds, and restarts", () => {
  const source = { ...roomFixture(), entry: { x: 820, y: 300 }, machine: { ...roomFixture().machine, rewindSeconds: 0.25 } };
  const paired = createClosingDoor(source, { left: 900, top: 250, right: 1000, bottom: 350 },
    { left: 920, top: 250, right: 1100, bottom: 350 }).room;
  const loaded = loadLevelPack({ order: [paired.id], rooms: { [paired.id]: paired } });
  assert.equal(loaded.ok, true, loaded.ok ? "" : JSON.stringify(loaded.error));
  const session = createSession(loaded.value).value;
  const doorId = paired.doors[0].id;
  const triggerId = paired.doorTriggers[0].id;
  const entering = session.readView().presentation;
  if (entering) session.finishPresentation(entering.phase, entering.generation);

  assert.equal(session.step({ direction: "idle", actionPressed: false }), "none");
  assert.deepEqual(session.readView().snapshot.activatedDoorTriggerIds, []);
  for (let i = 0; i < 3; i++) session.step({ direction: "east", actionPressed: false });
  assert.deepEqual(session.readView().snapshot.activatedDoorTriggerIds, [triggerId]);
  assert.deepEqual(session.readView().snapshot.doors[doorId], { open: true, deferred: true });
  for (let i = 0; i < 11; i++) session.step({ direction: "east", actionPressed: false });
  assert.deepEqual(session.readView().snapshot.doors[doorId], { open: false, deferred: false },
    JSON.stringify({ tick: session.readView().tick, avatars: session.readView().avatars }));

  for (let i = 0; i < 16; i++) session.step({ direction: "south", actionPressed: false });
  for (let i = 0; i < 48; i++) session.step({ direction: "west", actionPressed: false });
  for (let i = 0; i < 17; i++) session.step({ direction: "south", actionPressed: false });
  assert.equal(session.step({ direction: "idle", actionPressed: true }), "rewound");
  assert.deepEqual(session.readView().snapshot.activatedDoorTriggerIds, [triggerId]);
  assert.equal(session.readView().snapshot.doors[doorId].open, false);
  assert.equal(session.restart(), "restarted");
  assert.equal(session.readView().tick, 0);
  assert.deepEqual(session.readView().snapshot.activatedDoorTriggerIds, []);
  assert.equal(session.readView().snapshot.doors[doorId].open, true);
});

test("I41 committed map geometry and inspector geometry share one validated draft", () => {
  const room = roomFixture();
  const byMap = setDraftGeometry(room, 'walls:"wall-a"', { kind: "rect", value: { left: 600, top: 256, right: 800, bottom: 456 } });
  const byInspector = { ...byMap, title: "Inspected room" };
  assert.deepEqual(byInspector.walls[0].rect, { left: 600, top: 256, right: 800, bottom: 456 });
  assert.equal(loadLevelPack({ order: [byInspector.id], rooms: { [byInspector.id]: byInspector } }).ok, true);
});
