import assert from "node:assert/strict";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { applyItemEvent, selectInteraction } from "../dist/js/interactions.js";
import { createSession } from "../dist/js/session.js";
import { firstInvalidRide, firstUnsupportedTime, resolvePlatformMotion, stationary } from "../dist/js/geometry.js";
import { platformTickMotions, stationaryPlatformMotions } from "../dist/js/platforms.js";
import { emptySnapshot } from "../dist/js/puzzles.js";
import { levelAsset } from "../dist/js/rooms.js";

const asset = {
  id: "rewind-cell", title: "Cell rewind fixture", hint: "Rewind with a cell.",
  bounds: { left: 0, top: 0, right: 2400, bottom: 1000 }, entry: { x: 200, y: 300 },
  machine: { id: "machine", rect: { left: 470, top: 250, right: 570, bottom: 350 },
    activationCenter: { x: 520, y: 300 }, rewindSeconds: 2 },
  exit: { id: "exit", rect: { left: 2000, top: 400, right: 2100, bottom: 500 } },
  walls: [], doors: [], plates: [], movement: { speed: 20, halfWidth: 30, halfHeight: 30, pairInset: 5 },
  cells: [{ id: "cell", type: "amber", initialPosition: { x: 250, y: 300 } }],
};
const pose = (id, x, y) => ({ id, role: "live", position: { x, y } });
const step = (session, direction = "idle", actionPressed = false) => session.step({ direction, actionPressed });
function stepMany(session, direction, count) {
  for (let i = 0; i < count; i++) assert.equal(step(session, direction), "none", JSON.stringify({
    tick: session.readView().tick, detail: session.readView().diagnostic?.message ?? session.readView().failure?.reason,
  }));
}
function packFor(room) {
  const loaded = loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.error));
  return loaded.value;
}

test("U04/U05/U06 R55 rewinding twice restores each item birth and retires only the departing version", () => {
  const session = createSession(packFor(asset)).value;
  assert.equal(step(session, "idle", true), "none");
  stepMany(session, "east", 16);
  assert.equal(step(session, "idle", true), "rewound");
  assert.equal(session.readView().tick, -102);
  const first = session.readView().snapshot;
  const original = first.cells.cell;
  const firstVersion = Object.keys(first.cellVersions)[0];
  assert.equal(original.kind, "ground");
  assert.deepEqual(first.cells[firstVersion], { kind: "carried", avatarId: 2 });
  assert.equal(first.cellVersions[firstVersion].sourceId, "cell");

  assert.equal(step(session, "idle", true), "rewound");
  assert.equal(session.readView().tick, -221);
  const secondVersion = Object.keys(session.readView().snapshot.cellVersions)[0];
  assert.notEqual(firstVersion, secondVersion);
  assert.equal(session.readView().snapshot.cellVersions[secondVersion].sourceId, firstVersion);
  stepMany(session, "north", 10);
  stepMany(session, "idle", -102 - session.readView().tick);
  assert.deepEqual(session.readView().snapshot.cells[firstVersion], { kind: "carried", avatarId: 2 });
  assert.equal(step(session), "none");
  assert.equal(session.readView().snapshot.cells[firstVersion], undefined, "departing replay takes its own item");
  stepMany(session, "idle", 18 - session.readView().tick);
  assert.deepEqual(session.readView().snapshot.cells, { [secondVersion]: { kind: "carried", avatarId: 3 } });
  assert.equal(session.restart(), "restarted");
  assert.deepEqual(Object.keys(session.readView().snapshot.cells), ["cell"]);
  assert.equal(session.readView().snapshot.cellVersions, undefined);
});

test("U09.4 R56 a portal sends the exact held version and rejects blocked or incompatible output", () => {
  const room = packFor(levelAsset.rooms["object-time-machine"]).rooms[0];
  assert.equal(room.objectBooth, undefined);
  const portal = room.portals[0];
  const actor = pose(4, (portal.rect.left + portal.rect.right) / 2, (portal.rect.top + portal.rect.bottom) / 2);
  const itemId = "@rewind/4";
  const versions = { [itemId]: { id: itemId, baseId: "amber-cell", sourceId: "amber-cell" } };
  const cells = { [itemId]: { kind: "carried", avatarId: 4 } };
  const action = selectInteraction(room, cells, actor, versions);
  assert.equal(action.kind, "portal");
  assert.equal(action.itemId, itemId);
  assert.deepEqual(applyItemEvent(room, cells, actor, { ...action, tick: 15 }, versions),
    { [itemId]: { kind: "ground", position: portal.output } });
  const blocked = { ...cells, "amber-cell": { kind: "ground", position: portal.output } };
  assert.match(selectInteraction(room, blocked, actor, versions).reason, /occupied/);
  assert.equal(applyItemEvent(room, blocked, actor, { ...action, tick: 15 }, versions), null);
  assert.equal(selectInteraction({ ...room, portals: [{ ...portal, accepts: "blue" }] }, cells, actor, versions).kind, "hold");
  assert.equal(selectInteraction(room, {}, actor, versions).kind, "none");
});

test("U07/U08 R53–R54 pit checks sweep diagonals and apply the exact scaled shore allowance", () => {
  const room = packFor(levelAsset.rooms["pit-crossing"]).rooms[0];
  const pit = room.pits[0], deck = room.platforms[0], scale = room.coordinateScale;
  const end = { n: 1n, d: 1n };
  const crossing = { from: { x: pit.rect.left - 80 * scale, y: 200 * scale },
    to: { x: pit.rect.right + 80 * scale, y: 300 * scale }, stopFraction: end };
  const initial = emptySnapshot(room, 0);
  const fall = firstUnsupportedTime(room, crossing, stationaryPlatformMotions(room, initial));
  assert.equal(fall.pit.id, pit.id);
  assert.ok(fall.fraction.n > 0n && fall.fraction.n < fall.fraction.d, "the foot enters the pit inside the interval");
  const y = (deck.rect.top + deck.rect.bottom) / 2;
  const dock = gap => stationaryPlatformMotions(room, { ...initial, platforms: { [deck.id]: {
    progress: 0, direction: 1, position: { x: pit.rect.left + gap * scale, y: deck.rect.top },
  } } });
  const feet = stationary(pit.rect.left + 16 * scale, y);
  assert.equal(firstUnsupportedTime(room, feet, dock(32)), null);
  assert.equal(firstUnsupportedTime(room, feet, dock(33)).pit.id, pit.id);
});

test("U05/U08 R54 plate start, stationary prehistory and partial terminal tick preserve exact carry", () => {
  const room = packFor(levelAsset.rooms["plate-powered-pit"]).rooms[0];
  const deck = room.platforms[0];
  const start = emptySnapshot(room, 0);
  const at = (progress, tick, heldPlateIds) => ({ ...start, tick, heldPlateIds, platforms: { [deck.id]: {
    progress, direction: 1, position: { x: deck.rect.left + progress, y: deck.rect.top },
  } } });
  assert.equal(platformTickMotions(room, at(0, -1, [deck.plateId]))[0].end.n, 0n);
  assert.equal(platformTickMotions(room, start)[0].end.n, 0n);
  const phase = platformTickMotions(room, at(deck.end.x - deck.speed / 2, 4, [deck.plateId]));
  assert.equal(phase[0].end.n * 2n, phase[0].end.d, "the deck stops halfway through the tick");
  const actor = stationary(phase[0].from.x + room.movement.halfWidth * 2, phase[0].from.y + room.movement.halfHeight * 2);
  const path = resolvePlatformMotion(room, actor, phase, deck.id);
  assert.equal(path.to.x - path.from.x, deck.speed / 2);
  assert.equal(path.rides.length, 2, "the rider stays attached after the deck stops");
  assert.equal(firstInvalidRide(room, path, phase), null);
  const stopped = phase.map(deckMotion => ({ ...deckMotion, end: { n: 0n, d: 1n }, to: deckMotion.from }));
  assert.equal(firstInvalidRide(room, path, stopped).platformId, deck.id);
});

test("U08 R54 boarding and dismount apply the deck displacement only while in contact", () => {
  const room = packFor(levelAsset.rooms["pit-crossing"]).rooms[0];
  const deck = room.platforms[0], scale = room.coordinateScale;
  const base = emptySnapshot(room, 8);
  const deckAt = (progress, direction) => platformTickMotions(room, { ...base, platforms: { [deck.id]: {
    progress, direction, position: { x: deck.rect.left + progress, y: deck.rect.top },
  } } });
  const from = { x: deck.rect.left + 6 * scale, y: (deck.rect.top + deck.rect.bottom) / 2 };
  const walk = at => ({ from: at, to: { x: at.x + 18 * scale, y: at.y }, stopFraction: { n: 1n, d: 1n } });
  const approaching = deckAt(deck.speed, -1);
  const boarded = resolvePlatformMotion(room, walk(from), approaching);
  assert.equal(boarded.rides.length, 1);
  assert.equal(boarded.rides[0].start.n * 5n, boarded.rides[0].start.d);
  assert.equal(firstInvalidRide(room, boarded, approaching), null);
  assert.ok(boarded.to.x > from.x && boarded.to.x < walk(from).to.x);
  const reversing = deckAt(deck.end.x, 1);
  const front = { ...from, x: deck.rect.right + deck.end.x - 9 * scale };
  const off = resolvePlatformMotion(room, walk(front), reversing, deck.id);
  assert.equal(off.rides[0].end.n * 2n, off.rides[0].end.d);
  assert.equal(off.to.x - front.x, 12 * scale);
  assert.equal(firstUnsupportedTime(room, off, reversing), null);
  assert.equal(firstInvalidRide(room, off, reversing), null);
});
