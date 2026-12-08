import { area, point, frame } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";

export const platePoweredPit: RoomAsset = {
  ...frame("plate-powered-pit", "Keep the Deck Moving", "Hold the north plate for several seconds, then return to the machine and rewind. Get to the west dock before your replay starts the deck, then ride it across.", 22, 12),
  bounds: area(0, 0, 22, 12), entry: point(2, 6),
  machine: { id: "machine", rect: area(1.5, 9.5, 2.5, 10.5), activationCenter: point(2, 10), rewindSeconds: 10 },
  exit: { id: "exit", rect: area(19.5, 5.5, 20.5, 6.5) }, walls: [], doors: [],
  plates: [{ id: "deck-control", rect: area(4.5, 1.5, 5.5, 2.5) }],
  pits: [{ id: "controlled-pit", rect: area(8, 0, 14, 12) }],
  platforms: [{ id: "controlled-deck", pitId: "controlled-pit", rect: area(7.5, 3, 9.5, 9), end: point(5, 0), speed: 12, plateId: "deck-control" }],
};
