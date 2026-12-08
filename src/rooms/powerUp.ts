import { point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const powerUp: RoomAsset = {
  ...frame("power-up", "Power Up", "Pick up the matching cell, install it in the socket, then follow the L-shaped corridor to the exit.", 18, 10),
  entry: point(2, 5), machine: { id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 12 },
  exit: { id: "exit", rect: tileRect(16, 7) },
  walls: [
    wall("upper-elbow", 3, 3, 8, 4),
    wall("north-divider", 10, 0, 11, 4),
    wall("south-divider", 10, 6, 11, 10),
    wall("exit-top", 11, 0, 18, 4),
    wall("exit-bottom", 11, 6, 15, 10),
  ],
  doors: [gate("socket-gate", 10, 4, 11, 6)], plates: [], relays: [], bridges: [], shutters: [],
  cells: [item("amber-cell", "amber", 4, 5)], sockets: [socket("amber-socket", 8.5, 5, "amber", "socket-gate")],
}
