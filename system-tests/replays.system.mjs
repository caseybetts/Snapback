import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../dist/js/session.js';
import { loadLevelPack } from '../scripts/baseline-fixtures.mjs';
import { levelAsset, fixturePacks } from '../scripts/baseline-fixtures.mjs';
import { buildScene } from '../dist/js/presentation.js';

const command = (direction = 'idle', actionPressed = false) => ({ direction, actionPressed });
const viewport = { width: 960, height: 640, pixelRatio: 1 };

function makeSession(asset, roomId) {
  const loaded = loadLevelPack(asset);
  assert.equal(loaded.ok, true, JSON.stringify(loaded.ok ? null : loaded.error));
  const result = createSession(loaded.value, loaded.value.rooms.find(room => room.id === roomId));
  assert.equal(result.ok, true, JSON.stringify(result.ok ? null : result.error));
  return result.value;
}

function run(s, direction, count, actionOnLast = false, onBoundary) {
  for (let i = 1; i <= count; i++) {
    const transition = s.step(command(direction, actionOnLast && i === count));
    const view = s.readView();
    onBoundary?.(view, transition);
    if (i < count) assert.equal(transition, 'none');
    else return transition;
  }
}

const byId = (view, id) => view.avatars.find(avatar => avatar.id === id);
const at = (view, id) => {
  const avatar = byId(view, id);
  assert.ok(avatar, `avatar ${id} should exist at tick ${view.tick}`);
  return { ...avatar.position };
};

test('S12 measures a twelve-unit cardinal step in every production room', () => {
  for (const id of levelAsset.order) {
    const s = makeSession(levelAsset, id);
    const before = s.readView().avatars[0].position;
    assert.equal(s.step(command('east')), 'none', id);
    const after = s.readView().avatars[0].position;
    assert.deepEqual(after, { x: before.x + 12, y: before.y }, id);
  }
});

test('S11 Service Tunnel restores a latched relay at positive room time and clears it on restart', () => {
  const s = makeSession(levelAsset, 'service-tunnel');
  for (const [direction, count] of [['east', 64], ['north', 64], ['east', 64], ['south', 128], ['west', 128]]) {
    assert.equal(run(s, direction, count), 'none');
  }
  assert.equal(s.readView().snapshot.doors['relay-door'].open, true);
  assert.equal(run(s, 'idle', 622, true), 'rewound');
  const restored = s.readView();
  assert.equal(restored.tick, 230);
  assert.deepEqual(restored.snapshot.latchedRelayIds, ['service-relay']);
  assert.equal(restored.snapshot.doors['relay-door'].open, true);
  const replayPose = at(restored, 1);
  assert.equal(s.step(command()), 'none');
  assert.deepEqual(at(s.readView(), 1), { x: replayPose.x, y: replayPose.y + 12 });
  assert.equal(s.restart(), 'restarted');
  assert.equal(s.readView().room.id, 'service-tunnel');
  assert.deepEqual(s.readView().snapshot.latchedRelayIds, []);
  assert.equal(s.readView().snapshot.doors['relay-door'].open, false);
});

test('S02 production double-lock: rewind from +16 to +6 restores door state and replay pose', () => {
  // This is the shipped production room asset and public session API. Browser/UI
  // rendering is covered separately; buildScene verifies the user-facing readouts.
  const s = makeSession(levelAsset, 'double-lock');
  const room = s.readView().room;
  assert.equal(room.machine.rewindTicks, 600);
  assert.equal(room.movement.speed, 12);
  assert.equal(buildScene(s.readView(), viewport).rewindDuration, '10 s');

  // Entry -> upper plate. Hold it through tick 360 so the historical door is open.
  assert.equal(run(s, 'north', 64), 'none');
  assert.equal(run(s, 'east', 43), 'none');
  assert.equal(run(s, 'idle', 253), 'none');
  assert.equal(s.readView().tick, 360);
  assert.deepEqual(s.readView().snapshot.heldPlateIds, ['plate-upper']);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, true);

  // Leave the plate, return to the machine, and reach the exact +16 activation.
  assert.equal(run(s, 'west', 43), 'none');
  assert.equal(run(s, 'south', 128), 'none');
  assert.equal(s.readView().tick, 531);
  assert.equal(s.readView().snapshot.doors['door-upper'].open, false);
  assert.equal(run(s, 'idle', 428), 'none');
  assert.equal(s.readView().tick, 959);
  const beforeActivation = buildScene(s.readView(), viewport);
  assert.equal(beforeActivation.rewindDuration, '10 s');
  assert.equal(Object.hasOwn(beforeActivation, 'rewindTarget'), false);
  assert.equal(beforeActivation.machineReady, true);
  assert.equal(run(s, 'idle', 1, true), 'rewound');

  const restored = s.readView();
  assert.equal(restored.tick, 360);
  assert.equal(restored.mode, 'playing');
  assert.equal(restored.snapshot.doors['door-upper'].open, true);
  assert.deepEqual(restored.snapshot.heldPlateIds, ['plate-upper']);
  assert.deepEqual(at(restored, 1), { x: 1028, y: 512 });
  assert.deepEqual(at(restored, 2), { x: 512, y: 2048 });
  assert.equal(buildScene(restored, viewport).replayCount, '1');

  // Arrival at the saved +6 pose must not be interpreted as an action press.
  assert.equal(s.step(command()), 'none');
  assert.equal(s.readView().tick, 361);
  assert.equal(byId(s.readView(), 2).role, 'live');
  assert.deepEqual(at(s.readView(), 2), { x: 512, y: 2048 });
});

test('S03/S04 pre-entry trips preserve exact births, paths, retirements, and live-only control', () => {
  // earlyReplay is an authored test fixture derived from crossing with a 10 s
  // duration; it exercises negative room time and is not the browser room asset.
  const s = makeSession(fixturePacks.earlyReplay, 'crossing');
  const originalPath = new Map([[0, { ...s.readView().avatars[0].position }]]);
  assert.equal(run(s, 'south', 96, false, view => originalPath.set(view.tick, at(view, 1))), 'none');
  assert.equal(run(s, 'idle', 263, false, view => originalPath.set(view.tick, at(view, 1))), 'none');
  // Tick 359 -> 360 is the activation interval and rewinds immediately.
  assert.deepEqual(at(s.readView(), 1), { x: 512, y: 2048 });
  originalPath.set(360, { x: 512, y: 2048 });
  assert.equal(s.step(command('idle', true)), 'rewound');
  assert.equal(s.readView().tick, -240);
  assert.deepEqual(at(s.readView(), 2), { x: 512, y: 2048 });
  const firstTripScene = buildScene(s.readView(), viewport);
  assert.equal(firstTripScene.countdown, '4.00 s');
  assert.equal(firstTripScene.rewindDuration, '10 s');

  const secondPath = new Map([[-240, { ...s.readView().avatars[0].position }]]);
  assert.equal(run(s, 'east', 40, false, view => secondPath.set(view.tick, at(view, 2))), 'none');
  assert.equal(run(s, 'west', 40, false, view => secondPath.set(view.tick, at(view, 2))), 'none');
  assert.equal(run(s, 'idle', 39, false, view => secondPath.set(view.tick, at(view, 2))), 'none');
  assert.equal(s.readView().tick, -121);
  secondPath.set(-120, { x: 512, y: 2048 });
  assert.equal(s.step(command('idle', true)), 'rewound');
  assert.equal(s.readView().tick, -720);
  assert.deepEqual(s.readView().avatars.map(({ id, role }) => [id, role]), [[3, 'live']]);
  const waitingScene = buildScene(s.readView(), viewport);
  assert.equal(waitingScene.countdown, '12.00 s');
  assert.equal(waitingScene.rewindDuration, '10 s');

  // Move the newest version off the machine and clear both recorded routes.
  // Older tracks remain constraints: every published boundary is compared with
  // its independently observed path from the trip when that version was live.
  let transitions = [];
  const observe = (view, transition) => {
    transitions.push(transition);
    const replay1 = byId(view, 1);
    const replay2 = byId(view, 2);
    if (view.tick >= 0 && view.tick < 360) {
      assert.ok(replay1, `original version should be active at ${view.tick}`);
      assert.deepEqual(replay1.position, originalPath.get(view.tick), `original path at ${view.tick}`);
    } else assert.equal(!!replay1, false, `original version presence at ${view.tick}`);
    if (view.tick >= -240 && view.tick < -120) {
      assert.ok(replay2, `second version should be active at ${view.tick}`);
      assert.deepEqual(replay2.position, secondPath.get(view.tick), `second path at ${view.tick}`);
    } else assert.equal(!!replay2, false, `second version presence at ${view.tick}`);
  };
  assert.equal(run(s, 'north', 40, false, observe), 'none');
  assert.equal(run(s, 'east', 40, false, observe), 'none');

  // Walk from -640 through the exact replay birth/retirement boundaries. The
  // action at either replay's retirement boundary cannot rewind: the newest
  // live avatar is away from the machine and the replay has no control.
  for (let i = 0; i < 1000; i++) {
    const view = s.readView();
    const action = view.tick === -121 || view.tick === 359;
    const transition = s.step(command('idle', action));
    assert.equal(transition, 'none', `unexpected transition at ${view.tick} -> ${s.readView().tick}`);
    observe(s.readView(), transition);
  }
  assert.equal(s.readView().tick, 360);
  assert.deepEqual(s.readView().avatars.map(({ id, role }) => [id, role]), [[3, 'live']]);
  assert.deepEqual(at(s.readView(), 3), { x: 832, y: 1728 });
  assert.ok(transitions.every(transition => transition === 'none'));
});
