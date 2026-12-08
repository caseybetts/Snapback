import { area, point, tileRect, machine, oneWay, passageRect, campaignMovement, wall, gate } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
export const finalExperiment: RoomAsset = {
  id: "final-experiment", title: "Final Experiment",
  hint: "Latch the relay, cross the bridge, and hold the far plate before returning by the westbound passage. Rewind and share the bridge with your replay. The shutter guards the exit beyond the plate door.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "relay-wall-north", rect: area(6, 0, 7, 4) }, { id: "relay-wall-south", rect: area(6, 6, 7, 10) },
    { id: "bridge-north", rect: area(10, 0, 11, 3) },
    { id: "bridge-south-upper", rect: area(10, 7, 11, 7.5) },
    { id: "bridge-south-lower", rect: area(10, 9, 11, 10) },
    { id: "gate-north", rect: area(13, 0, 14, 4) }, { id: "gate-south", rect: area(13, 6, 14, 10) },
    { id: "shutter-north", rect: area(15, 0, 16, 4) }, { id: "shutter-south", rect: area(15, 6, 16, 10) },
  ], entry: point(2, 5), machine: machine(19), exit: { id: "exit", rect: tileRect(17, 5) },
  plates: [{ id: "far-plate", rect: tileRect(12, 2), doorId: "final-door" }],
  doors: [
    { id: "relay-door", rect: area(6, 4, 7, 6), initialOpen: false },
    { id: "final-door", rect: area(13, 4, 14, 6), initialOpen: false },
  ],
  relays: [{ id: "final-relay", rect: tileRect(4, 2), doorId: "relay-door" }],
  passages: [oneWay("final-eastbound", 4, 4, "east"), passageRect("return-west-only", 10, 7.5, 11, 9, "west")],
  bridges: [{ id: "handoff-span", rect: area(10, 3, 11, 7) }],
  shutters: [{ id: "exit-shutter", rect: area(15, 4, 16, 6), periodTicks: 360, openTicks: 240, phaseOffsetTicks: 90 }],
  movement: campaignMovement,
}
