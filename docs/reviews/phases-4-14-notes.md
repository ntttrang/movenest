# Phases 4–14 notes

Substitutions and deferrals made while implementing the roadmap. Each phase appends its own section.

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
