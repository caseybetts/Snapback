import { withEdgeDoors } from "./doorways.js";
import type { LevelPackAsset, RoomAsset } from "./levels.js";
import { area, point, tileRect, standardMovement, CAMPAIGN_SPEED } from "./room-authoring.js";
import { crossing } from "./rooms/crossing.js";
import { returnRoute } from "./rooms/returnRoute.js";
import { doubleLock } from "./rooms/doubleLock.js";
import { loadTest } from "./rooms/loadTest.js";
import { phaseShift } from "./rooms/phaseShift.js";
import { finalExperiment } from "./rooms/finalExperiment.js";
import { longWayRound } from "./rooms/longWayRound.js";
import { someoneAlreadyDidThat } from "./rooms/someoneAlreadyDidThat.js";
import { afterYou } from "./rooms/afterYou.js";
import { holdThatThought } from "./rooms/holdThatThought.js";
import { objectTimeMachine } from "./rooms/objectTimeMachine.js";
import { matching } from "./rooms/matching.js";
import { handoff } from "./rooms/handoff.js";
import { returnService } from "./rooms/returnService.js";
import { powerPressure } from "./rooms/powerPressure.js";
import { timedDelivery } from "./rooms/timedDelivery.js";
import { bridgeRelay } from "./rooms/bridgeRelay.js";
import { twoDeliveries } from "./rooms/twoDeliveries.js";
import { keepClear } from "./rooms/keepClear.js";
import { lastLight } from "./rooms/lastLight.js";
import { pitCrossing } from "./rooms/pitCrossing.js";
import { platePoweredPit } from "./rooms/platePoweredPit.js";
import { passingPlace } from "./rooms/passingPlace.js";
import { leaveMeALane } from "./rooms/leaveMeALane.js";
import { raceYouThere } from "./rooms/raceYouThere.js";
import { leapfrog } from "./rooms/leapfrog.js";
import { pardonMe } from "./rooms/pardonMe.js";
export { CAMPAIGN_SPEED };
export const campaignRooms: readonly RoomAsset[] = [
  crossing, returnRoute, doubleLock,
  loadTest, phaseShift, finalExperiment,
  longWayRound, someoneAlreadyDidThat, afterYou, holdThatThought, objectTimeMachine, matching, handoff, returnService,
  powerPressure, timedDelivery, bridgeRelay, twoDeliveries, keepClear, lastLight,
  pitCrossing, platePoweredPit, passingPlace, leaveMeALane,
].map(withEdgeDoors).concat(raceYouThere, leapfrog, pardonMe);

export const levelAsset: LevelPackAsset = {
  order: campaignRooms.map(room => room.id),
  rooms: Object.fromEntries(campaignRooms.map(room => [room.id, room])),
};
const singleRoom = (room: RoomAsset): LevelPackAsset => ({ order: [room.id], rooms: { [room.id]: room } });
const fixtureCrossing: RoomAsset = {
  id: "crossing", title: "The Crossing",
  hint: "Hold the plate for a few seconds, then return to the machine and rewind. Go right past the plate's column, then up to line up with the door. If the door is closed, wait for your replay.",
  bounds: area(0, 0, 18, 10), walls: [
    { id: "divider-north", rect: area(10, 0, 11, 4) }, { id: "divider-south", rect: area(10, 6, 11, 10) },
  ], entry: point(2, 5), machine: { id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 11 },
  exit: { id: "exit", rect: tileRect(16, 5) }, plates: [{ id: "plate-upper", rect: tileRect(4, 8), doorId: "door-upper" }],
  doors: [{ id: "door-upper", rect: area(10, 4, 11, 6), initialOpen: false }], movement: standardMovement,
};
export const fixturePacks = {
  entryOnPlate: singleRoom({ ...fixtureCrossing, entry: point(4, 2) }),
  earlyReplay: singleRoom({ ...fixtureCrossing, machine: { ...fixtureCrossing.machine, rewindSeconds: 10 } }),
  closedDoorReplay: singleRoom(fixtureCrossing),
} as const;
