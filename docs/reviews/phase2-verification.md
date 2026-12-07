# Phase 2 verification (post-merge review of `main` @ `8ade056`)

Independent review of PRs #5, #6, #8, #9, #10 against `docs/ROADMAP-PARITY.md` (Phase 2 and section 10). Reviewed on 2026-12-07 from a fresh `npm ci` on Node 22, Chromium (Playwright 1.65, headless, software GL).

## 1. Verdict

**Ready for Phase 3, after the small fixes in this PR.** The engine, primitives, catalog/schema and self-hosted MediaPipe are all on `main` and work. The review found four real defects (below), none architectural; all are fixed here with tests. The remaining gaps are known deferrals or small deviations that do not block Phase 3 (section 5).

## 2. Gate results

On `main` (before this PR) and on this branch:

| Gate | `main` @ `8ade056` | This branch |
| --- | --- | --- |
| `npm run lint` (build shared + typecheck x3) | pass | pass |
| Unit tests shared / web / backend | 35 / 289 / 67 = 391 pass | 35 / 292 / 67 = 394 pass |
| `npm run eval:motion` | 17 files, 233 tests pass | same |
| `npm run eval:coach` | 5/5 fixtures, p95 5 ms, input <= 15k | 5/5, p95 6 ms |
| `npm run build` | pass | pass |
| `npm run budget` | pass: entry 24.4 kB gzip (limit 55) | pass: entry 25.7 kB, **first load 52.2 kB** (limit 55) |
| CDK `synth` | pass (`backend/lib` untouched since Phase 1) | pass |
| Playwright e2e (`RUN_E2E=1`, Chromium) | **1 failed, 2 passed**, plus one test that passed vacuously | 4 / 4 pass, 16 s |
| `shellcheck` | not run (not installed; no `scripts/*.sh` changes in Phase 2) | same |

Phase 1 baseline for comparison: 127 tests (12 / 49 / 66), 80.38 kB gzip single entry chunk (`ROADMAP-PARITY.md` section 1).

Not measured (needs the owner's laptop): FPS vs the Phase 1 baseline, `detectForVideo` p95, "first Play <= 1 s after prefetch". `docs/PERF.md` does not exist yet.

## 3. Browser verification

Real Chromium against `vite preview` of the production build (plus the dev server for the 2-player scene).

| Check | Result |
| --- | --- |
| `?camera=fixture:standing` | Skeleton draws, mode badge `Fixture · standing`, no console errors |
| First-load network | `index`, `zod` only. Activity chunks (`targetsActivity`, `yogaActivity`, `dodgeActivity`, `rng`) are fetched on the idle prefetch, not at first paint (this needed the vite fix below) |
| `?camera=fixture:squat&timeScale=2` | 3-2-1 countdown renders un-mirrored on the canvas, then reps count (3 within 30 s) after the fix. On `main` it counted **0** |
| Touch Targets round (`timeScale=16`) | Round summary dialog, 80 pts, saved to history, key `1` switches back to Squats |
| 2-player crossing (patched 2-person fixture) | P1 keeps its colour and count through a full crossing: P1 4 reps, P2 0 |
| P2 leaves frame, then Save & reset | Both players saved (`player-1` 4 reps, `player-2` 3 reps): slot lock works |
| Try demo pose (real MediaPipe) | Skeleton draws on the sample image. Requests: `/vendor/mediapipe/wasm/*`, `/vendor/mediapipe/pose_landmarker_lite.task`, lazy `vision-*.js` chunk. **No** jsDelivr or Google Storage request. `vision` chunk is not requested before Play |
| `?debug=record` | Download button appears and exports the landmark JSON |
| `M` mute, Fullscreen, `[hidden]` | Mute toggles (`aria-pressed`), fullscreen enters `big-screen` mode, leaderboard picker shows 31 options (3 playable activities + all 28 catalog poses) |
| Console | 0 errors, 0 page errors (only expected AudioContext autoplay warnings in fixture mode, and MediaPipe GL driver notices) |

Artifacts: `/opt/cursor/artifacts/` (`01`..`06` screenshots, `05-p2-*` crossing shots, `phase2-prod-walkthrough-fixtures-countdown-summary-mediapipe.webm`, `phase2-two-player-identity-crossing-dev.webm`).

The 2-player scene patches the in-memory `standing` fixture from the page (no repo change) because no 2-player fixture exists yet.

## 4. Bugs found and fixed in this PR

| # | Bug | Evidence | Fix |
| --- | --- | --- | --- |
| 1 | **The shipped `fixture:squat` never counts a rep.** The loop started descending at t=0, so the squat counter calibrated its baseline (first 12 frames) mid-motion, and the fixture clock also kept running through the countdown. A 20 s browser run gave 0 reps; a node run from any start offset gave 0. | New e2e test fails on `main` (`Received: 0`) | `squat-loop.ts` gets a 3 s still lead-in; `main.ts` replays the fixture from its first frame at Go (`fixtureRoundStartMs`). Test: `squatActivity.test.ts` |
| 2 | **Squat rule line and gauge drawn at 0.28 L, counter needs 0.35 L** (PR 2.2 moved the counter to the plan's `theta_d = 0.35`, `squatActivity.draw` kept the Phase 1 value). Squatting exactly to "Squat to this line" never counted. | `squatActivity.ts` vs `motion/hipDrop.ts` | Both use `DEFAULT_SQUAT_CONFIG.downDepthTorsos` via `SQUAT_RULE_DEPTH_TORSOS`. Test asserts a pose at the line counts |
| 3 | **Lazy loading was partly defeated** (PR 2.4). `manualChunks` for `activity-*` made the entry statically import and `modulepreload` the targets and yoga chunks; the budget gate only measured `index-*.js`, so first-load JS was **56.3 kB** (over 55) and passed anyway. | `dist/.vite/manifest.json` `index.html.imports`; `dist/index.html` modulepreload tags | Removed the three activity `manualChunks` rules. `scripts/bundle-budget.mjs` now sums the first-load graph (entry + static imports) against 55 kB and fails if a lazy chunk (`vision`, `amplify`, activities) is in it. Verified: the old config now fails the gate (exit 1, 56.27 kB); the fixed config passes (52.24 kB) |
| 4 | **After a round completes, Save & reset, `Space` and activity switching did nothing visible** (the frame loop had stopped; only "Play again" restarted it), and each of those presses **re-saved the finished round** (5 duplicate rows in one run, inflating leaderboard sums). Present since Phase 1; Phase 2 kept it. | e2e "round summary, activity switch and a single saved session" fails on `main` | `resetActivity` restarts the rAF loop when the camera is ready; `persistSessionSnapshot` clears `sessionStartedAt` after saving |
| 5 | The e2e suite was weaker than it looked: `home shell renders` failed on `main` (`getByText('MoveNest')` is ambiguous: strict-mode violation), and `Try demo pose keeps working` asserted a truthy `data-state` that is always `idle`. | `RUN_E2E=1 npm run test:e2e` | Rewrote the four tests (see section 2). `web/test-results/` is now git-ignored |

## 5. Plan conformance

Legend: **Done**, **Partial**, **Missing**, **Deviated**.

### PR 2.1: engine core, screen space, slot lock

| Deliverable / acceptance | Status | Evidence |
| --- | --- | --- |
| `engine/{types,identity,body,filters,calibration,rng,perf}.ts` | Done | all present under `web/src/engine/`. `filters.ts` (One-Euro) and `calibration.ts` are not yet used by the live loop (only tests), expected until activities are rewritten |
| `engine/runtime.ts` (ActivityRuntime) | **Missing** (known deferral) | no file; `main.ts` still owns phases. Countdown is `engine/countdown.ts` |
| `activities/legacy.ts` adapter, port squat/targets/dodge/yoga | Done (pass-through) | `legacy.ts` `fromLegacy` + `LEGACY_META` used by `manifest.ts` |
| Software mirroring, remove canvas `scaleX(-1)` | Done | `style.css` L124-133 mirrors only `video`; `mirrorLandmarksToScreen` in `engine/body.ts`; canvas text verified un-mirrored in screenshots |
| DOM HUD diffing, no `innerHTML` during play | **Partial** | `ui/render.ts` `renderActivityHud` skips identical signatures, but rewrites `innerHTML` whenever any text changes (the `Depth x.xxL` readout changes nearly every frame while someone is in view) |
| Slots locked at round start (P2 save loss) | Done | `main.ts` `identity.lock` at Go + `startActivity` slot count; browser-verified. No direct unit test (gap) |
| Temporal identity lock, crossing test | Done | `engine/identity.ts`, `identity.test.ts` "keeps slots when players cross"; browser crossing verified. Uses normalized x, not iso units (`x*aspect`) as in section 3.3: minor deviation |
| `landmarker.ts`: pinned WASM, GPU -> CPU fallback | **Partial** | self-hosted copy comes from `node_modules` (pinned by install); CDN fallback hard-codes `0.10.35` (matches today, will drift); fallback code exists (`landmarker.ts` L47-66) but there is **no "reduced accuracy" notice and no test** that a throwing GPU delegate falls back |
| `main.ts` shrinks to wiring | **Deviated** | 833 -> 1012 lines (deferred with the runtime rewrite) |
| Existing tests pass | Done | one Phase 1 test replaced (sort order is now screen space) |
| FPS within 10% of Phase 1 | Not measured | owner's laptop |

### PR 2.2: motion primitives

| Primitive / deliverable | Status | Evidence |
| --- | --- | --- |
| `oneEuro` | Done | `engine/filters.ts` (not applied to the live loop yet) |
| `torsoLength` (EMA 0.2, +-5 %/s) | **Missing** | only raw per-frame `L` (`engine/landmarks.ts`) and calibration `L0`; no smoothed/rate-limited primitive |
| `hysteresis`, `hipDrop`, `shoulderDrop`, `kneeAngle`, `stillness`, `motionEnergy`, `lateral`, `jogInPlace`, `duckJump`, `armPump`, `handPoint`+`reach`, `headCollider`, `handsSpan`, `jacks`, `framing` | Done | `web/src/motion/*.ts`, each with a test file; thresholds match section 4 |
| `bodyLine` | **Missing** | not in `motion/`; needed by standing-plank / wall push-up (Phase 6), not Phase 3 |
| `segmentMatch` | Deferred to 5.1 (as planned) | - |
| `shared/src/testing/skeleton.ts` | **Partial** | 2D pose builders (`standingPose`, `squatBottomPose`, ...). The 3D generator with yaw, `CameraSpec` noise/dropout/crop and `synthSequence` from section 6.2 is not there |
| Re-base squat / Duck & Jump | Done | `logic/squatCounter.ts` uses `hipDrop`/`shoulderDrop`; `dodgeActivity.ts` uses `detectDuckJump`. Bug 2 above was a leftover of this re-base |
| `fast-check`, golden + invariance tests, >= 120 new tests | Done | dev dependency; properties inline in the test files; 229 motion tests |
| Front-view squats and cropped feet count | Done | `motion/__tests__/integration.test.ts` |

### PR 2.3: catalog and schema v2

| Deliverable | Status | Evidence |
| --- | --- | --- |
| `shared/src/catalog.ts` (13 games, 10 exercises, 5 workouts, 9 flows, 28 poses, party) | Done | `catalog.ts`; Decision 11 standing names present |
| Additive `Activity` / `Score` / `SessionResult`, `activityKey()` | Done | `domain.ts`, `catalog.test.ts` |
| `rankPlayers` by catalog `combine` / `better` | Done | `leaderboard.ts`; tests for time (lower better), match, flow, v1/v2 same board |
| `LeaderboardQuerySchema` accepts `ActivityKey`, legacy params | Done | `backend/src/api/router.ts` L79-96 (`router.test.ts` +14 lines) |
| `unlockedActivities` on keys and families | Done | `backend/src/coach/checks.ts` L67+ |
| `LocalSessionStore` reads v1 and v2 | Done | `storage/LocalSessionStore.ts` |
| Leaderboard picker from the catalog | **Partial** | `render.ts` builds options from catalog keys/titles, but only lists the 3 playable activities + 28 poses (31), not every catalog entry (the other games, workouts and flows have no way to be played yet); the backend accepts any key. Acceptable until those activities land: extend `PLAYABLE_LEADERBOARD_KEYS` with each |
| Save queue with `keepalive` | **Partial** | `keepalive` flag on unload save only; no queue/retry (the plan's retry/concurrency text is for Party saves in 4.3) |
| CDK synth unchanged, coach evals pass | Done | no `backend/lib` diff; synth + 5/5 evals |

### PR 2.4: fixtures, lazy load, budget, self-hosting

| Deliverable | Status | Evidence |
| --- | --- | --- |
| `?camera=fixture:<name>`, `?timeScale` | Done (bug 1 fixed) | `camera/fixture.ts`; only `squat` and `standing` fixtures exist, no 2-player fixture |
| `?debug=record` download | Done | button exports landmark JSON (not gzip) |
| `?debug=perf` overlay | **Partial** | `PerfMonitor` collects samples; nothing renders them |
| `web/e2e/` smoke with demo pose + fixture flows | **Partial** -> improved here | four tests now; still no Ready Check / party / workout flows (those features do not exist yet) |
| `activities/manifest.ts` with `import()` per activity | Done (bug 3 fixed) | `manifest.ts` |
| Lazy `vision` chunk | Done | `vision-*.js` only after Play; idle prefetch outside fixture mode |
| Lazy `api` chunk | **Missing** | API clients live in the entry; harmless while first load is 52 kB |
| `build.manifest` + `bundle-budget.mjs` in CI | Done -> strengthened | `ci.yml` "Bundle budget" step; first-load gate added here |
| `eval:motion` scaffold | Done | wraps vitest over motion tests; not in `ci.yml` |
| Entry <= 55 kB (from 80.38) | Done | 25.7 kB entry, 52.2 kB first load incl. `zod` |
| "CI fails when over budget (proven)" | Done here | proven locally (old config -> exit 1) |
| e2e passes on CI < 4 min | **Deferred** | CI step only runs when repo variable `RUN_E2E=1`; local run 16 s |
| Self-hosted MediaPipe (Decision 14) | Done (cache headers Partial) | `scripts/vendor-mediapipe.mjs`, web `prebuild`, `.gitignore`d; verified in browser. No immutable cache headers on `/vendor/*`, and `BucketDeployment` default memory has not been exercised with ~39 MB of WASM: check on first deploy |

### Recorded decisions (section 10)

| # | Applies in Phase 2? | Status |
| --- | --- | --- |
| 1, 2 | Names in catalog | Done (titles match the approved cast and activity names) |
| 3 | No raster art | Done (none added) |
| 4, 5, 6, 7, 15, 16, 18 | Later phases | n/a (catalog `party` / `time` shapes already fit 4 and 5) |
| 8 | No `ageBand` | Done (absent from shared, backend, web) |
| 9 | Recordings off for games/party | Not yet: `persistSessionSnapshot` records every activity when signed in. Deferred to 12.1 as the Phase 2 note says |
| 10 | English first | Done |
| 11 | Standing exercise ids | Done (`wall-push-up`, `standing-plank`, `standing-hip-hinge`) |
| 12 | Synthetic fixtures first | Done |
| 13 | Demo login + 5 reports/day | Unchanged |
| 14 | Self-host MediaPipe | Done (see above) |
| 17 | $10 budget alarm | Unchanged |

Policy note (section 3.6): `README.md` line 7 still names Fire Motion as the inspiration. It predates the roadmap; the rule says no Fire Motion names anywhere including the README, so it is the owner's call.

## 6. Known deferrals: acceptable?

| Deferral | Judgment |
| --- | --- |
| `ActivityRuntime` full rewrite behind `fromLegacy` | **Acceptable, not a Phase 3 blocker.** Phase 3 (carousel home, input router, Ready Check) can sit on `main.ts` + manifest. It becomes a blocker before Phase 4 (Nest Party needs runtime phases and sequencing), so schedule it first in 4.1 |
| `segmentMatch` to 5.1 | Acceptable (the plan says so) |
| P2 recordings / `repStats`, leaderboard 1000-session cap to Phase 12 | Acceptable (Decision 9 note) |
| e2e CI-gated by `RUN_E2E` | Acceptable for now, but set the variable (or make the job required) before Phase 3 lands UI-heavy PRs; the suite is now meaningful |
| Missing `torsoLength` smoothing, `bodyLine`, 3D synthetic generator, `debug=perf` overlay, GPU fallback notice, HUD innerHTML | Acceptable: none is on Phase 3's path. Pick up `torsoLength` with 3.2 (Ready Check calibration) and `bodyLine` with 6.1; add the CPU-fallback notice and a landmarker fallback test in 3.x |

## 7. Phase 1 regressions

No Phase 1 feature was lost in the stacked rebase. Checked by diff (`4667bab..HEAD`) and browser: countdown, audio bus mute, round summary, fullscreen/big-screen, `[hidden]` CSS, player picker and coach client code and tests, targets aspect-correct hits, dodge per-obstacle hits, Tree pose, left-to-right slot order (now via identity lock), leaderboard (generalized by 2.3). Tests removed by Phase 2: one (the raw-X sort test, replaced by the screen-space identity tests). The only true regression is bug 2 (squat rule line vs threshold). Bugs 1, 3, 4 are Phase 2 or pre-existing defects, not merge losses.

Not exercised: Cognito sign-in / coach / Plan Lab against a deployed API (no AWS here), real webcam, fullscreen on a real display.
