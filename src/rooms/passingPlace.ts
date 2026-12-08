import { area, frame, gate, point, tileRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const passingPlace: RoomAsset = {
  ...frame("passing-place", "Passing Place",
    "Cross to the plate and hold it before you rewind. Pick a side of the divider and remember it on your way back.", 20, 13),
  entry: point(2, 6),
  exit: { id: "exit", rect: tileRect(18, 11.75) },
  machine: { id: "machine", rect: tileRect(13.5, 6), activationCenter: point(13.5, 6), rewindSeconds: 12 },
  walls: [
    wall("span-north", 8, 0, 12, 4.5),
    wall("span-south", 8, 7.5, 12, 10.5),
    wall("west-neck-north", 7, 4.5, 8, 5.5),
    wall("west-neck-south", 7, 6.5, 8, 7.5),
    wall("east-neck-north", 12, 4.5, 13, 5.5),
    wall("east-neck-south", 12, 6.5, 13, 7.5),
    wall("exit-lane-west", 0, 9.5, 4, 10.5),
    wall("exit-lane-east", 5.5, 9.5, 20, 10.5),
  ],
  doors: [
    gate("sealed-divider", 9.25, 5.5, 10.75, 6.5),
    gate("exit-gate", 4, 9.5, 5.5, 10.5),
  ],
  plates: [{ id: "far-plate", rect: tileRect(15, 4), doorId: "exit-gate" }],
  bridges: [{ id: "passing-span", rect: area(8, 4.5, 12, 7.5) }],
};
