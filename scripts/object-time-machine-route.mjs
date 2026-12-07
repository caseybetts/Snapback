const directions = { east:"east", west:"west", north:"north", south:"south" };
const TILE = 256;
const live = session => session.readView().avatars.find(avatar => avatar.role === "live");

/** R48 teaching-room route using only the player command interface. */
export function runObjectTimeMachineRoute(session, observe = () => {}) {
  const id = session.readView().room.id;
  const scale = session.readView().room.coordinateScale;
  const commands = [];
  const entryPresentation = session.readView().presentation;
  if (entryPresentation) session.finishPresentation(entryPresentation.phase, entryPresentation.generation);
  let last = live(session).position;
  let blocked = 0;
  const step = (direction = "idle", actionPressed = false) => {
    const transition = session.step({ direction, actionPressed });
    commands.push({ direction, actionPressed });
    const view = session.readView();
    observe(view, transition);
    const position = live(session)?.position;
    if (position && position.x === last.x && position.y === last.y && direction !== "idle") blocked++;
    else blocked = 0;
    if (blocked > 30) throw new Error(id + " route blocked moving " + direction + " at " + JSON.stringify(position));
    if (position) last = position;
    if (["broken", "diagnostic"].includes(view.mode)) throw new Error(id + " failed at " + view.tick + " " + JSON.stringify(view.failure ?? view.diagnostic, (_, value) => typeof value === "bigint" ? String(value) : value));
    return view;
  };
  const moveTo = (axis, target) => {
    for (let count = 0; count < 1000; count++) {
      const position = live(session).position;
      const value = position[axis] / (scale * TILE);
      const delta = target - value;
      if (Math.abs(delta) <= session.readView().room.movement.speed / (2 * scale * TILE)) return;
      step(directions[axis === "x" ? (delta > 0 ? "east" : "west") : (delta > 0 ? "south" : "north")]);
    }
    throw new Error(id + " route missed waypoint " + axis + "=" + target);
  };
  const action = () => step("idle", true);
  const state = () => session.readView();
  const cell = () => state().snapshot.cells["amber-cell"];
  const waitUntil = tick => {
    while (state().tick < tick && state().mode === "playing") step();
  };

  // Record the long carry through the westbound lane and send at the booth.
  moveTo("x", 15); moveTo("y", 10); moveTo("x", 17);
  action();
  if (cell()?.kind !== "carried") throw new Error(id + " failed to pick up the amber cell at " + JSON.stringify(live(session).position) + " tick " + state().tick);
  moveTo("y", 8.5); moveTo("x", 3); moveTo("y", 11);
  action();
  if (!state().objectTransfer) throw new Error(id + " failed to send the cell at the booth");

  // Return to the machine and rewind early enough to reach the future tray.
  moveTo("x", 5); moveTo("y", 9);
  action();
  if (!state().objectTransfer || state().tick >= state().objectTransfer.arrivalTick + session.readView().room.machine.rewindTicks)
    throw new Error(id + " missed the object arrival rewind window");

  // Meet the first replay at the upper bridge, then wait safely beside the tray.
  let guard = 0;
  while (live(session).position.x / (scale * TILE) < 8.6 && guard++ < 200) step("north-east");
  if (guard >= 200) throw new Error(id + " missed the bridge approach");
  moveTo("y", 4);
  while (!state().snapshot.bridges["receiver-bridge"]?.occupied && guard++ < 500) step();
  if (guard >= 500) throw new Error(id + " replay did not reach the receiver bridge");
  moveTo("x", 13.25); moveTo("y", 3);
  while (!state().snapshot.objectArrivalApplied && guard++ < 1000) step();
  if (guard >= 1000) throw new Error(id + " object did not arrive at the tray");
  moveTo("x", 14);
  action();
  if (cell()?.kind !== "carried") throw new Error(id + " failed to retrieve the delivered cell");
  moveTo("x", 16); action();
  if (cell()?.kind !== "installed") throw new Error(id + " failed to install the delivered cell");
  waitUntil(623);
  moveTo("x", 20);
  for (let count = 0; state().mode === "playing" && count < 100; count++) step("east");
  if (state().mode !== "exiting") throw new Error(id + " did not reach the exit");
  if (session.finishPresentation) {
    const presentation = state().presentation;
    if (presentation) session.finishPresentation(presentation.phase, presentation.generation);
  }
  return commands;
}

/** R42/R47 route through the painted upper plate path and the lower machine bay. */
export function runReturnRoute(session, observe = () => {}) {
  const id = session.readView().room.id;
  const scale = session.readView().room.coordinateScale;
  const commands = [];
  const step = (direction = "idle", actionPressed = false) => {
    commands.push({ direction, actionPressed });
    const transition = session.step({ direction, actionPressed });
    const view = session.readView();
    observe(view, transition);
    if (["broken", "diagnostic"].includes(view.mode)) throw new Error(id + " failed at " + view.tick + " " + JSON.stringify(view.failure ?? view.diagnostic, (_, v) => typeof v === "bigint" ? String(v) : v));
    return view;
  };
  const goto = (axis, target) => {
    for (let i = 0; i < 1000; i++) {
      const value = session.readView().avatars.find(a => a.role === "live").position[axis] / (scale * TILE);
      const delta = target - value;
      if (Math.abs(delta) <= 9 / 256) return;
      step(axis === "x" ? (delta > 0 ? "east" : "west") : (delta > 0 ? "south" : "north"));
    }
    throw new Error(id + " missed waypoint " + axis + "=" + target);
  };
  const entry = session.readView().presentation;
  if (entry) session.finishPresentation(entry.phase, entry.generation);
  goto("x", 7.5); goto("y", 2); goto("x", 5);
  for (let i = 0; i < 200; i++) step();
  goto("x", 2.5); goto("y", 8); goto("x", 5.5); step("idle", true);
  goto("x", 7.75); goto("y", 5.5); goto("x", 9);
  for (let i = 0; i < 720 && !session.readView().snapshot.doors["door-upper"]?.open; i++) step();
  if (!session.readView().snapshot.doors["door-upper"]?.open) throw new Error(id + " replay did not open its plate gate");
  goto("x", 12); goto("y", 5);
  for (let i = 0; session.readView().mode === "playing" && i < 100; i++) step("east");
  if (session.readView().mode !== "exiting") throw new Error(id + " did not reach the exit at " + JSON.stringify(session.readView().avatars) + " tick " + session.readView().tick + " door " + JSON.stringify(session.readView().room.exitDoor));
  const presentation = session.readView().presentation;
  if (presentation) session.finishPresentation(presentation.phase, presentation.generation);
  return commands;
}
