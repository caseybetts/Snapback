import { levelAsset as baselineAsset, loadLevelPack as loadBaseline } from "./baseline-fixtures.mjs";
import { createSession } from "../dist/js/session.js";
import { baselineCampaign } from "./campaign-route-briefs.mjs";
import { expansionRoutes } from "./round-campaign-routes.mjs";
import { runObjectPortalRoute, runReturnRoute } from "./object-time-machine-route.mjs";
import { runThirdBridgeRoute } from "./third-bridge-route.mjs";
import { runPitCrossingRoute, runPlatePoweredPitRoute } from "./pit-campaign-routes.mjs";
import { runMachineAccessRoute } from "./machine-access-routes.mjs";
import { runPassingPlace, runLeaveMeALane } from "./bridge-planning-routes.mjs";
import { runRaceYouThereRoute, runReciprocalDoorRoute } from "./reciprocal-door-routes.mjs";
const directions = { E:"east", W:"west", N:"north", S:"south", I:"idle" };
const live = session => session.readView().avatars.find(avatar => avatar.role === "live");

export function finishAnimation(session) {
  const animation = session.readView().presentation;
  if (animation) session.finishPresentation(animation.phase, animation.generation);
}

export function baselineTrajectory(id) {
  const asset = baselineAsset.rooms[id];
  const session = createSession(loadBaseline({ order:[id], rooms:{[id]:asset} }).value).value;
  const expansion = expansionRoutes[id];
  const recipe = expansion
    ? [expansion.courier, expansion.courierOne, expansion.courierTwo, expansion.liveAfterRewind].flatMap(steps => steps ?? [])
    : baselineCampaign.find(([title]) => title === asset.title)[1];
  const frames = [];
  const step = (direction, actionPressed = false) => {
    session.step({ direction, actionPressed });
    const view = session.readView();
    if (view.mode === "broken" || view.mode === "diagnostic") throw new Error(id + " baseline failed at " + view.tick);
    frames.push({ position:{...live(session).position}, direction, actionPressed, tick:view.tick });
  };
  for (const [code, count, action] of recipe) {
    for (let i=0;i<count;i++) step(directions[code], !!action && i===count-1);
  }
  for(let i=0;session.readView().mode==="playing" && i<800;i++) step("east");
  if(session.readView().mode!=="game-complete") throw new Error(id+" baseline did not finish");
  return { frames, start:asset.entry };
}

/** Drive target poses using real commands at the new speed, retaining authored waits. */
export function runCurrentRoute(session, observe = () => {}) {
  const id=session.readView().room.id;
  if(id === "object-time-machine") return runObjectPortalRoute(session, observe);
  if(id === "return-route") return runReturnRoute(session, observe);
  if(id === "bridge-relay") return runThirdBridgeRoute(session, observe);
  if(id === "pit-crossing") return runPitCrossingRoute(session, observe);
  if(id === "plate-powered-pit") return runPlatePoweredPitRoute(session, observe);
  if(id === "passing-place") return runPassingPlace(session, observe);
  if(id === "leave-me-a-lane") return runLeaveMeALane(session, observe);
  if(id === "after-you" || id === "hold-that-thought") return runReciprocalDoorRoute(session, observe);
  if(id === "race-you-there") return runRaceYouThereRoute(session, observe);
  if(id === "long-way-round" || id === "someone-already-did-that") return runMachineAccessRoute(session, observe);
  const { frames, start }=baselineTrajectory(id);
  const scale=session.readView().room.coordinateScale;
  const commands=[];
  finishAnimation(session);
  const step=(direction,actionPressed=false) => {
    const transition=session.step({direction,actionPressed});
    commands.push({direction,actionPressed});
    const view=session.readView();
    observe(view,transition);
    if(["broken","diagnostic"].includes(view.mode)) throw new Error(id+" failed at "+view.tick+" "+JSON.stringify(view.failure??view.diagnostic,(_,v)=>typeof v==="bigint"?String(v):v));
  };
  while(live(session).position.x/scale < start.x-9) step("east");
  for(const frame of frames) {
    const current=live(session).position;
    const axes=frame.direction;
    const delta=axes==="east"||axes==="west" ? frame.position.x-current.x/scale : frame.position.y-current.y/scale;
    const sign=axes==="east"||axes==="south"?1:-1;
    const direction=axes!=="idle" && delta*sign >= 9 ? axes:"idle";
    step(direction,frame.actionPressed);
  }
  const door=session.readView().room.exitDoor;
  const north=door.inward==="south";
  const target=(north ? door.rect.left+door.rect.right : door.rect.top+door.rect.bottom)/(2*scale);
  for(let i=0;session.readView().mode==="playing" && i<100;i++) {
    const position=live(session).position;
    const delta=target-(north?position.x:position.y)/scale;
    if(Math.abs(delta)<9) break;
    step(north?(delta>0?"east":"west"):(delta>0?"south":"north"));
  }
  for(let i=0;session.readView().mode==="playing" && i<800;i++) step(north?"north":"east");
  if(session.readView().mode!=="exiting") throw new Error(id+" did not reach exit: "+JSON.stringify(live(session)));
  finishAnimation(session);
  return commands;
}
