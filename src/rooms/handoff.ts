import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const handoff: RoomAsset = {
  ...frame("handoff", "Handoff", "Record the courier dropping the cell at the exchange, then return by the westbound lower passage and rewind. Take the lower approach to collect it; the replay holds the far gate.", 20, 12),
  entry: point(2, 3), machine: {id: "machine", rect: tileRect(2, 9), activationCenter: point(2, 9), rewindSeconds: 12},
  exit: { id: "exit", rect: tileRect(18, 4) },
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
  plates: [{id: "distant-plate", rect: tileRect(8, 8), doorId: "plate-gate"}], cells: [item("exchange-cell", "amber", 5.75, 3)], sockets: [socket("amber-socket", 15, 4, "amber", "socket-gate")],
  passages: [{id: "upper-eastbound", rect: area(4, 2.5, 5, 3.5), allowedDirection: "east"}, {id: "middle-eastbound", rect: area(4, 5.5, 5, 6.5), allowedDirection: "east"}, {id: "lower-westbound", rect: area(4, 8.5, 5, 9.5), allowedDirection: "west"}],
  relays: [], bridges: [], shutters: [],
}
