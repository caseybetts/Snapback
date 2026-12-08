import { area, frame, gate, passageRect, point, tileRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const leaveMeALane: RoomAsset = {
  ...frame("leave-me-a-lane", "Leave Me a Lane",
    "Both plates must be held while you cross to the exit. Plan each crossing and return below to rewind.", 24, 13),
  entry: point(2, 6),
  exit: { id: "exit", rect: tileRect(22, 6) },
  machine: { id: "machine", rect: tileRect(3, 6), activationCenter: point(3, 6), rewindSeconds: 17 },
  walls: [
    wall("span-north", 9, 0, 13, 3),
    wall("span-south", 9, 9, 13, 10),
    wall("return-south", 9, 11.5, 13, 13),
    wall("first-gate-north", 16, 0, 17, 5.25),
    wall("first-gate-south", 16, 6.75, 17, 13),
    wall("second-gate-north", 19, 0, 20, 5.25),
    wall("second-gate-south", 19, 6.75, 20, 13),
    wall("north-alcove", 14, 4.75, 16, 5.25),
    wall("south-alcove", 14, 6.75, 16, 7.25),
  ],
  doors: [gate("north-gate", 16, 5.25, 17, 6.75), gate("south-gate", 19, 5.25, 20, 6.75)],
  plates: [
    { id: "north-plate", rect: tileRect(14.75, 3.75), doorId: "north-gate" },
    { id: "south-plate", rect: tileRect(14.75, 8.25), doorId: "south-gate" },
  ],
  bridges: [{ id: "three-lane-span", rect: area(9, 3, 13, 9) }],
  passages: [passageRect("return-west-only", 9, 10, 13, 11.5, "west")],
};
