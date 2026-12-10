import type { RoomAsset } from "../room-authoring.js";
import { area, campaignMovement, gate, point, tileRect, wall } from "../room-authoring.js";

// Assembled from the editor export, including its finished edge openings.
export const raceYouThere: RoomAsset = {
  id: "race-you-there",
  title: "Race You There",
  hint: "Loop above the wall to reach the upper plates. After rewinding, take the lower route around the divider and reach the middle switch before your past self reaches the door.",
  bounds: area(0, 0, 24, 10),
  entry: point(0.265625, 3.5),
  machine: {
    id: "machine", rect: tileRect(22.25, 3.5),
    activationCenter: point(22.25, 3.5), rewindSeconds: 20,
  },
  entryDoor: { id: "entry-doorway", inward: "east", rect: area(0, 2.859375, 0.53125, 4.140625) },
  exitDoor: { id: "exit-doorway", inward: "west", rect: area(23.46875, 5.859375, 24, 7.140625) },
  exit: { id: "exit", rect: area(23.46875, 5.859375, 24, 7.140625) },
  movement: campaignMovement,
  walls: [
    wall("return-divider", 4, 1.5, 11.5, 2.5),
    wall("machine-side-divider", 12.5, 1.5, 24, 2.5),
    wall("lane-divider", 4, 4.5, 24, 5.5),
    wall("helper-south", 0, 7.5, 7.25, 10),
    wall("walls-5", 4, 2.5, 4.75, 4.5),
    wall("helper-south-copy", 11.75, 7.5, 24, 10),
    wall("walls-7", 9, 5.5, 10, 7.75),
  ],
  doors: [
    gate("first-door", 6.75, 5.5, 7.25, 7.5),
    { ...gate("middle-door", 14.25, 2.5, 14.75, 4.5), initialOpen: true },
    gate("last-door", 19, 5.5, 19.5, 7.5),
  ],
  plates: [
    { id: "first-plate", rect: area(6.75, 2.5, 7.25, 4.5), doorId: "first-door" },
    { id: "return-plate", rect: area(14.25, 5.5, 14.75, 7.5), doorId: "middle-door" },
    { id: "last-plate", rect: area(19, 2.75, 19.5, 4.25), doorId: "last-door" },
  ],
  doorTriggers: [
    { id: "help-back-trigger", rect: area(4, 5.5, 4.25, 7.5), doorId: "middle-door", showConnector: false },
  ],
};
