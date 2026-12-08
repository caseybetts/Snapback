import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const keepClear: RoomAsset = {
  ...frame("keep-the-route-clear", "Keep the Route Clear", "Record a delivery and plate hold through the north lane. After rewinding, trigger the relay from the south and let your courier clear the junction before heading north.", 20, 12),
  entry: point(2, 5), machine: {id: "machine", rect: tileRect(2, 9), activationCenter: point(2, 9), rewindSeconds: 16},
  walls: [
    wall("lane-baffle", 7, 5.5, 8.5, 6.5),
    wall("junction-north", 6, 0, 7, 2.5),
    wall("junction-south-upper", 6, 3.5, 7, 8.5),
    wall("junction-south-lower", 6, 9.5, 7, 12),
    wall("socket-wall-north", 10, 0, 11, 2),
    wall("socket-wall-south", 10, 4, 11, 12),
    wall("plate-wall-north", 13, 0, 14, 4),
    wall("plate-wall-south", 13, 6, 14, 12),
    wall("exit-north", 16, 0, 17, 4),
    wall("exit-south", 16, 6, 17, 12),
  ],
  doors: [gate("socket-gate", 10, 2, 11, 4), gate("plate-gate", 13, 4, 14, 6), gate("relay-gate", 16, 4, 17, 6)],
  plates: [{id: "north-plate", rect: tileRect(11.75, 2), doorId: "plate-gate"}], cells: [item("route-cell", "amber", 3, 2)], sockets: [socket("route-socket", 8, 3, "amber", "socket-gate")],
  relays: [{id: "south-relay", rect: tileRect(8, 9), doorId: "relay-gate"}], passages: [{id: "live-eastbound", rect: area(6, 8.5, 7, 9.5), allowedDirection: "east"}], bridges: [], shutters: [],
}
