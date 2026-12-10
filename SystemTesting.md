# Snapback system testing report

## Room editor follow-up system verification (R67–R70, S41–S43)

After the build, 203 unit checks, and 74 component checks passed, the full system suite passed **22 checks with zero failures or skips**. Chrome/158.0.8127.108 also cleared all 24 campaign rooms, including the existing plate-linked triggered door rooms.

| Scenario | Verified result |
|---|---|
| S41 | Used the common-tool bank with mouse and keyboard, placed a wall, and selected a less common tool from the dropdown. The active state followed both controls. |
| S42 | Created and downloaded a plate-free closing door and trigger, then reopened the JSON and played the draft. Crossing latched the door, the closed door blocked the return, a rewind before activation restored the open state, and restart cleared the latch. |
| S43 | Used three consecutive Undo and Redo steps across map, inspector, and paste edits. Checked the 20-edit limit, selection, redo branching, and fresh history after import. Verified the wall copy offset, paired trigger remapping, and text field shortcut handling. A focused rerun also verified that undo to the imported snapshot clears the unsaved-changes guard. |

Corrected the Chrome fixture's route, timing and tool lookup. The focused and aggregate runs passed, followed by the focused check for the unsaved-changes guard. No production changes were needed during verification. Human playtesting remains pending.

[Chromium checks](system-tests/postdemo-browser.system.mjs)

## Room editor system verification (R63–R66, S38–S40)

**December 10, 2026.** The full system suite passed 21 checks with zero failures or skips after the build, 197 unit checks, and 69 component checks passed. Chrome/158.0.8127.108 cleared all 24 campaign rooms and executed the editor workflow beneath the repository URL prefix. The loopback delivery check verified the editor page, stylesheet, and browser entry modules.

| Scenario | Verified result |
|---|---|
| S38 | Copied a campaign room and started a fresh draft. Sent trusted pointer input to draw, move, and resize a wall and place and move a cell. Selected overlapping objects via the list. Revised geometry in the inspector, recovered an incomplete field with Escape, and observed Play disable after deleting a linked door. |
| S39 | Repaired the link, launched the draft, confirmed the wall blocked movement, restarted, activated the plate and passed its linked door, then cleared the room. Back to edit restored the selected wall. The seeded campaign checkpoint and progress matched before and after playing the draft. |
| S40 | Downloaded the draft through Chrome, reopened it via the file input in a fresh editor, and checked the restored geometry. A structurally valid file with a missing target remained editable with Play disabled. Malformed JSON and an unsupported version produced errors while preserving the active draft. |

The first browser run found that the temporary authoring fixture omitted the editor HTML and CSS from its build inputs. The fixture now includes both. The editor fixture was corrected to expect the actual quarter-tile delta, advance the exit animation on the controlled clock, and serialize the seeded checkpoint before writing it to storage. The focused browser check and the final system aggregate passed. Human usability playtesting remains pending.

[Browser checks](system-tests/postdemo-browser.system.mjs) · [Delivery checks](system-tests/delivery.system.mjs)

## R61–R62 system verification (S36–S37)

**Run date** December 9, 2026

**Result** 19 passed, 0 failed, 0 skipped, after the build, 189 unit checks and 66 component checks passed. Chrome/158.0.8127.108 completed all 24 production rooms using trusted keyboard input beneath the /Snapback/ repository prefix. After You and Hold That Thought appeared adjacently as rooms 9 and 10.

S36 uses the focused [reciprocal door system checks](system-tests/reciprocal-door.system.mjs) for production room order, replay failure when After You receives no return-plate help, and replay failure when Hold That Thought's live avatar leaves the plate before its partner clears the middle door. S37 uses the controlled-clock [production browser campaign](system-tests/postdemo-browser.system.mjs): both rooms are opened from the shipped Levels sequence and cleared with trusted keyboard input. The browser check also observes the initially open middle door, its visible trigger, trigger latch feedback, and the latched open state while the return plate is held.

The browser observed the inactive trigger, initially open middle door, latched marker and plate-held open state in both new rooms. The focused failure routes activated the threshold and then omitted help or released the plate early. Both froze the replay at middle-door. Earlier component checks verified occupied closure deferral and rewind history, including the corrected trigger snapshot copy.

The first sandbox run could not launch Chrome. The authorized browser run cleared all 24 routes, then exposed a stale final-room reload expectation. Updated that expectation to the last current room. Updated legacy checkpoint and touch fixtures to use the current Object Portal room, appended the author preview after all production rooms, and derived its level number from the campaign size. Corrected synthetic failure routes to finish entry, activate the threshold, and actually clear the plate with the full avatar footprint. The final complete system run passed all 19 checks in about 43 seconds.

The browser regression checks also passed clock, portal, mobile touch emulation, cancellation, orientation, persistence, restart and disposable author-preview delivery. Physical mobile devices were unavailable. Human playtests remain pending for the teamwork discovery, readability and repetition speed.

Reproduce after the build, unit and component suites, with the local server running:

```sh
node --test --test-isolation=none --test-reporter=spec "system-tests/*.system.mjs"
```

Browser launch may require permission to run outside the process sandbox.

## Post Fourth Playtest system run (R50–R56)

**Run date** December 8, 2026

**Result** 16 passed, 0 failed, 0 skipped. The build, 182 unit checks, and 60 component checks passed before the system run. Chrome/158.0.8127.108 cleared all 23 production rooms with trusted keyboard events on the built site served beneath `/Snapback/`.

| Check | Result |
|---|---|
| S30 | The built site loaded through both the local server and a repository path. Chromium touch emulation moved with the joystick, used Interact with a second finger, released on cancellation, rotated with inventory intact, opened and closed Levels, rewound with an item, sent through a portal and restarted. The clock and touch controls fit in the inspected 390 × 844 and 844 × 390 CSS pixel captures. Physical Pixel Chrome and iOS Safari were unavailable. The reported Pixel issue remains unverified. |
| S31 | The clock read 00:00 on entry and restart, showed signed time after rewinding, crossed zero, and held while Levels, failure and exit walk-off paused world time. |
| S32 | Copied the source to an isolated folder, changed The Crossing's plate position, added a new room from Pulse Chamber, registered and built it, then launched and moved in room 24 through Levels. Breaking the plate link in the copy caused a startup diagnostic naming the room and field. The production campaign still uses its original stable IDs. |
| S33 | Reached an unsupported pit by keyboard, confirmed an attributed fall and frozen clock, and restarted. The moving deck route and the plate-powered replay route both cleared in Chromium. Component checks also verified freeze at a changed recorded ride. |
| S34 | The shipped page rewound with a carried cell through touch input and retained inventory after the clock jumped to negative time. The unit and component runs verified coexistence, a second item birth, exact retirement, and failure when a replay brought the wrong version. |
| S35 | The shipped page sent and retrieved the cell from Object Portal and completed the room. Touch also sent the cell. The production session replayed the same send at its original tick after rewinding. Component checks covered repeat sends, restoring before and after transfer, and an occupied output. |

The local server previously rejected the new nested room modules. Its allowlist now serves those resources, and the delivery check follows the shipped import graph. The first system invocation passed 15 checks and was blocked from launching headless Chromium by the process sandbox. The authorized rerun passed all 16. No gameplay defects appeared in the browser rerun.

Reproduce with `node --test --test-isolation=none --test-reporter=tap system-tests/*.system.mjs` after the build, unit and component runs. Run the current local server and set `SNAPBACK_TEST_URL` to its URL for delivery checks. The [browser suite](system-tests/postdemo-browser.system.mjs) creates a separate repository path mount. Human playtesting and physical mobile verification are pending.

## Post Third Playtest system run (R42–R49)

**Run date** December 7, 2026

**Result** 16 passed, 0 failed, 0 skipped across two invocations. The full browser and regression run passed 15 checks. The additional S28 repeat rewind passed separately. The build, 172 unit checks, and 52 component checks passed. The browser run used Chrome/158.0.8127.108 with the shipped entry page served beneath /Snapback/.

| Check | Result |
|---|---|
| S25 | All 21 production rooms cleared in Chrome with trusted key events. Power Up, Return Route and Bridge Relay displayed wet paint and left visible tracks. The two relocated machine routes used their replay gates. |
| S26 | Keyboard and touch opened the numbered grid. Normal mode kept locked tiles disabled and a clear unlocked only its immediate successor. Playtest access opened a locked room without adding a clear. The modal paused movement. Legacy migration, saved progress, prefix isolation, malformed records, and denied storage passed. |
| S27 | The rewind cue and ready state agreed just below and above half overlap. A successful rewind pulsed over the whole room while the simulation kept stepping. Chrome also rendered the lower peak with reduced motion enabled. |
| S28 | Trusted keyboard commands sent, recovered and installed the cell in Object Time Machine. The separate command-driven check replayed arrival and the original send receipt after a second avatar rewind and retained one cell and the consumed budget. Component checks verified exact arrival, late rejection, blocked-tray failure and restart. |
| S29 | Perimeter wall fills stopped at every doorway interval, including Timed Delivery's north exit. No old exit label was drawn. Success and clear persistence occurred before walk-off, and the active room changed after the transition. |

The process sandbox blocked headless Chrome from starting. The authorized browser run exposed a fixture assumption that a replay would already be visible after a rewind to negative time. The corrected check uses the pre-entry countdown and confirms the room keeps stepping during the pulse. After correction the full browser run passed. Portrait and landscape Chrome captures showed the playable floor and controls without overlap.

The browser harness used a repository path mount. The S28 repeat rewind case was retired when R56 replaced the object booth. The current [portal replay check](system-tests/fourth-playtest.system.mjs) exercises ordinary room history without Chrome.

Physical iOS Safari and Android Chrome checks and human assessment of timing, readability and puzzle difficulty remain for playtesting.

## Post Second Playtest system run (R36–R41)

**Run date** December 7, 2026

**Automated result** 15 passed, 0 failed, 0 skipped. The final run followed successful reruns of all 166 unit and 46 component checks. Build passed on Node.js 26.13.0. Browser execution used Chrome/158.0.8127.108.

| Coverage | Result and evidence |
|---|---|
| S20 movement and input | Trusted browser WASD and mixed WASD/arrow diagonal input move the live avatar. Unit and component checks cover exact 18-unit cardinal displacement, normalized diagonals, key aliases, opposing input, walls, passages and swept avatar contact. |
| S21 mobile and static delivery | The shipped entry page runs beneath /Snapback/ with the complete relative module/art graph. Chrome touch emulation at 390 × 844 and 844 × 390 verifies visible controls outside the room, at least 48-pixel targets, joystick movement, simultaneous movement/pickup, release stopping movement, inventory retention on rotation and touch Restart. Portrait and landscape screenshots were inspected. |
| S22 edge transitions and checkpoints | All 20 rooms reach their edge exit using trusted key events. Success freezes the room during walk-off, checkpoint advancement waits for the successor, the final room shows Escaped, and reload starts a fresh attempt in the saved room. Prefix isolation, unknown/malformed checkpoints, denied storage and missing artwork are exercised. Lower-level checks cover tick-zero entry, hidden-time suspension and stale animation callbacks. |
| S23 paint | Current Power Up browser play visibly leaves footprints and supports item pickup. Unit/component checks verify 100 prints to depletion, distance spacing, refill, diagonal travel, immutable history, retiring owners, rewind cleanup and restart. |
| S24 campaign | Each current production room clears in a command-driven route check and again through the shipped browser host. Routes preserve the earlier authored paths/waits while adapting commands to the new speed and edge doorways. The 20-room order and all installed-cell outcomes pass. |
| Earlier timeline regressions | Fault, replay and exact historic route cases use explicit first-playtest content fixtures with the production runtime. They retain earlier wall/door/pair contradictions, grazing, pre-entry births and rewind checks. |

### Issues fixed during this cycle

- Timed Delivery's generic east-edge corridor opened an unintended crossing through its shutter divider. Its exit now leads north from the powered hub, retaining the socket gate.
- The final walk-off acknowledgment updated session mode before updating the HUD. The host now redraws that finishing frame, with a component regression check.
- Browser measurements found duration labels as small as 5.9 CSS pixels of glyph ink. Labels now use a minimum 12 CSS pixel font with a backing that can extend beyond the booth. System checks assert the rendered font size. Screenshot review also led to matching the portrait canvas to the room aspect ratio and allocating more landscape room height.
- Older test DOM stubs needed pointer event/style methods and Canvas text measurement. Fixture expectations now account for diagonal movement, touch wording and entry animation.

The process sandbox initially blocked Chromium with spawn EPERM. The authorized headless run succeeded. Unit and component phases passed before system testing, and were repeated after affected runtime changes.

### Remaining human verification

Physical iOS Safari and Android Chrome devices were unavailable. Chrome mobile emulation supplies browser evidence for touch and layout, while real-device behavior, puzzle difficulty, diagonal shortcuts and overall feel still require the human playtest. Automated routes deliberately retain authored waits, so their success does not establish difficulty at uninterrupted full speed.

### Reproduce this cycle

Run these phases in order. Start `node scripts/serve.mjs` in another terminal before the system phase. Set SNAPBACK_TEST_URL if using another local port.

~~~sh
npm run build
node --test --test-isolation=none --test-reporter=tap tests/*.test.mjs
node --test --test-isolation=none --test-reporter=tap component-tests/*.component.mjs
node --test --test-isolation=none --test-reporter=tap system-tests/*.system.mjs
~~~

The browser system harness starts its own /Snapback/ and /other-prefix/ mounts, creates and cleans up its temporary browser profile, and writes mobile screenshots to the OS temporary directory by default. SNAPBACK_CHROMIUM_PATH and SNAPBACK_CAPTURE_DIR can override the browser executable and screenshot destination.

**Run date** November 29, 2026  
**Technical result** All eight system scenarios passed their functional checks. All 12 automated system tests passed.  
**Issues found** One first-time usability issue. The technical checks found no functional defects.  
**S08 acceptance** The initial playtest exposed a timing issue. After the speed increase, the stakeholder reported that The Crossing felt easier. A first-time player playtest remains pending.

This run uses the [system verification scenarios](SystemDesign.md#L63) and their links to the [24 requirements](Requirements.md). Build, browser play, exact timing checks, and controlled fault fixtures provide different kinds of evidence.

## Test environment

- Built Snapback 0.1.0 with TypeScript and served the resulting `dist/` through the repository's HTTP server on Windows. The default port was occupied, so the test server used an available loopback port. The service returned the game page and its assets.
- Played the delivered game using only arrow keys, Space, and R in desktop Chromium. Measured viewport for Double Lock testing was 1280 × 800 CSS pixels. Browser observations use the on-screen room, Canvas, and HUD. Key holds in this run followed a known route.
- Three Luna agents verified delivery, exact replay schedules, and controlled collision scenarios. Exact checks used compiled game modules and public session and presentation entry points. The collision suite supplied test room data and sealed recordings where normal play cannot create the condition. Its Canvas recorder verified drawing commands for frozen scenes without relying on browser key timing.

## System scenario results

| Scenario | Result | Evidence |
|---|---|---|
| S01 Desktop play and room contents | Pass | The served page loaded The Crossing with the Canvas, an avatar in a bounded room, visible controls, one machine, a plate, a door, and an exit. The left wall stopped movement. The browser route used all four arrows, opened the door with the plate, and exited to Double Lock. Delivery also checked that the stylesheet and all imported browser modules served correctly. |
| S02 Ordinary rewind | Pass | The browser showed duration and destination before Space, stayed in play without a rewind on machine entry, and showed one replay after activation. The exact production Double Lock check used the ten-second machine at +16 s. It restored +6 s with the door in its recorded state, retained the live machine pose, and resumed the recorded path. |
| S03 Rewind before mission start | Pass | Double Lock allowed two early jumps using browser controls. The original-entry countdown grew from about 3.85 s after the first jump to 11.53 s after the second. Staying in the machine exposed the earlier version's arrival and collision before the original entered. The deterministic fixture used the specified +6 → −4 and −2 → −12 schedule and checked exact births and retirement. |
| S04 Multiple recordings and live control | Pass | Two numbered replays were visibly holding the separate Double Lock plates while the distinct live avatar approached the open gate. Exact checks compared both paths with the observed original motion, verified that keys controlled the live avatar, and checked that replay retirement did not trigger another rewind. The rerun progression fixture verified that a recorded avatar could not win. |
| S05 Door and wall obstruction | Pass | The controlled fixtures confirmed deferred closure for both a live and a recorded occupant, safe playback while an unrelated door changed, and a break on an already-closed door or solid wall. The closed-door case verified the frozen HUD and drawing markers for the replay and blocker. |
| S06 Contact and grazing | Pass | Waiting in the machine on an original replay's final approach produced a browser freeze and the collision message. Waiting for a second recording to appear in the machine produced a separate freeze and visible red conflict outlines. Controlled fixtures verified safe grazing, direct head-on contact within the tick, two recorded paths colliding, and collision taking precedence over an exit at the same boundary. |
| S07 Restart | Pass | R reset play to the current room. After the double-rewind collision, R cleared the frozen status, replay count, and countdown and returned the HUD to Playing. The fixture restart also cleared the frozen failure and restored the initial clock and layout. |
| S08 Teaching sequence and timing | Functional pass. First-time comfort failed in the reported playtest. | Cleared The Crossing with one replay and Double Lock with two using browser keys. The final HUD said Escaped. The known first-room route accepted 83 ticks of delay, about 1.38 s at 60 Hz. At 84 ticks it clipped at the closed door. The player reported being unable to reach the door in time and said the starter room should be easier. See SYS-01. |

## Browser run observations

| Checkpoint | On-screen result |
|---|---|
| The Crossing, live avatar on the plate | Plate highlighted and the once-closed door opened. |
| The Crossing, immediately after first rewind | One replay reported. The live avatar remained at the machine and then crossed into Room 2 of 2. |
| Double Lock, original replay returning to the machine | Timeline broken and the HUD identified Replay 1 colliding with the live avatar. |
| Double Lock, second early rewind with the live avatar waiting at the machine | Replay 2 collided with the live avatar at displayed room time −4.08 s. The time machine panel showed Paused. |
| Double Lock, R after the collision | Playing, zero replays, and no failure message. |
| Double Lock, both plates held before the exit | Two replays counted, live avatar distinguishable, and both gate halves open. |
| Final exit | “Escaped” and “You cleared every room.” |

## Automated and regression results

| Suite | Passed | Failed |
|---|---:|---:|
| [Delivered build](system-tests/delivery.system.mjs) | 3 | 0 |
| [Exact rewinds and replays](system-tests/replays.system.mjs) | 2 | 0 |
| [Controlled door and collision scenarios](system-tests/faults.system.mjs) | 7 | 0 |
| **System test total** | **12** | **0** |
| Existing [component tests](ComponentTesting.md) | 25 | 0 |
| Existing [unit tests](UnitTesting.md) | 66 | 0 |

## Findings

No functional defect was reproduced. The intentional timeline breaks match the requirements. File hashes confirmed that game source, web assets, build configuration, and the existing test suites were unchanged.

### SYS-01 The Crossing is too tight for the reported first-time run

- **Requirement** R20 expects a comfortable door crossing in the starter room. This finding comes from the first-time playtest feedback for S08.
- **Reported observation** The player said they could not get to the door in time, described crossing as taking close to ten seconds, and asked for an easier starter level. No successful clear was reported in that observation.
- **Measured context** The tested build showed an 11-second rewind in The Crossing and a 10-second rewind in Double Lock. The Crossing's known route takes 5.75 seconds from rewind to first doorway entry and about 8.68 seconds from rewind to the exit. On that route, the player can add up to 1.38 seconds of delay before the doorway closes. These measurements do not establish the player's actual path or elapsed time.
- **Impact** The introductory puzzle can require more speed and route knowledge than the first-time player had. The room is solvable with one replay, but the reported experience does not meet the intended onboarding standard.
- **Status** Fix implemented and technically verified. First-time player comfort awaits a fresh playtest.

- **Follow-up playtest note** After playing the revised build, the stakeholder reported that the faster avatar speed really helped. This is positive feedback on the fix, though it does not replace a first-time player observation.

### SYS-01 fix verification

The avatar now moves at 12 units per tick in The Crossing, up from 8. Its rewind duration is still 11 seconds. Double Lock remains at 8 units per tick. The first-room hint guides the player east before turning north and explains that they can wait at the door if the replay has yet to open it.

| Timing measure | Before | After |
|---|---:|---:|
| Reference travel from rewind to first doorway entry | 5.75 s | 3.83 s |
| Extra delay accepted before the door clips movement | 1.38 s | 4.60 s |

The revised component check accepted 276 ticks of added delay and clipped movement at 277. A separate route recorded a three-second plate hold, waited at the closed door until the replay opened it, and cleared the room. The three-second route also cleared The Crossing in the browser and advanced to Double Lock. The build and all 66 unit, 26 component, and 12 automated system tests passed.

## Reproduce

Run the build and start the server in one terminal:

```sh
npm run build
node scripts/serve.mjs
```

From a second terminal, run the system suite against that server:

```sh
node --test --test-isolation=none --test-reporter=tap "system-tests/*.system.mjs"
```

The delivery suite defaults to `http://127.0.0.1:4173/`. When testing on a different local port, set `SNAPBACK_TEST_URL` to the URL printed by the server. Node.js v26.13.0 was used for the test run.

Open the same URL in a desktop browser for the keyboard run. The [unit design](UnitDesign.md#L221) records the reference routes and the exact input cycles for both rooms.

## Post-demo system run (R25–R29)

**Run date** November 29, 2026  
**Result** 15 passed across the automated system checks, including one desktop Chromium campaign run. The 33 component checks passed before system execution.  
**Findings** One readability issue and one puzzle design observation. Details are below.

The fresh production build ran in Chromium 158 at 1280 × 800. Chromium dispatched trusted keyboard events through the shipped input, host, simulation, and Canvas code. The harness controlled the frame clock for repeatable hold times. The browser loaded a fresh profile and the server exposed the build under `/Snapback/`. Timing and failure checks also exercised the compiled session at exact tick boundaries.

| Scenario | Result | Evidence |
|---|---|---|
| S09 The Crossing artwork and readability | Artwork rendered. Avatar badge legibility issue. Stakeholder review pending. | In play, the plate showed active occupancy and the opening changed to its open style. The live technician glowed cyan and the replay used a purple suit. At a deliberate timeline break, the HUD identified both parties and the Canvas marked their positions. Their small badges were difficult to read, particularly where they overlapped. |
| S10 Ten-room campaign | Functional pass. First-time difficulty assessment pending. | Keyboard input cleared The Crossing, Return Route, Double Lock, Relay Lab, Service Tunnel, Test Span, Load Test, Pulse Chamber, Phase Shift, and Final Experiment in that order. Restart stayed in the current room. Double Lock cleared on a two-replay route and the tenth room ended with Escaped. |
| S11 New mechanics | Functional pass. | The campaign used directed passages, relay latches, bridge handoffs, and periodic shutters. The Service Tunnel relay remained latched after a rewind to tick 230 and reset on restart. Test Span rewound across tick zero and cleared with the intended handoff. On a different course, the live avatar cleared the bridge early and the later replay hit the collapsed span. Chromium froze and highlighted both the replay and the bridge. Pulse Chamber held its shutter open around an occupant during a scheduled closure. |
| S12 Shared movement speed | Pass. | An unobstructed step measured 12 world units in each of the ten rooms. A restored replay reproduced a 12-unit step. The Crossing cleared in Chromium with a 276-tick delay. The component check clipped at 277. Double Lock cleared with two replays at the shared speed. |
| S13 Static repository path | Pass. | Chromium requested the entry page, stylesheet, all runtime modules, and artwork beneath `/Snapback/`, reported no script or network failures, and cleared all ten rooms. An origin-root request for the artwork returned 404. This run used a local equivalent of a GitHub Pages project path. |

### Findings

**SYS-02 Avatar badges are difficult to read at desktop scale.** In The Crossing at 1280 × 800, the `LIVE` and `V1` labels are squeezed into the avatar artwork. The distinction relies heavily on silhouette, glow, and color. During the machine collision the two outlines overlap and the small badges provide little help. The HUD still explains which avatars collided. [Browser verification and capture](system-tests/postdemo-browser.system.mjs)

**Service Tunnel puzzle design observation.** The UT04 correction requires the eastbound passage to reach the relay. After latching it, the stage can still be cleared without rewinding, even though the hint directs the player to record and rewind. From the initial pose, east 64 ticks, north 64, east 64, south 64, then east to the exit cleared at tick 411 with one avatar. The intended rewind solution also cleared. The current room brief does not explicitly require a rewind to win.

### Reproduce the post-demo run

Build with `npm.cmd run build` in PowerShell. Serve the build with `node scripts/serve.mjs` for the existing delivery regression. Set `SNAPBACK_TEST_URL` to the printed local URL if it differs from the default.

```sh
node --test --test-isolation=none --test-reporter=spec "system-tests/*.system.mjs"
```

The new browser suite starts its own repository-path server and Chromium profile. Set `SNAPBACK_CHROMIUM_PATH` if Chromium is installed outside the locations recognized in the harness. Set `SNAPBACK_CAPTURE_DIR` to an existing directory outside the publishable build to capture The Crossing in play and frozen, plus the Test Span bridge failure. On this Windows environment, direct Chromium launch required running the browser test outside the sandbox after an initial `spawn EPERM`. [System browser suite](system-tests/postdemo-browser.system.mjs)

### Playtest startup regression

The existing local server on port 4173 served the current JavaScript but returned HTTP 404 for `assets/lab-floor.png`. The PNG was present in the build, and a fresh instance of the current server returned HTTP 200 with `image/png`. Startup now proceeds with a plain floor while the texture loads or if the request fails. Chromium cleared all ten rooms with the complete package, then reloaded The Crossing and accepted keyboard movement to the time machine with the texture deliberately returning HTTP 404. All 33 component checks and the four targeted browser unit checks also passed. [System browser suite](system-tests/postdemo-browser.system.mjs)

## Post First Playtest system run (R30–R35)

**Run date** November 29, 2026

**Automated result** 15 passed, 0 failed, 0 skipped after 135 unit and 39 component checks passed.

**Environment** Windows, Node.js 26.13.0, Chrome 158.0.8127.37 at 1280 × 800 and 960 × 800. The production build was served from local project paths. Chromium dispatched trusted keyboard events with a controlled frame clock. The system review included full-size captures of Handoff and Bridge Relay.

| Scenario | Result | Evidence |
|---|---|---|
| S14 Checkpoint and restart | Pass | Advanced to Power Up and refreshed with a carried cell, then separately refreshed with an active replay. Both started a clean Power Up attempt. R cleared a frozen Handoff attempt and kept the room. Closing and reopening the tab after completing Last Light started a clean Last Light attempt in the same browser profile. An unknown room ID and malformed JSON fell back to The Crossing. Storage denied on access still allowed keyboard play. |
| S15 Machine duration and sidebar | Readability failed. Duration and sidebar functional checks passed. | Canvas displayed all ten distinct time values. The label remained visible with the live avatar inside and with a replay nearby. A 12-second activation at tick 64 landed at tick −656 and showed a 10.93-second countdown. The Destination row was absent. See SYS-03 for measured size and visual review. |
| S16 Space and room reset | Pass | Trusted keyboard input picked up, dropped, retrieved and installed a cell. The cue matched each action and held Space caused no second action. A carried cell prevented activation inside the machine. Empty hands allowed rewind and R restored the room. |
| S17 Replay and object state | Pass | Keyboard routes cleared a socket room and a replay-to-live handoff. A Handoff replay accepted the same cell after a 12-unit relocation within reach. Retaining that cell instead froze at 2.67 s and identified Replay 1 and the exchange cell. The campaign and exact component fixtures covered restoration before mission start, a carried cell at positive time, and a latched socket at positive time. |
| S18 Campaign and room review | All rooms solvable. Two design findings. | Trusted keyboard input cleared all 20 rooms in order, and Last Light ended with Escaped. The [room evidence](UnitTesting.md#post-first-playtest-unit-run-r30r35) records routes, blockers and alternate timings. The visual review found no exchange marker in Handoff. The reference Last Light route exercises a shutter wait, and the earlier crossing also succeeds. Independent first-time player feedback on clarity and difficulty was outside this run. |
| S19 Repository path and isolation | Pass | Chromium requested the complete package under `/Snapback/`, progressed and resumed there. Opening `/other-prefix/` on the same origin started its own checkpoint and left the Snapback checkpoint intact. The browser started and accepted input with a deliberately missing floor image. |

### Open findings

**SYS-03 · Rewind duration is too small at desktop scale (R31).** In Bridge Relay the visible height of `22 s` measured 6.8 CSS pixels at 1280 × 800 and 4.3 CSS pixels at 960 × 800. In Power Up with the machine occupied, `12 s` measured 8.2 and 5.1 pixels at those sizes. The 960-pixel capture confirmed the text is hard to read at normal scale. The sidebar readout was legible. [Browser measurements and capture code](system-tests/postdemo-browser.system.mjs)

**SYS-04 · Handoff refers to an unmarked exchange point (R35).** The hint directs the player to drop the cell “at the exchange.” The authored room has no exchange marker and the entry capture shows plain floor at the reference drop point near tile (8, 4). The exact route still clears. [Room layout](src/expansion-rooms.ts) · [Handoff route](scripts/round-campaign-routes.mjs)

**Design observation · Last Light can skip the shutter wait.** After installing at tick 366, continuing east clears at 479 while the shutter is already open. The delayed reference route reaches a closed shutter and clears at 684 after it reopens. [Both Last Light cases](tests/expansion-room-routes.test.mjs)

### Reproduce the current round

Build with `npm run build` and start `node scripts/serve.mjs`. In PowerShell, use `npm.cmd` if needed. Set `SNAPBACK_TEST_URL` to that server's URL when using a nondefault port. The browser test starts two project mounts and its own Chromium profile.

```sh
node --test --test-isolation=none --test-reporter=spec "system-tests/*.system.mjs"
```

Set `SNAPBACK_CHROMIUM_PATH` if Chromium is installed outside the harness defaults. Set `SNAPBACK_CAPTURE_DIR` to an existing directory to capture the Bridge Relay and Power Up labels, Handoff entry and item failure, and the final room. On this Windows workspace, the browser run needed process sandbox escalation after a direct launch returned `spawn EPERM`. The findings remain open.
