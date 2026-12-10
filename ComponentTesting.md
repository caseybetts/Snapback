# Snapback component testing report

## Room editor follow-up component run (R67–R70)

After the passing unit suite, the full component suite passed **74 checks with zero failures or skips**. The five focused checks exercised map placement and cancellation, map and inspector data edits, and copying, exporting, reopening, and launching a linked door and trigger. The session check verified occupied closure deferral, closure after clearance, rewind, and restart.

The fixture now disposes map listeners before restoring the mock browser window. The runtime fixture uses a clear trigger location, completes the entry animation before stepping, and accounts for trigger activation when the authored entry overlaps it. The focused and full runs passed after the fixture corrections. Browser verification covers the editor's history controls, dirty state, and keyboard shortcuts.

[Editor follow-up component checks](component-tests/editor-followup.component.mjs)

## Room editor component run (R63–R66)

**December 10, 2026.** Following the passing unit suite, the full component suite passed 69 checks with zero failures or skips. I36–I38 exercised shared draft geometry and diagnostics, the validated draft's fixed-point geometry and restart behavior in a fresh session, and JSON preservation of authored coordinates, links, optional settings, and explicit openings.

The first I37 fixture compared the draft wall against a generated boundary wall. The revised fixture checks the authored wall by ID, compares scaled runtime coordinates, and completes the entry animation before stepping. The editor component checks passed 3/3 on retest, followed by the full suite. Browser lifecycle and campaign isolation are checked at the system level.

[Editor component checks](component-tests/editor.component.mjs)

## Reciprocal door component run (R61–R62)

**Run date** December 9, 2026

**Result** 66 passed, 0 failed, 0 skipped. The full unit suite passed before this component run (189 passed, 0 failed).

The first aggregate exposed a real history-copy defect: saved rewind snapshots dropped `activatedDoorTriggerIds`. `copySnapshot` now preserves the immutable trigger-ID list. The regression cases verify that the branch history retains the latch as well as the effective door state. The initial aggregate also found six stale component fixtures after campaign updates; their module count, Power Up room pack, and route/ownership assumptions were corrected, then the entire aggregate passed. A terminal-retirement fixture initially supplied a moving-path timing marker for a stationary replay; correcting it to a stationary interval made the intended component scenario valid.

| Check | Result |
|---|---|
| I33 / S36 | Rewind snapshots before, at, and after threshold activation produce the expected latch and door state. A negative-time landing starts from empty prehistory. A live landing whose footprint reaches an adjacent, non-overlapping threshold latches it. `simulateStep` attributes a blocked replay to the closed target door; boundary sampling includes a newly born replay and excludes a replay retired at that boundary. |
| I34 / S36 | A rejected landing leaves history, tracks, the live recorder, and rewind pulse unchanged. Restart and room selection seed fresh latch state. |
| Regression coverage | All previously established component scenarios passed, including campaign routes, browser packaging, mobile input, paint, clock, object transfer, and progression. |

Reproduce after the unit build with `node --test --test-isolation=none --test-reporter=tap component-tests/*.component.mjs`. New reciprocal-door coverage is in [reciprocal-door.component.mjs](component-tests/reciprocal-door.component.mjs) and [reciprocal-lifecycle.component.mjs](component-tests/reciprocal-lifecycle.component.mjs).

## Post Fourth Playtest component run (R50–R56)

**Run date** December 8, 2026

**Result** 60 passed, 0 failed, 0 skipped. The full unit suite passed before component verification and passed again after the platform state fix.

The first pass of the 49 retained cases reported 12 failures. The fixtures omitted item state, expected the former empty-hands rule, served only flat module names, used the old item failure text, dispatched pointer release to the wrong listener, or expected a failed rewind to append an activation boundary. Updated those fixtures. Removed obsolete I26 booth semantics. The new I30 check also found empty platform state attached to ordinary rooms. The runtime now allocates that state only when a room has decks.

| Check | Result |
|---|---|
| I27 | Pointer ownership, movement with a second-pointer action, cancellation, capture fallback, rotation, blur and Levels were verified through the real host and input queue. The packaged module graph resolved beneath the repository and local prefixes. |
| I28 | Entry starts at 00:00. The display follows the committed rewind tick, holds in Levels and on failure, and resets on restart. |
| I29 | The production registry and a new tile-authored room passed the shared loader. Existing order and IDs were preserved, geometry scaled once, and bad references identified the room and field. |
| I30 | Both platform routes rode and cleared, the plate route restored pre-entry state, and a changed deck trajectory produced an attributed replay failure. Restart restores the initial deck positions. |
| I31 | A carried rewind introduced an independent version, preserved the past holder, and survived another branch. A wrong version at a recorded terminal froze before consuming either item. |
| I32 | Production preserves item identity through a portal transfer. A separate room replayed reuse of the same input and output and restored history before and after both sends. An occupied output rejected a live send and froze a recorded sender with portal attribution. |

Reproduce with `node --test --test-isolation=none --test-reporter=tap component-tests/*.component.mjs` after the build and unit run. See [fourth playtest component cases](component-tests/post-fourth-playtest.component.mjs) and [conflict cases](component-tests/fourth-playtest-conflicts.component.mjs).

## Post Third Playtest component run (R42–R49)

**Run date** December 7, 2026

**Result** 52 passed, 0 failed, 0 skipped. The full unit suite passed before the component run.

| Check | Result |
|---|---|
| I23 | The host renders numbered tiles with separate lock and clear states. The modal pauses fixed steps, restores focus, rejects stale entry acknowledgments, and starts one fresh selected attempt. The current room and completion set persist separately. |
| I24 | An accepted rewind publishes an attempt-scoped pulse signal. Simulation keeps stepping and restart resets the signal. |
| I25 | Power Up, Return Route and Bridge Relay clear and leave tracks. Canvas wall fills stop at the opening intervals. |
| I26 | Sending leaves the avatar in the present. Exact landing places one original cell on the tray and permits pickup. Late retrieval leaves the pending transfer intact. Earlier landing followed by blocking the tray freezes with transfer attribution. Restart resets the attempt and booth budget. |

The initial aggregate passed 46 of 51. The browser fixtures needed a location and a focus model, the synthetic transfer room needed a valid hint and scaled positions, and the Power Up successor check needed to follow the current campaign order. The new blocked-tray scenario brought the final suite to 52.

Reproduce with `node --test --test-isolation=none --test-reporter=tap component-tests/*.component.mjs` after the unit build. New cases are in [postplaytest.component.mjs](component-tests/postplaytest.component.mjs).

## Post Second Playtest component run (R36–R41)

**Run date** December 7, 2026

**Result** 46 passed, 0 failed, 0 skipped.

The initial component run passed 36 of 39 earlier checks. Harness event targets and expected text/movement were updated for the new controls, eight-direction input and entry status. Earlier exact room routes use the pinned first-playtest content fixture with the production components.

component-tests/second-playtest.component.mjs adds I18–I22 coverage against current production assets. A fake-clock browser host verifies the 299/300 ms entry boundary, held WASD after time rebasing, diagonal recording, simultaneous joystick/action pointers, cancellation and focus cleanup, hidden-time suspension and stale callbacks after Restart. Session integration verifies frozen success, exactly-once room advancement, paint projection, clean pre-entry rewind and restart. All 20 current room solutions also run with cell installation assertions.

Reproduce with `node --test --test-isolation=none --test-reporter=tap component-tests/*.component.mjs` after the unit build.

The system run found that the final completion HUD waited until the next animation frame. The host now redraws immediately after acknowledging a completed presentation phase. A regression check asserts that the finishing frame shows Escaped. All 46 component checks passed again after this fix and the system-phase label/mobile layout changes.

This run checks how the ten Snapback components work together. The I01–I09 scenarios come from the [component design](ComponentDesign.md). Unit results remain in the [unit testing report](UnitTesting.md).

**Run date** November 29, 2026  
**Result** 25 component tests passed across all nine scenarios and all ten components. No tests failed, were skipped, or were cancelled.  
**Issues found** 0 confirmed application issues. The TypeScript build and all 66 existing unit tests passed. File hashes confirmed that application code, page assets, build configuration, and unit tests were unchanged.

## Method

The suites import the compiled application modules. Browser driver cases substitute the clock, event source, and drawing surface. Input, session, simulation, and presentation still run together. The timeline and collision cases use the real stores and simulation. They inject fixtures when normal play cannot produce an invalid recording or a missing history snapshot.

The progression suite drove both authored rooms from start to finish with the reference input schedules. It also checked the doorway boundary with one replay missing, the difference between a live exit and a recorded exit, and a win followed by a replay conflict in a control run.

Three Luna agents authored the host, timeline, and collision suites. The progression checks and the combined verification run exercised all four suites together.

## Results by suite

| Suite | Scenarios | Passed | Failed |
|---|---|---:|---:|
| [Host and input](component-tests/host.component.mjs) | I01, I05, I07 | 4 | 0 |
| [Timeline and replay](component-tests/timeline.component.mjs) | I02, I03, I08 | 6 | 0 |
| [Collision and puzzle interactions](component-tests/collision.component.mjs) | I04, I09 | 10 | 0 |
| [Room progression](component-tests/progression.component.mjs) | I06 | 5 | 0 |
| **Total** | **I01–I09** | **25** | **0** |

## Scenario evidence

| Scenario | Components | Observed result |
|---|---|---|
| I01 Load, move, and activate | C01–C04, C07–C10 | The page included keyboard controls, the Canvas drew the live avatar, and the HUD showed the rewind preview. Timestamped arrows produced one cardinal direction per tick. Entering the machine did not rewind. A Space press during a frame with several due steps produced one rewind, and holding the key produced no second rewind. |
| I02 Restore and replay | C04–C10 | A rewind restored the held plate and open door at tick 160 and kept the live avatar at its machine pose. Every replay interval and retirement matched the sealed track. The next rewind used the changed course's state at tick 1060 and preserved the first sealed track. An occupied landing froze at the destination with both avatars identified. |
| I03 Rewind before entry | C04–C07, C10 | The second rewind landed at −12 s. The machine replay appeared at −4 s and retired at −2 s. The original entered at zero and retired at +6 s. The countdown and live control continued on schedule. Occupying the machine at the −4 s arrival froze the timeline and identified the blocker. |
| I04 Doors and collision priority | C04, C06–C10 | Live and replay occupants kept an open door from closing. Clearance let it close unless a plate was pressed again. Changing a separate door did not interrupt playback. Impact with an already-closed door broke a replay. A shallow graze passed, while direct contact took priority over a live exit or activation. |
| I05 Restart | C01, C02, C04–C06, C10 | Restart ran even with no step due. From play or a frozen state it restored the room and clock, cleared tracks and queued commands, and removed the failure display. |
| I06 Teach and advance | C03, C04, C07, C09, C10 | The Crossing cleared with one replay and Double Lock with two. Either gate half blocked the tested route with only one replay. A control run showed the pending replay hitting a door one tick after the win boundary. The win remained final in the run where the player reached the exit. A recorded avatar at the exit did not complete the room. |
| I07 Frame cadence | C01, C02, C04, C06–C08 | Timestamped input under single-step frames and a batch produced identical paths, including the stationary remainder after half-tick clipping. In both cadences the replay crossing froze the scene at `5/8` of the collision tick. |
| I08 Prehistory and invalid history | C03–C07, C09, C10 | Empty prehistory held no plates. The original entrant opened the door again at zero. An exact seek restored stored tick −322. Removing that snapshot produced a history diagnostic and left the old branch and sealed tracks intact. |
| I09 Frozen scene and participant IDs | C04, C06–C10 | A wall stopped a blocked replay at first contact. Two recorded paths froze at their fractional crossing and identified the expected participants. A clipped replay resting flush against a wall stayed legal. |

## Findings and scope

No product issue was reproduced. Expected timeline breaks and the injected history diagnostic were successful checks of failure handling. Fixture mistakes corrected during authoring were confined to the test files.

Before SYS-01 was addressed, the reference route through The Crossing entered the open door with an 83-tick delay, about 1.38 seconds at 60 Hz. An 84-tick delay clipped movement at the closed door. The updated timing and playtest status are in the [system testing report](SystemTesting.md).

## Reproduce

Run these commands from the project folder:

```sh
npm run build
node --test --test-isolation=none --test-reporter=tap "component-tests/*.component.mjs"
```

The suites ran on Windows with Node.js v26.13.0. Use `npm.cmd` in PowerShell if it blocks the npm script shim. The component test files use a separate filename suffix so `npm test` continues to run the existing unit suite.

## Post-demo component run (R25–R29)

**Run date** November 29, 2026  
**Result** 33 passed, zero failed or skipped. The production build succeeded.  
**Product findings** No new defect reproduced at the component boundary.

| Integration check | Evidence |
|---|---|
| I10 Artwork, host, and presentation | The Crossing loaded and decoded the packaged art. The host drove the session from input to Canvas and HUD output. The active plate, open gate, distinct live and replay labels, and frozen collision markers reached the renderer. An artwork decode failure produced a startup diagnostic. [Delivery component checks](component-tests/postdemo-delivery.component.mjs) |
| I11 Campaign and movement | One session cleared ten rooms in declared order and reached game completion. Every room used speed 12. The relay room restarted cleanly. Double Lock needed both gate halves open, and The Crossing passed with a 276-tick delay and clipped at 277. [Progression component checks](component-tests/progression.component.mjs) |
| I12 New mechanics and replay | Positive and negative rewinds restored relay state, and restart cleared it. A replay and live avatar handed off bridge occupancy before the span collapsed. A shutter deferred closure while occupied and closed after clearance. An injected wrong-way replay froze at the passage and identified the blocker. [Mechanics component checks](component-tests/postdemo-mechanics.component.mjs) |
| I13 Repository path | An isolated mount served only the production page, artwork, and recursive runtime module graph beneath `/Snapback/`. The component suite checked the same package used for the ten-room sequence. [Delivery component checks](component-tests/postdemo-delivery.component.mjs) |

The initial regression run exposed three old component expectations tied to the first playable build. The fixtures now use the `LIVE` label, the expanded room order, and the faster Double Lock routes. The same reproduction command above runs the full 33-test component suite.

## Post First Playtest component run (R30–R35)

**Run date** November 29, 2026

**Result** 39 passed, 0 failed, 0 skipped after the [135-check unit run](UnitTesting.md#post-first-playtest-unit-run-r30r35).

| Integration | Evidence |
|---|---|
| I14 Checkpoint, progression and restart | A real host step cleared the current room without changing its checkpoint. The following frame advanced the room and saved its ID. Completing and restarting the final room retained that ID. A new session loaded the saved room at tick zero with the authored cell, closed gate and one avatar. [Host suite](component-tests/host.component.mjs) |
| I15 Input, clock and presentation | Host dispatch against a simulated browser clock exercised Space pickup and drop, held-key suppression, carry cues, and machine priority. R cleared inventory and the attempt before another step could run. The machine label reached Canvas, early rewind retained the signed countdown, and the packaged page omitted the Destination field. [Host suite](component-tests/host.component.mjs) |
| I16 Item history and replay | Through two rewinds, one recording picked up and dropped a cell, another picked up that same cell and installed it, and its linked gate opened. A positive-time rewind restored the installed cell. Withholding the required cell froze at the attributed pickup and preserved the prior cells and doors. Restart restored the authored state. [Item integration suite](component-tests/round-items.component.mjs) |
| I17 Campaign and package | The ten original rooms led into Power Up. A session then cleared rooms 11–20 in declared order and checked the count, exact exit ticks, fresh room state and resettable final room. The production module graph and artwork resolved beneath the repository mount. [Progression suite](component-tests/progression.component.mjs) · [Delivery suite](component-tests/postdemo-delivery.component.mjs) |

The integration suite reproduced the expected failure handling without finding a new functional defect. Desktop label readability and puzzle communication are assessed in the [system report](SystemTesting.md#post-first-playtest-system-run-r30r35).

```sh
npm run build
node --test --test-isolation=none --test-reporter=spec "component-tests/*.component.mjs"
```
