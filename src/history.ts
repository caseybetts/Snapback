import type { Diagnostic, Result, RoomDefinition, RoomSnapshot, Tick } from "./types.js";
import { emptySnapshot } from "./puzzles.js";

export interface RoomHistory {
  readonly room: RoomDefinition;
  generation: number;
  snapshots: Map<Tick, RoomSnapshot>;
  earliest: Tick;
  latest: Tick;
}

export type HistoryDelta =
  | { readonly kind: "append"; readonly generation: number; readonly snapshot: RoomSnapshot }
  | { readonly kind: "branch"; readonly generation: number; readonly destination: Tick; readonly snapshot: RoomSnapshot };

const diag = (room: RoomDefinition, field: string, tick: Tick, message: string): Diagnostic =>
  ({ code: "history-invalid", message, roomId: room.id, field, tick });

function copySnapshot(s: RoomSnapshot): RoomSnapshot {
  const doors = Object.create(null) as Record<string, { readonly open: boolean; readonly deferred: boolean }>;
  for (const key of Object.keys(s.doors).sort()) doors[key] = Object.freeze({ ...s.doors[key]! });
  const bridges: Record<string, { readonly occupied: boolean; readonly collapsed: boolean }> = Object.create(null);
  for (const key of Object.keys(s.bridges ?? {}).sort()) bridges[key] = Object.freeze({ ...s.bridges[key]! });
  const shutters: Record<string, { readonly open: boolean; readonly deferred: boolean }> = Object.create(null);
  for (const key of Object.keys(s.shutters ?? {}).sort()) shutters[key] = Object.freeze({ ...s.shutters[key]! });
  const cells: Record<string, import("./types.js").CellLocation> = Object.create(null);
  for (const key of Object.keys(s.cells ?? {}).sort()) {
    const location = s.cells[key]!;
    cells[key] = location.kind === "ground" ? Object.freeze({ kind: "ground", position: Object.freeze({ ...location.position }) }) : Object.freeze({ ...location });
  }
  return Object.freeze({
    ...(s.cellVersions ? { cellVersions: s.cellVersions } : {}),
    ...(s.platforms ? { platforms: s.platforms } : {}),
    ...(s.rideContacts ? { rideContacts: s.rideContacts } : {}),
    ...(s.activatedDoorTriggerIds ? { activatedDoorTriggerIds: Object.freeze([...s.activatedDoorTriggerIds]) } : {}),
    paint: s.paint ? Object.freeze(Object.fromEntries(Object.entries(s.paint).map(([id, value]) => [id, Object.freeze({ ...value })]))) : undefined, paintMarks: s.paintMarks, tick: s.tick, heldPlateIds: Object.freeze([...s.heldPlateIds]), doors: Object.freeze(doors),
    latchedRelayIds: Object.freeze([...(s.latchedRelayIds ?? [])]), bridges: Object.freeze(bridges), shutters: Object.freeze(shutters), cells: Object.freeze(cells) });
}

export function createHistory(room: RoomDefinition, initial: RoomSnapshot): RoomHistory {
  const first = copySnapshot(initial);
  return { room, generation: 0, snapshots: new Map([[first.tick, first]]), earliest: first.tick, latest: first.tick };
}

export function getAt(history: RoomHistory, tick: Tick): Result<RoomSnapshot> {
  if (!Number.isSafeInteger(tick)) return { ok: false, error: diag(history.room, "tick", tick, "Tick is not a safe integer.") };
  const exact = history.snapshots.get(tick);
  if (exact) return { ok: true, value: exact };
  if (tick < history.earliest) return { ok: true, value: emptySnapshot(history.room, tick) };
  if (tick > history.latest) return { ok: false, error: diag(history.room, "tick", tick, "Requested tick is beyond committed history.") };
  return { ok: false, error: diag(history.room, "snapshots", tick, "Committed history has an interior gap.") };
}

export function stageAppend(history: RoomHistory, snapshot: RoomSnapshot): Result<HistoryDelta> {
  if (!Number.isSafeInteger(snapshot.tick) || snapshot.tick !== history.latest + 1)
    return { ok: false, error: diag(history.room, "tick", snapshot.tick, "Snapshot must append exactly the next boundary.") };
  if (history.snapshots.has(snapshot.tick)) return { ok: false, error: diag(history.room, "snapshots", snapshot.tick, "Snapshot tick already exists.") };
  return { ok: true, value: Object.freeze({ kind: "append", generation: history.generation, snapshot: copySnapshot(snapshot) }) };
}

export function stageBranch(history: RoomHistory, destination: Tick, replacement: RoomSnapshot): Result<HistoryDelta> {
  if (!Number.isSafeInteger(destination) || replacement.tick !== destination)
    return { ok: false, error: diag(history.room, "tick", destination, "Replacement snapshot must match a safe destination tick.") };
  if (destination >= history.earliest && destination <= history.latest && !history.snapshots.has(destination))
    return { ok: false, error: diag(history.room, "snapshots", destination, "Cannot replace a missing interior history boundary.") };
  if (destination > history.latest) return { ok: false, error: diag(history.room, "tick", destination, "Branch destination is beyond committed history.") };
  return { ok: true, value: Object.freeze({ kind: "branch", generation: history.generation, destination, snapshot: copySnapshot(replacement) }) };
}

export function canApply(history: RoomHistory, delta: HistoryDelta): boolean {
  if (delta.generation !== history.generation) return false;
  return delta.kind === "append" ? delta.snapshot.tick === history.latest + 1 : delta.destination <= history.latest;
}

export function applyDelta(history: RoomHistory, delta: HistoryDelta): void {
  if (!canApply(history, delta)) throw new Error("Stale or invalid history delta.");
  if (delta.kind === "append") {
    history.snapshots.set(delta.snapshot.tick, delta.snapshot);
    history.latest = delta.snapshot.tick;
  } else {
    if (delta.destination < history.earliest) {
      history.snapshots.clear(); history.earliest = delta.destination;
    } else {
      for (let tick = history.latest; tick >= delta.destination; tick--) history.snapshots.delete(tick);
    }
    history.snapshots.set(delta.destination, delta.snapshot);
    history.latest = delta.destination;
  }
  history.generation++;
}

export function releaseHistory(history: RoomHistory): void {
  history.snapshots.clear();
  history.generation++;
}
