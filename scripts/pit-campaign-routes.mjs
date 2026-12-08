const DIRECTIONS = Object.freeze({ east: "east", west: "west", north: "north", south: "south", idle: "idle" });
const TILE = 256;
const live = session => session.readView().avatars.find(avatar => avatar.role === "live");

export function routeTools(session, observe) {
  const room = session.readView().room;
  const scale = room.coordinateScale;
  const commands = [];
  const entry = session.readView().presentation;
  if (entry) session.finishPresentation(entry.phase, entry.generation);
  const step = (direction = "idle", actionPressed = false) => {
    const transition = session.step({ direction: DIRECTIONS[direction], actionPressed });
    commands.push({ direction: DIRECTIONS[direction], actionPressed });
    const view = session.readView();
    observe(view, transition);
    if (["broken", "diagnostic"].includes(view.mode)) throw new Error(`${room.id} failed at tick ${view.tick}: ${JSON.stringify(view.failure ?? view.diagnostic, (_, value) => typeof value === "bigint" ? String(value) : value)}`);
    return view;
  };
  const go = (axis, target, limit = 2000) => {
    for (let count = 0; count < limit; count++) {
      const position = live(session).position;
      const delta = target * TILE - position[axis] / scale;
      if (Math.abs(delta) <= room.movement.speed / (2 * scale)) return;
      const direction = axis === "x" ? (delta > 0 ? "east" : "west") : (delta > 0 ? "south" : "north");
      const before = position[axis];
      step(direction);
      if (live(session).position[axis] === before) throw new Error(`${room.id} route blocked on ${axis} toward ${target} at tick ${session.readView().tick}`);
    }
    throw new Error(`${room.id} route missed ${axis}=${target}`);
  };
  const action = () => step("idle", true);
  return { commands, go, step, action, state: () => session.readView(), live: () => live(session) };
}

function boardAndRide({ roomId, commands, go, step, state, live }) {
  const room = state().room;
  const scale = room.coordinateScale;
  const factor = scale * TILE;
  const deck = room.platforms[0];
  const pit = room.pits.find(item => item.id === deck.pitId);
  const untilBoarded = () => state().snapshot.rideContacts?.[live().id] === deck.id;
  go("y", 6); go("x", 7.75);
  for (let count = 0; count < 500 && !untilBoarded(); count++) step("idle");
  if (!untilBoarded()) throw new Error(`${roomId} avatar did not board ${deck.id}`);

  // Walk toward the east end while attached, then let the deck carry the rider
  // until its east edge is within the authored shore tolerance.
  const deckOffset = () => (live().position.x - state().snapshot.platforms[deck.id].position.x) / factor;
  for (let count = 0; count < 40 && deckOffset() < 1.75; count++) step("east");
  if (deckOffset() < 1.5) throw new Error(`${roomId} rider did not reach the deck's east approach`);
  const shoreContact = pit.rect.right + 32 * scale;
  for (let count = 0; count < 300; count++) {
    const platform = state().snapshot.platforms[deck.id];
    if (platform.position.x + (deck.rect.right - deck.rect.left) >= shoreContact) break;
    step("idle");
  }
  for (let count = 0; count < 30 && live().position.x < pit.rect.right; count++) step("east");
  if (live().position.x < pit.rect.right) throw new Error(`${roomId} rider could not step onto the east shore: ${JSON.stringify({ avatar: live().position, platform: state().snapshot.platforms[deck.id], pit })}`);
}

/** R53–R54 route boards and rides the always-moving deck to the east shore. */
export function runPitCrossingRoute(session, observe = () => {}) {
  const tools = routeTools(session, observe);
  const { commands, go, step, state } = tools;
  boardAndRide({ ...tools, roomId: "pit-crossing" });
  go("x", 20);
  for (let count = 0; state().mode === "playing" && count < 100; count++) step("east");
  if (state().mode !== "exiting") throw new Error("pit-crossing did not reach its exit");
  const end = state().presentation;
  if (end) session.finishPresentation(end.phase, end.generation);
  return commands;
}

/** R53–R54 route records a plate-powered deck movement, rewinds, then rides it. */
export function runPlatePoweredPitRoute(session, observe = () => {}) {
  const tools = routeTools(session, observe);
  const { commands, go, step, action, state } = tools;
  go("x", 5); go("y", 2);
  for (let i = 0; i < 240; i++) step("idle");
  go("x", 2); go("y", 10); action();
  if (state().tick >= 0) throw new Error("plate-powered-pit rewind did not restore pre-entry time");
  boardAndRide({ ...tools, roomId: "plate-powered-pit" });
  go("x", 20);
  for (let count = 0; state().mode === "playing" && count < 100; count++) step("east");
  if (state().mode !== "exiting") throw new Error("plate-powered-pit did not reach its exit");
  const end = state().presentation;
  if (end) session.finishPresentation(end.phase, end.generation);
  return commands;
}
