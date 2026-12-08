import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../dist/js/session.js';
import { loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset, fixturePacks } from '../scripts/baseline-fixtures.mjs';
import * as history from '../dist/js/history.js';
import * as replay from '../dist/js/replay.js';

const command = (direction = 'idle', actionPressed = false) => ({ direction, actionPressed });
function validated(asset = levelAsset) {
  const result = loadLevelPack(asset);
  assert.equal(result.ok, true, JSON.stringify(result.ok ? null : result.error));
  return result.value;
}
function session(asset = levelAsset) {
  const result = createSession(validated(asset));
  assert.equal(result.ok, true);
  return result.value;
}
const snapshot = (tick, heldPlateIds = [], doors = {}) => ({ tick, heldPlateIds, doors, cells: {} });
const motion = (x0, x1) => ({ from: { x: x0, y: 0 }, to: { x: x1, y: 0 }, stopFraction: { n: 1n, d: 1n } });

test('U04.1 creates fresh tick-zero state, entry occupancy, seeded track and immutable view', () => {
  const s = session(fixturePacks.entryOnPlate);
  const view = s.readView();
  assert.equal(view.tick, 0);
  assert.equal(view.mode, 'playing');
  assert.deepEqual(view.snapshot.heldPlateIds, ['plate-upper']);
  assert.equal(view.snapshot.doors['door-upper'].open, true);
  assert.equal(view.avatars.length, 1);
  assert.equal(view.avatars[0].role, 'live');
  assert.equal(Object.isFrozen(view), true);
  assert.equal(Object.isFrozen(view.avatars[0].position), true);
});

test('U04.2 preserves stores when corrupt history rejects the staged append', () => {
  const s = session();
  const before = s.readView();
  s.attempt.history.latest = 12; // Fault injection after the track proposal is prepared.
  assert.equal(s.step(command()), 'diagnostic');
  assert.equal(s.readView().mode, 'diagnostic');
  assert.equal(s.readView().tick, before.tick);
  assert.equal(s.attempt.builder.motions.length, 0);
  assert.equal(s.attempt.history.snapshots.size, 1);
});

test('U04.2 rejects a corrupt live track before publishing a boundary', () => {
  const s = session();
  const a = s.attempt;
  a.builder.motions.push(motion(0, 1));
  const before = s.readView();
  assert.equal(s.step(command()), 'diagnostic');
  assert.equal(s.readView().tick, before.tick);
  assert.equal(a.history.snapshots.size, 1);
});

test('U04.3 restores negative-time poses and rewinds from the activation boundary without exposing a preview', () => {
  const room = validated().rooms[0];
  const b = replay.createTrackBuilder(7, -4, { x: 0, y: 0 });
  for (let tick = -4; tick < 0; tick++) {
    const d = replay.stageAppend(b, tick, motion(tick + 4, tick + 5));
    assert.equal(d.ok, true);
    replay.applyAppend(b, d.value);
  }
  const sealed = replay.stageSeal(b, { tick: 0, position: { x: 4, y: 0 } });
  assert.equal(sealed.ok, true);
  assert.equal(replay.rosterAt([sealed.value], -2).value[0].position.x, 2);
  assert.deepEqual(replay.rosterAt([sealed.value], -5).value, []);
  const s = session();
  assert.equal(Object.hasOwn(s.readView(), 'previewTick'), false);
  assert.equal(advance(s, 'south', 64), 'none');
  const activation = s.readView().tick + 1;
  assert.equal(advance(s, 'idle', 1, true), 'rewound');
  assert.equal(s.readView().tick, activation - room.machine.rewindTicks);
});

function advance(s, direction, ticks, activateAtEnd = false) {
  let transition = 'none';
  for (let i = 1; i <= ticks; i++) {
    transition = s.step(command(direction, activateAtEnd && i === ticks));
    if (transition !== 'none') break;
  }
  return transition;
}

function repeatEarlyRewinds(s) {
  assert.equal(advance(s, 'south', 96), 'none');
  assert.equal(advance(s, 'idle', 264, true), 'rewound');
  assert.equal(s.readView().tick, -240);
  const firstTrack = s.attempt.tracks[0];
  assert.equal(advance(s, 'east', 40), 'none');
  assert.equal(advance(s, 'west', 40), 'none');
  assert.equal(advance(s, 'idle', 40, true), 'rewound');
  assert.equal(s.readView().tick, -720);
  assert.strictEqual(s.attempt.tracks[0], firstTrack);
  assert.equal(s.attempt.tracks[1].startTick, -240);
  assert.ok(Object.isFrozen(s.attempt.tracks[0].motions));
}

test('U04.3 U06.3 repeated pre-entry rewinds keep the original birth and retirement boundaries', () => {
  const s = session(fixturePacks.earlyReplay);
  repeatEarlyRewinds(s);
  advance(s, 'north', 96);
  advance(s, 'east', 64);
  advance(s, 'idle', 319);
  assert.equal(s.readView().tick, -241);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  assert.equal(s.step(command()), 'none');
  assert.equal(s.readView().tick, -240);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [2, 3]);
  assert.deepEqual(s.readView().avatars[0].position, { x: 512, y: 2048 });
  advance(s, 'idle', 120);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  advance(s, 'idle', 120);
  assert.equal(s.readView().tick, 0);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [1, 3]);
  advance(s, 'idle', 360);
  assert.equal(s.readView().tick, 360);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
});

test('U04.2 replay birth breaks the timeline before a simultaneous live action can rewind', () => {
  const s = session(fixturePacks.earlyReplay);
  repeatEarlyRewinds(s);
  assert.equal(advance(s, 'idle', 479), 'none');
  assert.equal(s.step(command('idle', true)), 'broken');
  const view = s.readView();
  assert.equal(view.failure.tick, -240);
  assert.equal(view.failure.affectedId, 2);
  assert.equal(view.failure.blockerId, 3);
  assert.equal(s.attempt.tick, -241);
  assert.equal(s.attempt.tracks.length, 2);
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.readView().tick, 0);
  assert.equal(s.attempt.tracks.length, 0);
});

test('U04.2 prioritizes a valid immediate exit and makes the room terminal before any later step', () => {
  const asset = structuredClone(fixturePacks.entryOnPlate);
  const authored = asset.rooms[asset.order[0]];
  authored.exit = { id: 'exit-at-entry', rect: { left: 4 * 256 - 1, top: 2 * 256 - 1, right: 4 * 256 + 1, bottom: 2 * 256 + 1 } };
  const s = session(asset);
  assert.equal(s.step(command()), 'game-complete');
  const completed = s.readView();
  assert.equal(completed.mode, 'game-complete');
  assert.equal(s.step(command()), 'none');
  assert.equal(s.readView().tick, completed.tick);
});

test('U04.3 failed landing freezes a destination view and preserves activation stores', () => {
  const s = session(fixturePacks.closedDoorReplay);
  const historyBefore = [...s.attempt.history.snapshots.entries()];
  const tracksBefore = [...s.attempt.tracks];
  const failure = { tick: -1, fraction: { n: 1n, d: 2n }, affectedId: 1, affectedRole: 'live', blockerKind: 'door', blockerId: 'door-upper', snapshot: snapshot(-1), avatars: [] };
  assert.equal(s.freezeAt(failure), 'broken');
  assert.equal(s.readView().tick, -1);
  assert.deepEqual([...s.attempt.history.snapshots.entries()], historyBefore);
  assert.deepEqual(s.attempt.tracks, tracksBefore);
});

test('U04.3 a real activation that lands on its own replay publishes no branch changes', () => {
  const s = session();
  const { room } = s.readView();
  const machineCenter = (room.machine.rect.top + room.machine.rect.bottom) / 2;
  const travelTicks = Math.round((machineCenter - room.entry.y) / room.movement.speed);
  assert.equal(advance(s, 'south', travelTicks), 'none');
  assert.equal(advance(s, 'idle', 800 - travelTicks), 'none');
  const oldDestination = s.attempt.history.snapshots.get(140);
  const oldNewest = s.attempt.history.snapshots.get(799);
  assert.equal(s.step(command('idle', true)), 'broken');
  const view = s.readView();
  assert.equal(view.tick, 141, '800 minus the 660-tick machine duration and inclusive boundary');
  assert.equal(view.failure.affectedRole, 'replay');
  assert.equal(view.failure.blockerKind, 'avatar');
  assert.equal(s.attempt.tick, 800, 'the activation boundary remains committed');
  assert.equal(s.attempt.liveId, 1);
  assert.equal(s.attempt.tracks.length, 0);
  assert.equal(s.attempt.builder.motions.length, 800);
  assert.strictEqual(s.attempt.history.snapshots.get(140), oldDestination);
  assert.strictEqual(s.attempt.history.snapshots.get(799), oldNewest);
});

test('U04.4 restarts immediately from a frozen attempt with fresh stores', () => {
  const s = session();
  s.freezeAt({ tick: 0, fraction: { n: 0n, d: 1n }, affectedId: 1, affectedRole: 'live', blockerKind: 'wall', blockerId: 'w', snapshot: snapshot(0), avatars: [] });
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.readView().mode, 'playing');
  assert.equal(s.readView().tick, 0);
  assert.equal(s.readView().failure, undefined);
  assert.equal(s.attempt.builder.motions.length, 0);
});

test('U04.4 restart supersedes a pending room advance, then a later exit advances normally', () => {
  const asset = structuredClone(levelAsset);
  const first = asset.rooms[asset.order[0]];
  first.exit = { id: 'test-exit', rect: { left: 500, top: 1260, right: 530, bottom: 1300 } };
  const s = session(asset);
  assert.equal(s.step(command()), 'room-complete');
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.advanceRoom(), 'none');
  assert.equal(s.readView().levelIndex, 0);
  assert.equal(s.readView().tick, 0);
  assert.equal(s.step(command()), 'room-complete');
  assert.equal(s.advanceRoom(), 'room-changed');
  assert.equal(s.readView().levelIndex, 1);
  assert.equal(s.readView().tick, 0);
});

test('U05.1 reads exact snapshots, empty prehistory, and diagnostics for future or interior gaps', () => {
  const room = validated().rooms[0];
  const h = history.createHistory(room, snapshot(0, ['entry'], { gate: { open: true, deferred: false } }));
  assert.deepEqual(history.getAt(h, 0).value.heldPlateIds, ['entry']);
  assert.deepEqual(history.getAt(h, -1).value.heldPlateIds, []);
  assert.equal(history.getAt(h, 1).ok, false);
  const append = history.stageAppend(h, snapshot(1));
  assert.equal(append.ok, true);
  history.applyDelta(h, append.value);
  h.latest = 2;
  assert.equal(history.getAt(h, 2).ok, false);
});

test('U05.2 replaces destination, retains prefix, drops future, and rejects stale branches', () => {
  const h = history.createHistory(validated().rooms[0], snapshot(0));
  for (let t = 1; t <= 3; t++) {
    const d = history.stageAppend(h, snapshot(t));
    assert.equal(d.ok, true);
    history.applyDelta(h, d.value);
  }
  const branch = history.stageBranch(h, 2, snapshot(2, ['replacement']));
  assert.equal(branch.ok, true);
  history.applyDelta(h, branch.value);
  assert.equal(history.getAt(h, 0).ok, true);
  assert.deepEqual(history.getAt(h, 2).value.heldPlateIds, ['replacement']);
  assert.equal(history.getAt(h, 3).ok, false);
  const stale = history.stageBranch(h, 1, snapshot(1));
  assert.equal(stale.ok, true);
  assert.equal(history.canApply(h, { ...stale.value, generation: -1 }), false);
});

test('U05.1 U05.2 stores played negative time distinctly from empty prehistory without aliasing inputs', () => {
  const h = history.createHistory(validated().rooms[0], snapshot(0));
  const proposed = snapshot(-5, ['held-there'], { gate: { open: true, deferred: false } });
  const branch = history.stageBranch(h, -5, proposed);
  assert.equal(branch.ok, true);
  proposed.heldPlateIds.push('added-later');
  proposed.doors.gate.open = false;
  history.applyDelta(h, branch.value);
  assert.deepEqual(history.getAt(h, -5).value.heldPlateIds, ['held-there']);
  assert.equal(history.getAt(h, -5).value.doors.gate.open, true);
  assert.deepEqual(history.getAt(h, -6).value.heldPlateIds, []);
  assert.equal(history.getAt(h, 0).ok, false);
});

test('U06.1 rejects gaps, duplicate intervals, invalid fractions and discontinuities', () => {
  const b = replay.createTrackBuilder(1, 0, { x: 0, y: 0 });
  assert.equal(replay.stageAppend(b, 1, motion(0, 1)).ok, false);
  const valid = replay.stageAppend(b, 0, motion(0, 1));
  assert.equal(valid.ok, true);
  replay.applyAppend(b, valid.value);
  assert.equal(replay.stageAppend(b, 0, motion(1, 2)).ok, false);
  assert.equal(replay.stageAppend(b, 1, { ...motion(1, 2), stopFraction: { n: 2n, d: 1n } }).ok, false);
  assert.equal(replay.stageAppend(b, 1, motion(9, 10)).ok, false);
  assert.equal(replay.stageSeal(b, { tick: 2, position: { x: 2, y: 0 } }).ok, false);
});

test('U06.2 samples clipped path and rejects negative/prehistory interval seeks', () => {
  const b = replay.createTrackBuilder(1, -1, { x: 0, y: 0 });
  const clipped = { from: { x: 0, y: 0 }, to: { x: 3, y: 0 }, stopFraction: { n: 3n, d: 5n } };
  const a = replay.stageAppend(b, -1, clipped);
  assert.equal(a.ok, true);
  replay.applyAppend(b, a.value);
  const sealed = replay.stageSeal(b, { tick: 0, position: { x: 3, y: 0 } });
  assert.equal(sealed.ok, true);
  assert.deepEqual(replay.motionAt(sealed.value, -1).value, clipped);
  assert.equal(replay.motionAt(sealed.value, -2).ok, false);
  assert.deepEqual(replay.replayInputs([sealed.value], -1).value.motions[0].path, clipped);
});

test('U06.3 reconstructs queued, born, active, terminal and retired roster states in ID order', () => {
  const track = (id, startTick, activationTick) => ({ id, startTick, startPosition: { x: id, y: 0 }, motions: Array.from({ length: activationTick - startTick }, (_, i) => motion(id + i, id + i + 1)), activation: { tick: activationTick, position: { x: id + activationTick - startTick, y: 0 } } });
  const tracks = [track(9, 0, 3), track(2, 1, 4)];
  assert.deepEqual(replay.rosterAt(tracks, 0).value.map(a => a.id), [9]);
  assert.deepEqual(replay.rosterAt(tracks, 1).value.map(a => a.id), [2, 9]);
  assert.deepEqual(replay.replayInputs(tracks, 0).value.births.map(a => a.id), [2]);
  assert.deepEqual(replay.replayInputs(tracks, 2).value.terminals.map(a => a.id), [9]);
  assert.deepEqual(replay.rosterAt(tracks, 3).value.map(a => a.id), [2]);
  assert.deepEqual(replay.rosterAt(tracks, 4).value, []);
});
