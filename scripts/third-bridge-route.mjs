// R42–R49 Bridge Relay route. Waypoints are authored tile coordinates;
// movement itself uses real fixed-step session commands.
const directions = Object.freeze({ east: "east", west: "west", north: "north", south: "south", idle: "idle" });
const live = session => session.readView().avatars.find(avatar => avatar.role === "live");

/** Drive the current Bridge Relay design through cell delivery and a held-plate rewind. */
export function runThirdBridgeRoute(session, observe = () => {}) {
  const initial = session.readView();
  if (initial.presentation?.phase === "entering")
    session.finishPresentation("entering", initial.presentation.generation);

  const commands = [];
  const step = (direction, actionPressed = false) => {
    const transition = session.step({ direction: directions[direction], actionPressed });
    commands.push(Object.freeze({ direction: directions[direction], actionPressed }));
    const view = session.readView();
    observe(view, transition);
    if (["broken", "diagnostic"].includes(view.mode)) {
      throw new Error(`Bridge Relay route failed at tick ${view.tick}: ${JSON.stringify(view.failure ?? view.diagnostic,
        (_, value) => typeof value === "bigint" ? String(value) : value)}`);
    }
    return transition;
  };
  const axis = (coordinate, target, positive, negative) => {
    const room = session.readView().room;
    const scale = room.coordinateScale ?? 1;
    const tolerance = room.movement.speed / (2 * scale);
    for (let count = 0; count < 2000; count++) {
      const delta = target * 256 - live(session).position[coordinate] / scale;
      if (Math.abs(delta) <= tolerance) return;
      const before = live(session).position[coordinate];
      step(delta > 0 ? positive : negative);
      if (live(session).position[coordinate] === before) {
        // The intended center can be clipped by an obstacle; require that its
        // contact boundary is within the same deterministic waypoint tolerance.
        const remaining = target * 256 - live(session).position[coordinate] / scale;
        if (Math.abs(remaining) <= tolerance) return;
        throw new Error(`Bridge Relay cannot reach ${coordinate}=${target} at tick ${session.readView().tick}.`);
      }
    }
    throw new Error(`Bridge Relay waypoint ${coordinate}=${target} exceeded its step limit.`);
  };
  const go = (x, y) => {
    if (x !== undefined) axis("x", x, "east", "west");
    if (y !== undefined) axis("y", y, "south", "north");
  };
  const act = () => step("idle", true);

  go(4, 5); act();                       // Pick up the amber bridge cell.
  if (session.readView().snapshot.cells["bridge-cell"]?.kind !== "carried")
    throw new Error("Bridge Relay did not pick up its amber cell.");
  go(undefined, 5.5); go(11, undefined); go(undefined, 8); act(); // Install it and open the socket gate.
  if (session.readView().snapshot.cells["bridge-cell"]?.socketId !== "far-socket" ||
      !session.readView().snapshot.doors["socket-gate"]?.open)
    throw new Error("Bridge Relay did not install the cell in its intended socket.");
  go(undefined, 5); go(14, undefined); go(undefined, 2);          // Reach and hold the far plate.
  for (let i = 0; i < 200; i++) step("idle");
  if (!session.readView().snapshot.paintMarks?.marks?.length)
    throw new Error("Bridge Relay route did not produce a paint mark.");
  go(undefined, 10); act();              // Rewind from the relocated machine.
  if (session.readView().mode !== "playing" || live(session).position.x === 0)
    throw new Error("Bridge Relay rewind did not return to a playable room.");

  go(15.5, undefined); go(undefined, 5); // Stay in the safe approach lane beside the plate gate.
  for (let i = 0; i < 700 && !session.readView().snapshot.doors["plate-gate"]?.open; i++) step("idle");
  if (!session.readView().snapshot.doors["plate-gate"]?.open)
    throw new Error("Bridge Relay replay did not open the plate gate.");
  for (let i = 0; i < 700 && session.readView().mode === "playing"; i++) step("east");
  if (session.readView().mode !== "exiting" && session.readView().mode !== "room-complete" && session.readView().mode !== "game-complete")
    throw new Error(`Bridge Relay did not reach the exit at tick ${session.readView().tick}.`);
  const ending = session.readView().presentation;
  if (ending?.phase === "exiting") session.finishPresentation("exiting", ending.generation);
  return commands;
}

