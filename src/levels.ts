import { scaleRoom } from "./coordinates.js";
import { POSITION_SCALE, type CardinalDirection } from "./types.js";
import {
  TICK_RATE, type CellDefinition, type CellLocation, type Diagnostic, type MovementConfig, type ObjectBooth, type ObjectId, type Rect, type Region, type SocketDefinition,
  type Result, type RoomDefinition, type Solid, type ValidatedLevelPack, type Vec2,
} from "./types.js";
import { contains, overlapsInterior } from "./geometry.js";
import { canPlaceCell } from "./interactions.js";

export interface RoomAsset {
  entryDoor?: Region & { inward: CardinalDirection };
  exitDoor?: Region & { inward: CardinalDirection };
  paintPatches?: readonly Region[];
  id: string;
  title: string;
  hint: string;
  bounds: Rect;
  walls: readonly Region[];
  entry: Vec2;
  machine: Region & { activationCenter: Vec2; rewindSeconds: number };
  objectBooth?: ObjectBooth;
  exit: Region;
  plates: readonly (Region & { doorId: string })[];
  doors: readonly (Region & { initialOpen: boolean })[];
  passages?: readonly (Region & { allowedDirection: CardinalDirection })[];
  relays?: readonly (Region & { doorId: string })[];
  bridges?: readonly Region[];
  shutters?: readonly (Region & { periodTicks: number; openTicks: number; phaseOffsetTicks: number })[];
  cells?: readonly CellDefinition[];
  sockets?: readonly SocketDefinition[];
  movement: MovementConfig;
}

export interface LevelPackAsset {
  order: readonly string[];
  rooms: Readonly<Record<string, RoomAsset>>;
}

class InvalidField extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
  }
}

function requireValue(condition: unknown, field: string, message: string): asserts condition {
  if (!condition) throw new InvalidField(field, message);
}

function record(value: unknown, field: string): Record<string, unknown> {
  requireValue(value !== null && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)), field, "Expected an object.");
  return value as Record<string, unknown>;
}

function identifier(value: unknown, field: string): string {
  requireValue(typeof value === "string" && value.trim().length > 0, field, "Expected nonempty text.");
  return value;
}

function integer(value: unknown, field: string): number {
  requireValue(typeof value === "number" && Number.isSafeInteger(value), field, "Expected a safe integer.");
  return value;
}

function array(value: unknown, field: string): unknown[] {
  requireValue(Array.isArray(value), field, "Expected a list.");
  return value;
}

function exactTicks(seconds: number, hz: number): number | undefined {
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  // Preserve canonical tick quotients such as 1 / 60, whose shortest decimal
  // representation is not itself an exact rational multiple of the tick rate.
  const quotientTicks = seconds * hz;
  if (Number.isSafeInteger(quotientTicks) && quotientTicks > 0 && quotientTicks / hz === seconds) {
    return quotientTicks;
  }
  // Interpret the authored Number using its shortest round-trip decimal form.
  // This avoids binary floating-point noise (for example, 2.05 * 60) without
  // admitting nearby decimal values that are not exact tick durations.
  const match = /^([0-9]+)(?:\.([0-9]*))?(?:e([+-]?[0-9]+))?$/i.exec(seconds.toString());
  if (!match) return undefined;
  const fraction = match[2] ?? "";
  const exponent = Number(match[3] ?? 0) - fraction.length;
  let numerator = BigInt(match[1] + fraction) * BigInt(hz);
  if (exponent >= 0) {
    numerator *= 10n ** BigInt(exponent);
  } else {
    const divisor = 10n ** BigInt(-exponent);
    if (numerator % divisor !== 0n) return undefined;
    numerator /= divisor;
  }
  if (numerator <= 0n || numerator > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return Number(numerator);
}

function rect(value: unknown, field: string): Rect {
  const raw = record(value, field);
  const output = Object.freeze({
    left: integer(raw.left, field + ".left"),
    top: integer(raw.top, field + ".top"),
    right: integer(raw.right, field + ".right"),
    bottom: integer(raw.bottom, field + ".bottom"),
  });
  requireValue(output.left < output.right && output.top < output.bottom, field, "Expected positive area.");
  return output;
}

function point(value: unknown, field: string): Vec2 {
  const raw = record(value, field);
  return Object.freeze({ x: integer(raw.x, field + ".x"), y: integer(raw.y, field + ".y") });
}

function footprint(center: Vec2, movement: MovementConfig, field: string): Rect {
  return rect({
    left: center.x - movement.halfWidth, right: center.x + movement.halfWidth,
    top: center.y - movement.halfHeight, bottom: center.y + movement.halfHeight,
  }, field);
}

function perimeter(bounds: Rect, speed: number): readonly Solid[] {
  const { left, right, top, bottom } = bounds;
  const west = integer(left - speed, "bounds.left");
  const east = integer(right + speed, "bounds.right");
  const north = integer(top - speed, "bounds.top");
  const south = integer(bottom + speed, "bounds.bottom");
  return [
    { id: "boundary-north", kind: "wall", rect: { left: west, right: east, top: north, bottom: top } },
    { id: "boundary-south", kind: "wall", rect: { left: west, right: east, top: bottom, bottom: south } },
    { id: "boundary-west", kind: "wall", rect: { left: west, right: left, top, bottom } },
    { id: "boundary-east", kind: "wall", rect: { left: right, right: east, top, bottom } },
  ].map(wall => Object.freeze({ ...wall, kind: "wall" as const, rect: Object.freeze(wall.rect) }));
}

function parseRoom(raw: unknown, roomId: string, hz: number): RoomDefinition {
  const room = record(raw, "room");
  requireValue(room.id === roomId, "id", "Room ID must match its key.");
  const bounds = rect(room.bounds, "bounds");
  requireValue(Number.isSafeInteger(bounds.right - bounds.left) &&
    Number.isSafeInteger(bounds.bottom - bounds.top), "bounds", "Room dimensions must be safe integers.");
  const config = record(room.movement, "movement");
  const movement = Object.freeze({
    speed: integer(config.speed, "movement.speed"),
    halfWidth: integer(config.halfWidth, "movement.halfWidth"),
    halfHeight: integer(config.halfHeight, "movement.halfHeight"),
    pairInset: integer(config.pairInset, "movement.pairInset"),
  });
  requireValue(movement.speed > 0 && movement.halfWidth > 0 && movement.halfHeight > 0,
    "movement", "Speed and avatar half dimensions must be positive.");
  requireValue(movement.pairInset >= 0 && movement.pairInset < Math.min(movement.halfWidth, movement.halfHeight),
    "movement.pairInset", "Inset must be smaller than both avatar half dimensions.");

  const boundaryWalls = perimeter(bounds, movement.speed);
  const ids = new Set(boundaryWalls.map(wall => wall.id));
  const region = (value: unknown, field: string): Region => {
    const rawRegion = record(value, field);
    const id = identifier(rawRegion.id, field + ".id");
    requireValue(!ids.has(id), field + ".id", "Object IDs must be unique.");
    ids.add(id);
    const regionRect = rect(rawRegion.rect, field + ".rect");
    requireValue(contains(bounds, regionRect), field + ".rect", "Object is outside the room.");
    return { id, rect: regionRect };
  };

  const interior = array(room.walls, "walls").map((wall, index): Solid =>
    Object.freeze({ ...region(wall, "walls." + index), kind: "wall" }));
  const walls = Object.freeze([...boundaryWalls, ...interior]);
  const doors = Object.freeze(array(room.doors, "doors").map((door, index) => {
    const field = "doors." + index;
    const open = record(door, field).initialOpen;
    requireValue(typeof open === "boolean", field + ".initialOpen", "Expected a boolean door state.");
    return Object.freeze({ ...region(door, field), initialOpen: open });
  }));
  const doorById = new Map(doors.map(door => [door.id, door]));
  const plates = Object.freeze(array(room.plates, "plates").map((plate, index) => {
    const field = "plates." + index;
    const doorId = identifier(record(plate, field).doorId, field + ".doorId");
    const door = doorById.get(doorId);
    requireValue(door, field + ".doorId", "Plate must link to an existing door.");
    requireValue(!door.initialOpen, field + ".doorId", "A plate-operated door must start closed in the empty room.");
    return Object.freeze({ ...region(plate, field), doorId });
  }));

  const passages = Object.freeze((room.passages === undefined ? [] : array(room.passages, "passages")).map((value, index) => {
    const field = "passages." + index;
    const direction = record(value, field).allowedDirection;
    requireValue(direction === "north" || direction === "south" || direction === "east" || direction === "west",
      field + ".allowedDirection", "Expected a cardinal direction.");
    return Object.freeze({ ...region(value, field), allowedDirection: direction });
  }));
  const relays = Object.freeze((room.relays === undefined ? [] : array(room.relays, "relays")).map((value, index) => {
    const field = "relays." + index;
    const doorId = identifier(record(value, field).doorId, field + ".doorId");
    const door = doorById.get(doorId);
    requireValue(door && !door.initialOpen && !plates.some(plate => plate.doorId === doorId),
      field + ".doorId", "Relay must link to a dedicated, initially closed door.");
    return Object.freeze({ ...region(value, field), doorId });
  }));
  requireValue(new Set(relays.map(relay => relay.doorId)).size === relays.length,
    "relays", "Each relay requires a dedicated door.");
  const bridges = Object.freeze((room.bridges === undefined ? [] : array(room.bridges, "bridges"))
    .map((value, index) => Object.freeze(region(value, "bridges." + index))));
  const shutters = Object.freeze((room.shutters === undefined ? [] : array(room.shutters, "shutters")).map((value, index) => {
    const field = "shutters." + index;
    const rawShutter = record(value, field);
    const periodTicks = integer(rawShutter.periodTicks, field + ".periodTicks");
    const openTicks = integer(rawShutter.openTicks, field + ".openTicks");
    const offset = integer(rawShutter.phaseOffsetTicks, field + ".phaseOffsetTicks");
    requireValue(periodTicks > 1 && openTicks > 0 && openTicks < periodTicks, field,
      "Expected periodTicks > 1 and 0 < openTicks < periodTicks.");
    const phaseOffsetTicks = Number(((BigInt(offset) % BigInt(periodTicks)) + BigInt(periodTicks)) % BigInt(periodTicks));
    return Object.freeze({ ...region(value, field), periodTicks, openTicks, phaseOffsetTicks });
  }));

  const cells = Object.freeze((room.cells === undefined ? [] : array(room.cells, "cells")).map((value, index) => {
    const field = `cells.${index}`;
    const rawCell = record(value, field);
    const id = identifier(rawCell.id, field + ".id");
    requireValue(!ids.has(id), field + ".id", "Object IDs must be unique."); ids.add(id);
    const type = identifier(rawCell.type, field + ".type");
    const initialPosition = point(rawCell.initialPosition, field + ".initialPosition");
    return Object.freeze({ id, type, initialPosition });
  }));
  const socketDoorIds = new Set<ObjectId>();
  const sockets = Object.freeze((room.sockets === undefined ? [] : array(room.sockets, "sockets")).map((value, index) => {
    const field = `sockets.${index}`;
    const rawSocket = record(value, field);
    const socket = region(value, field);
    const accepts = identifier(rawSocket.accepts, field + ".accepts");
    const doorId = identifier(rawSocket.doorId, field + ".doorId");
    const door = doors.find(item => item.id === doorId);
    requireValue(door && !door.initialOpen && !plates.some(item => item.doorId === doorId) && !relays.some(item => item.doorId === doorId) && !socketDoorIds.has(doorId), field + ".doorId", "Socket requires its own initially closed door.");
    socketDoorIds.add(doorId);
    requireValue(cells.some(cell => cell.type === accepts), field + ".accepts", "Socket type must match a room cell.");
    return Object.freeze({ ...socket, accepts, doorId });
  }));
  const machineRaw = record(room.machine, "machine");
  const seconds = machineRaw.rewindSeconds;
  requireValue(typeof seconds === "number", "machine.rewindSeconds", "Expected a duration in seconds.");
  const rewindTicks = exactTicks(seconds, hz);
  requireValue(rewindTicks !== undefined,
    "machine.rewindSeconds", "Duration must convert to a positive whole tick count.");
  const machine = Object.freeze({ ...region(room.machine, "machine"), rewindTicks });
  const exit = Object.freeze(region(room.exit, "exit"));
  requireValue(!overlapsInterior(machine.rect, exit.rect), "exit", "The machine and exit regions overlap.");
  const parseDoorway = (value: unknown, field: string) => {
    const rawDoor = record(value, field);
    const doorway = region(value, field);
    const inward = rawDoor.inward;
    requireValue(inward === "east" || inward === "west" || inward === "north" || inward === "south", field, "Invalid doorway normal.");
    const r = doorway.rect;
    const edge = inward === "east" ? r.left === bounds.left : inward === "west" ? r.right === bounds.right : inward === "south" ? r.top === bounds.top : r.bottom === bounds.bottom;
    const width = inward === "east" || inward === "west" ? r.bottom - r.top : r.right - r.left;
    requireValue(edge && width > 2 * Math.max(movement.halfWidth, movement.halfHeight), field, "Doorway must have a clear edge aperture wider than the avatar.");
    requireValue(!interior.some(wall => overlapsInterior(wall.rect, r)), field, "Doorway corridor is obstructed.");
    return Object.freeze({ ...doorway, inward });
  };
  const entryDoor = room.entryDoor === undefined ? undefined : parseDoorway(room.entryDoor, "entryDoor");
  const exitDoor = room.exitDoor === undefined ? undefined : parseDoorway(room.exitDoor, "exitDoor");
  const paintPatches = Object.freeze((room.paintPatches === undefined ? [] : array(room.paintPatches, "paintPatches"))
    .map((value, index) => Object.freeze(region(value, "paintPatches." + index))));
  const entry = point(room.entry, "entry");
  const entryBox = footprint(entry, movement, "entry");
  requireValue(contains(bounds, entryBox) &&
    !walls.some(wall => overlapsInterior(wall.rect, entryBox)) &&
    !doors.some(door => !door.initialOpen && overlapsInterior(door.rect, entryBox)), "entry", "Entry is obstructed.");
  const landing = footprint(point(machineRaw.activationCenter, "machine.activationCenter"), movement, "machine");
  requireValue(contains(machine.rect, landing) && !walls.some(wall => overlapsInterior(wall.rect, landing)),
    "machine.activationCenter", "Expected a clear pose wholly inside the machine.");
  let objectBooth: ObjectBooth | undefined;
  if (room.objectBooth !== undefined) {
    const field = "objectBooth";
    const rawBooth = record(room.objectBooth, field);
    const booth = region(room.objectBooth, field);
    const accepts = identifier(rawBooth.accepts, field + ".accepts");
    const rewindTicks = integer(rawBooth.rewindTicks, field + ".rewindTicks");
    const output = point(rawBooth.output, field + ".output");
    requireValue(rewindTicks > 0 && rewindTicks < machine.rewindTicks, field + ".rewindTicks",
      "Object travel must be positive and shorter than the avatar rewind.");
    requireValue(cells.some(cell => cell.type === accepts), field + ".accepts", "Object booth type must match a room cell.");
    const r = booth.rect;
    const reach = { left: r.left - 2 * movement.halfWidth, top: r.top - 2 * movement.halfHeight,
      right: r.right + 2 * movement.halfWidth, bottom: r.bottom + 2 * movement.halfHeight };
    requireValue(![...walls, ...doors, ...passages, ...bridges, ...shutters, ...relays, exit].some(o => overlapsInterior(o.rect, r)) &&
      !overlapsInterior(entryBox, r) && ![machine, ...sockets].some(o => overlapsInterior(o.rect, reach)),
      field + ".rect", "Object booth must have clear floor and separate interaction reach from machines and sockets.");
    objectBooth = Object.freeze({ ...booth, accepts, output, rewindTicks });
  }
  for (let index = 0; index < sockets.length; index++) {
    const socket = sockets[index]!;
    requireValue(!walls.some(item => overlapsInterior(item.rect, socket.rect)) && !doors.some(item => overlapsInterior(item.rect, socket.rect)) &&
      !passages.some(item => overlapsInterior(item.rect, socket.rect)) && !bridges.some(item => overlapsInterior(item.rect, socket.rect)) &&
      !shutters.some(item => overlapsInterior(item.rect, socket.rect)) && !relays.some(item => overlapsInterior(item.rect, socket.rect)) &&
      !overlapsInterior(exit.rect, socket.rect) && !overlapsInterior(machine.rect, socket.rect) && !overlapsInterior(entryBox, socket.rect) &&
      !sockets.slice(0, index).some(other => overlapsInterior(other.rect, socket.rect)), `sockets.${index}.rect`, "Socket overlaps an obstacle or another socket.");
  }
  const mechanicRegions = [
    ...passages.map((item, index) => ({ item, field: `passages.${index}` })),
    ...relays.map((item, index) => ({ item, field: `relays.${index}` })),
    ...bridges.map((item, index) => ({ item, field: `bridges.${index}` })),
    ...shutters.map((item, index) => ({ item, field: `shutters.${index}` })),
  ];
  for (let index = 0; index < mechanicRegions.length; index++) {
    const { item, field } = mechanicRegions[index];
    requireValue(!walls.some(wall => overlapsInterior(wall.rect, item.rect)) &&
      !overlapsInterior(entryBox, item.rect) && !overlapsInterior(exit.rect, item.rect) &&
      !overlapsInterior(machine.rect, item.rect), field + ".rect",
    "Mechanic regions cannot overlap walls, entry, exit, or machine.");
    if (field.startsWith("relays.") || field.startsWith("bridges.")) {
      requireValue(item.rect.right - item.rect.left > movement.speed &&
        item.rect.bottom - item.rect.top > movement.speed,
        field + ".rect", "Relay and bridge regions must be larger than one movement step on both axes.");
    }
    for (let other = 0; other < index; other++) {
      requireValue(!overlapsInterior(item.rect, mechanicRegions[other].item.rect), field + ".rect",
        "Moving mechanic regions must be separate.");
    }
  }

  const parsed: RoomDefinition = Object.freeze({
    id: roomId,
    title: identifier(room.title, "title"),
    hint: identifier(room.hint, "hint"),
    bounds, walls, entry, machine, exit, plates, doors, passages, relays, bridges, shutters, cells, sockets, movement, entryDoor, exitDoor, paintPatches, objectBooth,
  });
  const initialCells: Record<ObjectId, CellLocation> = Object.create(null);
  for (const [index, cell] of cells.entries()) {
    requireValue(canPlaceCell(parsed, initialCells, cell.initialPosition),
      `cells.${index}.initialPosition`, `Cell "${cell.id}" has an obstructed starting position.`);
    initialCells[cell.id] = { kind: "ground", position: cell.initialPosition };
  }
  if (objectBooth) requireValue(canPlaceCell(parsed, initialCells, objectBooth.output),
    "objectBooth.output", "Expected clear tray floor separate from initial cells.");
  const scaled = scaleRoom(parsed, POSITION_SCALE);
  const safeGeometry = (value: unknown): boolean => {
    if (typeof value === "number") return Number.isSafeInteger(value);
    if (Array.isArray(value)) return value.every(safeGeometry);
    if (value && typeof value === "object") return Object.values(value).every(safeGeometry);
    return true;
  };
  requireValue(safeGeometry(scaled), "room", "Scaled coordinates exceed the safe integer range.");
  return scaled;
}

export function loadLevelPack(asset: unknown, tickRateHz = TICK_RATE): Result<ValidatedLevelPack, Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  const rooms: RoomDefinition[] = [];
  const report = (error: unknown, roomId?: string) => {
    if (!(error instanceof InvalidField)) throw error;
    diagnostics.push({ code: "invalid-level", message: error.message, field: error.field, roomId });
  };
  try {
    requireValue(Number.isSafeInteger(tickRateHz) && tickRateHz > 0, "tickRateHz", "Invalid tick rate.");
    const root = record(asset, "level pack");
    const byId = record(root.rooms, "rooms");
    const order = array(root.order, "order");
    requireValue(order.length > 0, "order", "The level pack has no rooms.");
    const seen = new Set<string>();
    for (const rawId of order) {
      let roomId: string | undefined;
      try {
        roomId = identifier(rawId, "order");
        requireValue(!seen.has(roomId), "order", "Duplicate room in level order.");
        seen.add(roomId);
        requireValue(Object.hasOwn(byId, roomId), "order", "Room in level order is missing.");
        rooms.push(parseRoom(byId[roomId], roomId, tickRateHz));
      } catch (error) {
        report(error, roomId);
      }
    }
  } catch (error) {
    report(error);
  }
  return diagnostics.length ? { ok: false, error: diagnostics } :
    { ok: true, value: Object.freeze({ rooms: Object.freeze(rooms) }) };
}

export function firstRoom(pack: ValidatedLevelPack): RoomDefinition {
  return pack.rooms[0];
}

export function successor(pack: ValidatedLevelPack, roomId: string):
  | { kind: "room"; room: RoomDefinition }
  | { kind: "complete" }
  | { kind: "error"; diagnostic: Diagnostic } {
  const index = pack.rooms.findIndex(room => room.id === roomId);
  if (index < 0) {
    return { kind: "error", diagnostic: { code: "unknown-room", roomId, message: "Room is absent from the level pack." } };
  }
  const next = pack.rooms[index + 1];
  return next ? { kind: "room", room: next } : { kind: "complete" };
}
