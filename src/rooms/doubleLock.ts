import { area, point, tileRect, machine, cellDoor, campaignMovement, gate } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const doubleLock: RoomAsset = {
  id: "double-lock", title: "Double Lock",
  hint: "Use two rewinds to leave one replay on each plate. Both halves of the gate must be held open.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4.625) },
    { id: "divider-south", rect: area(10, 5.375, 11, 10) },
  ], entry: point(2, 5), machine: machine(10), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [
    { id: "plate-upper", rect: tileRect(4, 2), doorId: "door-upper" },
    { id: "plate-lower", rect: tileRect(4, 7), doorId: "door-lower" },
  ], doors: [cellDoor("door-upper", 4.625, 5), cellDoor("door-lower", 5, 5.375)], movement: campaignMovement,
}
