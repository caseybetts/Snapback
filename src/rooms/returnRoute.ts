import { area, point, tileRect, machine, cellDoor, passageRect, campaignMovement, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const returnRoute: RoomAsset = {
  id: "return-route", title: "Return Route",
  hint: "Follow the paint through the upper passage to the plate. Loop below the wall into the recessed machine bay, then rewind and stay below the wall to reach the door.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "loop-north-west", rect: area(0, 4, 2, 5) },
    { id: "loop-north-middle", rect: area(3, 4, 7, 5) },
    { id: "loop-north-east", rect: area(8, 4, 10, 5) },
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
    { id: "machine-bay-north", rect: area(4, 6.5, 7, 7.5) },
  ], entry: point(2.5, 5.5), machine: { id: "machine", rect: tileRect(5.5, 8), activationCenter: point(5.5, 8), rewindSeconds: 12 }, exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [{ id: "plate-upper", rect: tileRect(5, 2), doorId: "door-upper" }],
  doors: [cellDoor("door-upper", 4, 6)], passages: [
    passageRect("upper-approach", 7, 4, 8, 5, "north"),
    passageRect("lower-return", 2, 4, 3, 5, "south"),
  ], paintPatches: [
    { id: "upper-wall-route", rect: area(7, 4.125, 7.75, 4.4375) },
    { id: "lower-machine-loop", rect: area(3, 8.5, 6.5, 8.875) },
  ], movement: campaignMovement,
}
