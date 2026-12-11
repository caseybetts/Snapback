import type { RoomAsset } from "../levels.js";
import { area, point } from "../room-authoring.js";

export const leapfrog: RoomAsset = {
  "id": "leapfrog",
  "title": "Leapfrog",
  "hint": "Find the plates that open each route, then rewind and use the closing doors to help your replay reach the exit.",
  "bounds": area(0, 0, 20, 12),
  "walls": [
    {
      "id": "walls-3",
      "rect": area(3, 5, 20, 5.25)
    },
    {
      "id": "walls-4",
      "rect": area(3, 0, 6, 3)
    },
    {
      "id": "walls-4-copy",
      "rect": area(3, 7.25, 5.5, 12)
    },
    {
      "id": "walls-4-copy-2",
      "rect": area(9.25, 2, 11.25, 5)
    },
    {
      "id": "walls-4-copy-2-copy",
      "rect": area(13.5, 0, 15, 3)
    },
    {
      "id": "walls-4-copy-2-copy-2",
      "rect": area(17, 2, 20, 5)
    },
    {
      "id": "walls-4-copy-2-copy-3",
      "rect": area(8, 5.25, 11.25, 8.25)
    },
    {
      "id": "walls-4-copy-2-copy-4",
      "rect": area(5.5, 10.25, 20, 12)
    },
    {
      "id": "walls-9",
      "rect": area(18.25, 7.25, 20, 10.25)
    },
    {
      "id": "walls-10",
      "rect": area(14, 5.25, 16.5, 7.5)
    },
    {
      "id": "walls-11",
      "rect": area(14, 7.5, 15.5, 8.5)
    }
  ],
  "entry": point(1, 3),
  "entryDoor": {
    "id": "entry-door",
    "rect": area(0, 2, 0.5, 4),
    "inward": "east"
  },
  "exit": {
    "id": "exit",
    "rect": area(19.5, 5.25, 20, 7.25)
  },
  "exitDoor": {
    "id": "exit-door",
    "rect": area(19.5, 5.25, 20, 7.25),
    "inward": "west"
  },
  "machine": {
    "id": "machine",
    "rect": area(0.75, 9.25, 2.25, 10.75),
    "activationCenter": point(1.5, 10),
    "rewindSeconds": 20
  },
  "plates": [
    {
      "id": "plates-1",
      "rect": area(3.25, 3.5, 4.5, 4.5),
      "doorId": "doors-1"
    },
    {
      "id": "plates-2",
      "rect": area(7.5, 3.5, 8.75, 4.5),
      "doorId": "doors-5"
    },
    {
      "id": "plates-3",
      "rect": area(11.5, 0.5, 12.75, 1.5),
      "doorId": "doors-6"
    },
    {
      "id": "plates-4",
      "rect": area(5.25, 5.75, 6.5, 6.75),
      "doorId": "closing-door"
    },
    {
      "id": "plates-5",
      "rect": area(12, 6, 13.25, 7),
      "doorId": "closing-door-2"
    },
    {
      "id": "plates-6",
      "rect": area(16.5, 8.75, 17.75, 9.75),
      "doorId": "closing-door-3"
    },
    {
      "id": "plates-7",
      "rect": area(18, 0.5, 19.25, 1.5),
      "doorId": "doors-7"
    }
  ],
  "doors": [
    {
      "id": "doors-1",
      "rect": area(3.75, 5.25, 4, 7.25),
      "initialOpen": false
    },
    {
      "id": "closing-door",
      "rect": area(5.75, 3, 6, 5),
      "initialOpen": true
    },
    {
      "id": "closing-door-2",
      "rect": area(10, 0, 10.25, 2),
      "initialOpen": true
    },
    {
      "id": "closing-door-3",
      "rect": area(15, 2.75, 17, 3),
      "initialOpen": true
    },
    {
      "id": "doors-5",
      "rect": area(9.5, 8.25, 9.75, 10.25),
      "initialOpen": false
    },
    {
      "id": "doors-6",
      "rect": area(14.75, 8.5, 15, 10.25),
      "initialOpen": false
    },
    {
      "id": "doors-7",
      "rect": area(16.5, 7.25, 18.25, 7.5),
      "initialOpen": false
    }
  ],
  "movement": {
    "speed": 18,
    "halfWidth": 64,
    "halfHeight": 64,
    "pairInset": 16
  },
  "doorTriggers": [
    {
      "id": "closing-door-trigger",
      "rect": area(0, 7.25, 3, 7.5),
      "doorId": "closing-door",
      "showConnector": true
    },
    {
      "id": "closing-door-trigger-2",
      "rect": area(0, 7.5, 3, 7.75),
      "doorId": "closing-door-2",
      "showConnector": true
    },
    {
      "id": "closing-door-trigger-3",
      "rect": area(0, 7.75, 3, 8),
      "doorId": "closing-door-3",
      "showConnector": true
    }
  ]
};
