import type {
  AvatarMotion, AvatarPose, Direction, FixedMotion, Fraction, MotionSegment, ObjectId, Rect, Region, RideSegment, RoomDefinition, Solid, Vec2,
} from "./types.js";
import { interpolatePlatform, rideSegment } from "./platforms.js";
import type { PlatformTickMotion } from "./platforms.js";

export const ZERO_FRACTION: Fraction = Object.freeze({ n: 0n, d: 1n });
export const ONE_FRACTION: Fraction = Object.freeze({ n: 1n, d: 1n });

export function overlapsInterior(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export function contains(outer: Rect, inner: Rect): boolean {
  return outer.left <= inner.left && outer.top <= inner.top &&
    outer.right >= inner.right && outer.bottom >= inner.bottom;
}

/** True once at least half of the avatar's visible footprint overlaps a machine. */
export function machineReach(room: RoomDefinition, pose: AvatarPose): boolean {
  const footprint = avatarFootprint(pose, room);
  const width = Math.max(0, Math.min(footprint.right, room.machine.rect.right) - Math.max(footprint.left, room.machine.rect.left));
  const height = Math.max(0, Math.min(footprint.bottom, room.machine.rect.bottom) - Math.max(footprint.top, room.machine.rect.top));
  const footprintArea = BigInt(footprint.right - footprint.left) * BigInt(footprint.bottom - footprint.top);
  return 2n * BigInt(width) * BigInt(height) >= footprintArea;
}

export function avatarFootprint(pose: AvatarPose, room: RoomDefinition): Rect {
  const { x, y } = pose.position;
  const { halfWidth, halfHeight } = room.movement;
  return { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
}

export function pairHitbox(box: Rect, inset: number): Rect {
  return { left: box.left + inset, right: box.right - inset, top: box.top + inset, bottom: box.bottom - inset };
}

function fraction(n: bigint, d = 1n): Fraction {
  return d < 0n ? { n: -n, d: -d } : { n, d };
}

export function compareFractions(a: Fraction, b: Fraction): number {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
}

function add(a: Fraction, b: Fraction): Fraction {
  return fraction(a.n * b.d + b.n * a.d, a.d * b.d);
}

function subtract(a: Fraction, b: Fraction): Fraction {
  return fraction(a.n * b.d - b.n * a.d, a.d * b.d);
}

function multiply(a: Fraction, b: Fraction): Fraction {
  return fraction(a.n * b.n, a.d * b.d);
}

function divide(a: Fraction, b: Fraction): Fraction {
  return fraction(a.n * b.d, a.d * b.n);
}

const min = (a: Fraction, b: Fraction) => compareFractions(a, b) <= 0 ? a : b;
const max = (a: Fraction, b: Fraction) => compareFractions(a, b) >= 0 ? a : b;

export function validMotion(path: FixedMotion): boolean {
  const { from, to, stopFraction } = path;
  if (![from.x, from.y, to.x, to.y].every(Number.isSafeInteger)) return false;
  if (typeof stopFraction.n !== "bigint" || typeof stopFraction.d !== "bigint" ||
    stopFraction.d <= 0n || stopFraction.n < 0n || stopFraction.n > stopFraction.d) return false;
  if (path.segments) {
    let previous: Fraction = ZERO_FRACTION;
    let position = from;
    let moves = false;
    for (const segment of path.segments) {
      if (![segment.from.x, segment.from.y, segment.to.x, segment.to.y].every(Number.isSafeInteger) ||
        segment.from.x !== position.x || segment.from.y !== position.y ||
        segment.start.d <= 0n || segment.end.d <= 0n || compareFractions(segment.start, previous) < 0 ||
        compareFractions(segment.start, segment.end) >= 0 || compareFractions(segment.end, ONE_FRACTION) > 0) return false;
      previous = segment.end;
      position = segment.to;
      moves ||= segment.from.x !== segment.to.x || segment.from.y !== segment.to.y;
    }
    return position.x === to.x && position.y === to.y && moves === (stopFraction.n > 0n);
  }
  const moves = from.x !== to.x || from.y !== to.y;
  return moves === (stopFraction.n > 0n);
}

function offsetAt(path: FixedMotion, axis: "x" | "y", time: Fraction): Fraction {
  if (path.segments?.length) {
    const segments = path.segments;
    let previous = path.from[axis];
    for (const segment of segments) {
      if (compareFractions(time, segment.start) < 0) return fraction(BigInt(previous) - BigInt(path.from[axis]));
      if (compareFractions(time, segment.end) <= 0) {
        const span = subtract(segment.end, segment.start);
        if (span.n === 0n) return fraction(BigInt(segment.to[axis]) - BigInt(path.from[axis]));
        const local = divide(subtract(time, segment.start), span);
        return add(fraction(BigInt(segment.from[axis]) - BigInt(path.from[axis])),
          multiply(fraction(BigInt(segment.to[axis]) - BigInt(segment.from[axis])), local));
      }
      previous = segment.to[axis];
    }
    return fraction(BigInt(previous) - BigInt(path.from[axis]));
  }
  const delta = fraction(BigInt(path.to[axis]) - BigInt(path.from[axis]));
  if (compareFractions(time, path.stopFraction) >= 0) return delta;
  return multiply(delta, divide(time, path.stopFraction));
}

export function sampleMotion(path: FixedMotion, time: Fraction): { x: Fraction; y: Fraction } {
  return {
    x: add(fraction(BigInt(path.from.x)), offsetAt(path, "x", time)),
    y: add(fraction(BigInt(path.from.y)), offsetAt(path, "y", time)),
  };
}

type TimeWindow = readonly [Fraction, Fraction];

function interiorWindow(start: Fraction, end: Fraction, low: Fraction, high: Fraction): TimeWindow | null {
  const slope = subtract(end, start);
  if (slope.n === 0n) {
    return compareFractions(low, start) < 0 && compareFractions(start, high) < 0
      ? [ZERO_FRACTION, ONE_FRACTION]
      : null;
  }
  // The slice moves linearly. Solve low < start + slope * t < high over local time [0, 1].
  const lowTime = divide(subtract(low, start), slope);
  const highTime = divide(subtract(high, start), slope);
  const enter = max(ZERO_FRACTION, min(lowTime, highTime));
  const leave = min(ONE_FRACTION, max(lowTime, highTime));
  return compareFractions(enter, leave) < 0 ? [enter, leave] : null;
}

export function firstPositiveOverlap(
  a: FixedMotion, aBox: Rect, b: FixedMotion, bBox: Rect,
): Fraction | null {
  if (overlapsInterior(aBox, bBox)) return ZERO_FRACTION;

  // Offsets are relative to the starting boxes. Split where either path stops so
  // we never model its stationary remainder as a slower continuous movement.
  const cuts = [ZERO_FRACTION, a.stopFraction, b.stopFraction, ONE_FRACTION,
    ...(a.segments ?? []).flatMap(segment => [segment.start, segment.end]),
    ...(b.segments ?? []).flatMap(segment => [segment.start, segment.end])].sort(compareFractions);
  const relative = (axis: "x" | "y", time: Fraction) => subtract(offsetAt(a, axis, time), offsetAt(b, axis, time));
  const xLow = fraction(BigInt(bBox.left) - BigInt(aBox.right));
  const xHigh = fraction(BigInt(bBox.right) - BigInt(aBox.left));
  const yLow = fraction(BigInt(bBox.top) - BigInt(aBox.bottom));
  const yHigh = fraction(BigInt(bBox.bottom) - BigInt(aBox.top));

  for (let index = 1; index < cuts.length; index++) {
    const before = cuts[index - 1];
    const after = cuts[index];
    if (compareFractions(before, after) === 0) continue;
    const x = interiorWindow(relative("x", before), relative("x", after), xLow, xHigh);
    const y = interiorWindow(relative("y", before), relative("y", after), yLow, yHigh);
    if (!x || !y) continue;
    const enter = max(x[0], y[0]);
    if (compareFractions(enter, min(x[1], y[1])) < 0) {
      return add(before, multiply(enter, subtract(after, before)));
    }
  }
  return null;
}

const midpoint = (a: Fraction, b: Fraction) => divide(add(a, b), fraction(2n));

function pointOnPath(path: FixedMotion, time: Fraction, axis: "x" | "y"): Fraction {
  return add(fraction(BigInt(path.from[axis])), offsetAt(path, axis, time));
}

function platformOrigin(motion: PlatformTickMotion, time: Fraction, axis: "x" | "y"): Fraction {
  const span = subtract(motion.end, motion.start);
  if (span.n === 0n || compareFractions(time, motion.start) <= 0) return fraction(BigInt(motion.from[axis]));
  if (compareFractions(time, motion.end) >= 0) return fraction(BigInt(motion.to[axis]));
  const ratio = divide(subtract(time, motion.start), span);
  return add(fraction(BigInt(motion.from[axis])), multiply(fraction(BigInt(motion.to[axis]) - BigInt(motion.from[axis])), ratio));
}

function unsupportedPitAt(room: RoomDefinition, path: FixedMotion, platformMotions: readonly PlatformTickMotion[], time: Fraction): Region | null {
  const x = pointOnPath(path, time, "x"), y = pointOnPath(path, time, "y");
  const inside = (low: number, value: Fraction, high: number) => compareFractions(value, fraction(BigInt(low))) > 0 && compareFractions(value, fraction(BigInt(high))) < 0;
  for (const pit of room.pits ?? []) {
    if (!inside(pit.rect.left, x, pit.rect.right) || !inside(pit.rect.top, y, pit.rect.bottom)) continue;
    let supported = false;
    for (const platform of room.platforms ?? []) {
      if (platform.pitId !== pit.id) continue;
      const movement = platformMotions.find(item => item.id === platform.id);
      if (!movement) continue;
      const left = platformOrigin(movement, time, "x");
      const top = platformOrigin(movement, time, "y");
      const right = add(left, fraction(BigInt(platform.rect.right - platform.rect.left)));
      const bottom = add(top, fraction(BigInt(platform.rect.bottom - platform.rect.top)));
      const within = (v: Fraction, low: Fraction, high: Fraction) => compareFractions(v, low) >= 0 && compareFractions(v, high) <= 0;
      // Segment endpoints are rounded to the fixed-point grid at deck contact.
      const rounding = fraction(room.coordinateScale && room.coordinateScale > 1 ? 1n : 0n);
      if (within(x, subtract(left, rounding), add(right, rounding)) &&
        within(y, subtract(top, rounding), add(bottom, rounding))) { supported = true; break; }
      const sharedY = max(fraction(BigInt(pit.rect.top)), top);
      const sharedYEnd = min(fraction(BigInt(pit.rect.bottom)), bottom);
      const sharedX = max(fraction(BigInt(pit.rect.left)), left);
      const sharedXEnd = min(fraction(BigInt(pit.rect.right)), right);
      const gap = fraction(BigInt(Math.round(32 * (room.coordinateScale ?? 1))));
      const leftGap = subtract(left, fraction(BigInt(pit.rect.left)));
      const rightGap = subtract(fraction(BigInt(pit.rect.right)), right);
      const topGap = subtract(top, fraction(BigInt(pit.rect.top)));
      const bottomGap = subtract(fraction(BigInt(pit.rect.bottom)), bottom);
      if (compareFractions(sharedY, sharedYEnd) < 0 && within(y, sharedY, sharedYEnd) &&
        ((pit.rect.left > room.bounds.left && compareFractions(leftGap, ZERO_FRACTION) >= 0 && compareFractions(leftGap, gap) <= 0 && within(x, fraction(BigInt(pit.rect.left)), left)) ||
         (pit.rect.right < room.bounds.right && compareFractions(rightGap, ZERO_FRACTION) >= 0 && compareFractions(rightGap, gap) <= 0 && within(x, right, fraction(BigInt(pit.rect.right)))))) { supported = true; break; }
      if (compareFractions(sharedX, sharedXEnd) < 0 && within(x, sharedX, sharedXEnd) &&
        ((pit.rect.top > room.bounds.top && compareFractions(topGap, ZERO_FRACTION) >= 0 && compareFractions(topGap, gap) <= 0 && within(y, fraction(BigInt(pit.rect.top)), top)) ||
         (pit.rect.bottom < room.bounds.bottom && compareFractions(bottomGap, ZERO_FRACTION) >= 0 && compareFractions(bottomGap, gap) <= 0 && within(y, bottom, fraction(BigInt(pit.rect.bottom)))))) { supported = true; break; }
    }
    if (!supported) return pit;
  }
  return null;
}

/** Earliest exact interval boundary at which the avatar's foot point enters an unsupported pit area. */
export function firstUnsupportedTime(room: RoomDefinition, path: FixedMotion, platformMotions: readonly PlatformTickMotion[]): { readonly fraction: Fraction; readonly pit: Region } | null {
  if (!room.pits?.length) return null;
  const cuts = [ZERO_FRACTION, path.stopFraction, ONE_FRACTION,
    ...(path.segments ?? []).flatMap(segment => [segment.start, segment.end]),
    ...platformMotions.flatMap(motion => [motion.start, motion.end])];
  cuts.sort(compareFractions);
  const initial = cuts.filter((value, index) => index === 0 || compareFractions(value, cuts[index - 1]!) !== 0);
  const dockGap = BigInt(32 * (room.coordinateScale ?? 1));
  const rounding = room.coordinateScale && room.coordinateScale > 1 ? 1n : 0n;
  const addCrossing = (a: Fraction, b: Fraction, edge: bigint, start: Fraction, end: Fraction) => {
    const slope = subtract(b, a);
    if (!slope.n) return;
    const local = divide(subtract(fraction(edge), a), slope);
    if (compareFractions(local, ZERO_FRACTION) > 0 && compareFractions(local, ONE_FRACTION) < 0)
      cuts.push(add(start, multiply(local, subtract(end, start))));
  };
  for (let i = 1; i < initial.length; i++) {
    const start = initial[i - 1]!, end = initial[i]!;
    if (compareFractions(start, end) >= 0) continue;
    for (const pit of room.pits) {
      for (const axis of ["x", "y"] as const) {
        const p0 = pointOnPath(path, start, axis), p1 = pointOnPath(path, end, axis);
        const pitEdges = axis === "x" ? [pit.rect.left, pit.rect.right] : [pit.rect.top, pit.rect.bottom];
        for (const edge of pitEdges) addCrossing(p0, p1, BigInt(edge), start, end);
        for (const platform of (room.platforms ?? []).filter(item => item.pitId === pit.id)) {
          const motion = platformMotions.find(item => item.id === platform.id);
          if (!motion) continue;
          const size = axis === "x" ? platform.rect.right - platform.rect.left : platform.rect.bottom - platform.rect.top;
          const o0 = platformOrigin(motion, start, axis), o1 = platformOrigin(motion, end, axis);
          const relative0 = subtract(p0, o0), relative1 = subtract(p1, o1);
          for (const edge of [-rounding, BigInt(size) + rounding]) addCrossing(relative0, relative1, edge, start, end);
          const platformEdges = [o0, add(o0, fraction(BigInt(size)))];
          const platformEdgesEnd = [o1, add(o1, fraction(BigInt(size)))];
          const shoreEdges = axis === "x" ? [pit.rect.left, pit.rect.right] : [pit.rect.top, pit.rect.bottom];
          for (let edgeIndex = 0; edgeIndex < platformEdges.length; edgeIndex++) {
            for (const shore of shoreEdges) {
              const gap0 = subtract(platformEdges[edgeIndex]!, fraction(BigInt(shore)));
              const gap1 = subtract(platformEdgesEnd[edgeIndex]!, fraction(BigInt(shore)));
              addCrossing(gap0, gap1, 0n, start, end);
              addCrossing(gap0, gap1, dockGap, start, end);
              addCrossing(gap0, gap1, -dockGap, start, end);
            }
          }
        }
      }
    }
  }
  cuts.sort(compareFractions);
  const unique = cuts.filter((value, index) => index === 0 || compareFractions(value, cuts[index - 1]!) !== 0);
  const initialFailure = unsupportedPitAt(room, path, platformMotions, ZERO_FRACTION);
  if (initialFailure) return { fraction: ZERO_FRACTION, pit: initialFailure };
  for (let i = 1; i < unique.length; i++) {
    const start = unique[i - 1]!, end = unique[i]!;
    if (compareFractions(start, end) < 0) {
      const failure = unsupportedPitAt(room, path, platformMotions, midpoint(start, end));
      if (failure) return { fraction: start, pit: failure };
    }
  }
  return null;
}

function pointSupportedByPlatform(room: RoomDefinition, x: Fraction, y: Fraction, motions: readonly PlatformTickMotion[], time: Fraction): ObjectId | undefined {
  for (const platform of room.platforms ?? []) {
    const motion = motions.find(item => item.id === platform.id);
    if (!motion) continue;
    const left = platformOrigin(motion, time, "x"), top = platformOrigin(motion, time, "y");
    if (compareFractions(x, left) >= 0 && compareFractions(x, add(left, fraction(BigInt(platform.rect.right - platform.rect.left)))) <= 0 &&
        compareFractions(y, top) >= 0 && compareFractions(y, add(top, fraction(BigInt(platform.rect.bottom - platform.rect.top)))) <= 0) return platform.id;
  }
  return undefined;
}

export function platformAtPose(room: RoomDefinition, pos: Vec2, motions: readonly PlatformTickMotion[], time: Fraction): ObjectId | undefined {
  return pointSupportedByPlatform(room, fraction(BigInt(pos.x)), fraction(BigInt(pos.y)), motions, time);
}

function roundedFraction(value: Fraction): number {
  const negative = value.n < 0n, absolute = negative ? -value.n : value.n;
  const rounded = (absolute * 2n + value.d) / (2n * value.d);
  return Number(negative ? -rounded : rounded);
}

function pathPoint(path: FixedMotion, time: Fraction): { x: Fraction; y: Fraction } {
  return { x: pointOnPath(path, time, "x"), y: pointOnPath(path, time, "y") };
}

/** Add exact platform carry to a walking path, attaching on deck entry and detaching on deck exit. */
function closedWindow(from: Fraction, to: Fraction, size: number): TimeWindow | null {
  const upper = fraction(BigInt(size));
  const slope = subtract(to, from);
  if (!slope.n) return compareFractions(from, ZERO_FRACTION) >= 0 && compareFractions(from, upper) <= 0
    ? [ZERO_FRACTION, ONE_FRACTION] : null;
  const near = divide(subtract(ZERO_FRACTION, from), slope);
  const far = divide(subtract(upper, from), slope);
  const enter = max(ZERO_FRACTION, min(near, far));
  const leave = min(ONE_FRACTION, max(near, far));
  return compareFractions(enter, leave) < 0 ? [enter, leave] : null;
}

/** Add platform displacement to each attached portion of the walking path. */
export function resolvePlatformMotion(room: RoomDefinition, path: FixedMotion, motions: readonly PlatformTickMotion[], priorRide?: ObjectId): FixedMotion {
  if (!room.platforms?.length || !motions.length) return path;
  const deckSizes = new Map(room.platforms.map(deck => [deck.id, {
    x: deck.rect.right - deck.rect.left, y: deck.rect.bottom - deck.rect.top,
  }]));
  const cuts = [ZERO_FRACTION, path.stopFraction, ONE_FRACTION,
    ...(path.segments ?? []).flatMap(segment => [segment.start, segment.end]),
    ...motions.map(motion => motion.end)].sort(compareFractions);
  const times = cuts.filter((time, index) => index === 0 || compareFractions(time, cuts[index - 1]!) !== 0);
  const detached = new Set<ObjectId>();
  const startDeck = platformAtPose(room, path.from, motions, ZERO_FRACTION);
  let rider = motions.find(deck => deck.id === (priorRide === startDeck ? priorRide : startDeck));
  let carry = { x: ZERO_FRACTION, y: ZERO_FRACTION };
  let position = path.from;
  const segments: MotionSegment[] = [];
  const rides: RideSegment[] = [];

  const contactWindow = (deck: PlatformTickMotion, from: Fraction, to: Fraction, attached: boolean): TimeWindow | null => {
    const size = deckSizes.get(deck.id)!;
    const relative = (time: Fraction, axis: "x" | "y") => subtract(
      add(pointOnPath(path, time, axis), carry[axis]), platformOrigin(deck, attached ? from : time, axis));
    const x = closedWindow(relative(from, "x"), relative(to, "x"), size.x);
    const y = closedWindow(relative(from, "y"), relative(to, "y"), size.y);
    if (!x || !y) return null;
    const enter = max(x[0], y[0]), leave = min(x[1], y[1]);
    return compareFractions(enter, leave) < 0 ? [enter, leave] : null;
  };

  const append = (start: Fraction, end: Fraction, deck?: PlatformTickMotion) => {
    if (compareFractions(start, end) >= 0) return;
    if (deck) {
      carry = {
        x: add(carry.x, subtract(platformOrigin(deck, end, "x"), platformOrigin(deck, start, "x"))),
        y: add(carry.y, subtract(platformOrigin(deck, end, "y"), platformOrigin(deck, start, "y"))),
      };
      const ride = rideSegment(deck, start, end);
      if (ride) rides.push(ride);
    }
    const destination = {
      x: roundedFraction(add(pointOnPath(path, end, "x"), carry.x)),
      y: roundedFraction(add(pointOnPath(path, end, "y"), carry.y)),
    };
    segments.push({ from: position, to: destination, start, end });
    position = destination;
  };

  for (let i = 1; i < times.length; i++) {
    let start = times[i - 1]!;
    const end = times[i]!;
    while (compareFractions(start, end) < 0) {
      const at = (local: Fraction) => add(start, multiply(local, subtract(end, start)));
      if (rider) {
        const interval = contactWindow(rider, start, end, true);
        const leave = interval && interval[0].n === 0n ? at(interval[1]) : start;
        append(start, leave, rider);
        start = leave;
        if (compareFractions(leave, end) === 0) break;
        detached.add(rider.id);
        rider = undefined;
        continue;
      }

      let boarding: { time: Fraction; deck: PlatformTickMotion } | undefined;
      for (const deck of motions) {
        if (detached.has(deck.id)) continue;
        const interval = contactWindow(deck, start, end, false);
        if (!interval) continue;
        const time = at(interval[0]);
        if (!boarding || compareFractions(time, boarding.time) < 0) boarding = { time, deck };
      }
      if (!boarding) {
        append(start, end);
        break;
      }
      append(start, boarding.time);
      start = boarding.time;
      rider = boarding.deck;
    }
  }
  if (!rides.length) return path;
  const lastMotion = [...segments].reverse().find(segment => segment.from.x !== segment.to.x || segment.from.y !== segment.to.y);
  return { from: path.from, to: position, stopFraction: lastMotion?.end ?? ZERO_FRACTION, segments, rides };
}

/** Validate recorded platform carry against the authored trajectory and continuous support. */
export function firstInvalidRide(room: RoomDefinition, path: FixedMotion, motions: readonly PlatformTickMotion[]): { readonly fraction: Fraction; readonly platformId: ObjectId } | null {
  const rounding = room.coordinateScale && room.coordinateScale > 1 ? 1n : 0n;
  for (const ride of path.rides ?? []) {
    const motion = motions.find(item => item.id === ride.platformId);
    const platform = room.platforms?.find(item => item.id === ride.platformId);
    if (!motion || !platform || compareFractions(ride.start, ZERO_FRACTION) < 0 || compareFractions(ride.end, ONE_FRACTION) > 0 ||
      compareFractions(ride.start, ride.end) >= 0)
      return { fraction: ride.start, platformId: ride.platformId };
    const from = { x: interpolatePlatform(motion, ride.start).x - motion.from.x, y: interpolatePlatform(motion, ride.start).y - motion.from.y };
    const to = { x: interpolatePlatform(motion, ride.end).x - motion.from.x, y: interpolatePlatform(motion, ride.end).y - motion.from.y };
    if (from.x !== ride.from.x || from.y !== ride.from.y || to.x !== ride.to.x || to.y !== ride.to.y)
      return { fraction: ride.start, platformId: ride.platformId };
    const width = platform.rect.right - platform.rect.left, height = platform.rect.bottom - platform.rect.top;
    const cuts = [ride.start, ride.end, motion.end,
      ...(path.segments ?? []).flatMap(segment => [segment.start, segment.end])]
      .filter(value => compareFractions(value, ride.start) >= 0 && compareFractions(value, ride.end) <= 0)
      .sort(compareFractions);
    const base = [...cuts];
    const addRoot = (a: Fraction, b: Fraction, edge: bigint, start: Fraction, end: Fraction) => {
      const slope = subtract(b, a);
      if (!slope.n) return;
      const local = divide(subtract(fraction(edge), a), slope);
      if (compareFractions(local, ZERO_FRACTION) > 0 && compareFractions(local, ONE_FRACTION) < 0)
        cuts.push(add(start, multiply(local, subtract(end, start))));
    };
    for (let i = 1; i < base.length; i++) {
      const start = base[i - 1]!, end = base[i]!;
      for (const axis of ["x", "y"] as const) {
        const relativeStart = subtract(pointOnPath(path, start, axis), platformOrigin(motion, start, axis));
        const relativeEnd = subtract(pointOnPath(path, end, axis), platformOrigin(motion, end, axis));
        addRoot(relativeStart, relativeEnd, -rounding, start, end);
        addRoot(relativeStart, relativeEnd, BigInt(axis === "x" ? width : height) + rounding, start, end);
      }
    }
    cuts.sort(compareFractions);
    const unique = cuts.filter((value, index) => index === 0 || compareFractions(value, cuts[index - 1]!) !== 0);
    for (let i = 1; i < unique.length; i++) {
      const at = midpoint(unique[i - 1]!, unique[i]!);
      const p = pathPoint(path, at), left = platformOrigin(motion, at, "x"), top = platformOrigin(motion, at, "y");
      if (compareFractions(p.x, subtract(left, fraction(rounding))) < 0 ||
        compareFractions(p.x, add(left, fraction(BigInt(width) + rounding))) > 0 ||
        compareFractions(p.y, subtract(top, fraction(rounding))) < 0 ||
        compareFractions(p.y, add(top, fraction(BigInt(height) + rounding))) > 0)
        return { fraction: unique[i - 1]!, platformId: ride.platformId };
    }
  }
  return null;
}

export function stationary(x: number, y: number): FixedMotion {
  const position = { x, y };
  return { from: position, to: position, stopFraction: ZERO_FRACTION };
}

const fixedOrigin = stationary(0, 0);

export function firstSolidPenetration(path: FixedMotion, footprint: Rect, solid: Rect): Fraction | null {
  return firstPositiveOverlap(path, footprint, fixedOrigin, solid);
}

export function firstForbiddenPassagePenetration(
  path: FixedMotion, footprint: Rect, passage: Rect, allowed: Exclude<Direction, "idle">,
): Fraction | null {
  const { from, to } = path;
  if (from.x === to.x && from.y === to.y) return null;
  return passageAllows(to.x - from.x, to.y - from.y, allowed) ? null : firstSolidPenetration(path, footprint, passage);
}

export interface Contact {
  readonly fraction: Fraction;
  readonly first: AvatarMotion;
  readonly second: AvatarMotion;
}

export function firstPairConflict(room: RoomDefinition, paths: readonly AvatarMotion[]): Contact | null {
  const sorted = [...paths].sort((a, b) => a.id - b.id);
  const boxes = sorted.map(path => pairHitbox(
    avatarFootprint({ id: path.id, role: path.role, position: path.path.from }, room),
    room.movement.pairInset,
  ));
  let best: Contact | null = null;
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const first = sorted[i];
      const second = sorted[j];
      const hit = firstPositiveOverlap(first.path, boxes[i], second.path, boxes[j]);
      if (hit && (!best || compareFractions(hit, best.fraction) < 0)) best = { fraction: hit, first, second };
    }
  }
  return best;
}

export function directionAxes(direction: Direction): { x: number; y: number } {
  return { x: direction.includes("east") ? 1 : direction.includes("west") ? -1 : 0,
    y: direction.includes("south") ? 1 : direction.includes("north") ? -1 : 0 };
}

function passageAllows(dx: number, dy: number, allowed: string): boolean {
  return allowed === "east" ? dx > 0 : allowed === "west" ? dx < 0 : allowed === "south" ? dy > 0 : dy < 0;
}

export function resolveLiveMotion(
  room: RoomDefinition, pose: AvatarPose, direction: Direction, solids: readonly Solid[], carrying = false,
): FixedMotion {
  const { x, y } = pose.position;
  const axes = directionAxes(direction);
  if (!axes.x && !axes.y) return stationary(x, y);
  const speed = axes.x && axes.y ? Math.round(room.movement.speed / Math.SQRT2) : room.movement.speed;
  const dx = axes.x * speed, dy = axes.y * speed;
  const box = avatarFootprint(pose, room);
  const forbidden = room.passages.filter(passage => !passageAllows(dx, dy, passage.allowedDirection) ||
    (carrying && passage.emptyHands === true));
  const obstacles = [...solids, ...forbidden].sort((a, b) => a.id.localeCompare(b.id));
  const proposed: FixedMotion = { from: pose.position, to: { x: x + dx, y: y + dy }, stopFraction: ONE_FRACTION };
  let stop = ONE_FRACTION;
  for (const obstacle of obstacles) {
    const hit = firstSolidPenetration(proposed, box, obstacle.rect);
    if (hit && compareFractions(hit, stop) < 0) stop = hit;
  }
  if (!stop.n) return stationary(x, y);
  const endpoint = { x: x + Number(BigInt(dx) * stop.n / stop.d), y: y + Number(BigInt(dy) * stop.n / stop.d) };
  if (endpoint.x === x && endpoint.y === y) return stationary(x, y);
  const result = { from: pose.position, to: endpoint, stopFraction: stop };
  // Integer rounding must never redirect a clipped segment through another solid.
  if (obstacles.some(obstacle => firstSolidPenetration(result, box, obstacle.rect))) return stationary(x, y);
  return result;
}
