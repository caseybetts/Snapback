import { area, point, tileRect, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const objectTimeMachine: RoomAsset = {
  ...frame("object-time-machine", "Object Portal",
    "Bring the amber cell to the portal input and send it across. Then cross the upper NO CARGO passage empty-handed and install the cell in its matching socket to open the exit.", 22, 14),
  entry: point(2, 5),
  machine: { id: "machine", rect: tileRect(5, 9), activationCenter: point(5, 9), rewindSeconds: 11 },
  exit: { id: "exit", rect: tileRect(20, 3) },
  walls: [
    wall("barrier-west", 10, 3, 11, 14), wall("barrier-east", 10, 0, 11, 1.5),
    wall("socket-north", 16, 0, 17, 5), wall("socket-south", 16, 7, 17, 14),
  ],
  doors: [gate("amber-gate", 16, 5, 17, 7)], plates: [],
  passages: [{ id: "avatar-upper-route", rect: area(10, 1.5, 11, 3), allowedDirection: "east", emptyHands: true }],
  bridges: [], cells: [item("amber-cell", "amber", 4, 8)],
  portals: [{ id: "amber-portal", rect: tileRect(8, 8), accepts: "amber", output: point(13, 8) }],
  sockets: [socket("amber-socket", 14.5, 8, "amber", "amber-gate")],
};
