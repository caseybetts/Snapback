import { area, point, tileRect, machine, cellDoor, passageRect, campaignMovement, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const serviceTunnel: RoomAsset = {
  id: "service-tunnel", title: "Service Tunnel",
  hint: "The service wall has an eastbound upper passage and a westbound lower passage. Record the upper relay route, return below, and rewind.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
    { id: "service-wall-north", rect: area(6, 0, 7, 1.25) },
    { id: "service-wall-middle", rect: area(6, 2.75, 7, 7.5) },
    { id: "service-wall-south", rect: area(6, 9, 7, 10) },
  ], entry: point(2, 5), machine: machine(14), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [], doors: [cellDoor("relay-door", 4, 6)], relays: [{ id: "service-relay", rect: tileRect(8, 2), doorId: "relay-door" }],
  passages: [
    passageRect("service-eastbound", 6, 1.25, 7, 2.75, "east"),
    passageRect("service-return", 6, 7.5, 7, 9, "west"),
  ], movement: campaignMovement,
}
