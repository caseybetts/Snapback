import { area, point, tileRect, machine, frame, wall, gate, socket, item } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const bridgeRelay: RoomAsset = {
  ...frame("bridge-relay", "Bridge Relay", "Deliver the cell across the bridge and hold the far plate. The avatar machine is beyond the span; use the lower westbound lane to escape if the bridge collapses.", 20, 12),
  walls: [
    wall("bridge-north", 9, 0, 10, 3),
    wall("bridge-south", 9, 7, 10, 8),
    wall("bridge-bottom", 9, 9, 10, 12),
    wall("socket-divider-north", 12, 0, 13, 4),
    wall("socket-divider-south", 12, 6, 13, 12),
    wall("plate-divider-north", 16, 0, 17, 4),
    wall("plate-divider-south", 16, 6, 17, 12),
  ],
  entry: point(2, 5), machine: {id: "machine", rect: tileRect(14, 10), activationCenter: point(14, 10), rewindSeconds: 10},
  doors: [gate("socket-gate", 12, 4, 13, 6), gate("plate-gate", 16, 4, 17, 6)],
  plates: [{id: "far-plate", rect: tileRect(14, 2), doorId: "plate-gate"}], cells: [item("bridge-cell", "amber", 4, 5)], sockets: [socket("far-socket", 11, 8, "amber", "socket-gate")],
  bridges: [{id: "shared-bridge", rect: area(9, 3, 10, 7)}], passages: [{id: "westbound-return", rect: area(9, 8, 10, 9), allowedDirection: "west"}], relays: [], shutters: [],
  paintPatches: [
    { id: "bridge-approach", rect: area(7, 5.375, 9, 5.8125) },
    { id: "lower-return", rect: area(7, 8.125, 9, 8.5) },
  ],
}
