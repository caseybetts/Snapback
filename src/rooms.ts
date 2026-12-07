import { withEdgeDoors } from "./doorways.js";
import type { LevelPackAsset, RoomAsset } from "./levels.js";
import type { Rect, Vec2 } from "./types.js";
import { expansionRooms } from "./expansion-rooms.js";

const tile = 256;
const point = (x: number, y: number): Vec2 => ({ x: x * tile, y: y * tile });
const area = (left: number, top: number, right: number, bottom: number): Rect => ({
  left: left * tile, top: top * tile, right: right * tile, bottom: bottom * tile,
});
const cell = (x: number, y: number): Rect => area(x - 0.5, y - 0.5, x + 0.5, y + 0.5);
const standardMovement = { speed: 8, halfWidth: 64, halfHeight: 64, pairInset: 16 };
export const CAMPAIGN_SPEED = 18;
const campaignMovement = { ...standardMovement, speed: CAMPAIGN_SPEED };
const machine = (rewindSeconds: number) => ({ id: "machine", rect: cell(2, 8), activationCenter: point(2, 8), rewindSeconds });
const cellDoor = (id: string, top: number, bottom: number) => ({ id, rect: area(10, top, 11, bottom), initialOpen: false });
const oneWay = (id: string, x: number, y: number, allowedDirection: "north" | "south" | "east" | "west") => ({
  id, rect: cell(x, y), allowedDirection,
});
const passageRect = (id: string, left: number, top: number, right: number, bottom: number,
  allowedDirection: "north" | "south" | "east" | "west") => ({
  id, rect: area(left, top, right, bottom), allowedDirection,
});

const crossing: RoomAsset = {
  id: "crossing", title: "The Crossing",
  hint: "Hold the plate for a few seconds, then return to the machine and rewind. Go right past the plate's column, then up to line up with the door. If the door is closed, wait for your replay.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(11), exit: { id: "exit", rect: cell(16, 5) },
  plates: [{ id: "plate-upper", rect: cell(4, 2), doorId: "door-upper" }],
  doors: [cellDoor("door-upper", 4, 6)], movement: campaignMovement,
};

const returnRoute: RoomAsset = {
  id: "return-route", title: "Return Route",
  hint: "Follow the paint through the upper passage to the plate. Loop below the wall into the recessed machine bay, then rewind and stay below the wall to reach the door.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "loop-north-west", rect: area(0, 4, 2, 5) },
    { id: "loop-north-middle", rect: area(3, 4, 7, 5) },
    { id: "loop-north-east", rect: area(8, 4, 10, 5) },
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
    { id: "machine-bay-north", rect: area(4, 6.5, 7, 7.5) },
  ], entry: point(2.5, 5.5), machine: { id: "machine", rect: cell(5.5, 8), activationCenter: point(5.5, 8), rewindSeconds: 12 }, exit: { id: "exit", rect: cell(16, 5) },
  plates: [{ id: "plate-upper", rect: cell(5, 2), doorId: "door-upper" }],
  doors: [cellDoor("door-upper", 4, 6)], passages: [
    passageRect("upper-approach", 7, 4, 8, 5, "north"),
    passageRect("lower-return", 2, 4, 3, 5, "south"),
  ], paintPatches: [
    { id: "upper-wall-route", rect: area(7, 4.125, 7.75, 4.4375) },
    { id: "lower-machine-loop", rect: area(3, 8.5, 6.5, 8.875) },
  ], movement: campaignMovement,
};

const doubleLock: RoomAsset = {
  id: "double-lock", title: "Double Lock",
  hint: "Use two rewinds to leave one replay on each plate. Both halves of the gate must be held open.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4.625) },
    { id: "divider-south", rect: area(10, 5.375, 11, 10) },
  ], entry: point(2, 5), machine: machine(10), exit: { id: "exit", rect: cell(16, 5) },
  plates: [
    { id: "plate-upper", rect: cell(4, 2), doorId: "door-upper" },
    { id: "plate-lower", rect: cell(4, 7), doorId: "door-lower" },
  ], doors: [cellDoor("door-upper", 4.625, 5), cellDoor("door-lower", 5, 5.375)], movement: campaignMovement,
};

const relayLab: RoomAsset = {
  id: "relay-lab", title: "Relay Lab",
  hint: "Touch the floor relay to latch its door open. The door stays open when you step away.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(12), exit: { id: "exit", rect: cell(16, 5) },
  plates: [], doors: [cellDoor("relay-door", 4, 6)], relays: [{ id: "floor-relay", rect: cell(5, 2), doorId: "relay-door" }],
  movement: campaignMovement,
};

const serviceTunnel: RoomAsset = {
  id: "service-tunnel", title: "Service Tunnel",
  hint: "The service wall has an eastbound upper passage and a westbound lower passage. Record the upper relay route, return below, and rewind.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
    { id: "service-wall-north", rect: area(6, 0, 7, 1.25) },
    { id: "service-wall-middle", rect: area(6, 2.75, 7, 7.5) },
    { id: "service-wall-south", rect: area(6, 9, 7, 10) },
  ], entry: point(2, 5), machine: machine(14), exit: { id: "exit", rect: cell(16, 5) },
  plates: [], doors: [cellDoor("relay-door", 4, 6)], relays: [{ id: "service-relay", rect: cell(8, 2), doorId: "relay-door" }],
  passages: [
    passageRect("service-eastbound", 6, 1.25, 7, 2.75, "east"),
    passageRect("service-return", 6, 7.5, 7, 9, "west"),
  ], movement: campaignMovement,
};

const testSpan: RoomAsset = {
  id: "test-span", title: "Test Span",
  hint: "The bridge collapses once you clear it. The lower passage leads back to the machine if you want to rewind and restore the span.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 3.5) },
    { id: "divider-middle", rect: area(10, 6.5, 11, 7.5) },
    { id: "divider-south", rect: area(10, 9, 11, 10) },
  ], entry: point(2, 5), machine: machine(15), exit: { id: "exit", rect: cell(16, 5) },
  plates: [], doors: [],
  bridges: [{ id: "fragile-span", rect: area(10, 3.5, 11, 6.5) }],
  passages: [passageRect("return-west-only", 10, 7.5, 11, 9, "west")], movement: campaignMovement,
};

const loadTest: RoomAsset = {
  id: "load-test", title: "Load Test",
  hint: "Record a crossing and hold the far plate for a few seconds. Return by the westbound passage and rewind. Use the other lane, keeping someone on the bridge until both versions have entered.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "bridge-north", rect: area(10, 0, 11, 3) },
    { id: "bridge-south", rect: area(10, 7, 11, 7.5) },
    { id: "bridge-bottom", rect: area(10, 9, 11, 10) },
    { id: "exit-north", rect: area(14, 0, 15, 4) },
    { id: "exit-south", rect: area(14, 6, 15, 10) },
  ], entry: point(2, 5), machine: machine(16), exit: { id: "exit", rect: cell(16, 5) },
  plates: [{ id: "far-plate", rect: cell(12, 2), doorId: "exit-door" }],
  doors: [{ id: "exit-door", rect: area(14, 4, 15, 6), initialOpen: false }],
  bridges: [{ id: "wide-span", rect: area(10, 3, 11, 7) }],
  passages: [passageRect("return-west-only", 10, 7.5, 11, 9, "west")], movement: campaignMovement,
};

const pulseChamber: RoomAsset = {
  id: "pulse-chamber", title: "Pulse Chamber",
  hint: "Watch the shutter's pulse, wait in the clear area beside it, and cross while its opening is generous.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(12), exit: { id: "exit", rect: cell(16, 5) },
  plates: [], doors: [],
  shutters: [{ id: "pulse-shutter", rect: area(10, 4, 11, 6), periodTicks: 240, openTicks: 150, phaseOffsetTicks: 45 }],
  movement: campaignMovement,
};

const phaseShift: RoomAsset = {
  id: "phase-shift", title: "Phase Shift",
  hint: "Cross the plate door while your replay holds it open. Use the bay between the two dividers to wait for the shutter.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "plate-wall-north", rect: area(6, 0, 7, 4) }, { id: "plate-wall-south", rect: area(6, 6, 7, 10) },
    { id: "shutter-wall-north", rect: area(12, 0, 13, 4) }, { id: "shutter-wall-south", rect: area(12, 6, 13, 10) },
  ], entry: point(2, 5), machine: machine(14), exit: { id: "exit", rect: cell(16, 5) },
  plates: [{ id: "phase-plate", rect: cell(4, 2), doorId: "plate-door" }],
  doors: [{ id: "plate-door", rect: area(6, 4, 7, 6), initialOpen: false }],
  shutters: [{ id: "phase-shutter", rect: area(12, 4, 13, 6), periodTicks: 300, openTicks: 210, phaseOffsetTicks: 30 }],
  movement: campaignMovement,
};

const finalExperiment: RoomAsset = {
  id: "final-experiment", title: "Final Experiment",
  hint: "Latch the relay, cross the bridge, and hold the far plate before returning by the westbound passage. Rewind and share the bridge with your replay. The shutter guards the exit beyond the plate door.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "relay-wall-north", rect: area(6, 0, 7, 4) }, { id: "relay-wall-south", rect: area(6, 6, 7, 10) },
    { id: "bridge-north", rect: area(10, 0, 11, 3) },
    { id: "bridge-south-upper", rect: area(10, 7, 11, 7.5) },
    { id: "bridge-south-lower", rect: area(10, 9, 11, 10) },
    { id: "gate-north", rect: area(13, 0, 14, 4) }, { id: "gate-south", rect: area(13, 6, 14, 10) },
    { id: "shutter-north", rect: area(15, 0, 16, 4) }, { id: "shutter-south", rect: area(15, 6, 16, 10) },
  ], entry: point(2, 5), machine: machine(19), exit: { id: "exit", rect: cell(17, 5) },
  plates: [{ id: "far-plate", rect: cell(12, 2), doorId: "final-door" }],
  doors: [
    { id: "relay-door", rect: area(6, 4, 7, 6), initialOpen: false },
    { id: "final-door", rect: area(13, 4, 14, 6), initialOpen: false },
  ],
  relays: [{ id: "final-relay", rect: cell(4, 2), doorId: "relay-door" }],
  passages: [oneWay("final-eastbound", 4, 4, "east"), passageRect("return-west-only", 10, 7.5, 11, 9, "west")],
  bridges: [{ id: "handoff-span", rect: area(10, 3, 11, 7) }],
  shutters: [{ id: "exit-shutter", rect: area(15, 4, 16, 6), periodTicks: 360, openTicks: 240, phaseOffsetTicks: 90 }],
  movement: campaignMovement,
};

const authoredRooms: readonly RoomAsset[] = [
  crossing, returnRoute, doubleLock, relayLab, serviceTunnel,
  testSpan, loadTest, pulseChamber, phaseShift, finalExperiment,
  ...expansionRooms,
];

export const campaignRooms: readonly RoomAsset[] = authoredRooms.map(withEdgeDoors);

export const levelAsset: LevelPackAsset = {
  order: campaignRooms.map(room => room.id),
  rooms: Object.fromEntries(campaignRooms.map(room => [room.id, room])),
};

const singleRoom = (room: RoomAsset): LevelPackAsset => ({ order: [room.id], rooms: { [room.id]: room } });
const fixtureCrossing = { ...crossing, movement: standardMovement };
export const fixturePacks = {
  entryOnPlate: singleRoom({ ...fixtureCrossing, entry: point(4, 2) }),
  earlyReplay: singleRoom({ ...fixtureCrossing, machine: machine(10) }),
  closedDoorReplay: singleRoom(fixtureCrossing),
} as const;
