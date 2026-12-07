import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRoomCheckpoint } from '../dist/js/checkpoints.js';
import { formatDuration, buildScene } from '../dist/js/presentation.js';
import { firstRoom, loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset } from '../scripts/baseline-fixtures.mjs';
import { createSession } from '../dist/js/session.js';

const pack = loadLevelPack(levelAsset);
assert.equal(pack.ok, true);

test('R30 checkpoint adapter accepts only a current room and isolates the site path', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const root = createRoomCheckpoint('/', () => storage);
  const site = createRoomCheckpoint('/Snapback/', () => storage);
  assert.equal(root.read(pack.value), undefined);
  root.save('power-up');
  assert.equal(root.read(pack.value)?.id, 'power-up');
  assert.equal(site.read(pack.value), undefined, 'repository paths use different checkpoint keys');

  values.set('snapback:checkpoint:v1:/', '{bad json');
  assert.equal(root.read(pack.value), undefined);
  values.set('snapback:checkpoint:v1:/', JSON.stringify({ roomId: 'not-a-room' }));
  assert.equal(root.read(pack.value), undefined);
  values.set('snapback:checkpoint:v0:/', JSON.stringify({ roomId: 'power-up' }));
  assert.equal(root.read(pack.value), undefined, 'older schema keys are ignored');
});

test('R30 checkpoint adapter survives denied storage reads and writes', () => {
  const operations = [];
  const denied = operation => () => { operations.push(operation); throw new Error('blocked'); };
  const checkpoint = createRoomCheckpoint('/private/',
    () => ({ getItem: denied('read'), setItem: denied('write') }));
  assert.doesNotThrow(() => checkpoint.save('power-up'));
  assert.equal(checkpoint.read(pack.value), undefined);
  assert.deepEqual(operations, ['write', 'read']);
  const inaccessible = createRoomCheckpoint('/private/', denied('access'));
  assert.doesNotThrow(() => inaccessible.save('power-up'));
  assert.equal(inaccessible.read(pack.value), undefined);
  assert.deepEqual(operations.slice(2), ['access', 'access']);
});

test('R31 presentation formats fixed machine durations without a destination field', async () => {
  assert.equal(formatDuration(660), '11 s');
  assert.equal(formatDuration(123), '2.05 s');
  assert.equal(formatDuration(124), '≈2.07 s');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /Destination/i);
  const view = createSession(pack.value, firstRoom(pack.value)).value.readView();
  const scene = buildScene(view, { width: 720, height: 480 });
  assert.equal(scene.rewindDuration, '11 s');
  assert.equal(Object.hasOwn(scene, 'rewindTarget'), false);
});
