import test from 'node:test';
import assert from 'node:assert/strict';
import { installHost } from '../dist/js/host.js';
import { KeyboardInput } from '../dist/js/input.js';
import { buildScene, formatTick, renderFrame } from '../dist/js/presentation.js';
import { firstRoom, loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset } from '../scripts/baseline-fixtures.mjs';
import { createSession } from '../dist/js/session.js';

function browserHarness() {
  const listeners = new Map();
  const rafs = new Map();
  let nextRaf = 1;
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 0, height: 0 } }, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'string') return (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const elements = new Map();
  const ownerDocument = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      textContent: '', hidden: false, attributes: {}, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} },
      setAttribute(name, value) { this.attributes[name] = value; },
    });
    return elements.get(id);
  } };
  const canvas = {
    width: 0, height: 0, clientWidth: 720, clientHeight: 480, ownerDocument,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 720, height: 480 }),
  };
  const hud = { ownerDocument, textContent: '' };
  const windowStub = {
    location: { href: 'http://127.0.0.1/Snapback/' },
    devicePixelRatio: 1,
    addEventListener(type, fn) { const list = listeners.get(type) ?? new Set(); list.add(fn); listeners.set(type, list); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, event = {}) { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
  const documentStub = {
    visibilityState: 'visible', hasFocus: () => true,
    addEventListener: windowStub.addEventListener,
    removeEventListener: windowStub.removeEventListener,
    dispatch: windowStub.dispatch,
    getElementById: ownerDocument.getElementById,
  };
  const old = {
    window: globalThis.window, document: globalThis.document,
    Image: globalThis.Image,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  globalThis.window = windowStub;
  globalThis.document = documentStub;
  globalThis.Image = class MockImage {
    complete = true;
    naturalWidth = 64;
    set src(value) { this.url = value; }
  };
  globalThis.requestAnimationFrame = fn => { const id = nextRaf++; rafs.set(id, fn); return id; };
  globalThis.cancelAnimationFrame = id => rafs.delete(id);
  return {
    canvas, hud, ctx, calls, elements, listeners, rafs, windowStub, documentStub,
    frame() { const entry = rafs.entries().next().value; assert.ok(entry, 'a frame should be queued'); rafs.delete(entry[0]); entry[1](); },
    restore() {
      for (const [key, value] of Object.entries(old)) {
        if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
      }
    },
  };
}

function sessionFixture() {
  const loaded = loadLevelPack(levelAsset);
  assert.equal(loaded.ok, true);
  const created = createSession(loaded.value, firstRoom(loaded.value));
  assert.equal(created.ok, true);
  return created.value;
}

test('U01.1 frames at 0 and 50 ms run exactly three steps and dispose listeners', () => {
  const browser = browserHarness();
  try {
    let now = 0;
    const commands = [];
    const session = {
      step(command) { commands.push(command); return 'none'; },
      restart: () => 'restarted', advanceRoom: () => 'room-changed',
      readView: () => sessionFixture().readView(),
    };
    const input = new KeyboardInput();
    const dispose = installHost(browser.canvas, browser.hud, session, input, { nowUs: () => now });
    assert.equal(commands.length, 0);
    browser.frame();
    now = 50_000;
    browser.frame();
    assert.equal(commands.length, 3);
    assert.deepEqual(commands.map(c => c.direction), ['idle', 'idle', 'idle']);
    dispose();
    dispose();
    assert.equal(browser.listeners.get('keydown')?.size ?? 0, 0);
    assert.equal(browser.listeners.get('keyup')?.size ?? 0, 0);
    assert.equal(browser.listeners.get('visibilitychange')?.size ?? 0, 0);
    assert.equal(browser.rafs.size, 0);
  } finally { browser.restore(); }
});

test('U01.1 U01.2 a 49 ms key event affects only the third boundary of a 50 ms frame', () => {
  const browser = browserHarness();
  try {
    let now = 0;
    const commands = [];
    const real = sessionFixture();
    const session = Object.create(real);
    session.step = command => { commands.push(command); return 'none'; };
    installHost(browser.canvas, browser.hud, session, new KeyboardInput(), { nowUs: () => now });
    browser.frame();
    browser.windowStub.dispatch('keydown', { code: 'ArrowRight', type: 'keydown', repeat: false, timeStamp: 49, preventDefault() {} });
    now = 50_000;
    browser.frame();
    assert.deepEqual(commands.map(c => c.direction), ['idle', 'idle', 'east']);
  } finally { browser.restore(); }
});

test('U01.1 focus loss clears input and a ten-second absence causes no catch-up', () => {
  const browser = browserHarness();
  try {
    let now = 0;
    const commands = [];
    const real = sessionFixture();
    const session = Object.create(real);
    session.step = command => { commands.push(command); return 'none'; };
    installHost(browser.canvas, browser.hud, session, new KeyboardInput(), { nowUs: () => now });
    browser.frame();
    browser.windowStub.dispatch('blur');
    now = 10_000_000;
    browser.frame();
    assert.equal(commands.length, 0);
    browser.windowStub.dispatch('focus');
    browser.frame();
    now += 16_666;
    browser.frame();
    assert.equal(commands.length, 0);
    now += 834;
    browser.frame();
    assert.equal(commands.length, 1);
  } finally { browser.restore(); }
});

test('U01.1 the first active frame after focus regain starts the new epoch', () => {
  const browser = browserHarness();
  try {
    let now = 0;
    let steps = 0;
    const view = sessionFixture().readView();
    const session = {
      step() { steps++; return 'none'; },
      restart: () => 'restarted', advanceRoom: () => 'room-changed', readView: () => view,
    };
    installHost(browser.canvas, browser.hud, session, new KeyboardInput(), { nowUs: () => now });
    browser.frame();
    browser.windowStub.dispatch('blur');
    now = 10_000_000;
    browser.frame();
    browser.windowStub.dispatch('focus');
    now += 50_000;
    browser.frame();
    assert.equal(steps, 0, 'the delayed first active frame establishes a baseline without advancing the room');
    now += 16_667;
    browser.frame();
    assert.equal(steps, 1);
  } finally { browser.restore(); }
});

test('U01.1 restart runs before a step is due and a rewind draws the landing before catch-up', () => {
  const browser = browserHarness();
  try {
    let now = 0;
    let steps = 0;
    let restarts = 0;
    const entry = sessionFixture().readView();
    let view = { ...entry, mode: 'broken' };
    const session = {
      step() {
        steps++;
        view = { ...entry, tick: -60 };
        return 'rewound';
      },
      restart() { restarts++; view = entry; return 'restarted'; },
      advanceRoom: () => 'room-changed',
      readView: () => view,
    };
    installHost(browser.canvas, browser.hud, session, new KeyboardInput(), { nowUs: () => now });
    browser.windowStub.dispatch('keydown', { code: 'KeyR', type: 'keydown', timeStamp: 0, preventDefault() {} });
    browser.frame();
    assert.equal(restarts, 1);
    assert.equal(steps, 0);
    assert.equal(browser.elements.get('game-status').textContent, 'Playing');
    now = 50_000;
    browser.frame();
    assert.equal(steps, 1, 'the first rewind interrupts the other two due steps');
    assert.equal(browser.elements.get('countdown').textContent, '1.00 s');
    browser.frame();
    assert.equal(steps, 1, 'the host rebased after drawing the landing');
  } finally { browser.restore(); }
});

test('U01.1 bootstrap starts a validated room and handles a missing canvas', async () => {
  const browser = browserHarness();
  try {
    browser.documentStub.body = { textContent: '' };
    browser.documentStub.querySelector = selector =>
      selector === '#room-canvas' ? browser.canvas : browser.hud;
    await import('../dist/js/main.js?bootstrap=ready');
    assert.equal(browser.elements.get('room-title').textContent, 'The Crossing');
    assert.equal(browser.rafs.size, 1);

    browser.rafs.clear();
    browser.documentStub.querySelector = () => null;
    await import('../dist/js/main.js?bootstrap=missing-canvas');
    assert.match(browser.documentStub.body.textContent, /could not start/);
    assert.equal(browser.rafs.size, 0);
  } finally { browser.restore(); }
});

test('U01.2 same-timestamp input keeps delivery order and late input takes the next boundary', () => {
  const input = new KeyboardInput();
  input.setEpoch(0);
  const key = (code, type, timestampUs) =>
    input.enqueueHostEvent(input.captureKey({ code, type, repeat: false }, timestampUs));
  key('ArrowUp', 'keydown', 16_000);
  key('ArrowRight', 'keydown', 16_000);
  assert.equal(input.commandForStep(1).direction, 'north-east');
  key('ArrowRight', 'keyup', 12_000);
  assert.equal(input.commandForStep(2).direction, 'north');
});

test('U02.1 capture ignores unknown keys, repeats and duplicate downs; perpendicular held arrows combine', () => {
  const input = new KeyboardInput();
  let prevented = 0;
  const event = (code, type = 'keydown', repeat = false) => ({ code, type, repeat, preventDefault() { prevented++; } });
  assert.equal(input.captureKey(event('KeyZ'), 0), null);
  const right = input.captureKey(event('ArrowRight'), 0);
  assert.ok(right);
  assert.equal(input.captureKey(event('ArrowRight', 'keydown', true), 1), null);
  assert.equal(input.captureKey(event('ArrowRight'), 2), null);
  input.enqueueHostEvent(right);
  input.enqueueHostEvent(input.captureKey(event('ArrowUp'), 3));
  assert.deepEqual(input.commandForStep(1), { direction: 'north-east', actionPressed: false });
  input.enqueueHostEvent(input.captureKey(event('ArrowUp', 'keyup'), 4));
  assert.deepEqual(input.commandForStep(2), { direction: 'east', actionPressed: false });
  input.enqueueHostEvent(input.captureKey(event('ArrowRight', 'keyup'), 5));
  assert.deepEqual(input.commandForStep(3), { direction: 'idle', actionPressed: false });
  assert.equal(prevented, 6);
});

test('U02.2 Space edges survive release, coalesce, and reset across transition or focus loss', () => {
  const input = new KeyboardInput();
  const press = (type, timestampUs, code = 'Space') => input.captureKey({ code, type, repeat: false }, timestampUs);
  input.enqueueHostEvent(press('keydown', 1_000));
  input.enqueueHostEvent(press('keyup', 2_000));
  assert.equal(input.commandForStep(1).actionPressed, true);
  assert.equal(input.commandForStep(2).actionPressed, false);
  input.enqueueHostEvent(press('keydown', 3_000));
  input.enqueueHostEvent(press('keyup', 4_000));
  input.enqueueHostEvent(press('keydown', 5_000));
  assert.equal(input.commandForStep(3).actionPressed, true);
  input.transition('rewound');
  assert.equal(input.commandForStep(4).actionPressed, false);
  input.focusLost();
  assert.equal(input.takeRestart(), false);
  assert.deepEqual(input.commandForStep(5), { direction: 'idle', actionPressed: false });
});

test('U02.2 restart is immediate and independent of step boundaries', () => {
  const input = new KeyboardInput();
  const record = input.captureKey({ code: 'KeyR', type: 'keydown', repeat: false }, 100);
  input.enqueueHostEvent(record);
  assert.equal(input.takeRestart(), true);
  assert.equal(input.takeRestart(), false);
  assert.equal(input.commandForStep(1).actionPressed, false);
});

test('U10.1 scene projection is deterministic, ordered, and leaves source view unchanged', () => {
  const view = sessionFixture().readView();
  const before = { tick: view.tick, snapshotTick: view.snapshot.tick, avatar: { ...view.avatars[0].position } };
  const a = buildScene(view, { width: 720, height: 480 });
  const b = buildScene(view, { width: 720, height: 480 });
  assert.deepEqual(a, b);
  assert.equal(view.tick, before.tick);
  assert.equal(view.snapshot.tick, before.snapshotTick);
  assert.deepEqual(view.avatars[0].position, before.avatar);
  assert.equal(a.avatars.at(-1).role, 'live');
  assert.equal(a.rewindDuration, '11 s');
  assert.equal(a.countdown, '');
  assert.equal(formatTick(-1), '−0.02 s');
  const resized = buildScene(view, { width: 360, height: 240, pixelRatio: 2 });
  assert.deepEqual(resized.avatars, a.avatars);
});

test('U10.1 frozen failure scene identifies the affected actor and blocker', () => {
  const view = sessionFixture().readView();
  const failure = {
    tick: -1, fraction: { n: 1n, d: 2n }, affectedId: 7, affectedRole: 'replay',
    blockerKind: 'wall', blockerId: 'divider-north', snapshot: view.snapshot,
    avatars: [{ id: 7, role: 'replay', position: { x: 900, y: 900 } }, ...view.avatars],
  };
  const scene = buildScene({ ...view, mode: 'broken', failure }, { width: 720, height: 480 });
  assert.equal(scene.status, 'Timeline broken');
  assert.match(scene.detail, /Replay 7 collided with a wall at −0\.01 s/);
  assert.equal(scene.avatars[0].id, 7);
  assert.equal(scene.failure.blockerId, 'divider-north');
});

test('U10.1 completion HUD reports the actual size of a one-room level pack', () => {
  const view = sessionFixture().readView();
  const scene = buildScene({ ...view, mode: 'game-complete', levelCount: 1, clearedRoomIds: [view.room.id] }, { width: 720, height: 480 });
  assert.equal(scene.status, 'Escaped');
  assert.equal(scene.level, 'Room 1 of 1');
  assert.equal(scene.detail, 'You cleared every room. Press R or Restart to replay the final room.');
});

test('U10.2 renderer scales integer geometry and writes only text HUD fields', () => {
  const view = sessionFixture().readView();
  const scene = buildScene(view, { width: 720, height: 480, pixelRatio: 2 });
  const browser = browserHarness();
  try {
    renderFrame(browser.ctx, browser.hud, scene, 0);
    assert.ok(browser.calls.some(call => call[0] === 'fillRect'));
    assert.ok(browser.calls.some(call => call[0] === 'setTransform' && call[1] !== 1));
    assert.equal(browser.elements.get('game-status').textContent, 'Playing');
    assert.equal(browser.elements.get('game-status').attributes['data-mode'], 'playing');
    assert.equal(browser.elements.get('countdown').textContent, '');
    assert.equal(browser.elements.get('countdown-row').hidden, true);
    assert.equal(Object.hasOwn(browser.elements.get('game-status'), 'innerHTML'), false);
    assert.equal(scene.room.bounds.right, 18 * 256);
  } finally { browser.restore(); }
});

test('U10.2 rendered overlaps keep the live avatar in front and use text for authored hints', () => {
  const initial = sessionFixture().readView();
  const live = initial.avatars[0];
  const room = { ...initial.room, hint: '<strong>This is display text</strong>' };
  const view = { ...initial, room, avatars: [live, { ...live, id: 7, role: 'replay' }] };
  const scene = buildScene(view, { width: 720, height: 480 });
  const browser = browserHarness();
  try {
    renderFrame(browser.ctx, browser.hud, scene, 0);
    const labels = browser.calls.filter(call => call[0] === 'fillText').map(call => call[1]);
    assert.ok(labels.indexOf('V7') !== -1 && labels.indexOf('V7') < labels.indexOf('LIVE'));
    assert.equal(browser.elements.get('room-hint').textContent, room.hint);
    assert.equal(Object.hasOwn(browser.elements.get('room-hint'), 'innerHTML'), false);
  } finally { browser.restore(); }
});
