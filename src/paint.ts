import { avatarFootprint, overlapsInterior } from "./geometry.js";
import type { AvatarMotion, AvatarPose, PaintMark, PaintState, RoomDefinition, RoomSnapshot } from "./types.js";

function roundedLength(dx: number, dy: number): number {
  const squared = BigInt(dx) ** 2n + BigInt(dy) ** 2n;
  if (!squared) return 0;
  let root = squared, next = (root + 1n) / 2n;
  while (next < root) { root = next; next = (root + squared / root) / 2n; }
  return Number(squared - root * root > (root + 1n) ** 2n - squared ? root + 1n : root);
}

export function resolvePaint(
  room: RoomDefinition, prior: RoomSnapshot, avatars: readonly AvatarPose[], motions: readonly AvatarMotion[] = [],
): Pick<RoomSnapshot, "paint" | "paintMarks"> {
  const paint: Record<number, PaintState> = Object.create(null);
  const marks: PaintMark[] = [];
  const spacing = 64 * (room.coordinateScale ?? 1);
  const activeIds = new Set(avatars.map(avatar => avatar.id));
  const processed = new Map(avatars.map(avatar => [avatar.id, avatar]));
  for (const motion of motions) if (!processed.has(motion.id)) {
    processed.set(motion.id, { id: motion.id, role: motion.role, position: motion.path.to });
  }
  for (const avatar of [...processed.values()].sort((a, b) => a.id - b.id)) {
    let state = { ...(prior.paint?.[avatar.id] ?? { percent: 0, distance: 0, rightFoot: false }) };
    const motion = motions.find(value => value.id === avatar.id)?.path;
    if (motion) {
      const pathSegments = motion.segments?.length ? motion.segments : [{ from: motion.from, to: motion.to, start: { n: 0n, d: 1n }, end: { n: 1n, d: 1n } }];
      for (const pathSegment of pathSegments) {
        const from = pathSegment.from, dx = pathSegment.to.x - from.x, dy = pathSegment.to.y - from.y;
        const length = roundedLength(dx, dy);
        const cuts = new Set<number>([0, 1]);
        const intervals: { start: number; end: number }[] = [];
        for (const patch of room.paintPatches ?? []) {
          const r = patch.rect, half = room.movement;
          let start = 0, end = 1;
          for (const [origin, delta, low, high] of [
            [from.x, dx, r.left - half.halfWidth, r.right + half.halfWidth],
            [from.y, dy, r.top - half.halfHeight, r.bottom + half.halfHeight],
          ]) {
            if (!delta) { if (origin <= low || origin >= high) end = -1; }
            else { const a = (low - origin) / delta, b = (high - origin) / delta;
              start = Math.max(start, Math.min(a, b)); end = Math.min(end, Math.max(a, b)); }
          }
          if (start < end) { intervals.push({ start, end }); cuts.add(start); cuts.add(end); }
        }
        const ordered = [...cuts].sort((a, b) => a - b);
        for (let i = 1; i < ordered.length; i++) {
          const start = ordered[i - 1]!, end = ordered[i]!;
          const middle = (start + end) / 2;
          if (intervals.some(interval => middle > interval.start && middle < interval.end)) {
            state.percent = 100; state.distance = 0;
            continue;
          }
          const segmentStart = Math.round(length * start), segmentEnd = Math.round(length * end);
          let traveled = segmentStart;
          while (state.percent && state.distance + segmentEnd - traveled >= spacing) {
            traveled += spacing - state.distance;
            const fraction = length ? traveled / length : 0;
            marks.push(Object.freeze({ ownerId: avatar.id,
              position: Object.freeze({ x: Math.round(from.x + dx * fraction), y: Math.round(from.y + dy * fraction) }),
              angle: Math.atan2(dy, dx), rightFoot: state.rightFoot }));
            state.percent--; state.distance = 0; state.rightFoot = !state.rightFoot;
          }
          state.distance = state.percent ? state.distance + segmentEnd - traveled : 0;
        }
      }
    }
    if ((room.paintPatches ?? []).some(patch => overlapsInterior(avatarFootprint(avatar, room), patch.rect))) {
      state.percent = 100; state.distance = 0;
    }
    if (activeIds.has(avatar.id)) paint[avatar.id] = Object.freeze(state);
  }
  return { paint: Object.freeze(paint), paintMarks: marks.length
    ? Object.freeze({ previous: prior.paintMarks, marks: Object.freeze(marks) }) : prior.paintMarks };
}
