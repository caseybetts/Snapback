# Snapback system design

**Status:** R61–R62 automated verification passed in unit, component and system order. The build passed. Human playtesting and physical mobile verification remain pending. [System testing](SystemTesting.md#r61r62-system-verification-s36s37)

**Requirements baseline:** [Requirements.md](Requirements.md). Section 13 defines the R61–R62 design target. R57–R60 are separately numbered backlog requirements awaiting their own design. Section 12 defines R50–R56. Sections 9–11 retain the earlier playtest baselines.

**V-model stage:** System and architectural design, paired with system verification and subsystem integration planning

Section 14 covers the room editor design for R63–R66.

## 1. Player experience and system boundary

Snapback is a single-player, top-down puzzle game. The player moves a small avatar through an enclosed room, uses the room's time machine to create cooperating versions of themselves, and escapes through the exit. Each rewind commits the player's actions to history. A later version can change the room as long as every earlier version can still carry out its recorded actions and follow its exact route.

**The room rewinds. The player stays inside the machine.** An earlier version resumes at its historical position or appears when its recorded life begins. There is no routine period of immunity between versions. The player can watch a recording hold a pressure plate, but standing in its way breaks the timeline.

The system owns keyboard input, room simulation, in-memory history, playback, collision decisions, presentation, restart, and progression between rooms. The post-demo game runs in a desktop browser and delivers ten rooms as a static site. Section 8 defines the changes to the first playable build.

## 2. Room and session model

| Element | System contract |
|---|---|
| Room definition | Describes the enclosed 2D play area, solid boundaries, entry, exit, one walk-in machine with a positive fixed rewind duration, and any puzzle objects. Each pressure plate names the door it operates. The level sequence defines progression. |
| Room clock | Advances in fixed simulation ticks while playing. Durations in seconds convert to whole ticks at room load. Rendering may interpolate between committed poses. The initial avatar enters at tick zero. |
| Room state | Includes puzzle-object state and any state needed to continue the simulation at a tick boundary. Static geometry lives in the room definition. An ordinary rewind restores historical room state. Restart loads the initial definition and state. |
| Avatar version | Has a unique ID, a start tick and pose, and a visible collision footprint. Exactly one version receives live input. All versions interact with plates and obey avatar contact rules. |
| Recording | Stores a version's start tick, tick-by-tick resolved poses and action events, and the tick when it activated the machine. Retain its whole life, including the portion before the most recent rewind target. A deeper rewind can expose that portion later. |
| Session state | Tracks the room, current clock, active version, completed recordings, room history, and mode (playing, timeline broken, or room complete). Restart discards all session history for that room. |

**Proposed movement convention.** Use continuous movement along one cardinal axis at a time with a fixed collision footprint. Every campaign room uses one shared walking speed of 12 world units per tick at 60 ticks per second. If two arrows are held, the most recently pressed direction wins. Bringing the live avatar up against a wall stops its movement. Preventing a recorded avatar from reaching its next required pose breaks the timeline. The player can step into the machine and leave it without activating it.

## 3. Rewind and replay

Let **A** be the activation tick and **D** the machine duration. The destination on the simulation clock is **T = A − D**. Treat room entry as tick zero. Negative ticks represent the waiting time before the original entrant appears. The room can display that period as a countdown. A signed clock keeps the same appearance times across repeated trips.

1. Accept one activation on a fresh action-key press by the live avatar inside the machine. Save its exact machine pose. An avatar occupying the machine for several ticks records that wait as part of its route.
2. Seal the live version's recording through activation. Keep every previous recording. Only live activation initiates a rewind. On playback the same event retires that version.
3. Restore the puzzle state at T from the current history. If T precedes all simulated history, use the empty room's initial stored state and evaluate any clock-driven obstacles at T. If T lies in previously played pre-entry time, restore that history too. Preserve the prefix up to the destination and replace the abandoned future room states as the new run unfolds.
4. Build the historical avatar population from recordings at T. A version exists from its start tick up to its activation boundary. At a destination inside that interval it resumes mid-route. A version whose start is still in the future waits until that tick. Retire each version at its recorded activation after checking its final approach.
5. Start a new live version at T at the saved machine pose. Reconcile plate occupancy and door state with the avatars present. Apply the ordinary obstruction and contact rules immediately. Resume live input with the new version.

**Example.** In a room with a ten-second machine, the original player activates at room time six seconds. The room returns to its initial layout. The player is inside the machine and has four seconds to act before the original version appears at the entry. That version then follows its six-second route to the machine. If the live player is still in its path on the final approach, the timeline breaks. In an ordinary rewind from second sixteen to second six, the original version instead starts playback immediately at its recorded second-six pose.

**History ownership.** Maintain one restorable room history for the current course of events and one immutable recording per completed avatar life. Restoring a room snapshot must never restore a second controllable player. Subsequent ticks calculate puzzle state from the avatars now present. For example, a new version may open a door earlier than before. An old version can pass as long as the opening is clear when it crosses. Snapshot storage and compression are detailed-design choices, provided a later trip can still recover earlier reachable states.

## 4. Components and interfaces

| Component | Receives | Produces or owns |
|---|---|---|
| Session controller | Room definitions, player commands, tick results | Loads the room, owns session mode and progression, and coordinates atomic rewind and restart. |
| Input controller | Arrow keys, action press, restart press | One cardinal movement intent per tick and discrete commands. A held action key cannot activate the machine repeatedly across a rewind. |
| Timeline and history | Committed live poses, actions, room states, activation requests | Restored state, version schedules, and required replay motion and actions for each tick. Uses room time throughout. |
| Room simulation | Current state, live intent, required replay actions and motion | Candidate avatar paths, plate occupancy, door transitions, and exit or machine interactions. |
| Collision and timeline validation | Candidate paths, avatar footprints, solid geometry, door states | Allowed live motion or a timeline break identifying the time, location, affected version, and blocker. |
| Presentation | Committed state or failure event | Top-down view, distinct live and recorded avatars, visible machine duration, destination or entry countdown, and frozen failure view with both participants highlighted. |

The session controller is the sole authority for committing a simulation step. Playback supplies the recorded motion as a constraint. The renderer never advances a recording or decides whether two avatars collided.

## 5. Ordering and failure rules

- **Restart has first priority.** One press resets the current room immediately, including during a frozen failure. The initial live avatar returns to the entry at time zero.
- **Plan all movement together.** For each simulation interval, use the door states at its start and evaluate all active avatars' proposed paths against the same room state. Check the full paths over time so two versions exchanging sides in one tick cannot pass through each other. This applies to live–recorded and recorded–recorded pairs. A version appearing on an occupied footprint also causes a break.
- **Apply puzzle effects at a defined boundary.** A held plate opens its linked intermediate door for the next interval. After all linked plates are released, an open door stays open while any live or recorded avatar occupies the doorway. It closes for the next interval once the doorway is empty and the plates are still released. A closed door that obstructs a recorded path breaks the timeline on impact.
- **Check contradictions before success or rewind.** If movement, an impossible recorded interaction, or a room transition breaks the timeline, freeze at the first contradiction and retain the blocking pose or path for display. Use stable version and object IDs to choose the displayed pair for simultaneous failures. Otherwise commit the step, retire recordings due to end, and honor a valid live exit or machine action. Design rooms with distinct exit and machine areas.
- **Give the player a readable result.** A valid live exit immediately completes the room, or the game in the last room. Resolve conflicts through the exit boundary and discard the remaining replay schedule, including any later contradictions. Recorded exit contact cannot complete a room. On failure, visually distinguish the affected past self and the wall, door, or other version responsible. Time and playback stay frozen until restart.

## 6. V-model traceability and planned system verification

The R identifiers refer to Requirements.md. S01–S08 provide regression coverage for the post-demo release. [SystemTesting.md](SystemTesting.md) records results for the first playable build. S09–S13 below are planned post-demo checks.

| ID | Requirements | Scenario and pass condition |
|---|---|---|
| S01 | R01–R03, R05–R08, R14, R23 | Open the playable build in a desktop browser and load a room. The top-down view shows a small avatar in an enclosed area with a challenge, an exit, and exactly one machine. Each arrow moves in its cardinal direction. Walls contain the player. Stepping on the plate operates its door. The live player can leave through the exit. |
| S02 | R08–R11, R15, R18 | In a ten-second machine, activate at second sixteen after changing a door during the interval. Duration and destination are visible before activation. The player remains at its machine pose, the room restores to second six, and the old version follows its recorded poses and actions from that point. Simply entering the machine does not rewind. |
| S03 | R09–R12, R15, R17 | Activate the ten-second machine at second six. The live player can move during the four-second countdown. The original version appears at the entry at zero and retires at six. Rewind again across entry and verify each version appears at its own start time, including any version born inside the machine. |
| S04 | R10–R13, R17–R18 | Make two trips. Verify both recordings against their original paths and actions. Only the newest avatar responds to keys, activates a rewind, or finishes the room. A replay reaching its recorded activation retires once. The live avatar remains visually identifiable. |
| S05 | R07, R11, R16, R21–R22, R24 | Release the last plate during a live crossing, then repeat with a recording in the doorway. Both avatars clear the opening safely and the door closes once empty. Release the plate before a recording arrives and verify that impact with the closed door freezes the room and highlights both participants. Verify a change to an unrelated door permits playback and a solid wall obstructing a recorded path causes failure. |
| S06 | R12, R16, R22 | Walk into a replay, cross its path head-on within a tick, and wait in the machine on its final approach. A shallow graze is allowed. Each direct collision freezes at the conflict and highlights both versions. Check recorded–recorded contact with a simulation fixture and confirm contact takes priority over an exit on the same tick. |
| S07 | R19, R22 | Restart once during play and once while frozen after multiple trips. Each press immediately returns to the initial room, entry pose, and clock with no recordings, active plate effects, or failure highlight. |
| S08 | R03–R04, R14, R20 | Play through the level sequence. Complete the first replay puzzle with one past self, one plate, and one door at ordinary walking speed. Record the crossing margin and observe first-time players to assess comfort. Introduce a two-past-self solution only after players have practiced a one-past-self solution. |

**Integration verification.** At the timeline/simulation interface, compare each replay pose and action with the sealed recording, including the first and final tick. At the simulation/session interface, exercise simultaneous plate, door, contact, and activation events and verify a single outcome. At the session/presentation interface, verify that freezing preserves the failure location and that restart removes it. These checks support S02–S07 and guide detailed component tests.

## 7. Decisions for baseline review

The following rules guide level tuning.

1. **Movement and contact.** Use continuous cardinal movement and solid footprints. Allow slight avatar grazing and break on direct collisions, including inside the machine. Tune the grazing allowance in playtests. Keep the collision outline legible during play.
2. **Pre-entry control.** Allow movement and further rewinds during the waiting interval. Keep absolute appearance times on subsequent rewinds, including versions created before the original room entry.
3. **Door timing.** Use the introductory plate puzzle to verify both the safe crossing through an occupied intermediate door and the failure when it closes before a replay arrives.

The first playable integration milestone was one room that demonstrates an ordinary rewind, a rewind before entry, a second recording, a successful escape, an intentional timeline break, and an immediate clean restart. This exercises the system boundaries that later puzzles depend on.

## 8. Post-demo system design

### Campaign and movement (R26, R28)

Use one ordered campaign of ten distinct room definitions. Restart reloads the current room. A live exit advances exactly once, and only the tenth exit completes the campaign. Apply the shared movement speed when loading every room. Retune distances, rewind durations, and obstacle timing as needed, especially in Double Lock, whose original solution used 8 units per tick.

| Room | Proposed teaching sequence |
|---|---|
| 1. The Crossing | Learn to hold a plate with one replay and walk through its door. Preserve the comfortable crossing margin as a playtest target. |
| 2. Return Route | Practice one replay independently and plan a return trip around a one-way passage. |
| 3. Double Lock | Coordinate two replays on separate plates. |
| 4. Relay Lab | Cross a floor relay to latch a door open, then loop back by a different route. |
| 5. Service Tunnel | Combine a latched door and a one-way passage to prepare a return route for a replay. |
| 6. Test Span | Learn when a fragile bridge collapses and arrange the crossing order. |
| 7. Load Test | Keep the bridge occupied across a handoff between versions. |
| 8. Pulse Chamber | Read a periodic shutter and time a crossing using the room clock. |
| 9. Phase Shift | Synchronize a shutter crossing with a replay holding a plate. |
| 10. Final Experiment | Plan multiple trips combining the bridge, relay, one-way passage, and timed shutter. |

### Puzzle mechanics and timeline contract (R27)

These four proposed additions use cardinal movement and automatic contact, with Space reserved for the machine. Room definitions give each obstacle a stable ID, footprint, parameters, and any linked object IDs. The loader validates those links and keeps obstacle footprints clear of the entry, exit, and machine. The simulation supplies collision rules and visible state for each object.

| New mechanic | Effect and replay contract |
|---|---|
| One-way passage | A marked threshold admits crossings only in the arrow direction. Apply the direction check to the swept path of each avatar. An illegal live crossing stops at the threshold. An illegal required replay crossing breaks the timeline. The passage has no mutable state. |
| Latching relay | Entering a relay opens its dedicated door for the next interval. The door stays open after the avatar leaves. Any version can trip the relay. Crossing an already latched relay is valid. Store the latch bit in room history. |
| Fragile bridge | Starts intact. After any version occupies it, the first boundary at which all versions have left collapses the span for subsequent intervals. A simultaneous handoff keeps it intact. Store occupancy and collapse state. A collapsed span blocks further entry and can invalidate a later recorded crossing. |
| Periodic shutter | The room definition supplies the period, open interval, and phase offset in ticks. Calculate the commanded state from signed room time, including before tick zero, using a nonnegative modulo. As with an occupied intermediate door, defer closure until clear. Store effective open state so a rewind can recover a deferred closure. |

Use start-of-interval obstacle state to resolve swept movement. At the boundary, determine final occupancy after recording retirements and births, apply contact effects once per object, and derive the next interval's passability. Author contact regions large enough that one legal step cannot skip them. After rewind, restore stored object state, then reconcile it with the avatars present at the destination, including arrival on a contact region. Restart clears latches and restores bridges and shutter phase at tick zero. Record the avatar route and deliberate actions. Automatic effects belong to room history, so a replay may cross an already latched relay or an intact bridge even if another version changed its prior state. An obstructed recorded route still freezes at first impact and identifies the obstacle. The immediate live-exit rule applies throughout the campaign.

### Presentation and static delivery (R25, R29)

Use The Crossing as the first art review scene. Show a lab technician, a walk-in rewind booth, a pressure plate with a visible depressed position, and a door with a readable opening. Distinguish the live technician by silhouette or outline and label replays by version. Keep contact footprints legible under the artwork and draw failure highlights above it. Give new obstacles visible cues for direction, latch state, bridge condition, and shutter timing. Drive each cue from committed simulation state or the frozen failure event.

Package the entry page, stylesheet, JavaScript modules, artwork, and all room data in the static build. Resolve resources relative to the document or importing module so the same build works under a repository path such as `/Snapback/`. A static file server is sufficient for play. The project owner handles GitHub Pages setup and publication.

### Post-demo system verification

| ID | Requirements | Observable pass condition |
|---|---|---|
| S09 | R25, R18, R22 | Review The Crossing in motion and frozen at a contradiction. The stakeholder accepts the initial lab artwork or records requested revisions. A player can identify the live technician among replays, the booth, plate and door states, and both parties to the failure. |
| S10 | R26, R03–R04, R14, R19–R20 | Clear each of the ten distinct rooms in sequence with keyboard input. Confirm restart stays in the current room, each exit selects its intended successor, and the final exit completes the game. Playtest the transition from one replay to two and record difficulty spikes. |
| S11 | R27, R11, R15–R17, R21–R22, R24 | Exercise all four mechanics in authored puzzles. Check traversal in both directions, relay persistence, bridge handoff and collapse, and shutter closure while occupied. Compare object state before and after ordinary rewind, rewind across tick zero, and restart. Show successful replay after a compatible world change and a highlighted break when a changed obstacle blocks a recorded path. |
| S12 | R28, R06, R20 | Check an unobstructed cardinal step in every room at 12 world units per tick. Verify recorded motion reproduces that speed. Recheck The Crossing’s timing margin and Double Lock’s two-replay solution on the shared setting. |
| S13 | R29, R23, R26 | Serve the production build from a repository subpath with no game assets at the host root. Open that URL in a fresh desktop browser session and finish the ten-room campaign with the keyboard. Confirm every requested game resource loads from the packaged site. |

## 9. Post First Playtest system design

This section defines the target for the next release. R30–R35 identify the six bullets in “Post First Playtest” in their listed order. The ten-room campaign and S09–S13 above describe the previous release. S14–S19 verify this release and the earlier gameplay rules still apply. [Requirements](Requirements.md)

| ID | Requirement |
|---|---|
| R30 | Use each room as a checkpoint. Start a fresh attempt in that room on R, refresh, or reopening on the same browser profile. |
| R31 | Put the fixed rewind duration on the machine, large enough to read from elsewhere in the room. |
| R32 | Use Space for one context-sensitive interaction with the machine or a puzzle object. |
| R33 | Remove the sidebar Destination field. |
| R34 | Add objects the avatar can pick up and use to solve puzzles. |
| R35 | Target 20 total levels. Keep only rooms that meet the puzzle quality criteria below. |

### Room checkpoints and restart

The first ten room IDs and campaign order carry forward. The current room is the checkpoint, with a fresh attempt whenever the player enters or reloads it. R immediately resets that attempt while playing, frozen, or showing completion. Keep browser progress as the stable room ID under a versioned key scoped to this game and repository path. Write the checkpoint when a new room becomes active and read it before creating the initial session. A refresh discards the attempt, including its clock, recordings, carried objects, and puzzle state. Refresh after completing the final room starts a fresh attempt in that room. An unknown or unreadable checkpoint starts the first room. If storage is unavailable, the game still runs and R resets the current room in that session. A valid live exit retains its immediate effect under R14.

### Machine and interaction cues

Show the authored duration in seconds on the machine itself, for example **11 s**. Give the number the largest available type on the machine and prioritize it over decorative labels. Keep it visible even when the machine is occupied. The sidebar retains the rewind duration, interaction help, replay count, pre-entry countdown, and failure information. Remove the absolute destination readout. Show a short cue for the action currently available with Space and indicate whether the live avatar is carrying an object. Arrows, Space, and R remain the desktop keyboard controls.

### Portable objects and replay semantics

Use one initial object family, a portable power cell, and a compatible socket that latches a linked door on insertion. Each cell has a stable room-local ID and precisely one state: at a point on the ground, held by one avatar version, or installed in one socket. Each avatar can carry one cell. Ground cells are interaction targets and avatars can walk across them. Cells exert no pressure on plates and have no effect on doorway occupancy. Existing plates and floor relays still respond to avatar occupancy automatically. The socket holds its door open after installation during that course of events. Rewinding restores object locations, holders, and installations with the room snapshot. Restart returns all cells and sockets to their authored starting state.

Resolve one Space edge at the end of movement. A fully contained live avatar has machine priority. It can rewind with empty hands. If carrying, the cue tells it to step outside and drop or use the cell. Outside the machine, Space picks up a reachable ground cell for an empty-handed avatar. For a holder it installs at a compatible empty socket in reach, or places the cell at its feet if the floor is clear. An unavailable action leaves the state unchanged. A stable selection rule handles more than one reachable target. The cue and action use the same selection. This control set lets players exchange a cell through a deliberate drop and later pickup while keeping rewind activation distinct.

Each successful pickup, drop, or install is recorded at its original boundary with the object and destination, where applicable. Replays repeat those actions against the current room. An unavailable required cell, occupied carrier or socket, or invalid drop breaks the timeline and identifies the replay and object or blocker. Earlier effects from that boundary remain staged until all required actions pass. A change that still permits the recorded action is valid. Apply recorded actions in avatar ID order, then the live Space object action. Derive door state for the next interval after those actions. A denied live action has no timeline penalty. A valid live exit still ends the attempt after checking required events through that boundary. At a rewind, reconstruct historical ownership with the historical version IDs. The newly controlled avatar starts empty-handed. Backing out of a branch never creates a second copy of a cell.

### Campaign expansion

Keep the first ten rooms as the existing teaching sequence. Add the following ten briefs in order. Each room must have an executable solution, introduce a useful decision or combine established rules in a new way, and communicate its goal through the layout and cues. Verify each required interaction with a blocked route or a counterexample. Use a short player review for clarity and timing. Record the evidence per room and bring borderline rooms and any proposed cut to the project owner. Publish the verified campaign length consistently in the HUD, checkpoint handling, and final completion checks.

| Room | Puzzle decision |
|---|---|
| 11. Power Up | Pick up a cell and install it at the matching socket to open the only exit route. |
| 12. Matching Circuit | Read two distinct cell and socket markings and complete both circuits before leaving. |
| 13. Handoff | Record a cell drop at a marked exchange point, then have the live avatar pick it up after the replay leaves. |
| 14. Return Service | Take a one-way branch to deliver power and use a separate return corridor to reach the machine. A replay powers the gate while the live avatar takes the crossing route. |
| 15. Power and Pressure | Install a cell to open one barrier, then use a replay on a remote plate to cross a second barrier. |
| 16. Timed Delivery | Get a cell through a periodic shutter, install it, and plan a return route around the shutter phase. |
| 17. Bridge Relay | Hand off bridge occupancy while moving a cell into a remote socket, then leave by a separate route. |
| 18. Two Deliveries | Coordinate two recorded deliveries of distinct cells and preserve both routes. |
| 19. Keep the Route Clear | Arrange a relay-assisted shortcut for the live avatar while preserving access to a cell and passage for an earlier courier. |
| 20. Last Light | Combine a recorded handoff, a remote plate, and a timed final crossing in one readable sequence. |

### System verification

| ID | Requirements | Observable pass condition |
|---|---|---|
| S14 | R30, R19, R22 | Advance to a middle room. R during play and after a contradiction starts the same room cleanly. Refresh and reopen from the same site and browser profile. Attempt objects, inventory, and recordings reset with the room. Verify final room, invalid saved ID, and storage failure behavior. |
| S15 | R31, R33, R15, R18 | At supported desktop sizes read each distinct machine duration before activation, with a live avatar inside and with replays nearby. Check that the Destination row is absent, the signed countdown still works, and measured rewind matches the displayed duration. |
| S16 | R32, R17, R19 | With keyboard input, use Space to pick up, use, and drop a cell, and to activate the machine with empty hands. The prompt matches the result. A held key acts once. Verify machine priority and R during an object attempt. |
| S17 | R34, R11, R16, R21–R22 | Clear a socket puzzle and hand a cell from a replay to the live avatar. Rewind through pickup, drop, and install and validate ownership for positive and pre-entry time. Change a cell location to prevent a recorded action and verify a freeze with object attribution. Allow a compatible change while active recordings continue. |
| S18 | R35, R03–R04, R14, R26 | Clear the verified expanded campaign and verify the final room, count, and saved progress. Exercise the use of all distinct level decisions. Review new rooms for teaching sequence, timing, and alternate routes before release. |
| S19 | R29, R30, R33, R35 | Serve the compiled package under a repository path, load and resume an advanced room, and complete the campaign with the keyboard. Check the site’s checkpoint key is isolated from other project paths on the same host. |

## 10. Post Second Playtest system design

This section defines the R36–R41 target and takes precedence over earlier cardinal-only movement, desktop-only support, 12-unit speed, interior entry/exit placement, and immediate room advancement. Earlier sections retain the baseline puzzle and timeline rules. These contracts govern the implementation. Automated results are recorded in SystemTesting.md. Physical mobile-device verification and human playtesting remain pending.

### Movement and mobile controls (R36–R38, R41)

Enable arrows and physical W/A/S/D keys together at startup. Combine aliases per axis so releasing W while Up remains held keeps north active. Opposing directions cancel on that axis. Two perpendicular directions produce diagonal movement. Use 18 world units per tick at 60 Hz, which increases the current 12-unit cardinal speed by 50 percent. Normalize diagonals to the same total speed, with fixed-point rounding within 0.01 percent. Keep full-path collision and pair sweeps, including diagonal corner approaches. Stop the entire move at first obstruction for this release, with no wall sliding. A diagonal through a one-way passage is legal only when its normal component follows the arrow.

Use an on-screen left-thumb virtual joystick with an eight-direction output and a central dead zone. Provide right-side Interact and Restart buttons, supporting movement and interaction with different fingers simultaneously. Interact uses the same contextual rules as Space. Restart is available during failure and transitions. Keyboard input remains available on touch devices. Combine keyboard and touch axis intents, clamp each to −1, 0, or 1, then normalize. Release touch intent on pointer cancellation, focus loss, and transitions. Held interaction requires release before another action.

Fit the entire room and controls in portrait and landscape layouts without covering playable floor. Move status below or beside the room according to available space. Account for safe-area insets, use touch targets at least 48 CSS pixels square, and keep machine duration, live identity, inventory and failure cues readable. Resize and orientation changes preserve the attempt. The supported mobile target is current iOS Safari and Android Chrome. Verify real touch behavior during the testing phase.

The virtual joystick is a selected control convention. An example of this established touchscreen control appears in the [Godot virtual joystick documentation](https://docs.godotengine.org/en/stable/classes/class_virtualjoystick.html). Snapback continues to use its browser runtime.

### Edge doorways and presentation transitions (R39)

Every shipping room has an entry and exit doorway on an outer map edge. Preserve stable room IDs, checkpoint identity, and progression order while adapting geometry and intended routes. Each doorway has an inward normal and an aperture wide enough for the full avatar. Only the designated entry and exit openings interrupt the outer boundary.

At room load, restart, or checkpoint resume, show the avatar moving inward from fully outside to its canonical entry pose, fully inside with a four-world-unit margin. Use a 0.3-second presentation animation. Freeze the room at tick zero until it finishes, then enable gameplay. The canonical entry pose is the original avatar's tick-zero pose for recordings. Historical births at tick zero use that pose directly. Rewind does not replay the introductory animation or advance the room clock during it.

The human confirmed that reaching the exit locks in success immediately. Apply existing contradiction precedence through the successful exit boundary. Then freeze gameplay and discard later replay obligations while a 0.3-second presentation animation moves the live avatar outward until its entire body clears the edge. Advance the room or show final completion after the animation. Save the successor checkpoint only when the successor becomes active. Refresh during walk-off therefore reloads the exiting room. Restart during either animation starts a fresh entry animation in the currently active room. Input and wall-clock catch-up from an animation cannot leak into gameplay.

### Visual wet paint (R40)

The human confirmed that paint is a visual aid. Place a clearly marked wet-paint patch on a required route in one existing campaign room, preserving its stable ID and the campaign count. Use Power Up, the first cell/socket teaching room, with paint between the entry and the cell bay. Keep both its intended puzzle route and a return through paint traversable.

Each avatar starts with zero paint. Positive footprint overlap with the patch fills paint to 100 percent. While overlapping it, keep the value at 100 and reset the footprint distance accumulator. After leaving, emit a footprint every 64 world units of actual traveled distance, alternating feet. Each emitted footprint consumes one percentage point. Standing still consumes none. A continuous departure produces exactly 100 prints before depletion. Re-entering refills and starts a fresh spacing interval. Marks persist until rewind, restart, or room change removes them through the corresponding room history.

Live and recorded avatars both carry paint. Derive paint from their resolved routes and the current world, allowing a valid replay to acquire different visual paint after a compatible world change. Footprints never block movement or trigger puzzle objects. Paint amount, residual distance and foot parity are restorable per-avatar state. Rewind restores historical marks and historical avatars' paint. A newly controlled version starts empty at the machine. Prehistory has no marks or paint. Render marks under avatars with enough contrast to see the route while keeping puzzle symbols and failure highlights readable.

### Planned system verification

| ID | Requirements | Observable pass condition |
|---|---|---|
| S20 | R36–R37, R41, R11, R16 | Both key sets work immediately, including mixed aliases, opposing keys and diagonals. Cardinal travel is 18 units per tick and diagonal magnitude matches within 0.01 percent. Verify walls, narrow corners, passages and crossing replay paths without tunneling. |
| S21 | R38, R18–R19, R29, R32 | On iOS Safari and Android Chrome, play a rewind and cell puzzle using joystick, simultaneous Interact and Restart. Check portrait/landscape, safe areas, release/cancel, focus loss, resize, readable cues and static repository-path loading. |
| S22 | R39, R14–R17, R30 | Every campaign room has edge doorways. Entry takes 0.3 seconds and ends fully inside. Tick zero and input begin afterward. Success locks at exit, later contradictions cannot undo it, walk-off clears the screen before advancement, and the final room completes once. Verify restart and refresh during both transitions and rewind across tick zero. |
| S23 | R40, R11, R15, R17, R19, R21 | In Power Up, fill at the patch, leave exactly 100 distance-spaced prints, stop at zero, refill, and repeat with replays. Verify stationary/diagonal/clipped travel, rewind restoration, empty new live inventory of paint, and clean restart without changing puzzle outcomes. |
| S24 | R03–R04, R20, R35, R37, R39, R41 | Re-author and verify a full intended solution for every retained campaign room at the new speed and with diagonal shortcuts and edge doorways. Preserve the one-replay then two-replay teaching order, item timing and safe crossing margins. Record route changes and unintended bypasses for correction during implementation/testing. |

Detailed component and unit designs must trace S20–S24. Coding and the later unit → component → system verification run each begin when requested by the human under [AGENTS.md](AGENTS.md).

## 11. Post Third Playtest system design

Section 12 supersedes the empty-hands restriction and the object-only time machine in this baseline. S27 retains its reach and pulse coverage under the new interaction rule. S28 remains evidence for the prior release.

### Campaign selection and numbering (R43, R45)

Provide a responsive Levels grid accessible during play and after completion. Each tile shows its campaign number, title, and progress state. Display consecutive one-based numbers in campaign order in both the grid and the room HUD. Use stable room IDs for stored data. The human confirmed that clearing a room unlocks its immediate successor in campaign order. Level 1 and previously cleared rooms are also available in normal mode. Grid layout and orientation do not affect unlocks.

Enable playtest access for this cycle. Tiles still indicate their normal locked or unlocked state, but any tile starts a fresh attempt with the regular entry animation. Opening or dismissing the grid preserves the current attempt and pauses gameplay while it is open. Selecting a tile replaces the attempt. Track the active checkpoint separately from cleared rooms so launching a locked room via playtest access does not mark it cleared or unlock its neighbors. Preserve automatic campaign advancement and refresh resume for playtest. In normal mode, advance automatically only if the successor is available. Keep path-scoped storage and recover from missing, corrupt, or denied storage. Preserve legacy room checkpoints for playtest resume without treating earlier rooms as proven clears.

### Machine reach and rewind feedback (R44, R46)

With empty hands, Space or Interact can activate when at least half of the controlled avatar's gameplay footprint is inside the avatar machine's visible box. Measure overlap by area, including diagonal corner approaches. Give the booth a persistent ready glow and show the interaction cue from the same predicate used to activate. Retain the held-cell restriction and action priorities for the avatar machine. Keep the exact eligible pose as the activation and rewind landing position, including edge activations. Frozen timeline failures retain their existing priority. Recorded terminal actions must remain valid at the new threshold.

After a successful avatar rewind commits, apply one smooth 300 ms tint pulse to the entire room viewport over the restored scene. Keep input and simulation running. Fade smoothly up and down at low opacity so players can still see the room. Use a gentler peak for reduced motion. Skip the pulse on invalid actions and failed rewinds. A new rewind restarts the pulse. Restart and room changes clear it.

### Paint, machine placement, and edge gaps (R42, R47, R49)

Keep the visual paint in Power Up and add two more paint rooms. Use Return Route to make the route through the wall easier to see and Bridge Relay to show the approach and return paths. Keep paint outside transition corridors and machine boxes. Paint remains visual and follows the existing history rules.

Vary the avatar machine placement in at least two rooms from its usual entry-side position. Author a recessed machine bay in Return Route that requires going around a wall and an approach beyond a bridge in Bridge Relay. Verify a legal first trip, rewind landing, repeat visits, and an intended solution with the new location. The Bridge Relay approach must have a legal return or escape route consistent with the collapsing bridge. Retain campaign IDs and the early teaching sequence. Adjust room-specific timing and hints when the route changes.

Draw an actual perimeter wall with openings at the authored entry and exit. The openings remain open across the full wall depth. Use small markings on the wall beside them if needed for direction and recognition. Keep the internal triggers invisible on the floor. The entry and exit animations pass through the rendered openings. Preserve immediate success on reaching the exit, entrance timing, and the restriction against walking off-map outside those animations. Preserve all intended gates when cutting openings, including Timed Delivery's north exit.

### Object-only time machine (R48)

Place a distinct object booth in at least one puzzle. The live avatar uses Interact with a compatible held object in reach. Make accepted objects, availability, and the result readable before activation. The human confirmed that the booth sends the original item. Preserve its ID and type and maintain one authoritative location for it. Use one successful send per booth per attempt as the initial usage limit, with availability restored on restart. Stage the operation with timeline and item changes so a contradiction or rejected activation cannot partially consume the use or move the object.

The human confirmed that the sender stays in the present and uses the avatar machine separately to retrieve the item. In the initial puzzle, the object booth sends a matching cell to a marked tray three room seconds before activation. It accepts the cell only if the sender carried it continuously from that earlier tick through the send and the tray was clear at the earlier tick. The send removes the cell from play immediately and displays its destination time. Walking to the avatar machine advances the present normally. Before the first retrieval rewind, the avatar machine shows whether its destination reaches the arrival time. A rewind that would land after that time is unavailable while the transfer is pending.

When the avatar rewinds to or before the arrival, the transfer becomes part of the replayable attempt. At the arrival boundary the cell moves from the recorded sender's inventory to the tray under its original ID. The sender's path continues. On reaching the recorded send the past avatar confirms the already registered transfer without touching or duplicating the item. Before arrival the item can still be carried as recorded. Changing the sender's ownership or blocking the tray at arrival breaks the timeline with an item or tray highlight. Rewinding again can cross the arrival boundary and replay the transfer. It cannot replenish the booth's one send. Restart clears both the usage and the transfer.

Add one teaching room after ordinary cell and avatar rewind mechanics have been introduced. Give the player a clear carry route long enough to satisfy the three-second condition and keep the booths close enough that an indicated rewind reaches the arrival with time to retrieve the cell. Use an item gate that cannot be solved by directly carrying the original cell to its socket. Provide a readable route after retrieval and room restart guidance if the player waits past the retrieval window.

### Planned system verification

| ID | Requirements | Observable pass condition |
|---|---|---|
| S25 | R42, R47 | Power Up, Return Route, and Bridge Relay show paint trails without affecting puzzles. Clear the revised machine rooms through their intended wall and bridge approaches, with repeat rewinds and no gate bypass. |
| S26 | R43, R45, R30 | Keyboard and touch can open the numbered grid, resume an unchanged attempt, and launch a fresh selected room. Verify successor-only unlocks, normal and playtest access, persisted clears, legacy checkpoints, and denied storage. |
| S27 | R44, R46, R11, R16 | Activate at the half-overlap threshold. Below the threshold the machine cue and action both stay inactive. Verify held cells, corner approaches, exact rewind landing, valid replay termination, and one smooth room pulse per committed rewind without a time pause. |
| S28 | R48, R11, R16, R34 | Complete the teaching room via send, separate avatar rewind, and tray retrieval. Verify send leaves the current tick sequence and avatar intact, arrival is three seconds earlier, no duplicate exists, a late rewind is rejected, a repeat rewind replays arrival without replenishing the booth, and interrupted ownership or a blocked tray freezes with attribution. Restart restores the original room and usage. |
| S29 | R49, R39, R14 | On desktop and touch layouts, verify visible wall gaps, aligned entry and walk-off, no visible trigger rectangles, and no unintended exits or gate bypasses. Clear all retained rooms. |

## 12. Post Fourth Playtest system design

### Mobile recovery and signed room clock (R50, R51)

Reproduce the reported mobile failure first on a physical Google Pixel in Chrome, as confirmed by the human. The exact model, Chrome version, URL and symptom are unreported. Capture them and test both the released repository-path page and an equivalent build served under that path. Trace page load, control visibility and pointer input through the first playable tick and visible movement before choosing a fix. Recheck physical iOS Safari as the other supported mobile target. Desktop emulation can help isolate defects and cannot establish a physical-device pass.

The room and controls must fit in portrait and landscape. The joystick supports continuous movement and a second finger can use Interact while moving. A release, pointer cancellation, losing foreground, rotation, or opening Levels leaves no stuck movement. Restart works during play and from failure. Verify touch interaction with machine, cells, portals and the level grid as well as desktop keyboard operation.

Place a compact, legible clock in the top HUD on desktop and mobile. It shows the controlled avatar's current room timeline tick at 60 ticks per second. Entry displays 00:00 and play starts at 00:00. Format nonnegative values as elapsed whole seconds rounded down. Before zero, prefix a minus sign and round the magnitude up to the nearest second so the last negative tick shows -00:01. Minutes have at least two digits and can exceed 59. On a committed rewind the clock immediately shows the landing time. Pausing in Levels and a failure freeze hold the visible time, and walk-off holds the success time. Restart and room changes reset it to 00:00.

### Level authoring (R52)

Provide one readable source definition per production room and one explicit campaign order. Keep geometry and puzzle wiring together by room, use stable readable IDs and shared defaults for common settings, and keep authored coordinates and durations in documented human units. The authoring path is to edit a room or copy a small existing room and register its ID. Provide a concise guide to making those edits, launching the room from Levels and interpreting validation errors. Editing geometry or puzzle connections requires no changes to simulation code. Keep existing campaign IDs and progress. Versioned verification fixtures may retain the previous release independently.

### Pits and moving platforms (R53, R54)

Show visible pits with clear shores and distinct platforms. Crossing onto unsupported pit space kills the live avatar and freezes the attempt at the fall with the pit and avatar identified. Restart starts the room cleanly. A past avatar that falls because a recorded route lost support breaks the timeline with the same attribution. Entering a pit is evaluated along the path so speed or diagonals cannot skip the hazard. Failure at or before the exit boundary precedes success. A previously committed exit remains final.

A platform follows a predictable authored route between two stops. Some run continuously and others run while an authored pressure plate is held. Releasing the plate stops the platform at its current position and pressing it resumes in the same direction. Bounds, speed, direction and enabled state are deterministic across rewinds. The pre-entry world holds platforms at their initial positions until tick zero. An avatar can step onto the deck, ride while idle, walk on it and step off onto nearby floor. Use the feet position at the footprint center to determine support. A deck and a facing shore may bridge a gap of at most 32 world units, equivalent to two pixels at a reference scale of 16 pixels per tile. Only the strip between their facing edges counts as supported, and only while the deck remains within that gap distance. Zoom does not change the tolerance. Walking elsewhere off the deck over the pit causes a fall. A held item rides with its carrier. For the initial rooms keep ground items, sockets and portals on fixed floor.

Introduce a pit room that teaches the hazard and boarding a continuously moving platform before a room where a past avatar must hold a remote plate while the controlled avatar boards and rides. Keep room starts, machine landings and exits on safe floor. Use independent lanes whose platforms and carry corridors are clear of solid obstacles. Preserve the earlier campaign teaching sequence, stable room IDs and retained solutions.

### Carrying an item through avatar rewind (R55)

The same half-overlap cue and Interact action work with either empty hands or a held item. A successful rewind brings the held item to the new live avatar immediately and keeps the historical version in its recorded ownership or position. The human confirmed that these versions may coexist. They have the same item type and distinct timeline identities. The past avatar must reach its rewind holding the specific version it departed with. That version then leaves with the past avatar at the recorded terminal, while the version brought back remains in play. Versions introduced by previous rewinds reappear with their corresponding avatars when replaying from before their arrivals. Rewinding empty-handed introduces no item. Taking or installing the wrong version can prevent a recorded action and break the timeline. Rejected rewinds commit neither a new avatar nor a new item. Restart resets all versions.

### Object portal (R56)

Replace the object-only time machine in the existing teaching room with a visually linked, one-way portal pair and rework the route to require moving a cell through it. Keep the room ID for saved progress and update its displayed name and hints. When in range of the input, Interact with a compatible held item moves that exact item to a marked output on the same room tick as the action. The avatar stays in place and keeps playing. An empty hand, incompatible item or obstructed output leaves ownership and location unchanged and shows why. A portal is reusable when the output is clear. Landing there never triggers another transfer automatically.

The portal change is ordinary room history. Rewinding across a transfer restores the earlier location and lets the recorded avatar perform the same transfer at the original time. If the recorded item, input reach or output clearance no longer permits that action, freeze with portal or item attribution. No timer, past arrival, separate retrieval rewind or attempt budget applies to the portal.

### Planned system verification

| ID | Requirements | Observable pass condition |
|---|---|---|
| S30 | R50, R38, R29 | Record reproduction and results on physical Pixel Chrome and iOS Safari. Use portrait, landscape and two fingers to move, interact, rewind, transfer and restart. Check Levels, touch cancellation, returning to the page and repository-path loading. Record unavailable devices as unverified. Recheck desktop keyboard. |
| S31 | R51, R15, R39 | Observe 00:00 on entry, normal counting, the actual signed rewind landing, crossing zero, pause and resume, failure and exit holds, and restart. Check readability on desktop and both mobile orientations. |
| S32 | R52, R03–R04, R30 | In a disposable copy, follow the guide to change an existing room, add a room and launch it through Levels. Check a broken reference yields a room and field diagnostic. Verify retained IDs, progress and all intended campaign routes. |
| S33 | R53–R54, R11, R16, R19 | Fall into a pit and restart, cross an always-moving platform, and solve the remote-plate room by rewind and riding. Exercise boarding tolerance, early step-off, rewind during travel, plate release and resume, and a failed past ride with pit or platform attribution. |
| S34 | R55, R44, R46, R11, R34 | Rewind while carrying a cell and observe both versions, their separate ownership and the past version's retirement. Rewind again before an earlier birth and verify that version returns once. Check a changed terminal inventory, an empty-handed rewind, landing failure, and restart. |
| S35 | R56, R34, R11, R16, R21 | Transfer at the same room time, retrieve the same version, reuse the portal once clear and clear the redesigned room. Exercise wrong type, occupied output, restoration before and after transfer, a blocked recorded transfer, and restart. |

## 13. Reciprocal door teamwork design (R61–R62)

### 13.1 Triggered door behavior (R61)

Design decision from the selected concepts. A door can have a linked floor trigger beyond the first doorway and an ordinary return plate. Before that trigger is activated, the middle door is commanded open. Once any live or recorded avatar overlaps the trigger with its full collision footprint, its activation is latched for the current timeline branch. The middle door is then commanded open exactly while at least one linked return plate is held. Leaving or revisiting the trigger preserves the latch.

Use boundary occupancy, as with existing floor controls. Place the trigger across the full far-side lane so crossing the first door activates it. Require a trigger large enough to be sampled at walking speed. Draw its floor boundary and a control connection to the middle door so the transition has a visible cause. A marker in the doorway can trigger when the avatar's leading edge reaches it, before the entire body clears the first door.

Evaluate movement against doors at the interval start. At the next boundary, evaluate triggers and plates together, then derive the next door command. A trigger and return plate occupied on the same boundary leave the middle door commanded open. If it is commanded closed while occupied, retain its effective open state until every avatar clears it, following R24. A closed door continues to clip live movement and break an obstructed replay under R16. Merely being late to a plate while the replay is waiting safely does not cause a break.

The latch is authoritative puzzle history. Rewind restores the destination latch value before reconciling that boundary's actual avatar occupancy. A live avatar landing on a trigger may activate it at that destination. A future trigger event is recomputed from the changed branch. Trigger activation does not alter a sealed avatar path. Restart and room selection clear attempt-local trigger state. Negative time uses the same rules. Failed steps and rejected rewinds preserve the last committed state. R14 retains success after a valid exit boundary.

### 13.2 Room progression and bootstrap (R62)

Use distinct operator and helper lanes with visible controls and three doors A, B and C. On the original solo trip, the operator holds the plate for A, walks through initially open B, holds the plate for C, and reaches the time machine. Author walls and controls so reaching the machine requires visiting both plate stations. The helper lane remains unused on this trip, so B's trigger stays inactive.

After rewinding, the live avatar leaves the machine by a separate return route to the helper lane's start. The rewind duration and first plate hold must allow that journey. Replay at A admits the live avatar, whose crossing triggers B closed. The live avatar holds the return plate for B until the replay clears it. The replay then holds C open, allowing the live avatar to finish. The machine return route must provide no bypass of A, B's assistance requirement or C.

After You introduces the exchange in adjacent corridors. Put its return plate beyond A, with room to stop and see the replay approach B. Keep the trigger far enough before the replay's B crossing that failing to help blocks the recorded movement. Provide at least three seconds of spare response time beyond an ordinary intended route.

Hold That Thought follows After You in campaign order. Put the return plate in A's doorway, with the trigger positioned so the live avatar activates it while holding that plate. R24 keeps A open while occupied when the replay leaves its first plate. Walking straight through must release the return plate early enough to block the replay before it enters B. Waiting until the replay fully clears B makes the exchange succeed. The time machine return route and exit route must avoid avatar collisions at the handoff.

Record short briefs beside both room sources when implementation begins. Preserve the teamwork discovery and the intended sightlines. Playtests assess whether players look back, recognize whose turn it is to help, and become faster on repetition. These are human observations with no fixed retry-count pass criterion.

### 13.3 Planned system verification

| Scenario | Requirements | Observable outcome |
|---|---|---|
| S36 | R61, R11, R16, R19, R21, R24 | Show initially open B, trigger it from either avatar role, release and reenter the trigger, and operate its plate. Check simultaneous trigger and plate contact, doorway occupancy, contradictory replay attribution, signed-time rewind before/at/after activation, failed rewind and reset. |
| S37 | R62, R61, R04, R43 | Launch both rooms from Levels in the chosen order. Complete each solo preparation and one-rewind cooperative route. Omitting help must break the replay at B. In Hold That Thought, leaving before the replay reaches B fails and leaving after it clears succeeds. Check diagonal bypasses and return routes. Human playtests assess comprehension and faster repetition. |

## 14. Room editor design (R63–R66)

Automated verification passed. Human usability playtesting remains pending. [System results](SystemTesting.md#room-editor-system-verification-r63r66-s38s40)

### 14.1 Author and inspect a draft

Provide a separate desktop browser editor served by the local Snapback build. Start from a minimal playable room with bounds, edge openings, and an avatar machine, or copy an assembled campaign room. The copy starts with the walls and openings seen in the game. The editor owns its copy and makes no campaign writes. JSON is the handoff for integrating a room into source and placing it in the campaign.

Use a top-down map with an object palette, selectable shapes, and a property inspector. Create rectangular objects by dragging, move selected objects, and resize rectangles with handles. Place and move point objects with a pointer. Provide direct selection from an object list when shapes overlap. Display coordinates and dimensions in tiles. Snap pointer edits to a quarter tile and allow finer precise values in the inspector. Support every currently authored room object kind, including edge openings, triggers, and platform and portal endpoints. The inspector edits room identity and metadata, geometry, and object properties such as rewind duration and door links. Required room features can be repositioned or resized as applicable. Removal is available for optional objects. Generated boundary walls are reflected in the map.

Refresh the map during pointer edits and as valid numeric or property input changes. Use field-level feedback for incomplete or malformed input. Show structurally valid draft geometry even if a gameplay constraint fails, such as a plate pointing to a deleted door. Identify the affected field or object and block Play until the game validator accepts the draft.

### 14.2 Playtest and file exchange

Play starts a fresh isolated session of the validated current draft using the existing engine, runtime controls, and presentation. Restart begins another attempt in the same room. A win ends the playtest. The author can return to the editor at any time and resume with the same draft and selection. Playtests have no effect on campaign saves, unlocks, or selection.

Download an editable, versioned JSON file that captures one complete room, including exact authored geometry, IDs, links, and explicit edge openings. Allow downloading and reopening a structurally sound draft with outstanding gameplay validation errors. Reopening malformed or unsupported files reports the problem and retains the current draft. Creating or loading a replacement draft asks before discarding unexported edits.

### 14.3 Planned system verification

| ID | Requirements | Observable scenario |
|---|---|---|
| S38 | R63, R64 | Start a new room and copy a campaign room. Draw, move, and resize a wall, place and move a cell, and select overlapping objects from the list. Change geometry and a linked object's settings in the inspector. Confirm partial input is recoverable and a broken link is visible while the map stays editable. |
| S39 | R65, R64 | Fix the broken link and play the edited room. Confirm the changed wall blocks movement and the edited control operates its target using real game rules. Restart, exit successfully, and return to the original draft and selection. Verify campaign progress and active room are preserved. |
| S40 | R66, R63, R64 | Export a draft containing explicit edge doorways, precise geometry, and linked objects. Open it in a fresh editor and compare properties and playable behavior. Reopen a structurally valid draft with a broken link. Attempt a malformed and an unsupported-version import and confirm the active draft is preserved. |

## 15. Room editor follow-up design (R67–R70)

Automated verification passed. Human playtesting remains pending. [System results](SystemTesting.md#room-editor-follow-up-system-verification-r67r70-s41s43)

### 15.1 Map tools and closing doors

Offer a compact bank of labeled buttons for Select and move, Wall, Door, Plate, and Portable cell. Keep the full Map tool dropdown, including the Closing door tool. The buttons and dropdown show the same active tool and work with keyboard focus. Let the buttons wrap within the map toolbar.

To create a closing door, draw the doorway, then draw its trigger on the far side of the intended route. Show the unfinished doorway and prompt for the trigger. Escape, a tool change, or a completed draft replacement cancels unfinished placement. Once both shapes are placed, commit them together and select the door. Both remain editable in the map and inspector. Warn through draft validation about invalid geometry or links.

A closing door starts open. When a live or replay avatar reaches the authored trigger, the existing latch commands closure. Existing doorway safety keeps it open while occupied and closes it once clear. The trigger's placement defines the route that trips it. A door with no linked return plate stays closed for that branch once latched. An optional linked plate retains the existing reopen behavior. Rewind restores the latch at the destination and reconciles avatar occupancy. Restart begins with the latch clear. Existing rooms keep their authored trigger and plate behavior. Closing doors travel through JSON as the existing door and trigger records.

### 15.2 History and duplication

Provide Undo and Redo buttons with disabled states and support Ctrl+Z, Ctrl+Shift+Z, and Ctrl+Y in the editor. Keep the latest 20 committed draft edits. A drag, a completed inspector editing session, removal, completed closing-door placement, and paste each count as one action. Restore the exact draft and the corresponding selection when stepping through history. A new committed edit after Undo clears Redo. A new, copied, or imported room starts its own history. Play and Back, and downloading, preserve history. Dirty state continues to compare the current draft with the last saved or opened snapshot.

Ctrl+C copies the selected repeatable map object and Ctrl+V inserts a copy with new IDs and selects it. A copied closing door carries its trigger, whose target becomes the new door. Independent linked objects keep their existing target IDs. Preserve shape and settings, and translate geometry and absolute child points by a quarter tile in each axis. Start down and right, then try the other diagonal directions in a fixed order if the result would exceed room bounds. If none fit, report that placement could not fit. Keep gameplay diagnostics available for invalid pasted placements. Use editor-local copy state scoped to the current draft. Text fields retain browser text editing shortcuts and playtest input retains its normal behavior.

### 15.3 Planned system verification

| ID | Requirements | Observable scenario |
|---|---|---|
| S41 | R67 | Select common tools by button and a less common tool in the dropdown. Check mutual selection feedback, creation, and return to Select and move using both mouse and keyboard. |
| S42 | R68, R24, R61, R65–R66 | Draw a door and far-side trigger without a plate, export and reopen the draft, then play through it. Observe an initially open door, safe closure after crossing, blocked return, rewind restoration, and restart. Repeat with a return plate and check that an existing triggered room still plays. |
| S43 | R69–R70, R63–R66 | Undo and redo at least three mixed edits. Verify branching, selection and save-state behavior. Copy and paste a regular object and a closing door. Check offset, fresh IDs, paired trigger target, one-step undo, text shortcut behavior, and a new history after draft replacement. |
