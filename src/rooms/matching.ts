import { frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const matching: RoomAsset = {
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
  cells: [item("amber-cell", "amber", 3, 2), item("blue-cell", "blue", 3, 8)], sockets: [socket("amber-socket", 8, 3, "amber", "amber-gate"), socket("blue-socket", 8, 7, "blue", "blue-gate")],
}
