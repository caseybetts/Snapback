import { point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const powerPressure: RoomAsset = {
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
  entry: point(2, 5), machine: {id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 14},
  doors: [gate("socket-gate", 10, 4, 11, 6), gate("plate-gate", 16, 4, 17, 6)],
  plates: [{id: "south-plate", rect: tileRect(14, 9), doorId: "plate-gate"}], cells: [item("hub-cell", "amber", 4, 5)], sockets: [socket("hub-socket", 8, 5, "amber", "socket-gate")], relays: [], bridges: [], shutters: [],
}
