import { resolvePaint } from "./paint.js";
import { avatarFootprint, machineReach, overlapsInterior } from "./geometry.js";
import { advancePlatformStates, initialPlatformStates } from "./platforms.js";
import type { AvatarPose, DoorState, ObjectId, RoomDefinition, RoomSnapshot, TerminalEvent } from "./types.js";

export type DoorResolution = Pick<RoomSnapshot, "doors" | "heldPlateIds" | "activatedDoorTriggerIds">;

export function shutterPhase(tick: number, shutter: { periodTicks: number; phaseOffsetTicks: number }): number {
  const period = BigInt(shutter.periodTicks);
  return Number(((BigInt(tick) + BigInt(shutter.phaseOffsetTicks)) % period + period) % period);
}

export function emptySnapshot(room: RoomDefinition, tick: number): RoomSnapshot {
  const doors = Object.fromEntries(room.doors.map(door => [door.id, Object.freeze({ open: door.initialOpen, deferred: false })]));
  const bridges = Object.fromEntries(room.bridges.map(bridge => [bridge.id, Object.freeze({ occupied: false, collapsed: false })]));
  const shutters = Object.fromEntries(room.shutters.map(shutter => [shutter.id, Object.freeze({
    open: shutterPhase(tick, shutter) < shutter.openTicks, deferred: false,
  })]));
  const cells = Object.create(null) as Record<ObjectId, import("./types.js").CellLocation>;
  for (const cell of room.cells) cells[cell.id] = Object.freeze({ kind: "ground", position: Object.freeze({ ...cell.initialPosition }) });
  return Object.freeze({ tick, heldPlateIds: Object.freeze([]), doors: Object.freeze(doors), latchedRelayIds: Object.freeze([]),
    ...(room.doorTriggers?.length ? { activatedDoorTriggerIds: Object.freeze([]) } : {}),
    bridges: Object.freeze(bridges), shutters: Object.freeze(shutters), cells: Object.freeze(cells),
    ...(room.platforms?.length ? { platforms: initialPlatformStates(room), rideContacts: Object.freeze({}) } : {}) });
}

export function heldPlates(room: RoomDefinition, avatars: readonly AvatarPose[]): ReadonlySet<ObjectId> {
  const footprints = avatars.map(avatar => avatarFootprint(avatar, room));
  return new Set(room.plates.filter(plate =>
    footprints.some(footprint => overlapsInterior(footprint, plate.rect))
  ).map(plate => plate.id));
}

export function canActivate(room: RoomDefinition, live: AvatarPose, actionPressed: boolean): boolean {
  return live.role === "live" && actionPressed && machineReach(room, live);
}

export function liveAtExit(room: RoomDefinition, live: AvatarPose): boolean {
  if (live.role !== "live") return false;
  const footprint = avatarFootprint(live, room);
  if (!overlapsInterior(footprint, room.exit.rect)) return false;
  const aperture = room.exitDoor;
  if (!aperture) return true;
  return aperture.inward === "east" || aperture.inward === "west"
    ? footprint.top >= aperture.rect.top && footprint.bottom <= aperture.rect.bottom
    : footprint.left >= aperture.rect.left && footprint.right <= aperture.rect.right;
}

export function validTerminal(room: RoomDefinition, event: TerminalEvent, finalPose: AvatarPose): boolean {
  return event.id === finalPose.id && finalPose.role === "replay" &&
    event.position.x === finalPose.position.x && event.position.y === finalPose.position.y &&
    machineReach(room, finalPose);
}

export function reconcileDoors(
  room: RoomDefinition, prior: RoomSnapshot, avatars: readonly AvatarPose[], held: ReadonlySet<ObjectId>,
  latchedRelayIds: ReadonlySet<ObjectId> = new Set([...(prior.latchedRelayIds ?? []),
    ...room.relays.filter(relay => avatars.some(avatar => overlapsInterior(avatarFootprint(avatar, room), relay.rect))).map(relay => relay.id)]),
): DoorResolution {
  const doors: Record<ObjectId, DoorState> = Object.create(null);
  const footprints = avatars.map(avatar => avatarFootprint(avatar, room));
  const activated = new Set<ObjectId>([
    ...(prior.activatedDoorTriggerIds ?? []),
    ...(room.doorTriggers ?? []).filter(trigger => footprints.some(footprint => overlapsInterior(footprint, trigger.rect)))
      .map(trigger => trigger.id),
  ]);
  const installedSockets = new Set<ObjectId>();
  for (const cell of Object.values(prior.cells ?? {})) {
    if (cell.kind === "installed") installedSockets.add(cell.socketId);
  }
  for (const door of room.doors) {
    const relay = room.relays.find(item => item.doorId === door.id);
    if (relay) {
      doors[door.id] = Object.freeze({ open: latchedRelayIds.has(relay.id), deferred: false });
      continue;
    }
    const socket = room.sockets.find(item => item.doorId === door.id);
    if (socket) {
      doors[door.id] = Object.freeze({ open: installedSockets.has(socket.id), deferred: false });
      continue;
    }
    const plateHeld = room.plates.some(plate => plate.doorId === door.id && held.has(plate.id));
    const trigger = room.doorTriggers?.find(item => item.doorId === door.id);
    const commandedOpen = trigger ? !activated.has(trigger.id) || plateHeld : plateHeld;
    const wasOpen = prior.doors[door.id]?.open ?? door.initialOpen;
    const occupied = footprints.some(footprint => overlapsInterior(footprint, door.rect));
    const deferred = !commandedOpen && wasOpen && occupied;
    doors[door.id] = Object.freeze({ open: commandedOpen || deferred, deferred });
  }
  return { doors: Object.freeze(doors), heldPlateIds: Object.freeze([...held].sort()),
    ...(room.doorTriggers?.length ? { activatedDoorTriggerIds: Object.freeze([...activated].sort()) } : {}) };
}

export function resolvePuzzleBoundary(room: RoomDefinition, prior: RoomSnapshot, avatars: readonly AvatarPose[], tick: number): RoomSnapshot {
  const footprints = avatars.map(avatar => avatarFootprint(avatar, room));
  const held = heldPlates(room, avatars);
  const occupiedRelays = room.relays.filter(relay => footprints.some(box => overlapsInterior(box, relay.rect))).map(relay => relay.id);
  const latched = new Set<ObjectId>([...(prior.latchedRelayIds ?? []), ...occupiedRelays]);
  const doorResult = reconcileDoors(room, prior, avatars, held, latched);
  const bridges: Record<ObjectId, { occupied: boolean; collapsed: boolean }> = Object.create(null);
  for (const bridge of room.bridges) {
    const occupied = footprints.some(box => overlapsInterior(box, bridge.rect));
    const was = prior.bridges?.[bridge.id];
    bridges[bridge.id] = Object.freeze({ occupied, collapsed: was?.collapsed === true || (was?.occupied === true && !occupied) });
  }
  const shutters: Record<ObjectId, DoorState> = Object.create(null);
  for (const shutter of room.shutters) {
    const commanded = shutterPhase(tick, shutter) < shutter.openTicks;
    const occupied = footprints.some(box => overlapsInterior(box, shutter.rect));
    const wasOpen = prior.shutters?.[shutter.id]?.open ?? (shutterPhase(prior.tick, shutter) < shutter.openTicks);
    const deferred = !commanded && wasOpen && occupied;
    shutters[shutter.id] = Object.freeze({ open: commanded || deferred, deferred });
  }
  const platformWorld = room.platforms?.length ? {
    platforms: tick > prior.tick && prior.tick >= 0 ? advancePlatformStates(room, prior)
      : prior.platforms ?? initialPlatformStates(room),
    rideContacts: prior.rideContacts ?? Object.freeze({}),
  } : {};
  return Object.freeze({ ...resolvePaint(room, prior, avatars), ...(prior.cellVersions ? { cellVersions: prior.cellVersions } : {}),
    tick, heldPlateIds: doorResult.heldPlateIds, doors: doorResult.doors,
    ...(doorResult.activatedDoorTriggerIds ? { activatedDoorTriggerIds: doorResult.activatedDoorTriggerIds } : {}),
    latchedRelayIds: Object.freeze([...latched].sort()), bridges: Object.freeze(bridges), shutters: Object.freeze(shutters), cells: prior.cells,
    ...platformWorld });
}
