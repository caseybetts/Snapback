import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installHost } from '../dist/js/host.js';
import { KeyboardInput } from '../dist/js/input.js';
import { firstRoom, loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset } from '../scripts/baseline-fixtures.mjs';
import { loadLevelPack as loadProduction } from '../dist/js/levels.js';
import { levelAsset as productionAsset } from '../dist/js/rooms.js';
import { createSession } from '../dist/js/session.js';

const root = fileURLToPath(new URL('../dist/', import.meta.url));

function canvasHarness() {
  const calls = [], elements = new Map();
  const ctx = new Proxy({ canvas: { width: 720, height: 480 } }, {
    get(target, key) {
      if (key === 'measureText') return text => ({ width: text.length * 20 });
      return key in target ? target[key] : (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false, setAttribute() {}, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} } });
    return elements.get(id);
  };
  const document = { getElementById };
  const canvas = { width: 0, height: 0, clientWidth: 720, clientHeight: 480,
    getContext: () => ctx, getBoundingClientRect: () => ({ width: 720, height: 480 }) };
  const listeners = new Map(), rafs = new Map();
  let rafId = 0, now = 0;
  const window = {
    devicePixelRatio: 1,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, event = {}) { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
  const doc = { ...document, visibilityState: 'visible', hasFocus: () => true,
    addEventListener: window.addEventListener, removeEventListener: window.removeEventListener,
    dispatch: window.dispatch };
  return { canvas, ctx, calls, elements, document: doc, window, listeners, rafs,
    requestAnimationFrame(fn) { const id = ++rafId; rafs.set(id, fn); return id; },
    cancelAnimationFrame(id) { rafs.delete(id); },
    frame() { const next = rafs.entries().next().value; assert.ok(next, 'a live host frame is queued'); rafs.delete(next[0]); next[1](); },
    now(value) { if (value !== undefined) now = value; return now; },
    key(code, type, timeStamp = now) { window.dispatch(type, { code, type, timeStamp, repeat: false, preventDefault() {} }); },
  };
}

test('I10 artwork reaches the Crossing renderer and a missing floor texture still allows play', async () => {
  const saved = Object.fromEntries(['window', 'document', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'].map(k => [k, globalThis[k]]));
  const b = canvasHarness();
  let missingArtwork = false;
  const images = [];
  class ImageDouble {
    constructor() {
      this.complete = true;
      this.naturalWidth = missingArtwork ? 0 : 128;
      images.push(this);
    }
    set src(value) { this.url = value; }
  }
  globalThis.window = { ...b.window, location: { href: 'http://127.0.0.1/Snapback/' } };
  globalThis.document = { ...b.document, querySelector(selector) { return selector === '#room-canvas' ? b.canvas : selector === '#game-hud' ? { ownerDocument: b.document } : null; } };
  globalThis.Image = ImageDouble;
  globalThis.requestAnimationFrame = b.requestAnimationFrame;
  globalThis.cancelAnimationFrame = b.cancelAnimationFrame;
  globalThis.performance = { now: () => b.now() };
  try {
    await import(`../dist/js/main.js?i10-start=${Date.now()}`);
    assert.equal(images.length, 1);
    assert.equal(images[0].url, new URL('../assets/lab-floor.png', new URL('../dist/js/main.js', import.meta.url)).href);
    assert.equal((await stat(new URL('../dist/assets/lab-floor.png', import.meta.url))).isFile(), true);
    b.frame();
    assert.equal(b.elements.get('room-title').textContent, 'The Crossing');
    assert.equal(b.elements.get('game-status').textContent, 'Entering');
    assert.ok(b.calls.some(([name]) => name === 'drawImage'), 'decoded laboratory art is drawn by the real renderer');
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === 'LIVE'));

    // A timestamped key is captured by the browser input adapter, stepped by the
    // real host, committed by the real session, and rendered back through Canvas.
    b.key('ArrowRight', 'keydown', 1);
    b.now(17); b.frame();
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === 'LIVE'));

    // Exercise a real Session frozen view through installHost/renderFrame. This
    // places the live technician on the active plate with a replay in the scene.
    const loaded = loadLevelPack(levelAsset);
    assert.equal(loaded.ok, true);
    const session = createSession(loaded.value, firstRoom(loaded.value));
    assert.equal(session.ok, true);
    const view = session.value.readView();
    const avatars = [
      { id: 1, role: 'live', position: { x: 4 * 256, y: 2 * 256 } },
      { id: 2, role: 'replay', position: { x: 4 * 256, y: 2 * 256 } },
    ];
    const snapshot = { ...view.snapshot, heldPlateIds: ['plate-upper'], doors: { 'door-upper': { open: true, deferred: false } } };
    session.value.freezeAt({ tick: 0, fraction: { n: 1n, d: 2n }, affectedId: 1, affectedRole: 'live',
      blockerKind: 'wall', blockerId: 'divider-north', snapshot, avatars });
    const art = images[0];
    const dispose = installHost(b.canvas, { ownerDocument: b.document }, session.value, new KeyboardInput(), { nowUs: () => b.now() * 1000 }, art);
    try {
      const labels = b.calls.filter(([name]) => name === 'fillText').map(([, label]) => label);
      assert.ok(labels.includes('ACTIVE'), 'plate state is projected from the frozen snapshot');
      assert.ok(labels.includes('V2') && labels.includes('LIVE'), 'replay version and live avatar remain distinct');
      assert.ok(b.calls.some(([name, ...args]) => name === 'setLineDash' && args[0]?.[0] === 30), 'open door is drawn from frozen state');
      assert.match(b.elements.get('status-detail').textContent, /collided with a wall/);
      assert.ok(b.calls.some(([name]) => name === 'drawImage'));
    } finally { dispose(); }

    missingArtwork = true;
    b.calls.length = 0;
    await import(`../dist/js/main.js?i10-art-failure=${Date.now()}`);
    assert.equal(b.elements.get('game-status').textContent, 'Entering');
    assert.equal(b.elements.get('status-detail').hidden, true);
    assert.ok(b.calls.some(([name, label]) => name === 'fillText' && label === 'LIVE'));
    assert.equal(b.calls.some(([name]) => name === 'drawImage'), false);
  } finally {
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete globalThis[key] : globalThis[key] = value;
  }
});

test('I13 built site and its full runtime graph stay beneath an isolated repository mount', async () => {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/Snapback/')) { response.writeHead(404).end(); return; }
    const relative = pathname.slice('/Snapback/'.length) || 'index.html';
    if (!/^(index\.html|styles\.css|assets\/lab-floor\.png|js\/(?:rooms\/)?[a-zA-Z0-9-]+\.js)$/.test(relative)) { response.writeHead(404).end(); return; }
    try {
      const body = await readFile(resolve(root, relative));
      const type = relative.endsWith('.png') ? 'image/png' : relative.endsWith('.js') ? 'text/javascript; charset=utf-8' : relative.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8';
      response.writeHead(200, { 'Content-Type': type }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}/Snapback/`;
    const htmlResponse = await fetch(base);
    assert.equal(htmlResponse.status, 200);
    const html = await htmlResponse.text();
    const cssPath = html.match(/href="(\.\/styles\.css)"/)?.[1];
    const mainPath = html.match(/src="(\.\/js\/main\.js)"/)?.[1];
    assert.ok(cssPath && mainPath, 'entry page links stylesheet and module with mount-relative paths');
    assert.equal((await fetch(new URL(cssPath, base))).status, 200);

    const pending = [new URL(mainPath, base)];
    const visited = new Set();
    while (pending.length) {
      const url = pending.pop();
      if (visited.has(url.href)) continue;
      visited.add(url.href);
      const response = await fetch(url);
      assert.equal(response.status, 200, `runtime resource resolves under mount: ${url.pathname}`);
      const source = await response.text();
      for (const [, relative] of source.matchAll(/from\s+["'](\.\.?\/[^"']+\.js)["']/g)) pending.push(new URL(relative, url));
    }
    assert.ok(visited.size >= 10, 'the complete browser module graph was served from the mount');
    const artUrl = new URL('../assets/lab-floor.png', new URL(mainPath, base));
    const artResponse = await fetch(artUrl);
    assert.equal(artResponse.status, 200);
    assert.match(artResponse.headers.get('content-type'), /image\/png/);
    assert.ok((await artResponse.arrayBuffer()).byteLength > 0);
    assert.equal((await fetch(new URL('/assets/lab-floor.png', base))).status, 404, 'mount has no asset at origin root');
    assert.equal((await fetch(new URL('js/missing.js', base))).status, 404);

    const pack = loadProduction(productionAsset);
    assert.equal(pack.ok, true);
    assert.equal(pack.value.rooms.length, productionAsset.order.length);
    assert.equal(pack.value.rooms[0].title, 'The Crossing');
    assert.deepEqual(pack.value.rooms.map(room => room.id), productionAsset.order, 'the served runtime starts with the declared full campaign sequence');
  } finally { server.close(); await once(server, 'close'); }
});
