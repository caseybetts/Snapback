import { frame, gate, item, passageRect, point, socket, tileRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const longWayRound: RoomAsset = {
  ...frame("long-way-round", "The Long Way Round",
    "Follow the arrows around the cell bay to reach the machine. Once it is open, hold the exit plate for about 10 seconds before rewinding.", 20, 12),
  entry: point(2, 5.5),
  machine: { id: "machine", rect: tileRect(5, 2), activationCenter: point(5, 2), rewindSeconds: 8 },
  exit: { id: "exit", rect: tileRect(18, 5.5) },
  walls: [
    wall("machine-west", 3, 0, 4, 4),
    wall("machine-east", 6, 0, 7, 4),
    wall("cell-bay-north-west", 7, 7, 10, 8),
    wall("cell-bay-north-east", 11, 7, 14, 8),
    wall("cell-bay-west-upper", 7, 8, 8, 10),
    wall("cell-bay-west-lower", 7, 11.5, 8, 12),
    wall("cell-bay-east", 13, 8, 14, 12),
    wall("exit-north", 15, 0, 16, 4.5),
    wall("exit-south", 15, 6.5, 16, 12),
  ],
  doors: [
    gate("machine-gate", 4, 3, 6, 4),
    gate("exit-gate", 15, 4.5, 16, 6.5),
  ],
  plates: [{ id: "exit-plate", rect: tileRect(3.75, 5.5), doorId: "exit-gate" }],
  cells: [item("amber-cell", "amber", 10.5, 8.75)],
  sockets: [socket("amber-socket", 3, 4.75, "amber", "machine-gate")],
  passages: [passageRect("cell-bay-return", 10, 7, 11, 8, "north")],
};
