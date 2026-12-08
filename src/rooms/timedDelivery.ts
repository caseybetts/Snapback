import { area, tileRect, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const timedDelivery: RoomAsset = {
  ...frame("timed-delivery", "Timed Delivery",
    "Carry the cell through the shutter and install it. Take the lower westbound passage back to the exit in the north of the hub.", 16, 12),
  exit: { id: "exit", rect: tileRect(5, 1.25) },
  walls: [
    wall("shutter-north", 9, 0, 10, 4),
    wall("shutter-middle", 9, 6, 10, 8.5),
    wall("return-south", 9, 9.5, 10, 12),
    wall("exit-left", 0, 2, 4, 3),
    wall("exit-right", 6, 2, 9, 3),
  ],
  doors: [gate("socket-gate", 4, 2, 6, 3)],
  plates: [],
  cells: [item("timed-cell", "amber", 4, 5)],
  sockets: [socket("timed-socket", 12, 5, "amber", "socket-gate")],
  shutters: [{ id: "periodic-shutter", rect: area(9, 4, 10, 6), periodTicks: 480, openTicks: 240, phaseOffsetTicks: 120 }],
  passages: [{ id: "one-way-return", rect: area(9, 8.5, 10, 9.5), allowedDirection: "west" }],
}
