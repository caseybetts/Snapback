import { area, point, frame } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const pitCrossing: RoomAsset = {
  ...frame("pit-crossing", "Moving Deck", "Board the moving deck at the west dock. Walk toward the front of the deck as it carries you east, then step off when it reaches the shore.", 22, 12),
  bounds: area(0, 0, 22, 12), entry: point(2, 6),
  machine: { id: "machine", rect: area(1.5, 9.5, 2.5, 10.5), activationCenter: point(2, 10), rewindSeconds: 10 },
  exit: { id: "exit", rect: area(19.5, 5.5, 20.5, 6.5) }, walls: [], doors: [], plates: [],
  pits: [{ id: "crossing-pit", rect: area(8, 0, 14, 12) }],
  platforms: [{ id: "crossing-deck", pitId: "crossing-pit", rect: area(7.5, 3, 9.5, 9), end: point(5, 0), speed: 12 }],
};
