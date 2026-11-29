import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installHost } from '../dist/js/host.js';
import { KeyboardInput } from '../dist/js/input.js';
import { buildScene } from '../dist/js/presentation.js';
import { firstRoom, loadLevelPack } from '../dist/js/levels.js';
import { fixturePacks, levelAsset } from '../dist/js/rooms.js';
import { createSession } from '../dist/js/session.js';

function browserHarness() {
  const listeners = new Map(), rafs = new Map(), elements = new Map();
  let nextRaf = 1;
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 0, height: 0 } }, {
    get(target, key) { return key in target ? target[key] : typeof key === 'string' ? (...args) => calls.push([key, ...args]) : undefined; },
    set(target, key, value) { target[key] = value; return true; },
  });
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } });
    return elements.get(id);
  };
  const ownerDocument = { getElementById };
  const canvas = { width: 0, height: 0, clientWidth: 720, clientHeight: 480, ownerDocument,
    getContext: () => ctx, getBoundingClientRect: () => ({ width: 720, height: 480 }) };
  const hud = { ownerDocument, textContent: '' };
  const windowStub = {
    devicePixelRatio: 1,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, event = {}) { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
  const documentStub = { visibilityState: 'visible', hasFocus: () => true,
    addEventListener: windowStub.addEventListener, removeEventListener: windowStub.removeEventListener,
    dispatch: windowStub.dispatch, getElementById };
  const old = Object.fromEntries(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(k => [k, globalThis[k]]));
  globalThis.window = windowStub;
  globalThis.document = documentStub;
  globalThis.requestAnimationFrame = fn => { const id = nextRaf++; rafs.set(id, fn); return id; };
  globalThis.cancelAnimationFrame = id => rafs.delete(id);
  let now = 0;
  return { canvas, hud, calls, elements, listeners, rafs, windowStub,
    frame() { const item = rafs.entries().next().value; assert.ok(item, 'host queued a frame'); rafs.delete(item[0]); item[1](); },
    setNow(value) { now = value; }, nowUs() { return now; },
    restore() { for (const [k, v] of Object.entries(old)) v === undefined ? delete globalThis[k] : globalThis[k] = v; },
  };
}

function makeSession(asset = levelAsset) {
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const result = createSession(loaded.value, firstRoom(loaded.value));
  assert.equal(result.ok, true);
  return result.value;
}
function key(browser, code, type, timeStamp, repeat = false) {
  browser.windowStub.dispatch(type, { code, type, timeStamp, repeat, preventDefault() {} });
}
function harness(session) {
  const browser = browserHarness();
    const dispose = installHost(browser.canvas, browser.hud, session, new KeyboardInput(), { nowUs: () => browser.nowUs() });
  return { ...browser, disposeAll() { dispose(); browser.restore(); } };
}
const tickUs = 1_000_000 / 60;

test('I01 host uses ordered cardinal edges, previews destination, and consumes one eligible rewind across catch-up', () => {
  const short = structuredClone(fixturePacks.earlyReplay);
  short.rooms[short.order[0]].machine.rewindSeconds = 1;
  const s = makeSession(short);
  const b = harness(s);
  try {
    b.frame();
    assert.equal(b.elements.get('room-title').textContent, 'The Crossing');
    const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
    assert.match(html, /<canvas\s+id="room-canvas"/);
    assert.match(html, /<kbd>Space<\/kbd>\s*Rewind/);
    assert.match(html, /<kbd>R<\/kbd>\s*Restart/);
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === 'LIVE'));
    assert.equal(buildScene(s.readView(), { width: 720, height: 480 }).rewindTarget, '−0.98 s');
    key(b, 'ArrowUp', 'keydown', 0);
    key(b, 'ArrowRight', 'keydown', 17);
    b.setNow(50_000); b.frame();
    assert.equal(s.readView().tick, 3);
    assert.deepEqual(s.attempt.builder.motions.slice(0, 3).map(m => m.to), [
      { x: 512, y: 1272 }, { x: 520, y: 1272 }, { x: 528, y: 1272 },
    ]);
    key(b, 'ArrowRight', 'keyup', 50);
    b.setNow(66_667); b.frame();
    assert.deepEqual(s.readView().avatars[0].position, { x: 528, y: 1264 });
    key(b, 'ArrowUp', 'keyup', 67);
    key(b, 'ArrowDown', 'keydown', 67);
    for (let i = 0; i < 98; i++) {
      const next = b.nowUs() + tickUs;
      key(b, 'ArrowDown', 'keydown', next / 1000);
      b.setNow(next); b.frame();
    }
    assert.equal(b.elements.get('machine-ready').textContent, 'Ready — press Space');
    assert.equal(s.attempt.tracks.length, 0, 'entry alone leaves time running');
    key(b, 'ArrowDown', 'keyup', b.nowUs() / 1000);
    key(b, 'Space', 'keydown', b.nowUs() / 1000);
    const before = s.readView().tick;
    b.setNow(b.nowUs() + 50_000); b.frame();
    assert.equal(s.readView().mode, 'playing');
    assert.equal(s.readView().tick, before + 1 - s.readView().room.machine.rewindTicks);
    assert.equal(s.attempt.tracks.length, 1);
    const destination = s.readView().tick;
    key(b, 'Space', 'keydown', b.nowUs() / 1000, true);
    b.setNow(b.nowUs() + 50_000); b.frame();
    assert.equal(s.readView().tick, destination + 3);
    assert.equal(s.attempt.tracks.length, 1, 'held Space cannot start a second rewind');
  } finally { b.disposeAll(); }
});
test('I05 restart in play and frozen mode wins before a due step and clears attempt plus HUD state', () => {
  const atMachine = structuredClone(fixturePacks.earlyReplay);
  const room = atMachine.rooms[atMachine.order[0]];
  room.entry = { ...room.machine.activationCenter };
  const s = makeSession(atMachine);
  const b = harness(s);
  try {
    b.frame();
    s.step({ direction: 'idle', actionPressed: false });
    s.attempt.tracks.push({ id: 99 });
    s.attempt.builder.motions.push({ from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, stopFraction: { n: 1n, d: 1n } });
    key(b, 'Space', 'keydown', 1);
    key(b, 'KeyR', 'keydown', 1);
    b.setNow(2_000); b.frame();
    assert.equal(s.readView().tick, 0);
    assert.equal(s.attempt.tracks.length, 0);
    assert.equal(s.attempt.builder.motions.length, 0);
    assert.equal(b.elements.get('game-status').textContent, 'Playing');
    assert.equal(b.elements.get('countdown').textContent, '');
    b.setNow(18_667); b.frame();
    assert.equal(s.readView().tick, 1, 'queued Space was cleared, even when restart lands inside the machine');
    assert.equal(s.attempt.tracks.length, 0);
    key(b, 'KeyR', 'keyup', 18.667);
    key(b, 'Space', 'keyup', 18.667);
    s.freezeAt({ tick: 0, fraction: { n: 1n, d: 2n }, affectedId: 1, affectedRole: 'live', blockerKind: 'wall', blockerId: 'fault', snapshot: s.readView().snapshot, avatars: s.readView().avatars });
    b.frame();
    assert.equal(b.elements.get('game-status').textContent, 'Timeline broken');
    key(b, 'KeyR', 'keydown', 19);
    b.setNow(19_000); b.frame();
    assert.equal(s.readView().mode, 'playing');
    assert.equal(s.readView().tick, 0);
    assert.equal(s.readView().failure, undefined);
    assert.equal(s.attempt.tracks.length, 0);
    assert.equal(b.elements.get('game-status').textContent, 'Playing');
    assert.equal(b.elements.get('status-detail').textContent, '');
  } finally { b.disposeAll(); }
});

test('I07 single and batched timestamps commit matching clipped and stationary paths', () => {
  function run(batched) {
    const asset = structuredClone(levelAsset);
    const room = asset.rooms[asset.order[0]];
    room.movement.speed = 8;
    // An inset wall faces the live route, clipping an eight-unit move after four.
    room.walls.push({ id: 'test-stop', rect: { left: 512 + 4 + 64, right: 512 + 160, top: 5 * 256 - 128, bottom: 5 * 256 + 128 } });
    const s = makeSession(asset), b = harness(s);
    try {
      b.frame();
      const events = [
        ['ArrowRight', 'keydown', 1], ['ArrowRight', 'keyup', 80],
        ['ArrowDown', 'keydown', 120], ['ArrowDown', 'keyup', 220],
      ];
      for (const [code, type, ms] of events) key(b, code, type, ms);
      if (batched) { b.setNow(250_000); b.frame(); }
      else for (let i = 1; i <= 15; i++) { b.setNow(i * tickUs); b.frame(); }
      return { view: s.readView(), motions: structuredClone(s.attempt.builder.motions) };
    } finally { b.disposeAll(); }
  }
  const single = run(false), batch = run(true);
  assert.equal(single.view.tick, 15);
  assert.equal(batch.view.tick, 15);
  assert.deepEqual(batch.motions, single.motions);
  assert.equal(single.motions[0].to.x, 516);
  assert.equal(single.motions[0].stopFraction.n * 2n, single.motions[0].stopFraction.d);
  assert.equal(single.motions[0].to.x, single.motions[1].from.x);
});

test('I07 a replay crossing a stopped live path breaks at the same first contact in either cadence', () => {
  function run(batched) {
    const asset = structuredClone(levelAsset);
    const room = asset.rooms[asset.order[0]];
    room.movement = { speed: 8, halfWidth: 2, halfHeight: 2, pairInset: 1 };
    room.walls.push({ id: 'contact-wall', rect: { left: 518, right: 600, top: 1270, bottom: 1290 } });
    const s = makeSession(asset), b = harness(s);
    try {
      s.attempt.avatars = Object.freeze([...s.attempt.avatars, { id: 0, role: 'replay', position: { x: 516, y: 1287 } }]);
      s.attempt.tracks.push({ id: 0, startTick: 0, startPosition: { x: 516, y: 1287 }, activation: { tick: 10, position: { x: 516, y: 1279 } },
        motions: [{ from: { x: 516, y: 1287 }, to: { x: 516, y: 1279 }, stopFraction: { n: 1n, d: 1n } }, ...Array.from({ length: 9 }, () => ({ from: { x: 516, y: 1279 }, to: { x: 516, y: 1279 }, stopFraction: { n: 0n, d: 1n } }))] });
      b.frame();
      key(b, 'ArrowRight', 'keydown', 1);
      const transition = s.step({ direction: 'east', actionPressed: false });
      assert.equal(transition, 'broken', `direct first step should detect contact; view=${JSON.stringify(s.readView(), (_, value) => typeof value === 'bigint' ? String(value) : value)}`);
      if (batched) { b.setNow(50_000); b.frame(); }
      else { b.setNow(Math.ceil(tickUs)); b.frame(); }
      return s.readView();
    } finally { b.disposeAll(); }
  }
  const single = run(false), batch = run(true);
  assert.equal(single.mode, 'broken');
  assert.equal(batch.mode, 'broken');
  assert.equal(single.failure.tick, 0);
  assert.equal(single.failure.fraction.n * 8n, 5n * single.failure.fraction.d);
  assert.deepEqual(batch.failure.fraction, single.failure.fraction);
});
