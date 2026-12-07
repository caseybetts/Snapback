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
  const movesX = from.x !== to.x;
  const movesY = from.y !== to.y;
  return (movesX || movesY) === (stopFraction.n > 0n);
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
  room: RoomDefinition, pose: AvatarPose, direction: Direction, solids: readonly Solid[],
): FixedMotion {
  const { x, y } = pose.position;
  const axes = directionAxes(direction);
  if (!axes.x && !axes.y) return stationary(x, y);
  const speed = axes.x && axes.y ? Math.round(room.movement.speed / Math.SQRT2) : room.movement.speed;
  const dx = axes.x * speed, dy = axes.y * speed;
  const box = avatarFootprint(pose, room);
  const forbidden = room.passages.filter(passage => !passageAllows(dx, dy, passage.allowedDirection));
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
