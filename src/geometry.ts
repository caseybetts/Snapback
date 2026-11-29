import type {
  AvatarMotion, AvatarPose, Direction, FixedMotion, Fraction, Rect, RoomDefinition, Solid,
} from "./types.js";

export const ZERO_FRACTION: Fraction = Object.freeze({ n: 0n, d: 1n });
export const ONE_FRACTION: Fraction = Object.freeze({ n: 1n, d: 1n });

export function overlapsInterior(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export function contains(outer: Rect, inner: Rect): boolean {
  return outer.left <= inner.left && outer.top <= inner.top &&
    outer.right >= inner.right && outer.bottom >= inner.bottom;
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
  const movesX = from.x !== to.x;
  const movesY = from.y !== to.y;
  return !(movesX && movesY) && ((movesX || movesY) === (stopFraction.n > 0n));
}

function offsetAt(path: FixedMotion, axis: "x" | "y", time: Fraction): Fraction {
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
  const cuts = [ZERO_FRACTION, a.stopFraction, b.stopFraction, ONE_FRACTION].sort(compareFractions);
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
  const actual = from.x !== to.x ? (to.x > from.x ? "east" : "west") : (to.y > from.y ? "south" : "north");
  return actual === allowed ? null : firstSolidPenetration(path, footprint, passage);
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

export function resolveLiveMotion(
  room: RoomDefinition, pose: AvatarPose, direction: Direction, solids: readonly Solid[],
): FixedMotion {
  const { x, y } = pose.position;
  if (direction === "idle") return stationary(x, y);

  const horizontal = direction === "east" || direction === "west";
  const sign = direction === "east" || direction === "south" ? 1 : -1;
  const speed = room.movement.speed;
  const box = avatarFootprint(pose, room);
  const forbidden = room.passages.filter(passage => passage.allowedDirection !== direction);
  if (forbidden.some(passage => overlapsInterior(box, passage.rect))) return stationary(x, y);
  let distance = speed;
  for (const { rect } of [...solids, ...forbidden]) {
    const inLane = horizontal
      ? box.top < rect.bottom && rect.top < box.bottom
      : box.left < rect.right && rect.left < box.right;
    if (!inLane) continue;
    const gap = horizontal
      ? (sign > 0 ? rect.left - box.right : box.left - rect.right)
      : (sign > 0 ? rect.top - box.bottom : box.top - rect.bottom);
    if (gap >= 0 && gap < distance) distance = gap;
  }

  if (distance === 0) return stationary(x, y);
  return {
    from: pose.position,
    to: { x: x + (horizontal ? sign * distance : 0), y: y + (horizontal ? 0 : sign * distance) },
    stopFraction: distance === speed ? ONE_FRACTION : fraction(BigInt(distance), BigInt(speed)),
  };
}
