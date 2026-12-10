import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyDraft, listDraftObjects } from "../dist/js/editor-data.js";
import { installEditorMap } from "../dist/js/editor-map.js";

function harness(t, state) {
  const listeners = new Map();
  const events = [];
  const oldWindow = globalThis.window;
  const oldObserver = globalThis.ResizeObserver;
  globalThis.window = { devicePixelRatio: 2, addEventListener() {}, removeEventListener() {} };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  let captured;
  const context = new Proxy({}, { get: (target, key) => target[key] ?? (() => undefined) });
  const canvas = {
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 704, height: 448 }),
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type),
    setPointerCapture: id => { captured = id; },
    hasPointerCapture: id => captured === id,
    releasePointerCapture: () => { captured = undefined; },
    focus() {},
  };
  const map = installEditorMap(canvas, {
    onSelect: key => events.push(["select", key]),
    onPreview: (key, geometry) => events.push(["preview", key, geometry]),
    onCommit: (key, geometry) => events.push(["commit", key, geometry]),
    onCreate: geometry => events.push(["create", geometry]),
    onCancel: () => events.push(["cancel"]),
  });
  t.after(() => {
    map.dispose();
    globalThis.window = oldWindow;
    globalThis.ResizeObserver = oldObserver;
  });
  map.draw(state);
  const pointer = (type, x, y) => listeners.get(type)({
    clientX: 132 + x / 8, clientY: 82 + y / 8, pointerId: 1, button: 0,
  });
  return { events, canvas, pointer, captured: () => captured, map };
}

test("U13.2 draws a reversed drag using the fitted canvas, DPR and release point", t => {
  const h = harness(t, { room: createEmptyDraft(), tool: { collection: "walls", geometry: "rect" } });
  assert.equal(h.canvas.width, 1408);
  h.pointer("pointerdown", 1010, 602);
  assert.equal(h.captured(), 1);
  h.pointer("pointermove", 650, 546);
  h.pointer("pointerup", 520, 515);
  assert.deepEqual(h.events.at(-1), ["create", {
    kind: "rect", value: { left: 512, top: 512, right: 1024, bottom: 576 },
  }]);
  assert.equal(h.captured(), undefined);
});

test("U13.2 moves fractional geometry by snapped deltas and cancels the next gesture", t => {
  const wall = { id: "test-wall", rect: { left: 513, top: 513, right: 769, bottom: 769 } };
  const room = { ...createEmptyDraft(), walls: [wall] };
  const key = listDraftObjects(room).find(item => item.id === wall.id).key;
  const h = harness(t, { room });
  h.pointer("pointerdown", 650, 650);
  h.pointer("pointermove", 725, 650);
  h.pointer("pointerup", 725, 650);
  assert.deepEqual(h.events.at(-1), ["commit", key, {
    kind: "rect", value: { left: 577, top: 513, right: 833, bottom: 769 },
  }]);
  h.pointer("pointerdown", 650, 650);
  h.pointer("pointermove", 650, 725);
  h.pointer("pointercancel", 650, 725);
  assert.deepEqual(h.events.at(-1), ["cancel"]);
  assert.equal(h.events.filter(([event]) => event === "commit").length, 1);
});

test("U13.2 selects a doorway on click without committing a geometry edit", t => {
  const h = harness(t, { room: createEmptyDraft() });
  h.pointer("pointerdown", 65, 600);
  h.pointer("pointerup", 65, 600);
  assert.deepEqual(h.events, [["select", "entryDoor"]]);
});

test("U13.5 switching tools can cancel an active placement without committing on release", t => {
  const room = createEmptyDraft();
  const h = harness(t, { room, tool: { collection: "closingDoor", geometry: "rect" } });
  h.pointer("pointerdown", 1024, 512);
  h.pointer("pointermove", 1280, 768);
  assert.equal(h.map.isGesturing(), true);

  h.map.cancel();
  h.map.draw({ room, tool: { collection: "walls", geometry: "rect" } });
  h.pointer("pointerup", 1280, 768);
  assert.equal(h.map.isGesturing(), false);
  assert.equal(h.captured(), undefined);
  assert.deepEqual(h.events.map(event => event[0]), ["preview", "cancel"]);

  h.pointer("pointerdown", 1024, 512);
  h.pointer("pointerup", 1280, 768);
  assert.equal(h.events.at(-1)[0], "create");
});
