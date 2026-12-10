# Snapback unit design

This design specifies the browser implementation units and their planned checks. Unit IDs inherit the component number. The Reciprocal door teamwork section defines the R61–R62 design target. R57–R60 remain a separate backlog. The Post Fourth Playtest section defines R50–R56. [Requirements](Requirements.md) · [System design](SystemDesign.md) · [Component design](ComponentDesign.md)

## Build and simulation conventions

- Use TypeScript with ES modules. Use Canvas 2D for the room and a DOM layer for controls, status, and feedback. Serve the built assets from a static local or hosted web server. Keep the simulation independent of the DOM and wall clock.
- Run at 60 fixed ticks per second. Use signed safe integers for room ticks and IDs. Store room positions in integer world units with the origin at the top left, positive x to the right, and positive y down. Use 256 units per tile, avatar half-width and half-height 64 units, and a 16-unit inset per side for avatar-pair collision. Movement is 12 units per tick in every campaign room. Existing timing fixtures may retain 8. Full footprints govern walls, doors, puzzle regions, exits, and the machine.
- Bind the arrows to movement, Space to the machine, and R to restart. Consume a fresh Space edge at its assigned simulation boundary. Pressing Space while the avatar occupies the machine at that boundary can rewind at any signed tick. After a timeline break, restart takes priority even if the next simulation step is still pending.
- Use immutable room definitions and puzzle snapshots. Keep all sealed recordings and all reachable branch snapshots in memory per attempt. Use immutable values or copy on write with a single owner. Do not copy the entire history on each step. Release old attempts on restart or progression.
- Each movement interval has a known integer start and end position and an exact fraction at which motion stops. Use rational arithmetic for sweep comparisons and integer coordinates for committed poses. Convert fractional positions to floating point for drawing only. Use one consistent ordering for avatar IDs and room object IDs.

## Shared interfaces

The signatures below describe the data exchanged between units. Group closely related functions in the same module when useful.

| Type | Fields and invariants |
|---|---|
| `Tick`, `AvatarId`, `ObjectId` | Tick is a signed safe integer. Avatar IDs are room-attempt-local increasing integers and persist across rewind. Object IDs are nonempty strings unique within a room. Compare string IDs by code unit order. |
| `Vec2`, `Rect`, `Fraction` | A position contains integer x and y. A rectangle uses integer left, top, right, bottom edges with positive width and height. A fraction is an integer numerator and positive denominator, using bigint for exact comparisons. Time within an interval is in [0, 1]. |
| `FixedMotion` | `{ from: Vec2, to: Vec2, stopFraction: Fraction }`. Travel linearly to the end by that fraction, then remain stationary. Represent an idle path with equal endpoints and a zero stop fraction. An unclipped move stops at fraction one. |
| `AvatarPose`, `PlayerCommand` | `{ id, role: "live" or "replay", position }` and `{ direction: "north" or "south" or "west" or "east" or "idle", actionPressed: boolean }`. Restart is a separate command. |
| `RoomDefinition` | ID, bounds, boundary and interior wall rectangles, entry center, exit rectangle, machine rectangle and rewind ticks, plates and linked door IDs, intermediate door rectangles and empty initial states. The validated asset also supplies the movement configuration. |
| `RoomSnapshot` | Boundary tick, held plate IDs, and effective door state by ID. Door state records whether it is open and whether its closure is deferred. Keep the empty-layout template separately from the first occupied snapshot at zero. |
| `Track`, `ReplayStep` | A track owns its avatar ID, birth tick and pose, contiguous resolved intervals, and last boundary with its machine activation when sealed. A replay step provides paths for replays active at the starting boundary, terminal events at the ending boundary, and births at the ending boundary. |
| `AvatarMotion`, `Solid`, `Activation`, `TerminalEvent` | Motion pairs an avatar ID and role with its `FixedMotion`. A solid pairs a rectangle with its wall or door kind and ID. Activation carries the tick and live machine pose. A terminal event carries its replay ID, activation tick, and recorded machine pose. |
| `TimelineBreak`, `Diagnostic` | A break contains the interval start and hit fraction, or a boundary tick, plus affected avatar ID and role, blocker kind and ID, effective room state, and display poses for the first conflict. A diagnostic reports invalid data or runtime inputs with a code and contextual IDs or tick. |
| `SessionView` | Immutable room definition, clock, mode, effective object state, and avatar poses. Include the preview tick during play. Include a conflict scene when broken or a diagnostic when the attempt cannot advance. A startup diagnostic can omit the room and render in the HUD. The driver gets a transition when the session changes mode or jumps to a different tick. |
| `Result<T, E>`, `SessionPort` | Use discriminated value/error results. The host port exposes `step(command)`, `restart()`, `advanceRoom()`, and `readView()`. Mutations return a transition of `none`, `rewound`, `restarted`, `room-changed`, `room-complete`, `game-complete`, `broken`, or `diagnostic`. The view mode is `playing`, `room-complete`, `game-complete`, `broken`, or `diagnostic`. |

Each ordinary step transforms boundary **b** into **b + 1**. The driver assigns input to the ending boundary. Movement uses the doors from **b**. The session owns the outcome and commits only a successful proposal. See the unit sections for ordering within the step and the rewind transaction.

## C01 Runtime and fixed-step driver

### U01.1 Host lifecycle adapter

`installHost(canvas: HTMLCanvasElement, hud: HTMLElement, session: SessionPort, input: KeyboardPort, clock: HostClock): () => void` registers `requestAnimationFrame`, keyboard and `visibilitychange`/focus handlers, then returns an idempotent disposer. `HostClock.nowUs(): number` is injectable. Normalize animation-frame and input timestamps from the same browser time origin to integer microseconds. No wall-clock timestamp enters simulation state.

The browser entry point loads the embedded pack through U03.1, selects its first room with U03.2, and constructs the session with U04.1 before registering the loop. If loading or construction returns a diagnostic, display it in the HUD and skip loop installation. The disposer cancels the queued frame and removes every registered listener.

Maintain a host epoch in microseconds and an integer count of steps run in that epoch. The number of steps due is `floor((nowUs - epochUs) * 60 / 1_000_000)` minus the count already run. Use integer products to classify exact boundaries, with bigint if needed for long host sessions. Each frame handles restart first, then a pending room advance, then due steps, then draws. On rewind, restart, room advance, freeze, completion, or diagnostic, drop the rest of the batch, rebase host time, and render the new view before stepping again. A room-complete view is drawn on the exit frame and the next frame handles restart before advancing. Broken, diagnostic, and game-complete views do not advance the simulation. While hidden or unfocused, clear input and elapsed time. Resume with a fresh epoch on the first active frame.

**Checks.** Frames at 0 and 50 ms run three ticks without a remainder. An input at 49 ms affects only tick three. Returning after ten seconds out of focus runs zero catch-up ticks. Also check restart without a due step, one draw at the rewind landing before stepping again, and listener cleanup upon disposal (I01, I05, I07, I08).

### U01.2 Host time and input boundary queue

`enqueueHostEvent(event: KeyEventRecord): void`, `takeRestart(): boolean`, and `commandForStep(boundaryIndex: number): PlayerCommand` isolate host event ordering from simulation. Records contain code, down/up, repeat, host sequence, and the event timestamp in microseconds. Before each due step, consume eligible events in `(timestamp, sequence)` order. Sample held direction and consume one action edge for that step. Restart is drained before the step loop regardless of due-step count. For an event at timestamp t, assign it to the first uncommitted host boundary with `boundaryIndex * 1_000_000 >= (t - epochUs) * 60`. This clamps a late event to the next unsimulated boundary. Same-time events retain browser delivery order. On a discontinuity, drop pending edges and rebase event-to-step mapping. Retain physically held movement keys through `input.transition()` while suppressing repeated presses until keyup. Track physical key state as events arrive so a rebase can clear the queue and preserve the actual held state. **Checks.** tied timestamps are stable, action press and release between step boundaries has deterministic edge handling, and event at the end of a long frame cannot retroactively alter earlier steps (I01, I05, I07).

## C02 Keyboard input

### U02.1 Key state and direction selection

`captureKey(event: KeyboardEventLike, hostUs: number): KeyEventRecord | null` recognizes `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Space`, and `KeyR`. The browser listener calls `preventDefault` for recognized gameplay keys while the game is active. Track physical keys and the restart edge on capture. `applyStepKey(record: KeyEventRecord): void` applies queued arrows and Space to the step's key state. Ignore native repeats and duplicate downs. The most recently pressed arrow still held at that boundary wins. Releasing it restores the next most recent held direction. No held arrows yields `idle`.

### U02.2 Edge capture and synchronization

`takeStepCommand(): PlayerCommand`, `takeRestartEdge(): boolean`, `focusLost(): void`, and `transition(kind: SessionTransition): void`. A fresh Space down sets one pending edge, which survives a release before the next step. Coalesce multiple presses assigned to that step into one edge. Consume it even when activation is ineligible. A fresh R down sets the immediate restart edge and stays out of the step queue. On discontinuous transitions clear pending edges and copy physical held keys and press order into the scheduled state. Space held across a transition needs a release and a new press. Focus loss clears both key states and all edges.

**Checks.** Verify newest-arrow selection and fallback with two held arrows, repeat suppression, consumption of an ineligible action, held Space across rewind, focus loss, and R while broken with no due step (I01, I05, I07).

## C03 Level content and progression

### U03.1 Asset schema, parsing and validation

Author a `LevelPackAsset` as a TypeScript constant with a nonempty, unique list of ordered room IDs and a `Record<string, RoomAsset>`. Each room contains integer bounds, walls with IDs, entry center, one machine with a rectangle, an authored activation center and duration in seconds, one exit rectangle, plates with one linked door ID each, and doors with rectangles and initial open flags. The loader is `loadLevelPack(asset: unknown, tickRateHz = 60): Result<ValidatedLevelPack, Diagnostic[]>`. Check the schema, safe arithmetic for derived geometry and duration, positive-area rectangles, bounds containment, unique object IDs, defined ordered rooms and door links, and nonoverlapping exit and machine. Generate four solid boundaries with reserved wall IDs, and allow interior dividers to meet them. Validate the full footprint at entry against the empty layout's effective solids. Validate the authored activation footprint against the machine region and static walls. Each linked door's empty initial state is closed. Route feasibility belongs to the fixture playthroughs. Require positive integer speed and dimensions and an inset from zero up to, but excluding, the smaller avatar half-extent. Return room and field details for any rejection. Freeze validated room definitions recursively.

### U03.2 Ordered progression lookup

`firstRoom(pack): RoomDefinition` and `successor(pack, roomId): {kind:"room"; room:RoomDefinition}|{kind:"complete"}|{kind:"error"; diagnostic:Diagnostic}` use the validated ordered ID list. C04 asks this only after a legal live exit; C03 does not mutate a session or advance on its own. Same-room restart uses the original immutable definition. Unknown IDs are errors, not implicit final completion.

**Checks.** Convert ten seconds to 600 ticks and reject fractional or zero ticks. Reject an empty pack and exercise diagnostics for missing IDs, out-of-bounds walls, unusable machine regions, and exit overlap. Verify immutable definitions and stable progression through final completion (I06, I08).

### U03.3 Verification fixtures

`fixtures: Readonly<Record<string, LevelPackAsset>>` lives beside authored assets, not in simulation code. Use the reference rooms below for progression. Add fixtures for entry on a plate at tick zero, replay birth in an occupied machine, and replay contact with a closed door. Inject missing interior history through a test store at C04. Fixture validity uses U03.1. Play solvability remains an integration/playtest assertion, not a schema promise (I02–I09).

## C04 Session controller

The controller owns the only mutable session reference. A step is prepared off-state and committed as one delta. Avoid copying the history or immutable recordings on every tick. Session logic is deterministic and engine independent.

### U04.1 Session construction and view

`createSession(pack: ValidatedLevelPack, room: RoomDefinition): Result<Session, Diagnostic>` constructs C05/C06 attempt stores, sets `tick=0` and mode `playing`, initializes the live avatar at entry with a fresh room-local ID, reconciles initial plate and door occupancy, seeds its track and tick-zero snapshot, then publishes an immutable `SessionView`. Invalid content/store data returns a `Diagnostic` naming room and field/version. No partially playable session escapes.

`readView(s: Session): SessionView` returns value data only: room reference, effective puzzle state, tick, mode, live/replay IDs and roles with poses, machine duration and destination preview, plus frozen break data. It never advances playback or exposes mutable maps. C10 can safely retain it. Room changes and timeline transitions signal C01 to drop interpolation.

### U04.2 Step planning and commit authority

`planStep(s: Session, command: PlayerCommand): Result<StepPlan, Diagnostic>` obtains `ReplayStep` from C06 for `[tick,tick+1]`, invokes C07 with the committed snapshot, roster, command, and inputs. A `StepPlan` holds the expected base tick and attempt revision plus C07's discriminated `StepResult`. The success variant holds the proposed motion, next roster and snapshot, and optional exit or activation. It does not mutate any owner. A diagnostic indicates corrupt history/track data and leaves state unchanged.

`commitStep(s: Session, plan: StepPlan): CommitResult` first verifies expected tick and versions (stale plans fail diagnostically), then applies exactly one outcome. On success append the live path to C06, append the snapshot to C05, and update roster and tick. If activation is due, attempt the rewind in the same call before publishing a view. The terminal action is added to the staged sealed track. Keep these operations in a synchronous no-callback section. Prevalidate both writes, then apply them before publishing the session tick. If either store rejects prevalidation, apply neither. On break, save the frozen event and conflict render data, set mode `broken`, and retain the last valid committed tick and stores. The failure view displays the exact conflict time and scene. A valid exit is evaluated only after C07 has ruled out breaks through the exit boundary. Discard later replay schedule, mark room complete, and return transition intent. `restart` has priority over a pending successor-room advance.

### U04.3 Rewind transaction

`planRewind(s: Session, activation: Activation): Result<RewindPlan, Diagnostic>` runs after a valid step commits at activation tick A. Compute `destinationAt(A, D) = A - D`. Preview uses this function with A = b + 1 from the preceding boundary. C06 stages the sealed live track through A and supplies the replay roster at the destination from that new track and all earlier tracks. C05 reads the exact destination snapshot or the empty layout if it predates history. C04 takes the new live pose from the activation and gives C07 the restored data for placement and puzzle reconciliation. If landing succeeds, publish the sealed track, replacement branch snapshot, new live ID and track, restored roster, and destination tick in one commit. If landing breaks, publish a frozen view at the destination with the staged conflict scene. Preserve history and tracks as they were at the activation boundary and discard staged changes. Diagnostics stop the attempt with its last valid stores. Return the rewind, broken, or diagnostic transition to C01.

### U04.4 Restart and progression

`restart(s: Session): TransitionResult` replaces the current attempt with a fresh one at entry and tick zero, even while frozen or with no step due. On validated live exit, release the old attempt's simulation data and retain an immutable completion view. Use C03 to decide whether to publish `game-complete` immediately or `room-complete` with a queued successor. `advanceRoom(s: Session): TransitionResult` installs that successor after the completion view is drawn, before any new step. Restart before advance reloads the completed room. R on the final completion screen restarts the final room. A replay contradiction after exit cannot undo the win.

**Unit checks.** initialize an entry plate and snapshot at zero (I08). Reject a stale plan and preserve both stores when either staged append fails (I02, I08). Give a break precedence over exit and activation (I04). Rewind twice before zero and verify each original arrival tick (I03). Inject a landing break and assert only the failure view changes from the activation boundary (I02). Restart with no step due and while an advance is pending (I05). Exit before a known later replay failure and assert no further old-room step is requested (I06).

## C05 Room history

History contains restorable puzzle boundary snapshots only: `RoomSnapshot` at absolute `Tick`, scoped to one branch generation. Its values contain puzzle state only. Immutable snapshot values can be structurally shared. Mutation is prohibited. Keep the initial empty room layout as a separate value from the tick-zero committed snapshot, because entry may press a plate at zero.

### U05.1 Exact reads and prehistory

`getAt(h: RoomHistory, t: Tick): Result<RoomSnapshot, Diagnostic>` returns exact stored boundary if available. If `t` predates the earliest simulated boundary, return the empty layout stamped for `t`, with no occupants applied. A missing tick within the retained interval or a query beyond its last committed tick yields a diagnostic. C07 reconciles current roster occupancy and plate/door state at the seek destination. For the fixture with an entry plate, the door starts closed in prehistory and opens at zero when the original enters. The live avatar can still affect plates during negative time.

### U05.2 Branch replacement

`stageBranch(h, destination, replacement): Result<HistoryDelta, Diagnostic>` validates destination availability and branch generation, then prepares a delta retaining every snapshot strictly before destination, replacing destination with the reconciled state, and discarding every later snapshot. If destination precedes retained history, stage a new prefix beginning there. No mutation occurs until C04 commits. Before applying a delta, validate the generation. Truncate the map's abandoned suffix and replace the destination in the same synchronous commit. A destination earlier than the current retained range starts a new map. `stageAppend(h, snapshot)` accepts exactly the next tick, and `applyDelta(h, delta): void` applies a prevalidated append or branch change. Restart or room exit releases this attempt's index and references.

**Unit checks.** seek tick zero and prehistory to distinguish an occupied entry plate from the empty layout (I08). Seek an exact stored negative tick and inject an interior gap (I03, I08). Check that a second seek returns the replaced destination snapshot, that prefix snapshots are retained, that the abandoned future is absent, and that failed staging leaves the generation and values intact (I02).

## C06 Avatar recordings and replay

Each live avatar has a `TrackBuilder`. Sealed tracks remain immutable across later rewinds. A track stores ID, `startTick`, start pose, contiguous `FixedMotion` values, and the terminal activation event. Each motion preserves exact clipping and any stationary remainder. Birth and activation poses are boundary data.

### U06.1 Record and seal

`stageAppend(builder, tick, motion): Result<TrackDelta, Diagnostic>` requires the next contiguous interval and `motion.from` equal the prior endpoint. C04 applies a prevalidated append with its snapshot commit. The sealed track records the terminal event at its exact activation boundary. `stageSeal(builder, activationTick): Result<SealedTrack, Diagnostic>` validates one interval per tick from birth through the terminal interval, then returns immutable track data without changing the store. C04 commits it with rewind. Gaps, duplicate ticks, invalid fractions, or pose discontinuity return a track diagnostic and block the attempt.

### U06.2 Schedule and path sampling

`replayInputs(store, from): Result<ReplayStep, Diagnostic>` sets `to = from + 1`. Return paths for each sealed track with `startTick <= from < activationTick`, plus births and terminal events at `to`. Include the final interval for an avatar retiring at `to`. A replay born at `to` starts moving in the following interval. `motionAt(track, t): Result<FixedMotion, Diagnostic>` reads index `t - startTick`. Use C08 sampling for rational positions within a step. Boundary poses come from the stored endpoints. Return replay data in ascending avatar ID order.

### U06.3 Roster reconstruction

`rosterAt(tracks, t): Result<readonly AvatarPose[], Diagnostic>` includes a sealed version exactly when `startTick <= t < activationTick`. A track with `t < startTick` is queued. The avatar has retired when `t >= activationTick`. At exact birth use start pose. Validate all referenced intervals before returning any roster. Results are stable by avatar ID to make C07 tie breaking deterministic. Preserve tracks born at negative ticks across repeated rewinds, including versions not currently active.

**Unit checks.** preserve an exact clipped path and reject a gap or discontinuity on append (I02, I07). Sample the path before and after its stop fraction (I07). Assert the final interval and terminal event both reach C07 (I04, I09). Seek exactly at birth and retirement, including a negative birth, and verify that a second rewind leaves both sealed tracks intact (I02, I03).

## C07 Room simulation

C07 takes immutable state, proposes an ordinary step or landing, and reports any contradiction. C04 owns the commit.

### U07.1 Ordinary interval coordinator

**Signature.** `simulateStep(input: StepInput): StepResult`, where `StepInput = { room: RoomDefinition; snapshot: RoomSnapshot; avatars: readonly AvatarPose[]; liveCommand: PlayerCommand; replay: ReplayStep }`. `StepResult` is `{ kind: "success"; nextSnapshot: RoomSnapshot; motions: readonly AvatarMotion[]; nextAvatars: readonly AvatarPose[]; liveExit: boolean; liveActivation: Activation | null } | { kind: "break"; failure: TimelineBreak } | { kind: "diagnostic"; diagnostic: Diagnostic }`.

Resolve the live path with U08.2 using the effective solids at the starting boundary. Preserve supplied replay paths. Validate paths against walls/closed doors and pair-sweep all active avatars in the interval, including stationary paths and those ending at retirement. Select the earliest exact failure. If none, execute boundary phases in U07.2. Return success only after all phases reconcile. Never mutate inputs. Invalid path continuity, undefined object references, or malformed fractions return diagnostics rather than timeline breaks.

**Selected vectors.** As a sweep fixture, use one-dimensional inset hitboxes with half-width 1 and equal y ranges. Move centers from 0 to 4 and 4 to 0. Strict overlap starts just after `1/4`, so report `1/4` even though both endpoints are clear (I04, I07). A replay stops halfway against a wall while another path crosses its stationary endpoint: derive the slope only over `[0,1/2]`, then report the earliest overlap against the held pose (I07). Two valid hits at `1/3` and `1/2`: choose `1/3`. Equal-time failures use the phase order, then affected avatar ID, blocker kind, blocker ID. Replay-vs-replay collision assigns affected ID to the lower avatar ID (I09).

### U07.2 Boundary phase resolver

**Signature.** `resolveBoundary(input: BoundaryInput): BoundaryResult`, with `BoundaryInput = { room: RoomDefinition; prior: RoomSnapshot; motions: readonly AvatarMotion[]; replay: ReplayStep; liveAvatarId: AvatarId; actionPressed: boolean }`. It calls C09 rules in the declared order and returns next roster, puzzle snapshot, exit and activation flags, or the earliest break.

At `prior.tick + 1`, validate terminal replay events against the final poses, then retire valid terminal avatars. Add scheduled births next and check each birth against surviving avatars, other births, and current solids. Process plate occupancy and door transition for the resulting roster. Validate recorded action prerequisites at their specified phase. After these checks, return the proposed boundary to C04 for commit. Live exit and eligible live action are reported to C04, with timeline failure taking precedence. A replay exit never completes a room. Room exit is immediate, so later replay events are abandoned by C04 after this success.

**Selected vectors.** A replay entering a wall on its final approach fails before retirement (I02, I09). A replay retires at the same boundary another appears: retirement precedes birth. Arrival checks the remaining roster (I03). Plate is released while an avatar straddles doorway: keep open. Clear doorway: close. Later occupancy cannot reopen (I04). Live exit and replay collision occur in one interval: collision wins (I04, I06).

### U07.3 Rewind landing validation

**Signature.** `validateLanding(input: LandingInput): LandingResult`, where `LandingInput = { room: RoomDefinition; restored: RoomSnapshot; roster: readonly AvatarPose[]; live: AvatarPose; tick: Tick }`. Validate all placements against restored closed solids and pair hitboxes before changing any state. Then derive plate occupancy and reconcile deferred door closure using U09.2. Return `{ kind: "success"; snapshot; roster } | { kind: "break"; failure } | { kind: "diagnostic"; diagnostic }`. The live avatar inside a restored closed door is a break attributed to that avatar and door, even if no replay is present. C04 publishes no staged track/history changes on failure.

**Selected vectors.** Restored door closed, live landing footprint penetrates doorway: freeze at destination. Restored door open with footprint overlapping its interior and no plate held: keep open until clear (I02, I03, I08). Missing interior history snapshot remains a diagnostic from C05. Do not replace a branch partially (I08).

## C08 Movement and collision

C08 provides exact geometry operations without knowing puzzle ownership. It consumes path parameterizations and immutable geometry.

### U08.1 Footprint geometry

**Signatures.** `overlapsInterior(a: Rect, b: Rect): boolean`; `contains(outer: Rect, inner: Rect): boolean`; `avatarFootprint(pose: AvatarPose, room: RoomDefinition): Rect`; `pairHitbox(footprint: Rect, inset: number): Rect`.

Use strict inequalities for positive overlap: `a.left < b.right && b.left < a.right` and likewise vertically. Edge equality is non-overlap. Full footprint drives regions and solids. Apply the configured symmetric inset only to pair checks. Reject invalid dimensions/inset as a diagnostic during room validation.

**Selected vectors.** Rectangles sharing an edge do not overlap. One integer unit of interior overlap does. An avatar footprint exactly contained in a machine is eligible, while a footprint extending one unit beyond is not (I01, I04).

### U08.2 Live cardinal clipping

**Signature.** `resolveLiveMotion(room: RoomDefinition, pose: AvatarPose, direction: Direction, solids: readonly Solid[]): FixedMotion`.

Compute intended integer displacement for one 1/60-second step from configured speed. Sweep the full footprint along the single cardinal axis and find the smallest exact time at which its leading edge reaches a solid boundary. Return the clipped endpoint and that stop fraction. If no impact, stop fraction is 1. If direction is idle or impact occurs at time zero, return stationary motion with stop fraction 0. A pose flush with a wall moving away is unobstructed. Moving into it clips at zero. Simultaneous solid impacts produce the same endpoint and deterministic blocker ordering. C07 supplies solids tagged with their IDs and uses sweep hits on replay paths for failure attribution.

**Selected vectors.** Moving toward a wall from one unit away at one unit per tick stops at fraction 1. From two units away, endpoint advances one unit and stop fraction is 1 (I07). A half-tick displacement before the wall uses stop fraction `1/2`. The remainder is stationary. A path along a wall edge remains legal (I09).

### U08.3 Exact swept overlap

**Signature.** `firstPositiveOverlap(a: FixedMotion, aBox: Rect, b: FixedMotion, bBox: Rect): Fraction | null`, `firstSolidPenetration(motion: FixedMotion, footprint: Rect, solid: Rect): Fraction | null`, and `firstPairConflict(room: RoomDefinition, paths: readonly AvatarMotion[]): Contact | null`. Each input box is positioned at its path's starting pose. `sampleMotion(path: FixedMotion, fraction: Fraction): RationalPoint` gives exact failure display positions.

Partition `[0,1]` at each motion stop fraction. Within each partition, each edge is linear rational motion. For each axis, solve the strict inequalities for positive interval overlap, intersect the x/y/time intervals, and return the infimum if the intersection has positive duration. For solid sweeps, solve strict footprint penetration. Mere boundary touch is legal. Handle zero relative velocity by testing the fixed interval once. A zero-length overlap interval is a tangency and returns null. If the paths first touch at fraction one, this step is clear unless it already contains positive overlap. Recheck on the next interval. Continued movement into overlap will report fraction zero there. For paths starting in positive overlap, report zero. Birth and rewind placement use static strict overlap checks. Sort candidate contacts by exact time and then stable IDs.

**Selected vectors.** Two avatars approach edge-to-edge but separate: null. They touch at `1/2` and continue inward: `1/2`. They touch only at `1/2` then move apart: null. Edge-only contact at 1 is safe. If the next step continues inward, that step reports failure at fraction 0. A stationary avatar overlapping a moving path yields the time the moving footprint first enters the inset box. A replay crossing a closed door reports first strict penetration, while a clipped live move remains legal (I04, I07, I09).

## C09 Puzzle rules

C09 is a deterministic rules module over room definitions and candidate poses. It does not move avatars or mutate history.

### U09.1 Plate and machine/exit predicates

**Signatures.** `heldPlates(room: RoomDefinition, avatars: readonly AvatarPose[]): ReadonlySet<ObjectId>`; `canActivate(room: RoomDefinition, live: AvatarPose, actionPressed: boolean): boolean`; `liveAtExit(room: RoomDefinition, live: AvatarPose): boolean`; `validTerminal(room: RoomDefinition, event: TerminalEvent, finalPose: AvatarPose): boolean`.

A plate is held when any full avatar footprint has positive interior overlap with its region. Multiple linked plates use an any-held rule for a door. Machine activation requires a fresh action assigned to this boundary and full containment of the live footprint in the machine region. Mere entry or continued presence does nothing. A terminal event must match the replay ID, activation tick, and recorded final position. The full footprint at that position must fit inside the machine. Malformed event data is diagnostic. A valid event whose environmental prerequisites cannot be met is a timeline break. Exit is footprint overlap, but only the live avatar is tested for completion.

**Selected vectors.** Plate edge touch does not press. One unit overlap presses. Entering machine with no action has no effect, holding an action without a new edge has no effect. Fresh edge while contained activates. Replay exit overlap is ignored (I01, I06).

### U09.2 Door transition and occupancy reconciliation

**Signature.** `reconcileDoors(room: RoomDefinition, prior: RoomSnapshot, avatars: readonly AvatarPose[], held: ReadonlySet<ObjectId>): DoorResolution`, where resolution provides effective door states and deferred-close flags. Geometry and required-path failures come from C07 and C08.

For each door, compute demand from linked plates. Demand opens immediately for the next interval. Without demand, preserve an open door while any avatar full footprint overlaps its interior. Mark deferred closure. When no avatar occupies it, close at this boundary. A closed door with no plate demand stays closed. On rewind, C07 checks whether an avatar's landing is legal under the restored effective solids before calling this function. C07 uses the effective state from the starting boundary throughout the interval, so a door cannot close mid-step around an occupant. This rule applies equally to live and recorded occupants.

**Selected vectors.** Door open, plate releases while replay remains inside: still open, then closes after replay clears. Door closed before a replay arrives: exact swept penetration breaks timeline. Door unrelated to a plate/occupancy change remains unchanged (I02, I04, I08, I09).

## C10 Presentation

### U10.1 Pure scene projection

`buildScene(view: SessionView, viewport: Viewport): RenderScene` converts world rectangles, walls, objects, door states, avatars and failure data into ordered draw primitives and HUD strings. It has no DOM, canvas, clock or session mutation. Draw order: floor/bounds, walls and puzzle objects, exit/machine, replay avatars, controlled avatar last, then overlays. Render replay identities by stable role/color. Controlled avatar uses a distinct outline and higher contrast so overlap remains legible. Failure scene identifies the affected replay/avatar and blocker by IDs and highlights both footprints/contact, with room frozen as supplied by C04. HUD includes controls, machine rewind duration and destination preview, pre-entry countdown to zero, and mode. Format the diagnostic when the session cannot advance. Read the authoritative preview tick from C04. No interpolation across a transition. Host renders the exact new boundary.

### U10.2 Canvas renderer and DOM HUD

`renderFrame(canvasCtx: CanvasRenderingContext2D, hud: HTMLElement, scene: RenderScene, scale: number): void` clears and paints the canvas using integer world geometry scaled to pixels, then replaces text-only HUD fields with `textContent`. It does not construct markup from asset strings. Canvas size follows CSS/device pixel ratio but world coordinates remain integer. `formatTick(tick: Tick, rateHz = 60): string` formats signed time for HUD without changing the underlying tick. Fit the room into the available canvas and keep the restart/action instructions visible in the HUD. Resize changes scale only.

**Checks.** Project the same view twice and compare primitives. Check the live outline in overlap, the highlighted blocker in frozen scenes, negative time formatting, and text-only HUD output. Verify resizing leaves world data intact and transitions draw the new boundary without interpolating old poses (I01–I06, I09).

## Reference rooms and replay fixtures

Coordinates below are in tiles for readability. Multiply by 256 when authoring the integer assets. All schedules use ticks. Each command on an interval starts at the first listed boundary and ends at the second. Press Space on the final step of a route marked “activate.”

### First replay puzzle

Use an 18 by 10 room, with the perimeter blocking movement outside the rectangle. Put entry at (2, 5), the machine at (2, 8), the plate at (4, 2), and the exit at (16, 5). The machine, plate, and exit have one-tile-square regions centered on their points. The divider spans x = 10 to 11, with solid walls above y = 4 and below y = 6. Fill the gap with a closed plate-operated door. Set rewind to 660 ticks and speed to 12 units per tick.

| Version | Schedule and expected outcome |
|---|---|
| Original | East 0–43, north 43–107, idle 107–480, west 480–523, south 523–651, activate at 651. Rewind lands at −9. |
| Live after rewind | East −9 to 55, north 55–119, then east until exit at 338. Enter the doorway at 221. The replay releases the plate at 497 after the live avatar clears the doorway. |
| Live with a 4.60-second delay | Idle −9 to 267, then take the same route. The plate releases at 497 as the live avatar enters the doorway. The door stays open until the live avatar clears it at 529. |

Moving east before turning north keeps the live avatar clear of the original entry and route to the plate. For a late approach, wait 277 ticks at the machine after landing. The door closes before the live avatar enters and clips the live path.

For a shorter recording, end the plate hold at tick 287 and activate at 458. The rewind lands at −202. Take the same east, north, then east route. The door stops the live avatar at tick 28 until the replay opens it at 92. Holding east clears the room at 210.

To verify a replay failure, give the simulation a sealed recording of a previously legal crossing and a closed door on the altered course.

### First-playable two-replay fixture

Keep the first room's dimensions, entry, machine location, exit, and upper plate. Set rewind to 600 ticks and speed to 8 units per tick. Narrow the divider gap to y = 4.625 through 5.375. Split it into two independently operated doors at y = 5. Add a lower plate at (4, 7), with the same size. Each plate opens its corresponding half of the passage. A full avatar is 128 units tall and either half is only 96 units tall, so neither half alone permits entry. The plates are outside the divider and far apart. At the first entry into the passage, two avatars other than the one crossing must be holding the plates.

| Version | Schedule and expected outcome |
|---|---|
| Original | East 0–64, north 64–160, idle 160–480, west 480–544, south 544–736, activate at 736. Land at 136. The original replay holds the upper plate. |
| Second | East 136–200, north 200–232, idle 232–540, west 540–604, south 604–636, activate at 636. Land at 36. This replay holds the lower plate. |
| Final live | North 36–132, then east until exit at 557. Both plates are held when the avatar enters the passage at 381. Check that removing either replay leaves a closed half and blocks live passage. |

Ship the one-replay room before the two-replay room. Playtest whether the intro's timing gives first-time players enough room to see why the door stays open. The routes above are design verification fixtures.

### Rewind before mission start

Use the first room's geometry with a 600-tick rewind and speed of 8 units per tick. From entry, move south 0–96, then idle in the machine to activate at +360. Land at −240. Move east −240 to −200, west to −160, then idle and activate at −120. Land at −720. Move the final live avatar north to −624, east to −560, then idle. The previous live version appears inside the machine at −240, exactly 480 ticks after landing, and retires at −120. The original enters at 0 and retires at +360. In a second run, idle from −720 in the machine and verify a collision when the replay appears at −240.

## Verification and implementation handoff

Unit checks are planned specifications. Pure units accept direct state and commands. Browser adapters use injected clocks and event queues, and presentation tests use synthetic immutable views. Integration then runs the same clock and geometry rules together through the browser and the authored rooms.

| Integration | Unit groups supplying evidence | System scenarios |
|---|---|---|
| I01 | C01–C04, C07–C10 load, movement, preview, activation | S01, S02 |
| I02 | C04–C10 rewind commit, history seek, replay accuracy, landing conflict | S02, S04 |
| I03 | C04–C07, C10 signed timeline, arrivals and retirements, countdown | S03, S04 |
| I04 | C04, C06–C10 doors, avatar collision, freeze and outcome precedence | S05, S06 |
| I05 | C01, C02, C04–C06, C10 priority restart and clean view | S07 |
| I06 | C03, C04, C07, C09, C10 teaching sequence and exit | S01, S04, S08 |
| I07 | C01, C02, C04, C06–C08 timestamped input and clipped-path replay | S01, S04, S06 |
| I08 | C03–C07, C09, C10 empty room and corrupt history diagnostics | S02, S03, S07 |
| I09 | C04, C06–C10 blocker attribution, exact sweep and display | S05, S06 |

Implement shared types and pure geometry first, then puzzle rules, level validation, recording and history, simulation, and session orchestration. Connect the desktop browser driver and presentation once the core can run the reference routes through commands. Use playtesting to tune the avatar grazing inset, the introductory crossing margin, and the immediate-exit rule. Measure step cost and history growth on the later room before choosing optimizations.

## Post-demo implementation units

Extend the existing TypeScript modules and pure state APIs. Use C11 for the static build pipeline. The units below implement ComponentDesign §8 and supply evidence for I10–I13 and S09–S13.

### U03.1 and U03.2 Campaign schema and order

Extend `RoomAsset` and `RoomDefinition` with readonly collections for `passages`, `relays`, `bridges`, and `shutters`. Each entry has `id` and `rect`. Passages add `allowedDirection: Exclude<Direction, "idle">`, relays add `doorId: ObjectId`, and shutters add `periodTicks`, `openTicks`, and `phaseOffsetTicks`. Keep relay doors in the existing door list and identify them by their incoming relay link. An absent new collection normalizes to an empty array for legacy room assets. Reject malformed present collections.

Reuse region parsing and the ID registry. Require safe integers for shutter parameters, `periodTicks > 1`, `0 < openTicks < periodTicks`, and normalize the signed phase to the range from zero to period minus one. Require one dedicated closed door per relay, with no plate or other relay attached. Reject overlap with walls, entry footprint, exit region, or machine region for new mechanic regions, and keep combinations of moving obstacles in separate regions. A relay or bridge region must span more than a 12-unit step along each axis so a crossing cannot skip its occupancy check. Report the malformed room and field through the existing loader diagnostic.

Use one shared movement configuration for the campaign. Keep `loadLevelPack` generic for fixtures, and validate the ten-room order and shared speed at the production entry point after generic parsing. Check duplicate IDs, missing ordered rooms, cycle-free forward progression through the validated list, speed mismatch, each invalid mechanic declaration, and normalization of a legacy fixture.

### U09.3 Dynamic puzzle state and boundary transitions

In `types.ts` add `latchedRelayIds: readonly ObjectId[]` in sorted order, `bridges[id]: { occupied, collapsed }`, and `shutters[id]: { open, deferred }` to the snapshot. Key the two maps by object ID. Door entries continue to store effective state. Add `bridge` and `shutter` to `Solid.kind` and add those two kinds plus `passage` to `TimelineBreak.blockerKind`. Attribute relay door collisions to the existing door ID and geometry.

Add pure operations in `puzzles.ts` with contracts equivalent to `emptySnapshot(room, tick): RoomSnapshot` and `resolvePuzzleBoundary(room, prior, avatars, tick): RoomSnapshot`. Compute occupancy using the full footprint with positive interior overlap. Produce complete immutable maps in each result. The empty snapshot has no held plates or latched relays, intact unoccupied bridges, authored initial doors, and shutters in their commanded state at the supplied tick.

| Object | Boundary algorithm |
|---|---|
| Relay door | Union prior latches with occupied relay IDs. The dedicated door opens when its relay is latched and has no deferred state. Continue applying the any-held and occupancy rules to plate doors. |
| Bridge | Compute `occupied` from the final roster. Keep collapsed spans collapsed. Collapse an intact span if it was occupied at the prior boundary and is now empty. A collapsed bridge supplies a solid, so a valid boundary cannot place an avatar inside it. |
| Shutter | Compute `phase = mod(tick + phaseOffsetTicks, periodTicks)` with nonnegative modulo and exact integer arithmetic. Use BigInt for the sum and modulo when the parameters could exceed the safe integer range in combination. Command open when `phase < openTicks`. Set `deferred = !commandedOpen && prior.open && occupied`. The shutter is open if commanded open or deferred. |
| Passage | The definition is sufficient to derive direction and presentation. |

Check relay activation by either role and a born avatar, persistence across later boundaries, initial/reset behavior, and idempotent re-entry. Check bridge never occupied, first occupancy, handoff including a birth after retirement, collapse on empty, and no re-forming on the current branch. With period 10, open length 3, and phase offset 2, check that ticks −3, −2, 0, and 1 have phases 9, 0, 2, and 3. Test opening, occupied deferral, clearing, and release when the clock commands open again.

### U08.4 One-way clipping and obstruction

In `geometry.ts` reuse the exact swept rectangle primitives for directed regions. Accept a nonzero cardinal path through a passage when its direction equals `allowedDirection`. If it differs, report the first interior penetration against that passage rectangle. A forbidden path beginning inside is blocked at fraction zero. A stationary footprint or a path merely touching an edge is legal. For live intent, clip using the same distance and stop fraction calculation as for solids. If already overlapping, a forbidden move yields an idle path. For replay, retain the required path and report the first conflict. Keep passage tests separate from static placement so a rewind or birth has no artificial movement direction.

Check both approaches, sideways motion that penetrates the region, idle inside, reverse inside, flush motion along an edge, non-penetrating approach, and a recorded path blocked at an exact fraction. Compare first impact against an earlier wall hit and a simultaneous avatar conflict using the existing stable sort.

### U04.1, U04.3, U05.1, U05.2 and U07.1–U07.3 Snapshot and simulation wiring

1. In `session.ts` construct the tick-zero empty snapshot through U09.3, validate the original entry, then initialize puzzle occupancy with that avatar. Restart follows the same path with a fresh attempt. Preserve immediate live exit, room advancement, final completion, and restart during failure.
2. In `history.ts` update the copy or reuse path to retain every nested state field at append and branch. Exact snapshots preserve effective shutter deferral. An earlier prehistory read calls `emptySnapshot(room, requestedTick)`. A missing interior tick still emits the history diagnostic. Verify append, branch replacement, alias isolation, and a negative phase differing from tick zero.
3. In `simulation.ts` extend effective solids with collapsed bridges and closed shutters. Resolve live clipping and merge replay passage hits with solid and avatar hits before selecting the earliest break. Freeze using the snapshot used for the collision, exact contact fraction, and new blocker geometry. Birth contact uses stationary paths against starting solids, after retiring terminal replays.
4. Once movement, terminals, and births pass, call the boundary resolver on the ending roster. Use the result for the next interval and only then stage live exit or activation. On rewind, validate stationary roster against restored effective solids and avatar pairs first. Reconcile at the destination with restored state and reconstructed occupancy and commit only if landing passes. A birth inside a shutter closed for the prior interval fails even if the clock would open it at that boundary.
5. In `replay.ts` keep sealed motion and terminal events separate from obstacle state. Verify a replay through a previously activated relay and a replay blocked by a changed shutter or bridge. Verify successful rewind before bridge use restores the intact span, and verify a landing on a collapsed span fails without a partial branch commit.

### U03.4 Campaign authoring and route verification

In `rooms.ts` use the following order and briefs. Use the current 18-by-10 room as the scale reference. Prototype with collision rectangles and the programmatic command runner before making the art. Put every intended solution in a repeatable fixture with starting room ID, directional segments, activation ticks, expected replay count at the obstacle, and expected live exit. Provide a counterexample for any intended mandatory replay or mechanic. Tune coordinates, rewind intervals, and hold times with these fixtures and with browser play.

| Order and ID | Layout and solution constraints |
|---|---|
| 1 `crossing` | Keep the starter layout and use the one-replay reference route above. Preserve the measured margin as a regression target and assess comfort separately in playtesting. |
| 2 `return-route` | Gate the exit with one plate. Build a loop to the plate with a one-way segment on the return leg. Place the machine near the loop junction so the live avatar can avoid the replay returning to it. |
| 3 `double-lock` | Keep the split door and separate plates from the first playable room. Use the 12-unit solution below. Verify either closed half still prevents entry. |
| 4 `relay-lab` | Put a relay on an outbound side corridor and its door on the route to the exit. Route the player back by a visible loop after the relay latches. |
| 5 `service-tunnel` | Put a relay behind a one-way loop. Record the loop and rewind to before activation. The live avatar takes a shorter approach to the latch door while the replay completes the loop and triggers the relay. Separate the live approach from the replay’s return. |
| 6 `test-span` | Put the bridge on a narrow crossing and a longer safe route back to the machine. Let the player test a crossing and see the span collapse after clearance. Use a rewind to demonstrate that the span’s intact state can return. |
| 7 `load-test` | Use a wide bridge with lanes separated by more than the avatar-pair collision threshold. Set the recorded route to leave the span after the live avatar enters it in the other lane. Give the live route sufficient slack and a route from the bridge to the exit. Verify a gap between the occupants collapses the span. |
| 8 `pulse-chamber` | Put a visible timed shutter in the only opening in a divider. Use a waiting area against the shutter and a generous open window so the player can cross without precise key timing. |
| 9 `phase-shift` | Place a plate door and shutter in series. Record a plate hold that overlaps the shutter’s open phase. Put a safe waiting area before the shutter and give the combined crossing a measurable timing margin. |
| 10 `final-experiment` | Use a directional loop and relay for the early recording, a bridge handoff on the middle route, and a shutter near the exit. Place the machine and bypass lanes so the live avatar can plan separate trips without intersecting earlier versions. Verify the combined solution and a clean run from the previous room. |

For Double Lock, preserve the 600-tick rewind and split door geometry described above. Use these segments with the published 12-unit speed. This schedule was checked with the existing session implementation and a speed-only override.

| Version | Schedule |
|---|---|
| Original | East 0–43, north 43–107, idle 107–480, west 480–523, south 523–651 with Space. Land at 51. |
| Second | East 51–94, north 94–115, idle 115–480, west 480–523, south 523–544 with Space. Land at −56. |
| Final live | East −56 to 8, north 8–72, east 72–291. Doorway entry at 174 with both plates held. Exit at 291. |

### U10.1–U10.3 Presentation and artwork

Extend `buildScene` with immutable obstacle entries keyed by object ID, including the direction, latched, occupied, collapsed, effective-open and deferred states needed by the corresponding art. During play, derive the commanded shutter phase from the displayed room tick using U09.3’s phase calculation. In a frozen scene use the effective state and display poses from the failure event. Draw the blocker using its definition rectangle and pause the shutter timing cue. Keep ordinary interpolation bounded by the existing transition handling.

In `presentation.ts` draw the room background and lab props, then geometry and puzzle artwork, avatars, and conflict markers. In `main.ts` resolve the floor image using `new URL("../assets/lab-floor.png", import.meta.url)` from the emitted `dist/js/` module. Pass the image to the host as browser play starts. Render the textured floor when the image has completed loading and has a positive natural width. Use the plain floor during loading and after a failed request. Keep `buildScene` independent of image I/O. The Crossing review scene should show a lab technician, walk-in rewind booth, legible plate and door states, different replay styling and ID badges, and unobscured failure markers. Use arrows for passages, a lamp for relays, sound-span versus broken-span graphics for bridges, and separate open, closed, and held-open shutter cues. Verify projection and overlay ordering with synthetic views, then inspect the scene in the browser.

### U11.1–U11.2 Static packaging and repository prefix verification

Extend `scripts/copy-assets.mjs` to copy the floor image to `dist/assets/` along with `index.html` and `styles.css`. Keep emitted modules under `dist/js/` and compile room data into those modules. Preserve paths in CSS relative to the stylesheet and use explicit relative module imports. Run the existing production build command to produce the complete directory. A missing source image fails packaging. If a server omits the packaged image, browser play proceeds with the plain floor.

Exercise the built artifact using a static test mount at `/Snapback/` with no files served at root. Verify the HTML, CSS, module graph, and art are requested from below that mount, with suitable response content types. Check keyboard play and final completion using the campaign route fixtures from U03.4 and a desktop browser run under the same prefix. Publication uses this artifact and is handled by the project owner.

### Implementation order and verification links

| Integration | Units and evidence | System scenarios |
|---|---|---|
| I10 | U10.1–U10.3, U11.1. Verify asset loading and review The Crossing in play and frozen. | S09, S13 |
| I11 | U03.1–U03.4, U04.1 and U04.4. Verify the campaign order, reference routes, shared speed, and room transitions. | S10, S12 |
| I12 | U08.4, U09.3 and the U04–U07 wiring. Verify obstacle interaction across ordinary steps, rewinds, and replay. | S11 |
| I13 | U11.1–U11.2 with the production browser entry and all campaign rooms. Verify static delivery under a repository prefix. | S13 |

Implement and exercise the pure state and collision units before authoring the new room routes. Then complete the scene projection, obtain feedback on The Crossing art, apply that direction to the remaining rooms, and verify the built campaign. Rerun I01–I09 and S01–S08 against the updated build and refresh production-route expectations that depend on speed or room order. Preserve exact timing fixtures by setting their own speed explicitly.

## Post First Playtest implementation units

### U12.1 and U01.1 Room checkpoint storage and host wiring

Add `checkpoints.ts` with a small storage adapter. Use key `snapback:checkpoint:v1:<base pathname>`. In `main.ts` derive the base pathname using `new URL("../", import.meta.url).pathname` from the emitted `js/main.js`. This gives `/` for the root game and `/Snapback/` for a project site. Browser storage already scopes by origin. Store JSON `{ roomId: string }`. Ignore malformed JSON, unknown room IDs, and other key versions. Catch failure both when accessing `window.localStorage` and when reading or writing. Keep the saved ID private to the adapter. Return a canonical room from the loaded pack on a valid read, or let `main.ts` use `firstRoom(pack)`.

Pass the chosen room to `createSession`. Save that ID on successful startup. In `installHost` add an optional callback after the existing artwork parameter. Call it with `session.readView().room.id` when `advanceRoom()` returns `"room-changed"`. Save before drawing the next room. A queued advance, failed transition, rewind, or R does not change the saved checkpoint. R retains priority over queued advance and still calls `session.restart()` with the current room. The final exit keeps the final room ID. Store only the active ID. A reload builds a new attempt at tick zero, including empty inventory and recordings.

Check valid, missing, malformed, and stale checkpoint records, denied reads and writes, isolation between repository paths, normal room transition, R before queued advance, refresh in an advanced room, and refresh after final completion.

### U03.1 and U03.2 Cell and socket assets

In `levels.ts` extend authored rooms with optional `cells` and `sockets`. Normalize missing arrays to immutable empty collections. Use the same registered room-local ID namespace for both, including all previous objects and boundary walls.

~~~ts
type CellDefinition = { readonly id: ObjectId; readonly type: string; readonly initialPosition: Vec2 };
type SocketDefinition = Region & { readonly accepts: string; readonly doorId: ObjectId };
type CellLocation =
  | { readonly kind: "ground"; readonly position: Vec2 }
  | { readonly kind: "carried"; readonly avatarId: AvatarId }
  | { readonly kind: "installed"; readonly socketId: ObjectId };
~~~

Use nonempty case-sensitive type names. Require a matching cell in the room for each socket. Check that each socket region is within bounds and avoids walls, the entry footprint, exit, machine, doors and other obstacle regions or sockets. Its linked door must start closed and have exactly one controller. Reject socket links shared with other sockets, plates, or relays. A cell uses a 32-unit half-width and half-height for reach and placement. Validate initial cells against the drop rules and add each to the ground-state map after its position passes. Empty prehistory and room reset build that map from the validated positions. Include room, field, and object ID in diagnostics.

Keep the ordered release list in `rooms.ts` as the source of truth for count and progression. Remove the exact-ten runtime guard in `main.ts`. Keep generic fixture packs usable, require the first ten canonical rooms in the release check, and validate the shared 12-unit speed for all shipping rooms. Use the validated pack’s actual length for all HUD and exit behavior. Require an intended-route fixture for each retained new room before acceptance.

### U09.4 Context selection and object operations

Add a pure `interactions.ts` module. Supply the validated room, the current item map, and the actor’s boundary pose. Return an interaction choice carrying action kind and target IDs, or a reason for idle. Share that selector between C07 and C10. Use full avatar footprint and positive interior overlap with the target’s cell or socket rectangle. Resolve reachable candidates by ascending Manhattan distance from the avatar center to the target center, then code-unit ID order. Compare twice the center coordinates using integer arithmetic to keep socket half-units exact. Use the item map to find a holder and a socket occupant.

| Priority when Space is pressed | Result |
|---|---|
| Full avatar containment in machine, no carried cell | Rewind, keep exact pose, with the existing terminal activation. |
| Full containment with a carried cell | Keep holding. Cue “Step outside to drop or use the cell.” |
| Outside machine, empty-handed, ground cell reachable | Pick up the closest eligible cell. |
| Outside machine, holding, compatible empty socket reachable | Install the exact held cell in the selected socket. |
| Outside machine, holding, overlapping any socket but no eligible install | Keep holding. Show occupied or incompatible state. |
| Outside machine, holding, at an eligible drop point | Put the cell on the ground at the exact avatar center. |
| Otherwise | No change. Show the applicable neutral or blocked cue. |

Implement `canPlaceCell(room, state, position)` using the full cell rectangle. Require containment in the room and no positive interior overlap with walls, doors of either state, directional passages, bridges, shutters, relay regions, the machine, the exit, sockets, or another ground cell. Placement on a plate is legal and has no effect on its occupancy. The movement sweep ignores all cells. Installed cells remain in their socket until rewind or restart. Keep both types visually distinguishable through a symbol and color.

The rules for replay verify the specified action and target against the staged state at the recorded actor's boundary pose. They do not select a substitute target. For pickup match the same ground cell in reach and free hands. For drop match the exact held cell and recorded placement, which must equal the actor center and pass the placement predicate. For install require the exact held cell and named compatible empty socket in reach. Return a stable conflict reason and the blocker ID and rectangle when a required action fails. A live attempt directly uses the selected action and that same effect logic.

Check machine priority, fully contained vs partial overlap, hold-One-Space, same-distance ID tie, item in and out of reach, compatible and occupied sockets, all drop regions, and the same ground cell moved to a different but still reachable position. Installed cells affect only their dedicated doors.

### U06.1 and U06.2 Recorded actions and replay scheduling

Add an immutable item event to the track append delta, optional on each successful committed interval. Keep `motions` and activation handling. Store item events by ending tick to avoid padding each track and emit them in `replayInputs` along with motion, births, and retirements.

~~~ts
type ItemEvent = { readonly tick: Tick; readonly itemId: ObjectId; readonly contact: Vec2 } & (
  | { readonly kind: "pickup" }
  | { readonly kind: "drop"; readonly position: Vec2 }
  | { readonly kind: "install"; readonly socketId: ObjectId }
);
~~~

The event belongs to the track actor and `contact` is its recorded target center for display when necessary. Use the ground cell center for pickup, the drop position for drop, and the socket center for install. Extend `stageAppend` to validate that the event tick is the interval’s end and coordinates are safe integers or, for a derived socket center, exact halves. Freeze copied event values when sealing. Empty-event tracks continue to work. `stageSeal` rejects an item action on the activation boundary. `replayInputs` attaches actor IDs and orders actions by ID. Duplicate or structurally invalid events return the track diagnostic.

### U04.1–U04.4, U05.1–U05.2, U07.1–U07.3 Object state and tick sequencing

1. In `types.ts` add the readonly `RoomSnapshot.cells` map. Include it in `emptySnapshot`, history copies, branch staging, and frozen views. Copy nested positions, and derive socket and holder occupancy from the map. Attempt replacement always recreates the map from the room definition.
2. In `simulation.ts` plan motion against start-of-interval solids. Complete the existing sweep, replay retirement and birth tests before object action resolution. A retiring actor with inventory is a diagnostic. A birth has no inventory or action on its arrival boundary.
3. Stage the ending item map, apply required replay events in ID order, and stop on the first failed required action. For a legal replay whose action is blocked by the current world, return a timeline break at the ending tick with fraction zero. Display the final avatar poses and pre-action object state. Add an item or socket blocker kind where necessary. Include the intended target marker if the current target location is missing or elsewhere. A snapshot that violates structure or a track that names an undefined object is a diagnostic.
4. After all required events pass, determine live exit eligibility. If it wins, skip the live Space action. Otherwise resolve the action against the staged item state. A permitted object action becomes `StepResult.liveItemEvent`. A permitted rewind becomes `liveActivation`. Both cannot be present. Call the puzzle boundary resolver with the resulting item map and derive socket doors before returning the success proposal.
5. In `session.ts` pass the optional item event into the track append and stage it with the next snapshot. Commit only when both staged writes remain valid. Rewind seeks the entire history snapshot and rebuilds the roster before publishing either. Verify restored cell IDs, location variants, one item per active holder or socket, and consistency between installed items and dedicated door state. Match holder IDs directly to the reconstructed roster, including an old live version that is now a replay. Reject an orphan holder or duplicate location as a diagnostic. Keep the newly controlled avatar empty. A bad landing does not publish the new branch.

Cover successful positive and pre-entry rewinds through pickup, drop and install, a two-rewind handoff, contested pickup by two replays, a live attempt after a replay already took the item, incompatible or occupied socket, blocked recorded drop with no partial action commit, corrupt ownership data, and a pending replay effect on the same boundary as live exit. Verify clock, door, and visible state after restart.

### U10.1–U10.2 Machine duration, contextual help, and object artwork

Remove the Destination row from `index.html`, `previewTick` from the outward session view, and `rewindTarget` from scene/HUD bindings. Keep the actual rewind calculation inside the session. Format the fixed duration from integer ticks once per projection. Prefer `11 s` for whole seconds and an exact decimal for durations representable in hundredths, such as `2.05 s`. Prefix rounded durations with `≈` when a tick fraction cannot be shown exactly in hundredths. Keep the existing pre-entry countdown and the sidebar duration.

Use a measured Canvas text fit against the machine rectangle plus a solid high-contrast backing. Reserve its top label area and render the duration above avatar markers when necessary. Verify mixed orientations and the shortest and longest supported durations on a desktop-size viewport. Use the interaction selector with the committed snapshot and live pose for the `machine-ready` line, and add a carry indicator near it. In a frozen view suppress actionable cues except R. Project cells onto their ground point, carrier, or installed socket. Draw the cell/socket matching symbols and failure highlights after projecting the frozen snapshot. Check no stale cue or inventory display following failure, rewind, restart, or room advance.

### U03.4 Expansion layout and solution fixtures

Use the existing 256-unit tiles, 64-unit avatar half-extents, 16-unit pair inset, and 12 units per tick. The briefs below describe traversable connections between chambers. Build continuous walls around each chamber and corridor so links in the brief are the only paths between chambers. A one-way link has a passage occupying its whole opening. Put the machine in a hub with at least two separate approaches in replay rooms. Provide rest and waiting bays off recorded lanes. Use 1-tile openings for single-lane gates and separate bridge lanes by at least a tile. Check the avatar footprint at every corner. Put pickup, drop, and socket positions on clear floor inside the appropriate chamber. The fixture for each retained room must contain exact geometry, a tick schedule, checkpoint assertions, and the blocking case before the room can ship.

In the table, a gate named after a socket stays open after installation. A pressure gate opens while a version holds its remote plate. Where both types are required, use separate gates in series. Keep plates several tiles from their gates and put the exit behind the last gate so a live avatar alone cannot step off a required plate and walk into its gate. Keep the planned solution and supported alternatives distinct. For a room that teaches an optional strategy, verify the intended route and record viable alternative solutions during review.

| Position and stable room ID | Layout and intended route | Blocking case and timing |
|---|---|---|
| 11 `power-up` | Hub → ground cell → matching socket → socket gate → exit, on an L-shaped corridor. Put the machine on an offshoot at the hub. Pick up and install the cell before proceeding. | Walking to the gate with a cell still in hand stops at the gate. A matching installation opens it at the next boundary. |
| 12 `matching-circuit` | Two labeled side bays off the hub contain distinct cells. Two separate sockets sit at the entrance to the shared exit corridor. Their gates are in series. Carry and install each cell, returning through the hub for the other. | Either single install leaves the other gate closed. Approaching with the mismatched cell yields the incompatibility cue and preserves inventory. |
| 13 `handoff` | From the hub, an upper one-way loop leads through the cell bay to an exchange alcove. The courier drops there, then follows a separate return through a remote plate to the machine. A lower approach from the machine reaches the alcove without entering the courier lane. The live avatar picks up and installs the cell at a socket beyond the plate gate, then exits. | No cell is available at the exchange before the drop. The plate gate stops a solo courier. The starting layout and schedule below target a drop at 180, a plate hold through 440, and activation at 600. |
| 14 `return-service` | Extend the directed path pattern from Service Tunnel. One path leads from the hub through a cell and an eastbound opening to a socket bay. A westbound return branches past a remote plate and leads back to the machine. From the hub, the live shortcut to the exit requires both the socket gate and the pressure gate. Record the installation and a plate hold before taking the return. Rewind before installation, then wait off the courier lane and cross on the replay. | An open socket gate alone leaves the pressure gate shut. The westbound route must block outbound entry. Give the live route at least a second of slack at the pressure gate in the reference fixture. |
| 15 `power-and-pressure` | The hub's socket opens a gate to a divided corridor. A south branch contains the remote plate and a return path. A north branch passes the pressure gate to the exit. Install before the target tick, then record the south route and a plate hold. Activate after returning to the hub and land after installation but before the plate hold. | Check the installed cell and the open first gate immediately at the destination. Missing the hold clips at the second gate. Make the branches far enough apart for two versions to pass without grazing. |
| 16 `timed-delivery` | West hub and cell, periodic shutter in the sole eastern approach, waiting bay before the shutter, socket beyond it, and a one-way return from the socket wing. The exit branches on the hub side behind the socket gate. Carry the cell through the shutter, install, circle back, then take the newly opened branch. | The return cannot be entered from the hub. With the shutter closed, an avatar holding a cell can wait off the crossing path. Start tuning at a 480-tick period with 240 ticks open and measure a usable arrival window. |
| 17 `bridge-relay` | Two-lane bridge to the far wing, plus a separate westbound return. The first courier carries the hub cell across one lane, installs it in the far wing, holds a distant plate, and returns to the machine. After a rewind before the crossing, the live avatar uses the other lane and both gate signals to reach the exit. | Waiting for the courier to leave the bridge before entering it collapses the bridge. Crossing alone leaves the plate gate closed. Use an initial schedule with a full second of overlapping bridge occupancy and a clear separation between lanes. |
| 18 `two-deliveries` | North and south courier lanes have distinct cells, matching sockets, and return routes through their own remote plates. Two socket gates in series lead to a split gate whose two halves require both plates. Record each courier delivering its own cell and holding its own plate. The live avatar follows a third route after the second rewind. | Either missing socket or plate blocks the exit. Start with a 1,200-tick rewind and activations near 840 and 440, landing near −360 and −760. Aim for first plate hold 240–600 and second 200–370, with live entry around 310. Confirm both delivery events execute and both crossings back to the machine occur with empty hands. |
| 19 `keep-the-route-clear` | The courier crosses a central junction to the pickup bay, installs along a narrow north lane, holds a remote plate, and returns to the machine. The live avatar approaches a relay in a separate south lane. The relay opens a shortcut to the exit route behind the courier's socket and pressure gates. | Missing the relay blocks the shortcut. Taking the same narrow junction on the courier's approach creates a paired collision. Taking or relocating its cell before the recorded pickup freezes at the cell action instead. Leave a waiting place away from both routes. |
| 20 `last-light` | Hub and cell bay lead via a directed courier lane to an exchange alcove. The courier drops, holds a remote plate along a separate return, then rewinds. The live lane reaches the alcove after the drop. Carry the cell through the plate gate, install it at a socket, and wait in a bay before a periodic shutter that guards the final exit. | The two avatars cannot occupy the exchange simultaneously. A missed hold blocks the plate gate. A missing installation blocks access to the shutter. Tune the plate and pickup schedule independently of the shutter wait so a small delay at the shutter cannot invalidate the whole solution. |

Start the authored Handoff fixture with a 20 × 12-tile room, entry at (2, 3) and machine at (2, 9), rewinding 720 ticks. Use a vertical divider from x=4 to x=5 with three one-tile openings centered at y=3, 6, and 9. The first two openings are eastbound and the last is westbound. The cell starts at (5.75, 3). The drop point is (8, 4) and the distant plate is centered at (8, 8). The plate gate fills the sole y=3.5–4.5 opening in the x=13–14 divider. Put the socket at (15, 4), its gate in the sole matching opening at x=16–17, and the exit at (18, 4). Use one-tile-square machine, plate, socket, and exit regions.

Record east for 80 ticks, wait 20 with Space on the last tick, then travel east 48 and south 21. Wait 11 with Space on the last tick to drop at tick 180. Travel south 85 to the plate, wait through tick 440, then south 22 and west 128. Wait ten ticks with Space on the last tick to activate at 600. After landing at −120, use north 64 and east 160 through the lower approach. Travel north 43 at x=9.5, wait until tick 204, then west 32 and use Space on the next tick. Follow y≈4 east through the pressure gate, insert at the socket, and continue east to exit. This schedule is an authoring starting point. Confirm the exact events, the pressure-gate margin, and the failed solo crossing when implementing the room.

Use a separate synthetic fixture to test two rewinds with short controlled paths. A cell is picked up at 100, dropped at 160, and the first avatar activates at 600 with a 720-tick rewind. The next version starts at −120, picks up at 210, installs at 300, and activates at 500. Land at −220. At 160 require the first recording to put the one cell on the ground. At 210 require the second recording to take it, and at 300 require the same cell installed. Keep the final live avatar in a safe bay throughout.

### Verification and implementation order

| Integration | Unit coverage |
|---|---|
| I14 | U12.1, U01.1, U03.2, U04.1/U04.4 checkpoint selection, transition, and restart |
| I15 | U01.1, U02.2, U04.2, U07.2, U09.4, U10.1–U10.2 controls and cues |
| I16 | U03.1, U04–U07, U08.1, U09.4, U10.1–U10.2 state, timing, and failure attribution |
| I17 | U03.2/U03.4, U10.1, U11.1–U11.2, U12.1 campaign completion and delivery |

## Post Second Playtest implementation units

These units implement SystemDesign section 10 and ComponentDesign section 10. R36–R41 are implemented. Automated unit results are recorded in UnitTesting.md.

### U02.1–U02.3 Keyboard aliases and touch intent (R36–R38)

In input.ts extend GameplayCode with KeyW, KeyA, KeyS and KeyD. Preserve each physical key's held state. Resolve each axis from active directions after alias aggregation. Up plus W is one north intent. Up plus S cancels vertically. Add diagonal Direction literals in types.ts and update all command validation sites, including session.ts. Keep existing cardinal and idle commands valid.

Add U02.3 as the pointer-input adapter within the input module or a focused touch-input module. Maintain pointer ownership for the joystick, Interact and Restart. Use pointer capture and release on up, cancel, lost capture, focus loss and disposal. A joystick displaced less than 20 percent of its radius is idle. Outside that dead zone, quantize atan2 to eight equal sectors with deterministic boundary ties. Joystick magnitude selects direction, with fixed walking speed outside the dead zone. Merge its signed axes with keyboard axes, clamp, then map to Direction. Queue timestamped changes through the existing host boundary queue. Scope touch-action suppression to controls, retaining normal page behavior elsewhere.

Collapse simultaneous Space/Interact presses to one action edge. Suppress repeats while that source remains held. After a transition require each held action source to release before another press. Restart remains a separate immediate command. On transition cancel touch movement and pending touch edges, synchronize still-held keyboard directions, and rebase the queue epoch.

Planned unit checks cover both alias release orders, all eight directions, opposites, mixed devices, sector boundaries, dead zone, multiple pointer IDs, dragging outside captured controls, cancellation, repeat suppression, simultaneous action sources and listener disposal.

### U03.1, U08.1–U08.4 Fixed-point diagonal geometry (R37, R41)

Use 1,024 internal subunits per world unit. Keep authored assets in world units and convert positions, rectangles, footprint dimensions, pair inset and speed exactly once at level validation. Name conversion helpers explicitly and reject unsafe integer ranges after scaling. Runtime geometry, snapshots, tracks and item action coordinates share internal units. Presentation converts back for drawing. Convert existing synthetic fixture builders through the same boundary and retain the meaning of cardinal fixture assertions.

At 18 world units per tick use cardinal displacement 18,432 subunits. Use 13,033 subunits on each diagonal axis, approximating 18 / sqrt(2) world units per component within the system's speed tolerance. Keep the existing speed field in authored units and derive the displacement table once. Ensure command validation, route helpers and pack speed validation all use the new convention.

In geometry.ts remove the single-axis restriction in validMotion. Keep safe integer endpoints, valid stop fractions, and stationary-path validation. Sweep the full footprint over both axes against start-of-step solids. Choose the earliest contact, quantize the endpoint toward the starting coordinates, and stop both axes for the remainder. Revalidate the quantized path against all solids to avoid rounding penetration. Apply the same exact path/time parameterization to rendering interpolation, replay and pair contact. Resolve equal-time blockers by stable IDs.

Replace the x-first direction inference in firstForbiddenPassagePenetration. Permit movement through a passage only when its displacement has a positive component in the allowed normal direction. Tangential movement overlapping a passage is blocked. Apply the same predicate to live clipping and recorded-path validation. Keep strict overlap and inset pair rules.

Planned checks cover normalized distance, all octants, wall and corner clipping, safe tangency, diagonal pair crossings, birth/landing contact, stop-at-zero, high-speed narrow obstacles, diagonal passage traversal and illegal reverse/tangential crossings. Check old cardinal paths and item reach/placement using scaled coordinates.

### U03.1, U03.4 Doorway assets and campaign authoring (R39–R41)

Extend room assets with entry and exit doorway rectangles and one inward normal per doorway. Compute the canonical entry center from the aperture center and normal so the entire footprint is four world units inside bounds. The outward start/end pose is fully beyond the matching edge. Require an edge-aligned aperture, enough tangential width for the full footprint, a clear animation corridor, and entry/exit separation. Validate that boundary wall gaps match only these doorways. During gameplay keep entry nontraversable outward and treat the exit threshold as the terminal success boundary. This prevents walking into unmodeled off-map space.

Adapt rooms.ts and expansion-rooms.ts while preserving IDs, order, count, teaching dependencies and checkpoint selection. Move each exit behind its intended gates when opening the outer wall. Patch the Power Up entry-to-cell route with a paint region, clear of the entry animation corridor. Validate finite paint rectangles inside bounds, unique IDs and at least one traversable contact route. Empty paint arrays preserve older fixture behavior.

Update route fixture schedules for the new speed, doorway positions and diagonal commands. Verify each required replay, item action and shutter/plate/bridge margin. Check whether diagonals bypass required gates or touch corners unexpectedly and revise geometry as necessary. Planned room verification includes every canonical level and static repository-path loading.

### U04.1–U04.4, U01.1–U01.2, U10.1–U10.2 Transition lifecycle (R39)

Extend SessionMode/view types with entering and exiting presentation phases, each with a generation token and immutable animation endpoints/duration. Session.create, restart and room advance prepare the normal tick-zero attempt, then publish entering. Expose finishPresentation(phase, generation) through SessionPort. A matching entering acknowledgment enables playing without appending a step. Stale, repeated or wrong-phase acknowledgments have no effect.

In session.ts, commit a legal live exit using existing contradiction precedence, then publish exiting and freeze the winning scene. Ignore gameplay step requests in entering/exiting. A matching exiting acknowledgment selects the successor and starts entering, or publishes final completion. Fire the existing active-room callback and checkpoint write once when the successor becomes active. Restart invalidates the generation and recreates the current room, including paint and history.

In host.ts drive animation progress using visible elapsed host time over 300 ms. Pause elapsed progress when hidden. Notify the session when complete and reset the accumulator/epoch so animation time cannot become simulation catch-up. Continue processing Restart. Block queued gameplay actions during transitions. In presentation.ts interpolate only the animated live avatar between the supplied poses, clipped to the map viewport. Keep the frozen room scene and existing failure/identity drawing order. Historical avatar births and rewind landings use their committed poses directly.

Planned checks use a fake host clock for 299/300 ms, frame stalls, focus suspension, stale callbacks after restart, exit followed by pending contradiction, final-room completion, restart during both phases and refresh checkpoint selection. Verify entry animation never enters recordings or advances tick zero.

### U09.5, U04–U07, U10.1 Paint state and footprints (R40)

Add U09.5 as a pure paint-path resolver, implemented in puzzles.ts or a focused paint module. Extend types.ts with readonly per-avatar paint state containing integer percentage, residual traveled distance and alternating-foot parity. Footprint marks contain stable owner ID, position, tangent orientation and side. Snapshot state uses immutable shared mark prefixes plus staged appended marks. Include state in history reads, branch replacement, frozen failure views and restart cleanup.

For each successful resolved path, split the geometric segment at positive patch-overlap entry/exit fractions. Patch contact uses the avatar footprint and strict overlap. Touching an edge alone does not refill. Inside paint set percentage to 100 and distance remainder to zero. Outside, accumulate deterministic traveled length, emitting a mark at each 64-world-unit threshold and subtracting one percentage point. Interpolate each mark at its distance along the resolved segment. Compute segment lengths in fixed-point subunits with deterministic nearest-integer square root. Carry the residual across ticks. Handle multiple threshold crossings and re-entry in one path in traveled order. A stationary avatar inside paint refills and remains at 100.

Process avatars by stable ID for mark ordering. Remove paint state for retired versions and initialize births empty before boundary contact evaluation. For rewind landings restore historical owners, add the new live version empty, then refill any avatar overlapping paint. Entry/machine animation corridors remain paint-free. Marks survive owner retirement. Empty prehistory and new attempts have no marks. Stage paint with item/door state in the same session commit. A failed step publishes the prior committed paint state, preventing partial marks or ownership changes.

Planned checks cover the hundredth print reducing 1 to 0, no hundred-and-first print, waits, clipped distance, diagonal distance, re-entry refill, multiple patch crossings, multiple avatars, birth/retirement, positive/negative rewind, branch replacement and frozen failures. Compare identical runs for deterministic state. Verify paint never contributes to solidity, plate occupancy or interaction selection.

### U10.2, U01.1, U11.1 Responsive touch presentation (R38, R40)

Update index.html and styles.css with the joystick region and labeled Interact/Restart buttons. Use pointer media capability to offer controls on touch-capable devices while preserving keyboard support. Keep at least 48 CSS pixels per button and safe-area spacing. Reflow the sidebar below the full-room canvas in portrait. Size the canvas from available space above controls, preserve aspect ratio and account for device pixel ratio. Controls and HUD must not obscure the room. Recompute projection and pointer coordinates after resize/orientation changes without resetting session state.

Project paint below avatars and above the floor while keeping objects readable. Distinguish the patch visually from footprints and preserve live outlines and failure highlights. Add the currently supported keyboard and touch instructions. Planned checks cover small portrait/landscape layouts, safe areas, readable machine duration, simultaneous touch operation, paint rendering after rewind and repository-relative assets.

### Verification traceability and handoff

| Component checks | Units | System checks |
|---|---|---|
| I18 | U02.1–U02.3, U03.1, U04.2, U06.1–U06.2, U08.1–U08.4 | S20 |
| I19 | U01.1–U01.2, U02.3, U10.2, U11.1 | S21 |
| I20 | U01.1–U01.2, U03.1/U03.4, U04.1–U04.4, U10.1–U10.2, U12.1 | S22 |
| I21 | U03.1/U03.4, U04–U07, U09.5, U10.1–U10.2 | S23 |
| I22 | U03.4, U10.2, U11.1–U11.2, U12.1 | S21–S24 |

When coding is initiated, update numeric/command contracts and geometry first, then input, transitions, paint, responsive controls and authored routes. Complete the implementation report before waiting for the human's testing goal. During that goal run unit checks, then component checks, then system checks, fixing defects and repeating affected earlier checks as required by AGENTS.md. Record actual outcomes in the corresponding testing reports.

Build and test the checkpoint and display changes independently of inventory. Add the schema, pure interaction rules, and snapshot/replay changes next. Integrate those rules in the session and host before authoring the expanded rooms. Update existing tests that rely on the removed destination display or a hard-coded production length. Preserve existing fixture assertions for the physical rewind destination and first-playable teaching sequence. Use the accepted campaign as one exact route run and one Chromium keyboard run beneath the repository prefix.

## Post Third Playtest implementation units

The Post Fourth Playtest units supersede the empty-hands activation rule and the R48 object transfer units below.

These units implement [ComponentDesign section 11](ComponentDesign.md#11-post-third-playtest-component-contracts).

### U03.2, U04.4, U12.1, U01.1 and U10.2 Campaign grid (R43, R45)

In levels.ts derive display number as pack index plus one. In the session, derive normal availability from whether the index is zero or the clear set contains the room or its immediate predecessor. Selection requires a room in the validated pack and either normal availability or playtest access. Expose the normal lock state independently from click eligibility. Check eligibility before mutating the attempt. An accepted selection resets the attempt and invalidates old animation acknowledgments, even when the selected ID is already active. At the successful exit commit add that room ID once to the clear set. Keep restart, selection and walk-off checkpoint writes separate from clear writes.

In checkpoints.ts store active ID and cleared IDs together under a new versioned path-scoped key. Migrate the earlier version as an active ID with an empty known clear set. Validate known IDs, deduplicate clears and reject damaged records safely. If normal mode cannot resume the stored active ID, resume the first room. In playtest mode resume any known active ID. Storage exceptions leave session progress available in memory.

In host.ts and the DOM, open and close the Levels grid independently from the session mode. Pause the step loop and transition elapsed clock while the grid is open. Cancel touch capture and discard queued commands. On close restore focus, discard menu keystrokes and rebase the step clock. On selection call the session selector and render the new entry immediately. Render native tile buttons with text for lock and completion states. Disable locked tiles in normal mode. In playtest access all tile buttons work and their normal states remain visible.

Planned checks include disjoint clear sets, successor-only unlocks, level numbers after content expansion, selecting the current room, unknown IDs, stale animation completion, migrations, failed writes and modal keyboard/touch cleanup. Trace I23 and S26.

### U08.1, U09.1, U09.4, U07.3 and U10.1 Avatar machine reach (R44)

Compute the intersection of the committed avatar footprint with the visible machine rectangle in internal integer coordinates. Clamp width and height at zero and use exact integer arithmetic for the products. The predicate passes when twice the intersection area is at least the footprint area. Read the same predicate from interactions.ts and puzzles.ts for the empty-handed action, held-cell restriction, and scripted terminal pose. Audit all machine containment call sites. Preserve authored center clearance validation, full pose landing checks against solids and avatar collisions, and exit/failure precedence. Never move the avatar to a booth center to satisfy the new threshold. The ready glow and cue derive from the action chosen for the displayed live pose.

Planned checks include just below and exactly half, corner overlap, edge tangency, held cell, exact landing and terminal replay, and blocked destinations. Trace I24 and S27.

### U04.3, U01.1 and U10.2 Rewind pulse (R46)

In session.ts increment a rewind sequence only after a successful branch commit. Pair it with attempt identity in the session view. In host.ts restart a room-only pulse when observing a new pair and clear it when the attempt changes. Drive pulse elapsed time from visible host time and pause it under the Levels modal. In presentation.ts draw a clipped tint over the room viewport with opacity equal to peak opacity times the square of the sine of π times clamped progress. Use 300 ms, peak opacity 0.18, and peak 0.08 for reduced motion. Draw the HUD independently. The pulse has no transition acknowledgment and never gates input.

Planned checks include zero at both endpoints, midpoint peak, two distinct rewinds to the same tick, reduced motion, hidden time, failed rewind and stale signal after replacement. Trace I24 and S27.

### U03.1, U03.4, U08.1, U09.5 and U10.2 Room content and wall gaps (R42, R47, R49)

Author paint, wall bay and bridge approach changes by room ID. Keep Power Up paint and place patches on intended traversable routes in Return Route and Bridge Relay. Keep paint rectangles clear of machine boxes and doorway corridors. Validate all revised machine centers against authored blockers and use current replay route fixtures for the changed approaches. Verify a safe route out of the bridge bay after the span collapses. Keep legacy fixtures representing their respective baselines.

Derive each aperture's tangential interval from its authored edge doorway rectangle. For each of the four edges, subtract its sorted aperture intervals from the wall span and render each remaining segment with the same wall depth and trim breaks. Use the same geometry for outer edge and inner trim so neither crosses a gap. Omit entry/exit trigger art. Keep bounds collision and animation math separate from the wall art. Check all edge orientations, full opening width, corner treatment, walk-off projection, and the Timed Delivery gate. Trace I25, S25 and S29.

### U03.1, U04.2–U04.4, U05.1–U05.2, U06.1–U06.2, U07.2–U07.3, U09.4 and U10.1 Object transfer (R48)

Extend levels.ts and coordinates.ts with an optional booth region, accepted cell type, output tray position and positive offset ticks. Set the teaching room offset to 180 ticks at 60 Hz. Validate distinct IDs, safe fixed-point positions, compatible authored item type, and a legal full item footprint at the tray. Author a room with a required item gate and verify a route that uses the transfer and reaches the avatar machine within the retrieval window.

Extend the cell location union with in transit. Keep the original definition and item ID. Make transit unavailable to pickup, socket checks, and ordinary ground rendering. Store an attempt-level immutable transfer record with booth ID, sender ID, item ID, send tick, arrival tick and output position. A record consumes the sole send and starts pending retrieval. Store whether arrival has applied in the room snapshot. Include the flag in snapshots, rewind staging and failure views.

In interactions.ts add a send choice for an in-reach compatible held cell at a ready object booth. Keep avatar booth and socket regions disjoint from object booth reach. Use the single shared action selection path for prompts and execution. In session.ts validate that arrival is at or after tick zero, that the sender already held the cell at the start of the arrival boundary and throughout the carry interval, and that the tray was then clear. Check through the proposed send boundary. Commit the transit state, budget and action receipt together. Rejected sends preserve the held cell and report why. Compute rewind eligibility from the actual action boundary and reject a pending retrieval that would land after arrival before sealing a track.

When the first eligible avatar rewind commits, arm the retained record and seal the sender's path and send receipt. Apply the delivery during landing validation if the destination equals arrival. Otherwise schedule it on the arrival boundary. In simulation.ts resolve replay ownership and placement from staged boundary state before the live action and puzzle reconciliation. Require the cell to be carried by the recorded sender, require a clear tray using the staged item and geometry state, and move it to ground under the same ID. Treat a failed check as a timeline contradiction with cell or tray attribution. Validate receipt ID, pose, and send tick during playback. A receipt requires no held cell because the verified earlier arrival already moved it. Future rewinds before arrival replay the event. Restoring at or after an already committed arrival uses the historical item state with no second application. Restart and room selection erase the attempt record.

Planned checks include schema and scaling errors, incompatible and empty hands, carry interval boundaries, unavailable tray, atomic rejection, exact tick-zero and positive arrivals, successful retrieval from an earlier or exact landing, late rewind, arrival failure and freeze, single item identity, replay receipt, repeat rewind and restart. Trace I26 and S28.

## Post Fourth Playtest implementation units

These units implement [ComponentDesign section 12](ComponentDesign.md#12-post-fourth-playtest-component-contracts).

### U01.1–U01.2, U02.3, U10.2 and U11.1 Mobile input and static delivery (R50)

Start with the known Google Pixel and Chrome target. Distinguish missing startup assets, an obscured control, rejected pointer capture, a dropped input edge and a host that accepted the edge without stepping. Inspect the actual delivered page and asset requests, layout metrics and hit target, pointer lifecycle, and first movement command in that order. Compare the existing local build and repository prefix to separate deployment and client issues. In touch.ts track one owning pointer per control, map a joystick gesture to a direction, and send independent one-shot action and restart edges. Handle capture loss and capture failure without leaving stale ownership. In host.ts release touch ownership on Levels, focus or visibility loss, and viewport orientation changes. Rebase pending host input with the fixed-step clock. Preserve keyboard aliases and simultaneous pointer use.

Plan checks for joystick dead zone and all sectors, ownership over multiple pointers, single edge per press, duplicate release, pointer cancellation and capture failure, modal/visibility/orientation cleanup, source independence, portrait/landscape hit targets, and repository-prefix paths. Trace I27 and S30.

### U04.1, U04.4 and U10.2 Signed HUD clock (R51)

In session.ts project the display tick from authoritative attempt state. Select zero while entering, the committed room tick during play, the failure boundary tick on failure, and the success tick during walk-off and completion. For an in-interval fall use the interval start boundary. Avoid deriving the display from the failure animation, replay age, wall time, or rewind destination preview. In presentation.ts use a pure formatter for signed room ticks. Divide by TICK_RATE. Round nonnegative ticks down and negative magnitudes up, split into minutes and seconds, and pad both to at least two digits. Place the digital value in the top DOM HUD with an accessible clock label. Do not announce every update as a live region.

Plan checks for ticks -3601, -3600, -60, -59, -1, 0, 59, 60 and 3600, large minute values, transition/failure holds, phase resets and rewinds from both positive and negative time. Trace I28 and S31.

### U03.1–U03.4 and U11.1 Production room authoring (R52)

Replace the split production literals in rooms.ts and expansion-rooms.ts with typed source definitions grouped one per room and a central ordered registry. Extract common tile, point, rectangle, movement and edge-door helpers and apply common defaults in one place. Keep exceptional settings visible on their rooms. Use tile coordinates in author helpers and convert them to existing world units before pack validation. For timings use labeled seconds or ticks at the asset boundary. Keep rooms.ts as the production import facade for host and route consumers where useful. Keep pinned historical fixtures independent of the production sources.

In levels.ts and coordinates.ts validate and scale each assembled asset using the existing path. Report missing/duplicate IDs, invalid coordinates, unsafe scaling and missing plate or portal references with room and field information. Author documentation explains editing a room in tile units, copying a small room with a new ID, placing it in order, and launching it through Levels. Preserve the stable room IDs and avoid copying a room ID into both the object and registry key when the registry can derive it.

Plan checks for default expansion, custom overrides, order and stable numbers, missing/duplicate references, one-time scaling, readable validation messages, and a test-only room flowing through the authoring entry point. Trace I29 and S32.

### U03.1/U03.4, U04–U08, U09.6 and U10.1–U10.2 Pit lanes and platforms (R53, R54)

Add optional pit rectangles and deck definitions with stable IDs, pit link, rectangular footprint, axis-aligned start and end anchors, speed in world units per tick, and optional plate ID. Scale through coordinates.ts. Reject nonpositive speeds, out-of-bounds or overlapping lanes, blocked carry envelopes, invalid plate links, and unsafe authored floor anchors or item points. The deck must offer room to stand and be boardable from safe floor at both stops. Use a plate that controls the deck without requiring a linked door. Existing door-linked definitions keep their previous behavior.

Initialize platform progress at the first stop with initial direction toward the second. Integrate from the committed state and split motion at a stop. Clamp at that stop and start the following tick in the reverse direction if enabled. A disabled tick preserves progress and direction. Negative ticks preserve initial platform geometry. Plate evaluation after boundary motion supplies the following interval's enable state. Store progress, direction and per-avatar ride contacts in immutable snapshots. Initial, negative and restored snapshots each supply the correct seeds.

In geometry.ts derive support windows along a piecewise trajectory using exact fixed-point/rational comparisons. Outside pit interiors a foot point is on floor. Within a pit the point must lie on the moving deck or a 32-world-unit-or-smaller strip joining facing parallel shore/deck edges over their shared span. Tangency to a pit edge is safe. Track the earliest unsupported interval even if the avatar ends the tick on floor. Enter an actual deck footprint to attach. Add platform displacement only over attached segments and release it when leaving the deck. Apply walking relative to the deck while attached. Resolve movement segment endpoints in the existing fixed-point units and use rational comparisons for support, walls and avatar pairs. Sample the corresponding platform and avatars at a fall. Emit an attributed live pit failure or replay contradiction before action or success at an equal boundary. Paint and plates use the resolved world path and poses.

In replay.ts retain resolved world segments plus rider platform ID and carry contribution over attached segments. During replay validate that the platform supplies those segments and that the path stays supported. Preserve recordings through branch replacement. In simulation.ts and session.ts validate safe restored landings and births before commit. In presentation.ts draw pits, deck positions, control links and a readable failure highlight from staged impact state or committed state as appropriate.

Author two rooms after the single-replay lesson. For the first, require a full crossing on a running deck. In the second, put the sole enabling plate off the travel route and tune deck journey, rewind duration, and plate hold time so a recorded avatar keeps the deck running while the live avatar crosses. Plan a route proof for both, including exact stop, below/at/above tolerance, diagonal fall, idle carry, embark/disembark, platform freeze/resume, passage and pair collision, rewind while moving, invalid replay and restart. Trace I30 and S33.

### U04.2–U04.4, U05.1–U05.2, U06.1–U06.3, U07.2–U07.3 and U09.4 Carried item rewind (R55)

Retain authored IDs for initial instances. A new carried version uses an attempt-local ID derived from the incoming avatar ID in a namespace that cannot collide with authored IDs. Keep type and source instance lineage available by ID to interactions, sockets and the renderer. Snapshot authoritative current locations separately from lineage, and validate ownership against all current instances and the restored roster. Keep normal checks for a single payload per avatar and installed item per socket. An instance absent from the restored snapshot cannot be picked up or targeted before its birth.

In interactions.ts return rewind at the existing half-overlap threshold even if the actor has a held instance. Select the outgoing payload from the post-replay, pre-rewind staged inventory. In session.ts prepare the incoming version and birth attachment, seal the outgoing terminal with its departing payload ID or explicit empty inventory, and reconstruct historical instance state and roster. Merge the incoming birth inventory with the destination scene, then validate landing. Commit only after all checks pass. Rejected commands or failed landings cannot allocate committed IDs, advance the rewind signal, mutate history, or alter the last valid inventory of any avatar.

Store the incoming birth inventory in the avatar's track metadata, including when it later becomes a sealed replay. When replaying an earlier boundary, birth it once with its track. A restored snapshot at or after birth already contains the result of events committed through that boundary. Use reconstruction metadata to distinguish a committed birth from one due on the landing boundary, so a previously moved or retired instance is never recreated. After validating the terminal pose and exact held ID or empty state, retire the recorded avatar and departing instance in one boundary transaction. Keep the independently born version under its own ID. Preserve replay event ordering around simultaneous terminal and birth events.

Plan checks for destination before acquisition, while historically carried, and after installation. Test multiple rewinds including before/at/after a previous birth, separate versions used in sockets or portals, wrong-version or missing terminal inventory, simultaneous births and terminals, failed landing atomicity, and no version residue on restart or room selection. Trace I31 and S34.

### U03.1/U03.4, U05.1–U05.2, U06.1–U06.2, U07.2, U09.4 and U10.1 Object portal pair (R56)

Replace the production object booth fields with optional directed pairs containing a stable ID, input rectangle, accepted item type and marked output point. Validate in-bounds full item footprint, safe fixed floor, compatible authored item and no ambiguous interaction overlap with a machine, socket, another input or auto pickup at the input. Keep outputs clear of other puzzle controls and entry/exit corridors.

In interactions.ts prioritize machine first, then an in-reach portal for a compatible held instance, then ordinary item choices. An empty-handed avatar at the input sees what to bring. Reuse placement checks for occupancy by ground items at the output. A valid portal action changes only the exact carried instance to ground at the pair's output point. Keep the item with the sender on a rejected live action. Replay applies the recorded action using the recorded portal ID, instance ID and contact pose against staged state. Preserve deterministic ordering when simultaneous actions target an output. A rejected recorded action identifies the portal or blocking item. Placement uses normal snapshot and branch replacement behavior.

Remove production dependencies on object-transfer.ts and its legacy pending/armed history, one-shot budget, transfer receipts, late rewind prompt and in-transit instance location. Keep historical verification reports. Keep the Object Time Machine room ID, but reauthor as a portal teaching room whose input and output sit on opposite sides of a barrier. Provide a separate legal avatar route and a socket beyond the barrier. Check that neither diagonals nor carrying an item through the avatar machine bypasses the portal gate.

Plan checks for incorrect type, no item, input reach, exact instance identity, output conflict, reusable delivery, rewind before/after the action, correct attribution on incompatible replay, ordinary restart, and obsolete transfer behavior absent from the production pack. Trace I32 and S35.

### Implementation and verification handoff

When coding is authorized, implement authoring and shared content contracts before reauthoring rooms. Add platform support and item or portal event rules with their snapshot and replay wiring before tuning intended routes. Integrate the clock and mobile fixes with the runtime. Record any unresolved physical reproduction during verification. When testing is separately authorized, run unit, component, and system checks in that order and record the results in their respective reports.

## Reciprocal door teamwork implementation units (R61–R62)

Status is automated verification passed, with results recorded in UnitTesting.md. Derived from [Component design section 13](ComponentDesign.md#13-reciprocal-door-component-contracts-r61r62).

### U03 content types, loader and scaling (R61, I33, S36)

In types.ts and levels.ts add a DoorTrigger definition with id, rect and doorId, an optional RoomAsset.doorTriggers input and normalized readonly RoomDefinition.doorTriggers. Preserve authoring helpers for existing doors. In coordinates.ts scale each trigger rectangle through the same region helper used for plates.

Validate unique IDs in the room namespace, known door targets, one trigger per target, initialOpen true, at least one linked plate and no socket or relay for that target. Enforce the component rectangle rules, including step-size sampling. Permit trigger overlap with the linked control plate and passable doorway. Report room ID and the specific doorTriggers field.

Planned checks cover omission, valid minimal trigger, bad IDs and target, incompatible controllers, false initialOpen, missing plate, duplicate target, zero/nonfinite/out-of-bounds geometry, blocked regions, small dimensions, permitted doorway/plate overlap, and exactly-once scaling.

### U09 puzzle resolution and U07 boundary ordering (R61, I33, S36)

Add optional readonly activatedDoorTriggerIds to RoomSnapshot. emptySnapshot supplies an empty collection for authored trigger rooms. Treat an absent set as empty on read. In puzzles.ts use a pure trigger occupancy calculation in resolvePuzzleBoundary and in the landing occupancy reconciliation path. Union prior activation with full-footprint interior overlaps from the resulting roster and emit deterministic sorted IDs.

In reconcileDoors, for a triggered target compute commandedOpen as trigger not activated OR any linked plate held. Apply the existing effective open/deferred calculation to that command. Evaluate the trigger set and plate occupancy together to avoid a one-boundary close when both are contacted. Tangency without interior footprint overlap does not activate a trigger. Repeated occupancy is idempotent and leaving it preserves activation.

In simulation.ts keep movement and conflicts based on start-boundary solids. Reconcile resulting control occupancy only after the existing item, birth and retirement stages. ValidateLanding uses restored solids for placement before occupancy reconciliation, preserving the existing landing contract. Trigger activation and all resulting door changes remain staged until session commit.

Planned checks cover initial open, live and replay activation, footprint edge/tangency, repeated/continuous occupancy, plate before/during/after triggering, multiple plates with OR behavior, blocked live versus blocked replay, effective closure after the last occupant clears, simultaneous avatars and doorway occupancy. Include a replay birth on a trigger, a retiring replay whose final pose touches a trigger, and negative-time occupancy. A retired avatar is excluded from that boundary's control roster, matching existing plates.

### U04–U06 history and replay lifecycle (R61, I34, S36)

Preserve activatedDoorTriggerIds through immutable history snapshots, branch staging, rewind sealing and destination restoration. Recompute destination control occupancy with the incoming live avatar and scheduled replay roster. The incoming avatar may set the latch by overlapping a trigger on landing. Preserve restored activation even if nobody remains on the trigger. A prehistory fallback begins unactivated before destination occupancy is reconciled.

Planned checks rewind before activation, at activation and after activation, then choose a branch that avoids the trigger or activates it at another time. Check negative ticks, a landing that activates the trigger while the target door is occupied, missing optional snapshot state, and an invalid landing with no committed latch/history/rewind-signal change. Restart and room selection must clear trigger state. Sealed paths and terminal timing remain exact.

### U10 presentation and U03 room modules (R61–R62, I35, S37)

In presentation.ts draw the authored trigger rectangle, target connection, latched state and middle door's effective state. Reuse scene geometry and current door/failure state. Keep the control marker distinct from an interactable plate. Readable hints in After You identify the help-back step. Hold That Thought points attention toward the replay clearing the middle doorway.

Create rooms/afterYou.ts with afterYou.md, then rooms/holdThatThought.ts with holdThatThought.md and register them adjacently in that order. Each brief records the discovery, essential sightlines and playtest question. Tune the fixed rewind and recording pauses to allow the live avatar to return from the machine, pass A, hold B and pass C.

Plan route fixtures proving the solo first trip never activates B's trigger, B is triggered before the replay would enter it after rewind, omission of help breaks the replay, and the intended reciprocal route completes. Check diagonal shortcuts, machine returns, self-collisions, repeated rewinds and ordinary exit semantics. For Hold That Thought include immediate run-through failure, successful waiting, and safety after the replay has entered B. Test authoring validation, HUD and static module paths through the ordinary entry points.

### Handoff

Implementation covers R61–R62 and the selected two rooms. The numbered Post Fifth Playtest backlog R57–R60 requires separate design work. When implementation is authorized, implement the trigger state contract before tuning room geometry and record any necessary design adjustment. When verification is authorized separately, run unit, component and system checks in order and record results in UnitTesting.md, ComponentTesting.md and SystemTesting.md. Human playtests then assess cooperation and faster repetition.

## Room editor implementation units (R63–R66)

### U13.1 Draft operations and object catalog (R63–R64, I36, S38)

Use typed edits that take an unscaled asset and replace only the affected room values. Identify an object by its collection and stable ID, or by the field name for singleton objects. Generate IDs unique within the room, including reserved perimeter IDs. Offer links by compatible target ID. When an object is removed, preserve outstanding references so the author can see and repair them. Guard required records against deletion.

Test template validation, copy isolation, ID allocation, two objects at the same location, stable selection through edits, and deleting a linked object. Check that edits to one geometry field preserve optional room data such as trigger connector settings and one-way cargo restrictions.

### U13.2 Geometry and inspector input (R63–R64, I36, S38)

Convert pointer coordinates through the current fitted map transform, accounting for any offset and canvas scaling. Snap pointer displacement or new endpoints to 64 authored units (one quarter of a tile). Keep the unsnapped starting position as the reference for moving existing objects. Normalize rectangles drawn in either direction. Capture the pointer during a gesture, draw the candidate on movement, commit on release, and restore the pre-gesture draft on cancellation. Disallow degenerate rectangles.

Convert inspector tile values at 256 units per tile and accept only finite coordinates expressible in integer authored units. Reject empty or partial numbers without coercing them to zero. Preserve parsed settings in their declared units, including rewind seconds and shutter ticks. Link edits update the same draft used by pointer input. Verify field parsing, map conversion, snapping with fractional starting geometry, reverse drag, cancellation, edge anchoring on all four normals, machine landing offsets, and platform and portal endpoint behavior.

### U13.3 Draft validation and playtest lifecycle (R64–R65, I36–I37, S38–S39)

Wrap the draft in a single-room asset keyed by its room ID. Invoke `loadLevelPack` and expose diagnostics for the active candidate. A Play action revalidates a committed snapshot before calling `createSession`. Mount one host at a time. Use its disposer on return before showing and focusing the editor. The play session has its own keyboard state and receives no checkpoint storage port. The editor page exposes a return control during play, including after a failure or win.

Check successful launch, blocked launch on semantic errors or unfinished edits, single mount/dispose across repeated playtests, and retention of the draft and selection. Check that reopening Play starts a fresh attempt.

### U13.4 JSON file codec and replacement (R66, I38, S40)

Serialize the current authored asset into the versioned envelope defined in the component design. Parse JSON as unknown and check the envelope, supported version, required fields, collection and property types, and finite integer geometry before exposing it to the editor. Keep domain checks such as link validity and collision clearance in the game validator. Treat imported names as text. Retain the current draft until parsing, structure checks, and any pending discard confirmation succeed. Track dirty state against the last opened or exported snapshot. On export, resolve or discard pending field text explicitly so the file reflects the committed draft.

Test exact round-trips across optional object kinds and fractional tile positions, preservation of explicit edge openings, invalid JSON, wrong format or version, malformed geometry, invalid links, and cancelled replacement. Verify that the serializer omits campaign progress and runtime-generated state.

### Handoff

R63–R66 are ready for implementation. After implementation, verify the planned unit checks, I36–I38, and S38–S40 in order when verification is authorized.

## Room editor follow-up units (R67–R70)

### U13.5 Map tool controls (R67, I39, S41)

Define the shared toolbar order and labels in the tool catalog. Project the active tool into the dropdown value and the buttons' pressed states. Route both controls through the same tool change operation. Reset to Select and move after a completed placement or successful draft replacement. Verify parity, keyboard focus, full dropdown coverage, and cancellation of an in-progress gesture when a different tool is chosen.

### U13.6 Closing-door draft placement and validation (R68, I40, S42)

Keep the first rectangle as a transient doorway candidate. For the second rectangle reuse the snapped geometry operation, then create both linked records in one pure draft edit and select the resulting door. Escape or cancellation before completion makes no history entry. Validate plate-free triggers in C03 and reuse C09's latch and door resolution. Verify unique IDs, correct wiring, initially open state, occupancy deferral, latch persistence, optional plate reopening, rejection of conflicting controls, and import and export through the existing record shapes.

### U13.7 Edit history (R69, I41, S43)

Track up to 20 effective commits with before and after selection. Group inspector edits by focus session. Ignore no-op and cancelled edits. Undo restores the previous snapshot and makes it redoable. Redo restores the later snapshot. A new commit drops the redo branch. A restoration redraws and validates the snapshot without creating a history entry. Verify three or more mixed steps, history capacity, focus grouping, dirty state when undo returns to the exported snapshot, and reset only after a replacement succeeds.

### U13.8 Copy, paste, and shortcut routing (R70, I41, S43)

Capture an immutable authored object or a closing-door pair. Generate fresh IDs from the current draft and reserve IDs still referenced by controls. Try signed quarter-tile offsets in down-right, down-left, up-right, up-left order. Shift rectangle edges, point positions, and absolute endpoints by the same offset. Retain platform displacement and rewire only the paired trigger to its duplicated door. Reject a placement if none of the offsets keep all copied geometry in bounds. Treat a successful paste as one commit. Verify geometry and links, repeated ID allocation, clipboard independence from later source edits, singleton guards, failed placement, and native text shortcuts during inspector focus.

### Handoff

R67–R70 are designed and ready for the coding phase. After implementation, verify the unit checks, I39–I41, and S41–S43 in order when verification is authorized.
