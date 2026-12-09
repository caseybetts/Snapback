import { scaleRoom } from "./coordinates.js";
import { POSITION_SCALE, type CardinalDirection } from "./types.js";
import {
  TICK_RATE, type CellDefinition, type CellLocation, type Diagnostic, type DoorTrigger, type MovementConfig, type ObjectPortal, type ObjectId, type PlatformDefinition, type Rect, type Region, type SocketDefinition,
  type Result, type RoomDefinition, type Solid, type ValidatedLevelPack, type Vec2,
} from "./types.js";
import { contains, overlapsInterior } from "./geometry.js";
import { canPlaceCell, cellRect } from "./interactions.js";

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
  portals?: readonly ObjectPortal[];
  pits?: readonly Region[];
  platforms?: readonly PlatformDefinition[];
  exit: Region;
  plates: readonly (Region & { doorId?: string })[];
  doors: readonly (Region & { initialOpen: boolean })[];
  doorTriggers?: readonly DoorTrigger[];
  passages?: readonly (Region & { allowedDirection: CardinalDirection; emptyHands?: boolean })[];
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
  const doorTriggers = Object.freeze((room.doorTriggers === undefined ? [] : array(room.doorTriggers, "doorTriggers"))
    .map((value, index): DoorTrigger => {
      const field = `doorTriggers.${index}`;
      const raw = record(value, field);
      const trigger = region(value, field);
      const doorId = identifier(raw.doorId, field + ".doorId");
      const target = doorById.get(doorId);
      requireValue(target, field + ".doorId", "Trigger must link to an existing door.");
      requireValue(target.initialOpen, field + ".doorId", "Triggered door must start open.");
      requireValue(trigger.rect.right - trigger.rect.left > movement.speed &&
        trigger.rect.bottom - trigger.rect.top > movement.speed, field + ".rect",
      "Trigger must be larger than one movement step on both axes.");
      requireValue(!interior.some(wall => overlapsInterior(wall.rect, trigger.rect)),
        field + ".rect", "Trigger must be clear of walls.");
      const showConnector = raw.showConnector;
      requireValue(showConnector === undefined || typeof showConnector === "boolean",
        field + ".showConnector", "Expected a boolean.");
      return Object.freeze({ ...trigger, doorId, ...(showConnector === undefined ? {} : { showConnector }) });
    }));
  requireValue(new Set(doorTriggers.map(trigger => trigger.doorId)).size === doorTriggers.length,
    "doorTriggers", "Each door may have at most one trigger.");
  const triggeredDoorIds = new Set(doorTriggers.map(trigger => trigger.doorId));
  const plates = Object.freeze(array(room.plates, "plates").map((plate, index) => {
    const field = "plates." + index;
    const rawDoorId = record(plate, field).doorId;
    if (rawDoorId === undefined) return Object.freeze({ ...region(plate, field), doorId: undefined });
    const doorId = identifier(rawDoorId, field + ".doorId");
    const door = doorById.get(doorId);
    requireValue(door, field + ".doorId", "Plate must link to an existing door.");
    requireValue(!door.initialOpen || triggeredDoorIds.has(doorId), field + ".doorId", "A plate-operated door must start closed unless it has a trigger.");
    return Object.freeze({ ...region(plate, field), doorId });
  }));

  const passages = Object.freeze((room.passages === undefined ? [] : array(room.passages, "passages")).map((value, index) => {
    const field = "passages." + index;
    const raw = record(value, field);
    const direction = raw.allowedDirection;
    requireValue(direction === "north" || direction === "south" || direction === "east" || direction === "west",
      field + ".allowedDirection", "Expected a cardinal direction.");
    requireValue(raw.emptyHands === undefined || typeof raw.emptyHands === "boolean", field + ".emptyHands", "Expected a boolean cargo restriction.");
    return Object.freeze({ ...region(value, field), allowedDirection: direction,
      ...(raw.emptyHands === undefined ? {} : { emptyHands: raw.emptyHands }) });
  }));
  const relays = Object.freeze((room.relays === undefined ? [] : array(room.relays, "relays")).map((value, index) => {
    const field = "relays." + index;
    const doorId = identifier(record(value, field).doorId, field + ".doorId");
    const door = doorById.get(doorId);
    requireValue(!triggeredDoorIds.has(doorId), field + ".doorId", "Triggered door cannot also be controlled by a relay.");
    requireValue(door && !door.initialOpen && !plates.some(plate => plate.doorId === doorId),
      field + ".doorId", "Relay must link to a dedicated, initially closed door.");
    return Object.freeze({ ...region(value, field), doorId });
  }));
  requireValue(new Set(relays.map(relay => relay.doorId)).size === relays.length,
    "relays", "Each relay requires a dedicated door.");
  for (const [index, trigger] of doorTriggers.entries()) {
    const field = `doorTriggers.${index}.doorId`;
    requireValue(plates.some(plate => plate.doorId === trigger.doorId), field, "Triggered door requires at least one linked plate.");
    requireValue(!relays.some(relay => relay.doorId === trigger.doorId), field, "Triggered door cannot also be controlled by a relay.");
  }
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
    requireValue(!ids.has(id) && !id.startsWith("@rewind/"), field + ".id", "Cell IDs must be unique and cannot use the rewind namespace."); ids.add(id);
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
    requireValue(!triggeredDoorIds.has(doorId), field + ".doorId", "Triggered door cannot also be controlled by a socket.");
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
  for (const [index, trigger] of doorTriggers.entries()) {
    requireValue(!overlapsInterior(machine.rect, trigger.rect) && !overlapsInterior(exit.rect, trigger.rect),
      `doorTriggers.${index}.rect`, "Trigger must be clear of machine and exit.");
  }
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
  const obstructions = [...walls, ...doors, ...passages, ...bridges, ...shutters, ...relays];
  const pits = Object.freeze((room.pits === undefined ? [] : array(room.pits, "pits"))
    .map((value, index) => Object.freeze(region(value, `pits.${index}`))));
  const floorAnchors = [...plates, ...sockets, machine, exit, ...(entryDoor ? [entryDoor] : []), ...(exitDoor ? [exitDoor] : [])];
  for (const [index, pit] of pits.entries()) {
    requireValue(!overlapsInterior(entryBox, pit.rect) && ![...obstructions, ...floorAnchors, ...pits.slice(0, index)]
      .some(item => overlapsInterior(item.rect, pit.rect)), `pits.${index}.rect`, "Pits must be separate from obstacles, room anchors and other pits.");
  }
  const platformEnvelopes: Rect[] = [];
  const platforms = Object.freeze((room.platforms === undefined ? [] : array(room.platforms, "platforms")).map((value, index): PlatformDefinition => {
    const field = `platforms.${index}`;
    const raw = record(value, field);
    const deck = region(value, field);
    const pitId = identifier(raw.pitId, field + ".pitId");
    const pit = pits.find(candidate => candidate.id === pitId);
    requireValue(pit, field + ".pitId", "Platform must link to an existing pit.");
    const end = point(raw.end, field + ".end");
    const speed = integer(raw.speed, field + ".speed");
    requireValue((end.x !== 0) !== (end.y !== 0), field + ".end", "Platform needs two distinct stops on one axis.");
    requireValue(speed > 0, field + ".speed", "Platform speed must be positive.");
    const plateId = raw.plateId === undefined ? undefined : identifier(raw.plateId, field + ".plateId");
    requireValue(plateId === undefined || plates.some(plate => plate.id === plateId), field + ".plateId", "Control plate does not exist.");
    const start = deck.rect;
    const finish = { left: start.left + end.x, right: start.right + end.x, top: start.top + end.y, bottom: start.bottom + end.y };
    const envelope = { left: Math.min(start.left, finish.left), right: Math.max(start.right, finish.right),
      top: Math.min(start.top, finish.top), bottom: Math.max(start.bottom, finish.bottom) };
    const minDock = end.x ? (end.x > 0 ? start : finish) : (end.y > 0 ? start : finish);
    const maxDock = minDock === start ? finish : start;
    const gap = 32;
    const spansPit = end.x
      ? minDock.left <= pit.rect.left + gap && maxDock.right >= pit.rect.right - gap &&
        envelope.top >= pit.rect.top && envelope.bottom <= pit.rect.bottom
      : minDock.top <= pit.rect.top + gap && maxDock.bottom >= pit.rect.bottom - gap &&
        envelope.left >= pit.rect.left && envelope.right <= pit.rect.right;
    const carry = { left: envelope.left - movement.halfWidth, right: envelope.right + movement.halfWidth,
      top: envelope.top - movement.halfHeight, bottom: envelope.bottom + movement.halfHeight };
    requireValue(spansPit && contains(bounds, carry) && start.right - start.left >= 2 * movement.halfWidth &&
      start.bottom - start.top >= 2 * movement.halfHeight && ![...obstructions, ...floorAnchors, ...pits.filter(o => o !== pit)]
        .some(o => overlapsInterior(o.rect, carry)) && !platformEnvelopes.some(other => overlapsInterior(other, carry)),
      field + ".rect", "Platform must span opposite shores with a clear carry lane and room for the avatar.");
    platformEnvelopes.push(carry);
    return Object.freeze({ ...deck, pitId, end, speed, plateId });
  }));
  for (const [index, plate] of plates.entries()) {
    requireValue(plate.doorId !== undefined || platforms.some(platform => platform.plateId === plate.id),
      `plates.${index}`, "Plate must control a door or platform.");
  }
  const portals = Object.freeze((room.portals === undefined ? [] : array(room.portals, "portals")).map((value, index): ObjectPortal => {
    const field = `portals.${index}`;
    const raw = record(value, field);
    const portal = region(value, field);
    const accepts = identifier(raw.accepts, field + ".accepts");
    const output = point(raw.output, field + ".output");
    requireValue(cells.some(cell => cell.type === accepts), field + ".accepts", "Portal type must match a room cell.");
    requireValue(![...obstructions, ...pits, ...floorAnchors].some(o => overlapsInterior(o.rect, portal.rect)) &&
      !overlapsInterior(entryBox, portal.rect), field + ".rect", "Portal input must occupy clear fixed floor.");
    return Object.freeze({ ...portal, accepts, output });
  }));
  for (const [index, portal] of portals.entries()) {
    const r = portal.rect;
    const reach = { left: r.left - 2 * movement.halfWidth, top: r.top - 2 * movement.halfHeight,
      right: r.right + 2 * movement.halfWidth, bottom: r.bottom + 2 * movement.halfHeight };
    requireValue(![machine, ...sockets, ...portals.slice(0, index)].some(o => overlapsInterior(o.rect, reach)) &&
      !cells.some(cell => overlapsInterior(cellRect(cell.initialPosition), reach)),
      `portals.${index}.rect`, "Portal input interaction reach must be separate from other item controls.");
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
    bounds, walls, entry, machine, exit, plates, doors, doorTriggers, passages, relays, bridges, shutters, cells, sockets, movement, entryDoor, exitDoor, paintPatches, pits, platforms, portals,
  });
  const initialCells: Record<ObjectId, CellLocation> = Object.create(null);
  for (const [index, cell] of cells.entries()) {
    requireValue(canPlaceCell(parsed, initialCells, cell.initialPosition),
      `cells.${index}.initialPosition`, `Cell "${cell.id}" has an obstructed starting position.`);
    initialCells[cell.id] = { kind: "ground", position: cell.initialPosition };
  }
  for (const [index, portal] of portals.entries()) {
    const output = cellRect(portal.output);
    requireValue(canPlaceCell(parsed, initialCells, portal.output) &&
      ![...floorAnchors, ...portals].some(item => overlapsInterior(item.rect, output)) &&
      !overlapsInterior(entryBox, output) && !platformEnvelopes.some(rect => overlapsInterior(rect, output)),
      `portals.${index}.output`, "Portal output requires clear floor separate from initial items and room controls.");
  }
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
