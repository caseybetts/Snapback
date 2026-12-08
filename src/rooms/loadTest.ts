import { area, point, tileRect, machine, passageRect, campaignMovement } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const loadTest: RoomAsset = {
  id: "load-test", title: "Load Test",
  hint: "Record a crossing and hold the far plate for a few seconds. Return by the westbound passage and rewind. Use the other lane, keeping someone on the bridge until both versions have entered.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "bridge-north", rect: area(10, 0, 11, 3) },
    { id: "bridge-south", rect: area(10, 7, 11, 7.5) },
    { id: "bridge-bottom", rect: area(10, 9, 11, 10) },
    { id: "exit-north", rect: area(14, 0, 15, 4) },
    { id: "exit-south", rect: area(14, 6, 15, 10) },
  ], entry: point(2, 5), machine: machine(16), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [{ id: "far-plate", rect: tileRect(12, 2), doorId: "exit-door" }],
  doors: [{ id: "exit-door", rect: area(14, 4, 15, 6), initialOpen: false }],
  bridges: [{ id: "wide-span", rect: area(10, 3, 11, 7) }],
  passages: [passageRect("return-west-only", 10, 7.5, 11, 9, "west")], movement: campaignMovement,
}
