import { area, passageRect, wall } from "../room-authoring.js";
import type { RoomAsset } from "../room-authoring.js";
import { afterYou } from "./afterYou.js";

export const holdThatThought: RoomAsset = {
  ...afterYou,
  id: "hold-that-thought",
  title: "Hold That Thought",
  hint: "Pause on both upper plates to record your route. After rewinding, go back to the middle door, then loop around above. Hold the switch below the door until your past self gets through.",
  machine: { ...afterYou.machine, rewindSeconds: 20 },
  walls: [
    wall("return-divider", 4, 1.5, 11.5, 2.5),
    wall("machine-side-divider", 12.5, 1.5, 24, 2.5),
    ...afterYou.walls.slice(1),
  ],
  plates: [
    afterYou.plates[0],
    { id: "return-plate", rect: area(10.75, 5.5, 11.75, 6.25), doorId: "middle-door" },
    afterYou.plates[2],
  ],
  doorTriggers: [{ id: "help-back-trigger", rect: area(11.5, 2.5, 12.5, 4.5), doorId: "middle-door", showConnector: false }],
  passages: [passageRect("return-west", 4, 0, 11.5, 1.5, "west")],
};
