import { routeTools } from "./pit-campaign-routes.mjs";

function waitUntil(tools, tick) {
  while (tools.state().tick < tick) tools.step("idle");
}

function finishEast(session, tools) {
  for (let i = 0; i < 450 && tools.state().mode === "playing"; i++) tools.step("east");
  const view = tools.state();
  if (view.mode !== "exiting") throw new Error(view.room.id + " did not reach the exit");
  session.finishPresentation(view.presentation.phase, view.presentation.generation);
}

export function runPassingPlace(session, observe) {
  const tools = routeTools(session, observe);
  const { go, action, state } = tools;
  go("x", 7.5);
  const departureTick = state().tick;
  go("x", 8.65); go("y", 5); go("x", 11.35); go("y", 6);
  go("x", 15); go("y", 4);
  waitUntil(tools, departureTick + 720 - 54);
  go("y", 6); go("x", 13.5); action();
  go("x", 11.35); go("y", 7); go("x", 8.65); go("y", 6);
  go("x", 4.75); go("y", 9);
  for (let i = 0; i < 300 && !state().snapshot.doors["exit-gate"].open; i++) tools.step("idle");
  go("y", 11.75);
  finishEast(session, tools);
  return tools.commands;
}

export function runLeaveMeALane(session, observe) {
  const tools = routeTools(session, observe);
  const { go, action } = tools;
  go("x", 2); go("y", 3.75); go("x", 14.75);
  waitUntil(tools, 600);
  go("x", 13.6); go("y", 10.75); go("x", 3); go("y", 6);
  waitUntil(tools, 1019); action();

  go("y", 8.25); go("x", 14.75);
  waitUntil(tools, 820);
  go("y", 10.75); go("x", 3); go("y", 6);
  waitUntil(tools, 1099); action();

  go("x", 15);
  while (!tools.state().snapshot.doors["south-gate"].open && tools.state().tick < 500) tools.step("idle");
  finishEast(session, tools);
  return tools.commands;
}
