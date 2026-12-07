import { avatarFootprint, contains, machineReach, overlapsInterior } from "./geometry.js";
import type { AvatarId, AvatarPose, CellLocation, ItemEvent, ObjectId, ObjectTransfer, Rect, RoomDefinition, Vec2 } from "./types.js";

type CellLocations = Readonly<Record<ObjectId, CellLocation>>;
type ObjectRegion = { readonly id: ObjectId; readonly rect: Rect };

export type InteractionChoice =
  | { readonly kind: "rewind" }
  | { readonly kind: "send"; readonly boothId: ObjectId; readonly itemId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "hold"; readonly itemId: ObjectId; readonly reason: string }
  | { readonly kind: "pickup"; readonly itemId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "install"; readonly itemId: ObjectId; readonly socketId: ObjectId; readonly contact: Vec2 }
  | { readonly kind: "drop"; readonly itemId: ObjectId; readonly position: Vec2; readonly contact: Vec2 }
  | { readonly kind: "none"; readonly reason: string };

export interface InteractionContext {
  readonly transfer?: ObjectTransfer;
  readonly tick: number;
  readonly sendIssue?: (itemId: ObjectId, senderId: AvatarId) => string | undefined;
}

export function objectBoothInReach(room: RoomDefinition, actor: AvatarPose): boolean {
  return !!room.objectBooth && overlapsInterior(avatarFootprint(actor, room), room.objectBooth.rect);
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

function heldCell(room: RoomDefinition, cells: CellLocations, avatarId: AvatarId) {
  return room.cells.find(cell => {
    const location = cells[cell.id];
    return location?.kind === "carried" && location.avatarId === avatarId;
  });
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
    ...room.relays, room.machine, room.exit, ...room.sockets, ...(room.objectBooth ? [room.objectBooth] : []),
  ];
  if (obstacles.some(({ rect }) => overlapsInterior(box, rect))) return false;
  return !Object.values(cells).some(location =>
    location.kind === "ground" && overlapsInterior(box, cellRect(location.position, room.coordinateScale)));
}

export function selectInteraction(room: RoomDefinition, cells: CellLocations, actor: AvatarPose, context?: InteractionContext): InteractionChoice {
  const footprint = avatarFootprint(actor, room);
  const held = heldCell(room, cells, actor.id);
  if (machineReach(room, actor)) {
    if (!held && context?.transfer?.phase === "pending" && context.tick - room.machine.rewindTicks > context.transfer.arrivalTick)
      return { kind: "none", reason: "Too late to reach the cell's arrival. Restart to try again." };
    return held
      ? { kind: "hold", itemId: held.id, reason: "Step outside to drop or use the cell." }
      : { kind: "rewind" };
  }

  const booth = room.objectBooth;
  if (booth && objectBoothInReach(room, actor)) {
    if (!held) return { kind: "none", reason: `Bring the ${booth.accepts} cell to the object booth.` };
    const reason = context?.transfer ? "The object booth has already sent its cell."
      : held.type !== booth.accepts ? `The object booth accepts only ${booth.accepts} cells.`
      : context?.sendIssue?.(held.id, actor.id);
    return reason ? { kind: "hold", itemId: held.id, reason }
      : { kind: "send", boothId: booth.id, itemId: held.id, contact: actor.position };
  }

  if (!held) {
    const reachable: ObjectRegion[] = [];
    for (const cell of room.cells) {
      const location = cells[cell.id];
      if (location?.kind !== "ground") continue;
      const rect = cellRect(location.position, room.coordinateScale);
      if (overlapsInterior(footprint, rect)) reachable.push({ id: cell.id, rect });
    }
    const candidate = closest(actor.position, reachable);
    return candidate
      ? { kind: "pickup", itemId: candidate.id, contact: center(candidate.rect) }
      : { kind: "none", reason: room.cells.length ? "Move near a cell or step inside to rewind." : "Step inside to rewind." };
  }

  const sockets = room.sockets.filter(socket => overlapsInterior(footprint, socket.rect));
  const matching = sockets.filter(socket => socket.accepts === held.type);
  const socket = closest(actor.position, matching.filter(candidate => !socketOccupied(cells, candidate.id)));
  if (socket) return { kind: "install", itemId: held.id, socketId: socket.id, contact: center(socket.rect) };
  if (sockets.length) {
    const reason = matching.length ? "Socket occupied." : "Cell does not match this socket.";
    return { kind: "hold", itemId: held.id, reason };
  }
  return canPlaceCell(room, cells, actor.position)
    ? { kind: "drop", itemId: held.id, position: actor.position, contact: actor.position }
    : { kind: "hold", itemId: held.id, reason: "No clear place to drop the cell." };
}

export function applyItemEvent(room: RoomDefinition, cells: CellLocations, actor: AvatarPose, event: ItemEvent): CellLocations | null {
  const cell = room.cells.find(candidate => candidate.id === event.itemId);
  const location = cells[event.itemId];
  const footprint = avatarFootprint(actor, room);
  if (!cell || !location || machineReach(room, actor)) return null;
  let next: CellLocation;
  switch (event.kind) {
    case "pickup":
      if (location.kind !== "ground" || heldCell(room, cells, actor.id) ||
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
    case "send":
      // A send receipt is handled by the transfer transaction.
      return null;
  }
  return Object.freeze({ ...cells, [event.itemId]: Object.freeze(next) });
}
