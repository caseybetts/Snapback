import { resolvePaint } from "./paint.js";
import type {
  Activation, AvatarMotion, AvatarPose, CellLocation, CellVersion, Diagnostic, Fraction, LandingResult, ObjectId,
  PlayerCommand, ReplayStep, ItemEvent, Result, RoomDefinition, RoomSnapshot, Solid, StepResult, Tick, TimelineBreak,
} from "./types.js";
import {
  avatarFootprint, compareFractions, firstPairConflict, firstSolidPenetration,
  firstForbiddenPassagePenetration, resolveLiveMotion, sampleMotion, stationary, validMotion,
  firstUnsupportedTime, firstInvalidRide, platformAtPose, resolvePlatformMotion, ONE_FRACTION, ZERO_FRACTION,
} from "./geometry.js";
import { interpolatePlatform, platformTickMotions, stationaryPlatformMotions, type PlatformTickMotion } from "./platforms.js";
import { liveAtExit, resolvePuzzleBoundary, shutterPhase, validTerminal } from "./puzzles.js";
import { applyItemEvent, cellDefinition, cellRect, heldItemId, selectInteraction } from "./interactions.js";

type StepInput = {
  room: RoomDefinition;
  snapshot: RoomSnapshot;
  avatars: readonly AvatarPose[];
  liveCommand: PlayerCommand;
  replay: ReplayStep;
};

type LandingInput = {
  room: RoomDefinition;
  restored: RoomSnapshot;
  roster: readonly AvatarPose[];
  live: AvatarPose;
  tick: Tick;
};

function diagnostic(room: RoomDefinition, tick: Tick, code: string, message: string, avatarId?: number) {
  return { kind: "diagnostic" as const, diagnostic: { code, message, tick, roomId: room.id, avatarId } };
}

function effectiveSolids(room: RoomDefinition, snapshot: RoomSnapshot): readonly Solid[] {
  const closedDoors = room.doors.filter(door => !(snapshot.doors[door.id]?.open ?? door.initialOpen));
  const collapsed = room.bridges.filter(bridge => snapshot.bridges?.[bridge.id]?.collapsed)
    .map(bridge => ({ ...bridge, kind: "bridge" as const }));
  const closedShutters = room.shutters.filter(shutter => !(snapshot.shutters?.[shutter.id]?.open ??
    (shutterPhase(snapshot.tick, shutter) < shutter.openTicks)))
    .map(shutter => ({ ...shutter, kind: "shutter" as const }));
  return [...room.walls, ...closedDoors.map(door => ({ id: door.id, kind: "door" as const, rect: door.rect })), ...collapsed, ...closedShutters];
}

function resolveOccupancy(
  room: RoomDefinition, prior: RoomSnapshot, avatars: readonly AvatarPose[], tick: Tick,
): RoomSnapshot {
  return resolvePuzzleBoundary(room, prior, avatars, tick);
}

interface Conflict {
  fraction: Fraction;
  affected: AvatarMotion;
  blockerKind: TimelineBreak["blockerKind"];
  blockerId: TimelineBreak["blockerId"];
}

function compareConflicts(a: Conflict, b: Conflict): number {
  const time = compareFractions(a.fraction, b.fraction);
  if (time !== 0) return time;
  if (a.affected.id !== b.affected.id) return a.affected.id - b.affected.id;
  if (a.blockerKind !== b.blockerKind) return a.blockerKind < b.blockerKind ? -1 : 1;
  if (typeof a.blockerId === "number" && typeof b.blockerId === "number") return a.blockerId - b.blockerId;
  return a.blockerId < b.blockerId ? -1 : a.blockerId > b.blockerId ? 1 : 0;
}

function firstConflict(
  room: RoomDefinition, solids: readonly Solid[], motions: readonly AvatarMotion[], snapshot: RoomSnapshot,
  platforms: readonly PlatformTickMotion[],
): Conflict | null {
  let earliest: Conflict | null = null;
  const consider = (hit: Conflict) => {
    if (!earliest || compareConflicts(hit, earliest) < 0) earliest = hit;
  };
  for (const motion of motions) {
    const footprint = avatarFootprint({ ...motion, position: motion.path.from }, room);
    for (const solid of solids) {
      const fraction = firstSolidPenetration(motion.path, footprint, solid.rect);
      if (!fraction) continue;
      consider({ fraction, affected: motion, blockerKind: solid.kind, blockerId: solid.id });
    }
    const holding = heldItemId(snapshot.cells, motion.id) !== undefined;
    for (const passage of room.passages) {
      const fraction = passage.emptyHands && holding
        ? firstSolidPenetration(motion.path, footprint, passage.rect)
        : firstForbiddenPassagePenetration(motion.path, footprint, passage.rect, passage.allowedDirection);
      if (!fraction) continue;
      consider({ fraction, affected: motion, blockerKind: "passage", blockerId: passage.id });
    }
    const fall = firstUnsupportedTime(room, motion.path, platforms);
    if (fall) consider({ fraction: fall.fraction, affected: motion, blockerKind: "pit", blockerId: fall.pit.id });
    if (motion.role === "replay") {
      const ride = firstInvalidRide(room, motion.path, platforms);
      if (ride) consider({ fraction: ride.fraction, affected: motion, blockerKind: "platform", blockerId: ride.platformId });
    }
  }

  const pair = firstPairConflict(room, motions);
  if (pair) {
    const [affected, blocker] = pair.first.role === "replay" ? [pair.first, pair.second] : [pair.second, pair.first];
    consider({ fraction: pair.fraction, affected, blockerKind: "avatar", blockerId: blocker.id });
  }
  return earliest;
}

function snapshotAtImpact(snapshot: RoomSnapshot, platforms: readonly PlatformTickMotion[], fraction: Fraction): RoomSnapshot {
  if (!platforms.length) return snapshot;
  return { ...snapshot, platforms: Object.freeze(Object.fromEntries(platforms.map(deck => {
    const position = Object.freeze(interpolatePlatform(deck, fraction));
    const remaining = Math.abs(deck.to.x - position.x) + Math.abs(deck.to.y - position.y);
    return [deck.id, Object.freeze({ progress: deck.progress - deck.direction * remaining, direction: deck.direction, position })];
  }))) };
}

function fixedPlatforms(platforms: readonly PlatformTickMotion[], fraction: Fraction): readonly PlatformTickMotion[] {
  return platforms.map(deck => {
    const position = interpolatePlatform(deck, fraction);
    return { ...deck, from: position, to: position, start: ZERO_FRACTION, end: ZERO_FRACTION };
  });
}

function rideContacts(room: RoomDefinition, avatars: readonly AvatarPose[], platforms: readonly PlatformTickMotion[], time: Fraction) {
  const contacts: Record<number, ObjectId> = Object.create(null);
  for (const avatar of avatars) {
    const platform = platformAtPose(room, avatar.position, platforms, time);
    if (platform !== undefined) contacts[avatar.id] = platform;
  }
  return Object.freeze(contacts);
}

function breakScene(conflict: Conflict, snapshot: RoomSnapshot, motions: readonly AvatarMotion[], platforms: readonly PlatformTickMotion[]): TimelineBreak {
  const { fraction, affected, blockerId, blockerKind } = conflict;
  const avatars = motions.map(({ id, role, path }) => {
    const { x, y } = sampleMotion(path, fraction);
    return { id, role, position: { x: Number(x.n) / Number(x.d), y: Number(y.n) / Number(y.d) } };
  });
  return { tick: snapshot.tick, snapshot: snapshotAtImpact(snapshot, platforms, fraction), fraction, affectedId: affected.id, affectedRole: affected.role,
    blockerKind, blockerId, avatars };
}

function stationaryMotion(avatar: AvatarPose): AvatarMotion {
  return { id: avatar.id, role: avatar.role, path: stationary(avatar.position.x, avatar.position.y) };
}

function validPose(avatar: AvatarPose): boolean {
  return [avatar.id, avatar.position.x, avatar.position.y].every(Number.isSafeInteger);
}

function validateReplay(input: StepInput): Result<AvatarPose, Diagnostic> {
  const { avatars, room, snapshot, replay } = input;
  const issue = (message: string, avatarId?: number): Result<AvatarPose> => ({
    ok: false, error: { code: "invalid-roster", message, roomId: room.id, tick: snapshot.tick, avatarId },
  });
  const live = avatars.filter(avatar => avatar.role === "live");
  const byId = new Map(avatars.map(avatar => [avatar.id, avatar]));
  if (live.length !== 1 || byId.size !== avatars.length || avatars.some(avatar => !validPose(avatar))) {
    return issue("A step requires one live avatar and distinct, valid avatar positions.");
  }
  const paths = new Set<number>();
  for (const motion of replay.motions) {
    const current = byId.get(motion.id);
    if (paths.has(motion.id) || motion.role !== "replay" || current?.role !== "replay" ||
      !validMotion(motion.path) || current.position.x !== motion.path.from.x || current.position.y !== motion.path.from.y) {
      return issue("Replay motion must join its previous pose and have valid cardinal timing.", motion.id);
    }
    paths.add(motion.id);
  }
  if (paths.size !== avatars.length - 1) return issue("Every active replay needs a motion for this step.");

  for (const birth of replay.births) {
    if (birth.role !== "replay" || byId.has(birth.id) || !validPose(birth)) {
      return issue("A replay arrival needs an unused ID and a valid position.", birth.id);
    }
    byId.set(birth.id, birth);
  }
  return { ok: true, value: live[0] };
}

export function simulateStep(input: StepInput): StepResult {
  const { room, snapshot, liveCommand, replay } = input;
  if (!Number.isSafeInteger(snapshot.tick) || !Number.isSafeInteger(snapshot.tick + 1)) {
    return diagnostic(room, snapshot.tick, "invalid-tick", "The room boundary is outside the safe integer range.");
  }

  const checked = validateReplay(input);
  if (!checked.ok) return { kind: "diagnostic", diagnostic: checked.error };
  const live = checked.value;
  const solids = effectiveSolids(room, snapshot);
  const platforms = platformTickMotions(room, snapshot);
  const walking = resolveLiveMotion(room, live, liveCommand.direction, solids, heldItemId(snapshot.cells, live.id) !== undefined);
  const path = resolvePlatformMotion(room, walking, platforms, snapshot.rideContacts?.[live.id]);
  const motions: readonly AvatarMotion[] = [{ id: live.id, role: "live", path }, ...replay.motions];

  const conflict = firstConflict(room, solids, motions, snapshot, platforms);
  if (conflict) return { kind: "break", failure: breakScene(conflict, snapshot, motions, platforms) };
  return resolveBoundary(input, motions, solids, platforms);
}

// Resolve retirements and arrivals before applying item events and transitions.
export function resolveBoundary(input: StepInput, motions: readonly AvatarMotion[], solids: readonly Solid[],
  platforms = platformTickMotions(input.room, input.snapshot)): StepResult {
  const { room, replay, snapshot, liveCommand } = input;
  const tick = snapshot.tick + 1;
  const ending = new Map(motions.map(({ id, role, path }) => [id, { id, role, position: path.to }]));
  let cells: Readonly<Record<ObjectId, CellLocation>> = snapshot.cells ?? Object.freeze(Object.create(null));
  let versions: Readonly<Record<ObjectId, CellVersion>> | undefined = snapshot.cellVersions;
  const itemFailure = (actor: AvatarPose, blockerKind: "item" | "socket" | "portal", blockerId: ObjectId,
    reason: string, targetRect: TimelineBreak["targetRect"], avatars: readonly AvatarPose[]): StepResult => ({
    kind: "break", failure: { tick, fraction: { n: 0n, d: 1n }, affectedId: actor.id, affectedRole: actor.role,
      blockerKind, blockerId, targetRect, reason,
      snapshot: Object.freeze({ ...snapshotAtImpact(snapshot, platforms, ONE_FRACTION), tick }), avatars: Object.freeze(avatars) },
  });
  for (const event of replay.terminals) {
    const avatar = ending.get(event.id);
    if (!avatar || event.tick !== tick || !validTerminal(room, event, avatar)) {
      return diagnostic(room, tick, "invalid-terminal", "The replay's terminal event must match its final machine pose.", event.id);
    }
    const held = heldItemId(cells, event.id);
    if (held !== event.itemId) return itemFailure(avatar, "item", event.itemId ?? held!,
      event.itemId ? "The replay must bring its recorded cell to the machine." : "The replay reached the machine carrying an unexpected cell.",
      room.machine.rect, motions.map(({ id, role, path }) => ({ id, role, position: path.to })));
    if (held !== undefined) {
      const remaining = { ...cells };
      delete remaining[held];
      cells = Object.freeze(remaining);
    }
    ending.delete(event.id);
  }

  const nextAvatars = [...ending.values(), ...replay.births].sort((a, b) => a.id - b.id);
  if (replay.births.length) {
    const placements = nextAvatars.map(stationaryMotion);
    const stopped = fixedPlatforms(platforms, ONE_FRACTION);
    const conflict = firstConflict(room, solids, placements, snapshot, stopped);
    if (conflict) return { kind: "break", failure: breakScene(conflict, { ...snapshot, tick }, placements, stopped) };
  }

  const live = nextAvatars.find(avatar => avatar.role === "live");
  if (!live) return diagnostic(room, tick, "invalid-roster", "The boundary is missing its live avatar.");
  for (const { avatarId, version } of replay.birthItems ?? []) {
    if (!replay.births.some(avatar => avatar.id === avatarId) || Object.hasOwn(cells, version.id) ||
      Object.hasOwn(versions ?? {}, version.id) || !room.cells.some(cell => cell.id === version.baseId) ||
      heldItemId(cells, avatarId) !== undefined)
      return diagnostic(room, tick, "invalid-item-birth", "A replay arrived with an invalid cell version.", avatarId);
    versions = Object.freeze({ ...versions, [version.id]: version });
    cells = Object.freeze({ ...cells, [version.id]: Object.freeze({ kind: "carried", avatarId } as const) });
  }
  const actions = [...(replay.itemActions ?? [])].sort((a, b) => a.actorId - b.actorId);
  const acted = new Set<number>();
  for (const action of actions) {
    if (acted.has(action.actorId)) return diagnostic(room, tick, "invalid-item-action", "A replay has duplicate item actions on one boundary.", action.actorId);
    acted.add(action.actorId);
    const actor = ending.get(action.actorId);
    if (actor?.role !== "replay" || action.tick !== tick)
      return diagnostic(room, tick, "invalid-item-action", "Replay item action names an invalid actor or tick.", action.actorId);
    if (action.kind === "install" && !room.sockets.some(socket => socket.id === action.socketId))
      return diagnostic(room, tick, "invalid-item-action", "Replay item action names an undefined socket.", action.actorId);
    const changed = applyItemEvent(room, cells, actor, action, versions);
    if (!changed) {
      const socket = action.kind === "install" ? room.sockets.find(item => item.id === action.socketId) : undefined;
      const portal = action.kind === "portal" ? room.portals?.find(item => item.id === action.portalId) : undefined;
      const location = cells[action.itemId];
      const targetRect = socket?.rect ?? (portal ? cellRect(portal.output, room.coordinateScale) : undefined) ?? cellRect(action.kind === "pickup" && location?.kind === "ground"
        ? location.position : action.contact, room.coordinateScale);
      const blockerKind = action.kind === "install" ? "socket" : action.kind === "portal" ? "portal" : "item";
      const reason = {
        pickup: "The recorded pickup needs the same cell within reach and free hands.",
        drop: "The recorded drop needs the same held cell and a clear floor spot.",
        install: "The recorded installation needs the same held cell and an empty socket within reach.",
        portal: "The recorded transfer needs the same held cell, portal input and clear output.",
      }[action.kind];
      const blockerId = action.kind === "install" ? action.socketId : action.kind === "portal" ? action.portalId : action.itemId;
      return itemFailure(actor, blockerKind, blockerId, reason, targetRect, nextAvatars);
    }
    cells = changed;
  }
  const exitsNow = liveAtExit(room, live);
  const liveChoice = liveCommand.actionPressed && !exitsNow ? selectInteraction(room, cells, live, versions) : undefined;
  let liveItemEvent: ItemEvent | undefined;
  let activation: Activation | null = null;
  if (liveChoice?.kind === "rewind") activation = { tick, position: live.position,
    ...(liveChoice.itemId !== undefined ? { itemId: liveChoice.itemId } : {}) };
  else if (liveChoice?.kind === "pickup" || liveChoice?.kind === "drop" || liveChoice?.kind === "install" || liveChoice?.kind === "portal") {
    const event: ItemEvent = { ...liveChoice, tick };
    const changed = applyItemEvent(room, cells, live, event, versions);
    if (!changed) return diagnostic(room, tick, "live-item-action", "The selected live item action was rejected.", live.id);
    liveItemEvent = event;
    cells = changed;
  }
  const painted = { ...snapshot, cells, cellVersions: versions,
    ...(platforms.length ? { rideContacts: rideContacts(room, nextAvatars, platforms, ONE_FRACTION) } : {}),
    ...resolvePaint(room, snapshot, nextAvatars, motions) };
  const nextSnapshot = resolveOccupancy(room, painted, nextAvatars, tick);
  return {
    kind: "success", nextSnapshot, motions, nextAvatars,
    liveExit: exitsNow,
    liveActivation: activation,
    ...(liveItemEvent ? { liveItemEvent } : {}),
    ...(liveChoice?.kind === "hold" || liveChoice?.kind === "none" ? { interactionNotice: liveChoice.reason } :
      liveChoice?.kind === "portal" ? { interactionNotice: "Cell delivered to the portal output." } : {}),
  };
}

export function validateLanding({ room, restored, roster, live, tick }: LandingInput): LandingResult {
  if (!Number.isSafeInteger(tick) || restored.tick !== tick) {
    return diagnostic(room, tick, "invalid-landing-tick", "The restored snapshot must match the rewind destination.");
  }
  const avatars = [...roster, live].sort((a, b) => a.id - b.id);
  if (live.role !== "live" || roster.some(avatar => avatar.role !== "replay") ||
    avatars.some(avatar => !validPose(avatar)) || new Set(avatars.map(avatar => avatar.id)).size !== avatars.length) {
    return diagnostic(room, tick, "invalid-landing-roster", "A rewind requires one live avatar and unique replay IDs.");
  }

  const placement = avatars.map(stationaryMotion);
  const platforms = stationaryPlatformMotions(room, restored);
  const conflict = firstConflict(room, effectiveSolids(room, restored), placement, restored, platforms);
  if (conflict) return { kind: "break", failure: breakScene(conflict, restored, placement, platforms) };
  const landing = platforms.length ? { ...restored, rideContacts: rideContacts(room, avatars, platforms, ZERO_FRACTION) } : restored;
  return { kind: "success", snapshot: resolveOccupancy(room, landing, avatars, tick), roster: avatars };
}
