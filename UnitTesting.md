# Snapback unit testing report

## Room editor follow-up unit run (R67–R70)

The build and full unit suite passed. **203 passed, zero failed or skipped.** The focused checks cover common tool metadata, cancellation before a drag commits, plate-free and plate-linked trigger behavior, closing-door record creation, and copy offsets, geometry, IDs, and link remapping.

Updated the earlier R61 loader fixture to accept a valid triggered door without a plate while retaining its other rejection checks. The focused and full unit runs passed after that change. Inspector history and browser key routing are exercised through the editor workflow during system verification.

[Editor follow-up checks](tests/editor-followup.test.mjs) · [Map checks](tests/editor-map.test.mjs) · [Triggered door checks](tests/reciprocal-door-unit.test.mjs)

## Room editor unit run (R63–R66)

**December 10, 2026.** The build passed and the full unit suite passed 197 checks with zero failures or skips. The eight editor checks cover U13.1 draft copy, object identity, creation and removal, U13.2 fitted canvas coordinates, pointer snapping and cancellation, and U13.4 JSON fidelity and malformed input.

A regression check reproduced a selection click committing a geometry edit. In an edge doorway, that could recalculate the associated entry pose without a drag. The map now commits only changed geometry, restores the draft after a cancelled preview, and gives the canvas focus so Escape can cancel a gesture. The targeted checks and full suite passed after the fix. The first ordinary Node runner hit a sandbox child-process restriction. The completed run used the repository's in-process test isolation setting.

[Draft data checks](tests/editor-data.test.mjs) · [Map checks](tests/editor-map.test.mjs)

## Reciprocal door teamwork unit run (R61–R62)

The component stage found that history snapshot copying omitted trigger latch IDs. After adding an immutable copy in history.ts, the build and full unit suite passed again with 189 passed, 0 failed and 0 skipped.

**Run date** December 9, 2026

**Result** The TypeScript and static asset build passed. The six reciprocal-door checks passed. After correcting the stale campaign fixture in `tests/second-playtest.test.mjs` to retain its legacy room in the local test pack, the full aggregate passed 189 checks with 0 failures and 0 skipped.

`tests/reciprocal-door-unit.test.mjs` covers trigger asset validation, exactly-once scaling and immutable normalized geometry, strict footprint tangency for live and replay avatars, persistent/idempotent latch state after leaving, simultaneous trigger and plate occupancy, OR-controlled opening and deferred closure until a doorway occupant clears, and ordinary-room compatibility when optional trigger snapshot state is absent. The dedicated suite passed 6/6.

The initial aggregate exposed a stale fixture lookup: `tests/second-playtest.test.mjs` expected the removed `power-up` room in the current pack. The fixture now appends that retained room only to its local test pack, restoring the intended legacy checks without changing campaign ordering. The full aggregate then passed 189/189.

Commands: `npm run build`; `node --test --test-isolation=none --test-reporter=spec tests/reciprocal-door-unit.test.mjs`; `node --test --test-isolation=none --test-reporter=spec tests/*.test.mjs`.

## Post Fourth Playtest unit run (R50–R56)

**Run date** December 8, 2026

**Result** 182 passed, 0 failed, 0 skipped. The TypeScript and static asset build passed.

The initial aggregate passed 177 of 181 checks. Three campaign fixtures still followed the old object booth route or lacked routes for the two new deck rooms. One timeline fixture assumed a failed landing appended the activation boundary. Updated the route fixtures and the expected committed history. Updated hand-authored snapshots to include item state and replaced the historical object arrival test with checks for spatial transfer and carried rewind.

After the component stage found unnecessary empty platform state in ordinary rooms, the build and full unit suite were rerun. All 182 passed again.

- **U01/U02/U10/U11, R50–R52.** Checked signed clock rounding at zero and minute boundaries, session clock projection, stable room ordering, tile helpers, and selection data for a copied room. Pointer dispatch is covered in I27 and on the shipped page in S30.
- **U03/U05/U07/U08, R53–R54.** Checked swept diagonal falls, the scaled shore allowance at 32 and 33 world units, pre-entry and disabled deck states, stopping partway through a tick, and carry only between boarding and dismount. A changed deck trajectory rejects a recorded ride.
- **U04–U07/U09, R55–R56.** Checked distinct item lineage, restoring an earlier item birth once after a second rewind, retiring only the departing version, clean restart, and exact portal payload identity. Occupied output and incorrect item type leave the item in the sender's hands.
- **Campaign.** All 23 intended routes cleared in simulation. The Object Portal route uses the marked output and the separate avatar passage. The deck routes board, ride, and dismount. The plate route holds the switch in a replay after rewinding.

Reproduce with `npm run build` and `node --test --test-isolation=none --test-reporter=tap tests/*.test.mjs`. See [fourth playtest cases](tests/fourth-playtest.test.mjs), [clock and authoring cases](tests/r50-r52-unit.test.mjs), and [campaign routes](tests/current-campaign.test.mjs).

## Post Third Playtest unit run (R42–R49)

**Run date** December 7, 2026

**Result** 172 passed, 0 failed, 0 skipped. The TypeScript and static asset build passed.

The initial run reported 148 passed and 9 failed, including a suite that stopped while loading an invalid room asset. The object booth was relocated to keep its interaction reach separate from the avatar booth. Startup fixtures now supply a browser location, the completion view fixture records its clear, and the activation and artwork checks use half overlap and current puzzle labels.

[Third playtest unit checks](tests/third-playtest.test.mjs) covered authored paint regions, the half overlap threshold, numbered lock states, and version 1 checkpoint migration. The earlier object booth tests also verified original cell identity and rejected a missing sender or blocked tray. R56 later replaced those cases. The campaign routes cleared all 21 rooms in this run, including the recessed machine in Return Route, the far machine in Bridge Relay, and the send and retrieval sequence in Object Time Machine.

Timing probes showed that a cardinal approach to the object room bridge could miss the replay after a 10-second rewind. The avatar rewind is now 11 seconds. Bridge Relay's relocated machine made its prior 22-second rewind leave a long idle interval; the duration is now 10 seconds. The Return Route fixture approaches the plate gate below the one-way passage and aligns with the wall opening after crossing.

Reproduce with `npm run build` followed by `node --test --test-isolation=none --test-reporter=tap tests/*.test.mjs`.

## Post Second Playtest unit run (R36–R41)

**Run date** December 7, 2026

**Result** 166 passed, 0 failed, 0 skipped. The TypeScript/static build passed.

The initial run passed 75 of 135 earlier checks. Earlier exact-coordinate and route cases now use a pinned R01–R35 fixture in tests/fixtures/first-playtest.json through scripts/baseline-fixtures.mjs. That fixture was derived from the local authored layouts before edge conversion, with the previous 12-unit movement setting. The same production loader, geometry, simulation and session code execute those regressions. DOM harnesses and input/HUD expectations were updated for touch controls, diagonals and entry animation.

The current campaign is tested separately through the production assets and fixed-point loader. tests/second-playtest.test.mjs covers keyboard aliases and release order, opposing inputs, touch timestamps and combined actions, normalized eight-direction speed, diagonal wall/corner and pair sweeps, passage normals, edge doorway placement, stale entry acknowledgments, exact paint depletion and refill, retired owners' marks, immutable history branches, and fractional-coordinate interaction cues. tests/current-campaign.test.mjs completes all 20 current rooms through real session commands, including their gates, item events, rewinds and completion animations.

scripts/current-campaign-routes.mjs derives current commands from the earlier authored trajectory and waits, adapting displacement to 18 units and extending the approach to each edge exit. Timed Delivery exposed an unintended eastward exit corridor through its shutter divider. Its exit now opens north from the powered hub, preserving the socket gate. Power Up's route now aligns with the edge doorway before exiting.

Reproduce with `npm run build` followed by `node --test --test-isolation=none --test-reporter=tap tests/*.test.mjs`.

After the system phase changed the completion-frame HUD, minimum duration-label font and mobile canvas sizing, all 166 unit checks were rerun and passed.

## First playable baseline

**Run date** November 29, 2026  
**Initial result** 63 of 66 tests passed. Three failures reproduced three distinct implementation issues.  
**After fixes** 66 of 66 tests passed after the TypeScript build. No failures, skips, or cancellations. All three original regression tests passed without changes to the test files.

The suite exercises all 26 named units in the [unit design](UnitDesign.md). It uses Node's built-in test runner, small test doubles for browser events and Canvas, and fault injection for invalid session state. Tests target the compiled TypeScript from the first playable build.

### Initial results by suite

| Suite | Units exercised | Passed | Failed | Coverage in this run |
|---|---|---:|---:|---|
| [Browser and presentation](tests/browser.test.mjs) | U01.1–U02.2, U10.1–U10.2 | 13 | 2 | Fixed steps and input deadlines, focus and listener lifecycle, key handling, restart and rewind draw, scene projection, and Canvas and HUD output |
| [Level content](tests/levels.test.mjs) | U03.1–U03.3 | 18 | 1 | Schema diagnostics, duration and bounds, immutable assets, room progression, and reference fixtures |
| [Session, history, and replay](tests/timeline.test.mjs) | U04.1–U06.3 | 17 | 0 | Atomic commit and failed landing, signed rewinds and arrivals, restart and completion, snapshot branching, and exact stored paths |
| [Simulation and collision](tests/simulation.test.mjs) | U07.1–U09.2, plus U03.1 fixture lookup | 15 | 0 | Step ordering, landing, grazing and swept contact, clipping, plate and machine rules, and open and closed door behavior |
| **Total** | **26 design units** | **63** | **3** | **66 executed** |

The TypeScript build passed. The initial coverage run reproduced the same three failures. Node reported **94.38% line**, **84.00% branch**, and **94.15% function** coverage for the reported compiled JavaScript. Browser behavior was exercised through test doubles, and system and integration acceptance remain separate V-model checks.

### Issues reproduced and fixed

#### UT01 Focus resume advances the room before the first active frame establishes its epoch

- **Design unit** U01.1.
- **Reproduction** Blur at time zero, stay unfocused for ten seconds, dispatch focus, then deliver the first active animation frame 50 ms later.
- **Expected** The first active frame establishes the new epoch and executes zero steps. The next 16.667 ms makes one step due.
- **Before the fix** The first active frame executed three steps because the focus event set the epoch before the animation frame arrived.
- **Resolution** The first active frame sets the epoch before processing that frame's input and room state. Restart retains priority, and input captured after focus returned remains queued.
- **Impact** Input and replay timing can advance before the first frame after focus return when that frame is delayed.
- **Evidence** [Regression](tests/browser.test.mjs#L146) · [Resume frame](src/host.ts#L66) · [Design](UnitDesign.md#L41)

#### UT02 A valid decimal rewind duration is rejected

- **Design unit** U03.1.
- **Reproduction** Set a room's authored machine duration to `2.05` seconds and load the pack at 60 Hz.
- **Expected** The level loads with a 123-tick rewind.
- **Before the fix** The raw product was `122.99999999999999`, and the loader returned `invalid-level` for `machine.rewindSeconds`.
- **Resolution** The loader checks numeric tick quotients by exact equality and converts authored decimals using integer arithmetic. The 2.05-second duration loads as 123 ticks without allowing fractional or unsafe tick values.
- **Impact** A room pack with this duration cannot load. The current 10- and 11-second settings pass.
- **Evidence** [Regression](tests/levels.test.mjs#L41) · [Duration conversion](src/levels.ts#L57) · [Design](UnitDesign.md#L65)

#### UT03 A one-room completion view claims both rooms were cleared

- **Design unit** U10.1.
- **Reproduction** Project a completed session view with `levelIndex: 0` and `levelCount: 1`.
- **Expected** The completion text agrees with the one-room pack, or confirms completion without naming a count.
- **Before the fix** The HUD labeled the room “Room 1 of 1” and showed “You cleared both rooms.”
- **Resolution** The HUD confirms that the player cleared every room in the pack and keeps the restart instruction.
- **Impact** Completion feedback is inaccurate for alternate room packs. The shipped two-room pack matches the wording.
- **Evidence** [Regression](tests/browser.test.mjs#L311) · [Completion text](src/presentation.ts#L62)

### Reproduce the first playable run

Verified on Windows with Node.js v26.13.0 and npm 11.20.0. Use `npm.cmd` in PowerShell if execution policy restricts the npm script shim.

```sh
npm test
```

This builds the game and runs the four suites in a single process. The run after the fixes exited with code 0. To rerun just the three original regression tests after a build, use:

```sh
node --test --test-isolation=none --test-reporter=tap --test-name-pattern 'first active frame|one-room level pack|exact decimal tick'
```

Run the coverage check with:

```sh
node --test --test-isolation=none --test-reporter=tap --experimental-test-coverage --test-coverage-include 'dist/js/*.js'
```

## Post-demo round (R25–R29)

**Run date** November 29, 2026  
**Latest result** 94 of 99 tests passed. Five tests fail due to first-playable expectations, with no skips or cancellations.  
**Product findings** UT04 was corrected and its regression test now passes.

The TypeScript build succeeded. The post-demo checks exercise rooms individually using deterministic input, use browser and Canvas doubles for presentation, and serve the production files from an isolated HTTP repository path. The run covers unit contracts and leaves end-to-end browser play, real GitHub Pages hosting, and first-time-player feedback for later V-model stages. [Unit design](UnitDesign.md#post-demo-implementation-units)

### First playable suite against the post-demo build

The original four suites returned **61 passes and 5 failures**. Three level-content failures assume a two-room list, the old rewind duration list, or Double Lock at index 1. The bootstrap fixture assumes synchronous startup and has no `Image` double. The Canvas fixture expects the old `7` and `NOW` labels. These failures reflect test expectations for the first playable build. They are reported separately from product findings.

| Legacy failure | Why it fails in the post-demo build |
|---|---|
| [U01.1 Browser bootstrap](tests/browser.test.mjs#L204) | Artwork decoding is asynchronous and requires an `Image` double. The old test reads the title before the host draws and reports an asynchronous `Image is not defined` warning. The new startup test exercises successful and rejected decoding. |
| [U10.2 Avatar drawing order](tests/browser.test.mjs#L336) | The old labels are `7` and `NOW`. The new fixture confirms the replay is drawn before the live avatar using `V7` and `LIVE`. |
| [U03.1 Rewind durations](tests/levels.test.mjs#L30) | The assertion lists two durations. The production pack has ten. |
| [U03.2 Campaign progression](tests/levels.test.mjs#L167) | The assertion expects completion after the second room. The pack continues to room ten. |
| [U03.3 Teaching sequence](tests/levels.test.mjs#L207) | The assertion expects the second room to have two plates and a split gate. Return Route is now second and Double Lock is third. |

### New post-demo checks

| Suite | Passed | Failed | Evidence |
|---|---:|---:|---|
| [Campaign, schema, and history](tests/postdemo-content-history.test.mjs) | 7 | 0 | Ten rooms in order at 12 units per tick, legacy normalization, diagnostics for invalid obstacle data, immutable snapshot copies, negative-tick reads, branch replacement, and restart. |
| [Mechanics and collision](tests/postdemo-mechanics.test.mjs) | 10 | 0 | Directed clipping and exact replay hits, relay activation from entrants and arrivals, bridge handoff and collapse, signed shutter phase and occupancy deferral, blocked arrivals, and collapsed-bridge landing rejection. |
| [Authored room routes](tests/postdemo-room-routes.test.mjs) | 12 | 0 | Known routes cleared all ten rooms independently. The Crossing retained the 276-tick delay allowance. Double Lock cleared with two replays and blocked entry with either gate half closed. The Service Tunnel shortcut is blocked. |
| [Presentation and delivery](tests/postdemo-browser.test.mjs) | 4 | 0 | Obstacle projection and frozen rendering, live/replay drawing order, artwork startup and decode diagnostics, and successful HTTP asset resolution under `/Snapback/`. |
| **New checks** | **33** | **0** | **33 executed** |
| **Full unit run, including legacy suites** | **94** | **5** | **99 executed** |

### Post-demo findings

#### UT04 Service Tunnel's one-way relay bypass

- **Before correction** The relay was west of the eastbound passage. From the entry, east for 64 ticks, north for 64, south for 64, then east to the exit latched the door without crossing the passage or rewinding. The game cleared at tick 411 with one avatar.
- **Correction** Move the relay to the far side of a full-height service wall. Keep only a narrow eastbound upper passage and westbound lower return passage through the wall.
- **After correction** An eastward attempt from the lower service corridor stops at the wall and does not latch the relay. The intended route crosses east through the upper passage, visits the relay, returns west through the lower passage, rewinds, and clears with the latched replay.
- **Evidence** [Regression and route checks](tests/postdemo-room-routes.test.mjs#L114) · [Authored room](src/rooms.ts#L74)

### Reproduce the post-demo run

Run `npm.cmd test` in PowerShell, or `npm test` in other shells. The build completes and the test command exits with code 1 for the five legacy failures above. The run used Node.js v26.13.0 and npm 11.20.0.

```sh
node --test --test-isolation=none --test-reporter=tap tests/postdemo-room-routes.test.mjs
```

This reruns the ten positive route fixtures, the Double Lock gate check, and the corrected UT04 regression against the compiled build.

## Post First Playtest unit run (R30–R35)

**Run date** November 29, 2026

**Final result** 135 passed, 0 failed, 0 skipped. Build, schema, interaction and route checks ran on Node.js 26.13.0 with npm 11.20.0.

The first run against the implemented round compiled successfully and reported 91 passes and eight assertion or harness failures. The stale expectations assumed the earlier campaign order and size, the removed Destination preview, or a different artwork renderer and browser API surface. The updated tests retain the earlier teaching fixture, physical rewind destination, and avatar draw-order checks. They exercise room progression by stable ID and include the expanded pack.

| Coverage | Evidence |
|---|---|
| R30 checkpoint storage | The adapter selects the canonical room, scopes keys by repository path, ignores malformed, old and unknown records, and tolerates storage access, read and write failures. [Checkpoint and interface checks](tests/round-interface.test.mjs) |
| R31/R33 time label and removed Destination | Fixed whole, fractional and approximate durations format correctly. The removed field is absent from the page and scene. The timeline test still verifies the exact physical landing tick. [Interface checks](tests/round-interface.test.mjs) · [Timeline checks](tests/timeline.test.mjs) |
| R32/R34 contextual actions, recorded events and snapshots | Machine priority, pickup ties, occupied sockets, every reserved floor region, legal plate placement, and replay pickup of a relocated but still reachable cell. History isolates nested cell positions. Sparse actions are immutable and associated with ending tick and actor. A failed action preserves the pre-action item state. [Item checks](tests/round-items.test.mjs) |
| R34/R35 content validation and progression | Original rooms normalize absent item data. New item assets are detached and immutable. Invalid IDs, positions, socket types and door ownership are rejected. Progression uses the explicit count and order. [Schema and progression checks](tests/levels.test.mjs) · [Campaign baseline](tests/postdemo-content-history.test.mjs) |
| R35 authored room routes | Each expansion room clears on an exact input schedule. Crossings, gate combinations, collision cases and phase-dependent alternatives are covered below. [Route checks](tests/expansion-room-routes.test.mjs) · [Shared schedules](scripts/round-campaign-routes.mjs) |

| Room | Verified route and counterexample |
|---|---|
| Power Up | Installs at tick 141 and clears at 328. Walking to the gate while holding the cell clips at the gate. |
| Matching Circuit | Installs at 215 and 559, then clears at 757. A wrong socket keeps the cell in hand. One installation leaves the second gate closed. |
| Handoff | Drop at 180, hold the plate through 440, activate at 600 and land at −120. The live avatar picks up at 237, installs at 387 and exits at 436. A solo courier stops at the plate gate. |
| Return Service | Lands at 207 with the replay carrying the cell. The recorded install at 258 opens the socket gate and the live version clears at 597. The westbound return blocks outbound entry. Socket power alone cannot open the far pressure gate. The reference route has over one second of slack at gate entry. |
| Power and Pressure | The install at 130 remains latched at landing tick 225. The separate gate still requires a plate hold. Clear at 615. |
| Timed Delivery | Holding a cell at the closed shutter clips at tick 151. It reopens at 360. The westbound return blocks outbound entry. Install at 430 and clear at 814. |
| Bridge Relay | Lands at −68. Both avatars occupy separate lanes continuously from 198 through 258. A delayed route finds the span collapsed and clips. Clear at 744. |
| Two Deliveries | Lands at −65 and −263, then replays distinct installs at 257 and 386. Two replays hold the plates. Closing any one of the four gates clips the center route. Clear at 620. |
| Keep the Route Clear | Replays the install at 215, opens the relay from the south and clears at 474. Skipping the relay clips. Entering the courier lane too early breaks on avatar contact. Taking the original cell breaks the recorded pickup at 86. |
| Last Light | The missing socket stops travel. A delayed route clips at the closed shutter at 585, waits for the opening and clears at 684. An earlier approach reaches an already open window and clears at 479 without waiting. |

Run `npm.cmd test` in PowerShell or `npm test` in other shells. The project uses `--test-isolation=none` because the default runner's child-process isolation failed to spawn in the Windows workspace sandbox. See the [system findings](SystemTesting.md#post-first-playtest-system-run-r30r35) for presentation and room usability.
