# Snapback system design

**Status:** Post-demo system design for review  
**Requirements baseline:** [Requirements.md](Requirements.md), R01–R29 and the six Post First Playtest bullets mapped to R30–R35 below

**V-model stage:** System and architectural design, paired with system verification and subsystem integration planning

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
