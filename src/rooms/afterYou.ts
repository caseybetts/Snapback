import { area, frame, gate, passageRect, point, tileRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const afterYou: RoomAsset = {
  ...frame("after-you", "After You",
    "Pause on each upper plate to prepare your partner's route. After rewinding, return left along the top. Once through the first lower door, hold the middle door for your past self.", 24, 10),
  entry: point(2, 3.5),
  exit: { id: "exit", rect: tileRect(22, 6.5) },
  machine: { id: "machine", rect: tileRect(21, 3.5), activationCenter: point(21, 3.5), rewindSeconds: 26 },
  walls: [
    wall("return-divider", 4, 1.5, 19.5, 2.5),
    wall("lane-divider", 4, 4.5, 24, 5.5),
    wall("helper-south", 0, 7.5, 24, 10),
  ],
  doors: [
    gate("first-door", 6, 5.5, 6.5, 7.5),
    { ...gate("middle-door", 11, 2.5, 11.5, 4.5), initialOpen: true },
    gate("last-door", 18, 5.5, 18.5, 7.5),
  ],
  plates: [
    { id: "first-plate", rect: area(3.75, 2.5, 4.25, 4.5), doorId: "first-door" },
    { id: "return-plate", rect: tileRect(8.5, 6.5), doorId: "middle-door" },
    { id: "last-plate", rect: area(16.75, 2.5, 17.25, 4.5), doorId: "last-door" },
  ],
  doorTriggers: [{ id: "help-back-trigger", rect: area(7, 5.5, 8, 7.5), doorId: "middle-door" }],
  passages: [passageRect("return-west", 4, 0, 19.5, 1.5, "west")],
};
