import { area, point, tileRect, machine, campaignMovement } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const pulseChamber: RoomAsset = {
  id: "pulse-chamber", title: "Pulse Chamber",
  hint: "Watch the shutter's pulse, wait in the clear area beside it, and cross while its opening is generous.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) },
    { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: machine(12), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [], doors: [],
  shutters: [{ id: "pulse-shutter", rect: area(10, 4, 11, 6), periodTicks: 240, openTicks: 150, phaseOffsetTicks: 45 }],
  movement: campaignMovement,
}
