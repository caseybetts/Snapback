import { avatarFootprint, contains, machineReach, overlapsInterior } from "./geometry.js";
import type { AvatarId, AvatarPose, CellLocation, CellVersion, ItemEvent, ObjectId, Rect, RoomDefinition, Vec2 } from "./types.js";

type CellLocations = Readonly<Record<ObjectId, CellLocation>>;
type CellVersions = Readonly<Record<ObjectId, CellVersion>>;
type ObjectRegion = { readonly id: ObjectId; readonly rect: Rect };

export type InteractionChoice =
  | { readonly kind: "rewind"; readonly itemId?: ObjectId }
  | { readonly kind: "portal"; readonly portalId: ObjectId; readonly itemId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "hold"; readonly itemId: ObjectId; readonly reason: string }
  | { readonly kind: "pickup"; readonly itemId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "install"; readonly itemId: ObjectId; readonly socketId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "drop"; readonly itemId: ObjectId; readonly position: Vec2; readonly contact: Vec2 }
  | { readonly kind: "none"; readonly reason: string };

export function cellDefinition(room: RoomDefinition, itemId: ObjectId, versions?: CellVersions) {
  const baseId = Object.hasOwn(versions ?? {}, itemId) ? versions![itemId]!.baseId : itemId;
  return room.cells.find(cell => cell.id === baseId);
}

export function heldItemId(cells: CellLocations, avatarId: AvatarId): ObjectId | undefined {
  return Object.keys(cells).find(id => {
    const location = cells[id];
    return location?.kind === "carried" && location.avatarId === avatarId;
  });
}

const CELL_HALF_SIZE = 32;

export function cellRect(position: Vec2, scale = 1): Rect {
  return {
    left: position.x - CELL_HALF_SIZE * scale, right: position.x + CELL_HALF_SIZE * scale,
    top: position.y - CELL_HALF_SIZE * scale, bottom: position.y + CELL_HALF_SIZE * scale,
  };
}

function center(rect: Rect): Vec2 {
  return {
    x: rect.left + (rect.right - rect.left) / 2,
    y: rect.top + (rect.bottom - rect.top) / 2,
  };
}

function socketOccupied(cells: CellLocations, socketId: ObjectId): boolean {
  return Object.values(cells).some(location => location.kind === "installed" && location.socketId === socketId);
}

function distanceTwice(position: Vec2, rect: Rect): bigint {
  const dx = 2n * BigInt(position.x) - BigInt(rect.left) - BigInt(rect.right);
  const dy = 2n * BigInt(position.y) - BigInt(rect.top) - BigInt(rect.bottom);
  return (dx < 0n ? -dx : dx) + (dy < 0n ? -dy : dy);
}

function closest<T extends ObjectRegion>(position: Vec2, candidates: readonly T[]): T | undefined {
  return candidates.slice().sort((left, right) => {
    const leftDistance = distanceTwice(position, left.rect);
    const rightDistance = distanceTwice(position, right.rect);
    if (leftDistance !== rightDistance) return leftDistance < rightDistance ? -1 : 1;
    return left.id < right.id ? -1 : Number(left.id !== right.id);
  })[0];
}

export function canPlaceCell(room: RoomDefinition, cells: CellLocations, position: Vec2): boolean {
  if (!Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y)) return false;
  const box = cellRect(position, room.coordinateScale);
  if (!Object.values(box).every(Number.isSafeInteger) || !contains(room.bounds, box)) return false;
  const obstacles = [
    ...room.walls, ...room.doors, ...room.passages, ...room.bridges, ...room.shutters,
    ...room.relays, room.machine, room.exit, ...room.sockets, ...(room.portals ?? []), ...(room.pits ?? []),
  ];
  if (obstacles.some(({ rect }) => overlapsInterior(box, rect))) return false;
  return !Object.values(cells).some(location =>
    location.kind === "ground" && overlapsInterior(box, cellRect(location.position, room.coordinateScale)));
}

export function selectInteraction(room: RoomDefinition, cells: CellLocations, actor: AvatarPose, versions?: CellVersions): InteractionChoice {
  const footprint = avatarFootprint(actor, room);
  const itemId = heldItemId(cells, actor.id);
  const heldType = itemId === undefined ? undefined : cellDefinition(room, itemId, versions)?.type;
  if (machineReach(room, actor)) {
    return itemId === undefined ? { kind: "rewind" } : { kind: "rewind", itemId };
  }

  const portal = (room.portals ?? []).find(candidate => overlapsInterior(footprint, candidate.rect));
  if (portal) {
    if (itemId === undefined) return { kind: "none", reason: `Bring a ${portal.accepts} cell to the portal.` };
    if (heldType !== portal.accepts)
      return { kind: "hold", itemId, reason: `The portal accepts only ${portal.accepts} cells.` };
    if (!canPlaceCell(room, cells, portal.output)) return { kind: "hold", itemId, reason: "The portal output is occupied." };
    return { kind: "portal", portalId: portal.id, itemId, contact: actor.position };
  }

  if (itemId === undefined) {
    const reachable: ObjectRegion[] = [];
    for (const [id, location] of Object.entries(cells)) {
      if (location?.kind !== "ground") continue;
      const rect = cellRect(location.position, room.coordinateScale);
      if (overlapsInterior(footprint, rect)) reachable.push({ id, rect });
    }
    const candidate = closest(actor.position, reachable);
    return candidate
      ? { kind: "pickup", itemId: candidate.id, contact: center(candidate.rect) }
      : { kind: "none", reason: room.cells.length ? "Move near a cell or step inside to rewind." : "Step inside to rewind." };
  }

  const sockets = room.sockets.filter(socket => overlapsInterior(footprint, socket.rect));
  const matching = sockets.filter(socket => socket.accepts === heldType);
  const socket = closest(actor.position, matching.filter(candidate => !socketOccupied(cells, candidate.id)));
  if (socket) return { kind: "install", itemId, socketId: socket.id, contact: center(socket.rect) };
  if (sockets.length) {
    const reason = matching.length ? "Socket occupied." : "Cell does not match this socket.";
    return { kind: "hold", itemId, reason };
  }
  return canPlaceCell(room, cells, actor.position)
    ? { kind: "drop", itemId, position: actor.position, contact: actor.position }
    : { kind: "hold", itemId, reason: "No clear place to drop the cell." };
}

export function applyItemEvent(room: RoomDefinition, cells: CellLocations, actor: AvatarPose, event: ItemEvent, versions?: CellVersions): CellLocations | null {
  const cell = cellDefinition(room, event.itemId, versions);
  const location = cells[event.itemId];
  const footprint = avatarFootprint(actor, room);
  if (!cell || !location || machineReach(room, actor)) return null;
  let next: CellLocation;
  switch (event.kind) {
    case "pickup":
      if (location.kind !== "ground" || heldItemId(cells, actor.id) !== undefined ||
          !overlapsInterior(footprint, cellRect(location.position, room.coordinateScale))) return null;
      next = { kind: "carried", avatarId: actor.id };
      break;
    case "drop":
      if (location.kind !== "carried" || location.avatarId !== actor.id ||
          event.position.x !== actor.position.x || event.position.y !== actor.position.y ||
          !canPlaceCell(room, cells, event.position)) return null;
      next = { kind: "ground", position: Object.freeze({ ...event.position }) };
      break;
    case "install": {
      const socket = room.sockets.find(candidate => candidate.id === event.socketId);
      if (location.kind !== "carried" || location.avatarId !== actor.id ||
          !socket || socket.accepts !== cell.type || socketOccupied(cells, socket.id) ||
          !overlapsInterior(footprint, socket.rect)) return null;
      next = { kind: "installed", socketId: socket.id };
      break;
    }
    case "portal": {
      const portal = room.portals?.find(candidate => candidate.id === event.portalId);
      if (!portal || cell.type !== portal.accepts || location.kind !== "carried" || location.avatarId !== actor.id ||
        event.contact.x !== actor.position.x || event.contact.y !== actor.position.y ||
        !overlapsInterior(footprint, portal.rect) || !canPlaceCell(room, cells, portal.output)) return null;
      next = { kind: "ground", position: portal.output };
      break;
    }
  }
  return Object.freeze({ ...cells, [event.itemId]: Object.freeze(next) });
}
