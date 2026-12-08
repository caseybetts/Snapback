import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const lastLight: RoomAsset = {
  ...frame("last-light", "Last Light", "Record the drop and remote plate hold, then rewind. Collect the cell, cross the plate gate, install it, and wait in the bay for the shutter's next opening.", 22, 12),
  entry: point(2, 3), machine: {id: "machine", rect: tileRect(2, 9), activationCenter: point(2, 9), rewindSeconds: 18},
  exit: {id: "exit", rect: tileRect(20, 4)},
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
  plates: [{id: "remote-plate", rect: tileRect(8, 8), doorId: "plate-gate"}], cells: [item("last-cell", "amber", 5.75, 3)], sockets: [socket("last-socket", 14, 4, "amber", "socket-gate")],
  shutters: [{id: "last-shutter", rect: area(17, 3.5, 18, 4.5), periodTicks: 360, openTicks: 240, phaseOffsetTicks: 90}],
  passages: [{id: "courier-eastbound", rect: area(4, 2.5, 5, 3.5), allowedDirection: "east"}, {id: "courier-eastbound-lower", rect: area(4, 5.5, 5, 6.5), allowedDirection: "east"}, {id: "courier-westbound", rect: area(4, 8.5, 5, 9.5), allowedDirection: "west"}], relays: [], bridges: [],
}
