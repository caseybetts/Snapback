import { area, point, tileRect, machine, campaignMovement, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const phaseShift: RoomAsset = {
  id: "phase-shift", title: "Phase Shift",
  hint: "Cross the plate door while your replay holds it open. Use the bay between the two dividers to wait for the shutter.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "plate-wall-north", rect: area(6, 0, 7, 4) }, { id: "plate-wall-south", rect: area(6, 6, 7, 10) },
    { id: "shutter-wall-north", rect: area(12, 0, 13, 4) }, { id: "shutter-wall-south", rect: area(12, 6, 13, 10) },
  ], entry: point(2, 5), machine: machine(14), exit: { id: "exit", rect: tileRect(16, 5) },
  plates: [{ id: "phase-plate", rect: tileRect(4, 2), doorId: "plate-door" }],
  doors: [{ id: "plate-door", rect: area(6, 4, 7, 6), initialOpen: false }],
  shutters: [{ id: "phase-shutter", rect: area(12, 4, 13, 6), periodTicks: 300, openTicks: 210, phaseOffsetTicks: 30 }],
  movement: campaignMovement,
}
