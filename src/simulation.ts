import { resolvePaint } from "./paint.js";
import type {
  Activation, AvatarMotion, AvatarPose, CellLocation, Diagnostic, Fraction, LandingResult, ObjectId, ObjectTransfer,
  PlayerCommand, ReplayStep, ItemEvent, Result, RoomDefinition, RoomSnapshot, Solid, StepResult, Tick, TimelineBreak,
} from "./types.js";
import {
  avatarFootprint, compareFractions, firstPairConflict, firstSolidPenetration,
  firstForbiddenPassagePenetration, resolveLiveMotion, sampleMotion, stationary, validMotion,
} from "./geometry.js";
import { liveAtExit, resolvePuzzleBoundary, shutterPhase, validTerminal } from "./puzzles.js";
import { applyItemEvent, cellRect, objectBoothInReach, selectInteraction } from "./interactions.js";
import { applyObjectArrival } from "./object-transfer.js";

type StepInput = {
  room: RoomDefinition;
  snapshot: RoomSnapshot;
  avatars: readonly AvatarPose[];
  liveCommand: PlayerCommand;
  replay: ReplayStep;
  transfer?: ObjectTransfer;
  sendIssue?: (itemId: ObjectId, senderId: number, sendTick: Tick) => string | undefined;
};

type LandingInput = {
  room: RoomDefinition;
  restored: RoomSnapshot;
  roster: readonly AvatarPose[];
  live: AvatarPose;
  tick: Tick;
  transfer?: ObjectTransfer;
};

function arrivalAt(
  room: RoomDefinition, transfer: ObjectTransfer | undefined, snapshot: RoomSnapshot, tick: Tick, avatars: readonly AvatarPose[],
): { kind: "success"; snapshot: RoomSnapshot } | Extract<LandingResult, { kind: "break" }> {
  if (transfer?.phase !== "armed" || transfer.arrivalTick !== tick || snapshot.objectArrivalApplied)
    return { kind: "success", snapshot };
  const arrival = applyObjectArrival(room, transfer, tick, snapshot.cells, avatars);
  if (arrival.ok) return { kind: "success", snapshot: { ...snapshot, cells: arrival.cells, objectArrivalApplied: true } };
  return { kind: "break", failure: { tick, fraction: { n: 0n, d: 1n }, snapshot: { ...snapshot, tick }, avatars,
    affectedId: transfer.senderId, affectedRole: "replay", blockerKind: "item", blockerId: arrival.blockerId,
    targetRect: cellRect(transfer.output, room.coordinateScale), reason: arrival.reason } };
}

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
  room: RoomDefinition, solids: readonly Solid[], motions: readonly AvatarMotion[],
): Conflict | null {
  let earliest: Conflict | null = null;
  for (const motion of motions) {
    const footprint = avatarFootprint({ ...motion, position: motion.path.from }, room);
    for (const solid of solids) {
      const fraction = firstSolidPenetration(motion.path, footprint, solid.rect);
      if (!fraction) continue;
      const hit: Conflict = { fraction, affected: motion, blockerKind: solid.kind, blockerId: solid.id };
      if (!earliest || compareConflicts(hit, earliest) < 0) earliest = hit;
    }
    for (const passage of room.passages) {
      const fraction = firstForbiddenPassagePenetration(motion.path, footprint, passage.rect, passage.allowedDirection);
      if (!fraction) continue;
      const hit: Conflict = { fraction, affected: motion, blockerKind: "passage", blockerId: passage.id };
      if (!earliest || compareConflicts(hit, earliest) < 0) earliest = hit;
    }
  }

  const pair = firstPairConflict(room, motions);
  if (pair) {
    const [affected, blocker] = pair.first.role === "replay" ? [pair.first, pair.second] : [pair.second, pair.first];
    const hit: Conflict = { fraction: pair.fraction, affected, blockerKind: "avatar", blockerId: blocker.id };
    if (!earliest || compareConflicts(hit, earliest) < 0) earliest = hit;
  }
  return earliest;
}

function breakScene(conflict: Conflict, snapshot: RoomSnapshot, motions: readonly AvatarMotion[]): TimelineBreak {
  const { fraction, affected, blockerId, blockerKind } = conflict;
  const avatars = motions.map(({ id, role, path }) => {
    const { x, y } = sampleMotion(path, fraction);
    return { id, role, position: { x: Number(x.n) / Number(x.d), y: Number(y.n) / Number(y.d) } };
  });
  return { tick: snapshot.tick, snapshot, fraction, affectedId: affected.id, affectedRole: affected.role,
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
  const path = resolveLiveMotion(room, live, liveCommand.direction, solids);
  const motions: readonly AvatarMotion[] = [{ id: live.id, role: "live", path }, ...replay.motions];

  const conflict = firstConflict(room, solids, motions);
  if (conflict) return { kind: "break", failure: breakScene(conflict, snapshot, motions) };
  return resolveBoundary(input, motions, solids);
}

// Resolve retirements and arrivals before applying item events and transitions.
export function resolveBoundary(input: StepInput, motions: readonly AvatarMotion[], solids: readonly Solid[]): StepResult {
  const { room, replay, snapshot, liveCommand, transfer } = input;
  const tick = snapshot.tick + 1;
  const ending = new Map(motions.map(({ id, role, path }) => [id, { id, role, position: path.to }]));
  for (const event of replay.terminals) {
    const avatar = ending.get(event.id);
    if (!avatar || event.tick !== tick || !validTerminal(room, event, avatar)) {
      return diagnostic(room, tick, "invalid-terminal", "The replay's terminal event must match its final machine pose.", event.id);
    }
    ending.delete(event.id);
  }

  const nextAvatars = [...ending.values(), ...replay.births].sort((a, b) => a.id - b.id);
  if (replay.births.length) {
    const placements = nextAvatars.map(stationaryMotion);
    const conflict = firstConflict(room, solids, placements);
    if (conflict) return { kind: "break", failure: breakScene(conflict, { ...snapshot, tick }, placements) };
  }

  const live = nextAvatars.find(avatar => avatar.role === "live");
  if (!live) return diagnostic(room, tick, "invalid-roster", "The boundary is missing its live avatar.");
  const arrival = arrivalAt(room, transfer, snapshot, tick, nextAvatars);
  if (arrival.kind === "break") return arrival;
  const arrived = arrival.snapshot;
  let cells: Readonly<Record<ObjectId, CellLocation>> = arrived.cells ?? Object.freeze(Object.create(null));
  const actions = [...(replay.itemActions ?? [])].sort((a, b) => a.actorId - b.actorId);
  const acted = new Set<number>();
  for (const action of actions) {
    if (acted.has(action.actorId)) return diagnostic(room, tick, "invalid-item-action", "A replay has duplicate item actions on one boundary.", action.actorId);
    acted.add(action.actorId);
    const actor = ending.get(action.actorId);
    if (actor?.role !== "replay" || action.tick !== tick || !room.cells.some(cell => cell.id === action.itemId))
      return diagnostic(room, tick, "invalid-item-action", "Replay item action names an invalid actor, tick, or item.", action.actorId);
    if (action.kind === "install" && !room.sockets.some(socket => socket.id === action.socketId))
      return diagnostic(room, tick, "invalid-item-action", "Replay item action names an undefined socket.", action.actorId);
    if (action.kind === "send") {
      if (transfer?.phase !== "armed" || !arrived.objectArrivalApplied || transfer.boothId !== action.boothId ||
        transfer.itemId !== action.itemId || transfer.senderId !== action.actorId || transfer.sendTick !== tick ||
        actor.position.x !== action.contact.x || actor.position.y !== action.contact.y || !objectBoothInReach(room, actor)) {
        return diagnostic(room, tick, "invalid-send-receipt", "The recorded send does not match the object transfer or booth pose.", action.actorId);
      }
      continue;
    }
    const changed = applyItemEvent(room, cells, actor, action);
    if (!changed) {
      const socket = action.kind === "install" ? room.sockets.find(item => item.id === action.socketId) : undefined;
      const location = snapshot.cells?.[action.itemId];
      const targetRect = socket?.rect ?? cellRect(action.kind === "pickup" && location?.kind === "ground"
        ? location.position : action.contact, room.coordinateScale);
      const blockerKind = action.kind === "install" ? "socket" : "item";
      const reason = {
        pickup: "The recorded pickup needs the same cell within reach and free hands.",
        drop: "The recorded drop needs the same held cell and a clear floor spot.",
        install: "The recorded installation needs the same held cell and an empty socket within reach.",
      }[action.kind];
      const failure: TimelineBreak = { tick, fraction: { n: 0n, d: 1n }, affectedId: actor.id, affectedRole: actor.role,
        blockerKind, blockerId: action.kind === "install" ? (socket?.id ?? action.socketId) : action.itemId,
        targetRect, reason,
        snapshot: Object.freeze({ ...snapshot, tick }), avatars: Object.freeze(nextAvatars) };
      return { kind: "break", failure };
    }
    cells = changed;
  }
  // A replay cannot retire while it owns a cell; ownership must be released first.
  for (const event of replay.terminals) {
    if (Object.values(cells).some(location => location.kind === "carried" && location.avatarId === event.id))
      return diagnostic(room, tick, "orphaned-item", "A replay cannot retire while carrying a cell.", event.id);
  }

  const exitsNow = liveAtExit(room, live);
  const liveChoice = liveCommand.actionPressed && !exitsNow ? selectInteraction(room, cells, live, {
    tick, transfer, sendIssue: (itemId, senderId) =>
      input.sendIssue ? input.sendIssue(itemId, senderId, tick) : "The object booth is unavailable.",
  }) : undefined;
  let liveItemEvent: ItemEvent | undefined;
  let objectTransfer: ObjectTransfer | undefined;
  let activation: Activation | null = null;
  if (liveChoice?.kind === "rewind") activation = { tick, position: live.position };
  else if (liveChoice?.kind === "send" && room.objectBooth) {
    const booth = room.objectBooth;
    objectTransfer = Object.freeze({ phase: "pending", boothId: booth.id, itemId: liveChoice.itemId,
      senderId: live.id, sendTick: tick, arrivalTick: tick - booth.rewindTicks, output: booth.output });
    liveItemEvent = { ...liveChoice, tick };
    cells = Object.freeze({ ...cells, [objectTransfer.itemId]: Object.freeze({ kind: "in-transit" as const }) });
  }
  else if (liveChoice?.kind === "pickup" || liveChoice?.kind === "drop" || liveChoice?.kind === "install") {
    const event: ItemEvent = { ...liveChoice, tick };
    const changed = applyItemEvent(room, cells, live, event);
    if (!changed) return diagnostic(room, tick, "live-item-action", "The selected live item action was rejected.", live.id);
    liveItemEvent = event;
    cells = changed;
  }
  const painted = { ...arrived, cells, ...resolvePaint(room, snapshot, nextAvatars, motions) };
  const nextSnapshot = resolveOccupancy(room, painted, nextAvatars, tick);
  return {
    kind: "success", nextSnapshot, motions, nextAvatars,
    liveExit: exitsNow,
    liveActivation: activation,
    ...(liveItemEvent ? { liveItemEvent } : {}),
    ...(objectTransfer ? { objectTransfer } : {}),
    ...(room.objectBooth && (liveChoice?.kind === "hold" || liveChoice?.kind === "none") ? { interactionNotice: liveChoice.reason } : {}),
  };
}

export function validateLanding({ room, restored, roster, live, tick, transfer }: LandingInput): LandingResult {
  if (!Number.isSafeInteger(tick) || restored.tick !== tick) {
    return diagnostic(room, tick, "invalid-landing-tick", "The restored snapshot must match the rewind destination.");
  }
  const avatars = [...roster, live].sort((a, b) => a.id - b.id);
  if (live.role !== "live" || roster.some(avatar => avatar.role !== "replay") ||
    avatars.some(avatar => !validPose(avatar)) || new Set(avatars.map(avatar => avatar.id)).size !== avatars.length) {
    return diagnostic(room, tick, "invalid-landing-roster", "A rewind requires one live avatar and unique replay IDs.");
  }

  const placement = avatars.map(stationaryMotion);
  const conflict = firstConflict(room, effectiveSolids(room, restored), placement);
  if (conflict) return { kind: "break", failure: breakScene(conflict, restored, placement) };
  const arrival = arrivalAt(room, transfer, restored, tick, avatars);
  if (arrival.kind === "break") return arrival;
  return { kind: "success", snapshot: resolveOccupancy(room, arrival.snapshot, avatars, tick), roster: avatars };
}
