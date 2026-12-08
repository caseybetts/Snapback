import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const twoDeliveries: RoomAsset = {
  ...frame("two-deliveries", "Two Deliveries", "Use two rewinds: one courier for each matching delivery and remote plate. Then take the central live route through all four held gates.", 22, 14),
  bounds: area(0, 0, 22, 14), entry: point(2, 7), machine: {id: "machine", rect: tileRect(2, 10), activationCenter: point(2, 10), rewindSeconds: 20}, exit: {id: "exit", rect: tileRect(20, 7)},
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
  plates: [{id: "north-plate", rect: tileRect(11, 2), doorId: "split-north-gate"}, {id: "south-plate", rect: tileRect(11, 12), doorId: "split-south-gate"}],
  cells: [item("north-cell", "amber", 3, 2), item("south-cell", "blue", 3, 12)], sockets: [socket("north-socket", 12, 5, "amber", "north-socket-gate"), socket("south-socket", 12, 9, "blue", "south-socket-gate")], relays: [], bridges: [], shutters: [],
}
