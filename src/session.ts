import type { Activation, AvatarId, AvatarPose, Diagnostic, PlayerCommand, Result, RoomDefinition, RoomSnapshot, SessionMode, SessionPort, SessionTransition, SessionView, StepResult, TimelineBreak, ValidatedLevelPack } from "./types.js";
import { canApply as canApplyHistory, applyDelta as applyHistory, createHistory, getAt, releaseHistory, stageAppend as stageHistoryAppend, stageBranch } from "./history.js";
import type { RoomHistory } from "./history.js";
import { applyAppend, canApplyAppend, createTrackBuilder, replayInputs, rosterAt, stageAppend as stageTrackAppend, stageSeal } from "./replay.js";
import type { SealedTrack, TrackBuilder } from "./replay.js";
import { simulateStep, validateLanding } from "./simulation.js";
import { emptySnapshot, resolvePuzzleBoundary } from "./puzzles.js";
import type { CellLocation } from "./types.js";
import { successor } from "./levels.js";
import { canPlaceCell } from "./interactions.js";

function freezeAvatars(avatars: readonly AvatarPose[]): readonly AvatarPose[] {
  return Object.freeze(avatars.map(avatar =>
    Object.freeze({ ...avatar, position: Object.freeze({ ...avatar.position }) })
  ));
}

function freezeFailure(failure: TimelineBreak): TimelineBreak {
  return Object.freeze({
    ...failure, fraction: Object.freeze({ ...failure.fraction }), snapshot: Object.freeze({ ...failure.snapshot }),
    avatars: freezeAvatars(failure.avatars),
  });
}

function rewindDestination(activationTick: number, room: RoomDefinition): number {
  return activationTick - room.machine.rewindTicks;
}
const diagnostic = (room: RoomDefinition, field: string, message: string): Diagnostic => ({ code: "session-invalid", message, roomId: room.id, field });

interface Attempt {
  room: RoomDefinition;
  history: RoomHistory;
  tracks: SealedTrack[];
  builder: TrackBuilder;
  liveId: AvatarId;
  nextAvatarId: AvatarId;
  tick: number;
  snapshot: RoomSnapshot;
  avatars: readonly AvatarPose[];
}

function releaseAttempt(attempt: Attempt): void {
  releaseHistory(attempt.history);
  attempt.tracks.length = 0;
  attempt.builder.motions.length = 0;
  attempt.builder.itemEvents.length = 0;
}

export class Session implements SessionPort {
  private attempt: Attempt;
  private mode: SessionMode = "playing";
  private failure?: TimelineBreak;
  private diagnosticValue?: Diagnostic;
  private queuedRoom?: RoomDefinition;
  private levelIndex = 0;

  private constructor(private readonly pack: ValidatedLevelPack, attempt: Attempt) {
    this.attempt = attempt;
    this.levelIndex = Math.max(0, pack.rooms.findIndex(r => r.id === attempt.room.id));
  }

  static create(pack: ValidatedLevelPack, room?: RoomDefinition): Result<Session> {
    const selected = room ?? pack.rooms[0];
    if (!selected) return { ok: false, error: { code: "session-invalid", message: "Level pack has no rooms.", field: "rooms" } };
    const canonical = pack.rooms.find(r => r.id === selected.id);
    if (!canonical) return { ok: false, error: diagnostic(selected, "room", "Room is not part of the validated pack.") };
    const state = Session.initialAttempt(canonical, 1);
    if (!state.ok) return state;
    return { ok: true, value: new Session(pack, state.value) };
  }

  private static initialAttempt(room: RoomDefinition, firstId: number): Result<Attempt> {
    const live: AvatarPose = Object.freeze({ id: firstId, role: "live", position: Object.freeze({ ...room.entry }) });
    try {
      const base = emptySnapshot(room, 0);
      const snapshot = resolvePuzzleBoundary(room, base, [live], 0);
      return { ok: true, value: { room, history: createHistory(room, snapshot), tracks: [], builder: createTrackBuilder(firstId, 0, live.position), liveId: firstId, nextAvatarId: firstId + 1, tick: 0, snapshot, avatars: Object.freeze([live]) } };
    } catch (e) {
      return { ok: false, error: diagnostic(room, "initial-state", e instanceof Error ? e.message : "Could not initialize room state.") };
    }
  }

  step(command: PlayerCommand): SessionTransition {
    if (this.mode !== "playing") return "none";
    const a = this.attempt;
    if (!command || !["north", "south", "east", "west", "idle"].includes(command.direction) || typeof command.actionPressed !== "boolean")
      return this.stopWithDiagnostic(diagnostic(a.room, "command", "Invalid player command."));
    const replay = replayInputs(a.tracks, a.tick);
    if (!replay.ok) return this.stopWithDiagnostic(replay.error);
    const result = simulateStep({ room: a.room, snapshot: a.snapshot, avatars: a.avatars, liveCommand: command, replay: replay.value });
    if (result.kind === "diagnostic") return this.stopWithDiagnostic(result.diagnostic);
    if (result.kind === "break") return this.freezeAt(result.failure);
    return this.commitStep(result);
  }

  private commitStep(result: Extract<StepResult, { kind: "success" }>): SessionTransition {
    const a = this.attempt;
    const liveMotion = result.motions.find(m => m.id === a.liveId && m.role === "live");
    if (!liveMotion) return this.stopWithDiagnostic(diagnostic(a.room, "motions", "Simulation omitted the live avatar path."));
    const trackDelta = stageTrackAppend(a.builder, a.tick, liveMotion.path, result.liveItemEvent);
    if (!trackDelta.ok) return this.stopWithDiagnostic(trackDelta.error);
    const historyDelta = stageHistoryAppend(a.history, result.nextSnapshot);
    if (!historyDelta.ok) return this.stopWithDiagnostic(historyDelta.error);
    if (!canApplyAppend(a.builder, trackDelta.value) || !canApplyHistory(a.history, historyDelta.value))
      return this.stopWithDiagnostic(diagnostic(a.room, "commit", "Step proposal became stale before commit."));
    // Both deltas were validated above; these synchronous writes publish one boundary.
    applyAppend(a.builder, trackDelta.value);
    applyHistory(a.history, historyDelta.value);
    a.tick = result.nextSnapshot.tick;
    a.snapshot = result.nextSnapshot;
    a.avatars = freezeAvatars(result.nextAvatars);
    if (result.liveExit) return this.completeRoom();
    if (result.liveActivation) return this.rewind(result.liveActivation);
    return "none";
  }

  private rewind(activation: Activation): SessionTransition {
    const a = this.attempt;
    const sealed = stageSeal(a.builder, activation);
    if (!sealed.ok) return this.stopWithDiagnostic(sealed.error);
    const destination = rewindDestination(activation.tick, a.room);
    if (!Number.isSafeInteger(destination)) return this.stopWithDiagnostic(diagnostic(a.room, "machine.rewindTicks", "Rewind destination is outside the safe integer range."));
    const historical = getAt(a.history, destination);
    if (!historical.ok) return this.stopWithDiagnostic(historical.error);
    const roster = rosterAt([...a.tracks, sealed.value], destination);
    if (!roster.ok) return this.stopWithDiagnostic(roster.error);
    const live: AvatarPose = Object.freeze({ id: a.nextAvatarId, role: "live", position: Object.freeze({ ...activation.position }) });
    const ownership = validateCellOwnership(a.room, historical.value, [...roster.value, live], destination);
    if (!ownership.ok) return this.stopWithDiagnostic(ownership.error);
    const landing = validateLanding({ room: a.room, restored: historical.value, roster: roster.value, live, tick: destination });
    if (landing.kind === "diagnostic") return this.stopWithDiagnostic(landing.diagnostic);
    if (landing.kind === "break") {
      // Failed landing is displayed at the requested time, while committed stores remain at activation.
      return this.freezeAt(landing.failure);
    }
    const branch = stageBranch(a.history, destination, landing.snapshot);
    if (!branch.ok) return this.stopWithDiagnostic(branch.error);
    if (!canApplyHistory(a.history, branch.value)) return this.stopWithDiagnostic(diagnostic(a.room, "history", "Branch proposal became stale before commit."));
    applyHistory(a.history, branch.value);
    a.tracks = [...a.tracks, sealed.value];
    a.liveId = live.id; a.nextAvatarId++;
    a.tick = destination; a.snapshot = landing.snapshot;
    a.avatars = freezeAvatars(landing.roster);
    a.builder = createTrackBuilder(live.id, destination, live.position);
    this.failure = undefined;
    return "rewound";
  }

  private completeRoom(): SessionTransition {
    const a = this.attempt;
    const next = successor(this.pack, a.room.id);
    this.queuedRoom = next.kind === "room" ? next.room : undefined;
    if (next.kind === "error") return this.stopWithDiagnostic(next.diagnostic);
    // Completion view owns immutable value data; release attempt history and recordings now.
    releaseAttempt(a);
    this.mode = next.kind === "complete" ? "game-complete" : "room-complete";
    return this.mode;
  }

  restart(): SessionTransition {
    return this.replaceAttempt(this.attempt.room, "restarted");
  }

  advanceRoom(): SessionTransition {
    if (this.mode !== "room-complete" || !this.queuedRoom) return "none";
    return this.replaceAttempt(this.queuedRoom, "room-changed");
  }

  private replaceAttempt(room: RoomDefinition, transition: "restarted" | "room-changed"): SessionTransition {
    const fresh = Session.initialAttempt(room, 1);
    if (!fresh.ok) return this.stopWithDiagnostic(fresh.error);
    releaseAttempt(this.attempt);
    this.attempt = fresh.value;
    this.mode = "playing";
    this.failure = undefined;
    this.diagnosticValue = undefined;
    this.queuedRoom = undefined;
    this.levelIndex = Math.max(0, this.pack.rooms.findIndex(r => r.id === room.id));
    return transition;
  }

  private freezeAt(failure: TimelineBreak): SessionTransition {
    this.failure = freezeFailure(failure);
    this.mode = "broken";
    return "broken";
  }

  private stopWithDiagnostic(value: Diagnostic): SessionTransition {
    this.diagnosticValue = Object.freeze({ ...value });
    this.mode = "diagnostic";
    return "diagnostic";
  }

  readView(): SessionView {
    const a = this.attempt;
    const tick = this.failure && this.mode === "broken" ? this.failure.tick : a.tick;
    const snapshot = this.failure && this.mode === "broken" ? this.failure.snapshot : a.snapshot;
    const avatars = this.failure && this.mode === "broken" ? this.failure.avatars : a.avatars;
    return Object.freeze({ room: a.room, snapshot, mode: this.mode, tick, avatars, levelIndex: this.levelIndex, levelCount: this.pack.rooms.length,
      ...(this.failure ? { failure: this.failure } : {}), ...(this.diagnosticValue ? { diagnostic: this.diagnosticValue } : {}) });
  }
}

function validateCellOwnership(room: RoomDefinition, snapshot: RoomSnapshot, roster: readonly AvatarPose[], tick: number): Result<true> {
  const fail = (message: string): Result<true> => ({ ok: false, error: { code: "invalid-cell-state", roomId: room.id, tick, field: "snapshot.cells", message } });
  const cells = snapshot.cells;
  if (!cells || Object.keys(cells).length !== room.cells.length) return fail("Snapshot cell IDs do not match the room definition.");
  const availableHolders = new Set(roster.filter(avatar => avatar.role === "replay").map(avatar => avatar.id));
  const occupiedSockets = new Set<string>();
  const ground: Record<string, CellLocation> = Object.create(null);
  for (const definition of room.cells) {
    const location = cells[definition.id];
    if (!location) return fail("A room cell has no location.");
    if (location.kind === "ground") {
      if (!location.position || !canPlaceCell(room, ground, location.position))
        return fail("Ground cell position is invalid or obstructed.");
      ground[definition.id] = location;
    } else if (location.kind === "carried") {
      if (!availableHolders.delete(location.avatarId)) return fail("A cell holder is absent or owns more than one cell.");
    } else if (location.kind === "installed") {
      const socket = room.sockets.find(item => item.id === location.socketId);
      if (!socket || socket.accepts !== definition.type || occupiedSockets.has(socket.id)) return fail("Installed cell ownership is invalid or duplicated.");
      occupiedSockets.add(socket.id);
    } else return fail("Cell location variant is invalid.");
  }
  for (const socket of room.sockets) {
    const installed = occupiedSockets.has(socket.id);
    const door = snapshot.doors[socket.doorId];
    if (!door || door.open !== installed || door.deferred) return fail("Installed cell and socket door state disagree.");
  }
  return { ok: true, value: true };
}

export function createSession(pack: ValidatedLevelPack, room?: RoomDefinition): Result<Session> {
  return Session.create(pack, room);
}
