import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildScene, renderFrame } from '../dist/js/presentation.js';
import { loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset } from '../scripts/baseline-fixtures.mjs';
import { createSession } from '../dist/js/session.js';

const root = fileURLToPath(new URL('../dist/', import.meta.url));

function fixture(roomId = 'pulse-chamber') {
  const loaded = loadLevelPack(levelAsset);
  assert.equal(loaded.ok, true);
  const room = loaded.value.rooms.find(item => item.id === roomId);
  assert.ok(room, `campaign room ${roomId} exists`);
  const created = createSession(loaded.value, room);
  assert.equal(created.ok, true);
  return created.value.readView();
}

function canvasHarness() {
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 720, height: 480 } }, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'string') return (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const elements = new Map();
  const document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false, attributes: {}, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} }, setAttribute(k, v) { this.attributes[k] = v; } });
    return elements.get(id);
  } };
  return { calls, ctx, document, elements, hud: { ownerDocument: document } };
}

test('U10.1 projects post-demo puzzle states and frozen shutters from the displayed snapshot', () => {
  const view = fixture('final-experiment');
  const snapshot = {
    ...view.snapshot,
    latchedRelayIds: ['final-relay'],
    bridges: { 'handoff-span': { occupied: true, collapsed: false } },
    shutters: { 'exit-shutter': { open: true, deferred: true } },
  };
  const live = view.avatars[0];
  const playing = buildScene({ ...view, tick: 120, snapshot }, { width: 720, height: 480 });
  assert.deepEqual(playing.passages.map(p => [p.id, p.direction]), [
    ['final-eastbound', 'east'], ['return-west-only', 'west'],
  ]);
  assert.deepEqual(playing.relays.map(r => [r.id, r.latched]), [['final-relay', true]]);
  assert.deepEqual(playing.bridges.map(b => [b.id, b.occupied, b.collapsed]), [['handoff-span', true, false]]);
  assert.deepEqual(playing.shutters.map(s => [s.id, s.open, s.deferred, s.phaseProgress]), [['exit-shutter', true, true, 210 / 360]]);

  const failureSnapshot = { ...snapshot, tick: 120, shutters: { 'exit-shutter': { open: false, deferred: false } } };
  const frozen = buildScene({ ...view, mode: 'broken', tick: 120, snapshot: failureSnapshot,
    failure: { tick: 120, fraction: { n: 0n, d: 1n }, affectedId: live.id, affectedRole: live.role,
      blockerKind: 'shutter', blockerId: 'exit-shutter', snapshot: failureSnapshot, avatars: view.avatars } },
  { width: 720, height: 480 });
  assert.deepEqual(frozen.shutters.map(s => [s.open, s.deferred, s.phaseProgress]), [[false, false, null]]);
});

test('U10.2–U10.3 artwork precedes puzzle geometry, avatars, and visible failure overlays', () => {
  const view = fixture('final-experiment');
  const live = view.avatars[0];
  const avatars = [live, { ...live, id: 7, role: 'replay' }];
  const failure = { tick: 1, fraction: { n: 1n, d: 2n }, affectedId: live.id, affectedRole: 'live',
    blockerKind: 'shutter', blockerId: 'exit-shutter', snapshot: view.snapshot, avatars };
  const scene = buildScene({ ...view, mode: 'broken', failure }, { width: 720, height: 480 });
  const browser = canvasHarness();
  const art = { complete: true, naturalWidth: 64 };
  renderFrame(browser.ctx, browser.hud, scene, 0, art);
  const drawImage = browser.calls.findIndex(call => call[0] === 'drawImage');
  const puzzleLabel = browser.calls.findIndex(call => call[0] === 'fillText' && call[1] === 'PLATE');
  const replayLabel = browser.calls.findIndex(call => call[0] === 'fillText' && call[1] === 'V7');
  const avatarLabel = browser.calls.findIndex(call => call[0] === 'fillText' && call[1] === 'LIVE');
  const overlayStroke = browser.calls.map((call, index) => [call, index]).filter(([call]) => call[0] === 'stroke').at(-1)?.[1] ?? -1;
  assert.ok(drawImage >= 0 && drawImage < puzzleLabel, 'background artwork is painted before puzzle objects');
  assert.ok(puzzleLabel < replayLabel && replayLabel < avatarLabel, 'the live avatar is painted above the overlapping replay');
  assert.ok(overlayStroke > avatarLabel, 'failure emphasis is painted above the affected avatar');
  assert.equal(browser.elements.get('status-detail').textContent, 'You collided with a shutter at 0.03 s. Press R or Restart to retry.');
});

test('U10.3 startup schedules gameplay before artwork loads and draws it once available', async () => {
  const old = Object.fromEntries(['window', 'document', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, globalThis[key]]));
  const calls = [];
  const elements = new Map();
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false, setAttribute() {}, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} } });
    return elements.get(id);
  };
  const ctx = new Proxy({ canvas: { width: 0, height: 0 } }, { get(t, k) { return k in t ? t[k] : (...args) => calls.push([k, ...args]); }, set(t, k, v) { t[k] = v; return true; } });
  const canvas = { width: 0, height: 0, clientWidth: 720, clientHeight: 480, getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 720, height: 480 }) };
  const hud = { ownerDocument: { getElementById } };
  let nextFrame;
  const images = [];
  const listeners = new Map();
  globalThis.window = { location: { href: 'http://127.0.0.1/Snapback/' }, devicePixelRatio: 1,
    addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener() {} };
  globalThis.document = { visibilityState: 'visible', hasFocus: () => true,
    addEventListener() {}, removeEventListener() {}, style: { setProperty() {} },
    querySelector(selector) { return selector === '#room-canvas' ? canvas : selector === '#game-hud' ? hud : null; },
    getElementById };
  class MockImage {
    constructor() { this.complete = false; this.naturalWidth = 0; images.push(this); }
    set src(value) { this.url = value; }
  }
  globalThis.Image = MockImage;
  globalThis.requestAnimationFrame = callback => { nextFrame = callback; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  try {
    await import(`../dist/js/main.js?art-startup=${Date.now()}`);
    const emittedMain = pathToFileURL(fileURLToPath(new URL('../dist/js/main.js', import.meta.url)));
    const expected = new URL('../assets/lab-floor.png', emittedMain).href;
    assert.equal(images[0].url, expected, 'startup requests the artwork adjacent to the emitted module');
    assert.equal((await stat(new URL(expected))).isFile(), true);
    assert.equal(typeof nextFrame, 'function', 'gameplay starts while the asset is loading');
    assert.equal(calls.some(([name]) => name === 'drawImage'), false);
    assert.equal(getElementById('game-status').textContent, 'Entering');

    images[0].complete = true;
    images[0].naturalWidth = 64;
    nextFrame();
    assert.ok(calls.some(([name, image]) => name === 'drawImage' && image === images[0]),
      'loaded artwork appears during play');
  } finally {
    for (const [key, value] of Object.entries(old)) if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
  }
});

test('U11.1–U11.2 built files and module-relative art resolve beneath an isolated /Snapback/ mount', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../dist/styles.css', import.meta.url), 'utf8');
  const main = await readFile(new URL('../dist/js/main.js', import.meta.url), 'utf8');
  assert.match(html, /href="\.\/styles\.css"/);
  assert.match(html, /src="\.\/js\/main\.js"/);
  assert.match(css, /\.arena/);
  assert.doesNotMatch(css, /url\(\s*["']?\//i, 'stylesheet asset references must remain relative to the repository mount');
  const moduleNames = [...new Set([...main.matchAll(/from ["']\.\/([a-z0-9-]+\.js)["']/g)].map(match => match[1]))];
  assert.ok(moduleNames.length > 0);
  for (const name of moduleNames) assert.equal((await stat(new URL(`../dist/js/${name}`, import.meta.url))).isFile(), true, `${name} is packaged`);
  assert.match(main, /new URL\("\.\.\/assets\/lab-floor\.png", import\.meta\.url\)/,
    'the built entry resolves artwork relative to its module location');
  const builtMainUrl = new URL('/Snapback/js/main.js', 'https://pages.example.test');
  const builtArt = new URL('../assets/lab-floor.png', builtMainUrl);
  assert.equal(builtArt.pathname, '/Snapback/assets/lab-floor.png');
  assert.equal((await stat(new URL('../dist/assets/lab-floor.png', import.meta.url))).isFile(), true);

  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/Snapback/')) { response.writeHead(404).end(); return; }
    const relative = pathname.slice('/Snapback/'.length) || 'index.html';
    const allowed = /^(index\.html|styles\.css|assets\/lab-floor\.png|js\/[a-z0-9-]+\.js)$/.test(relative);
    if (!allowed) { response.writeHead(404).end(); return; }
    try {
      const body = await readFile(resolve(root, relative));
      const type = relative.endsWith('.png') ? 'image/png' : relative.endsWith('.js') ? 'text/javascript; charset=utf-8' : relative.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8';
      response.writeHead(200, { 'Content-Type': type }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const [path, type] of [['/Snapback/', 'text/html'], ['/Snapback/styles.css', 'text/css'], ['/Snapback/js/main.js', 'text/javascript'], ['/Snapback/assets/lab-floor.png', 'image/png']]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('content-type'), new RegExp(type));
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    assert.equal((await fetch(base + '/assets/lab-floor.png')).status, 404, 'the isolated mount has no asset at origin root');
    assert.equal((await fetch(base + '/Snapback/js/missing.js')).status, 404);
  } finally { server.close(); await once(server, 'close'); }
});
