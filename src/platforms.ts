import type { Fraction, ObjectId, PlatformDefinition, PlatformState, RideSegment, RoomDefinition, RoomSnapshot, Vec2 } from "./types.js";

export interface PlatformTickMotion {
  readonly id: ObjectId;
  readonly from: Vec2;
  readonly to: Vec2;
  readonly start: Fraction;
  readonly end: Fraction;
  readonly enabled: boolean;
  readonly progress: number;
  readonly direction: 1 | -1;
}

const zero = (n: bigint, d = 1n): Fraction => d < 0n ? { n: -n, d: -d } : { n, d };
const ZERO: Fraction = Object.freeze({ n: 0n, d: 1n });
const ONE: Fraction = Object.freeze({ n: 1n, d: 1n });

function extent(platform: PlatformDefinition): number {
  return Math.abs(platform.end.x) + Math.abs(platform.end.y);
}

function offsetAt(platform: PlatformDefinition, progress: number): Vec2 {
  const distance = Math.max(0, Math.min(extent(platform), progress));
  const amount = Math.min(distance, Math.abs(platform.end.x) + Math.abs(platform.end.y));
  if (platform.end.x) return { x: Math.sign(platform.end.x) * amount, y: 0 };
  return { x: 0, y: Math.sign(platform.end.y) * amount };
}

export function platformPosition(platform: PlatformDefinition, progress: number): Vec2 {
  const offset = offsetAt(platform, progress);
  return { x: platform.rect.left + offset.x, y: platform.rect.top + offset.y };
}

export function initialPlatformStates(room: RoomDefinition): Readonly<Record<ObjectId, PlatformState>> {
  return Object.freeze(Object.fromEntries((room.platforms ?? []).map(platform => [platform.id, Object.freeze({
    progress: 0, direction: 1 as const, position: Object.freeze(platformPosition(platform, 0)),
  })])));
}

/** Resolve one interval from the committed platform snapshot. A plate affects this interval. */
export function platformTickMotions(room: RoomDefinition, prior: RoomSnapshot): readonly PlatformTickMotion[] {
  return Object.freeze((room.platforms ?? []).map(platform => {
    const state = prior.platforms?.[platform.id] ?? initialPlatformStates(room)[platform.id]!;
    const enabled = prior.tick >= 0 && (platform.plateId === undefined || prior.heldPlateIds.includes(platform.plateId));
    const max = extent(platform);
    let direction: 1 | -1 = state.direction;
    if (enabled && state.progress >= max && direction > 0) direction = -1;
    else if (enabled && state.progress <= 0 && direction < 0) direction = 1;
    const travel = enabled ? Math.min(platform.speed, direction > 0 ? max - state.progress : state.progress) : 0;
    const nextProgress = state.progress + direction * travel;
    const from = platformPosition(platform, state.progress);
    const to = platformPosition(platform, nextProgress);
    const moving = travel > 0;
    const end = moving ? travel < platform.speed ? zero(BigInt(travel), BigInt(platform.speed)) : ONE : ZERO;
    return Object.freeze({ id: platform.id, from, to, start: ZERO, end, enabled,
      progress: nextProgress, direction });
  }));
}

/** A static geometry view for landing checks, births and other single-boundary validation. */
export function stationaryPlatformMotions(room: RoomDefinition, snapshot: RoomSnapshot): readonly PlatformTickMotion[] {
  return Object.freeze((room.platforms ?? []).map(platform => {
    const state = snapshot.platforms?.[platform.id] ?? initialPlatformStates(room)[platform.id]!;
    const at = Object.freeze({ ...state.position });
    return Object.freeze({ id: platform.id, from: at, to: at, start: ZERO, end: ZERO,
      enabled: false, progress: state.progress, direction: state.direction });
  }));
}

export function advancePlatformStates(room: RoomDefinition, prior: RoomSnapshot): Readonly<Record<ObjectId, PlatformState>> {
  const motions = platformTickMotions(room, prior);
  return Object.freeze(Object.fromEntries((room.platforms ?? []).map((platform, index) => {
    const motion = motions[index]!;
    const progress = motion.progress;
    return [platform.id, Object.freeze({ progress, direction: motion.direction, position: Object.freeze(platformPosition(platform, progress)) })];
  })));
}

export function interpolatePlatform(motion: PlatformTickMotion, time: Fraction): Vec2 {
  const clamped = time.n * motion.end.d > motion.end.n * time.d ? motion.end : time;
  if (motion.end.n === 0n) return motion.from;
  const n = (clamped.n * motion.start.d - motion.start.n * clamped.d) * motion.end.d;
  const d = clamped.d * (motion.end.n * motion.start.d - motion.start.n * motion.end.d);
  const rounded = (axis: "x" | "y") => {
    const numerator = BigInt(motion.from[axis]) * d + BigInt(motion.to[axis] - motion.from[axis]) * n;
    const absolute = numerator < 0n ? -numerator : numerator;
    const quotient = (absolute * 2n + d) / (2n * d);
    return Number(numerator < 0n ? -quotient : quotient);
  };
  return { x: rounded("x"), y: rounded("y") };
}

export function rideSegment(motion: PlatformTickMotion, start: Fraction, end: Fraction): RideSegment | null {
  const clipEnd = end.n > end.d ? ONE : end;
  const clipStart = start.n < 0n ? ZERO : start;
  if (clipEnd.n * clipStart.d <= clipStart.n * clipEnd.d) return null;
  const atStart = interpolatePlatform(motion, clipStart), atEnd = interpolatePlatform(motion, clipEnd);
  return Object.freeze({ platformId: motion.id, start: clipStart, end: clipEnd,
    from: Object.freeze({ x: atStart.x - motion.from.x, y: atStart.y - motion.from.y }),
    to: Object.freeze({ x: atEnd.x - motion.from.x, y: atEnd.y - motion.from.y }) });
}


