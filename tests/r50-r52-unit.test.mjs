import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRoomClock } from '../dist/js/clock.js';
import { campaignRooms, levelAsset } from '../dist/js/rooms.js';
import { loadLevelPack } from '../dist/js/levels.js';
import { area, point, tileRect, standardMovement, campaignMovement } from '../dist/js/room-authoring.js';
import { createSession } from '../dist/js/session.js';

test('R51 formats signed ticks with floor semantics and padded minute values', () => {
  const cases = [[-3601, '-01:01'], [-3600, '-01:00'], [-60, '-00:01'], [-59, '-00:01'], [-1, '-00:01'],
    [0, '00:00'], [59, '00:00'], [60, '00:01'], [3600, '01:00'], [360000, '100:00']];
  for (const [tick, expected] of cases) assert.equal(formatRoomClock(tick), expected, `tick ${tick}`);
  assert.throws(() => formatRoomClock(0, 0), RangeError);
});

test('R51 projects the room clock from the live tick and holds zero during entry', () => {
  const packed = loadLevelPack(levelAsset);
  assert.equal(packed.ok, true);
  const result = createSession(packed.value, packed.value.rooms[0]);
  assert.equal(result.ok, true);
  const session = result.value;
  assert.equal(session.readView().mode, 'entering');
  assert.equal(session.readView().displayTick, 0);
  session.finishPresentation('entering', session.readView().presentation.generation);
  assert.equal(session.readView().displayTick, 0);
  session.step({ direction: 'idle', actionPressed: false });
  assert.equal(session.readView().displayTick, 1);
});

test('R52 production authoring registry keeps stable ordered IDs and accepts a custom room', () => {
  const ids = campaignRooms.map(room => room.id);
  assert.deepEqual(levelAsset.order, ids);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(Object.keys(levelAsset.rooms), ids);

  const base = structuredClone(campaignRooms[0]);
  const custom = { ...base, id: 'coder-room', title: 'Coder Room', movement: { ...base.movement, speed: 10 } };
  const asset = { order: ['coder-room'], rooms: { 'coder-room': custom } };
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  assert.equal(loaded.value.rooms[0].id, 'coder-room');
  assert.equal(loaded.value.rooms[0].movement.speed, 10 * 1024, 'the loader scales tile-space speed once');

  const missing = loadLevelPack({ order: ['absent'], rooms: {} });
  assert.equal(missing.ok, false);
  assert.equal(missing.error[0].field, 'order');
});

test('R52 room helpers author tile coordinates and expose shared movement defaults', () => {
  assert.deepEqual(point(2, 3), { x: 512, y: 768 });
  assert.deepEqual(area(1, 2, 4, 5), { left: 256, top: 512, right: 1024, bottom: 1280 });
  assert.deepEqual(tileRect(2, 3), { left: 384, top: 640, right: 640, bottom: 896 });
  assert.equal(campaignMovement.speed, 18);
  assert.equal(standardMovement.speed, 8);
});
