import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../dist/js/session.js';
import { loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { fixturePacks } from '../scripts/baseline-fixtures.mjs';
import * as history from '../dist/js/history.js';
import * as replay from '../dist/js/replay.js';
import { buildScene } from '../dist/js/presentation.js';

const command = (direction = 'idle', actionPressed = false) => ({ direction, actionPressed });
const viewport = { width: 960, height: 640 };

function makeSession(asset) {
  const pack = loadLevelPack(asset);
  assert.equal(pack.ok, true, pack.ok ? '' : JSON.stringify(pack.error));
  const created = createSession(pack.value);
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.error));
  return created.value;
}

function step(s, direction = 'idle', actionPressed = false, expected = 'none') {
  assert.equal(s.step(command(direction, actionPressed)), expected,
    `unexpected transition at tick ${s.attempt.tick} while issuing ${direction}${actionPressed ? ' + action' : ''}`);
}

function advance(s, direction, ticks) {
  for (let i = 0; i < ticks; i++) step(s, direction);
}

function scene(s) {
  return buildScene(s.readView(), viewport);
}

function prepareEarlyRewind(s) {
  advance(s, 'south', 96); // entry to the machine
  advance(s, 'idle', 263);
  step(s, 'idle', true, 'rewound'); // activation 360; destination -240
  assert.equal(s.readView().tick, -240);
}

test('I02 restores a historical open door, replays sealed paths, then rewinds onto the new puzzle course', () => {
  const asset = structuredClone(fixturePacks.closedDoorReplay);
  asset.rooms[asset.order[0]].machine.rewindSeconds = 11;
  const s = makeSession(asset);

  // Record a real plate hold and machine trip. Boundary 160 is the saved open-door state.
  advance(s, 'east', 64);
  advance(s, 'north', 96);
  advance(s, 'idle', 40);
  assert.equal(s.attempt.tick, 200);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, true);
  advance(s, 'west', 64);
  advance(s, 'south', 192);
  advance(s, 'idle', 363);
  assert.equal(s.attempt.tick, 819);
  step(s, 'idle', true, 'rewound'); // 820 - 660 = 160

  const firstTrack = s.attempt.tracks[0];
  assert.equal(s.readView().tick, 160);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, true);
  assert.deepEqual(s.readView().snapshot.heldPlateIds, ['plate-upper']);
  assert.deepEqual(s.readView().avatars.map(({ id, role, position }) => ({ id, role, position })), [
    { id: 1, role: 'replay', position: { x: 4 * 256, y: 2 * 256 } },
    { id: 2, role: 'live', position: { x: 2 * 256, y: 8 * 256 } },
  ]);
  assert.equal(firstTrack.startTick, 0);
  assert.equal(firstTrack.activation.tick, 820);
  assert.equal(Object.isFrozen(firstTrack.motions), true);

  // Exercise every original interval through the session. Its boundary poses must
  // follow the immutable recorded path, and its activation must retire at 820.
  for (let tick = 160; tick < firstTrack.activation.tick; tick++) {
    const before = s.readView().avatars.find(a => a.id === firstTrack.id);
    assert.ok(before, `replay ${firstTrack.id} missing before interval ${tick}`);
    const recorded = replay.motionAt(firstTrack, tick);
    assert.equal(recorded.ok, true);
    assert.deepEqual(before.position, recorded.value.from, `replay start pose at ${tick}`);
    const inputs = replay.replayInputs([firstTrack], tick);
    assert.equal(inputs.ok, true);
    assert.deepEqual(inputs.value.motions[0].path, recorded.value, `replay input at ${tick}`);
    if (tick + 1 === firstTrack.activation.tick) {
      assert.deepEqual(inputs.value.terminals, [{ id: firstTrack.id, tick: 820, position: firstTrack.activation.position }]);
    }
    step(s, tick < 240 ? 'east' : 'idle'); // first 80 steps clear the machine landing
    const after = s.readView().avatars.find(a => a.id === firstTrack.id);
    if (tick + 1 === firstTrack.activation.tick) assert.equal(after, undefined, 'terminal event retires at activation boundary');
    else assert.deepEqual(after.position, recorded.value.to, `replay end pose at ${tick + 1}`);
  }
  assert.equal(s.readView().tick, 820);
  assert.strictEqual(s.attempt.tracks[0], firstTrack);

  // The next live version takes a distinct route. The newly recorded branch opens
  // the plate at 1060; landing there must preserve that puzzle state and old track.
  assert.equal(s.attempt.tick, 820);
  advance(s, 'west', 16);
  advance(s, 'north', 192);
  advance(s, 'idle', 32);
  assert.equal(s.attempt.tick, 1060);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, true);
  advance(s, 'west', 64);
  advance(s, 'south', 192);
  advance(s, 'idle', 403);
  assert.equal(s.attempt.tick, 1719);
  step(s, 'idle', true, 'rewound');

  assert.equal(s.readView().tick, 1060);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, true);
  assert.deepEqual(s.readView().snapshot.heldPlateIds, ['plate-upper']);
  assert.deepEqual(s.readView().avatars.map(({ id, role }) => [id, role]), [[2, 'replay'], [3, 'live']]);
  assert.deepEqual(s.readView().avatars.find(a => a.id === 2).position, { x: 4 * 256, y: 2 * 256 });
  assert.strictEqual(s.attempt.tracks[0], firstTrack, 'later branching preserves original sealed track identity');
  assert.equal(s.attempt.tracks[1].startTick, 160);
  assert.equal(s.attempt.tracks[1].activation.tick, 1720);
});

test('I02 freezes and highlights a genuine replay/live collision at the rewind landing', () => {
  const asset = structuredClone(fixturePacks.closedDoorReplay);
  const room = asset.rooms[asset.order[0]];
  room.entry = { ...room.machine.activationCenter };
  room.machine.rewindSeconds = 1 / 60;
  const s = makeSession(asset);

  step(s, 'idle', true, 'broken');
  const view = s.readView();
  assert.equal(view.mode, 'broken');
  assert.equal(view.tick, 0);
  assert.equal(view.failure.affectedRole, 'replay');
  assert.equal(view.failure.affectedId, 1);
  assert.equal(view.failure.blockerKind, 'avatar');
  assert.equal(view.failure.blockerId, 2);
  assert.equal(s.attempt.tracks.length, 0, 'a failed landing does not publish the staged track');
  const rendered = scene(s);
  assert.equal(rendered.status, 'Timeline broken');
  assert.match(rendered.detail, /Replay 1 collided with the live avatar at 0\.00 s/);
  assert.deepEqual(rendered.avatars.map(({ id, role, x, y }) => [id, role, x, y]), [
    [1, 'replay', 512, 2048], [2, 'live', 512, 2048],
  ]);
});

test('I03 runs signed early rewinds with exact births, retirements, countdown and live control', () => {
  const s = makeSession(fixturePacks.earlyReplay);
  prepareEarlyRewind(s);
  advance(s, 'east', 40);
  advance(s, 'west', 40);
  advance(s, 'idle', 39);
  step(s, 'idle', true, 'rewound'); // activation -120; destination -720
  assert.equal(s.readView().tick, -720);
  assert.equal(scene(s).countdown, '12.00 s');
  assert.deepEqual(s.attempt.tracks.map(({ id, startTick, activation }) => [id, startTick, activation.tick]), [
    [1, 0, 360], [2, -240, -120],
  ]);
  assert.deepEqual(replay.replayInputs(s.attempt.tracks, -241).value.births.map(a => [a.id, a.position]), [
    [2, { x: 512, y: 2048 }],
  ]);
  assert.deepEqual(replay.replayInputs(s.attempt.tracks, -1).value.births.map(a => [a.id, a.position]), [
    [1, { x: 512, y: 1280 }],
  ]);
  assert.deepEqual(replay.replayInputs(s.attempt.tracks, -121).value.terminals.map(e => [e.id, e.tick]), [[2, -120]]);
  assert.deepEqual(replay.replayInputs(s.attempt.tracks, 359).value.terminals.map(e => [e.id, e.tick]), [[1, 360]]);

  // The live avatar controls during negative room time and clears the machine births.
  advance(s, 'north', 96);
  assert.equal(s.readView().tick, -624);
  assert.equal(s.readView().avatars.find(a => a.role === 'live').position.y, 2048 - 96 * 8);
  advance(s, 'east', 64);
  advance(s, 'idle', 319);
  assert.equal(s.readView().tick, -241);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  step(s);
  assert.equal(s.readView().tick, -240);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [2, 3]);
  assert.equal(scene(s).countdown, '4.00 s');

  advance(s, 'idle', 119); // to -121; replay 2 remains active
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [2, 3]);
  step(s); // -120: terminal replay action retires 2
  assert.equal(s.readView().tick, -120);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  assert.equal(scene(s).countdown, '2.00 s');
  advance(s, 'idle', 119); // -1
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  step(s); // zero: original room entry is replayed
  assert.equal(s.readView().tick, 0);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [1, 3]);
  assert.equal(scene(s).countdown, '');
  advance(s, 'idle', 359);
  assert.equal(s.readView().tick, 359);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [1, 3]);
  step(s); // +6 s: original track retires
  assert.equal(s.readView().tick, 360);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
});

test('I03 fails immediately when the live avatar occupies the −4 s replay birth pose', () => {
  const s = makeSession(fixturePacks.earlyReplay);
  prepareEarlyRewind(s);
  advance(s, 'east', 40);
  advance(s, 'west', 40);
  advance(s, 'idle', 39);
  step(s, 'idle', true, 'rewound');
  advance(s, 'idle', 479); // remain inside the machine until boundary −240
  assert.equal(s.readView().tick, -241);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [3]);
  step(s, 'idle', false, 'broken');
  const view = s.readView();
  assert.equal(view.tick, -240);
  assert.equal(view.failure.affectedRole, 'replay');
  assert.equal(view.failure.affectedId, 2);
  assert.equal(view.failure.blockerKind, 'avatar');
  assert.equal(view.failure.blockerId, 3);
  assert.deepEqual(view.failure.avatars.map(({ id, position }) => [id, position]), [
    [2, { x: 512, y: 2048 }], [3, { x: 512, y: 2048 }],
  ]);
  const rendered = scene(s);
  assert.match(rendered.detail, /Replay 2 collided with the live avatar at −4\.00 s/);
  assert.equal(rendered.countdown, ''); // frozen views hide the live countdown
});

function preparePlayedNegativeTime() {
  const s = makeSession(fixturePacks.entryOnPlate);
  const initial = s.readView();
  const preEntry = history.getAt(s.attempt.history, -1);
  assert.equal(preEntry.ok, true);
  assert.deepEqual(preEntry.value.heldPlateIds, []);
  assert.equal(preEntry.value.doors['door-upper'].open, false);
  assert.equal(preEntry.value.doors['door-upper'].deferred, false);
  assert.deepEqual(initial.snapshot.heldPlateIds, ['plate-upper']);
  assert.equal(initial.snapshot.doors['door-upper'].open, true);
  assert.deepEqual(scene(s).doors.find(d => d.id === 'door-upper').open, true);

  advance(s, 'south', 192);
  advance(s, 'west', 64);
  step(s, 'idle', true, 'rewound'); // T = 257 − 660 = −403
  assert.equal(s.readView().tick, -403);
  advance(s, 'east', 80); // clear the machine before the original replay arrives
  advance(s, 'idle', 323); // reach entry boundary zero
  assert.equal(s.attempt.tick, 0);
  advance(s, 'idle', 257); // original replay arrives and retires
  assert.equal(s.attempt.tick, 257);
  assert.deepEqual(s.readView().avatars.map(({ id }) => id), [2]);
  advance(s, 'west', 80); // return after the replay retires
  assert.equal(s.attempt.tick, 337);
  assert.equal(s.attempt.history.snapshots.has(-322), true);
  return s;
}

test('I08 restores an exact stored negative tick after initial empty prehistory and entry plate reconciliation', () => {
  const s = preparePlayedNegativeTime();
  const exactBefore = history.getAt(s.attempt.history, -322);
  assert.equal(exactBefore.ok, true);
  assert.equal(exactBefore.value.tick, -322);
  assert.deepEqual(exactBefore.value.heldPlateIds, []);
  assert.equal(exactBefore.value.doors['door-upper'].open, false);
  step(s, 'idle', true, 'rewound'); // 338 − 660 = exact played boundary −322
  assert.equal(s.readView().tick, -322);
  assert.deepEqual(s.readView().snapshot.heldPlateIds, []);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, false);
  assert.equal(scene(s).countdown, '5.37 s');
  assert.deepEqual(s.readView().avatars.map(({ id, role }) => [id, role]), [[2, 'replay'], [3, 'live']]);
  assert.deepEqual(s.readView().avatars.find(a => a.id === 2).position, { x: 1152, y: 2048 });
});

test('I08 diagnoses a missing interior negative snapshot without replacing the branch', () => {
  const s = preparePlayedNegativeTime();
  const h = s.attempt.history;
  const entriesBefore = [...h.snapshots.entries()];
  const trackCount = s.attempt.tracks.length;
  const builderLength = s.attempt.builder.motions.length;
  const liveId = s.attempt.liveId;
  const generationBeforeActivation = h.generation;
  h.snapshots.delete(-322); // deliberate interior corruption, not an authored room condition

  step(s, 'idle', true, 'diagnostic');
  assert.equal(s.readView().mode, 'diagnostic');
  assert.equal(s.readView().diagnostic.code, 'history-invalid');
  assert.equal(s.readView().diagnostic.tick, -322);
  assert.match(s.readView().diagnostic.message, /interior gap/);
  assert.equal(s.attempt.tick, 338, 'activation boundary is committed before rewind validation');
  assert.equal(s.attempt.liveId, liveId);
  assert.equal(s.attempt.tracks.length, trackCount);
  assert.equal(s.attempt.builder.motions.length, builderLength + 1);
  assert.equal(h.latest, 338);
  assert.equal(h.generation, generationBeforeActivation + 1);
  assert.equal(h.generation, 999);
  assert.equal(h.snapshots.has(-322), false);
  for (const [tick, snapshot] of entriesBefore) {
    if (tick === -322) continue;
    assert.strictEqual(h.snapshots.get(tick), snapshot, `history boundary ${tick} remains unmodified`);
  }
  assert.deepEqual(s.readView().avatars.map(({ id, role }) => [id, role]), [[2, 'live']]);
});
