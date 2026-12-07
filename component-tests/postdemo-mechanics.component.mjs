import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../dist/js/session.js';
import { loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset } from '../scripts/baseline-fixtures.mjs';
import { createTrackBuilder, stageAppend, applyAppend, stageSeal } from '../dist/js/replay.js';
import { buildScene } from '../dist/js/presentation.js';

const command = (direction = 'idle', actionPressed = false) => ({ direction, actionPressed });
const viewport = { width: 960, height: 640 };
function session(roomId, rewindSeconds, customize = () => {}) {
  const asset = structuredClone(levelAsset);
  if (rewindSeconds !== undefined) asset.rooms[roomId].machine.rewindSeconds = rewindSeconds;
  customize(asset.rooms[roomId]);
  const pack = loadLevelPack({ order: [roomId], rooms: { [roomId]: asset.rooms[roomId] } });
  assert.equal(pack.ok, true, pack.ok ? '' : JSON.stringify(pack.error));
  const result = createSession(pack.value);
  assert.equal(result.ok, true, result.ok ? '' : JSON.stringify(result.error));
  return result.value;
}
function walk(s, direction, ticks) {
  for (let i = 0; i < ticks; i++) assert.equal(s.step(command(direction)), 'none');
}
function scene(s) { return buildScene(s.readView(), viewport); }

test('I12 relay latches through replay, positive rewind, and restart', () => {
  const s = session('relay-lab', 2);
  // Record the relay touch, then return to the machine. Campaign speed is 12 units per tick.
  walk(s, 'east', 64); walk(s, 'north', 64);
  assert.deepEqual(s.readView().snapshot.latchedRelayIds, ['floor-relay']);
  assert.equal(s.readView().snapshot.doors['relay-door'].open, true);
  walk(s, 'south', 128); walk(s, 'west', 64);
  const activationTick = s.attempt.tick + 1;
  assert.equal(s.step(command('idle', true)), 'rewound');
  assert.ok(s.readView().tick > 0, 'rewind should restore a positive historical boundary');
  assert.deepEqual(s.readView().snapshot.latchedRelayIds, ['floor-relay']);
  const replay = s.readView().avatars.find(a => a.role === 'replay');
  assert.ok(replay, 'sealed relay route should be present in the roster');
  assert.ok(s.attempt.tracks[0].activation.tick === activationTick);
  assert.equal(scene(s).relays[0].latched, true);
  assert.equal(scene(s).doors[0].open, true);
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.readView().tick, 0);
  assert.deepEqual(s.readView().snapshot.latchedRelayIds, []);
  assert.equal(s.attempt.tracks.length, 0);
  assert.equal(scene(s).relays[0].latched, false);
});

test('I12 relay history supports a negative landing and clean branch restart', () => {
  const s = session('relay-lab', 12);
  walk(s, 'east', 64); walk(s, 'north', 64);
  walk(s, 'south', 128); walk(s, 'west', 64);
  assert.equal(s.step(command('idle', true)), 'rewound');
  assert.ok(s.readView().tick < 0, 'early rewind should land in signed prehistory');
  assert.equal(s.readView().snapshot.tick, s.readView().tick);
  assert.equal(scene(s).countdown.length > 0, true);
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.readView().tick, 0);
  assert.equal(s.attempt.tracks.length, 0);
});

test('I12 bridge occupancy transfers from live avatar to replay and collapses after clearance', () => {
  const s = session('test-span');
  // The span occupies x=10..11 at the middle lane. Stop while loaded, then clear it.
  walk(s, 'east', 166);
  assert.equal(s.readView().snapshot.bridges['fragile-span'].occupied, true);
  assert.equal(scene(s).bridges[0].occupied, true);
  walk(s, 'east', 32);
  assert.equal(s.readView().snapshot.bridges['fragile-span'].occupied, false);
  assert.equal(s.readView().snapshot.bridges['fragile-span'].collapsed, true);
  assert.equal(scene(s).bridges[0].collapsed, true);
  assert.equal(s.restart(), 'restarted');
  assert.deepEqual(s.readView().snapshot.bridges['fragile-span'], { occupied: false, collapsed: false });
});

test('I12 shutter defers closure under an occupant and passage reports a frozen blocker', () => {
  const s = session('pulse-chamber', undefined, room => {
    room.shutters[0].periodTicks = 240;
    room.shutters[0].openTicks = 180;
    room.shutters[0].phaseOffsetTicks = 0;
  });
  // This fixture opens on [0,180). Park inside at an open boundary and advance
  // to the commanded-closed interval. Occupancy must keep it deferred open.
  walk(s, 'east', 171);
  assert.equal(s.readView().snapshot.shutters['pulse-shutter'].open, true);
  walk(s, 'idle', 180 - s.attempt.tick);
  assert.equal(s.readView().snapshot.shutters['pulse-shutter'].open, true);
  assert.equal(s.readView().snapshot.shutters['pulse-shutter'].deferred, true);
  assert.equal(scene(s).shutters[0].deferred, true);
  walk(s, 'east', 29);
  assert.equal(scene(s).shutters[0].open, false);
  assert.equal(s.restart(), 'restarted');

  const tunnel = session('service-tunnel');
  // Inject a forbidden westward replay well clear of the live avatar.
  walk(tunnel, 'north', 64); walk(tunnel, 'east', 108);
  const replayStart = { ...tunnel.readView().avatars.find(a => a.role === 'live').position };
  const live = { ...tunnel.readView().avatars.find(a => a.role === 'live'), position: { x: 2 * 256, y: 5 * 256 } };
  const builder = createTrackBuilder(99, tunnel.attempt.tick, replayStart);
  const blocked = { x: replayStart.x - 12, y: replayStart.y };
  const delta = stageAppend(builder, tunnel.attempt.tick,
    { from: replayStart, to: blocked, stopFraction: { n: 1n, d: 1n } });
  assert.equal(delta.ok, true);
  applyAppend(builder, delta.value);
  const sealed = stageSeal(builder, { tick: tunnel.attempt.tick + 1, position: blocked });
  assert.equal(sealed.ok, true);
  tunnel.attempt.tracks.push(sealed.value);
  tunnel.attempt.avatars = [live, { id: 99, role: 'replay', position: replayStart }];
  assert.equal(tunnel.step(command()), 'broken');
  assert.equal(tunnel.readView().mode, 'broken');
  const frozen = scene(tunnel);
  assert.equal(frozen.failure.blockerKind, 'passage');
  assert.equal(frozen.failure.blockerId, 'service-eastbound');
  assert.ok(frozen.detail.includes('passage'));
  assert.equal(tunnel.restart(), 'restarted');
  assert.equal(tunnel.readView().mode, 'playing');
});
