# Snapback component design

This design assigns ownership, interfaces, and integration checks for the requirements and system scenarios. Section 13 defines the R61–R62 design target and S36–S37. R57–R60 remain a separate backlog. Section 12 defines the Post Fourth Playtest contracts. [Requirements](Requirements.md) · [System design](SystemDesign.md)

R36–R41 are implemented. Automated component results are recorded in ComponentTesting.md. Section 10 extends movement to eight directions while carrying forward timeline failure on direct avatar collisions, control during pre-entry time, and door transitions at tick boundaries.

## 1. Component map

Component IDs are traceability references. Named operations in this document describe behavior and can become functions, modules, or engine adapters in the unit design.

| ID | Component | Owns | Direct collaborators |
|---|---|---|---|
| C01 | Runtime and fixed-step driver | Host lifecycle, elapsed-time accumulator, callback ordering | C02, C04, C10 |
| C02 | Keyboard input | Held direction keys, press order, pending action and restart edges | Host keyboard events |
| C03 | Level content and progression | Validated room definitions, immutable geometry, level order | C04, C07, C08, C09, C10 consume its definitions |
| C04 | Session controller | Game mode, current tick and room state, live avatar, commit authority | C03, C05, C06, C07 |
| C05 | Room history | Restorable puzzle state on the current branch | C04 supplies committed snapshots |
| C06 | Avatar recordings and replay | Current live track, sealed tracks, replay schedules | C04 supplies committed motion and activation |
| C07 | Room simulation | Candidate step and boundary results for a supplied state | C08, C09 |
| C08 | Movement and collision | Geometry queries, legal live motion, first contact and obstruction calculations | Consumes room geometry and time-parameterized paths |
| C09 | Puzzle objects and interactions | Plate, door, machine, and exit rules | Consumes room definitions and collision queries from C08 |
| C10 | Presentation | Rendered room, controls and status, rewind preview, frozen failure display | Consumes read-only session views from C04 |
| C11 | Static build and assets | Complete browser artifact and repository-relative resource paths | Packages C01, C03, C10 and their dependencies |
| C12 | Room checkpoint storage | Versioned browser record of the active room ID | C01 supplies the validated campaign and successful room changes |
| C13 | Room editor | Draft state, object palette, map manipulation, inspector, and JSON exchange | C03, C01, C04, C10, C11 |

The runtime supplies commands to the session, which calls the simulation with the room state and replay instructions. The simulation returns a result. The session then commits room state and history, completes the room, rewinds, or freezes. Presentation reads the result through a session view. History and replay are independent stores so replacing future room states does not erase past avatars.

## 2. Shared contracts

| Contract | Semantics |
|---|---|
| Room tick and interval | The room clock is a signed integer, with zero at the original room entry. A step advances from b to b + 1. Motion and contact inside a step use a fraction from 0 to 1 of that interval. Wall time drives scheduling and never supplies replay timestamps. |
| Room and avatar IDs | Room object IDs are stable within a definition. Each avatar life gets a stable, room-local ID that survives rewinds. Restart begins a fresh attempt with a fresh ID sequence. |
| Room definition | Immutable bounds and walls, initial object state, entry pose, exit region, machine region and duration, plate and door definitions, and movement configuration. All positions use the same room coordinate system and footprint. |
| Player command | One cardinal direction or idle for the next step, plus a fresh action edge when present. Restart is a separate priority command handled even when no simulation step is due. Commands target the live avatar. |
| Room snapshot | Tick and all mutable puzzle data required to continue from that boundary, including each door's effective state and deferred closure where applicable. Snapshots exclude avatar tracks, input, renderer state, and terminal mode. |
| Recorded track | Avatar ID, start tick and pose, resolved motion for each interval, successful recordable action events, and terminal activation tick when sealed. Motion contains enough timing to recover the original pose within an interval, including a stop before the interval ends. A stationary interval is valid. |
| Proposed step | Resolved live motion, next boundary state and avatar roster, replay arrivals and retirements, and any legal live exit or activation. This result is staged until C04 commits it. |
| Timeline break | Tick or interval and fraction, affected avatar ID and role, blocker kind and ID, and the room and avatar poses at first contact. Identify the affected replay when one is involved. A rewind landing can also put the live avatar inside a restored closed door with no replay present. In that case identify the live avatar and the door. |
| Session view | Immutable room definition reference, effective puzzle state, room time, mode, and avatar IDs, roles, and poses. Include the machine duration and preview tick while playing, and the conflict scene while frozen. C10 formats this data for display. A change of room, rewind, failure, or restart invalidates interpolation from the previous view. |
| Diagnostic | Invalid level data identifies the room, object or field, and reason. Invalid history or track data identifies the room, tick, and affected store or version. C04 stops advancing the affected attempt and C10 presents a diagnostic. Timeline-break feedback is reserved for conflicts produced by valid game data. |

Use one geometry convention across motion, rewind landing, replay arrival, and display. Avatars use a fixed axis-aligned footprint. For avatar pairs, use a slightly inset collision rectangle. Edge-only contact between these inner rectangles is safe. Positive interior overlap breaks the timeline. Tune the inset in playtests and apply it consistently to pairs at movement, birth, and landing. A solid wall or closed door blocks motion that would enter its interior. A recorded avatar can stand flush against a wall and replay a previously clipped move successfully if its recorded motion remains possible.

## 3. Component specifications

### C01 Runtime and fixed-step driver

- Translate desktop browser load, animation-frame, keyboard, and focus events into input collection and elapsed time. Execute due steps at a fixed rate supplied by configuration. Render the resulting session view on the host frame.
- During ordinary catch-up, consume ordered input events at the first step boundary at or after their host timestamp. A press near the end of a long frame cannot change movement in earlier steps of that frame. Restart still has immediate priority. On a discontinuity, rebase host time to the new session boundary and synchronize held keys through C02.
- Drain restart before any due simulation steps. After restart, clear accumulated time and pending commands so the new room begins at tick zero. After a rewind or room change, discard the rest of the current catch-up batch, reset the time accumulator, and invalidate interpolation so the new state is shown before another step.
- While frozen or after game completion, keep polling input and rendering without advancing the room clock. On focus loss, clear held keys and pending edges and discard elapsed inactive time. On resume, continue from the existing room tick.
- **Unit design candidates** include the frame scheduler, host adapter, and transition handling. Use a fake elapsed-time source to exercise multiple steps in a frame, focus loss, and a restart with no step due.

### C02 Keyboard input

- Map arrow keys to cardinal movement. The most recently pressed direction that is still held wins. Releasing that key falls back to the next most recent held direction. Ignore native repeat events when updating key order or creating command edges.
- Sample movement per step. Consume the pending action edge once at the next step, including when the action proves ineligible. Across a rewind, retain physically held movement keys and the action key's held state. A second action requires release and press.
- Expose an immediately consumable restart edge. Clear pending commands at restart and room change. Preserve physical key latch information until release so a repeat event cannot generate a command in the new session. On focus loss, clear all key state.
- **Unit design candidates** include held-key ordering, edge capture and consumption, and key synchronization on focus changes. Exercise tied host event arrival in queue order and multiple simulation steps from one frame.

### C03 Level content and progression

- Load level order and immutable room definitions. Resolve object references and convert the configured machine duration into ticks once at load. Author durations that map to positive whole ticks at the chosen simulation rate.
- Validate unique IDs, enclosed and traversable room bounds, usable entry and machine poses, exactly one walk-in machine, one exit, nonoverlapping machine and exit regions, and plate links to existing doors. Report invalid content with the room and affected field before handing it to the session.
- Validate a nonempty ordered level list and resolve its room references before play. Reaching the end of the validated list signals completion. An unresolved reference is a load error. Keep an invalid room out of the playing state.
- Provide the first room and the successor of a successfully completed room. A missing successor on the last room means game completion. Restart asks for the same room's original definition.
- Provide authored content and verification fixtures. The first replay puzzle uses one plate, one door, and one replay. A later puzzle requires two replays. Solvability, teaching order, and crossing margin are checked by playthrough because structure validation alone cannot establish them.
- **Unit design candidates** include parsing and validation, duration normalization, and progression lookup. Keep level assets and scenario fixtures separate from the simulation.

### C04 Session controller

- Construct a fresh attempt at tick zero with the original live avatar at entry. Initialize puzzle state for that avatar, seed its recording and a room snapshot, and expose a playing view.
- Accept a command and collect replay inputs from C06 for the current interval. Pass those and the current room snapshot to C07. When valid, commit the live motion, next avatar roster and puzzle snapshot together. Assign live avatar IDs and own transitions among playing, timeline broken, room complete, and game complete.
- On a timeline break, retain the failure event and its render data and stop simulation. On valid live exit, discard future replay events, including pending births and potential later failures, mark the room complete and load the next room or show game completion. Restart delivered before a pending room advance reloads the room being completed. Restart during play or failure resets the room, avatar tracks, clock, and failure state.
- Own rewind as a single transition following section 4.2. C05 and C06 may construct candidate data, but C04 determines whether and when it becomes visible. Emit a transition indication so C01 and C10 can discard obsolete timing and interpolation.
- **Unit design candidates** include session state transitions, room initialization, ordinary commit, transaction for rewind, restart, and read-only view construction. Exercise failure precedence over exit and activation.

### C05 Room history

- Store boundary snapshots by absolute room tick for the current course of events. Return an exact snapshot for any available destination. When the destination precedes the earliest simulated boundary, return the empty initial room state. An absent snapshot inside the retained range indicates an invalid history.
- Keep the immutable empty layout distinct from the committed tick-zero snapshot. For example, an entry on a plate can open a door at zero. A first trip to a negative tick starts with the empty layout and reconciles occupancy there. On reaching zero, the scheduled entrant presses the plate. Previously simulated negative ticks use their actual branch snapshots.
- On a successful rewind, retain snapshots before the destination, write the reconciled state at the destination, and discard snapshots after it. If the destination extends before the retained range, begin the new prefix there. Later snapshots fill in as play advances.
- Snapshot values are isolated from the mutable simulation and from later history writes. A failed ordinary step does not append one. C04 handles the transition when a rewind itself breaks the timeline.
- Room exit and restart release the attempt's snapshots, tracks, event cursors, and render references. Within an attempt, storage may share identical snapshot values or encode stationary intervals compactly if arbitrary seeks reconstruct the same state and sub-tick motion.
- **Unit design candidates** include exact retrieval, the prehistory fallback, branch replacement, reset, and snapshot isolation. Verify that a later rewind to the same tick sees the replacement and that the earlier prefix remains available.

### C06 Avatar recordings and replay

- Begin a track with the live version's birth tick and pose. Append committed resolved paths in contiguous tick order and associate successful recordable actions with their exact boundaries. Today's plate occupancy follows avatar geometry. The terminal machine event is recorded as an action and replayed as retirement.
- Seal the complete live track when it activates the machine. Preserve every sealed track through later rewinds, including lives born during negative room time. A track is active at a restored boundary t when start ≤ t < activation. It is queued when t < start. At t ≥ activation it has retired.
- Enforce one interval per tick from birth through the interval ending at activation. Each path starts at the preceding committed pose and ends at the next one. Store a clipped move's travel and stationary portions separately in time. Reconstructing a slower straight-line move from the same endpoints can change whether two avatars collide.
- For an ordinary step, provide motion for each active replay, births expected at the next boundary, and terminal events for tracks ending there. Include the final approach and terminal pose in collision checks before retirement. A track born at the next boundary starts moving on the following interval.
- Reconstruct presence and poses by absolute tick when seeking a rewind destination. A repeated seek must produce the same pose, arrival, and retirement schedule for the same tracks. Use immutable sealed track data. Room history edits cannot change it.
- **Unit design candidates** include the live recorder, track validation and sealing, interval sampling and event lookup, and replay roster reconstruction. Cover mid-track seek, stationary motion, negative ticks, exact birth, exact retirement, and two concurrent tracks.

### C07 Room simulation

- Take a boundary snapshot, current avatar roster, a live command, and the replay instructions for the interval. Pass the direction and solid geometry to C08 for live motion. Use C06's paths for recorded versions without altering their poses or speed.
- Evaluate movement paths together, check the next boundary roster, and consult C09 for object transitions and actions using section 4. Return one staged success or one break. Rewind landing uses the same presence, collision, and puzzle reconciliation checks without executing a movement interval.
- Freeze at the earliest contradiction. For failures at the same room time, prefer the earliest failing phase in section 4.1, then sort by affected avatar ID, blocker kind, and blocker ID. For a collision between two recorded avatars, use the lower ID as the affected version. Provide display poses at the break fraction and preserve enough data to render conflicts at births or door closures.
- **Unit design candidates** include step preparation, interval validation, boundary resolution, failure selection, and rewind landing. Use explicit state and commands to exercise equal-input, equal-result behavior independently of rendering and input polling.

### C08 Movement and collision

- Compute the live path for the requested cardinal direction and configured speed. Clip it at the first wall or closed door and hold the clipped pose for any remaining fraction of the step. With zero movement, return a stationary path.
- Sweep required replay paths against the active solid geometry and test synchronized paths of every distinct active avatar pair. Test the whole interval so a pair swapping positions between boundaries still collides. Include stationary avatars in pair checks. For a path that would penetrate a solid, report the fraction at the first impact. A grazing path that never penetrates remains valid. Supply the conflict and its participants without adjusting a replay path.
- Provide footprint queries for spawns, rewind placements, region occupancy, and proposed door closure. Use the same geometry and numeric tolerance conventions for these queries as for motion. Define reproducible ties at shared boundaries in the unit design.
- **Unit design candidates** include footprint intersection and containment, path clipping and sampling, solid sweeps, pair sweeps, and earliest-hit selection. Cover flush walls, edge contact, stationary blockers, crossing paths, and two possible hits with different times.

### C09 Puzzle objects and interactions

- A plate is held at a boundary when at least one avatar's footprint overlaps its interior. Following retirement and arrival processing, derive requested door state from the resulting roster. A door linked to multiple plates remains open while any linked plate is held.
- Apply the resulting door state for the next interval. A held linked plate opens the door. With all plates released, an already-open door stays open while any live or recorded avatar's footprint overlaps the doorway interior. Close it on the first boundary where the doorway is empty and all plates are released. Occupancy alone cannot reopen a closed door. C08 clips live motion at a closed door and reports a timeline break if the door obstructs a required replay path.
- Qualify machine activation using an action edge assigned to the boundary and the live footprint contained in the machine region. Entering or remaining inside the region without an edge has no rewind effect. Replay terminal events require the recorded avatar to have reached its machine pose and to be eligible to retire there.
- Detect live exit occupancy at the boundary by overlap with the exit interior. Report completion only for the live avatar. If new interactive object types are introduced, define their recordable action payload, validity check, and effects at this interface before adding them to levels.
- **Unit design candidates** include plate occupancy, door demand and closure, activation eligibility, terminal-event validation, and exit detection. Exercise one replay holding a plate while the live avatar passes through its linked door.

### C10 Presentation

- Render a top-down room from the definition and current view. Show walls, puzzle objects, exit, and machine with states legible at play scale. Distinguish the live avatar from past versions using shape or outline in addition to color.
- Display the machine's fixed duration and the session's preview tick. C04 uses the same destination calculation for preview and activation. If the committed tick is b and duration is D ticks, the next activation lands at b + 1 − D. During negative time, show time remaining until the original entry at zero. Other replays still appear at their own start ticks.
- Render frozen breaks using the supplied poses and geometry. Highlight both participants from the failure record and keep the restart control visible. For a blocked replay these are the past avatar and its blocker. Render the landing state immediately on rewind, including a break at landing. Rebuild the view on restart or room load and discard effects from the previous attempt.
- **Unit design candidates** include view model formatting, clock and countdown display, avatar styling, failure highlighting, and interpolation invalidation. Exercise preview and failure views with fabricated session states.

## 4. Simulation and transition ordering

### 4.1 Ordinary step

1. Process a pending restart before sampling a movement command. While playing, take the committed roster and puzzle state at b. Use the effective door states at b for the interval.
2. Build the clipped live motion and required replay paths. Check solids and avatar pairs over the interval, including contact at the final poses of every avatar that moved or waited during the interval.
3. At b + 1 validate terminal replay events, then retire their avatars. Add replay births scheduled for that boundary. Test arrivals against surviving avatars, other births, and current solids. An avatar retiring on that boundary has already been checked on its final approach.
4. Update plate occupancy from the resulting roster and resolve door transitions. Evaluate recorded action prerequisites at their specified phase. If any phase produces a contradiction, freeze at the earliest one and skip room completion or live activation.
5. Otherwise commit the boundary state and live motion. Honor live exit or the eligible fresh machine action at that boundary. The level validator keeps the two regions distinct.

### 4.2 Rewind

1. At accepted activation tick A, capture the exact machine pose, stage a sealed copy of the completed track with its terminal event, and compute destination T = A − D. Include that copy when reconstructing past avatars. Publish it with the rest of the successful rewind.
2. Stage the exact puzzle snapshot at T or the empty initial fallback. Build the replay roster using the half-open lifetime rule and create the new live version inside the machine at the saved pose. Validate placement against the restored solids and avatar footprints, then reconcile plate and door state for the next interval.
3. On success, publish T, the new live version and track, all sealed tracks, and the replacement history boundary together. Resume at T with normal control during any negative time. On a placement or reconciliation failure, publish a frozen view at T with the staged conflicting poses. Leave the stores at their last valid commit and discard the staged changes. Restart discards the failed attempt.
4. If the player rewinds again, repeat the same procedure with every sealed track and the newly written branch history. The clock and all replay times stay in the same coordinate system throughout the room.

For example, with a ten-second machine, an activation at second 6 creates a live version at second −4 and queues the original at zero. If that version leaves and returns two seconds later, it activates at −2. The next jump lands at −12. Eight seconds after this landing, at −4, the previous version appears inside the machine and replays its two-second trip until −2. Twelve seconds after landing, at zero, the original enters at the room entry. The new live avatar must clear both recorded routes.

## 5. V-model integration verification

These are planned integration checks. The system scenario IDs point to the requirement mapping in the system design. Unit verification should trace through the component IDs and the relevant integration check.

| ID | Components | System scenarios | Observable pass condition |
|---|---|---|---|
| I01 | C01–C04, C07–C10 | S01, S02 | Load a valid room. Arrow transitions yield one cardinal direction per step. The room shows the avatar, controls, and destination preview. Walking into the machine leaves time running. One press while inside initiates one rewind even if multiple steps are due. |
| I02 | C04–C10 | S02, S04 | Restore a known historical door state, keep the live avatar at its machine pose, and compare every replay path and action to its sealed track. A later rewind reuses the new course of puzzle state and the original immutable tracks. In a fixture with a replay occupying the saved machine pose at the destination, confirm the rewind freezes at that tick and highlights the contact. |
| I03 | C04–C07, C10 | S03, S04 | Use the two early rewinds from section 4.2. Land at −12 and observe the machine arrival eight seconds later and original room entry twelve seconds later. Check retirements at −2 and +6. Check the displayed countdown and uninterrupted live control. In a second run, occupy the machine at the −4 birth and verify immediate failure. |
| I04 | C04, C06–C10 | S05, S06 | Release the last plate while the live avatar occupies the doorway, then repeat with a replay. Both crossings succeed. Check closure after the last occupant clears, and continued opening if a plate is pressed again. Close the door before a replay arrives and verify failure on impact. Change an unrelated door and verify play continues. For avatar pairs, verify a shallow graze succeeds and a direct crossing within one tick freezes the scene with the correct participants, taking priority over exit or activation. |
| I05 | C01, C02, C04–C06, C10 | S07 | Restart while playing and while frozen, including on a frame with no step due. The room returns to the initial layout and tick zero. Earlier replays, pending action edges, stale timing, and failure highlights are cleared. |
| I06 | C03, C04, C07, C09, C10 | S01, S04, S08 | Complete the first plate puzzle using one replay, then complete a later puzzle using two simultaneously active replays. Confirm recorded exit overlap has no effect, live exit advances the order, and the final room completes the game. Use a fixture with a replay on course to hit a closed door one tick after the live exit and verify the win stands. Playtest the first door crossing margin. |
| I07 | C01, C02, C04, C06–C08 | S01, S04, S06 | Feed identical timestamped keys using single-step frames and batched frames during uninterrupted play. Include a move that stops halfway through a tick at a wall. Verify identical committed paths, including the stationary half, and the same first-contact time when another version crosses. |
| I08 | C03–C07, C09, C10 | S02, S03, S07 | Place the original entry on a plate with the machine elsewhere. Check the empty pre-entry door state, the change at zero, and an exact seek into previously played negative time. Inject a missing interior snapshot and verify a diagnostic without a partial branch replacement. |
| I09 | C04, C06–C10 | S05, S06 | Inject a recorded path through a wall and, separately, two conflicting recorded paths. Check the frozen geometry and participant IDs. In a control run, replay a clipped path that rests flush against the wall and verify it succeeds. |

## 6. Unit design handoff

Use C01–C11 as parent identifiers. For each component, specify the smallest independently verifiable units, their signatures and state ownership, algorithms or state transitions, error results, and unit verification cases. Tie each unit to a component and its boundary cases to the applicable I and S scenarios. Keep engine calls in host adapters so the clock, replay, collision, and room rules can be verified with direct state and commands.

The following conventions fill gaps in the system design and should be carried forward as proposed decisions.

- Use shared rectangular footprints. Use the avatar-pair grazing allowance defined in section 2. Wall and door boundaries allow a flush pose. Use footprint overlap for plates and exits and full containment for machine activation.
- Assign the action edge to the next committed boundary. At that boundary, validate final motion before retirement and process births after retirement. Test arrivals against existing solids before plate changes for the next interval.
- Combine linked plates with an any-held rule. Apply the approved intermediate door rule in C09 to every occupant during ordinary steps and rewind reconciliation. During rewind, treat a conflicting landing as an ordinary timeline break at the destination.
- Suspend simulation timing on focus loss. Reset the frame accumulator on discontinuous transitions and require a new action press to activate again.

For the desktop browser build, choose the engine or browser APIs, language, exact tick rate and geometry representation, key bindings for action and restart, and the level asset format at unit design or implementation setup. Establish replay storage and per-tick collision budgets with representative rooms. Keep every recording and reachable snapshot under the current rules, and surface any proposed player-visible limit for review.

The first integration build should use a single plate-and-door room with a route that supports an ordinary rewind, an early rewind, and a second recording. Exercise escape, deliberate failure, and immediate recovery before adding the rest of the level sequence.

## 7. Playtest priorities

Playtest the avatar grazing allowance and the immediate-exit rule in the desktop browser build.

## 8. Post-demo component contracts

| Component | Contract for R25–R29 |
|---|---|
| C01 Runtime | Initialize the host after level and session validation. Load the floor image alongside browser play and draw the plain floor until the texture is available. Keep image loading outside the simulation. |
| C02 Keyboard | Use arrows for all new puzzle interactions through movement. Space activates the machine and R restarts the current room. |
| C03 Content | Author the ten-room campaign from SystemDesign §8 with stable IDs, hints, and known solutions. Assign 12 units per tick at 60 Hz to every campaign room through a shared movement setting. Validate campaign order and mechanic definitions, links, bounds, and safe placement regions. Keep small fixture packs available for exact tests. |
| C04 Session | Initialize fresh puzzle state at tick zero with the original avatar present. Restart recreates the current room. A valid live exit advances once along campaign order, with completion at the tenth exit. Seek and validate rewind landings before committing the new attempt state. |
| C05 History | Store relay, bridge, and effective shutter state with plate and door state. Use immutable snapshots for exact seeks. For destinations earlier than the branch origin, derive the empty room at that signed tick, including the shutter phase. Keep existing history diagnostics and branch atomicity. |
| C06 Replay | Preserve exact resolved paths and terminal events. A replay can trigger automatic puzzle effects through occupancy. Recalculate those effects from the current course of events, and use geometric obstruction to determine when a required motion becomes impossible. |
| C07 Simulation | Use the starting snapshot to limit live motion and test each required replay path. Validate final approaches, handle retirements then births, and apply object transitions once from the resulting roster. Apply the same placement and object rules to rewind landings using the restored snapshot. |
| C08 Collision | Treat collapsed bridges and closed shutters as solids. For a one-way passage, decide whether the directed path meets the passage restriction and feed an illegal crossing into the existing exact clipping or penetration calculation. Use stable blocker IDs and the same tie-breaking order for new kinds. |
| C09 Puzzle rules | Own empty state, occupancy queries, and the following four mechanic rules. Return the effective passability for the upcoming interval and the visible state for C10. |
| C10 Presentation | Project the current or frozen snapshot, including new obstacle state and blocker geometry. Draw recognizable retro time laboratory artwork and state cues. Distinguish the live technician by silhouette or outline, identify each replay, and draw failure markers above the art. Use The Crossing for the initial review. |
| C11 Static delivery | Package the entry page, styles, browser modules, artwork, and all room data in one static output directory. Resolve resources relative to the document or their owning module. Verify the artifact under a repository subpath. The project owner publishes it. |

### Shared state and ordering

| Mechanic | Definition and snapshot | Transition and placement contract |
|---|---|---|
| One-way passage | Stable ID, rectangle, permitted cardinal direction. | An avatar whose moving footprint enters or crosses the interior must be moving in the permitted direction. Normal collision rules apply to other paths that never enter. An avatar already overlapping the passage may wait and continue in the permitted direction. Static placements are legal from either side, since a birth or landing has no incoming movement. |
| Latching relay | Trigger region linked to a dedicated door, with a latch bit per relay. | Any retained avatar or new arrival overlapping the trigger at the boundary sets the latch for the next interval. The door stays open once latched. A replay may activate or cross a previously latched trigger. Restore the latch on rewind and clear it on restart. |
| Fragile bridge | Span rectangle, with occupancy and collapse flags. | The span starts intact. An occupied span collapses when the final roster no longer overlaps it. Simultaneous handoff keeps the span intact. A collapsed span acts as a solid. |
| Periodic shutter | Rectangle, positive period, open interval length and phase offset in integer ticks, with effective open and deferred flags. | Derive commanded openness from signed room time. A prior open shutter stays open when commanded to close while occupied. It closes at the first clear boundary with a closed command. A closed shutter blocks movement and arrivals. |

On an ordinary step, check swept motion and then newly arrived avatars against the solids in effect during that interval. Births can operate a trigger for the following interval after placement passes. On rewind, check the entire reconstructed roster against restored effective solids before reconciling occupancy at the destination. A latch or shutter update cannot retroactively legalize a conflicting placement. Apply the existing conflict, exit, and activation precedence. Verify initial placement at room load using the same effective solids.

### Integration verification

| Requirement | Primary components | Verification |
|---|---|---|
| R25 Lab theme and readability | C01, C10, C11 | I10, S09 |
| R26 Ten-room campaign | C03, C04 | I11, S10 |
| R27 Four additional mechanics | C03, C05–C10 | I12, S11 |
| R28 Shared movement speed | C03, C07, C08 | I11, S12 |
| R29 Static project site | C01, C10, C11 | I13, S13 |

| ID | Components | System scenarios | Pass condition |
|---|---|---|---|
| I10 | C01, C04, C10, C11 | S09, S13 | Load The Crossing artwork under the repository prefix. Check live and replay identity, plate and door states, and failure markers on the frozen snapshot. Verify that the room accepts input with a plain floor when the texture is unavailable. |
| I11 | C01–C04, C07–C10 | S10, S12 | Load the ten rooms in declared order and measure an unobstructed step in each. Follow known routes, including the retuned Double Lock route. Check replay exit, restart, next-room, and final completion behavior. Record The Crossing timing margin. |
| I12 | C03–C10 | S11 | Exercise each mechanic from live play through replay and altered room state. Check relay effects, bridge handoff and collapse, signed shutter phase and deferred closure, passage direction, and frozen blocker attribution. Restore snapshots at positive and negative ticks, branch, and restart. |
| I13 | C01, C03, C04, C10, C11 | S13 | Serve only the built artifact under a repository prefix. Load the page, each runtime resource, and the full room sequence with keyboard input. |

## 9. Post First Playtest component contracts

The current rules for checkpoints, portable objects, and campaign length are defined in SystemDesign §9. Earlier checks that assert a destination readout or exactly ten production levels are historical fixtures. Keep their coverage of rewind math, room progression, and delivery by using the current interfaces and campaign count.

| Component | Responsibility and interface |
|---|---|
| C01 Browser runtime | Select the initial room through C12 before constructing C04. Persist the room ID after a successful room change. Read input and draw as before. Leave R ahead of simulation and room advance. |
| C02 Input | Continue assigning a fresh Space edge to the ending boundary. C02 carries the edge and C07 decides its meaning. Keep arrow handling and edge suppression across rewind, restart, room change, and focus loss. |
| C03 Campaign and content | Validate cell IDs, types, starting positions, socket regions, and dedicated initially shut doors. Supply an ordered list of quality-approved rooms with stable IDs. Treat historical room fixtures as independent packs. Runtime accepts the validated release count and uses it for UI and progression. |
| C04 Session | Stage one track motion and its successful live object effect with the next snapshot. Publish both together. Keep restart in the current room and clear its attempt. Use C05 and C06 to restore object state through rewinds. |
| C05 History | Own immutable copies of object locations keyed by cell ID. Initialize empty prehistory from the authored ground positions. Restore the exact committed item states and ownership at the target tick. |
| C06 Replay | Schedule each recorded object event at its ending boundary with the recording’s avatar ID. The event names the cell and its drop position or socket as applicable. The terminal activation stays separate. |
| C07 Simulation | Verify movement and placements against current solids, then evaluate object events on staged state using the final roster. Return successful state with the live object event for recording, a timeline break with blocker details, or a diagnostic for invalid track/snapshot structure. |
| C08 Geometry | Reuse footprint overlap for pickup and socket reach. Validate drop rectangles against level bounds and forbidden regions through a shared predicate. Items never enter the solid sweep list. |
| C09 Interactions | Own cell and socket rules, carry capacity, cue selection, replay preconditions, and signal generation for the socket door. Derive carrier and socket occupancy from the same item-state map. Apply door changes at the existing tick boundary. |
| C10 Presentation | Project one machine duration label and the live interaction cue. Remove Destination and present carried, grounded, and installed cells with type markings. Draw affected replay and object or socket on failure, using the item's stored or recorded location. |
| C11 Static delivery | Include the expanded data and any artwork in the existing static game artifact. The repository prefix continues to govern all relative resources. |
| C12 Checkpoint storage | Expose read and write operations for one scoped room ID. Validate a read against the campaign. Treat missing, malformed, and inaccessible values as no saved room. Keep storage exceptions inside this component and allow the active session to continue. |

### Object action and failure boundary

Use a single per-cell state map. A carrier ID must refer to one of the active avatar versions and occurs at most once in the map. A socket ID occurs at most once. A replay birth begins with empty hands. A replay retirement requires empty hands. Restore carriers by their IDs on rewind landing. Holding at the target can be legitimate, including in the version whose recording was just sealed. The newly controlled avatar has its own fresh ID and empty hands. A holder absent from the reconstructed roster is a diagnostic.

After the movement sweep, resolve retirements and arrivals using the existing collision rules. Apply the required replay actions in ascending avatar ID order, then evaluate the live action against the staged object state. Each required pickup refers to the same ground cell and needs that cell in reach and free hands. A required drop needs that cell in the actor's hands, a matching ending pose, and a valid drop. Installation needs the exact carried cell and the named available compatible socket in reach. A failed required action freezes at the ending tick with affected replay and the target or obstruction. Preserve the pre-action item state in the failure view, with a fallback marker at the intended contact or target when the object has moved. Publish none of the staged object actions from that boundary on failure. A denied live action is a no-op. Compute plates and door states only after required events pass, then commit the boundary and choose the live outcome. The live exit takes precedence over that avatar's own Space action, while required replay events through the exit boundary still apply.

### Integration verification

| ID | Components | System coverage | Evidence to require |
|---|---|---|---|
| I14 | C01, C03–C05, C12 | S14, S19 | Start, advance, save, reload, and restart an advanced room. Validate malformed IDs, old keys, path isolation, blocked storage, and final room behavior. |
| I15 | C01, C02, C04, C07, C09, C10 | S15, S16 | Verify the displayed duration and signed countdown. Drive Space through all interactions and occupied-machine priority. Check the cue against the action and verify the Destination row is gone. |
| I16 | C03–C10 | S16, S17 | Replay a cell handoff through two rewinds, verify positive and negative snapshots and socket-door state, and inject an unavailable required cell or blocked drop. Confirm frozen attribution and no partial changes. R restores the authored object state. |
| I17 | C01, C03, C04, C10–C12 | S18, S19 | Clear all retained rooms using their solution fixtures and verify progress saving, active count, final completion, and the production repository-path package. |

## 10. Post Second Playtest component contracts

These planned changes implement SystemDesign section 10. Existing component IDs remain stable.

| Components | Requirements | Ownership and interface changes |
|---|---|---|
| C01 Runtime, C02 Input | R36–R38 | Extend C02 to keyboard and pointer sources. Produce eight-direction or idle commands with one action edge per press. Track physical keys and pointer IDs independently. Timestamp both sources into the same fixed-step queue. C01 owns listener setup/disposal, pointer capture and cancellation, focus cleanup, and transition time rebasing. |
| C03 Content | R39–R41 | Validate edge doorway definitions, inward normals, aperture clearance, canonical entry pose, optional paint regions and the shared 18-unit speed. Adapt all shipping rooms and their route fixtures. Put the paint patch on Power Up's entry-to-cell route. Retain stable IDs and room order. |
| C04 Session | R39, R14, R30 | Own entering, playing, exiting and terminal phases and their transition generation. Entering freezes tick zero. Exit success is terminal for simulation before walk-off. Accept an animation-finished notification only for the matching phase/generation, exactly once. Restart invalidates prior notifications. C12 saves only active-room changes after walk-off. |
| C05 History | R40 | Own immutable snapshots of paint marks and per-avatar paint state along with existing object state. Restore and branch atomically. Share immutable mark prefixes to avoid copying every prior mark per tick. |
| C06 Replay | R37, R40–R41 | Store resolved diagonal motion with exact within-tick timing. Keep old cardinal/stationary fixtures valid. Paint is derived by C07/C09 from actual resolved paths and restored history. Recordings constrain motion and deliberate item actions. |
| C07 Simulation, C08 Collision | R37, R41 | C08 resolves a two-axis sweep to the earliest obstacle and clips the entire move. Retain exact pair-contact ordering and grazing allowances. Directional passage checks use the permitted normal component. C07 supplies resolved paths to paint processing and commits all object/paint changes through C04. |
| C09 Puzzle rules | R40 | Compute patch contact, refill, distance-spaced marks, depletion and parity deterministically for all active avatars. Return staged paint state and append-only marks. Paint has no collision or controller role. Rewind roster reconciliation preserves historical paint, removes retired state and initializes newly born live versions empty. |
| C10 Presentation | R38–R40 | Project immutable paint marks, touch controls and transition endpoints. Draw full-room responsive layouts with controls outside the floor. Animate entry/walk-off from elapsed presentation time, then notify C04 through C01. Suspend animation elapsed time when hidden. Presentation never advances simulation time. |
| C11 Packaging, C12 Checkpoints | R38–R39 | Package mobile CSS and controls with relative asset paths. Keep checkpoint storage based on stable active room IDs and preserve failure fallback. |

### Shared interface details

Extend Direction with four diagonals and keep cardinal literals and idle. All input adapters return this shared command. Space and Interact share a release latch per source and yield at most one combined action per boundary. Opposing source directions cancel using signed axis sums. Pointer interaction is independent of movement pointer ownership.

Use integer fixed-point positions internally with 1,024 subunits per world unit for diagonal resolution. Convert authored world coordinates once in C03, expose explicit projection conversion to C10, and use integer/fraction operations throughout C04–C09. Full-path motion may change both coordinates. Clips round toward the starting position to remain outside solids. Account for the resulting short endpoint adjustment consistently in recorded paths and sweeps.

Extend snapshots with paint state keyed by avatar ID and immutable marks containing owner ID, position, orientation and left/right foot. At births initialize zero paint and distance. At retirement remove carried paint while keeping existing ground marks. A rewind restores matching historical owners before adding the new live avatar. An inconsistent owner map is a diagnostic. Never mutate a prior snapshot during append or branch replacement.

For transitions expose phase, generation, duration and source/target poses in the view. Acknowledgments carry the generation and phase. C01 blocks gameplay commands during animations, retains Restart priority, clears pending action edges and rebases elapsed time before resuming. At exit C04 freezes the last committed room scene and marks success before publishing the exiting phase. Entry uses the next room's initial scene.

### Planned component verification

| ID | Components | System coverage | Pass condition |
|---|---|---|---|
| I18 | C01–C02, C04, C06–C08 | S20 | Mixed aliases and source cancellation produce stable diagonal commands. New speed and geometry agree between live motion, sealed replay, pair sweeps, doors and passages. |
| I19 | C01–C02, C10–C11 | S21 | Two touch pointers move and interact simultaneously without scrolling the control surface. Cancellation releases movement. Rotation preserves the attempt and controls remain outside the map. Keyboard stays usable. |
| I20 | C01, C03–C04, C06, C10, C12 | S22 | No simulation tick or recording is appended during entry/walk-off. A successful exit freezes obligations, advances once after matching acknowledgment, and saves the new checkpoint. Stale acknowledgments after restart cannot advance a room. |
| I21 | C03–C10 | S23 | Resolved motion deposits the correct distance-spaced marks. Rewind, replay birth/retirement and branch replacement keep paint ownership and visible marks consistent. Item and door outcomes are independent of paint. |
| I22 | C03–C04, C07–C12 | S24, S21–S22 | Updated full campaign route fixtures pass at 18 units with edge doors, diagonals, and Power Up paint. Static delivery and checkpoint resume work on the mobile target browsers. |

## 11. Post Third Playtest component contracts

Section 12 replaces the R48 object transfer transaction and its production integration check. This section preserves the prior baseline.

These design contracts trace [SystemDesign section 11](SystemDesign.md#11-post-third-playtest-system-design).

| Components | Requirements | Ownership and interfaces |
|---|---|---|
| C01 Runtime, C02 Input, C10 Presentation | R43, R45 | C10 renders a numbered grid with accessible buttons, progress text and focus restoration. C01 opens and dismisses the grid as a modal, suspends stepping and presentation elapsed time while open, clears stale input edges, and rebases the clock on dismissal or selection. Touch controls below the modal relinquish pointer ownership. |
| C03 Content, C04 Session, C12 Persistence | R43, R45 | C03 exposes stable IDs and one-based indices. C04 owns the current room, completion set, tile eligibility and explicit room selection. By default a tile is eligible if it is first, cleared, or follows a cleared tile. Publish a clear exactly once when a legal exit commits. Separate the clear event from active-room changes after walk-off or selection. C12 persists active ID and known cleared IDs per base path. |
| C08 Geometry, C09 Interaction, C06 Replay, C07 Simulation | R44 | Expose one fixed-point machine reach predicate for interaction selection and terminal validation. Use the committed end pose for action evaluation. Keep the recorded pose exact. C07 validates the restored landing against the destination's blockers and other avatars. C10 uses the same projected interaction state for glow and cue. |
| C04 Session, C01 Runtime, C10 Presentation | R46 | Publish an attempt-scoped rewind signal only after atomic branch commit. C01 starts or restarts a visible-time pulse on a new signal and clears it on attempt replacement. C10 draws a room-only overlay without changing input, fixed-step time or the entry/exit acknowledgment protocol. |
| C03 Content, C09 Paint, C07 Simulation | R42, R47 | C03 owns the revised wall bay, bridge approach, paint placements and route fixtures. Existing paint and bridge resolvers remain authoritative for runtime behavior. Validate machine approach and landing clearance and preserve solvability and replay timing in the revised rooms. |
| C03 Content, C04 Session, C08 Geometry, C10 Presentation | R49 | C03 supplies one shared aperture description for each opening. C10 clips perimeter geometry and ornamentation to those openings. C04 and C08 preserve canonical entry poses, exit thresholds and gameplay bounds. |
| C03 Content, C04 Session, C05 History, C06 Replay, C07 Simulation, C09 Interaction, C10 Presentation | R48 | C03 validates an optional object booth, accepted type and output tray. C09 resolves readiness and staged item changes. C04 owns the transfer record and one-send budget for the attempt. C05 supplies ownership and placement history and snapshots the item's location. C06 records the sender's booth action as a receipt. C07 applies the scheduled arrival and validates the receipt. C10 displays the same readiness result, destination tick, pending transfer and exhausted booth. |

### Object transfer transaction

On the send boundary C07 proposes a transfer using the sender, original item ID, booth, send tick and arrival tick. C04 checks committed history and the staged boundary for continuous carriage and historical tray clearance. If accepted, commit the location change to in transit, the recorded send receipt, and the attempt-scoped transfer record together. The avatar stays in place at the resolved pose and normal time continues. A rejection leaves item ownership and booth budget unchanged.

Before the separate avatar rewind, a pending record removes the item from play. C04 checks rewind destination eligibility before accepting the rewind action. The successful branch commit arms arrival without discarding the attempt record. If landing on arrival, resolve placement against the restored world and historical sender during the rewind transaction. For an earlier landing, C07 stages arrival during boundary resolution before live interactions. Reassign the original item from the recorded sender to the tray. Mark arrival in the resulting snapshot so future branches after it use ordinary item history. Before that tick, replay the arrival from the retained attempt record. At the original send tick the replay validates its recorded booth receipt against the armed record and its pose. Treat it as a recorded action with no second transfer. Retain normal contradiction precedence and publish item or tray attribution if the scheduled arrival fails.

### Integration verification

| ID | System coverage | Evidence to require |
|---|---|---|
| I23 | S26 | Open the grid during play and transitions. Dismiss and resume without a tick jump. Select a room, invalidate stale input and transition acknowledgments, and start its entry once. Verify clearing and selection persist distinct fields and storage failure leaves the running session usable. |
| I24 | S27 | Verify cue, glow, live activation and replay terminal eligibility at the same overlap boundary. On success the restored room pulses once while stepping continues. Failed rewind, restart and changing rooms each leave the expected pulse state. |
| I25 | S25, S29 | Exercise both changed routes in actual sessions and verify paint behavior. Compare boundary apertures to artwork and transition endpoints on west/east and north edges, with no collision or route regressions. |
| I26 | S28 | Send without rewinding, fail a late retrieval, then exercise a successful exact and earlier landing in separate attempts. Verify scheduled arrival, sender receipt, subsequent rewinds, live pickup, a changed ownership or blocked tray contradiction, and budget reset on restart. |

## 12. Post Fourth Playtest component contracts

These contracts trace [SystemDesign section 12](SystemDesign.md#12-post-fourth-playtest-system-design).

| Requirements | Owners | Contract |
|---|---|---|
| R50 | C01 Runtime, C02 Input, C10 Presentation, C11 Static build | C11 loads the same application under the actual project prefix and a matching local prefix. C10 shows unobstructed controls and provides hit areas and pointer gesture policy. C02 maps independent pointer sources to the same tick-boundary commands used by keyboard. C01 routes lifecycle cancellation and input rebase on transitions and Levels. Record where the physical-device path first diverges before modifying the relevant owner. |
| R51 | C04 Session, C10 Presentation | C04 exposes the authoritative display tick with the scene for each phase. C10 formats it in the top HUD. Display tick can jump on rewind and stays fixed for entry, terminal scenes and modal pauses. C01 supplies no elapsed wall time to the clock. |
| R52 | C03 Content, C11 Static build | C03 assembles typed room definitions using shared geometry and defaults plus an explicit stable ID order. The pack loader validates and scales assembled data once. Failures identify the room and field. C11 packages all declared rooms. The author guide points to one reference room and the campaign order. |
| R53–R54 | C03 Content, C04 Session, C05 History, C06 Replay, C07 Simulation, C08 Geometry, C09 Puzzle rules, C10 Presentation | C03 provides pit lanes, platforms and optional plate links. C09 proposes platform travel from committed state and evaluates the next plate state after movement. C08 resolves exact deck, floor and shore support intervals, carried displacement, and earliest unsupported contact. C07 combines those with existing movement and conflict ordering, C04 commits or freezes, C05 restores platform state, and C06 carries ride evidence with exact replay paths. C10 renders the positions and highlights supplied by the scene. |
| R55 | C04 Session, C05 History, C06 Replay, C07 Simulation, C09 Interactions, C10 Presentation | C09 selects rewind before other object actions when the machine is in reach. Inventory lookup uses an instance's unique ID and type. C04 stages allocation and landing, C05 restores the per-instance state, C06 owns avatar birth inventory and terminal obligations, and C07 reconciles each event with reconstructed ownership. C10 shows held items and machine readiness from the same interaction result. |
| R56 | C03 Content, C05 History, C06 Replay, C07 Simulation, C09 Interactions, C10 Presentation | C03 supplies linked entry and marked output with compatible type. C09 stages same-boundary relocation from carried to ground, C07 validates and applies live or recorded transfers, and C05 stores ordinary instance state. C06 records action, instance, portal and pose. C10 projects availability and outcome from the interaction rule. |

### Platform support and replay ordering

The committed boundary stores platform progress, direction, plate state and avatar ride contact by ID. During each interval derive platform motion from that boundary and resolve deck carry and live walking together. Use a piecewise path when boarding, stepping off, or reaching a stop changes motion within the tick. Test the path against support as well as existing blockers and avatar collisions. Clip voluntary live movement against solids without clipping the moving deck through a blocker. Compare failures by exact time and existing deterministic tie order. For a failed move publish impact poses and platform geometry from the impact time. For a successful move settle the new contacts, apply ordinary boundary actions and reconcile the plates for the next interval.

Replay must follow its exact recorded world path. Check support throughout each historical ride segment and require the recorded platform and carry to be available there. Unrelated changes that still support the recorded path and its actions remain legal. A pit or invalid ride rejects the candidate boundary before a new exit success can commit. Landings and replay births are checked in the restored world. A restored moving platform must resume with the historical phase and direction.

### Item version lifecycle and portal ordering

Snapshots carry instance definitions or resolvable lineage plus authoritative locations. Only authored base instances exist in a new attempt. Each item-carrying rewind seals its outgoing avatar with the exact departing instance ID and stages an independently identifiable instance for the incoming avatar. The outgoing instance remains in past world history until the old avatar's terminal. Validate terminal pose and carried instance, then remove the terminal avatar and that instance together. A recorded empty-handed terminal has an empty inventory obligation. Birth events attach the recorded incoming instance to its avatar once, whether replayed through ordinary advancement or reconstructed at a rewind landing. At same-boundary events use the existing deterministic replay order, retire terminal inventories and materialize births before accepting the live interaction. Validate one holder or location per instance and one instance per avatar or socket before committing. Do not expose staged changes on failure.

Replace the R48 attempt ledger, transit state, scheduled arrival and send receipt in production. A portal action moves its payload within the staged normal boundary. Reuse pickup/drop placement and recorded action contracts. Validate outlet clearance against instance locations already staged on that boundary. An occupied outlet blocks a live action without losing the item and invalidates a recorded transfer that requires that outlet. Interaction output supplies the prompt and renderer status. Keep the rewind pulse and signed clock tied to avatar rewinds only.

### Planned component verification

| ID | System coverage | Evidence to require |
|---|---|---|
| I27 | S30 | Exercise a packaged prefix load through DOM hit testing, pointer capture, input queue and fixed-step dispatch. Move and Interact concurrently. Cancel across release, rotation, modal and background changes. Verify touch and keyboard source independence. |
| I28 | S31 | Verify clock output across entry, advancing time, negative rewind, zero crossing, Levels, failure, walk-off and restart while other HUD updates continue. |
| I29 | S32 | Assemble the production pack and a new reference room from author data. Pass through validation, scaling, packaging and selection. Keep stable IDs and report bad links with room and field. |
| I30 | S33 | Exercise moving deck, shore tolerance, incorrect step-off, phase restore and historical plate control in the same session. Verify deterministic conflict and display attribution, clean restart and an unchanged result for ordinary rooms. |
| I31 | S34 | Rewind with an item, then rewind before, at and after a prior item birth. Verify cloned lineage, exact terminal retirement, simultaneous events, failure atomicity, empty-handed behavior and clean restart. |
| I32 | S35 | Transfer the same version through the pair, then restore before and after transfer. Confirm replay order, blocked output behavior, reuse, and elimination of the legacy pending-retrieval rules in the redesigned room. |

## 13. Reciprocal door component contracts (R61–R62)

Status is automated verification passed, with human playtesting pending. Results are recorded in ComponentTesting.md. Derived from [System design section 13](SystemDesign.md#13-reciprocal-door-teamwork-design-r61r62).

### 13.1 Content contract and validation — C03 (R61–R62)

Add optional room-authored door triggers, each with a stable unique ID, rectangle and target door ID. A target door starts open and has at least one ordinary plate linked to it. Its control rule is initial-open until triggered, then held-open by its plates. Reject missing targets, duplicate IDs or multiple triggers for one target. Reject a target also controlled by a socket or permanent relay, which have different ownership rules.

Validate finite positive rectangles within room bounds, clear of walls, machine and exit, and with width and height greater than one movement step. A trigger may overlap a plate or a door aperture to support Hold That Thought. Apply existing coordinate scaling once. Omitted triggers normalize to an empty collection, allowing existing rooms and synthetic fixtures to load through the same entry point.

Author After You and Hold That Thought as separate source files and briefs. Register adjacent stable IDs in that order after the existing introductory plate lesson. Choose their exact campaign position during room authoring according to prerequisite difficulty. Room route checks must include the original solo trip and the post-rewind reciprocal exchange.

### 13.2 Puzzle state and simulation — C07, C08, C09 (R61)

Include a sorted set of activated trigger IDs in immutable RoomSnapshot state for rooms using the feature. C09 seeds it empty, unions current boundary trigger occupancy from all avatars, evaluates plate occupancy, and computes each triggered door's command from that set. A missing optional snapshot set normalizes to empty for older fixtures. Preserve existing controller precedence by rejecting ambiguous author data.

C08 supplies ordinary avatar footprint overlap. Boundary control sampling uses resulting poses after replay retirement and births, consistent with plates. C07 uses committed effective doors for movement, then C09 produces candidate latch, open and deferred values together. Trigger effects influence the following interval. Occupied doors retain the existing deferred closure rule. Return a new snapshot and preserve all prior values on failed movement or interactions.

### 13.3 History, replay and session — C04, C05, C06 (R61)

C05 stores activated trigger IDs with each committed puzzle snapshot. C04 stages restoration, validates landing against restored solids, then reconciles triggers, plates and doors with the destination roster. Restore exact destination state when present and seed empty state for prehistory fallback. C06 supplies recorded poses, births and terminal events through the current interface. Occupancy recomputes trigger effects against each branch. The trigger is a world effect and needs no new recorded action type.

Keep restored snapshot and branch history unpublished until the existing rewind transaction succeeds. A door obstruction uses the existing door ID and replay failure attribution. Restart and room selection create fresh trigger state.

### 13.4 Visual feedback and content delivery — C10, C11 (R61–R62)

C10 draws a distinct threshold marker and its link to the controlled door. Show whether the trigger has latched and whether the door is being held or waiting to close around an avatar. Derive every indication from the committed snapshot or frozen failure view. Keep operator, helper plate and middle door visible together. C11 packages both room modules under ordinary static and repository-prefix paths.

### 13.5 Planned component verification

| Scenario | System scenarios | Components and interaction |
|---|---|---|
| I33 | S36 | C03/C07/C08/C09 validate and scale the trigger, derive a latched door from both avatar roles and simultaneous plate occupancy, defer occupied closure and attribute an obstructed replay to the door. Ordinary rooms retain their existing controls. |
| I34 | S36 | C04/C05/C06/C09 restore before, at and after activation, including negative time and a live landing on the trigger. Exercise branch recomputation, replay births/retirement, rejected rewinds and clean resets. |
| I35 | S37 | C03/C04/C07/C09/C10/C11 assemble, package and select both rooms. Prove the solo bootstrap, cooperative completion, failure without reciprocal help, threshold plate timing and visible trigger/door feedback. |

## 14. Room editor component contracts (R63–R66)

### 14.1 Draft, map, and inspector (C13, C03)

C13 owns an editable copy of one unscaled, assembled `RoomAsset`, a selected object key, and candidate field or gesture state. Initialize from a default template or deep-copy an entry in `campaignRooms` after its edge-door transformation. Preserve authored IDs and properties. Assign stable unique IDs to new objects. Keep authored geometry separate from the generated perimeter and fixed-point runtime geometry.

A shared object catalog defines point and rectangle handles, inspector fields, defaults, and link targets for each `RoomAsset` kind. Include bounds, metadata, movement settings, entry and exit, the machine, walls, doors, plates, paint patches, passages, relays, bridges, shutters, pits, platforms, cells, sockets, portals, and door triggers. Moving a machine translates its activation center. Platform endpoints are displayed as positions and stored as displacement. Portal outputs have their own point handle. Edge aperture edits anchor the corridor on the selected edge and keep its related entry pose or exit region in sync. The map shows generated perimeter geometry as read-only context. C03 supplies the same perimeter rule used at play time.

Run C03 validation on the candidate draft as a single-room pack. The map reads draft geometry directly, so the author can fix invalid links or placements in context. Associate existing validation diagnostics with controls and object rows where possible. Keep unparseable field text separate from the draft and disable Play while it remains pending. Use the same validation contract for the Play action, including a fresh validation of the draft being launched.

### 14.2 Playtest host and JSON exchange (C13, C01, C04, C10, C11)

C13 creates a fresh session from the validated pack through C04 and mounts the existing C01 host with C10 presentation and no campaign progress port or level picker. C13 keeps the selected object and editable asset while the host runs. Returning to editing disposes the host and restores editor focus. C11 packages the local editor page and browser modules with relative asset URLs and serves the page through the existing local static server.

Exchange a JSON envelope with `format: "snapback-room"`, `version: 1`, and `room` containing the full authored asset in world units. Opening a file parses and checks the envelope and known field shapes before replacing the draft. Import preserves optional properties and exact integers. Semantic validation is separate so work in progress stays editable. File exchange uses the browser's file picker and downloads. The envelope contains no session state, generated perimeter, or campaign progression. Imported assets are already assembled and enter C03 directly without another call to `withEdgeDoors`.

### 14.3 Planned integration verification

| ID | System | Check |
|---|---|---|
| I36 | S38 | Connect palette, map, inspector, and draft state. Confirm both input paths update the same geometry immediately. Exercise selection, linked fields, and diagnostics on an incomplete draft. Compare an existing room copy to its assembled campaign asset. |
| I37 | S39 | Pass edited geometry from C13 through C03 into a new C04 session. Exercise restart, completion, and repeated entry and return. Check that host disposal releases input and the frame loop, editor state survives, and no campaign progress is written. |
| I38 | S40 | Round-trip a room with representative optional fields, exact geometry, links, and explicit openings. Confirm parsed data produces equivalent game geometry. Reject bad files without replacing the current draft. |

## 15. Room editor follow-up contracts (R67–R70)

### 15.1 Tool selection and closing-door placement (C13, C03, C09)

C13 derives the button bank and dropdown from shared tool metadata and uses one active-tool value for both. Keep mode selection separate from authored edits. Both entry points use the same commands, pointer shapes, help text, and selection updates. Keep transient placement geometry in the editor controller and render it as a map preview.

The Closing door tool uses two rectangle placements. After the first, show the candidate door and prompt for the far-side trigger. Suspend Play and Download while the pair is unfinished. Cancellation drops the candidate. After the second, allocate distinct room-wide IDs, create an initially open door and its linked trigger, and commit both in one editor command. Use the existing trigger display and inspector fields. Edits and deletion use the existing object and link rules, so a dangling target remains visible as a diagnostic.

C03 accepts a triggered door with zero or more linked plates. Keep the current validation of initial state, unique targets, bounds, machine and exit clearance, trigger size, and conflicting socket or relay controls. C09 uses the existing trigger latch, occupied closure deferral, and optional plate reopening. No new snapshot state, authored record kind, or JSON version is needed.

### 15.2 Draft history and editor clipboard (C13)

Centralize accepted draft mutations through one commit boundary. Store before and after draft snapshots with their selections. Coalesce accepted inputs within one inspector focus session while continuing to preview each valid value. Finalize that session before the next authored action, Play, or Download. Keep invalid field text and pointer candidates outside history. Escape reverts pending field text to the last accepted value. Undo and Redo are available once pending field text and active map placements are resolved. History restore redraws, revalidates, and derives dirty state using the existing saved snapshot. Successful draft replacement resets history and the editor clipboard.

Keep a copy of the selected authored record in the editor clipboard, with its trigger when copying a closing door. Exclude singleton room features and synthetic handles from standalone duplication. Preserve authored properties and references, and remap links between records copied together. Maintain room-wide unique IDs, including references to missing objects, so paste cannot accidentally repair a dangling link. Translate the copied bounds and absolute points together. Keep relative displacements unchanged. Commit and select the duplicate only after finding an offset within room bounds. Run the ordinary gameplay validator afterward. Bind editor shortcuts only in edit mode and outside editable controls, and consume the event only when the editor handles the action.

### 15.3 Planned integration verification

| ID | System | Check |
|---|---|---|
| I39 | S41 | Exercise button and dropdown selection, shared placement and cancellation, and active state after a successful add and draft replacement. |
| I40 | S42 | Trace two map gestures through one draft edit, export and restore the linked pair, and launch a session. Observe latch, safe closure, rewind, and restart. Verify the optional plate and existing content paths. |
| I41 | S43 | Verify undo and redo across map and inspector edits, paired placement and paste, and restoration of selection, validation and dirty state. Check clipboard offset and links, keyboard scope, cancellation, and the accepted draft replacement boundary. |
