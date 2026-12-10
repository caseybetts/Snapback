import { routeTools } from "./pit-campaign-routes.mjs";

/** Intended recording and handoff for R61–R62, ready for the verification phase. */
export function runReciprocalDoorRoute(session, observe = () => {}) {
  const tools = routeTools(session, observe);
  const { go, step, action, state } = tools;
  const atJamb = state().room.id === "hold-that-thought";
  const wait = ticks => {
    for (let i = 0; i < ticks; i++) step("idle");
  };
  go("x", 4);
  wait(atJamb ? 300 : 780);
  go("x", 17);
  wait(atJamb ? 375 : 480);
  go("x", 21);
  action();

  if (atJamb) go("x", 12);

  // Return above the operator lane, then join the helper lane from its west end.
  go("y", 0.75);
  go("x", 2.5);
  go("y", 6.5);
  if (atJamb) {
    go("x", 11.25);
    go("y", 5.875);
    const room = state().room;
    const middleDoor = room.doors.find(door => door.id === "middle-door");
    const replayCleared = () => state().avatars.some(avatar =>
      avatar.role === "replay" && avatar.position.x - room.movement.halfWidth >= middleDoor.rect.right);
    for (let i = 0; i < 500 && !replayCleared(); i++) step("idle");
    if (!replayCleared()) throw new Error("Replay did not clear the middle door");
    go("y", 6.5);
  } else {
    go("x", 8.5);
    while (state().tick < 980) step("idle");
  }
  go("x", 17);
  for (let i = 0; i < 500 && !state().snapshot.doors["last-door"].open; i++) step("idle");
  for (let i = 0; i < 200 && state().mode === "playing"; i++) step("east");
  if (state().mode !== "exiting") throw new Error(state().room.id + " did not reach the exit");
  const end = state().presentation;
  session.finishPresentation(end.phase, end.generation);
  return tools.commands;
}

export function runRaceYouThereRoute(session, observe = () => {}) {
  const { go, step, action, state, commands } = routeTools(session, observe);
  const wait = ticks => {
    for (let i = 0; i < ticks; i++) step("idle");
  };

  go("x", 2.5);
  go("y", 0.75);
  go("x", 12);
  go("y", 3.5);
  go("x", 7);
  wait(460);
  go("x", 19.25);
  wait(375);
  go("x", 22.25);
  action();

  go("x", 12);
  go("y", 0.75);
  go("x", 2.5);
  go("y", 6.5);
  go("x", 8.125);
  go("y", 8.75);
  go("x", 10.875);
  go("y", 6.5);
  go("x", 14.5);

  const room = state().room;
  const middleDoor = room.doors.find(door => door.id === "middle-door");
  const replayCleared = () => state().avatars.some(avatar =>
    avatar.role === "replay" && avatar.position.x - room.movement.halfWidth >= middleDoor.rect.right);
  for (let i = 0; i < 500 && !replayCleared(); i++) step("idle");
  if (!replayCleared()) throw new Error("Race You There replay did not clear the middle door");

  go("x", 18.5);
  for (let i = 0; i < 500 && !state().snapshot.doors["last-door"].open; i++) step("idle");
  for (let i = 0; i < 200 && state().mode === "playing"; i++) step("east");
  if (state().mode !== "exiting") throw new Error("Race You There did not reach the exit");
  const end = state().presentation;
  session.finishPresentation(end.phase, end.generation);
  return commands;
}
