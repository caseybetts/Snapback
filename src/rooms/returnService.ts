import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const returnService: RoomAsset = {
  ...frame("return-service", "Return Service", "Carry the cell east through the upper lane and install it. Hold the far plate for a few seconds, return west below, then rewind and take the middle shortcut.", 20, 12),
  walls: [
    wall("service-top", 5, 0, 6, 1.5),
    wall("service-upper-middle", 5, 2.5, 6, 4.5),
    wall("service-lower-middle", 5, 5.5, 6, 7.5),
    wall("service-bottom", 5, 8.5, 6, 12),
    wall("socket-wall-north", 12, 0, 13, 4),
    wall("socket-wall-south", 12, 6, 13, 12),
    wall("plate-wall-north", 17, 0, 18, 4),
    wall("plate-wall-south", 17, 6, 18, 12),
  ],
  entry: point(2, 5), machine: {id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 14},
  doors: [gate("socket-gate", 12, 4, 13, 6), gate("pressure-gate", 17, 4, 18, 6)], plates: [{id: "return-plate", rect: tileRect(15, 8), doorId: "pressure-gate"}],
  cells: [item("service-cell", "amber", 3, 2)], sockets: [socket("service-socket", 9, 4, "amber", "socket-gate")],
  passages: [{id: "eastbound-service", rect: area(5, 1.5, 6, 2.5), allowedDirection: "east"}, {id: "eastbound-shortcut", rect: area(5, 4.5, 6, 5.5), allowedDirection: "east"}, {id: "westbound-return", rect: area(5, 7.5, 6, 8.5), allowedDirection: "west"}], relays: [], bridges: [], shutters: [],
}
