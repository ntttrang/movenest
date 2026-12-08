# Dumpling Catch: mirror mode with AI art (plan)

Status: **plan only, awaiting owner review.** Nothing below is built yet.
Written with pstack's `/poteto-mode` *Multi-phase plan* playbook and the `architect` skill, the same approach as [PLAN.md](../../PLAN.md).

![Mockup: player holds the steamer over a dimmed camera background](mirror/dumpling-mirror-mockup.png)

*Mockup (AI-generated, illustrated stand-in, no real person). In the real game the room and the child are the live mirrored camera feed. The steamer, buns, chili, HUD and hint banner are the game layer.*

## What changes

Dumpling Catch drops its drawn night-market scene. The player's own mirrored camera image becomes the stage, and the game draws a bamboo steamer **between the player's two hands**, like Fire Motion. Buns and chilies fall in camera space, onto the player. All game objects switch to one AI-generated "steamy sticker" style, packed as a lazy-loaded WebP atlas, replacing the Kenney dumpling sprites that landed in [PR #28](https://github.com/ntttrang/movenest/pull/28) (merged 2026-12-08).

What already exists and gets reused (verified in code on trunk `75e81e9`):

| Piece | Where | Reuse |
|---|---|---|
| Mirrored `<video>` behind the canvas, landmarks mirrored in software | `ui/render.ts`, `style.css` (`.stage.mirrored video { scaleX(-1) }`), `engine/body.ts` | The camera background is already there. Dumpling just stops painting over it. |
| Object on body: `r.attach('helmet', body, 'head')` | `jellyBonk.ts`, `render/renderer.ts` | Same idea, but `attach('hands')` only centers on the wrist midpoint at a fixed scale. The steamer needs width, tilt, smoothing and hand-loss handling, so it gets its own pure module (below). Jelly Bonk's `headCollider` pattern (game logic uses the same geometry that is drawn) is copied. |
| Wrist span and validity | `motion/handsSpan.ts` | Input to the steamer module. |
| Hold on dropout (300 ms) | `party/kit/basket.ts` `rememberBasket` | Folded into the steamer module's "held" state. |
| One-Euro filter | `engine/filters.ts` | Replaces the ad-hoc `springToward` smoothing. |
| Atlas loader, per-game manifest, bake script | `assets/atlas.ts`, `assets/gameAssets.ts`, `scripts/kenney/bake.mjs` | AI art ships through the same pipeline under the same sprite IDs. |
| Particle pool, squash, floaters, sounds | `dumpling/fx.ts`, `render/particles.ts`, `play/dumplingAudio.ts` | Kept, retuned. |

Problems in the current Kenney version and their fix:

| Problem | Fix |
|---|---|
| Big green mitts cover the steamer | Mitts removed. The player's real hands are the grip. |
| Huge floating Chef Bao head | Removed, or shrunk to a small thrower peeking in at a top corner (open decision 3). |
| Falling dumplings barely visible | Sticker style: dark outline plus a white rim, a top-edge darkening band, and items sized relative to the steamer. |
| Checker overlay in demo mode | The `bg-frame` image and its overlay are deleted. Demo gets a proper backdrop (section 1). |
| Catch test uses raw wrists, but the drawing uses smoothed wrists | A single steamer state drives both drawing and catching. |

## PRs in landing order

```
PR1 mirror-stage ──► PR2 steamer-attach ──► PR3 camera-space-drops ──┬──► PR4 rules-hints ──┐
                                                                      └──► PR5 two-players ──┼──► PR7 showcase
PR6 ai-art (independent: branches from trunk, touches only art/ + assets/) ──────────────────┘
```

- **PR1 → PR2 → PR3** are sequential. Each one changes `dumplingCatch.ts` and builds on the previous one.
- **PR4 and PR5** both branch from PR3 and are independent of each other.
- **PR6** is independent. It needs only the frozen sprite-ID list in section 6, and can start right after the owner approves the style.
- **PR7** waits for all the others.
- **Owner review before merge** (these change the interaction or the look): PR1, PR2, PR3, PR5, PR6.

## 1. Mirrored camera as the background (PR1)

- **Mirroring:** this already works. The `<video>` is mirrored by CSS, and landmarks are mirrored into screen space in `engine/body.ts`, so canvas text stays readable. The canvas never reads camera pixels (no `drawImage(video)` and no `getImageData`), so the video stays on the device and no privacy surface changes.
- **Remove** the `bg-frame` draw and the opaque fill from `dumplingCatch.ts` `draw()`.
- **Dim veil:** one `fillRect` of `rgba(16,14,32,0.28)`, plus a 22%-high top gradient band (up to `0.45` alpha) so items entering the frame read clearly, plus a light vignette. The values are constants in `dumpling/stage.ts` so they can be tuned in one place.
- **Alignment check:** video and canvas share the same box and `object-fit: contain`. The canvas backing size must match the video aspect ratio, otherwise the steamer drifts off the hands. PR1 adds a `?debug=pose` wrist-dot check to confirm this.
- **Camera source:** add `cameraSource: 'live' | 'fixture' | 'pointer'` to `FrameInput` (`engine/types.ts`), set once by the runtime from the play shell. This is the only new runtime field.
- **No camera, demo (`?camera=fixture:duo`, Watch a demo) and mouse mode:** the fixture stream is a blank `#1a1f2e` canvas, so a steamer would float in empty space. In those modes:
  - The stage shows an illustrated **mirror-room backdrop** (one AI WebP, blurred living room, no people). It is a CSS background on `.stage[data-camera="fixture"|"pointer"]`, not drawn by the game.
  - The game draws a **soft body silhouette** from the fixture skeleton (rounded capsules in the slot colour at 35% alpha, simple head circle), so viewers see "someone holding the steamer". Open decision 2 covers the alternative of a Kip/Pia character puppet.
  - In mouse mode, there is no silhouette. The pointer drives the steamer centre, and arrow keys tilt it.
  - The demo banner stays.

## 2. Steamer between the wrists (PR2)

New pure module `activities/games/dumpling/steamer.ts`, with no canvas access, unit-tested:

```ts
type SteamerMode = 'both' | 'oneHand' | 'held' | 'fading' | 'gone'
interface Steamer { cx: number; cy: number; width: number; angle: number; alpha: number; mode: SteamerMode; catching: boolean }
function stepSteamer(prev: Steamer | null, pose: PoseLike | null, body: BodyFrame | null, dtMs: number, tMs: number): Steamer
function rimSegment(s: Steamer): { a: Vec2; b: Vec2 }   // the catch line, also used for drawing
```

- **Palm points, not wrists:** `palm = wrist + 0.35 × (wrist − elbow)`, which extends along the forearm. If the elbow isn't visible, use the wrist. Sort the two palms by x, so crossed arms don't flip the steamer.
- **Size:**
  - `width = clamp(palmDist × 1.05, 0.9 × W, 2.2 × W)`, where `W` is shoulder width from `BodyFrame`. Players near and far get a steamer that matches their body size.
  - Height is `width × 0.62` (the art's aspect ratio).
  - Above the max, the steamer stays at max width and the "hands closer" hint shows. The existing `tooWide` logic moves here.
- **Tilt:** `angle = atan2(palmR − palmL)`, clamped to ±25°.
- **Position:** the rim sits on the palm line, so the hands visually grip the left and right edges, as in the mockup.
- **Smoothing:** One-Euro filter (`engine/filters.ts`) on `cx`, `cy`, `width` and `angle`. Starting params: `minCutoff 1.0 Hz`, `beta 0.015`, tuned live. This replaces `springToward`.
- **Interpolation:** if pose results arrive slower than the 60 fps render, draw by interpolating the last two filtered samples (adds at most one pose interval of lag, about 33 ms). Prototype item U2 settles whether this is needed.
- **Re-acquire:** if the new target is more than `0.6 × W` from the current steamer, snap instead of sliding across the screen.
- **Hand lost:**
  - *One hand missing* (visibility < 0.5) → `oneHand`: keep the last palm-to-palm offset relative to the visible hand for 600 ms. The steamer moves with the visible hand. Catching stays on.
  - *Both missing* → `held` for 300 ms (the current `rememberBasket` value), then `fading`: alpha goes to 0 over 250 ms, and catching turns off below alpha 0.5. Then `gone`, and the "show both hands" hint appears.
- **Draw order:** steamer back layer → items inside the steamer → steamer front lip. Caught buns then look like they sit inside the basket (up to 3 visible).

## 3. Falling buns and chilies in camera space (PR3)

- **Spawn lanes follow the player:** x is sampled inside `shoulderCenter.x ± 1.3 × W` (arm reach), clamped to the player's half in duo and to `[0.08, 0.92]`. Items spawn at `y = −0.08`. The schedule stays seeded and deterministic (`engine/rng.ts`), so `catch-bot-sim` and the demo bot keep working.
- **Speed and size in body units:**
  - Fall speed is `vy = 1.1 × L` per second, ramping up 25% over the round. A child standing far back gets the same difficulty as one close up.
  - A bun is drawn at `0.28 × steamer width` (minimum 44 px), and a chili at `0.24 ×`.
- **Catch zone:** a swept crossing of the tilted rim segment between the previous and current item position, with the mouth at the inner 90% of the rim. It uses the same `Steamer` that is drawn. It replaces `crossesBasket` for this game; Lantern Keeper and the other games keep theirs.
- **Near cue:** within `0.15` of the rim, buns switch to a "surprised" face and chilies to an "angry" face (already in place). A faint drop shadow appears on the rim line under the item. The floor rings at `y = 0.9` are removed, because a floor makes no sense in camera space.
- **Effects:**
  - **Bun caught:** steam puff, squash, `+1`, and the `pop`/`plop` sound. Combos of ×2 and up show next to the rim.
  - **Golden bun:** sparkle burst, `+3`, `sparkle` sound.
  - **Chili hits the rim:** it bounces off, the steamer flashes red for 150 ms, the screen shakes 6 px, the `hiss` sound plays, and the combo resets.
  - **Missed items** fall off-screen quietly. There is no punishment sound, because the game is aimed at kids.
- **Sound:** keep the current CC0 sample set and music. Add stereo pan by item x, which is cheap with the existing WebAudio graph.

## 4. On-screen rules and hints (PR4)

- **Intro card** (`dumpling/howTo.ts`): three sticker panels. (1) "Hold your hands out like a tray", (2) "Catch the buns", (3) "Dodge the chilies". Same art style. The card is drawn over the live camera so the child already sees themselves.
- **Practice:** when both hands are seen, the steamer pops in and the game says "That's your steamer!", then drops 3 slow buns (no chilies). The round starts when 2 of them are caught or after 12 s.
- **One hint line at a time,** in a bottom banner (as in the mockup), shown for at least 1.5 s. Priority order:
  1. "Step into the picture"
  2. "Show both hands"
  3. "Hands a bit closer"
  4. "Step back a little", when the head is cut off or `L` is too large
- Language: English, matching the rest of the app (open decision 5).

## 5. Two players (PR5)

- Slots 0 and 1 already exist. The player on the left of the screen is Player 1. `engine/identity.ts` handles slot stickiness when players cross.
- Each player gets their own steamer rim colour (teal Kip, orange Pia), their own spawn lane in their half, their own HUD pill, and their own combo.
- A soft centre divider shows during the intro and practice only.
- **Rule choice** (open decision 4): either a steamer can catch only its own items (fair, the default), or a "steal" mode where any steamer can catch anything (more chaos and laughs).
- Test: `?camera=fixture:duo` must keep both steamers attached to the right person through a crossing, using the existing duo fixture.

## 6. Art: what is AI-generated, what is kept

**Proposed style: "Steamy Sticker."** Flat vector with soft cel shading, chunky rounded shapes, cute faces, and a **white sticker rim** so every object stays readable over any living room.

| Spec | Value |
|---|---|
| Outline | Dark plum `#2A1B3D`, 6–8 px at 512 px source |
| Sticker rim | White, 10 px outside the outline |
| Shading | One shadow tone and one highlight, light from top-left, no gradients or textures |
| Faces | Two dot eyes, small mouth, pink cheeks `#FF9EAA` |
| Palette | Cream `#FFF1DC`, bamboo `#C8A15A` / `#8F6B3A`, gold `#FFC857`, chili red `#E5484D`, leaf `#3BAF6B`, teal `#3DD6C6`, orange `#FF8C5A` |
| Background | Transparent (or flat `#00FF00` then keyed out), centred, 10% padding |

**Shared prompt prefix:**

> Cute kawaii game sticker, flat vector illustration with soft cel shading, one shadow tone and one highlight, light from top-left, chunky rounded shapes, thick dark plum outline (#2A1B3D), thick white sticker border around the whole shape, warm palette (cream, bamboo tan, gold, chili red, leaf green), centred on a plain transparent background, no text, no drop shadow on the ground, consistent with the attached style sheet.

**Per-asset suffixes.** These IDs are frozen for PR6, and the existing `DumplingSpriteId` names are kept where they still apply.

| Sprite ID | Prompt suffix |
|---|---|
| `steamer-back`, `steamer-front` | round bamboo steamer basket seen from slightly above, lid off, empty; export a back layer (inside and far rim) and a front lip layer separately |
| `steamer-squash` | same steamer, squashed 10% vertically, small steam puffs |
| `dumpling`, `dumpling-surprised`, `dumpling-happy` | white steamed bao bun with pleated top; face: calm smile / wide eyes and open mouth / closed happy eyes |
| `dumpling-gold` | golden bao bun with sparkle highlights, proud face |
| `chili`, `chili-angry` | red chili pepper with green stem, mischievous grin / angry frown |
| `steam`, `sparkle`, `chili-spark` | small white steam puff / four-point gold sparkle / small red-orange spark burst |
| `bao-peek-idle/-throw/-cheer` (only if decision 3 keeps Bao) | small chef bao bun with tiny chef hat peeking over an edge, three moods |
| `howto-hands`, `howto-catch`, `howto-dodge` | intro-card panels: mittened cartoon hands holding a steamer like a tray / bun dropping into steamer / chili bouncing off steamer |
| `room-backdrop` (not in atlas; separate WebP) | cozy empty family living room at evening, sofa, bookshelf, lamp, soft painterly, slightly blurred like a webcam background, no people, 16:9 |

**Process:**
1. Generate one style sheet first (all items on one sheet), and get owner approval.
2. Pass that sheet as the reference image for every asset.
3. Remove the background if needed, trim, and downscale to 2× the display size (bun 160 px, steamer 512 px).
4. Pack with the bake script: add `art/ai/dumpling.bake.json` next to the Kenney one.
5. Record the tool, model, prompt and date per asset in `docs/ASSET-LICENSES.md`.

**Kept:**
- *From Kenney (CC0):* all audio and music, the UI font subset, and the shared particle atlas.
- *Procedural/SVG:* veil and vignette, hint banner, floating score text, timer ring, HUD pills, demo silhouette, combo text.

**Dropped:** `bg-frame`, `mitt-kip`, `mitt-pia`, the large Bao head, and the Kenney dumpling atlas sprites.

## 7. Performance, size budget, tests

- **Render cost:** the camera is composited by the browser (a `<video>` element), not drawn into the canvas, so the background costs about nothing. The new work is one veil rect, one gradient, about 20 sprites, and the particle pool (fixed at 128). Pose inference is unchanged.
- **Budget:**
  - First-load JS must stay at or under **55 kB gzip** (`npm run budget`). It should be unchanged, because all new code lives in the lazy Dumpling chunk.
  - Art budget: atlas WebP **≤ 60 kB**, room backdrop **≤ 45 kB** (q≈78), fetched only when Dumpling Catch is opened.
  - `gameAssets.ts` must stay out of the entry chunk. This is already true; the budget gate guards it.
- **Perf probe:** `engine/perf.ts` HUD, measuring p95 frame time over 30 s of `?camera=fixture:duo`. Measure the trunk baseline first. Fail if the result is more than **+1.5 ms** over baseline or drops below 55 fps on the reference laptop. Record results in `docs/PERF.md`.
- **Unit tests (Vitest):**
  - `steamer.ts`: width scales with `W`; width clamps; tilt clamps; swapped wrists; one-hand offset; held → fading → gone timings; re-acquire snap; palm extrapolation.
  - Catch geometry: tilted swept crossing, and catching only while `catching` is true.
  - Spawn lanes inside reach and half.
  - Hint priority.
  - Updated `catch-bot-sim`, `dumplingDemoBot`, `dumplingArt` (new ID list), and the budget test.
- **Live checks (Playwright, fixture):**
  - The steamer centre is within `0.05` of the palm midpoint on 95% of frames.
  - There is no checker pattern (pixel-variance check on the empty corners).
  - Both duo steamers stay with the correct player through a crossing.
  - Recorded `.webm` for the PR.
- **Manual:** one real-webcam session per review-gated PR (owner, or a short screen recording).

## Per-PR checklists

### PR1: mirror stage
- [ ] Depends on: trunk
- [ ] Files: `activities/games/dumplingCatch.ts`, new `activities/games/dumpling/stage.ts`, `engine/types.ts`, `engine/runtime.ts`, `play/poseHandlers.ts`, `play/dumplingPreview.ts`, `style.css`
- [ ] Change: camera shows through with veil and top band; `cameraSource` field; demo/mouse backdrop (placeholder gradient until PR6) and fixture silhouette; delete `bg-frame`, mitts, big Bao, floor rings
- [ ] Result: live webcam shows the dimmed player; `fixture:duo` shows backdrop and silhouettes; no checker
- [ ] Unit: stage veil constants, silhouette only when `cameraSource !== 'live'`
- [ ] Live: `fixture:duo` screenshot passes the corner-variance check; real webcam is mirrored correctly (raise the right hand → it appears on the right of the screen)
- [ ] Perf: p95 frame time vs trunk baseline, fail above +1.5 ms

### PR2: steamer attach
- [ ] Depends on: PR1
- [ ] Files: new `activities/games/dumpling/steamer.ts` and test, `dumplingCatch.ts`
- [ ] Change: steamer module drives both drawing and catching; `springToward` and `rememberBasket` use removed from this game
- [ ] Result: steamer sits in the hands, scales near/far, tilts, doesn't jitter, fades when hands leave
- [ ] Unit: the `steamer.ts` cases in section 7
- [ ] Live: steamer within 0.05 of the palm midpoint on ≥95% of fixture frames; jitter (frame-to-frame centre std-dev while the fixture holds still) < 0.004
- [ ] Perf: as PR1

### PR3: camera-space drops
- [ ] Depends on: PR2
- [ ] Files: `dumplingCatch.ts`, `dumpling/fx.ts`, `play/dumplingAudio.ts`, catch tests, `catch-bot-sim` test
- [ ] Change: spawn lanes by reach, body-unit speed and size, tilted rim catch, back/front layering, chili bounce, stereo pan
- [ ] Result: items fall onto the player and are clearly visible; catches feel fair
- [ ] Unit: lanes, rim crossing, determinism (same seed → same score for the catch bot)
- [ ] Live: catch bot on `fixture:catch-bot` scores within ±10% of the trunk score
- [ ] Perf: as PR1

### PR4: rules and hints
- [ ] Depends on: PR3
- [ ] Files: `dumpling/howTo.ts`, `dumplingCatch.ts` (practice and hints), hint test
- [ ] Change: 3-panel intro, steamer-reveal practice, prioritized single hint banner
- [ ] Unit: hint priority and 1.5 s minimum dwell
- [ ] Live: fixture with hands hidden shows "Show both hands" within 0.5 s
- [ ] Perf: n/a (no per-frame cost change)

### PR5: two players
- [ ] Depends on: PR3
- [ ] Files: `dumplingCatch.ts`, `dumpling/steamer.ts` (per-slot colour), duo tests
- [ ] Change: per-half lanes, rim colours, divider during intro, own/steal rule per decision 4
- [ ] Unit: lanes per half; catch rule
- [ ] Live: `fixture:duo` crossing keeps steamers on the correct players
- [ ] Perf: duo p95 vs trunk duo baseline

### PR6: AI art
- [ ] Depends on: owner approves the style sheet (gate), not on code PRs
- [ ] Files: `art/ai/**` (sources, prompts, bake JSON), `web/src/assets/ai/dumpling/*`, `assets/gameAssets.ts`, `dumpling/art.ts`, `docs/ASSET-LICENSES.md`; delete unused `assets/kenney/dumpling/*`
- [ ] Change: Steamy Sticker atlas and room backdrop replace the Kenney dumpling sprites under the frozen IDs
- [ ] Unit: `dumplingArt` test covers every ID present in the atlas JSON
- [ ] Live: side-by-side screenshot on a busy and a dark background; every item readable at its minimum size
- [ ] Perf: atlas ≤ 60 kB, backdrop ≤ 45 kB, `npm run budget` green

### PR7: showcase refresh
- [ ] Depends on: PR1–PR6
- [ ] Files: `docs/plans/showcase/**`, `README.md`, `docs/DEMO-SCRIPT.md`
- [ ] Change: new screenshots and a 25 s demo video from `fixture:duo`

## Unproven (to settle by a short prototype at the start of PR1/PR2)

- **U1:** whether canvas and video stay pixel-aligned at every stage size (portrait phone, fullscreen).
- **U2:** pose result rate vs render rate on a mid laptop, which decides whether interpolation is needed.
- **U3:** veil alpha that keeps kids clearly visible while buns still pop out (0.20–0.35 range).
- **U4:** whether the chosen image tool holds a consistent style across about 15 assets from one reference sheet.

## 8. Open decisions for the owner

1. **Approve the "Steamy Sticker" style** (mockup above), or pick another direction before any art is generated.
2. **Demo and no-camera mode:** soft silhouette from the skeleton (cheap, proposed), or a full Kip/Pia character puppet holding the steamer (cuter, about 3 more AI assets and more code).
3. **Chef Bao:** remove entirely, or keep as a small thrower peeking in at a top corner.
4. **Two players:** each steamer catches only its own items (proposed), or "steal" mode where anyone can catch anything.
5. **Language of rules and hints:** English only (proposed), or English plus Vietnamese.
6. **Image tool:** which generator to use (licence terms go in `ASSET-LICENSES.md`), and whether you generate the art yourself or an agent does it.
7. **Kenney leftovers:** delete the Kenney dumpling atlas in PR6 (proposed), or keep it as a fallback.
