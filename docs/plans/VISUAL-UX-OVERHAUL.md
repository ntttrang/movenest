# Showcase game overhaul: Dumpling Catch

> Plan only. Implement task by task, one commit per task. Scope is **one game** (owner budget decision, 2026-12-08); the other games stay unchanged and are listed under [Later](#later).

**Goal:** turn Dumpling Catch into a polished family game: real art, smooth 60 fps movement, juicy feedback, sound, a how-to-play intro, and a demo mode that makes sense.

**Architecture:** the game keeps its current rules (`handsSpan` basket, scheduled drops). We change four things: the render loop (draw every frame and interpolate landmarks, instead of drawing only when the camera has a new frame), a lazy art and effects module for this game, a richer intro and practice phase in the runtime, and a scripted "Kip plays" demo instead of the static photo.

**Tech stack:** TypeScript, Canvas 2D, hand-made SVG rasterized to `ImageBitmap` at load, Web Audio, MediaPipe Tasks Vision (unchanged), Vitest, Playwright.

## Global constraints

- First-load gzip stays at or below **55 kB** (today 53.86 kB). All new art, sound and code load lazily with the Dumpling Catch chunk.
- Every asset is license-safe for an MIT repo: original work (MIT) or CC0. Record each file in `docs/ASSET-LICENSES.md`.
- Game rules, scoring, session saving and 2-player behaviour stay the same. Existing tests keep passing.
- Do not commit secrets. Do not run the paid OpenAI eval.

---

## 1. Audit (2026-12-08)

The audit used headless Chromium at real speed (timeScale 1), 1280×720, against `npm run dev`. Fixture runs used a local, uncommitted "busy" skeleton that sways, raises hands, ducks and jogs. A real MediaPipe run used Chromium's fake camera fed with a panning clip of `sample-pose.jpg`. The fixture sweep was stopped after six games when the scope shrank; the remaining games were assessed from code.

### Measurements

| Run | Render fps | Frame time p50 / p95 | Long tasks | Pose inference |
| --- | --- | --- | --- | --- |
| 6 games on fixture (no inference) | 60 | 16.7 / 16.8 ms | 0 | none |
| Dumpling Catch, fake webcam + MediaPipe | **2.7** | 350 / 400 ms | 62 in 8 s (max 819 ms) | p50 352 ms, p95 502 ms |
| Dumpling Catch, Try demo pose | **2.8** | 350 / 400 ms | 67 in 8 s | same |

This VM has no GPU (software GL, `llvmpipe`), so 350 ms inference is much slower than a real laptop. The structural problem is real anyway: `main.ts onFrame` calls `tracker.detect()` synchronously inside `requestAnimationFrame` and returns early unless the camera produced a new frame. So **render rate equals inference rate**, and every slow inference is a dropped frame. `runtime.bodiesAt()` (landmark interpolation) exists but nothing calls it. The One-Euro filter uses `beta 0.007`, which makes fast hand movement lag.

### What the art really is

`render/sprites.ts` draws every character and prop in 5–15 lines: Kip, the jellyfish, the flowers and the comets are circles with two dots for eyes. Chef Bao is a white ellipse with an orange rectangle. The basket is an outlined rectangle with a triangle. Tock is a rectangle with a circle head. There are no backgrounds: the stage is the camera image, or a flat grey box in fixture mode, with a skeleton drawn on top. Home cards use one default painting (Kip + Pia + lantern) for most games, so most cards look the same.

### Clarity

- Every game declares `rules.demo` (an animation id), but nothing renders it. The intro is 1 second of plain text, then a plain "3, 2, 1".
- On the play page the **Family sign-in form sits above the game**, so the stage is below the fold (screenshot 05). The Activity dropdown says "Squats" while a catalog game is running.
- The HUD is a side card with "0 pts / Hands together". It does not show where your hands are or why the basket is missing.

### Try demo pose

It streams a still stock photo (a man in Warrior II on a beach) into MediaPipe. The skeleton never moves, so in any game nothing can happen: no catches, no reps, the score stays 0 (screenshot 03). Nothing on screen says it is a preview. The button has the same weight as "Start camera", so people think it is a way to play. (A separate agent is fixing a bug where the button does nothing; this plan redesigns the feature.)

### One line per game

| Game | Worst problem |
| --- | --- |
| Touch Targets | Plain orbs on a skeleton; no hit feedback beyond a dot |
| Duck & Jump | Bars are plain lines; hard to see which to duck and which to jump |
| **Dumpling Catch** | Basket is an outline rectangle, Chef Bao an ellipse; a catch only makes a sound |
| Jelly Bonk | "Helmet" is a half circle; jellyfish are circles |
| Statue Stop | Tock is a rectangle; the freeze state is only text |
| Rain Maker | Cloud and flowers are blobs; squat timing is not visible |
| Pancake Stack | Pancake is an ellipse; the swing timing is unclear |
| Dragon Paddle | Boat is a triangle and a rectangle; progress is hard to read |
| Lantern Keeper | The rule "open your hands so the lantern pulls moths in" contradicts the description "keep moths away" |
| Chef's Order | Ingredients are blobs; the called item is hard to tell apart |
| UFO Weave | Only **3 rocks per round** (`rocks()` never respawns), so play is empty after about 3.5 s |
| Comet Patrol | Comets are circles; no explosions |
| Rooftop Rush | Three.js boxes: the runners are coloured boxes, the obstacles are boxes |
| Nest Gym / Breathe & Bend | Functional; the outline and cue overlays are clear but plain |

Screenshots: [`docs/plans/audit/`](./audit/).

| File | Shows |
| --- | --- |
| `01-dumpling-play-page.jpg` | Dumpling Catch mid-play: basket outline, ellipse Chef Bao |
| `02-dumpling-countdown-stage.jpg` | Countdown "3" on a grey box |
| `03-try-demo-pose.jpg` | Try demo pose: static photo, score stuck at 0 |
| `04-jelly-bonk-stage.jpg` | Jelly Bonk "helmet" |
| `05-play-page-top.jpg` | Sign-in form above the game |

---

## 2. Which game

**Recommended: Dumpling Catch.**

- It shows motion tracking best on video: the basket is held between your real hands on the live camera image, so viewers immediately see that the body is the controller.
- Everyone understands "catch the food" with no reading.
- The mechanic is already sound. All the work goes into look, feel and clarity, not new rules.
- It is 2D canvas, so the art is cheap to load (well under 60 kB) and the best quality per effort. It uses Chef Bao and the Mid-Autumn theme, which matches the brand.
- It is 1–2 players and appears in Nest Party, so the upgrade shows up in two places.

**Alternative: Rooftop Rush.** It is full-body (jump and duck) and 3D, races Tock, and is the biggest "wow" in a video. But it needs 3D models (for example Kenney CC0 glTF kits), costs about 10× the asset bytes, adds GPU load on top of MediaPipe, and its 3D scene hides the player's camera image. It carries more risk for a single run.

---

## 3. Design for Dumpling Catch

### Art direction

- **Mood:** a warm night market at Mid-Autumn. Deep indigo sky, strings of red and gold lanterns, steam rising, a wooden stall counter at the bottom.
- **Style:** flat vector with soft inner shading, thick rounded outlines (3 px at 720p, colour `#2a1b3d`), and big faces with eyes and blush. Reference feel: Overcooked-style food cuteness and Kenney's flat style. No copying.
- **Palette:** indigo `#1d1838`, lantern red `#e5484d`, gold `#ffc857`, dough cream `#fff1dc`, bamboo `#c8a15a`, steam white `#ffffff` at 60%, with Kip teal `#3dd6c6` and Pia orange `#ff8c5a` for players.
- **Camera treatment:** the player stays visible. The background is a frame around the video (lantern strings at the top, a counter strip at the bottom, a soft vignette), not a full replacement. The video is dimmed to 70% so the art pops. The skeleton is **hidden** during play; only the hands get small glowing mitts.

### Assets (all hand-made SVG, MIT, in one lazy module)

| Asset | States / frames | Notes |
| --- | --- | --- |
| Chef Bao (steamed-bun chef) | idle, throw (wind-up and release), cheer, oops | Top centre. Throws each item: the arm swings on spawn |
| Bamboo steamer basket | idle, catch-squash, tilt left/right | Spans the two hands; the width follows the hand span |
| Dumpling (xiaolongbao) | normal, surprised (near the basket), happy (caught) | Spins slightly and wobbles as it falls |
| Golden dumpling (bonus, +30) | sparkle loop | 1 in 10 drops; no rule change other than more points |
| Chili | normal, angry | Bad item, −5 |
| Steam puff, sparkle, chili spark | 3-frame particle sprites | For effects |
| Hand mitts | Kip and Pia colours | Shown on the wrists |
| Background frame | lantern string, counter strip | Drawn once to an offscreen canvas per resize |
| How-to-play card art | Kip holding the basket and sliding | Reuses the sprites above |

Each SVG is a string in TypeScript. At game load it is rasterized once to an `ImageBitmap` at the current device pixel ratio, so drawing costs one `drawImage` per sprite.

### Animation and feedback ("juice")

- **Catch:** the basket squashes (scaleY 0.8, scaleX 1.15, 120 ms, ease-out-back), 8–12 steam and sparkle particles, a floating "+10" that rises and fades over 600 ms, a "pop" sound with pitch rising with the combo, and Chef Bao cheers.
- **Combo:** catches in a row show "×2", "×3"… beside the basket, with a gold ring at ×5. The score itself is unchanged; the combo is visual and audio only, so results stay comparable.
- **Chili hit:** 6 px camera shake for 200 ms, red flash on the basket, chili sparks, a "hiss" sound, and Chef Bao says "oops".
- **Miss:** the dumpling bounces once on the counter, looks sad, and fades. A soft "plop".
- **Falling:** a drop shadow and a small landing marker on the counter, so players know where to move. Dumplings rotate ±10° while falling.
- **Basket follow:** the position eases toward the hands (critically damped spring, about 60 ms), tilts by the height difference between the hands (max 15°), and turns grey and wobbles when it is invalid (hands too far apart or not visible).
- **Last 5 seconds:** a ticking sound and a pulsing timer ring. At the end, confetti and a summary card with the Chef Bao cheer pose.

### Sound

Keep the Web Audio synth as a fallback. Add CC0 samples (Kenney "Interface Sounds" and "Impact Sounds", both CC0): pop, plop, hiss, sparkle, tick, cheer. Add one short CC0 night-market loop (about 20 s, OGG, mono, 64 kbps) at low volume, ducked under speech. Mute (M) covers music and effects.

### How to play (first-time player)

1. **Intro card (4 s, skippable with Space or raised hands):** the title, an animated loop of Kip sliding the basket under a falling dumpling and dodging a chili, and a single line of text: "Hold your hands out like a tray. Catch dumplings, dodge chilies."
2. **Practice catch (untimed):** one slow dumpling falls toward wherever the basket is. Live hints show what the camera sees:
   - no hands → glowing hand outlines and "Show both hands"
   - hands too far apart → the basket goes grey and "Bring your hands closer"
   - basket valid → "Great! Catch it!"

   The round starts after the first catch, or after 10 s.
3. **Countdown:** a large styled "3, 2, 1, Go!" with Chef Bao doing a wind-up.
4. **HUD in the canvas:** big score at the top left (per player, in player colour), a timer ring at the top right, and the combo beside the basket. The side card stays for accessibility, but players do not need to look at it.

In Nest Party, step 2 is shortened to 3 s (rounds are timed) and step 1 to 2 s.

### Demo mode (replaces "Try demo pose" for this game)

- **Rename** the button to **"Watch a demo"**. Make it secondary (smaller, below "Start camera"). It needs no camera and does not load MediaPipe.
- It plays the real game with **Kip as an animated bot**: a scripted skeleton whose hands move toward the next good item's landing spot and away from chilies, with human-like delay and an occasional miss. The bot reads game state and outputs a skeleton the same way a camera would, so it exercises the same code.
- A persistent banner reads: "Preview: Kip is playing. Press Start camera to play yourself." Scores are **not saved**.
- **Keyboard and mouse fallback:** "Play without camera" moves the basket with the mouse or arrow keys, so it still works with no webcam (for example to try it on a laptop in a café). Scores are labelled as practice and not saved.

### Smoothness

- **Draw every `requestAnimationFrame`.** Detection runs on `requestVideoFrameCallback`, and a new detect is skipped if the previous one is still running. Rendering draws at the display rate with `bodiesAt(alpha)`: interpolation between the last two pose frames, plus up to 1 frame of extrapolation, capped at 50 ms.
- **Per-joint One-Euro tuning:** wrists and hands use `minCutoff 1.5, beta 0.08`; other joints keep the defaults.
- **Layout on the play route:** the sign-in panel moves below the stage (collapsed). The stage gets at least 70% of the viewport height. The Activity dropdown shows the real game name for catalog routes.
- **Later, not in this run:** moving inference to a Web Worker with `OffscreenCanvas` / `ImageBitmap`. Only do this if the reference laptop misses the targets below.

### Budgets

| Item | Budget (gzip) |
| --- | --- |
| First load (entry + static imports) | ≤ 55 kB, no change allowed beyond +0.3 kB |
| `dumplingCatch` chunk (logic + fx + demo bot) | ≤ 12 kB |
| Dumpling art chunk (SVG strings) | ≤ 30 kB |
| SFX samples (6 × OGG) | ≤ 60 kB total, fetched when the game opens |
| Music loop | ≤ 160 kB, fetched after Go, optional |

### Performance targets

On the reference laptop (Chrome, integrated GPU, for example an M1 Air or an 11th-gen Intel i5), with MediaPipe running:

- Render 60 fps, frame-time p95 ≤ 20 ms
- Inference ≥ 25 Hz
- Hand-to-basket visual lag ≤ 1 camera frame
- Fewer than 1 long task (> 50 ms) per 10 s

In CI or this VM, where there is no GPU, the testable proxy is a fixture with simulated 150 ms detect latency (`?slowDetect=150`, fixture-only). Render must still be ≥ 55 fps, and the basket must move smoothly (no position jump > 4% of the width between frames).

---

## 4. Tasks

Each task ends with `npm run lint`, `npm test -w @movenest/web` and a commit.

### Task 1: Render every frame, detect on video frames

**Files:**
- Modify: `web/src/main.ts` (`onFrame`, `bindStream`)
- Modify: `web/src/engine/runtime.ts`
- Modify: `web/src/play/catalogSession.ts`
- Modify: `web/src/engine/filters.ts`
- Modify: `web/src/camera/fixtureQuery.ts` (`parseSlowDetectMs`, fixture-only)
- Test: `web/src/engine/__tests__/runtime.test.ts`
- Test: `web/src/engine/__tests__/filters.test.ts`

**Work:**
- Split `onFrame` into `onVideoFrame` (detect, then `run.onPoses`) and `onRender` (rAF; `run.draw(view, nowMs)`).
- Add `RunHandle.draw(view, nowMs)`. It renders using `bodiesAt` with `alpha = (now − lastPoseT) / poseInterval`, clamped to [0, 1.5].
- Add a `LandmarkSmoother` per-joint params map.

**Tests:**
- `draw` called 4 times between two `onPoses` calls yields monotonic wrist positions.
- The wrist filter lags < 30 ms on a 2 Hz sine input.

### Task 2: Engine hooks for rich games

**Files:**
- Modify: `web/src/engine/activity.ts`
  - `ActivityDefinition.assets?: () => Promise<void>` (preload)
  - `intro?: IntroSpec`
  - `practice?: PracticeSpec`
  - `drawOverlay?` (in-canvas HUD)
- Modify: `web/src/engine/runtime.ts` (phases `intro → practice → countdown → playing`; party passes shortened timings)
- Modify: `web/src/render/renderer.ts` (`image(bitmap, at, {scale, rot, sx, sy, alpha})`, `shake(px, ms)`)
- Test: `web/src/engine/__tests__/runtime.test.ts`

**Tests:**
- Practice ends on a `practice-done` event or a timeout.
- Without `practice`, the phase order is unchanged (existing games are not affected).

### Task 3: Dumpling art module

**Files:**
- Create: `web/src/activities/games/dumpling/art.ts` (SVG strings and `loadDumplingArt(dpr): Promise<DumplingArt>`, which rasterizes via `createImageBitmap(new Blob([svg]))`)
- Create: `docs/ASSET-LICENSES.md`
- Modify: `vite.config.ts` (manual chunk `dumpling-art`)
- Modify: `scripts/bundle-budget.mjs` (add a `dumpling-*` ≤ 30 kB rule, and keep it in `LAZY_ONLY`)

**Tests:** every sprite id in the asset table has an SVG; the SVG parses in happy-dom.

### Task 4: Juice (effects module)

**Files:**
- Create: `web/src/activities/games/dumpling/fx.ts`. It is pure: `fxStep(fx, events, dtMs)` and `fxDraw(fx, r, art)`. Particles are a fixed pool of 128, with no allocation per frame.
- Modify: `web/src/activities/games/dumplingCatch.ts`
  - emit `catch`, `chili`, `miss`, `spawn` events with positions
  - basket spring and tilt
  - combo counter (display only)
  - golden dumpling (`schedule` kind `gold`, +30)
- Test: `web/src/activities/games/__tests__/dumplingFx.test.ts`
- Modify: `web/src/activities/games/__tests__/partyGames.test.ts`

**Tests:**
- A catch spawns 8–12 particles and a "+10" floater that dies after 600 ms.
- The pool never exceeds 128.
- The scoring tests are unchanged except for the new gold kind.

### Task 5: Sound

**Files:**
- Create: `web/public/audio/dumpling/{pop,plop,hiss,sparkle,tick,cheer}.ogg` and `night-market.ogg` (CC0; credits in `docs/ASSET-LICENSES.md`)
- Modify: `web/src/engine/audio.ts`
  - `loadSamples(map)`
  - `play(name, {rate})` uses a sample when loaded, otherwise the synth
  - `music(url)` / `stopMusic()`, with ducking during `speak()`
- Test: `web/src/engine/__tests__/audio.test.ts`

**Tests:** falls back to the synth when fetch fails; mute stops the music.

### Task 6: Intro card, practice and in-canvas HUD

**Files:**
- Create: `web/src/activities/games/dumpling/howTo.ts` (animated intro loop drawn with the art)
- Modify: `web/src/activities/games/dumplingCatch.ts` (`intro`, `practice`, `drawOverlay`, live hints from `handsSpan` validity)
- Test: `web/src/activities/games/__tests__/dumplingPractice.test.ts`

**Tests:**
- No hands gives the hint "Show both hands".
- A span over the maximum gives "Bring your hands closer".
- A catch during practice emits `practice-done`.

### Task 7: Watch a demo, and play without a camera

**Files:**
- Create: `web/src/activities/games/dumpling/demoBot.ts`. `botPose(state, tMs, rng): LandmarkPoint[]` returns a standing skeleton with wrists that ease toward a target x, with 180 ms reaction time and a 15% miss chance.
- Create: `web/src/camera/syntheticCamera.ts` (blank stream plus a `posesAt` callback; a generalisation of `createFixtureCamera`)
- Modify: `web/src/main.ts`
  - `startDemo()` uses the bot for this game (other routes keep today's behaviour)
  - add `startPointerPlay()` (mouse or arrow keys move the wrists)
  - add a `demoMode` flag that skips saving
- Modify: `web/src/ui/render.ts` (rename the button to "Watch a demo", add a "Play without camera" button, demo banner `#demo-banner`)
- Modify: `web/src/style.css`
- Test: `web/src/activities/games/__tests__/dumplingDemoBot.test.ts`

**Tests:**
- The bot catches ≥ 60% and ≤ 90% of good drops over 5 seeds.
- Demo mode saves 0 sessions.

### Task 8: Play-page layout

**Files:**
- Modify: `web/src/ui/render.ts`
  - the auth panel moves below the stage, inside a `<details>`
  - the stage is at least 70vh
  - the Activity select shows the catalog title
- Modify: `web/src/style.css`
- Modify: `web/e2e/smoke.spec.ts` (selectors, if moved)

### Task 9: Showcase end-to-end test and capture

**Files:**
- Create: `web/e2e/dumpling-showcase.spec.ts`
- Create: `docs/plans/showcase/` (generated screenshots)

**Flow:**
1. `/?camera=fixture:catch-bot&slowDetect=150#/play/game%3Adumpling-catch` (the bot exposed as a fixture name).
2. Assert the intro card, the practice hint, the countdown, and catches ≥ 3.
3. Assert rAF fps ≥ 55 measured in the page, and the round summary.
4. Record a 25 s `recordVideo` webm and screenshots of: intro, practice, mid-play catch burst, chili hit, summary.
5. Assert that "Watch a demo" shows `#demo-banner` and saves nothing.
6. Run `npm run budget`.

---

## 5. Acceptance criteria

1. **Visual:** side-by-side screenshots (old audit vs new) show:
   - a character-drawn Chef Bao, steamer, dumplings with faces, and the night-market frame
   - no skeleton during play
   - visible catch particles

   The owner approves the 25 s demo video.
2. **Smoothness:**
   - In CI, with 150 ms simulated detect latency, render is ≥ 55 fps and the basket never jumps > 4% of the width per frame.
   - On the reference laptop with a real webcam: 60 fps render, p95 ≤ 20 ms, inference ≥ 25 Hz (measured with `?debug=perf` and logged in `docs/PERF.md`).
3. **First-time players:** 3 people who have never played (at least one child aged 6–10), with no spoken help:
   - each catches ≥ 3 dumplings in the first round
   - each can say the goal in one sentence afterwards
   - none asks what to do during practice

   Record the results in `docs/PERF.md` or the PR.
4. **Demo:** "Watch a demo" works with the camera blocked. The banner is visible the whole time, and nothing is saved. "Play without camera" is playable with the mouse.
5. **Budgets:** `npm run budget` passes. Chunk sizes are within the budget table. First load is ≤ 55 kB.
6. **No regressions:** `npm test`, `npm run lint` and `npm run test:e2e` pass. Nest Party still reaches the podium.

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| Hand-made SVG quality depends on the author's skill | Lock the style with one approved sheet (Chef Bao + dumpling + basket) before drawing the rest. Fallback: adapt CC0-only food sprites (OpenGameArt, filtered to CC0) and record each in `docs/ASSET-LICENSES.md` |
| Extrapolation overshoots on sudden stops | Cap at 50 ms and 1 frame, and blend to 0 when the speed drops |
| Music and speech overlap | Duck the music by −12 dB while speaking |
| Golden dumpling changes the leaderboard | Gold adds points only. Tag the session `catalogVersion: 2` |
| Real-laptop performance cannot be checked in CI | Owner runs a 2-minute check and pastes the `?debug=perf` numbers |

## Later

After the owner approves Dumpling Catch, reuse the same pieces (render loop, intro and practice hooks, effects pool, sample audio, demo bot pattern) game by game. Do one game per run, in this order:

1. Jelly Bonk (head-attached art)
2. Statue Stop (Tock character)
3. Comet Patrol
4. Rooftop Rush, with CC0 glTF models

Fix UFO Weave's three-rock bug and Lantern Keeper's contradictory rule text as small separate PRs. Give each game its own lazy art chunk of ≤ 30 kB.
