import type { RoomAsset } from "../levels.js";
import { area, point } from "../room-authoring.js";

export const pardonMe: RoomAsset = {
  "id": "pardon-me",
  "title": "Pardon Me",
  "hint": "Hold the plate, return to the machine and rewind. Let your replay keep the exit door open while you make your way to the exit.",
  "bounds": area(0, 0, 18, 10),
  "walls": [
    {
      "id": "divider-north",
      "rect": area(0, 0, 14.25, 1)
    },
    {
      "id": "divider-south",
      "rect": area(2.5, 8.75, 18, 10)
    },
    {
      "id": "walls-3",
      "rect": area(0, 2.5, 10, 3.5)
    },
    {
      "id": "walls-4",
      "rect": area(15.5, 1.25, 18, 3.5)
    },
    {
      "id": "walls-5",
      "rect": area(2, 4.25, 17, 5)
    },
    {
      "id": "walls-6",
      "rect": area(2.5, 6, 7.75, 7.75)
    },
    {
      "id": "walls-7",
      "rect": area(0, 4.25, 1, 5)
    },
    {
      "id": "walls-6-copy",
      "rect": area(15, 6, 17, 7.75)
    },
    {
      "id": "walls-5-copy",
      "rect": area(7.75, 6.75, 9, 7.75)
    },
    {
      "id": "walls-10",
      "rect": area(17, 3.5, 18, 4.5)
    },
    {
      "id": "walls-6-copy-copy",
      "rect": area(9, 6, 13.75, 7.75)
    },
    {
      "id": "walls-5-copy-copy",
      "rect": area(13.75, 6, 15, 6.75)
    },
    {
      "id": "walls-3-copy",
      "rect": area(12.25, 2.5, 14.25, 3.5)
    },
    {
      "id": "walls-5-copy-copy-2",
      "rect": area(10, 3, 12.25, 3.5)
    },
    {
      "id": "walls-6-copy-2",
      "rect": area(0, 6, 0.75, 7.75)
    },
    {
      "id": "walls-5-copy-copy-3",
      "rect": area(0.75, 6, 2.5, 6.75)
    },
    {
      "id": "divider-south-copy",
      "rect": area(0, 8.75, 0.75, 10)
    }
  ],
  "entry": point(0.25, 1.75),
  "machine": {
    "id": "machine",
    "rect": area(1.25, 7, 2, 7.75),
    "activationCenter": point(1.625, 7.375),
    "rewindSeconds": 20
  },
  "exit": {
    "id": "exit",
    "rect": area(17.46875, 0, 18, 1.03125)
  },
  "plates": [
    {
      "id": "plate-upper",
      "rect": area(1.25, 9, 2, 9.75),
      "doorId": "door-upper"
    }
  ],
  "doors": [
    {
      "id": "door-upper",
      "rect": area(16.25, 0, 16.5, 1.25),
      "initialOpen": false
    }
  ],
  "movement": {
    "speed": 18,
    "halfWidth": 64,
    "halfHeight": 64,
    "pairInset": 16
  },
  "entryDoor": {
    "id": "entry-doorway",
    "inward": "east",
    "rect": area(0, 1.109375, 0.53125, 2.390625)
  },
  "exitDoor": {
    "id": "exit-doorway",
    "inward": "west",
    "rect": area(17.46875, 0, 18, 1.03125)
  },
  "paintPatches": []
};
