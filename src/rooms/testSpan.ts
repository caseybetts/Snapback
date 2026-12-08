import { area, point, tileRect, machine, passageRect, campaignMovement } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const testSpan: RoomAsset = {
  id: "test-span", title: "Test Span",
  hint: "The bridge collapses once you clear it. The lower passage leads back to the machine if you want to rewind and restore the span.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 3.5) },
    { id: "divider-middle", rect: area(10, 6.5, 11, 7.5) },
    { id: "divider-south", rect: area(10, 9, 11, 10) },
  ], entry: point(2, 5), machine: machine(15), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [], doors: [],
  bridges: [{ id: "fragile-span", rect: area(10, 3.5, 11, 6.5) }],
  passages: [passageRect("return-west-only", 10, 7.5, 11, 9, "west")], movement: campaignMovement,
}
