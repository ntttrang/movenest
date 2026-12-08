# MoveNest roadmap: Fire Motion feature parity (browser edition)

> **Historical phase plan.** The inventory (§2.3) and recorded decisions (§10) remain review references. For the recruiter-facing product story see [README.md](../README.md). For a short inspiration → MoveNest naming map see [DESIGN-NOTES.md](./DESIGN-NOTES.md).

**Status:** Phases 1–14 **done** on `main` ([PR #18](https://github.com/ntttrang/movenest/pull/18) and earlier). Owner decisions recorded 2026-12-07 (section 10). OpenAI PR reviewer: [PR #17](https://github.com/ntttrang/movenest/pull/17).
**Baseline:** Originally written against `main` after PR #3 (parity Phase 1) and PR #4 (this roadmap). Earlier: PR #1 AWS setup scripts, PR #2 skeleton recordings + CloudWatch.
**Goal:** full feature parity with [Fire Motion](https://devpost.com/software/fire-motion) ([demo video](https://www.youtube.com/watch?v=TqMNeyZ2qWg)) **except** the Fire TV / Unity / Android-companion platform. MoveNest stays a single browser tab with a laptop webcam, on-device MediaPipe, and the AWS + Bedrock backend that already exists.
**Ground rule:** MoveNest uses its own names, characters and art. Nothing is copied from Fire Motion except the *mechanics*, which are generic (catch, dodge, freeze, squat, hold a pose).

> **Phase 1 (PR #3) through Phase 14 are merged.** Phase 1 covered gap-review bugs and top-5 gaps; Phases 2–14 extended the engine, catalog, Nest Party / Gym / Breathe & Bend, Rooftop Rush, Comet Patrol, recordings, Phone Cam, and the portfolio docs. Section 9 still explains how Phase 1 foundations were extended. The inventory table in §2.3 is the live parity checklist.

---

## Contents

1. [Where main stands today (review claims re-verified)](#1-where-main-stands-today)
2. [Feature inventory: Fire Motion → MoveNest](#2-feature-inventory-fire-motion--movenest)
3. [Architecture](#3-architecture)
4. [Motion primitive library (formulas and thresholds)](#4-motion-primitive-library)
5. [AWS and AI integration for the new activities](#5-aws-and-ai-integration)
6. [Test strategy](#6-test-strategy)
7. [Phases and PRs](#7-phases-and-prs)
8. [Convincing-demo cut line vs full parity](#8-convincing-demo-cut-line-vs-full-parity)
9. [Coordination with Phase 1](#9-coordination-with-phase-1)
10. [Open questions for the owner](#10-open-questions-for-the-owner)

---

## 1. Where main stands today

> Historical snapshot. For current counts, bundle size, and status, use [README.md](../README.md). Phases 1–14 are merged; the inventory in §2.3 is the live checklist.

The Gemini review (`main` @ `e83f173`) was re-checked against `main` @ `6e3a3a3` on 2026-12-07 after `npm ci`.

**Measured baseline**

| Metric | Value on `6e3a3a3` |
| --- | --- |
| Tests | 113 passing (shared 12, web 35, backend 66); the review counted 97 before PR #1/#2 |
| Main JS chunk | **80.38 kB gzip** (`index-*.js`, 264 kB raw). Amplify Auth stays code-split (auth 24.9 kB, tokenProvider 15.4 kB, esm 7.2 kB gzip) |
| `PLAN.md` P1 ceiling | 60 kB gzip, so main is about 20 kB over |
| Activities | 4 modules: `squat`, `targets`, `dodge`, `yoga` (tree, warrior2, chair) |
| `@mediapipe/tasks-vision` | npm package resolves to `0.10.35`, but `web/src/pose/landmarker.ts` loads WASM from `@1.3.0` on jsDelivr |

**Review claims, re-verified**

| Claim | Still true on `6e3a3a3`? | Who fixes it |
| --- | --- | --- |
| Recordings + CloudWatch "in progress" | **No longer true.** Merged in PR #2: presigned PUT/GET, History → Replay, `createS3MovementStats` feeds `get_movement_stats`, a dashboard, 6 alarms and a DLQ | done |
| Dodge counts a hit on every frame | Yes (`web/src/activities/dodgeActivity.ts`, obstacle loop around lines 116–133) | Phase 1 |
| Tree pose angles inverted | Yes (`yogaActivity.ts` lines 28–29) | Phase 1; replaced by segment matching in PR 5.1 |
| Targets: hit radius vs drawn radius, 1P side bias, unfair spawn | Yes (`targetsActivity.ts` lines 48, 106, 118) | Phase 1 |
| 2P identity follows detection order | Yes (`main.ts` `onFrame`, `poses` never sorted) | Phase 1; temporal lock in PR 2.1 |
| Coach poll reads `data.job` | Yes (`web/src/api/coachClient.ts` lines 82–83) | Phase 1 |
| Hardcoded `player-1` | Yes (`main.ts` lines 183, 358) | Phase 1 |
| No `confirmSignUp` UI; stale ID token | Yes (`main.ts` line 330 captures `session.idToken`) | Phase 1 |
| Leaderboard reaches only `warrior2` yoga | Yes (`ui/history.ts` lines 106–107, `ui/render.ts` line 117) | Phase 1; generalized in PR 2.3 |
| Squat uses a 2D knee angle; sticky "Go lower" | Yes (`logic/squatCounter.ts`) | Phase 1 helpers; hip-drop in torso lengths in PR 2.2 |
| WASM version mismatch | Yes. **Not in Phase 1 scope** | PR 2.1 |
| No GPU → CPU delegate fallback | Yes. **Not in Phase 1 scope** | PR 2.1 |
| `syncHud()` rebuilds `innerHTML` every frame | Yes (`ui/render.ts` lines 165, 175) | PR 2.1, if Phase 1 leaves it |
| Player 2's score dropped if they leave frame before save | Yes (`main.ts` line 177 uses the live `activePlayerCount`) | PR 2.1 (slots lock at round start) |
| `beforeunload` save without `keepalive` | Yes | PR 2.3 |
| Canvas mirrored by CSS, so canvas text renders backwards | Yes (`style.css` lines 124–127) | PR 2.1 (screen-space landmarks) |

**New findings the review missed** (they matter for the roadmap):

- **Every player's session uploads the same 2-person recording**, and `repStats` always analyzes `frame.poses[0]` (`main.ts` lines 191–197, `shared/src/movement.ts` line 95). Player 2's movement stats describe Player 1. Fixed by per-slot recordings in PR 12.1. Until then, Phase 1's left-to-right sort makes `poses[0]` at least consistently the left player.
- **The activity set is closed in four places**: `ActivitySchema` (shared), `LeaderboardQuerySchema` enum (`backend/src/api/router.ts` line 74), `unlockedActivities()` keyed on `activity.kind` (`backend/src/coach/checks.ts`), and the leaderboard `<select>`. PR 2.3 replaces all four with one shared catalog.
- **`get_movement_stats` only understands squats** (knee-angle depth and tempo). Every new activity needs a generic analyzer (PR 12.1).
- **`MAX_SESSIONS_SCANNED = 1000`** (`backend/src/lib/repository.ts`) quietly truncates all-time leaderboards once a family has many short party rounds. Write-time aggregates in PR 12.2 fix this.

---

## 2. Feature inventory: Fire Motion → MoveNest

### 2.1 Source of truth for the inventory

The Devpost text confirms the top-level structure: two carousels (GAMES, WORKOUTS); Party Match (2P, random run of **nine** head-to-head minigames, cartoon art on bodies, also playable singly); Blaster Bash (1P step-to-aim, jog-to-reload); Dash Duel (2P 3D race, AI runs the empty lane); Yoga Flow (28 poses, 9 sessions, part-by-part green outline, stillness-gated holds, breathing circle); Fit Coach (10 exercises, 5 workouts, one cue at a time); torso-length normalization; shoulder fallback; mirror- and side-invariant pose matching; difficulty-scaled tolerance; "every rule is drawn on screen".

Devpost names **four** minigame mechanics: catch eggs in a held basket, pop bubbles with a beak on your face, freeze when the owl looks, and duck to drop puppies onto a tower. The other five (keep honey from bees, flap to race, balloon-head dodging, squat to drop onto traffic, grab what the scientist holds) come from the Gemini review of the demo video. **I could not verify those five independently** (the video page is not readable from this VM), so open question 2 asks the owner to confirm them. The MoveNest designs below only depend on the *mechanic* of each, so a correction changes one row, not the architecture.

### 2.2 MoveNest cast and art direction (original)

- **Kip** (Player 1, teal `#3dd6c6`) and **Pia** (Player 2, orange `#ff8c5a`): round "nestmate" blobs that keep the existing player colors. They appear on cards, scoreboards and podiums. Shapes differ as well as colors (Kip is round, Pia is a rounded triangle) so players aren't told apart by color alone.
- **Tock**: a small wind-up robot who referees party games.
- **Chef Bao**: a steamed-bun chef for the food games.
- A light **Mid-Autumn / lantern-night** flavor (lanterns, mooncakes, dragon boats) as a nod to the owner's Vietnam base, without making the app region-specific.
- All art is procedural vector (SVG path data rendered to canvas); see section 3.6.

### 2.3 Inventory table

| Fire Motion feature | MoveNest equivalent (original name) | Mechanic / primitive | MoveNest today | Lands in |
| --- | --- | --- | --- | --- |
| Party Match (2P random 9-game run with scoreboard) | **Nest Party**: seeded random run of 3 / 5 / 9 rounds, stars per round, podium | Party sequencer | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`, `a4f7ba1`) |
| Mini Games (any one) | **Party Picks**: play any single minigame, 1P practice or 2P | Same modules | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`, `a4f7ba1`) |
| Egg Drop (catch in held basket) | **Dumpling Catch**: hold a steamer basket between your hands and catch falling dumplings from Chef Bao; dodge the chili peppers | `handsSpan` collider | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`) |
| Bubble Trouble (beak pops bubbles) | **Jelly Bonk**: a diver helmet is drawn on your head; bonk drifting jellyfish to pop them | `headCollider` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`) |
| Dance and Freeze (owl looks) | **Statue Stop**: dance while the music plays; freeze when Tock spins around | `motionEnergy` + `stillness` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`) |
| Pigeon Poo (squat to drop on traffic) | **Rain Maker**: you are a cloud over a garden; squat to rain on thirsty flowers, not on picnics | `hipDrop` / `shoulderDrop` timing | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| Dog Tower (duck to drop puppies on a tower) | **Pancake Stack**: a pancake swings above your head; duck to drop it onto your plate; tallest stack wins | `duckJump` (duck edge) timing | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| Flap Race (flap arms to race) | **Dragon Paddle**: pump your arms to paddle a dragon boat to the finish | `armPump` cadence | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| Bee Off (keep honey away from bees) * | **Lantern Keeper**: carry a paper lantern between your hands and keep it away from curious moths | `handsSpan` + homing spawner | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| Mad Scientist (grab what is shown) * | **Chef's Order**: Chef Bao calls an ingredient; grab the matching one before your opponent | `reach` + reaction timer | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| Dodge It (balloon head dodges junk) * | **UFO Weave**: your head pilots a tiny UFO; lean and duck to weave through asteroids | `headCollider` + `lateral` + `duckJump` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`a4f7ba1`) |
| (MoveNest originals kept) | **Touch Targets**, **Duck & Jump** join the party pool as bonus rounds | existing, re-based on primitives | done | [PR #6](https://github.com/ntttrang/movenest/pull/6) and [PR #18](https://github.com/ntttrang/movenest/pull/18) (`08d295b`) |
| Blaster Bash (1P step to aim/dodge, jog to reload) | **Comet Patrol**: step left/right to steer a little patrol ship; it auto-fires at comets; jog on the spot to recharge | `lateral` + `jogInPlace` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`484297b`) |
| Dash Duel (2P 3D race, AI fills the empty lane) | **Rooftop Rush**: 3D two-lane rooftop run; hop hurdles and crates, duck under spinning fans, collect lantern gems; Tock's robot runs the empty lane solo | `duckJump`, optional `jogInPlace` boost; Three.js lazy | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`7444d90`) |
| Fit Coach: 10 exercises | **Nest Gym**: squat, reverse lunge, jumping jack, high knees, cross-body knee tap, side leg raise, squat hold, wall push-up, standing plank, standing hip hinge | per-exercise counter + form rules | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`58c9f8a`, `13280b6`) |
| Fit Coach: 5 workouts | **Wake-Up Five**, **Leg Day Lite**, **Cardio Burst**, **Core Builder**, **Family Circuit** (2P co-op) | workout runner | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`58c9f8a`, `13280b6`) |
| One cue at a time | **Cue arbiter**: highest-priority violated form rule, debounced, spoken and drawn | `CueArbiter` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`58c9f8a`) |
| Hold timing | Holds count only while matched **and** still | `stillness` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`ed7ce63`, `58c9f8a`) |
| Yoga Flow: 28 poses, 9 sessions | **Breathe & Bend**: 28 poses, 9 sessions (section 2.5) | `segmentMatch` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`ed7ce63`, `13280b6`) |
| Pose outline, green part by part | **Ghost outline** anchored to the player, each segment green / amber / red | renderer `outline()` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`ed7ce63`) |
| Mirror / side invariance | Evaluate the pose and its left-right mirror; per-pose front or side target | `segmentMatch` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`ed7ce63`) |
| Difficulty tolerance τ | Beginner 28°, intermediate 20°, advanced 14° | `segmentMatch` | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`ed7ce63`) |
| Breathing / meditation with breathing circle | **Moon Breath** (a waxing/waning moon guide) and **Starlight Rest** (body scan with a stillness meter) | timer + optional stillness | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`13280b6`) |
| Home with GAMES / WORKOUTS carousels, remote-driven | **Carousel home**, keyboard + Gamepad API + optional "hand hover" dwell select | `InputRouter` | done | [PR #14](https://github.com/ntttrang/movenest/pull/14) |
| Every rule drawn on screen | Rule overlays for every activity; intro card with a one-line rule + demo animation | renderer | done | [PR #3](https://github.com/ntttrang/movenest/pull/3), [PR #6](https://github.com/ntttrang/movenest/pull/6), and [PR #18](https://github.com/ntttrang/movenest/pull/18) |
| (implicit) framing / onboarding | **Ready Check**: framing silhouette, lighting check, calibration, "raise a hand to start" | `framing` | done | [PR #15](https://github.com/ntttrang/movenest/pull/15) |
| Torso-length normalization + shoulder fallback | Everything measured in `L` (torso length); squat and lunge fall back to shoulders when hips are cropped | `BodyFrame`, `hipDrop` / `shoulderDrop` | done | [PR #8](https://github.com/ntttrang/movenest/pull/8) |
| Left player is P1 | Left-to-right at round start, then a temporal identity lock | `identity.ts` | done | [PR #6](https://github.com/ntttrang/movenest/pull/6) |
| Phone as camera | **Phone Cam**: optional WebRTC page; the phone streams video to the laptop tab, and inference stays on the laptop | WebRTC + signaling via existing HTTP API | done | [PR #18](https://github.com/ntttrang/movenest/pull/18) (`2372112`) |
| 500+ automated tests | Golden fixture tests per primitive and activity; target ≥ 500 tests | test harness | 609 via `npm test` (shared 40, web 396, backend 83, OpenAI reviewer 90) | [PR #18](https://github.com/ntttrang/movenest/pull/18), [PR #17](https://github.com/ntttrang/movenest/pull/17) |
| Fire TV / Vega / Unity / Android app | **Out of scope** by owner decision | — | out of scope | [PR #5](https://github.com/ntttrang/movenest/pull/5) |
| Local-only, no account | MoveNest keeps guest mode local-only; signed-in families add the AWS features (MoveNest goes further here) | — | done | [PR #3](https://github.com/ntttrang/movenest/pull/3) |

\* mechanic reported by the Gemini video review only; see open question 2.

### 2.4 Nest Gym details

| Exercise | Type | Counter | Framing (fallback) | Form rules, highest priority first |
| --- | --- | --- | --- | --- |
| Squat | reps | `hipDrop` hysteresis | full body (upper body via `shoulderDrop`) | sit lower; knees out (front view); chest up (side view) |
| Reverse lunge | reps, alternating | `hipDrop` + which knee drops | full (upper) | step back further; front knee over ankle |
| Jumping jack | reps | open/closed state machine | full | arms all the way up; feet wider |
| High knees | reps + cadence | `jogInPlace` (lift ≥ 0.45 L) | hips + knees | knees to hip height; keep going |
| Cross-body knee tap | reps, alternating | opposite wrist within 0.35 L of knee | hips + knees + wrists | lift the knee higher; cross the middle |
| Side leg raise | reps, alternating | leg abduction angle > 30° | full | stand tall (no torso lean) |
| Squat hold | hold | `hipDrop` ≥ 0.30 L and `stillness` | full (upper) | sit lower; stay still |
| Wall push-up *(standing; replaces floor push-up — Decision 11)* | reps | elbow angle hysteresis 100° / 155° (front/side) | upper body | keep body line; go lower |
| Standing plank hold *(standing; replaces floor plank — Decision 11)* | hold | arms extended to wall/desk, body line + `stillness` | upper body / hips-up | hold the line; stay still |
| Standing hip hinge *(standing; replaces floor glute bridge — Decision 11)* | reps | hip hinge depth ≥ 0.25 L then return | hips-up / full | hinge from hips; stand tall |

| Workout | Level | Length | Blocks |
| --- | --- | --- | --- |
| Wake-Up Five | beginner | 5 min | jacks 30 s, squats ×10, high knees 30 s, reverse lunges ×8, squat hold 20 s; 15 s rests |
| Leg Day Lite | beginner/intermediate | 10 min | squats, reverse lunges, squat hold, jacks ×2 rounds (side leg raises and glute bridges join after PR 11.1) |
| Cardio Burst | intermediate | 8 min | 30 s on / 15 s off: jacks, high knees, squats, reverse lunges ×2 |
| Core Builder | intermediate | 8 min | standing plank, knee taps, standing hip hinges, wall push-ups, side leg raises |
| Family Circuit | all (2P) | 10 min | co-op totals ("40 squats together", "60 knee taps together") alternating with versus blocks |

Wake-Up Five, Leg Day Lite and Cardio Burst use only the five exercises from PR 6.1, so they ship in PR 6.2. Core Builder and Family Circuit need the PR 11.1 exercises.

### 2.5 Breathe & Bend details

28 poses (standard yoga names are generic and fine to use): **standing** Mountain, Tree, Chair, Warrior I, Warrior II, Reverse Warrior, Triangle, Extended Side Angle, Goddess, Crescent Lunge, Standing Forward Fold, Half Lift, Standing Side Bend, Warrior III; **advanced balance** Dancer, Eagle; **floor / kneeling** Downward Dog, Plank, Cobra, Child's Pose, Cat, Cow, Low Lunge, Bridge; **seated** Easy Seat, Butterfly, Seated Forward Fold, Seated Twist.

| # | Session (original name) | Level | Length | Poses / content | PR |
| --- | --- | --- | --- | --- | --- |
| 1 | Sunrise Stretch | beginner | 6 min | Mountain, Standing Side Bend, Standing Forward Fold, Half Lift, Chair, Mountain | 5.1 |
| 2 | Little Tree Adventure (kids) | beginner | 5 min | Mountain, Tree, Goddess, Chair, Warrior II | 5.1 |
| 3 | Moon Breath | breathing | 4 min | Easy Seat + Breathing Moon (box 4-4-4-4; kids 3-3-3-3) | 11.2 |
| 4 | Starlight Rest | meditation | 6 min | Child's Pose → lying body scan (stillness meter) → Easy Seat breaths | 11.2 |
| 5 | Warrior Path | intermediate | 10 min | Warrior I, Warrior II, Reverse Warrior, Extended Side Angle, Triangle, Goddess | 11.3 |
| 6 | Balance Builders | intermediate/advanced | 8 min | Tree, Warrior III, Dancer, Eagle, Mountain | 11.3 |
| 7 | Desk Unwind | beginner (upper body only) | 5 min | Easy Seat, seated Standing Side Bend, Seated Twist, seated Cat/Cow (upper-body segments only, for a laptop on a desk) | 11.3 |
| 8 | Floor Flow | intermediate | 10 min | Cat, Cow, Downward Dog, Plank, Cobra, Child's Pose, Low Lunge | 11.3 |
| 9 | Hip & Hamstring Opener | beginner | 8 min | Low Lunge, Crescent Lunge, Seated Forward Fold, Butterfly, Bridge | 11.3 |

---

## 3. Architecture

### 3.1 Module layout (target)

```
web/src/
  engine/                 # activity runtime, no DOM in logic
    types.ts              # ActivityDefinition, FrameInput, BodyFrame, events (3.2)
    runtime.ts            # loop: poses → BodyFrames → step → draw → events; phases
    identity.ts           # left-to-right at round start + temporal lock
    body.ts               # landmarks → BodyFrame (screen space, iso units, L, W)
    filters.ts            # One-Euro filter per landmark
    calibration.ts        # baseline capture (standing still 1 s)
    rng.ts                # seeded mulberry32; no Math.random in activities
    sequencer.ts          # Nest Party / workouts / yoga sessions as step lists
    perf.ts               # rolling p50/p95 for detect/step/draw; ?debug=perf
  motion/                 # pure primitives (section 4), each with *.test.ts
    hipDrop.ts shoulderDrop.ts hysteresis.ts stillness.ts motionEnergy.ts
    lateral.ts jog.ts duckJump.ts armPump.ts colliders.ts handsSpan.ts
    segmentMatch.ts framing.ts jacks.ts angles.ts (moved from logic/)
  render/
    renderer.ts           # Renderer interface over Canvas 2D (3.4)
    sprites.ts            # Path2D/ImageBitmap cache from art/
    overlays.ts           # rule lines, rings, ghost outline, labels
    particles.ts
  art/                    # original SVG path data as TS modules (no binary assets)
  audio/                  # Phase 1 sfx.ts + voice.ts, extended: bus.ts, music.ts, cues.ts
  input/                  # InputRouter: keyboard, Gamepad API, hand-hover dwell
  home/                   # carousel home, cards
  onboarding/             # Ready Check
  activities/
    manifest.ts           # eager, tiny: key → lazy loader + card art id
    legacy.ts             # adapter for Phase 1 ActivityModule<S>
    games/<id>/index.ts   # one lazy chunk per minigame (Dumpling Catch, …)
    party/                # Nest Party sequencer UI + scoreboard
    gym/                  # exercise defs, form rules, workout runner
    yoga/                 # pose library, sessions, breathing
    rooftop/              # sim.ts (pure) + scene.ts (Three.js, lazy)
  phone/                  # Phone Cam sender page + laptop receiver
shared/src/
  catalog.ts              # ActivityKey, CatalogEntry, ACTIVITY_CATALOG (5.1)
  domain.ts               # Activity / Score / SessionResult v2 (additive)
  movement/               # per-activity analyzers for recordings (12.1)
  testing/skeleton.ts     # synthetic skeleton generator for fixtures (6.2)
```

`web/src/logic/` (squat counter and angles today) folds into `motion/` with re-exports, so Phase 1's imports keep working.

### 3.2 Engine interfaces

The engine keeps the spirit of today's `ActivityModule<S>` (`init` / `step` / `result` / `hud` / `draw`) and adds what parity needs: slot-locked bodies in torso units, seeded randomness, events for audio/telemetry, and a lazy manifest. Phase 1 modules run unchanged through an adapter.

```ts
// web/src/engine/types.ts
import type { ActivityKey, Score, SessionMetrics, Difficulty } from '@movenest/shared'

export type Slot = 0 | 1
export interface Vec2 { x: number; y: number }
/** Screen space after mirroring; x is multiplied by aspect so 1 unit is equally long on both axes. */
export interface Joint extends Vec2 { v: number }

export interface Baseline {
  L0: number            // torso length standing still
  W0: number            // shoulder width standing still
  hipY: number | null   // null when hips were cropped during calibration
  shoulderY: number
  noseY: number
  kneeY: readonly [number, number] | null
  capturedAtMs: number
}

export interface BodyFrame {
  slot: Slot
  joints: readonly Joint[]   // 33 MediaPipe landmarks, One-Euro smoothed
  raw: readonly Joint[]
  L: number                  // torso length = ‖mid-shoulder − mid-hip‖, EMA; falls back to W0 * k
  W: number                  // shoulder width
  hipCenter: Vec2 | null
  shoulderCenter: Vec2
  regions: RegionVisibility  // { head, arms, hips, knees, ankles }: booleans at v ≥ 0.5
  baseline: Baseline | null
}

export interface FrameInput {
  tMs: number
  dtMs: number                          // clamped to [0, 100]
  aspect: number                        // video width / height
  bodies: readonly (BodyFrame | null)[] // index = slot; null = slot empty this frame
}

export type FramingRequirement = 'full-body' | 'hips-up' | 'upper-body' | 'side-floor' | 'none'
export type ActivityPhase = 'playing' | 'complete'   // intro/countdown/summary belong to the runtime

export interface RuleCard {
  title: string
  rule: string          // one line, also spoken
  demo: DemoAnimationId // looping stick-figure demo drawn on the intro card
}

export interface InitCtx<Cfg> {
  seed: number
  slots: readonly SlotInfo[]  // locked at round start; SlotInfo = { slot, playerId, name, color, kind: 'human' | 'ai' }
  difficulty: Difficulty      // 'beginner' | 'intermediate' | 'advanced'
  config: Cfg
  nowMs: number
}

export interface StepCtx {
  rng: Rng                    // seeded; the only source of randomness
  emit(event: ActivityEvent): void
}

export type ActivityEvent =
  | { type: 'point'; slot: Slot; delta: number; at?: Vec2 }
  | { type: 'rep'; slot: Slot; quality?: number }
  | { type: 'cue'; slot: Slot; cue: CueId; speak: boolean }
  | { type: 'hold'; slot: Slot; state: 'start' | 'break' | 'complete' }
  | { type: 'sfx'; sound: SfxId; pan?: number }
  | { type: 'marker'; slot: Slot; name: string }  // also written into recordings (v2 events)

export interface SlotResult { score: Score; metrics?: SessionMetrics }

export interface ActivityDefinition<S, Cfg = undefined> {
  readonly key: ActivityKey             // from shared catalog, e.g. 'game:dumpling-catch'
  readonly framing: FramingRequirement
  readonly players: { min: 1 | 2; max: 1 | 2; aiFill?: boolean }
  readonly rules: RuleCard
  readonly durationMs?: number          // timed rounds
  init(ctx: InitCtx<Cfg>): S
  step(state: S, frame: FrameInput, ctx: StepCtx): S   // pure: no DOM, no Date, no Math.random
  draw(state: S, frame: FrameInput, r: Renderer): void
  hud(state: S): readonly SlotHud[]
  phase(state: S): ActivityPhase
  result(state: S, slot: Slot): SlotResult | null
}

export interface RoundOutcome {
  key: ActivityKey
  seed: number
  startedAt: string
  endedAt: string
  perSlot: readonly (SlotResult | null)[]
  winner: Slot | 'tie' | null           // null for solo / co-op
}
```

```ts
// web/src/engine/runtime.ts
export interface RunOptions<Cfg> {
  seed?: number                      // default: random, shown on the summary for replays
  slots: readonly SlotInfo[]
  difficulty: Difficulty
  config?: Cfg
  timeScale?: number                 // tests and e2e (?timeScale=4)
  skipIntro?: boolean
}
export interface RunHandle {
  readonly phase: 'intro' | 'countdown' | 'playing' | 'summary' | 'done'
  onPoses(landmarks: readonly NormalizedLandmark[][], tMs: number): void
  abort(): void
  outcome: Promise<RoundOutcome>
}
export interface ActivityRuntime {
  load(key: ActivityKey): Promise<ActivityDefinition<unknown, unknown>>   // via manifest, cached
  start<S, Cfg>(def: ActivityDefinition<S, Cfg>, opts: RunOptions<Cfg>): RunHandle
}

// web/src/engine/sequencer.ts: one shape for Nest Party, workouts and yoga sessions
export interface SequenceStep<Cfg = unknown> {
  key: ActivityKey
  config?: Cfg
  durationMs?: number
  restMs?: number
  target?: { reps?: number; holdMs?: number }
}
export interface Sequence { id: string; title: string; steps: readonly SequenceStep[] }

// web/src/activities/manifest.ts (eager)
export const MANIFEST: Record<ActivityKey, {
  load: () => Promise<{ default: ActivityDefinition<any, any> }>
  card: CardArtId
}> = {
  'game:dumpling-catch': { load: () => import('./games/dumplingCatch'), card: 'dumpling' },
  // …
}

// web/src/activities/legacy.ts: Phase 1 modules run unchanged
export function fromLegacy<S>(m: ActivityModule<S>, key: ActivityKey, framing: FramingRequirement): ActivityDefinition<S>
```

**Runtime responsibilities** (activities don't do these): convert landmarks to screen-space `BodyFrame`s, run identity and calibration, own intro → countdown → playing → summary using Phase 1's countdown and summary UI, route events to audio/voice/recording, diff the DOM HUD instead of rewriting `innerHTML`, and save sessions per slot at round end. Slots are **locked at round start**, which fixes the "Player 2 left before save" bug.

**AI opponent** (Rooftop Rush, optional solo party practice): an `AiController` fills a slot with synthetic *actions*, not landmarks. Activities that set `aiFill` accept `{ slot, kind: 'ai' }` and read `ctx.ai(slot)` decisions produced from the seeded RNG. This keeps the AI deterministic and testable.

### 3.3 Coordinate spaces and identity

- **Screen space.** The CSS `scaleX(-1)` stays on the `<video>` only. Landmarks are mirrored once in `body.ts` (`x' = 1 − x`), so logic, hit tests and drawing all use what the players see, and canvas text renders correctly.
- **Iso units.** `x_iso = x' · aspect`, `y_iso = y`. Every distance and radius uses iso units. This removes the class of bug behind the targets hit-test.
- **Identity.** At round start, sort bodies by `shoulderCenter.x` (leftmost = slot 0 = Kip). During a round, assign each new frame's bodies to slots by the permutation that minimizes total hip-center (or shoulder-center) travel since the last frame. With two players that is just comparing two permutations. Only reassign if the cost improves by > 0.15 (iso units) for 3 consecutive frames, so crossing players keep their scores. Phase 1 adds the sort; PR 2.1 adds the lock.

### 3.4 Rendering layer

```ts
// web/src/render/renderer.ts
export interface Renderer {
  readonly w: number; readonly h: number          // canvas pixels
  readonly ctx: CanvasRenderingContext2D
  px(p: Vec2): Vec2                               // iso screen units → pixels
  len(units: number): number
  text(s: string, at: Vec2, o?: TextOpts): void   // never mirrored
  line(a: Vec2, b: Vec2, o?: StrokeOpts): void    // e.g. the squat depth line
  ring(at: Vec2, r: number, progress01: number, o?: StrokeOpts): void  // hold timers
  sprite(id: SpriteId, at: Vec2, o?: { scale?: number; rot?: number; alpha?: number }): void
  attach(id: SpriteId, body: BodyFrame, anchor: Anchor): void  // helmet on head, basket in hands; scaled by L, rotated by shoulder line
  outline(segments: readonly OutlineSegment[]): void           // yoga ghost, each segment green/amber/red
  burst(at: Vec2, kind: BurstKind): void                       // particles
}
```

- **Layers:** `<video>` (mirrored by CSS) → `#world` canvas (backgrounds, redrawn only on change) → `#fx` canvas (per-frame sprites, overlays, skeleton) → DOM HUD (scores, timers, cues; diffed). Rooftop Rush swaps `#world` + `#fx` for one WebGL canvas and shows the camera as a picture-in-picture with the skeleton.
- **60 fps visuals at pose rate.** Pose detection runs at whatever rate the laptop manages (15–30 Hz). Rendering runs every `requestAnimationFrame` and interpolates `BodyFrame` joints between the last two pose frames, so attached art and particles stay smooth.
- **Rules drawn on screen** are part of each activity's `draw()` (depth line, duck bar, basket zone, ghost outline, freeze indicator) and of its `RuleCard` demo on the intro screen.
- **Reduced motion:** `prefers-reduced-motion` cuts particle counts and screen shake; captions always show voice cues.

### 3.5 Audio

Phase 1 adds a zero-dependency Web Audio SFX synth and `speechSynthesis` cues. Phase 2+ extends that into:

- `audio/bus.ts`: channels `sfx`, `music`, `voice`, with master/mute. Music ducks −9 dB while a voice cue plays.
- `audio/music.ts`: a tiny step sequencer (square/triangle oscillators + noise drums) for per-game loops. Statue Stop's music *is* the game signal: when it stops, freeze.
- `audio/cues.ts`: a voice queue with priority and rate limit (at most one spoken cue per 4 s; form cues lose to countdowns and round results). Captions mirror every spoken line.
- Breathing tones (Moon Breath): soft sine swells on inhale and exhale.
- Languages: English first; Vietnamese only if open question 10 says so (`vi-VN` voice availability varies by OS).

### 3.6 Procedural / SVG asset strategy and licensing

- **All art is original and authored in-repo** as SVG path strings in `web/src/art/*.ts` (MIT, same as the repo). At load, `sprites.ts` builds `Path2D` objects and pre-rasterizes each sprite to an `ImageBitmap` at the needed scale (cached per size bucket). No PNG/GLTF files, no third-party art packs.
- **Characters** (Kip, Pia, Tock, Chef Bao) are built from a few primitives (circles, rounded rectangles, Bézier blobs) so they cost about 1–2 kB each.
- **3D (Rooftop Rush):** procedural low-poly geometry only (`BoxGeometry`, `CylinderGeometry`, instanced meshes, vertex colors). No imported models.
- **Audio:** synthesized, so there are no sample licenses. If a CC0 sample is ever added, record it in `web/public/assets/LICENSES.md` with source URL and license. CC-BY-NC or unknown-license assets are not allowed.
- **Fonts:** the system font stack (no web-font bytes). An OFL font is allowed if the owner wants a brand font, with its license file committed.
- **AI-generated raster art:** not used by default (open question 3).
- **No Fire Motion names, characters, screenshots or art** anywhere, including test fixtures and the README.

### 3.7 Per-activity lazy loading and bundle budget

Today everything except Amplify ships in one 80.38 kB gzip entry chunk. Target layout:

| Chunk | Contents | Budget (gzip) | Loaded |
| --- | --- | --- | --- |
| entry | shell, router, home carousel, input, engine core, motion core, audio, manifest | **≤ 55 kB** | first paint |
| `vision` | `@mediapipe/tasks-vision` JS wrapper + landmarker | measured in PR 2.4 (expected 30–40 kB) | prefetch on idle; awaited on first Play |
| `api` | API clients + zod response parsing | ≤ 20 kB | on sign-in or history open |
| Amplify auth | as today | as today (~47 kB) | on sign-in |
| each 2D minigame | activity + its art | **≤ 12 kB** | on card focus (prefetch) / start |
| `minigame-kit` | spawner, physics, colliders, party scoreboard | ≤ 15 kB | first minigame |
| `gym` | exercise defs, form rules, workout runner | ≤ 20 kB | on Nest Gym |
| `yoga` | pose library (28), sessions, outline, breathing | ≤ 25 kB | on Breathe & Bend |
| `rooftop` | Three.js (tree-shaken) + scene | **≤ 160 kB** | only on Rooftop Rush, with a progress card |
| MediaPipe WASM + `pose_landmarker_lite.task` | external | ~5.5 MB model + WASM, cached | first Play |

- **Enforcement:** set `build.manifest: true` in `web/vite.config.ts`; `scripts/bundle-budget.mjs` reads `dist/.vite/manifest.json`, gzips each chunk, and fails CI when a budget is exceeded (PR 2.4). Simpler and more transparent than adding `size-limit`.
- **Pin MediaPipe:** derive `WASM_ROOT` from the installed package version (or self-host the WASM and model under CloudFront with immutable cache headers; open question 14).

### 3.8 Performance targets (laptop webcams)

| Metric | Target | Probe |
| --- | --- | --- |
| Pose inference, 2 people, lite model, GPU delegate | ≥ 24 Hz on a 2020+ integrated GPU (Iris Xe, Apple M1); `detectForVideo` p95 ≤ 30 ms | `perf.ts` rolling stats, `?debug=perf` overlay |
| CPU delegate fallback | ≥ 12 Hz, with a "reduced accuracy" notice | same |
| Main-thread work per frame excluding detect | step + draw ≤ 6 ms p95 for 2D activities | same |
| Visual frame rate | 60 fps rAF with interpolated bodies | same |
| Rooftop Rush | ≥ 45 fps at 720p internal; pixel ratio capped at 1.5, adaptive down to 1.0 | `renderer.info` + rAF timing |
| Time to interactive on CloudFront | ≤ 2.5 s to home; ≤ 6 s to first skeleton on a cold cache | Playwright timing (warm) + manual (cold) |
| Tab memory | ≤ 400 MB with Rooftop Rush loaded | Chrome task manager, manual |

- The CI VM runs software WebGL at 2–4 FPS, so perf is measured **manually on the owner's laptop** and recorded in `docs/PERF.md` per PR that touches the loop: "no more than 10% below the previous entry" (the same rule as `PLAN.md` P6).
- **Spike, not a commitment:** move MediaPipe into a Web Worker (`createImageBitmap(video)` → worker → landmarks back). Go if it frees ≥ 5 ms/frame on the owner's laptop; otherwise drop it.

### 3.9 Input and home navigation

- `InputRouter` maps keyboard (arrows/WASD, Enter/Space = select, Esc/Backspace = back, `F` fullscreen, `M` mute), the **Gamepad API** (standard mapping: D-pad 12–15, A = 0, B = 1, Start = 9; polled in rAF), and optional **hand-hover dwell** (hold a wrist over a card for 1.2 s, shown as a filling ring) so nobody has to walk back to the laptop.
- Carousels use roving `tabindex` with `role="listbox"` / `role="option"`. Focus is always visible and every action has a key.
- Routes (hash router, no dependency): `#/` home, `#/play/:key`, `#/party`, `#/gym/:workoutId`, `#/yoga/:sessionId`, `#/family` (players, history, leaderboard), `#/coach` (AI Coach + Plan Lab), `#/phone` (Phone Cam sender).

---

## 4. Motion primitive library

Notation: all positions are iso screen units (section 3.3); `y` grows downward. `L` is torso length (`‖mid-shoulder − mid-hip‖`, EMA α = 0.2, rate-limited to ±5%/s so bending doesn't shrink it). `L0`, `W0` and the baselines come from calibration: standing still (`stillness` true) for 1 s during Ready Check or the countdown. A joint is usable when `v ≥ 0.5`. Each primitive is a pure function `(state, frame) → { state, output }`, tested in isolation. **All thresholds are starting values to be tuned against real recordings** (section 6); difficulty presets scale them.

| Primitive | Signal / formula | Default thresholds | Used by |
| --- | --- | --- | --- |
| `oneEuro` | per-landmark One-Euro filter | `minCutoff 1.0`, `beta 0.007`, `dCutoff 1.0` | all |
| `torsoLength` | `L = ‖(LS+RS)/2 − (LH+RH)/2‖`; when hips are not usable, `L ≈ W · k` with `k = L0/W0` from calibration, default 1.35 | — | all |
| `hysteresis` | enter when `s ≥ θ_enter` for ≥ `dwell`; exit when `s ≤ θ_exit`; refractory after exit | `dwell 120 ms`, `refractory 250 ms` | all counters |
| `hipDrop` | `s_t = (hipY_t − hipY_0) / L0` | squat down `θ_d = 0.35`, up `θ_u = 0.12` (beginner/kids `θ_d = 0.25`); a rep = down then up, and `θ_u < θ_d` stops bottom wobble double counts | squat, lunge, squat hold, Rain Maker |
| `shoulderDrop` (fallback) | `s_t = (shoulderY_t − shoulderY_0) / L0`; switches in when hips are unusable for 300 ms and back after 500 ms usable | `θ_d = 0.30`, `θ_u = 0.10` | squat, lunge, Rain Maker on a desk laptop |
| `kneeAngle` | existing 2D hip–knee–ankle angle | side-view depth cue < 100° | squat form, side views |
| `stillness` | `v = mean_j ‖p_j(t) − p_j(t−Δ)‖ / (L · Δ)` over shoulders, hips, wrists, nose; Δ = 250 ms, averaged over 500 ms | still `v < 0.12 L/s` (beginner 0.18); moving `v > 0.25 L/s` | yoga holds, plank, Statue Stop, calibration |
| `motionEnergy` | `E = EMA_{0.3}( Σ_j ‖Δp_j‖ / (L · dt) )` over wrists, elbows, knees, ankles, nose | dancing `E > 1.2 L/s`; frozen `E < 0.2 L/s`; 400 ms grace after Tock turns | Statue Stop |
| `lateral` | `x_c` = hip-center x (shoulder-center fallback); `aim = clamp((x_c − x_0) / (0.3 · aspect), −1, 1)` with deadzone 0.03 | lane change hysteresis ±0.04 | Comet Patrol, UFO Weave |
| `jogInPlace` | knee lift `l_i = (kneeY_rest,i − kneeY_i) / L0`; a step = `l_i > 0.25` alternating sides; cadence = steps/s over 2 s. Fallback when knees are cropped: shoulder bounce amplitude > 0.03 L at 1.5–4 Hz (zero-crossings) | jogging at ≥ 1.5 steps/s; high knees lift ≥ 0.45 | Comet Patrol reload, high knees, Rooftop boost |
| `duckJump` | duck `d = (noseY − noseY_0) / L0 > 0.35`; jump `j = (hipY_0 − hipY) / L0 > 0.15`, or both ankles up > 0.10 L0 | edge-triggered; 300 ms refractory | Duck & Jump, Pancake Stack, UFO Weave, Rooftop Rush |
| `armPump` | per arm `a = (wristY − shoulderY) / L`; a cycle = `a < −0.3` → `a > +0.4` → back; `power = cycles/s · amplitude` | cycle ≤ 1.5 s | Dragon Paddle |
| `handPoint` + `reach` | `hand = wrist + 0.35 · (index − wrist)`; hit when `‖hand − t‖ ≤ r_t + 0.18 L` | — | Touch Targets, Chef's Order |
| `headCollider` | center = nose shifted 0.1 L toward mid-ear; `r = max(0.5 · ‖earL − earR‖, 0.28 L)` | — | Jelly Bonk, UFO Weave |
| `handsSpan` | basket center = wrist midpoint; width = `clamp(‖wL − wR‖, 0.5 L, 2.0 L)`; valid when both wrists usable; catch when an object crosses the top edge moving down | — | Dumpling Catch, Lantern Keeper |
| `jacks` | open = wrists above nose **and** `‖ankleL − ankleR‖ > 1.6 W0`; closed = wrists below shoulders **and** `< 1.0 W0`; a rep = closed → open → closed | — | jumping jack |
| `bodyLine` | angle(shoulder, hip, ankle) on the visible side | plank 165° ± 15°; push-up hips cue < 155° | plank, push-up, bridge |
| `segmentMatch` | for each segment (upper arm, forearm, thigh, shin ×2, torso, shoulder line, hip line): `û = unit(end − start)`, target `v̂`; `θ = acos(û · v̂)`. Score both the pose and its mirror (`v̂_m = (−v̂_x, v̂_y)` with left/right segments swapped) and keep the better. Side-view poses carry a side target. | segment green `θ ≤ τ`, amber `≤ 1.6 τ`, else red; `τ` = 28° / 20° / 14° (beginner / intermediate / advanced). Pose matched = all required segments green (beginner allows one amber). Hold counts while matched **and** `stillness` | Breathe & Bend |
| `framing` | required regions usable; body bbox height fraction `h ∈ [0.45, 0.92]`; center `x ∈ [0.15, 0.85] · aspect`; for `side-floor`, the shoulder–hip line within 30° of horizontal; lighting = mean luma of a 64×36 video downsample > 0.25 | messages: "step back", "step left", "more light", "turn sideways" | Ready Check, all activities |

**One cue at a time.** Each exercise defines `FormRule { id, priority, phase: 'down' | 'up' | 'hold' | 'any', violated(body, ctx): boolean, minMs: 300, text, voice }`. `CueArbiter` shows only the highest-priority rule that has been violated for `minMs`. A cue stays at least 1.5 s; the same cue cools down for 6 s; voice is rate-limited by `audio/cues.ts`. After 3 clean reps it gives one positive cue ("Nice depth!"). Every cue shown increments `metrics.cues[id]`, which the AI coach later reads (section 5.3).

---

## 5. AWS and AI integration

### 5.1 Shared catalog and session schema v2 (additive, backward compatible)

One catalog in `shared/src/catalog.ts` replaces the four closed lists from section 1.

```ts
// shared/src/catalog.ts
export const CATALOG_VERSION = 1
export type GameId = 'touch-targets' | 'duck-jump' | 'dumpling-catch' | 'jelly-bonk' | 'statue-stop'
  | 'rain-maker' | 'pancake-stack' | 'dragon-paddle' | 'lantern-keeper' | 'chefs-order' | 'ufo-weave'
  | 'comet-patrol' | 'rooftop-rush'
export type ExerciseId = 'squat' | 'reverse-lunge' | 'jumping-jack' | 'high-knees' | 'knee-tap'
  | 'side-leg-raise' | 'squat-hold' | 'wall-push-up' | 'standing-plank' | 'standing-hip-hinge'
  // Decision 11: standing alternatives replace floor push-up / plank / glute-bridge
export type WorkoutId = 'wake-up-five' | 'leg-day-lite' | 'cardio-burst' | 'core-builder' | 'family-circuit'
export type FlowSessionId = 'sunrise-stretch' | 'little-tree' | 'moon-breath' | 'starlight-rest'
  | 'warrior-path' | 'balance-builders' | 'desk-unwind' | 'floor-flow' | 'hip-opener'
// YogaPoseId grows from 3 to 28 (existing 'tree' | 'warrior2' | 'chair' keep their ids)

export type ActivityKey =
  | `game:${GameId}` | `exercise:${ExerciseId}` | `workout:${WorkoutId}`
  | `pose:${YogaPoseId}` | `flow:${FlowSessionId}` | 'party:nest-party'

export interface CatalogEntry {
  key: ActivityKey
  title: string
  family: 'party' | 'arcade' | 'exercise' | 'workout' | 'pose' | 'flow'
  scoreKind: Score['kind']
  better: 'higher' | 'lower'
  combine: 'sum' | 'max' | 'min'       // leaderboard aggregation over a period
  minutes: number                      // typical length, used by Plan Lab minute checks
  intensity: 'calm' | 'moderate' | 'vigorous'
  level: Difficulty
  players: 1 | 2 | '1-2'
  framing: 'full-body' | 'hips-up' | 'upper-body' | 'side-floor' | 'none'
  unlockAfter?: ActivityKey[]          // e.g. balance-builders after warrior-path
  description: string                  // ≤ 160 chars, given to the coach
}
export const ACTIVITY_CATALOG: Readonly<Record<ActivityKey, CatalogEntry>>
/** Canonical key for any Activity, including v1 shapes. */
export function activityKey(a: Activity): ActivityKey
```

```ts
// shared/src/domain.ts (additive; every v1 item still parses)
export type Activity =
  | { kind: 'squat' } | { kind: 'targets' } | { kind: 'dodge' }  // v1, kept forever
  | { kind: 'yoga'; pose: YogaPoseId }                            // v1 shape, pose enum grows
  | { kind: 'game'; game: GameId }
  | { kind: 'exercise'; exercise: ExerciseId }
  | { kind: 'workout'; workout: WorkoutId }
  | { kind: 'flow'; session: FlowSessionId }
  | { kind: 'party' }
// activityKey: squat → 'exercise:squat', targets → 'game:touch-targets',
// dodge → 'game:duck-jump', yoga(pose) → 'pose:<pose>'. New clients write the new kinds.

export type Score =
  | { kind: 'reps'; reps: number }
  | { kind: 'points'; points: number; hits: number; misses: number }
  | { kind: 'hold'; bestHoldMs: number; avgAccuracy: number }
  | { kind: 'time'; ms: number; finished: boolean }                       // Rooftop Rush (lower is better)
  | { kind: 'workout'; blocksDone: number; blocksTotal: number; reps: number; holdMs: number; formScore: number }
  | { kind: 'flow'; posesHeld: number; posesTotal: number; holdMs: number; avgMatch: number; minutes: number }
  | { kind: 'match'; won: boolean; stars: number; rounds: number }        // Nest Party, one per player

export interface SessionContext {
  mode: 'solo' | 'versus' | 'vs-ai' | 'co-op'
  matchId?: MatchId           // Nest Party rounds share one
  sequenceId?: string         // workout / flow session the step belonged to
  difficulty?: Difficulty
  seed?: number
}
export interface SessionMetrics {          // ≤ 2 kB, computed on device
  reps?: Array<{ t: number; depthL?: number; tempoMs?: number }>   // capped at 60
  holds?: Array<{ key: ActivityKey; ms: number; avgMatch: number; swayLps: number }>
  cues?: Partial<Record<CueId, number>>    // how often each form cue was shown
  fallback?: { shoulderMs: number }        // time counted from shoulders
}
export interface SessionResult {
  // …existing fields unchanged…
  v?: 2                        // absent = v1
  context?: SessionContext
  metrics?: SessionMetrics
  appVersion?: string
  catalogVersion?: number
}
```

- **Versioning rule:** schema changes are additive only. A `z.union` accepts v1 and v2 on `POST /sessions`; reads return items as stored and the web/coach normalize with `activityKey()`. A forward-compat test parses every v1 fixture with the v2 schema.
- **Deploy order:** backend and web ship in one `cdk deploy`. The change is additive, so an old tab posting v1 keeps working and the brief window where a new bundle meets the old Lambda only fails for new activity kinds (the client retries queued saves).
- **Party saves:** each round saves one `game` session per human slot with `context.matchId`, at the end of the round (so a crash keeps earlier rounds). The match end saves one `party` session per player with `Score.match`, plus a `MATCH#<matchId>` item (below). That is about 11 small writes per 5-round match, well within the stage throttle of 20 rps / 40 burst. No batch route needed. The client queue sends with concurrency 3, retries with the same ULIDs (idempotent today), and uses `keepalive: true` on unload.

### 5.2 DynamoDB items and routes

| Item | SK / PK | Purpose | PR |
| --- | --- | --- | --- |
| Session v2 | `SESSION#<ulid>` (unchanged) | new kinds, context, metrics | 2.3 |
| Match | `MATCH#<ulid>` | `{ players, rounds: [{ key, winner, scores }], winner, seed }` | 4.3 |
| Player stats (optional) | `STAT#<playerId>#<activityKey>` | write-time aggregates (`ADD total`, `MAX best`) for all-time boards past the 1000-session scan cap | 12.2 |
| Pairing (Phone Cam) | separate PK `PAIR#<code>`, TTL 10 min | WebRTC offer/answer for one pairing | 13.1 |

| Route | Change | PR |
| --- | --- | --- |
| `POST /sessions` | accepts v1 or v2 | 2.3 |
| `GET /leaderboard?activity=<ActivityKey>&period=` | `activity` becomes any catalog key; legacy `activity=squat&pose=` still accepted; aggregation uses catalog `combine` / `better` | 2.3 |
| `POST /matches`, `GET /matches?playerId&limit` | Nest Party results and history | 4.3 |
| `POST /pair` (JWT) → `{ code, pairId }`; `GET/POST /pair/{code}/offer` and `/answer` | Phone Cam signaling; the phone side has no JWT and is guarded by a 6-digit one-time code, 10-minute TTL, and per-route throttle 2 rps / burst 5 | 13.1 |

### 5.3 Coach and Plan Lab understand workouts and yoga sessions

**Tools** (`backend/src/coach/tools.ts`; each keeps the zod-as-single-source `defineTool` pattern):

| Tool | Returns | Notes |
| --- | --- | --- |
| `get_player_profile` | unchanged (+ optional `ageBand` if open question 8 says yes) | — |
| `get_sessions` | adds `activityKey`, `context`, and a compact `metrics` summary (top 3 cues, best hold, average depth in L) | still ≤ 100 sessions; recording keys stripped |
| `get_catalog` **(new)** | catalog entries the player can do: key, title, family, minutes, intensity, level, description | about 1.5k tokens; replaces hardcoding activities in prompts |
| `get_program` **(new)** | one workout's blocks or one flow session's poses and holds | lets the coach say "Core Builder's plank block" |
| `get_match_history` **(new)** | Nest Party results: wins, favorite minigames, rounds won per mechanic | family-fun angle for `play-first` plans |
| `get_movement_stats` | becomes generic: `{ activityKey, analyzer, summary }` from per-activity analyzers (squat depth in L and tempo, hold sway, jack cadence, lunge balance) | PR 12.1 |

**Report and plan rules** (`backend/src/coach/checks.ts`):

- `weeklyPlan[].activity` may use any v2 kind. `planIssues` checks every key exists in the catalog, sums **catalog minutes** (workouts and flows have fixed lengths, so the model can't misstate them by more than ±20%), and enforces `unlockAfter` (no Balance Builders before Warrior Path has been completed twice).
- `unlockedActivities` moves from `activity.kind` to `activityKey` and catalog families: playing any entry in a family unlocks that family's beginner entries.
- New **grounding check:** a `focus[].cue` that names a form issue must be backed by `metrics.cues` in a cited session (for example, "knees out" requires `knees_out` counts in an evidence session).
- Kid safety (only if `ageBand` exists): no `vigorous` entry over 20 minutes per day for `child`.
- Medical deny-list, rest day and evidence-id checks stay as they are.

**Evals** (`backend/evals/`): add three fixture families: *yoga-only adult*, *party-loving kid* (lots of `game` + `party` sessions), *workout regular with form cues*. New checks: catalog validity, minute consistency, cue grounding, unlock order. The offline rule-based model stays the CI default; a live Bedrock run happens before each release and prints cost. The token budget stays 15k input per report (`BUDGET` in `evals/suite.ts`). The catalog arrives through a tool call, not the system prompt, to keep the budget.

### 5.4 Recordings

- **Per-slot recordings (v2):** each session uploads only its own slot's poses (fixing the bug in section 1), with `v: 2`, `slot`, `activityKey`, `landmarkSet: 'mp33' | 'core17'` (17 joints halves size), and `events: [{ t, type, data? }]` copied from engine `marker` / `rep` / `cue` / `hold` events. Analyzers then read labeled events instead of re-deriving everything.
- **Opt-in by family:** signed-in families record `exercise`, `workout`, `pose` and `flow` sessions by default (coach-relevant). Games and party rounds are opt-in (a settings toggle) to keep S3 writes and storage low.
- Unchanged: 512 KiB cap, ≤ 200 kB/min target, 30-day expiry, SSE-S3, key under `families/<sub>/`.

### 5.5 Metrics and cost guardrails

**New EMF metrics** (`MoveNest` namespace, low-cardinality dimensions only):

| Metric | Dimensions | Purpose |
| --- | --- | --- |
| `SessionsSaved` | `family` (party, arcade, exercise, workout, pose, flow) | what families actually play |
| `MatchesCompleted` | — | Nest Party usage |
| `RecordingBytes` | `family` | keeps the S3 budget honest |
| `PairingStarted` / `PairingConnected` | — | Phone Cam success rate |
| `ClientFps` (optional beacon) | `tier` (gpu, cpu) | real-device perf from one sampled beacon per signed-in session (`POST /telemetry`, ≤ 1 per session) |

Dashboard: add a "Play mix" widget and a Phone Cam funnel. Alarms: add `BedrockInputTokens` daily sum > 1M (about $1/day on Haiku 4.5).

**Cost guardrails** (unchanged unless listed): all new motion inference runs on device ($0). The coach quota stays 5/day/family; `coachWorker` reserved concurrency stays 2; `maxTokens` stays capped; stage throttle stays 20 rps / 40 burst; the $10 budget alarm stays. New: game recordings opt-in, the pairing route throttle, `PAIR#` TTL cleanup, and a beacon of at most one per session. Expected monthly cost stays inside `PLAN.md`'s ≈ $3–7 estimate; the Three.js chunk and the model are served via CloudFront (free tier 1 TB).

---

## 6. Test strategy

### 6.1 Layers

| Layer | What | Where | Gate |
| --- | --- | --- | --- |
| Primitive golden tests | each primitive on synthetic + real fixtures; table-driven expected outputs | `web/src/motion/*.test.ts` | CI |
| Invariance properties | output unchanged under scale ×0.5–2, translation, mirroring, slot order swap, ±2% landmark noise, 10% random dropout (`fast-check`, new dev dependency) | `web/src/motion/*.property.test.ts` | CI |
| Activity golden tests | replay a fixture through `ActivityDefinition.step` with a fixed seed → `{ score, eventCounts }` compared with `*.golden.json`; `UPDATE_GOLDEN=1` rewrites | `web/src/activities/**/__tests__` | CI |
| Engine tests | identity lock with a crossing fixture; slot lock at round start; party sequencing per seed; runtime phases with `timeScale` | `web/src/engine/*.test.ts` | CI |
| Motion accuracy eval | labeled real recordings → rep count accuracy, double counts, yoga match agreement, stillness false positives | `npm run eval:motion` (`web/scripts/evalMotion.ts`) | CI on regression; report artifact |
| Schema / backend | v1→v2 parse; leaderboard per `ActivityKey` (`combine`, `better`); `MATCH#` and `PAIR#` items; CDK assertions for new routes/TTL | `shared`, `backend` | CI |
| Coach evals | +3 fixture families, catalog / minutes / cue grounding / unlock checks | `backend/evals` | offline in CI; live before release |
| E2E smoke | Playwright in fixture-camera mode | `web/e2e/` | CI (< 4 min) |
| Perf | manual on the owner's laptop | `docs/PERF.md` | PR checklist |

### 6.2 Fixtures

- **Format:** `SkeletonRecording` v2 (the same gzip JSON the app uploads), with a sibling `*.labels.json`: `{ reps?: number, repTimes?: number[], holds?: [{ from, to, pose }], notes }`. Stored in `web/test/fixtures/landmarks/<activity>/<scenario>.json.gz`, ≤ 200 kB each. Landmarks only, never images.
- **Synthetic generator** (`shared/src/testing/skeleton.ts`): a 3D stick figure (body dimensions + joint angles + yaw) projected orthographically. This matters because a front-view squat barely changes the 2D knee angle, which a pure 2D generator would hide.

```ts
export interface BodyDims { torso: number; thigh: number; shin: number; upperArm: number; forearm: number; shoulderW: number; hipW: number; head: number }
export interface PoseSpec { root: { x: number; y: number }; yawDeg: number; angles: Partial<Record<JointAngleName, number>> }
export interface CameraSpec { scale: number; tx: number; ty: number; mirror: boolean; noise: number; cropBottom?: number; dropout?: number }
export function synthPose(spec: PoseSpec, dims?: BodyDims, cam?: CameraSpec, rng?: Rng): Joint[]
export function synthSequence(keys: Array<{ t: number; spec: PoseSpec }>, opts?: { hz?: number; cam?: CameraSpec; seed?: number }): SkeletonRecording
```

- **Real recordings:** `?debug=record` adds "Download landmarks" (current `RecordingBuffer` snapshot). A dev-only labeling page (`web/tools/label.html`, not in the prod bundle) replays a recording and lets you tap a key at each rep bottom and hold start/end to produce `labels.json`. Target set: 3 adults × each exercise × {front, side, near, far, desk-cropped}, 2-player crossing, yoga holds per session. Adults only in the public repo (open question 12).
- **Accuracy bars:** rep count exact on ≥ 95% of labeled clips and zero double counts; yoga "matched" agreement with labels ≥ 85%; stillness false positive rate ≤ 5% during labeled movement.

### 6.3 E2E smoke with the demo pose

- **Fixture-camera mode:** `?camera=fixture:<name>` skips MediaPipe and feeds recorded landmarks into the runtime at their recorded timestamps. It's deterministic and fast on CI's software GL. `?timeScale=4` speeds up rounds.
- **Real-model smoke:** the existing **Try demo pose** (`sample-pose.jpg`) still runs once per CI job to prove the WASM and model load, and checks that one skeleton draws.
- **Flows:** home → keyboard to a card → Ready Check passes on a fixture → each activity reaches a non-zero score → round summary → session in local history. Nest Party with 2-player fixtures through 3 rounds to the podium. A workout through 2 blocks. A yoga session with outline segments turning green (asserted through DOM/ARIA state the overlay mirrors, not pixels).
- **Video:** the e2e run uses Playwright `recordVideo` for the PR demo artifact.

---

## 7. Phases and PRs

Each PR is one change with its own evidence: unit/golden tests, e2e smoke where relevant, the bundle gate, and a manual perf note if it touches the loop. Estimates are **focused hours** for one agent working with owner review. They include tests and docs, not the owner's AWS clicks. Phases are numbered in **landing order by portfolio/demo value**.

### Dependency graph

```mermaid
flowchart TD
  P1[Phase 1 done PR3] --> E21[2.1 Engine core]
  E21 --> E22[2.2 Motion primitives]
  P1 --> E23[2.3 Catalog + schema v2]
  E21 --> E24[2.4 Fixture cam, e2e, bundle gate, lazy loader]
  E22 --> E24
  E24 --> H31[3.1 Carousel home + input]
  E22 --> H32[3.2 Ready Check]
  H31 --> M41[4.1 Minigame kit + Dumpling Catch]
  E23 --> M41
  M41 --> M42[4.2 Jelly Bonk + Statue Stop]
  M42 --> M43[4.3 Nest Party]
  H32 --> M43
  E22 --> Y51["5.1 Breathe & Bend core"]
  E24 --> Y51
  E22 --> G61[6.1 Nest Gym core]
  G61 --> G62[6.2 Workout runner]
  E23 --> A71[7.1 Coach + Plan Lab catalog]
  M43 & Y51 & G62 & A71 --> D72[7.2 Demo package]
  D72 -. cut line .-> R81[8.1 Rooftop sim + AI]
  R81 --> R82[8.2 Three.js scene] --> R83[8.3 2P + polish]
  E22 --> C91[9.1 Comet Patrol]
  M43 --> X101[10.1 Party batch 2] --> X102[10.2 Party batch 3]
  G62 --> G111[11.1 Gym complete]
  Y51 --> Y112[11.2 Breath + meditation] --> Y113[11.3 Yoga complete]
  A71 --> D121[12.1 Recordings v2 + analyzers]
  D121 --> D122[12.2 Metrics + aggregates]
  E23 --> PC131[13.1 Pairing backend] --> PC132[13.2 Phone Cam page]
  R83 & C91 & X102 & G111 & Y113 & D122 & PC132 --> F141[14.1 Parity portfolio refresh]
```

Parallel tracks once Phase 2 lands: **web content** (4.x, 5.x, 6.x), **backend/AI** (2.3, 7.1, 12.x, 13.1), **3D** (8.x). 2.3 can start alongside 2.1.

---

### Phase 2: Engine foundations (30–38 h)

#### PR 2.1: Engine core, screen space, slot lock (8–10 h)

- **Scope:** `web/src/engine/{types,runtime,identity,body,filters,calibration,rng,perf}.ts`; `activities/legacy.ts` adapter; port `squat`, `targets`, `dodge`, `yoga` through the adapter; mirror landmarks in software and remove `scaleX(-1)` from the canvas (`style.css`); DOM HUD diffing in `ui/render.ts`; slots locked at round start (fixes the Player 2 save loss); `landmarker.ts`: WASM URL from the package version, GPU → CPU fallback with a notice. `main.ts` shrinks to wiring.
- **Acceptance:** all existing tests pass; new tests cover identity lock with a synthetic crossing (no swap), slot lock, seeded RNG determinism, runtime phases; HUD nodes are stable across frames (no `innerHTML` writes during play); canvas text renders un-mirrored; forcing `delegate: 'GPU'` to throw falls back to CPU; FPS within 10% of the Phase 1 baseline on the owner's laptop.
- **Risks:** merge conflicts with Phase 1 in `main.ts` (start after Phase 1 merges); a subtle mirroring regression in existing hit tests (covered by golden tests).
- **Demo:** two people cross in front of the camera and keep their colors and scores; labels on the canvas read correctly.

#### PR 2.2: Motion primitive library (10–12 h)

- **Scope:** `web/src/motion/*` from section 4 (except `segmentMatch`, which lands in 5.1) plus `shared/src/testing/skeleton.ts`. Re-base squat on `hipDrop` / `shoulderDrop` (keeping the knee angle for side-view cues); re-base Duck & Jump on `duckJump` with torso-scaled thresholds and calibration retry. Add `fast-check`.
- **Acceptance:** each primitive has golden + invariance tests; synthetic front-view squats count correctly where the old knee-angle counter missed them; cropped-feet sequences count via shoulders; existing squat tests still pass; ≥ 120 new tests.
- **Risks:** thresholds tuned only on synthetic data until real recordings exist (mitigated by 2.4's recording export and `eval:motion`).
- **Demo:** squats counted facing a desk laptop with feet out of frame.

#### PR 2.3: Shared catalog + session schema v2 (6–8 h)

- **Scope:** `shared/src/catalog.ts`; additive `Activity` / `Score` / `SessionResult` changes; `activityKey()`; `rankPlayers` driven by catalog `combine` / `better`; `LeaderboardQuerySchema` accepts `ActivityKey` (legacy params still work); `unlockedActivities` on keys; `LocalSessionStore` reads v1 and v2; web leaderboard picker generated from the catalog; save queue with `keepalive`.
- **Acceptance:** every v1 fixture parses; the router accepts v1 and v2; leaderboard tests cover `time` (lower is better), `match` and `flow`; CDK synth unchanged; coach evals still pass.
- **Risks:** a shared-type ripple into backend tests; the deploy window (additive, so low).
- **Demo:** the leaderboard lists every catalog activity; old sessions still show.

#### PR 2.4: Fixture camera, e2e harness, bundle gate, lazy loader (6–8 h)

- **Scope:** `?camera=fixture:<name>` and `?timeScale`; `?debug=record` landmark download; `web/e2e/` Playwright smoke (demo pose + fixture flows); `activities/manifest.ts` with `import()` per activity; lazy `vision` and `api` chunks; `build.manifest` + `scripts/bundle-budget.mjs` in `ci.yml`; `npm run eval:motion` scaffold.
- **Acceptance:** entry chunk ≤ 55 kB gzip (from 80.38); CI fails when a budget is exceeded (proven with a deliberate oversize commit on a scratch branch); e2e passes on CI in < 4 min; the first Play still starts in ≤ 1 s after the vision chunk is prefetched.
- **Risks:** Playwright + WebGL flakiness on CI (fixture mode avoids MediaPipe except for the one demo-pose check).
- **Demo:** the CI run shows the bundle table and an e2e video.

### Phase 3: Product shell (13–16 h)

#### PR 3.1: Carousel home + input router (8–10 h)

- **Scope:** `web/src/home/`, `web/src/input/`, hash router, original procedural card art (Kip, Pia and one card per activity), GAMES and WORKOUTS carousels, `#/family` and `#/coach` screens for today's history/leaderboard/coach panels, keyboard + Gamepad API + hand-hover dwell, card focus prefetches the activity chunk.
- **Acceptance:** every screen reachable by keyboard alone and by a standard gamepad; hand-hover selects a card in fixture mode; ARIA roles correct (axe check in e2e); no layout scroll during play; fullscreen keeps working (Phase 1).
- **Risks:** scope creep in visual polish (time-box art to 3 h).
- **Demo:** walk up, pick a game with arrow keys, then pick another by hovering a hand.

#### PR 3.2: Ready Check onboarding (5–6 h)

- **Scope:** `web/src/onboarding/`: privacy explainer on first run, `framing` silhouette guide per activity requirement, lighting check, calibration capture (`Baseline`), "raise a hand to start", 2P lobby that confirms both players are framed and assigns family players (Phase 1 picker) to the left and right slots.
- **Acceptance:** each framing failure shows the right message on fixtures (too close, off-center, cropped, dark, not sideways); calibration retries until valid (fixes the "nobody in frame during calibration" dodge bug class); Ready Check is skipped when already calibrated within 2 minutes.
- **Risks:** being too strict on small rooms (beginner presets relax the bbox range).
- **Demo:** step too close and get "step back"; raise a hand and the countdown starts.

### Phase 4: Nest Party core (23–29 h)

#### PR 4.1: Minigame kit + Dumpling Catch (8–10 h)

- **Scope:** `activities/party/kit/` (seeded spawner with mirrored schedules per player for fairness, falling-object physics, colliders, split-field option, scoring helpers); `render/sprites.ts` art pipeline; Chef Bao and dumpling/chili art; **Dumpling Catch** (`handsSpan`).
- **Acceptance:** golden tests: a synthetic "basket under each drop" catches all good items; both players get identical spawn schedules for a seed; the basket follows hands smoothly at 60 fps; chunk ≤ 12 kB + kit ≤ 15 kB.
- **Risks:** art time; wrists lost when hands are raised (fallback: hold the last basket for 300 ms).
- **Demo:** two players catch dumplings side by side, steamer baskets drawn in their hands.

#### PR 4.2: Jelly Bonk + Statue Stop (7–9 h)

- **Scope:** **Jelly Bonk** (`headCollider`, diver helmet attached to the head); **Statue Stop** (`motionEnergy` + `stillness`, Tock robot turn cycle with seeded timing, music loop that stops when Tock turns, "caught moving" flash).
- **Acceptance:** golden tests on fixtures (bonk count; freeze detection with the 400 ms grace); the music stop and visual turn are in sync within one frame; voice says "Freeze!".
- **Risks:** `motionEnergy` sensitivity to camera noise (One-Euro + thresholds in L units; tune on recordings).
- **Demo:** a family freezing mid-dance while Tock spins around.

#### PR 4.3: Nest Party sequencer + Party Picks (8–10 h)

- **Scope:** `activities/party/`: match state machine (lobby → per round: intro card with rule + demo animation → 3-2-1 → play 30–45 s → round result with a star → scoreboard → next → podium); 3 / 5 / 9 round options; seeded shuffle with no repeats and no two rounds of the same mechanic family in a row; pool = Dumpling Catch, Jelly Bonk, Statue Stop, Touch Targets, Duck & Jump; ties give both players a star; `POST /matches`, `GET /matches`, `MATCH#` item; per-round session saves; Party Picks.
- **Acceptance:** sequencer tests per seed; e2e plays a 3-round match on 2-player fixtures to the podium; sessions per round carry `matchId`; family leaderboard shows "Nest Party wins"; works in guest mode (matches kept locally).
- **Risks:** the pool is only 5 until Phase 10 (9-round mode is disabled until then and stays honest in the UI).
- **Demo:** the headline 90 seconds of the demo video: a random 3-round head-to-head match with a podium.

### Phase 5: Breathe & Bend core (12–14 h)

#### PR 5.1: Segment matcher, ghost outline, first 10 poses, 2 sessions (12–14 h)

- **Scope:** `motion/segmentMatch.ts`; `activities/yoga/`: pose library format (`{ id, view: 'front' | 'side', segments: [{ seg, dir: Vec2, required }], holdMs, variants? }`), the ghost outline anchored at the player's hip center and scaled by `L`, part-by-part colors, mirror invariance, stillness-gated holds, difficulty τ, session runner (via `sequencer.ts`) with transitions and spoken names; 10 poses (Mountain, Tree, Chair, Warrior I, Warrior II, Goddess, Standing Side Bend, Standing Forward Fold, Half Lift, Easy Seat); sessions **Sunrise Stretch** and **Little Tree Adventure**. The old angle table is replaced (Phase 1's Tree fix is kept as a fixture).
- **Acceptance:** a mirrored fixture (other leg up / facing the other way) matches; moving through a pose doesn't accumulate hold; beginner accepts a pose that advanced rejects; outline segments flip green individually in the e2e DOM mirror; the three v1 pose ids still save as `pose:<id>`.
- **Risks:** 2D foreshortening for side poses (per-pose `view`, side targets); the outline is hard to read on busy backgrounds (dark halo stroke).
- **Demo:** the outline over the player turns green limb by limb, then the hold ring fills only once they're still.

### Phase 6: Nest Gym core (16–20 h)

#### PR 6.1: Exercise framework, cue arbiter, 5 standing exercises (10–12 h)

- **Scope:** `activities/gym/`: `ExerciseDef { key, framing, counter, formRules, holdMode? }`; `CueArbiter`; rep and hold UIs with the depth line drawn; squat (migrated), reverse lunge, jumping jack, high knees, squat hold; standalone play for each.
- **Acceptance:** golden rep counts on synthetic + first real fixtures; only one cue at a time (test: two violations → the higher priority shown; cooldown respected); `metrics.cues` recorded; the shoulder fallback is announced ("counting from shoulders").
- **Risks:** front-view knees-out detection noise (min 300 ms violation before showing).
- **Demo:** "Sit lower" appears once, then "Nice depth!" after three good reps.

#### PR 6.2: Workout runner + 3 workouts (6–8 h)

- **Scope:** `WorkoutDef` blocks (reps or seconds, rest, next-up preview), the workout summary (blocks done, form score, top cue), **Wake-Up Five**, **Leg Day Lite**, **Cardio Burst**; saves one `workout` session + per-block `exercise` sessions with `sequenceId`.
- **Acceptance:** e2e runs Wake-Up Five at `timeScale=4` to the summary; skipping or pausing works with keyboard and gamepad; the summary matches block results.
- **Risks:** long workouts in e2e (time scale).
- **Demo:** a 5-minute guided workout with a summary card.

### Phase 7: AI understands the new content + demo package (12–16 h)

#### PR 7.1: Coach + Plan Lab catalog awareness (8–10 h)

- **Scope:** section 5.3: `get_catalog`, `get_program`, `get_match_history`, the extended `get_sessions`; `checks.ts` catalog minutes, unlock order, cue grounding; prompt updates; 3 new eval fixture families; Plan Lab strategies can schedule workouts, flows and party nights.
- **Acceptance:** `npm run eval:coach` passes offline on 8 fixtures; one live run on Haiku passes with input ≤ 15k tokens and p95 ≤ 25 s (cost printed); a Plan Lab candidate that misstates workout minutes is dropped with a reason.
- **Risks:** token growth (catalog via tool, compact metrics); model choice (open question 16).
- **Demo:** the coach report says "your squat depth improved; 'knees out' showed up 9 times, so try Leg Day Lite on Tuesday", citing real sessions.

#### PR 7.2: Demo package for the cut line (4–6 h)

- **Scope:** README parity section and updated architecture diagram, `docs/adr/` (engine + lazy loading; catalog + additive schema; screen-space coordinates), a 2–3 minute demo video script and recording, `docs/PERF.md` first entries.
- **Acceptance:** video covers the demo script in section 8; README links resolve; ADRs ≤ 1 page each.
- **Risks:** none technical.
- **Demo:** the video itself.

**═══ CONVINCING-DEMO CUT LINE (end of PR 7.2) ═══**

### Phase 8: Rooftop Rush, 3D race (20–25 h)

#### PR 8.1: Race simulation + AI runner (6–8 h)

- **Scope:** `activities/rooftop/sim.ts` (pure): two lanes, seeded obstacle tracks (hurdle and crate = jump, spinning fan = duck, gems), stumble penalty, finish at 400 m or 60 s, optional jog boost; `AiController` with per-difficulty success rates (easy 70%, normal 85%, hard 95%) and reaction delay; `time` score.
- **Acceptance:** headless golden races for seeds; the AI's success rate within ±5% of the target over 1000 obstacles; fair tracks (identical per lane).
- **Risks:** low.
- **Demo:** none on its own (an engine PR); tests and a debug 2D view.

#### PR 8.2: Three.js scene, lazy loaded (10–12 h)

- **Scope:** `three` dependency (pinned), `activities/rooftop/scene.ts`: procedural low-poly rooftops, Kip/Pia runners from primitives, instanced obstacles, fog, a camera picture-in-picture with skeleton, adaptive pixel ratio; loading card with progress; the chunk only loads from the Rooftop Rush card.
- **Acceptance:** `rooftop` chunk ≤ 160 kB gzip and absent from other routes; ≥ 45 fps at 720p on the owner's laptop while pose runs; WebGL context loss handled (return to home with a message).
- **Risks:** GPU contention between MediaPipe (WebGL) and Three.js on weak laptops (adaptive quality; drop shadows; cap at 30 fps render if detect p95 > 40 ms).
- **Demo:** solo against Tock's robot in 3D, hopping and ducking for real.

#### PR 8.3: 2P mode + polish (4–5 h)

- **Scope:** 2P lanes from left/right slots, countdown, finish podium, coins/gems SFX, saves `game:rooftop-rush` with `mode`.
- **Acceptance:** e2e fixture race completes 2P and vs-AI; sessions saved with `time` scores; leaderboard sorts lower times first.
- **Risks:** low.
- **Demo:** parent vs kid rooftop race.

### Phase 9: Comet Patrol, 1P shooter (8–10 h)

#### PR 9.1: Comet Patrol

- **Scope:** `games/comet-patrol`: `lateral` steering, auto-fire, ammo meter, `jogInPlace` recharge (drawn as a filling battery with "Jog to recharge!"), comet waves with seeded patterns, dodge damage, 90 s round, points score.
- **Acceptance:** golden: a synthetic left-right sweep plus jog bursts clears wave 1; jog detection works with knees cropped (shoulder-bounce fallback) on fixtures; chunk ≤ 12 kB.
- **Risks:** jog false positives from dancing (cadence band 1.5–4 Hz).
- **Demo:** step to aim, jog to reload, live.

### Phase 10: Nest Party pool to 9 (20–24 h)

#### PR 10.1: Rain Maker, Pancake Stack, Dragon Paddle (10–12 h)

- **Scope:** three minigames (`hipDrop` timing, `duckJump` timing, `armPump` cadence) with original art; added to the party pool with mechanic-family tags.
- **Acceptance:** golden tests each; 5-round party samples include the new games; each chunk ≤ 12 kB.
- **Risks:** Rain Maker squats from a desk distance (shoulder fallback).
- **Demo:** squat to make it rain on the flowers.

#### PR 10.2: Lantern Keeper, Chef's Order, UFO Weave (10–12 h)

- **Scope:** three minigames (`handsSpan` + homing moths; `reach` + reaction timing with a shared field so players race to the same ingredient; `headCollider` + `lateral` + duck); enable the 9-round "Marathon" Nest Party.
- **Acceptance:** golden tests; a 9-round match plays every parity game exactly once per seed; total party chunks within budget.
- **Risks:** Chef's Order needs a shared field, so fairness rules differ (spawn ingredients equidistant from both players' hands at round start).
- **Demo:** a full 9-game Marathon.

### Phase 11: Complete Nest Gym and Breathe & Bend (25–30 h)

#### PR 11.1: Remaining 5 exercises + 2 workouts (10–12 h)

- **Scope:** knee tap, side leg raise, push-up, plank, glute bridge (side-floor framing and Ready Check "turn sideways"), **Core Builder**, **Family Circuit** (2P co-op totals plus versus blocks).
- **Acceptance:** golden tests on side-view fixtures; Family Circuit co-op total counts both slots; 10 exercises and 5 workouts are all reachable from WORKOUTS.
- **Risks:** floor exercises on a desk laptop (open question 11: offer standing alternatives).
- **Demo:** two people doing Family Circuit together.

#### PR 11.2: Moon Breath + Starlight Rest (5–6 h)

- **Scope:** breathing guide (a waxing/waning moon, box 4-4-4-4, kids 3-3-3-3, adjustable), soft tones, a meditation body scan with a stillness meter, Child's Pose added (pose 11), `flow` scores with minutes.
- **Acceptance:** timer accuracy ±50 ms over 4 min; works with no body in frame (breathing does not require tracking); reduced-motion variant.
- **Risks:** none significant.
- **Demo:** lights down, a 1-minute Moon Breath.

#### PR 11.3: Remaining 17 poses + 5 sessions (10–12 h)

- **Scope:** poses 12–28 (side targets for floor poses, seated variants that use upper-body segments only), sessions **Warrior Path**, **Balance Builders**, **Desk Unwind**, **Floor Flow**, **Hip & Hamstring Opener**; unlock order in the catalog.
- **Acceptance:** each pose matches its synthetic fixture and a mirrored one; Desk Unwind works with hips cropped; 28 poses / 9 sessions reachable.
- **Risks:** authoring time per pose (a pose editor in `web/tools/` that captures segment directions from a recording frame cuts this).
- **Demo:** Desk Unwind at the laptop with only the upper body in frame.

### Phase 12: Data depth (11–14 h)

#### PR 12.1: Recordings v2 + per-activity analyzers (6–8 h)

- **Scope:** per-slot recordings with events and `core17`, opt-in for games, `shared/src/movement/` analyzers (squat depth in L and tempo, hold sway, jack cadence, lunge left/right balance), a generic `get_movement_stats`.
- **Acceptance:** Player 2's recording contains only Player 2 (test); analyzers have golden tests; recordings ≤ 200 kB/min (measured); the coach cites an analyzer fact in a live eval.
- **Risks:** v1 recordings remain (analyzers accept v1 as slot 0 only).
- **Demo:** the coach explains a balance difference between left and right lunges.

#### PR 12.2: Metrics, dashboard, aggregates, perf beacon (5–6 h)

- **Scope:** section 5.5 metrics and widgets, the token alarm, optional `STAT#` write-time aggregates used by all-time leaderboards, optional `POST /telemetry` beacon.
- **Acceptance:** CDK assertions for new widgets and alarms; all-time leaderboard correct past 1000 sessions (test with an in-memory store); the beacon is limited to 1 per session.
- **Risks:** EMF dimension cardinality (fixed small sets only).
- **Demo:** the CloudWatch "Play mix" widget during a family session.

### Phase 13: Phone Cam (12–16 h)

#### PR 13.1: Pairing backend (5–7 h)

- **Scope:** `POST /pair` (JWT) creates a 6-digit code + `PAIR#` item with TTL; unauthenticated `GET/POST /pair/{code}/offer` and `/answer` with per-route throttling; non-trickle ICE (gather fully, then post) so plain polling suffices; CDK route + TTL + throttle; tests for code expiry, single use, and family isolation.
- **Acceptance:** router and CDK tests; a code cannot be reused or read after 10 min; pairing writes never touch family items.
- **Risks:** an unauthenticated route on a family app (one-time codes, throttle, TTL; open question 7).
- **Demo:** none on its own.

#### PR 13.2: Phone sender page + laptop receiver (7–9 h)

- **Scope:** `#/phone` page (rear or front camera, `RTCPeerConnection`, shows the code entry and a "keep this page open" screen); the laptop "Use phone camera" button shows the code/QR and binds the incoming `MediaStream` to the existing `bindStream()` path; STUN only, same Wi-Fi; clear errors when NAT blocks it.
- **Acceptance:** manual test with Android Chrome and iOS Safari on the same Wi-Fi reaches ≥ 24 Hz pose on the laptop; disconnect returns to the webcam; no video leaves the LAN (host candidates; no TURN).
- **Risks:** iOS Safari quirks; corporate/guest Wi-Fi isolation (documented as unsupported); no TURN by design (cost).
- **Demo:** prop a phone under the TV, play Nest Party on the laptop with the phone as the camera.

### Phase 14: Parity portfolio refresh (2–3 h)

#### PR 14.1

- **Scope:** README parity table to 100%, final demo video (adds Rooftop Rush, Comet Patrol, Phone Cam), test count line (target ≥ 500), cost page update.
- **Acceptance:** every row in section 2.3 links to its PR.
- **Demo:** the full-parity video.

### Estimate summary

| Phase | PRs | Hours |
| --- | --- | --- |
| 2. Engine foundations | 2.1–2.4 | 30–38 |
| 3. Product shell | 3.1–3.2 | 13–16 |
| 4. Nest Party core | 4.1–4.3 | 23–29 |
| 5. Breathe & Bend core | 5.1 | 12–14 |
| 6. Nest Gym core | 6.1–6.2 | 16–20 |
| 7. AI + demo package | 7.1–7.2 | 12–16 |
| **Convincing demo subtotal** | **14 PRs** | **106–133** |
| 8. Rooftop Rush | 8.1–8.3 | 20–25 |
| 9. Comet Patrol | 9.1 | 8–10 |
| 10. Party pool to 9 | 10.1–10.2 | 20–24 |
| 11. Complete Gym + Yoga | 11.1–11.3 | 25–30 |
| 12. Data depth | 12.1–12.2 | 11–14 |
| 13. Phone Cam | 13.1–13.2 | 12–16 |
| 14. Portfolio refresh | 14.1 | 2–3 |
| **Full parity total** (after Phase 1) | **28 PRs** | **204–255** |

---

## 8. Convincing-demo cut line vs full parity

**Recommended cut: through PR 7.2 (≈ 106–133 h).** At that point MoveNest shows every *kind* of thing Fire Motion does except the 3D race and the shooter: a product-like home driven by keyboard/gamepad/hand, an onboarding framing check, a random 2-player party gauntlet with five games and a podium, a guided yoga session with the part-by-part outline, a guided workout with one-cue form coaching, and an AI coach that understands all of it. It also keeps MoveNest's AWS + Bedrock story front and center, which is the portfolio's purpose.

**Demo script at the cut line (about 3 minutes):**

1. 0:00 Home carousel; pick Nest Party with the gamepad (or a hand hover). Ready Check frames two players.
2. 0:20 Three random rounds: Dumpling Catch → Statue Stop → Jelly Bonk; scoreboard stars; podium.
3. 1:15 Breathe & Bend: Sunrise Stretch, outline turning green limb by limb, the hold ring filling only when still.
4. 1:45 Nest Gym: Wake-Up Five, "Sit lower" once, then "Nice depth!"; summary card.
5. 2:10 AI Coach report citing form cues and real sessions; Plan Lab schedules a party night and Leg Day Lite.
6. 2:35 Architecture in 25 s: on-device pose (privacy, $0 inference), CDK + OIDC, the CloudWatch dashboard, cost per report.

**What full parity adds after the cut:** Rooftop Rush (3D, AI lane), Comet Patrol, the remaining 4 party games (9 total), the remaining 5 exercises and 2 workouts, 18 more poses and 7 more sessions including breathing and meditation, per-slot recordings with generic analyzers, metrics/aggregates, and Phone Cam.

**If time is tighter than the cut:** drop in this order: hand-hover dwell (keep keyboard/gamepad) → Party pool from 5 to 4 (drop Duck & Jump) → Cardio Burst → Little Tree Adventure. **Never drop:** engine + primitives with golden tests, Ready Check, Nest Party, the yoga outline, one-cue coaching, the coach catalog integration.

---

## 9. Coordination with Phase 1

| Phase 1 foundation | How Phase 2+ extends it | Coordination note |
| --- | --- | --- |
| Left-to-right 2P identity (sort) | PR 2.1 adds the temporal identity lock and slot locking at round start | Sort by screen-space x **after** mirroring (what players see), so "left" means the same thing everywhere |
| Rules drawn on canvas for existing activities | PR 2.1 wraps them in the `Renderer` API and removes CSS canvas mirroring | If Phase 1 adds an un-mirrored text helper, 2.1 keeps its signature and makes it a no-op transform |
| Minimal motion primitives | PR 2.2 moves them into `web/src/motion/` with re-exports from `logic/` | Keep Phase 1 function names; 2.2 adds torso normalization underneath |
| Web Audio SFX + `speechSynthesis` cues | `audio/bus.ts` channels, music, voice queue with priority/rate limit (PR 2.1/6.1) | Phase 1's `sfx.play(id)` / `voice.say(text)` stay as the public API |
| Fullscreen + 3-2-1 countdown + round summary | The runtime owns intro/countdown/summary using those components; Nest Party's scoreboard reuses the summary | Keep the components DOM-only and activity-agnostic |
| Player picker via `/players` | The Nest Party lobby assigns family players to left/right slots (PR 3.2/4.3) | Expose a `SlotInfo`-like shape `{ playerId, name, color }` |
| Leaderboard fix | PR 2.3 replaces per-kind options with catalog-driven keys | Fine to fix locally in Phase 1; 2.3 supersedes it |
| Tree pose fix | PR 5.1 replaces the angle table with segment matching; Phase 1's corrected Tree becomes a golden fixture | — |
| Dodge per-obstacle hits | PR 2.2 re-bases Duck & Jump on `duckJump` with torso units | Keep the per-obstacle hit model from Phase 1 |
| Coach polling, `confirmSignUp`, token refresh | Unchanged; PR 7.1 builds on working coach flows | — |

**Sequencing rule:** PR 2.1 starts after Phase 1 merges to `main` (both rewrite `main.ts`). PR 2.3 (shared + backend) can start in parallel with Phase 1 if it doesn't touch `web/src/main.ts`.

---

## 10. Open questions for the owner

### Decisions (2026-12-07)

Owner answers (recorded for implementers; original questions kept below for context):

| # | Decision |
| --- | --- |
| 1 | **Approve** cast (Kip, Pia, Tock, Chef Bao), activity names as proposed, and light Mid-Autumn theme. |
| 2 | **Implement** the five unverified mechanics as described; adjust later if the video differs. |
| 3 | **Procedural vector art only** (no AI-generated / commissioned rasters). |
| 4 | Nest Party: **5 rounds**, **30 s** each; **tie = shared star**. |
| 5 | Rooftop Rush: **auto-run**, jump/duck only (no jog boost). |
| 6 | Real **Three.js** lazy chunk (~160 kB gzip) is **OK**. |
| 7 | Phone Cam = **stretch, later**; signaling via **HTTP API polling**. |
| 8 | **No** `ageBand` on players. |
| 9 | Recordings **off** for games/party; **on** for workouts/yoga when signed in. |
| 10 | **English first**; Vietnamese later. |
| 11 | **Replace** floor push-up / plank / glute bridge with **standing alternatives** (wall push-up, standing plank hold, standing hip hinge). Catalog `ExerciseId`s should use the standing names when they land. |
| 12 | **Synthetic skeleton fixtures first**; adult-only real clips later. |
| 13 | **Keep** demo family login + **5 coach reports/day**. |
| 14 | **Self-host** MediaPipe WASM + model under CloudFront. |
| 15 | **One-per-session FPS beacon only**; no CloudWatch RUM. |
| 16 | Try **Claude Haiku 5.5** if callable in `ap-southeast-1` (keep model ID configurable); else keep Haiku 4.5. |
| 17 | **Keep** the **$10/month** budget alarm. |
| 18 | **Keep** the planned phase order (do not pull Rooftop ahead of Nest Gym). |

**Phase 2 note:** single activity catalog is PR **2.3**. Per-player recordings / `repStats` and the leaderboard 1000-session scan cap remain **PR 12.1 / 12.2** (not Phase 2).

### Original questions

1. **Names and theme.** Approve the cast (Kip, Pia, Tock, Chef Bao), the activity names (Nest Party, Party Picks, Dumpling Catch, Jelly Bonk, Statue Stop, Rain Maker, Pancake Stack, Dragon Paddle, Lantern Keeper, Chef's Order, UFO Weave, Comet Patrol, Rooftop Rush, Nest Gym, Breathe & Bend) and the light Mid-Autumn flavor? Any you want swapped?
2. **Unverified minigame mechanics.** Five of the nine (keep-away from bees, flap race, balloon-head dodge, squat-to-drop, grab-what-is-shown) come from the Gemini summary of the demo video, not the Devpost text. Please confirm them from the video; a different mechanic changes one PR row only.
3. **Art policy.** Procedural vector only (recommended), or allow AI-generated or commissioned raster art? If AI-generated, which tool and license terms are acceptable for a public MIT repo?
4. **Nest Party format.** Default 5 rounds? Round length 30 s or 45 s? Is a tie a shared star (recommended) or a sudden-death mini-round?
5. **Rooftop Rush control.** Constant auto-run with jump/duck only (recommended, kid-friendly), or jog-in-place to run faster?
6. **3D budget.** Is a ≈ 160 kB gzip lazy Three.js chunk acceptable, or do you prefer a 2.5D canvas race (cheaper, less impressive)?
7. **Phone Cam.** Required for "full parity", or a stretch? Signaling through the existing HTTP API with polling (recommended, cheap) or an API Gateway WebSocket API (more AWS to show, more moving parts)? OK to add one unauthenticated, code-guarded, throttled route? Should guest (signed-out) mode support it?
8. **Player age band.** Add an optional `ageBand: 'child' | 'teen' | 'adult'` to players for kid-safe plans and easier thresholds? It's a privacy trade-off.
9. **Recordings for games.** Default off for games/party (recommended) and on for workouts/yoga when signed in?
10. **Language.** English only, or Vietnamese UI and voice too (voice quality varies by OS)?
11. **Floor exercises on a laptop.** Push-up, plank and glute bridge need a side view on the floor. Keep them (parity) or swap for standing alternatives (wall push-up, standing plank-hold variants)?
12. **Real fixtures.** Will you record family landmark clips (landmarks only, no images) for tuning? I recommend only adults' clips in the public repo, with kids' clips kept local.
13. **Public demo.** Keep the demo family login and 5 coach reports/day quota for recruiters?
14. **Hosting MediaPipe assets.** Keep jsDelivr + Google Storage, or self-host the WASM and model under CloudFront (more reliable, version-pinned, tiny cost)?
15. **Telemetry.** Allow the one-per-session FPS beacon (cheap), or CloudWatch RUM (richer, about $1 per 100k events), or neither?
16. **Coach model.** Stay on Claude Haiku 4.5, or switch to Haiku 5.5 if it's callable from `ap-southeast-1` (cheaper, may handle the larger catalog better)?
17. **Budget.** Keep the $10/month budget alarm as the hard guardrail?
18. **Order.** Is the cut line right for you, or would you rather pull Rooftop Rush (3D wow) ahead of Nest Gym?
