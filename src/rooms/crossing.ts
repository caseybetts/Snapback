import { area, point, tileRect, machine, cellDoor, campaignMovement } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const crossing: RoomAsset = {
  id: "crossing", title: "The Crossing",
  hint: "Hold the plate for a few seconds, then return to the machine and rewind. Go right past the plate's column, then up to line up with the door. If the door is closed, wait for your replay.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(11), exit: { id: "exit", rect: tileRect(18, 5) },
  plates: [{ id: "plate-upper", rect: tileRect(4, 2), doorId: "door-upper" }],
  doors: [cellDoor("door-upper", 4, 6)], movement: campaignMovement,
}
