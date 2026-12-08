import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installHost } from '../dist/js/host.js';
import { KeyboardInput } from '../dist/js/input.js';
import { buildScene } from '../dist/js/presentation.js';
import { firstRoom, loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { fixturePacks, levelAsset } from '../scripts/baseline-fixtures.mjs';
import { createSession } from '../dist/js/session.js';
import { createRoomCheckpoint } from '../dist/js/checkpoints.js';

function browserHarness() {
  const listeners = new Map(), rafs = new Map(), elements = new Map();
  let nextRaf = 1;
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 0, height: 0 } }, {
    get(target, key) {
      if (key === 'measureText') return text => ({ width: text.length * 20 });
      return key in target ? target[key] : typeof key === 'string' ? (...args) => calls.push([key, ...args]) : undefined;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false, attributes: {}, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} }, setAttribute(name, value) { this.attributes[name] = value; } });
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
function harness(session, onRoomChanged) {
  const browser = browserHarness();
  const dispose = installHost(browser.canvas, browser.hud, session, new KeyboardInput(),
    { nowUs: () => browser.nowUs() }, undefined, onRoomChanged);
  return { ...browser, disposeAll() { dispose(); browser.restore(); } };
}
const tickUs = 1_000_000 / 60;

function drive(browser, ticks, code) {
  if (code) key(browser, code, 'keydown', (browser.nowUs() + 1) / 1000);
  browser.setNow(browser.nowUs() + ticks * 16_667);
  browser.frame();
  if (code) key(browser, code, 'keyup', (browser.nowUs() + 1) / 1000);
}

test('I14 host persists a real room transition and keeps the final room on restart or reopen', () => {
  const asset = structuredClone(levelAsset);
  const ids = ['crossing', 'power-up'];
  asset.order = ids;
  for (const id of ids) {
    asset.rooms[id].exit.rect = { left: 704, right: 960, top: 1152, bottom: 1408 };
  }
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const pack = loaded.value;
  const values = new Map();
  const writes = [];
  const storage = {
    getItem: name => values.get(name) ?? null,
    setItem(name, value) { writes.push(JSON.parse(value).roomId); values.set(name, value); },
  };
  const checkpoint = createRoomCheckpoint('/Snapback/', () => storage);
  const opened = () => createSession(pack, checkpoint.read(pack) ?? firstRoom(pack)).value;
  const session = opened();
  checkpoint.save(session.readView().room.id);
  const browser = harness(session, checkpoint.save);
  try {
    drive(browser, 40, 'ArrowRight');
    assert.equal(session.readView().mode, 'room-complete');
    assert.deepEqual(writes, ['crossing'], 'a clear has not advanced the checkpoint yet');
    drive(browser, 1);
    assert.deepEqual(writes, ids);
    assert.equal(session.readView().room.id, 'power-up');
    assert.equal(browser.elements.get('level-label').textContent, 'Room 2 of 2');
    drive(browser, 40, 'ArrowRight');
    assert.equal(session.readView().mode, 'game-complete');
    assert.deepEqual(writes, ids);
    drive(browser, 1, 'KeyR');
    assert.equal(session.readView().tick, 0);
    assert.equal(session.readView().room.id, 'power-up');
    assert.equal(session.readView().mode, 'playing');
    assert.deepEqual(writes, ids);
    const reopened = opened().readView();
    assert.equal(reopened.tick, 0);
    assert.equal(reopened.room.id, 'power-up');
    assert.equal(reopened.snapshot.cells['amber-cell'].kind, 'ground');
    assert.equal(reopened.snapshot.doors['socket-gate'].open, false);
    assert.equal(reopened.avatars.length, 1);
    assert.equal(createRoomCheckpoint('/Other/', () => storage).read(pack), undefined);
  } finally { browser.disposeAll(); }
});

test('I15 Space acts once, follows the displayed cell cue, and gives the machine priority', () => {
  const session = makeSession({ ...levelAsset, order: ['power-up'] });
  const browser = harness(session);
  const cue = () => browser.elements.get('machine-ready').textContent;
  const carry = () => browser.elements.get('carry-indicator').textContent;
  const cell = () => session.readView().snapshot.cells['amber-cell'];
  try {
    drive(browser, 43, 'ArrowRight');
    assert.match(cue(), /pick up amber/);
    key(browser, 'Space', 'keydown', (browser.nowUs() + 1) / 1000);
    drive(browser, 1);
    assert.equal(cell().kind, 'carried');
    assert.match(carry(), /amber/);
    key(browser, 'Space', 'keydown', (browser.nowUs() + 1) / 1000, true);
    drive(browser, 4);
    assert.equal(cell().kind, 'carried');
    key(browser, 'Space', 'keyup', (browser.nowUs() + 1) / 1000);
    assert.match(cue(), /drop amber/);
    drive(browser, 1, 'Space');
    assert.equal(cell().kind, 'ground');
    assert.equal(carry(), '');
    drive(browser, 1, 'Space');
    drive(browser, 64, 'ArrowDown');
    drive(browser, 43, 'ArrowLeft');
    assert.match(cue(), /rewind .* with cell/);
    drive(browser, 1, 'Space');
    assert.equal(cell().kind, 'ground', "the original remains at its historical location");
    const version = Object.values(session.readView().snapshot.cellVersions)[0];
    assert.equal(version.sourceId, "amber-cell");
    assert.equal(session.readView().snapshot.cells[version.id].kind, 'carried');
    assert.equal(session.attempt.tracks.length, 1);
    drive(browser, 1, 'KeyR');
    assert.equal(session.readView().tick, 0);
    assert.equal(cell().kind, 'ground');
    assert.equal(carry(), '');
    drive(browser, 64, 'ArrowDown');
    assert.equal(cue(), 'Space / Interact · rewind 12 s');
    drive(browser, 1, 'Space');
    assert.equal(session.readView().tick, 65 - 720);
    assert.equal(browser.elements.get('countdown-row').hidden, false);
  } finally { browser.disposeAll(); }
});

test('I01/I15 host uses ordered direction edges, shows the duration, and consumes one eligible rewind across catch-up', () => {
  const short = structuredClone(fixturePacks.earlyReplay);
  short.rooms[short.order[0]].machine.rewindSeconds = 1;
  const s = makeSession(short);
  const b = harness(s);
  try {
    b.frame();
    assert.equal(b.elements.get('room-title').textContent, 'The Crossing');
    const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
    assert.match(html, /<canvas\s+id="room-canvas"/);
    assert.match(html, /<kbd>Space<\/kbd>\s*Interact/);
    assert.match(html, /<kbd>R<\/kbd>\s*Restart/);
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === 'LIVE'));
    assert.equal(buildScene(s.readView(), { width: 720, height: 480 }).rewindDuration, '1 s');
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === '1 s'));
    assert.doesNotMatch(html, /Destination|rewind-target/);
    key(b, 'ArrowUp', 'keydown', 0);
    key(b, 'ArrowRight', 'keydown', 17);
    b.setNow(50_000); b.frame();
    assert.equal(s.readView().tick, 3);
    assert.deepEqual(s.attempt.builder.motions.slice(0, 3).map(m => m.to), [
      { x: 512, y: 1272 }, { x: 518, y: 1266 }, { x: 524, y: 1260 },
    ]);
    key(b, 'ArrowRight', 'keyup', 50);
    b.setNow(66_667); b.frame();
    assert.deepEqual(s.readView().avatars[0].position, { x: 524, y: 1252 });
    key(b, 'ArrowUp', 'keyup', 67);
    key(b, 'ArrowDown', 'keydown', 67);
    for (let i = 0; i < 98; i++) {
      const next = b.nowUs() + tickUs;
      key(b, 'ArrowDown', 'keydown', next / 1000);
      b.setNow(next); b.frame();
    }
    assert.equal(b.elements.get('machine-ready').textContent, 'Space / Interact · rewind 1 s');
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
