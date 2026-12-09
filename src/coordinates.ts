import type { RoomDefinition, Vec2, Rect } from "./types.js";

export const scalePoint = (point: Vec2, scale: number): Vec2 =>
  Object.freeze({ x: point.x * scale, y: point.y * scale });
export const scaleRect = (rect: Rect, scale: number): Rect => Object.freeze({
  left: rect.left * scale, right: rect.right * scale,
  top: rect.top * scale, bottom: rect.bottom * scale,
});

/** Convert geometry at the asset/presentation boundary, never ticks or IDs. */
export function scaleRoom(room: RoomDefinition, scale: number): RoomDefinition {
  const region = <T extends { rect: Rect }>(value: T): T =>
    Object.freeze({ ...value, rect: scaleRect(value.rect, scale) });
  return Object.freeze({
    ...room, coordinateScale: (room.coordinateScale ?? 1) * scale,
    bounds: scaleRect(room.bounds, scale), entry: scalePoint(room.entry, scale),
    walls: Object.freeze(room.walls.map(region)),
    machine: region(room.machine), exit: region(room.exit),
    portals: Object.freeze((room.portals ?? []).map(portal => Object.freeze({ ...region(portal), output: scalePoint(portal.output, scale) }))),
    pits: Object.freeze((room.pits ?? []).map(region)),
    platforms: Object.freeze((room.platforms ?? []).map(deck => Object.freeze({ ...region(deck),
      end: scalePoint(deck.end, scale), speed: deck.speed * scale }))),
    entryDoor: room.entryDoor ? region(room.entryDoor) : undefined,
    exitDoor: room.exitDoor ? region(room.exitDoor) : undefined,
    paintPatches: Object.freeze((room.paintPatches ?? []).map(region)),
    plates: Object.freeze(room.plates.map(region)), doors: Object.freeze(room.doors.map(region)),
    doorTriggers: Object.freeze((room.doorTriggers ?? []).map(region)),
    passages: Object.freeze(room.passages.map(region)), relays: Object.freeze(room.relays.map(region)),
    bridges: Object.freeze(room.bridges.map(region)), shutters: Object.freeze(room.shutters.map(region)),
    cells: Object.freeze(room.cells.map(cell => Object.freeze({ ...cell, initialPosition: scalePoint(cell.initialPosition, scale) }))),
    sockets: Object.freeze(room.sockets.map(region)),
    movement: Object.freeze(Object.fromEntries(Object.entries(room.movement).map(([key, value]) => [key, value * scale])) as unknown as RoomDefinition["movement"]),
  });
}
