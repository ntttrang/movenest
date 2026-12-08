# Phases 4–14 notes

Substitutions and deferrals made while implementing the roadmap. Each phase appends its own section.

## Corrections (before Phase 10)

- **First-load gate is 55 kB gzip.** The shell had been allowed to 56 kB. That raise is reverted. Catalog titles and descriptions live in a lazy `catalog-*.js` chunk (`shared/src/catalogData.ts`, loaded by the home screen and by `loadCatalog()`), and `activityRankRules` answers leaderboard combine/better without that chunk. Phase 4 measured **51.70 kB** (entry 25.13 + zod 26.58).
- **Workout blocks use catalog minutes.** Wake-Up Five, Leg Day Lite, and Cardio Burst run for 5, 10, and 8 minutes. Rest between blocks is 10 s, and the remaining time is split across the blocks. A round is shortened only when `?camera=fixture:*` is set **and** `blockMs` is present (for example `?camera=fixture:squat&blockMs=2000`). Unit tests pass `config.blockMs`. A normal visit ignores `blockMs`.

## Phase 4 — Nest Party core

- **Activity runtime.** New rounds (Dumpling Catch, Jelly Bonk, Statue Stop, Nest Party, and legacy Touch Targets / Duck & Jump when they appear inside a party) run through `ActivityRuntime` (`web/src/engine/runtime.ts`): intro → countdown → play → summary, seeded RNG, slot list fixed at start, events for voice and SFX. Phase 1 activities launched on their own (Squats, Touch Targets, Duck & Jump, the three original poses) stay on the existing countdown loop so the fixture e2e that already passes is unchanged. `definitionFromLegacy` adapts those modules when the party sequencer needs them.
- **Coordinates.** Minigame physics use normalized screen space, the same space as `handsSpan` and `headCollider`. Torso length `L` still comes from the aspect-corrected `BodyFrame`. The renderer’s `px()` converts iso units (x × aspect) to pixels.
- **Party length.** Owner decision 4: default **5 × 30 s**, ties share a star. The UI also offers 3 rounds (the acceptance e2e). **9-round Marathon stays disabled** until the pool has nine games, and the button says so.
- **Smooth baskets.** `lerpJoints` interpolates the last two body frames for attached art. Pose detection still steps the simulation; drawing samples the blend.
- **Wrist dropout.** The basket remembers the last valid hand span for 300 ms.
- **Guest matches.** `localStorage` keeps `MATCH` results when nobody is signed in. Signed-in families also `POST /matches` (JWT, family partition). Round sessions carry `context.matchId`.
- **Music.** Statue Stop’s “music on” flag flips in the same `step` as Tock’s turn. A caption shows “Freeze!” and `speechSynthesis` speaks it when the runtime emits the cue. The tone is the existing Web Audio bus, not a separate sample.
- **First-load size.** The gate is **55 kB gzip**. Measured **51.70 kB** (entry 25.13 + zod 26.58). Catalog titles and descriptions load on demand so they stay off the shell graph. Fixture recordings, coach client, and replay are dynamic chunks. Minigames are 1.5–1.8 kB gzip each; the kit is 0.79 kB. A duplicate hash listener used to bump the play-boot generation while the replay chunk was still loading and abort the fixture start; the already-booted path no longer starts a new generation.

## Phase 5 — Breathe & Bend core

- **Segment matcher.** Limb directions replace the Phase 1 angle table for carousel poses and the two flows. The Phase 1 module (`yogaActivity.ts`) still serves keyboard hotkeys 3–5 so the original Tree angle fixture stays green. Carousel Tree, Warrior II, and Chair save as `pose:<id>` through the catalog runtime.
- **Mirror.** The matcher tries the written pose, an x-flipped pose (facing the other way), a left/right swap (other leg up), and both.
- **Holds.** Time accumulates only while every required segment is inside τ (beginner 28°, intermediate 20°, advanced 14°) and stillness says the body is quiet.
- **Ghost.** The outline is drawn from the hip, scaled by torso length `L`, and mirrored into `#yoga-outline` so each segment can turn green on its own.
- **Bundle.** First load stays under the 55 kB gate. The yoga chunk is 2.39 kB gzip. `onlyExplicitManualChunks` keeps that chunk from dragging shared landmark helpers into the home graph. Web unit tests 357.

## Phase 6 — Nest Gym core

- **Squat screen.** Hotkey 1 and `#/play/exercise:squat` stay on the Phase 1 counter so the depth HUD and the demo-pose e2e keep working. Workouts and the gym `ExerciseDef` use the shoulder-drop counter (hips, then shoulders after 300 ms). The shoulder path speaks "Counting from shoulders".
- **Cue arbiter.** One cue at a time. A violation must last 300 ms. A higher-priority cue can replace the current one; a lower-priority cue waits out a 2.5 s cooldown. Counts land in `metrics.cues`.
- **Five exercises.** Squat, reverse lunge (alternating knee lift), jumping jack, high knees, and squat hold. A depth line is drawn for squat and the hold. "Sit lower" yields to "Knees out" when both are true. Three squat reps also raise "Nice depth!".
- **Workouts.** Wake-Up Five (5 min), Leg Day Lite (10 min), and Cardio Burst (8 min). Block length comes from those catalog minutes, with 10 s rest between blocks. Fixture rounds pass `blockMs` together with `?camera=fixture:*` (the Wake-Up Five e2e uses `blockMs=2000`). N or gamepad button 0 skips. P, Space, or Start pauses. The summary score lists blocks done and form. The saver writes one `workout` session plus one `exercise` session per block, both with `sequenceId`.
- **Bundle.** First load stays under the 55 kB gate. The gym chunk is under the 20 kB cap. Web unit tests 361.

## Phase 7 — Coach catalog and the cut line

- **Tools.** `get_catalog`, `get_program`, and `get_match_history`. `get_sessions` adds `activityKey`, `context`, and a compact metrics summary (top 3 cues, best hold, average depth). Recording keys stay stripped. `get_program` knows the three shipped workouts plus Sunrise Stretch and Little Tree. Later flows return `program_not_found` until Phase 11.
- **Checks.** A workout or flow day more than 20% off the catalog minutes is dropped. `unlockAfter` requires two completed sessions (Balance Builders waits on Warrior Path). A focus cue that names a form issue must appear in `metrics.cues` of a cited session.
- **Evals.** Three fixture families: yoga-only, party-kid, workout-cues. Offline `npm run eval:coach` is the CI path. A live Haiku call was not run here (no Bedrock credentials in this environment). The model id stays configurable.
- **Docs.** README parity section, three ADRs, `docs/DEMO-SCRIPT.md`, `docs/PERF.md`. A full 3-minute recording is not in this commit; the script and the Playwright shots cover the beats.
- **Bundle.** Unchanged from Phase 6. No web code in this phase. First load stays under the 55 kB gate.

## Phase 8 — Rooftop Rush

- **No jog boost.** Owner decision 5. Jump and duck only. The sim has no sprint.
- **Track.** One seeded obstacle list is shared by both lanes (hurdle, crate, fan, gem). A stumble pauses the runner. The race ends at 400 m or 60 s. Score is `time`, and the leaderboard already ranks lower times first.
- **AI.** Easy 70%, normal 85%, hard 95%, measured within 5 points over 1000 obstacles. The opponent is Tock’s plan, not a second skeleton.
- **3D.** Real Three.js (0.170), procedural boxes, lazy chunk. Rooftop chunks sum to **115.90 kB gzip** (budget 160). The view sits on the right of the stage so the skeleton stays visible on the left. WebGL context loss returns home. A laptop FPS measurement was not available here.
- **Bundle.** First load stays under the 55 kB gate.

## Phase 9 — Comet Patrol

- **Steering and fire.** Hip position aims the ship. Shots leave on their own while the battery has charge. Jog steps, including the shoulder-bounce path when the knees are cropped, add a charge. The cue reads "Jog to recharge!" when the battery is empty.
- **Round.** 90 seconds, points score. Wave 1 is five comets. A synthetic sweep plus jog bursts clears it in the unit test.
- **Chunk.** The comet module is **1.97 kB gzip** (budget 12). First load **52.75 kB gzip** (entry 26.18 + zod 26.58), under the 55 kB gate.

## Phase 10 — Nest Party pool to 9

- **Six games.** Rain Maker (hip drop, shoulder fallback when hips are hidden), Pancake Stack (duck), Dragon Paddle (arm pump), Lantern Keeper (open hands pull moths in), Chef's Order (one shared ingredient spawned at the midpoint of both players' hands), UFO Weave (hip steer, duck, head collider). Each file is its own lazy chunk, all under 1.5 kB gzip (budget 12).
- **Marathon.** The 9-round button plays Dumpling Catch, Jelly Bonk, Statue Stop, and the six new games once each. Every one of those nine has its own mechanic, so adjacent rounds never share a family. Touch Targets and Duck & Jump stay in the 3- and 5-round mix (that pool is 11, so a 9-round draw of it could not play every game once). A 5-round sample across seeds includes the new games.
- **Bundle.** First load **52.80 kB gzip** (entry 26.22 + zod 26.58), under the 55 kB gate. Minigame kit 1.02 kB. Rooftop chunks still 115.90 kB.

## Phase 11 — Nest Gym and Breathe & Bend completed

- **Standing substitutions (owner decision 11).** Floor push-up, plank, and glute bridge are not in the gym. The exercises are Wall Push-Up, Standing Plank, and Standing Hip Hinge. Knee taps and side leg raises are the other two. Core Builder is those five. Family Circuit is two players; the block score is the sum of both slots. The `bodyLine` primitive is still deferred: standing plank uses arm reach plus stillness, and the cue text is “Arms to the wall”.
- **Breath.** Moon Breath is a box (4-4-4-4). There is no age band. `?breath=kids` (or `config.kids` in tests) uses 3-3-3-3. The clock is the frame timestamp, so a 4 minute run stays within 50 ms. It advances with no body in frame. `prefers-reduced-motion` keeps the moon a fixed size. Starlight Rest is a six-part scan that also advances with nobody in frame. Child's Pose is pose 11 in the outline library.
- **Poses.** The library is 28 poses. Each synthetic pose matches itself, a left/right swap, and a facing flip. Seated poses (Easy Seat, Butterfly, Seated Forward Fold, Seated Twist) score from the arms, so Desk Unwind still matches when the hips are cropped. Flows: Warrior Path, Balance Builders (`unlockAfter` warrior-path, already in the catalog), Desk Unwind, Floor Flow, Hip & Hamstring Opener. Flow rounds use the catalog minutes.
- **Bundle.** First load **52.82 kB gzip** (entry 26.24 + zod 26.58). Yoga chunk 4.25 kB (budget 25). Gym chunk 5.36 kB (budget 20).

## Phase 12 — recordings and metrics

- **Per-slot recordings.** A saved recording is v2: one slot, `mp33` or `core17` (17 joints), optional events. v1 stays readable. `decodeRecording` is still v1-only; `decodeAnyRecording` accepts both. Player 2's file expands landmark 11 from that slot only. Games and party uploads stay off unless `localStorage['movenest.recordGames'] === '1'`. Workouts, exercises, poses, and flows upload when signed in.
- **Analyzers.** Squat depth is in body-lengths L with a rep tempo. Holds report hip sway in L. Jacks report cadence per second. Lunges report left and right counts. `get_movement_stats` returns that summary. A live Haiku call was not run (no credentials); the tool result is the fact the coach would cite.
- **Size.** 600 core17 frames at 10 Hz gzip under the 200 kB/min cap (the shared test asserts `gzipSync` ≤ `MAX_RECORDING_BYTES_PER_MINUTE`).
- **All-time boards.** Saving a new session bumps `STAT#{playerId}#{activityKey}`. `GET /leaderboard?period=all` reads those rows, so the board stays right past the 1000-session scan. The week board still scans sessions. A retry of the same session id does not bump the stat again. A test writes 1001 squat sessions and still ranks the high scorer.
- **Beacon.** `POST /telemetry` takes `{ sessionId, fps, tier }` and is JWT-authed on the existing Lambda (no new IAM). `tryConsumeBeacon` allows one row per session (`TEL#{sessionId}`, 48 h). The second call is 429 `{ error: 'beacon_sent' }`.
- **Play mix.** Sessions still emit `SessionsSaved` with only the `service` dimension, so the existing dashboard widget keeps matching. A separate `PlayMix` metric carries `family` (`party`, `arcade`, `exercise`, `workout`, `pose`, `flow`). The dashboard has a “Play mix” widget for those six. `game:` maps to arcade and `party:` to party.
- **Token alarm.** `BedrockInputTokens` (namespace MoveNest, dimension `service=coachWorker`) alarms when the daily sum passes 1,000,000. Missing data does not breach. The alarm notifies the existing SNS topic. No wildcard IAM.
- **Bundle.** First load **53.35 kB gzip** (entry 26.78 + zod 26.58), under the 55 kB gate. The new recording helpers live in the module the entry already imported for the pose connectors.

## Phase 13 — Phone Cam

- **Pairing.** `POST /pair` is JWT-only and returns a 6-digit code plus a `pairId`. The item is `PAIR#<code>` with a 10-minute TTL. It is not written on the family partition. `GET`/`POST /pair/{code}/offer` and `/answer` have no authorizer. API Gateway throttles those four routes at 2 rps / burst 5. One offer and one answer; a second post is 409 `pair_used`. After 10 minutes the code reads as `pair_expired`.
- **Non-trickle.** The offer and the answer are posted only after `iceGatheringState` is `complete`, so one HTTP poll is enough. ICE servers are STUN only (`stun:stun.l.google.com:19302`). A TURN url throws. If gathering times out, the screen says same-Wi-Fi is required and that MoveNest does not use a relay.
- **Screens.** `#/phone` is the sender (rear camera, then front). The laptop **Use phone camera** button mints the code when signed in. Guests see “Sign in on this laptop to use a phone as the camera.” The phone is told to keep the page open. A failed, disconnected, or closed peer connection returns the laptop to the webcam. The phone URL is `/?code=123456#/phone`.
- **QR.** The laptop shows a scannable SVG QR (lazy `uqr` chunk, **4.26 kB gzip**) encoding `https://<origin>/?code=XXXXXX#/phone`, with the six digits and URL below as fallback. Quiet zone is 4 modules; modules are dark on white. The QR regenerates when the code is reminted after the 10-minute TTL. Fixture Playwright opens it with `?camera=fixture:*&phoneQr=1`. First load stays **53.86 kB gzip** under the 55 kB gate.
- **Not run here.** A real phone on the same Wi-Fi cannot be attached to this environment, so the ≥ 24 Hz manual test was not run. Signaling, expiry, single use, family isolation, and the two screens are covered by unit tests and a fixture Playwright pass.
- **Metrics.** `PairingStarted` fires when the code is minted. `PairingConnected` fires when the answer is stored (signaling finished, not ICE success). The dashboard widget is titled “Phone Cam”.
- **Bundle.** First load **53.73 kB gzip** (entry 27.15 + zod 26.58). The phone sender, receiver, and signaling client are lazy chunks.

## Phase 14 — docs and the parity table

- **Inventory.** Every row in roadmap §2.3 links to the pull request that landed it. Phases 4–13 point at PR #18 plus the phase commit. Earlier rows point at PRs #3, #5, #6, #8, #14, and #15. Floor push-up, plank, and glute bridge are listed as the standing substitutions.
- **README.** The parity table covers party, yoga, gym, Rooftop Rush, Comet Patrol, the coach, and Phone Cam. The architecture diagram shows the phone stream staying on the laptop. Unit tests at Phase 14 land: **515** (`shared` 40, `web` 392, `backend` 83), above the 500 target. Playwright fixture smokes are separate. Later `main` (OpenAI reviewer + a few more web tests) is higher — see the README for the re-measured `npm test` total.
- **Cost.** `PLAN.md` keeps the ≈ $3–7 monthly estimate. Phone Cam adds no TURN and no WebSocket API. The token alarm is the $1/day guard already priced from Haiku 4.5 input tokens.
- **Demo.** `docs/DEMO-SCRIPT.md` adds the full-parity beats. A family camera recording was not produced here. The fixture screenshots are the stand-in.
- **Bundle.** Unchanged from Phase 13: **53.73 kB gzip**. This commit is documentation only.
