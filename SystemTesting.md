# Snapback system testing report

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
