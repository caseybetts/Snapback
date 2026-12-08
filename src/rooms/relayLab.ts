import { area, point, tileRect, machine, cellDoor, campaignMovement } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const relayLab: RoomAsset = {
  id: "relay-lab", title: "Relay Lab",
  hint: "Touch the floor relay to latch its door open. The door stays open when you step away.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(12), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [], doors: [cellDoor("relay-door", 4, 6)], relays: [{ id: "floor-relay", rect: tileRect(5, 2), doorId: "relay-door" }],
  movement: campaignMovement,
}
