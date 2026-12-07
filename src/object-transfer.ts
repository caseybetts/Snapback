import { avatarFootprint, overlapsInterior } from "./geometry.js";
import { canPlaceCell, cellRect } from "./interactions.js";
import type { AvatarPose, CellLocation, ObjectId, ObjectTransfer, RoomDefinition, RoomSnapshot, Tick, Vec2 } from "./types.js";

type CellLocations = RoomSnapshot["cells"];

export function carriedBy(location: CellLocation | undefined, avatarId: number): boolean {
  return location?.kind === "carried" && location.avatarId === avatarId;
}

export function trayClear(room: RoomDefinition, cells: CellLocations, output: Vec2, avatars: readonly AvatarPose[]): boolean {
  const tray = cellRect(output, room.coordinateScale);
  return canPlaceCell(room, cells, output) &&
    !avatars.some(avatar => overlapsInterior(tray, avatarFootprint(avatar, room)));
}

export function applyObjectArrival(
  room: RoomDefinition, transfer: ObjectTransfer, tick: Tick,
  cells: CellLocations, avatars: readonly AvatarPose[],
): { readonly ok: true; readonly cells: CellLocations } | { readonly ok: false; readonly blockerId: ObjectId; readonly reason: string } {
  if (!avatars.some(avatar => avatar.id === transfer.senderId && avatar.role === "replay") ||
      !carriedBy(cells[transfer.itemId], transfer.senderId)) {
    return { ok: false, blockerId: transfer.itemId, reason: `The recorded sender must still hold the cell at its arrival (tick ${tick}).` };
  }
  if (!trayClear(room, cells, transfer.output, avatars)) {
    return { ok: false, blockerId: transfer.boothId, reason: "The object booth's arrival tray is blocked." };
  }
  const location: CellLocation = Object.freeze({ kind: "ground", position: transfer.output });
  return { ok: true, cells: Object.freeze({ ...cells, [transfer.itemId]: location }) };
}
