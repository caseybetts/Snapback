import { area, frame, gate, item, passageRect, point, socket, tileRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const someoneAlreadyDidThat: RoomAsset = {
  ...frame("someone-already-did-that", "Someone Already Did That",
    "Before you deliver the cell, give your future self time to reach the exit. Try holding the plate for about 12 seconds.", 20, 12),
  entry: point(2, 7.5),
  machine: { id: "machine", rect: tileRect(8, 2), activationCenter: point(8, 2), rewindSeconds: 14 },
  exit: { id: "exit", rect: tileRect(18, 7.5) },
  walls: [
    wall("machine-west", 6, 0, 7, 6),
    wall("machine-east-upper", 9, 0, 10, 1.5),
    wall("machine-east-lower", 9, 2.5, 10, 6),
    wall("exit-north", 15, 0, 16, 6.5),
    wall("exit-south", 15, 8.5, 16, 12),
  ],
  doors: [
    gate("machine-gate", 7, 3, 9, 4),
    gate("exit-gate", 15, 6.5, 16, 8.5),
  ],
  shutters: [{ id: "approach-shutter", rect: area(7, 5.5, 9, 6), periodTicks: 360, openTicks: 240, phaseOffsetTicks: 0 }],
  plates: [{ id: "exit-plate", rect: tileRect(5, 7.5), doorId: "exit-gate" }],
  cells: [item("amber-cell", "amber", 4, 7.5)],
  sockets: [socket("amber-socket", 8, 4.75, "amber", "machine-gate")],
  passages: [passageRect("machine-shortcut", 9, 1.5, 10, 2.5, "east")],
};
