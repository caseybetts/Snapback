import type { RoomAsset } from "./levels.js";
import type { Rect } from "./types.js";
import { overlapsInterior } from "./geometry.js";

/** Extend each room's original start/finish lanes to the outside edge. */
export function withEdgeDoors(room: RoomAsset): RoomAsset {
  const { bounds, movement } = room;
  const radius = Math.max(movement.halfWidth, movement.halfHeight) + 100;
  const exitY = (room.exit.rect.top + room.exit.rect.bottom) / 2;
  const entryLane: Rect = { left: bounds.left, right: room.entry.x + radius,
    top: room.entry.y - radius, bottom: room.entry.y + radius };
  // Timed Delivery's powered exit is in the north hub, behind its socket gate.
  // Taking it east would cut a new route through the shutter divider.
  const northExit = room.id === "timed-delivery";
  const exitX = (room.exit.rect.left + room.exit.rect.right) / 2;
  const exitLane: Rect = northExit
    ? { left: exitX - radius, right: exitX + radius, top: bounds.top, bottom: room.exit.rect.bottom }
    : { left: room.exit.rect.left, right: bounds.right, top: exitY - radius, bottom: exitY + radius };
  const subtract = (wall: { id: string; rect: Rect }, cut: Rect) => {
    const r = wall.rect;
    if (!overlapsInterior(r, cut)) return [wall];
    const pieces = [
      { left: r.left, right: r.right, top: r.top, bottom: Math.max(r.top, cut.top) },
      { left: r.left, right: r.right, top: Math.min(r.bottom, cut.bottom), bottom: r.bottom },
      { left: r.left, right: Math.max(r.left, cut.left), top: Math.max(r.top, cut.top), bottom: Math.min(r.bottom, cut.bottom) },
      { left: Math.min(r.right, cut.right), right: r.right, top: Math.max(r.top, cut.top), bottom: Math.min(r.bottom, cut.bottom) },
    ];
    return pieces.filter(rect => rect.left < rect.right && rect.top < rect.bottom)
      .map((rect, i) => ({ id: wall.id + "-edge-" + i, rect }));
  };
  const entryDoor = { id: "entry-doorway", inward: "east" as const,
    rect: { ...entryLane, right: bounds.left + movement.halfWidth * 2 + 8 } };
  const exitDoor = northExit
    ? { id: "exit-doorway", inward: "south" as const, rect: { ...exitLane, bottom: bounds.top + movement.halfHeight * 2 + 8 } }
    : { id: "exit-doorway", inward: "west" as const, rect: { ...exitLane, left: bounds.right - movement.halfWidth * 2 - 8 } };
  return {
    ...room, entryDoor, exitDoor,
    entry: { x: bounds.left + movement.halfWidth + 4, y: room.entry.y },
    exit: { id: room.exit.id, rect: exitDoor.rect },
    walls: room.walls.flatMap(wall => subtract(wall, entryLane)).flatMap(wall => subtract(wall, exitLane)),
    paintPatches: [
      ...(room.paintPatches ?? []),
      ...(room.id === "power-up" ? [{ id: "wet-paint", rect: {
        left: 256, right: 384, top: room.entry.y - radius, bottom: room.entry.y + radius,
      } }] : []),
    ],
    hint: room.id === "power-up" ? room.hint + " Wet paint leaves a trail of your route." : room.hint,
  };
}
