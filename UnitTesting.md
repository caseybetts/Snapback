# Snapback unit testing report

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
