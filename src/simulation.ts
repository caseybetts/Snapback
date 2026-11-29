import type {
  AvatarMotion, AvatarPose, Diagnostic, Fraction, LandingResult, PlayerCommand, ReplayStep,
  Result, RoomDefinition, RoomSnapshot, Solid, StepResult, Tick, TimelineBreak,
} from "./types.js";
import {
  avatarFootprint, compareFractions, firstPairConflict, firstSolidPenetration,
  firstForbiddenPassagePenetration, resolveLiveMotion, sampleMotion, stationary, validMotion,
} from "./geometry.js";
import { canActivate, liveAtExit, resolvePuzzleBoundary, shutterPhase, validTerminal } from "./puzzles.js";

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

// The final approach has already passed its sweep. Retire first, add arriving
// recordings, then update the plates and doors for the following interval.
export function resolveBoundary(input: StepInput, motions: readonly AvatarMotion[], solids: readonly Solid[]): StepResult {
  const { room, replay, snapshot, liveCommand } = input;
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
  const nextSnapshot = resolveOccupancy(room, snapshot, nextAvatars, tick);
  return {
    kind: "success", nextSnapshot, motions, nextAvatars,
    liveExit: liveAtExit(room, live),
    liveActivation: canActivate(room, live, liveCommand.actionPressed) ? { tick, position: live.position } : null,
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
  const conflict = firstConflict(room, effectiveSolids(room, restored), placement);
  if (conflict) return { kind: "break", failure: breakScene(conflict, restored, placement) };
  return { kind: "success", snapshot: resolveOccupancy(room, restored, avatars, tick), roster: avatars };
}
