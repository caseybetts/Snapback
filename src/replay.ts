import { validMotion } from "./geometry.js";
import type { Activation, AvatarId, AvatarMotion, AvatarPose, Diagnostic, FixedMotion, ItemEvent, ReplayStep, Result, Tick, Vec2 } from "./types.js";

export interface TrackBuilder {
  readonly id: AvatarId;
  readonly startTick: Tick;
  readonly startPosition: Vec2;
  motions: FixedMotion[];
  itemEvents: ItemEvent[];
}

export interface SealedTrack {
  readonly id: AvatarId;
  readonly startTick: Tick;
  readonly startPosition: Vec2;
  readonly motions: readonly FixedMotion[];
  readonly activation: Activation;
  readonly itemEvents: readonly ItemEvent[];
}

export interface TrackAppend {
  readonly id: AvatarId;
  readonly expectedLength: number;
  readonly motion: FixedMotion;
  readonly itemEvent?: ItemEvent;
}

const error = (id: AvatarId, tick: Tick, message: string): Diagnostic => ({ code: "track-invalid", message, avatarId: id, tick });
const pointEqual = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;

export function createTrackBuilder(id: AvatarId, startTick: Tick, startPosition: Vec2): TrackBuilder {
  return { id, startTick, startPosition: Object.freeze({ ...startPosition }), motions: [], itemEvents: [] };
}

function validItemEvent(event: ItemEvent, tick: Tick): boolean {
  if (event.tick !== tick || !event.itemId || typeof event.itemId !== "string" || !event.contact) return false;
  const half = (n: number) => Number.isSafeInteger(n) || Number.isSafeInteger(n * 2);
  if (!half(event.contact.x) || !half(event.contact.y)) return false;
  switch (event.kind) {
    case "pickup": return true;
    case "drop": return !!event.position && [event.position.x, event.position.y].every(Number.isSafeInteger);
    case "install": return typeof event.socketId === "string" && event.socketId.length > 0;
    case "send": return typeof event.boothId === "string" && event.boothId.length > 0;
  }
}

function copyItemEvent(event: ItemEvent): ItemEvent {
  const contact = Object.freeze({ ...event.contact });
  return event.kind === "drop"
    ? Object.freeze({ ...event, contact, position: Object.freeze({ ...event.position }) })
    : Object.freeze({ ...event, contact });
}

export function stageAppend(builder: TrackBuilder, tick: Tick, motion: FixedMotion, itemEvent?: ItemEvent): Result<TrackAppend> {
  const expectedTick = builder.startTick + builder.motions.length;
  const prior = builder.motions.length ? builder.motions[builder.motions.length - 1]!.to : builder.startPosition;
  if (tick !== expectedTick) return { ok: false, error: error(builder.id, tick, "Track interval is not contiguous.") };
  if (!validMotion(motion)) return { ok: false, error: error(builder.id, tick, "Motion contains an invalid coordinate or stop fraction.") };
  if (!pointEqual(prior, motion.from)) return { ok: false, error: error(builder.id, tick, "Motion start does not match the preceding pose.") };
  if (itemEvent && !validItemEvent(itemEvent, tick + 1)) return { ok: false, error: error(builder.id, tick + 1, "Item action must belong to the interval ending boundary.") };
  const resolvedMotion = Object.freeze({
    from: Object.freeze({ ...motion.from }), to: Object.freeze({ ...motion.to }),
    stopFraction: Object.freeze({ ...motion.stopFraction }),
  });
  return { ok: true, value: Object.freeze({ id: builder.id, expectedLength: builder.motions.length,
    motion: resolvedMotion, ...(itemEvent ? { itemEvent: copyItemEvent(itemEvent) } : {}) }) };
}

export function canApplyAppend(builder: TrackBuilder, delta: TrackAppend): boolean {
  return builder.id === delta.id && builder.motions.length === delta.expectedLength;
}

export function applyAppend(builder: TrackBuilder, delta: TrackAppend): void {
  if (!canApplyAppend(builder, delta)) throw new Error("Stale or invalid track append.");
  builder.motions.push(delta.motion);
  if (delta.itemEvent) builder.itemEvents.push(delta.itemEvent);
}

export function stageSeal(builder: TrackBuilder, activation: Activation): Result<SealedTrack> {
  const count = activation.tick - builder.startTick;
  if (!Number.isSafeInteger(activation.tick) || count < 1 || count !== builder.motions.length)
    return { ok: false, error: error(builder.id, activation.tick, "Track must contain every interval through its activation boundary.") };
  const final = builder.motions[builder.motions.length - 1];
  if (!final || !pointEqual(final.to, activation.position))
    return { ok: false, error: error(builder.id, activation.tick, "Activation pose does not match the recorded terminal pose.") };
  let lastEventTick = builder.startTick;
  for (const event of builder.itemEvents) {
    if (!Number.isSafeInteger(event.tick) || event.tick <= lastEventTick || event.tick >= activation.tick ||
      !validItemEvent(event, event.tick)) {
      return { ok: false, error: error(builder.id, activation.tick, "Item actions must be unique and precede activation.") };
    }
    lastEventTick = event.tick;
  }
  return { ok: true, value: Object.freeze({
    id: builder.id, startTick: builder.startTick, startPosition: builder.startPosition,
    motions: Object.freeze([...builder.motions]), itemEvents: Object.freeze(builder.itemEvents.map(copyItemEvent)),
    activation: Object.freeze({ tick: activation.tick, position: Object.freeze({ ...activation.position }) }),
  }) };
}

export function motionAt(track: SealedTrack, intervalStart: Tick): Result<FixedMotion> {
  const index = intervalStart - track.startTick;
  if (!Number.isInteger(index) || index < 0 || index >= track.motions.length)
    return { ok: false, error: error(track.id, intervalStart, "No recorded interval exists at the requested tick.") };
  const motion = track.motions[index]!;
  if (!validMotion(motion)) return { ok: false, error: error(track.id, intervalStart, "Recorded interval is malformed.") };
  return { ok: true, value: motion };
}

export function replayInputs(tracks: readonly SealedTrack[], from: Tick): Result<ReplayStep> {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(from + 1))
    return { ok: false, error: { code: "track-invalid", message: "Replay interval tick is outside the safe integer range.", tick: from } };
  const to = from + 1;
  const motions: AvatarMotion[] = [], births: AvatarPose[] = [], terminals: (Activation & { id: AvatarId })[] = [], itemActions: (ItemEvent & { actorId: AvatarId })[] = [];
  for (const track of [...tracks].sort((a, b) => a.id - b.id)) {
    if (track.startTick === to) births.push(Object.freeze({ id: track.id, role: "replay", position: track.startPosition }));
    if (track.activation.tick === to) terminals.push(Object.freeze({ id: track.id, tick: to, position: track.activation.position }));
    for (const event of track.itemEvents ?? []) if (event.tick === to) itemActions.push(Object.freeze({ ...event, actorId: track.id }));
    if (track.startTick <= from && from < track.activation.tick) {
      const m = motionAt(track, from);
      if (!m.ok) return m;
      motions.push(Object.freeze({ id: track.id, role: "replay", path: m.value }));
    }
  }
  return { ok: true, value: Object.freeze({ motions: Object.freeze(motions), births: Object.freeze(births), terminals: Object.freeze(terminals), itemActions: Object.freeze(itemActions) }) };
}

export function rosterAt(tracks: readonly SealedTrack[], tick: Tick): Result<readonly AvatarPose[]> {
  if (!Number.isSafeInteger(tick)) return { ok: false, error: { code: "track-invalid", message: "Roster tick is not a safe integer.", tick } };
  const roster: AvatarPose[] = [];
  for (const track of [...tracks].sort((a, b) => a.id - b.id)) {
    if (track.startTick > tick || tick >= track.activation.tick) continue;
    const offset = tick - track.startTick;
    let position: Vec2 = track.startPosition;
    if (offset > 0) {
      const prior = track.motions[offset - 1];
      if (!prior || !validMotion(prior)) return { ok: false, error: error(track.id, tick, "Track is missing a boundary pose interval.") };
      position = prior.to;
    }
    roster.push(Object.freeze({ id: track.id, role: "replay", position }));
  }
  return { ok: true, value: Object.freeze(roster) };
}
