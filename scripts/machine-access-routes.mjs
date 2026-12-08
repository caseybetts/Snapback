import { routeTools } from "./pit-campaign-routes.mjs";

export function runMachineAccessRoute(session, observe) {
  const { commands, go, step, action, state } = routeTools(session, observe);
  const id = state().room.id;
  const wait = ticks => {
    for (let i = 0; i < ticks; i++) step("idle");
  };
  if (id === "long-way-round") {
    go("x", 6); go("y", 10.75); go("x", 10.5); go("y", 8.75); action();
    go("y", 5.5); go("x", 3); go("y", 4.75); action();
    go("y", 5.5); go("x", 3.75); wait(600); go("x", 5);
    go("y", 2); action();
    go("y", 5.5);
  } else {
    go("x", 4); action(); go("x", 5); wait(720);
    go("x", 8); go("y", 6.5);
    // Cross early enough in the open phase to clear the shutter.
    while (state().tick % 360 >= 190) step("idle");
    go("y", 4.75); action(); go("y", 2); action();
    go("x", 12); go("y", 7.5);
  }
  for (let i = 0; i < 350 && state().mode === "playing"; i++) step("east");
  if (state().mode !== "exiting") throw new Error(id + " did not reach the exit");
  const end = state().presentation;
  if (end) session.finishPresentation(end.phase, end.generation);
  return commands;
}
