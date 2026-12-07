import type { RoomAsset } from "./levels.js";
import type { Rect, Vec2 } from "./types.js";

// Rooms 11–20 use the same 256-unit authoring grid and 18-unit campaign speed.
const unitsPerTile = 256;
const point = (x: number, y: number): Vec2 => ({ x: x * unitsPerTile, y: y * unitsPerTile });
const area = (l: number, t: number, rr: number, b: number): Rect => ({ left: l * unitsPerTile, top: t * unitsPerTile, right: rr * unitsPerTile, bottom: b * unitsPerTile });
const square = (x: number, y: number): Rect => area(x - .5, y - .5, x + .5, y + .5);
const move = { speed: 18, halfWidth: 64, halfHeight: 64, pairInset: 16 };
const frame = (id: string, title: string, hint: string, w = 20, h = 12) => ({
  id, title, hint, bounds: area(0, 0, w, h), entry: point(2, 5), machine: { id: "machine", rect: square(2, 8), activationCenter: point(2, 8), rewindSeconds: 12 },
  exit: { id: "exit", rect: square(w - 2, 5) }, movement: move,
});
const wall = (id: string, l: number, t: number, rr: number, b: number) => ({ id, rect: area(l, t, rr, b) });
const gate = (id: string, l: number, t: number, rr: number, b: number) => ({ id, rect: area(l, t, rr, b), initialOpen: false });
const socket = (id: string, x: number, y: number, accepts: string, doorId: string) => ({ id, rect: square(x, y), accepts, doorId });
const cell = (id: string, type: string, x: number, y: number) => ({ id, type, initialPosition: point(x, y) });

const powerUp: RoomAsset = {
  ...frame("power-up", "Power Up", "Pick up the matching cell, install it in the socket, then follow the L-shaped corridor to the exit.", 18, 10),
  entry: point(2, 5), machine: { id: "machine", rect: square(2, 8), activationCenter: point(2, 8), rewindSeconds: 12 },
  exit: { id: "exit", rect: square(16, 7) },
  walls: [
    wall("upper-elbow", 3, 3, 8, 4),
    wall("north-divider", 10, 0, 11, 4),
    wall("south-divider", 10, 6, 11, 10),
    wall("exit-top", 11, 0, 18, 4),
    wall("exit-bottom", 11, 6, 15, 10),
  ],
  doors: [gate("socket-gate", 10, 4, 11, 6)], plates: [], relays: [], bridges: [], shutters: [],
  cells: [cell("amber-cell", "amber", 4, 5)], sockets: [socket("amber-socket", 8.5, 5, "amber", "socket-gate")], movement: move,
};

// The one-way passages make the original cell's direct route to the receiver
// impossible: it leaves the source wing through the west-only return.
const objectTimeMachine: RoomAsset = {
  ...frame("object-time-machine", "Object Time Machine",
    "Cross the upper bridge and take the southbound passage to find the amber cell. Carry it west through the lower lane for at least three seconds, then send it at the booth. Rewind to the displayed arrival, share the upper bridge with your replay, and wait beside the tray. Retrieve the cell and install it to open the exit. Restart if you miss the arrival.", 22, 14),
  entry: point(2, 5),
  machine: { id: "machine", rect: square(5, 9), activationCenter: point(5, 9), rewindSeconds: 11 },
  exit: { id: "exit", rect: square(20, 3) },
  walls: [
    wall("bridge-north", 9, 0, 10, 3),
    wall("bridge-middle", 9, 7, 10, 8),
    wall("bridge-south", 9, 9, 10, 14),
    wall("receiver-source-divider-west", 10, 6, 14.5, 7),
    wall("receiver-source-divider-east", 15.5, 6, 22, 7),
    wall("source-west-wall-north", 9, 10, 10, 11),
    wall("exit-top", 18, 0, 19, 2),
    wall("exit-middle", 18, 4, 19, 7),
    wall("exit-bottom", 18, 7, 19, 14),
  ],
  doors: [gate("amber-gate", 18, 2, 19, 4)],
  plates: [],
  passages: [
    { id: "westbound-return", rect: area(9, 8, 10, 9), allowedDirection: "west" },
    { id: "southbound-source", rect: area(14.5, 6, 15.5, 7), allowedDirection: "south" },
  ],
  bridges: [{ id: "receiver-bridge", rect: area(9, 3, 10, 7) }],
  cells: [cell("amber-cell", "amber", 17, 10)],
  objectBooth: { id: "object-booth", rect: square(3, 11), accepts: "amber", output: point(14, 3), rewindTicks: 180 },
  sockets: [socket("amber-socket", 16, 3, "amber", "amber-gate")],
};

const matching: RoomAsset = {
  ...frame("matching-circuit", "Matching Circuit", "Collect each labeled cell from its side bay and return to its matching socket. Both gates must open.", 18, 10),
  walls: [
    wall("upper-bay-divider", 10, 0, 11, 4),
    wall("upper-bay-divider-south", 10, 6, 11, 10),
    wall("lower-bay-divider", 13, 0, 14, 4),
    wall("lower-bay-divider-south", 13, 6, 14, 10),
    wall("exit-north", 17, 0, 18, 4),
    wall("exit-south", 17, 6, 18, 10),
  ],
  doors: [gate("amber-gate", 10, 4, 11, 6), gate("blue-gate", 13, 4, 14, 6)], plates: [], relays: [], bridges: [], shutters: [],
  cells: [cell("amber-cell", "amber", 3, 2), cell("blue-cell", "blue", 3, 8)], sockets: [socket("amber-socket", 8, 3, "amber", "amber-gate"), socket("blue-socket", 8, 7, "blue", "blue-gate")], movement: move,
};

const handoff: RoomAsset = {
  ...frame("handoff", "Handoff", "Record the courier dropping the cell at the exchange, then return by the westbound lower passage and rewind. Take the lower approach to collect it; the replay holds the far gate.", 20, 12),
  entry: point(2, 3), machine: {id: "machine", rect: square(2, 9), activationCenter: point(2, 9), rewindSeconds: 12},
  exit: { id: "exit", rect: square(18, 4) },
  walls: [
    wall("divider-top", 4, 0, 5, 2.5),
    wall("divider-upper-mid", 4, 3.5, 5, 5.5),
    wall("divider-lower-mid", 4, 6.5, 5, 8.5),
    wall("divider-bottom", 4, 9.5, 5, 12),
    wall("plate-divider-top", 13, 0, 14, 3.5),
    wall("plate-divider-bottom", 13, 4.5, 14, 12),
    wall("socket-divider-top", 16, 0, 17, 3.5),
    wall("socket-divider-bottom", 16, 4.5, 17, 12),
  ],
  doors: [gate("plate-gate", 13, 3.5, 14, 4.5), gate("socket-gate", 16, 3.5, 17, 4.5)],
  plates: [{id: "distant-plate", rect: square(8, 8), doorId: "plate-gate"}], cells: [cell("exchange-cell", "amber", 5.75, 3)], sockets: [socket("amber-socket", 15, 4, "amber", "socket-gate")],
  passages: [{id: "upper-eastbound", rect: area(4, 2.5, 5, 3.5), allowedDirection: "east"}, {id: "middle-eastbound", rect: area(4, 5.5, 5, 6.5), allowedDirection: "east"}, {id: "lower-westbound", rect: area(4, 8.5, 5, 9.5), allowedDirection: "west"}],
  relays: [], bridges: [], shutters: [], movement: move,
};

const returnService: RoomAsset = {
  ...frame("return-service", "Return Service", "Carry the cell east through the upper lane and install it. Hold the far plate for a few seconds, return west below, then rewind and take the middle shortcut.", 20, 12),
  walls: [
    wall("service-top", 5, 0, 6, 1.5),
    wall("service-upper-middle", 5, 2.5, 6, 4.5),
    wall("service-lower-middle", 5, 5.5, 6, 7.5),
    wall("service-bottom", 5, 8.5, 6, 12),
    wall("socket-wall-north", 12, 0, 13, 4),
    wall("socket-wall-south", 12, 6, 13, 12),
    wall("plate-wall-north", 17, 0, 18, 4),
    wall("plate-wall-south", 17, 6, 18, 12),
  ],
  entry: point(2, 5), machine: {id: "machine", rect: square(2, 8), activationCenter: point(2, 8), rewindSeconds: 14},
  doors: [gate("socket-gate", 12, 4, 13, 6), gate("pressure-gate", 17, 4, 18, 6)], plates: [{id: "return-plate", rect: square(15, 8), doorId: "pressure-gate"}],
  cells: [cell("service-cell", "amber", 3, 2)], sockets: [socket("service-socket", 9, 4, "amber", "socket-gate")],
  passages: [{id: "eastbound-service", rect: area(5, 1.5, 6, 2.5), allowedDirection: "east"}, {id: "eastbound-shortcut", rect: area(5, 4.5, 6, 5.5), allowedDirection: "east"}, {id: "westbound-return", rect: area(5, 7.5, 6, 8.5), allowedDirection: "west"}], relays: [], bridges: [], shutters: [], movement: move,
};

const powerPressure: RoomAsset = {
  ...frame("power-and-pressure", "Power and Pressure", "Install the cell to open the first gate. Then take the south loop and leave your replay on the plate before crossing the north gate.", 20, 12),
  walls: [
    wall("divider-north", 10, 0, 11, 4),
    wall("divider-south", 10, 6, 11, 12),
    wall("north-branch-south", 12, 3, 13, 4),
    wall("north-branch-north", 12, 0, 13, 1),
    wall("pressure-wall-north", 16, 0, 17, 4),
    wall("pressure-wall-south", 16, 6, 17, 12),
    wall("exit-north", 18, 0, 19, 4),
    wall("exit-south", 18, 6, 19, 12),
  ],
  entry: point(2, 5), machine: {id: "machine", rect: square(2, 8), activationCenter: point(2, 8), rewindSeconds: 14},
  doors: [gate("socket-gate", 10, 4, 11, 6), gate("plate-gate", 16, 4, 17, 6)],
  plates: [{id: "south-plate", rect: square(14, 9), doorId: "plate-gate"}], cells: [cell("hub-cell", "amber", 4, 5)], sockets: [socket("hub-socket", 8, 5, "amber", "socket-gate")], relays: [], bridges: [], shutters: [], movement: move,
};

const timedDelivery: RoomAsset = {
  ...frame("timed-delivery", "Timed Delivery",
    "Carry the cell through the shutter and install it. Take the lower westbound passage back to the exit in the north of the hub.", 16, 12),
  exit: { id: "exit", rect: square(5, 1.25) },
  walls: [
    wall("shutter-north", 9, 0, 10, 4),
    wall("shutter-middle", 9, 6, 10, 8.5),
    wall("return-south", 9, 9.5, 10, 12),
    wall("exit-left", 0, 2, 4, 3),
    wall("exit-right", 6, 2, 9, 3),
  ],
  doors: [gate("socket-gate", 4, 2, 6, 3)],
  plates: [],
  cells: [cell("timed-cell", "amber", 4, 5)],
  sockets: [socket("timed-socket", 12, 5, "amber", "socket-gate")],
  shutters: [{ id: "periodic-shutter", rect: area(9, 4, 10, 6), periodTicks: 480, openTicks: 240, phaseOffsetTicks: 120 }],
  passages: [{ id: "one-way-return", rect: area(9, 8.5, 10, 9.5), allowedDirection: "west" }],
};

const bridgeRelay: RoomAsset = {
  ...frame("bridge-relay", "Bridge Relay", "Deliver the cell across the bridge and hold the far plate. The avatar machine is beyond the span; use the lower westbound lane to escape if the bridge collapses.", 20, 12),
  walls: [
    wall("bridge-north", 9, 0, 10, 3),
    wall("bridge-south", 9, 7, 10, 8),
    wall("bridge-bottom", 9, 9, 10, 12),
    wall("socket-divider-north", 12, 0, 13, 4),
    wall("socket-divider-south", 12, 6, 13, 12),
    wall("plate-divider-north", 16, 0, 17, 4),
    wall("plate-divider-south", 16, 6, 17, 12),
  ],
  entry: point(2, 5), machine: {id: "machine", rect: square(14, 10), activationCenter: point(14, 10), rewindSeconds: 10},
  doors: [gate("socket-gate", 12, 4, 13, 6), gate("plate-gate", 16, 4, 17, 6)],
  plates: [{id: "far-plate", rect: square(14, 2), doorId: "plate-gate"}], cells: [cell("bridge-cell", "amber", 4, 5)], sockets: [socket("far-socket", 11, 8, "amber", "socket-gate")],
  bridges: [{id: "shared-bridge", rect: area(9, 3, 10, 7)}], passages: [{id: "westbound-return", rect: area(9, 8, 10, 9), allowedDirection: "west"}], relays: [], shutters: [],
  paintPatches: [
    { id: "bridge-approach", rect: area(7, 5.375, 9, 5.8125) },
    { id: "lower-return", rect: area(7, 8.125, 9, 8.5) },
  ], movement: move,
};

const twoDeliveries: RoomAsset = {
  ...frame("two-deliveries", "Two Deliveries", "Use two rewinds: one courier for each matching delivery and remote plate. Then take the central live route through all four held gates.", 22, 14),
  bounds: area(0, 0, 22, 14), entry: point(2, 7), machine: {id: "machine", rect: square(2, 10), activationCenter: point(2, 10), rewindSeconds: 20}, exit: {id: "exit", rect: square(20, 7)},
  walls: [
    wall("upper-lane-south", 4, 5, 11, 6),
    wall("lower-lane-north", 4, 8, 11, 9),
    wall("upper-socket-north", 14, 0, 15, 6),
    wall("upper-socket-south", 14, 8, 15, 14),
    wall("lower-socket-north", 16, 0, 17, 6),
    wall("lower-socket-south", 16, 8, 17, 14),
    wall("split-north", 18, 0, 19, 6.625),
    wall("split-middle", 18, 7.375, 19, 14),
  ],
  doors: [gate("north-socket-gate", 14, 6, 15, 8), gate("south-socket-gate", 16, 6, 17, 8), gate("split-north-gate", 18, 6.625, 19, 7), gate("split-south-gate", 18, 7, 19, 7.375)],
  plates: [{id: "north-plate", rect: square(11, 2), doorId: "split-north-gate"}, {id: "south-plate", rect: square(11, 12), doorId: "split-south-gate"}],
  cells: [cell("north-cell", "amber", 3, 2), cell("south-cell", "blue", 3, 12)], sockets: [socket("north-socket", 12, 5, "amber", "north-socket-gate"), socket("south-socket", 12, 9, "blue", "south-socket-gate")], relays: [], bridges: [], shutters: [], movement: move,
};

const keepClear: RoomAsset = {
  ...frame("keep-the-route-clear", "Keep the Route Clear", "Record a delivery and plate hold through the north lane. After rewinding, trigger the relay from the south and let your courier clear the junction before heading north.", 20, 12),
  entry: point(2, 5), machine: {id: "machine", rect: square(2, 9), activationCenter: point(2, 9), rewindSeconds: 16},
  walls: [
    wall("lane-baffle", 7, 5.5, 8.5, 6.5),
    wall("junction-north", 6, 0, 7, 2.5),
    wall("junction-south-upper", 6, 3.5, 7, 8.5),
    wall("junction-south-lower", 6, 9.5, 7, 12),
    wall("socket-wall-north", 10, 0, 11, 2),
    wall("socket-wall-south", 10, 4, 11, 12),
    wall("plate-wall-north", 13, 0, 14, 4),
    wall("plate-wall-south", 13, 6, 14, 12),
    wall("exit-north", 16, 0, 17, 4),
    wall("exit-south", 16, 6, 17, 12),
  ],
  doors: [gate("socket-gate", 10, 2, 11, 4), gate("plate-gate", 13, 4, 14, 6), gate("relay-gate", 16, 4, 17, 6)],
  plates: [{id: "north-plate", rect: square(11.75, 2), doorId: "plate-gate"}], cells: [cell("route-cell", "amber", 3, 2)], sockets: [socket("route-socket", 8, 3, "amber", "socket-gate")],
  relays: [{id: "south-relay", rect: square(8, 9), doorId: "relay-gate"}], passages: [{id: "live-eastbound", rect: area(6, 8.5, 7, 9.5), allowedDirection: "east"}], bridges: [], shutters: [], movement: move,
};

const lastLight: RoomAsset = {
  ...frame("last-light", "Last Light", "Record the drop and remote plate hold, then rewind. Collect the cell, cross the plate gate, install it, and wait in the bay for the shutter's next opening.", 22, 12),
  entry: point(2, 3), machine: {id: "machine", rect: square(2, 9), activationCenter: point(2, 9), rewindSeconds: 18},
  exit: {id: "exit", rect: square(20, 4)},
  walls: [
    wall("courier-divider-top", 4, 0, 5, 2.5),
    wall("courier-divider-upper", 4, 3.5, 5, 5.5),
    wall("courier-divider-lower", 4, 6.5, 5, 8.5),
    wall("courier-divider-bottom", 4, 9.5, 5, 12),
    wall("pressure-divider-top", 12, 0, 13, 3.5),
    wall("pressure-divider-bottom", 12, 4.5, 13, 12),
    wall("socket-divider-top", 15, 0, 16, 3.5),
    wall("socket-divider-bottom", 15, 4.5, 16, 12),
    wall("shutter-divider-top", 17, 0, 18, 3.5),
    wall("shutter-divider-bottom", 17, 4.5, 18, 12),
  ],
  doors: [gate("plate-gate", 12, 3.5, 13, 4.5), gate("socket-gate", 15, 3.5, 16, 4.5)],
  plates: [{id: "remote-plate", rect: square(8, 8), doorId: "plate-gate"}], cells: [cell("last-cell", "amber", 5.75, 3)], sockets: [socket("last-socket", 14, 4, "amber", "socket-gate")],
  shutters: [{id: "last-shutter", rect: area(17, 3.5, 18, 4.5), periodTicks: 360, openTicks: 240, phaseOffsetTicks: 90}],
  passages: [{id: "courier-eastbound", rect: area(4, 2.5, 5, 3.5), allowedDirection: "east"}, {id: "courier-eastbound-lower", rect: area(4, 5.5, 5, 6.5), allowedDirection: "east"}, {id: "courier-westbound", rect: area(4, 8.5, 5, 9.5), allowedDirection: "west"}], relays: [], bridges: [], movement: move,
};

export const expansionRooms: readonly RoomAsset[] = [powerUp, objectTimeMachine, matching, handoff, returnService, powerPressure, timedDelivery, bridgeRelay, twoDeliveries, keepClear, lastLight];
