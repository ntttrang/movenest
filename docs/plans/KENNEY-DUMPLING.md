# Kenney art for Dumpling Catch (plan)

Status: **implemented for Dumpling Catch** (steps 1–2). See follow-up art PR.
Goal: replace the hand-coded SVG art from PR #25 with Kenney (CC0) assets, starting with Dumpling Catch, and build loaders/FX/HUD/SFX that the other four arcade games (Jelly Bonk, Statue Stop, Dragon Paddle, Rooftop Rush) can reuse. The 55 kB gzip first-load budget stays as it is.

![Proposed Dumpling Catch scene built from Kenney assets](./kenney/dumpling-mockup.png)

The mockup above is a real render, not a paint-over. [`kenney/mockup-bake.html`](./kenney/mockup-bake.html) loads the Kenney GLBs in Three.js 0.170 (the repo's version), bakes them to 256 px sprites, and composes the scene in canvas 2D. The production bake script will use the same method.

## 1. What ships today (main @ `80b60cf`)

| Piece | Where | Notes |
| --- | --- | --- |
| Renderer | `web/src/render/renderer.ts` | Canvas 2D. `r.image(bitmap, at, {scale, rot, alpha, sx, sy})` draws art; `r.sprite(id)` is the procedural fallback in `render/sprites.ts`. Positions go through `toIso`. |
| Art | `web/src/activities/games/dumpling/art.ts` (266 lines, ~2.6 kB gzip) | 24 inline SVG strings (`bao-*` ×4, `basket-*` ×2, `dumpling*` ×4, `chili*` ×2, `steam`, `sparkle`, `chili-spark`, `mitt-kip/pia`, `bg-frame`). They are rasterised at runtime with `createImageBitmap` at a DPR of at most 2 and cached by `loadDumplingArt`. |
| FX | `dumpling/fx.ts` (213 lines) | Basket squash, bao mood, and hand-rolled particles drawn with the SVG sprites. |
| Audio | `engine/audioSamples.ts` and `play/dumplingPreview.ts` | 6 SFX OGGs (~3.8 kB each) plus `night-market.ogg` (41 kB) in `web/public/audio/dumpling/`. The other games use the Web Audio synth (`AudioBus`). |
| Budget | `scripts/bundle-budget.mjs` | Entry and first load are each ≤ 55 kB gzip (currently ~54.5 kB). `LAZY_ONLY` already includes `/dumpling-/` and `/art-/`. |
| Tests | `dumplingArt.test.ts`, `dumplingFx.test.ts`, `e2e/dumpling-showcase.spec.ts` | The e2e test writes screenshots to `docs/plans/showcase/`. |

Why it reads as "very bad": flat ellipses with thick outlines and no shading, inconsistent scale between items, and a background that is just a rectangle frame. There is no single visual language.

## 2. Kenney pack audit

All 11 packs were downloaded on 2026-12-08. Each ships a `License.txt` stating CC0.

| Pack | Kind | Verdict | Usable files |
| --- | --- | --- | --- |
| **Food Kit 2.0** | **3D only**: GLB/FBX/OBJ, plus `Previews/*.png` at **64×64** | **Core pack.** Previews are too small to use as sprites, so we render the GLBs. Every model shares one 512² `Textures/colormap.png` palette (16 gradient columns). | `dim-sum.glb` (shumai, 7 kB) is the dumpling. `steamer.glb` (45 kB, nodes `lid` + 3×`layer`) is the catcher basket, with the lid hidden. `pepper.glb` is the chili (needs a red palette swap; see the risks section). Alternates and props: `paprika`, `chinese` (takeout box), `rice-ball`, `bowl-broth`, `bowl-soup`, `chopstick`, `soy`, `skewer`, `cutting-board-japanese`. **Missing: bao, jiaozi, chef.** |
| **Particle Pack** | 2D, 80 white-on-alpha 512² PNGs (tintable) | Yes | `PNG (Transparent)/star_06.png`, `star_04.png`, `smoke_07.png`, `smoke_01.png`, `magic_04.png`, `circle_03.png`, `light_02.png`, `twirl_01.png`, `flare_01.png` |
| **UI Pack** | 2D, PNG + SVG in 5 colours, `Font/Kenney Future*.ttf` (36 kB each), 6 OGGs | Yes | `PNG/Yellow/Default/button_rectangle_depth_gloss.png` (score pill), `PNG/Blue/Default/button_round_depth_gloss.png` (timer), `PNG/Yellow/Default/star.png`, `slide_horizontal_color_section.png` (progress), `PNG/Green/Default/icon_checkmark.png`, `PNG/Red/Default/icon_cross.png`, `Font/Kenney Future.ttf`, `Sounds/tap-a.ogg` |
| **Holiday Kit** | 3D | Partial | `lights-colored.glb` (string lights). Its `lantern*.glb` models are Western street lamps, so they are not usable as Chinese lanterns. |
| **Background Elements Redux** | 2D | Yes, tinted | `PNG/Default/moonFull.png`, `cloud1–8.png`, `houseSmall*.png` (tinted into rooftop silhouettes) |
| **Interface Sounds** | 100 OGG | Yes | `drop_002`, `pluck_001`, `glass_002`, `error_004`, `tick_001`, `confirmation_002` |
| **Impact Sounds** | 130 OGG | Yes | `impactSoft_medium_000`, `impactPlate_light_001`, `impactBell_heavy_000` |
| **Music Jingles** | 85 OGG stingers, **no loops** | Stingers only | `Pizzicato jingles/jingles_PIZZI01.ogg` (win), `Steel jingles/jingles_STEEL00.ogg` (start), `Hit jingles/jingles_HIT0x.ogg` (gold). Keep `night-market.ogg` as the music loop. |
| Emotes Pack | 2D | Optional | `PNG/Vector/Style 1/emote_faceHappy.png`, `emote_anger.png`, `emote_stars.png` (chef reaction bubbles) |
| Mini Characters, Toon Characters 1 | 3D / 2D | **No** | No chef, and the Western casual style clashes with the scene. |

## 3. Art direction

**"Kenney low-poly, baked to 2D."** Every in-game object is a flat-shaded low-poly 3D model rendered offline to a sprite with a single camera and light rig: 3/4 view, elevation 0.15–0.6 rad, 20° FOV, hemisphere light plus a key light from the upper left. Sprites are packed into a per-game WebP atlas, and the games keep drawing with canvas 2D through `r.image`.

- **Why bake instead of running Three.js at runtime?** The four 2D games would pay for the Three.js chunk (~120–160 kB gzip) to draw about 10 sprites. Baking costs ~25 kB per game. Rooftop Rush already loads Three.js, so it can load GLBs directly; the shared loader supports both paths.
- **Scene composition** (see the mockup): indigo night-sky gradient, Kenney `moonFull` with a `magic_04` glow, tinted clouds, `houseSmall` silhouettes as rooftops, baked `lights-colored` strings, red lanterns, and a wooden market counter with `bowl-broth` props. Chef Bao throws from the top. Falling items get soft motion streaks. Players catch with open `steamer` baskets ringed with `circle_03` in their player colour. Catch feedback is `star_06` bursts, `smoke_07` steam, and a `+10` in Kenney Future.
- **Fallbacks for what Kenney lacks** (Chef Bao with idle/throw/cheer/oops frames, red lantern, optional jiaozi and mooncake): build them from Three.js primitives inside the bake script, under the same rules Kenney's own models follow:
  1. Colour comes **only from `colormap.png` swatches**. Each part's UVs point at a single palette texel (`part(geometry, '#hex')` snaps to the nearest swatch), so the colours match the Kenney models exactly.
  2. Flat shading, roughness 1, no outlines, and fewer than 12 radial segments.
  3. The same camera, light rig, and bake size as the Kenney models.
  4. Chunky proportions. Faces use only dark-swatch dot eyes, a small arc mouth, and pink-swatch cheeks.
  5. Recolours are palette swaps: `pepper.glb` gets a copy of the colormap with column x 480–512 replaced by the deep-red column, and the gold dumpling uses a tinted material. We never paint over pixels.

  If the primitives look too crude in review, model these few items in Blender using the same `colormap.png` and export them as GLB (our own work, MIT). The bake step does not change.
- **2D rotation of baked sprites** would also rotate the baked-in light direction. Limit spin to a ±0.3 rad wobble, or bake 4–8 yaw frames for items that tumble.

## 4. Shared infrastructure (reused by all 5 games)

```text
art/kenney/source/<pack>/…      selected GLBs + colormap + License.txt (not the zips)
art/kenney/<game>.bake.json     frames: model | fallback id, yaw/elev/pad, hide nodes, palette swap, cell size
scripts/kenney/bake.mjs         Playwright + three → atlas.webp + atlas.json + atlas-preview.png (contact sheet)
web/src/assets/atlas.ts         loadAtlas(url) → {frames, draw(r, id, at, opts)}; caches by URL; abortable; peek()
web/src/assets/gameAssets.ts    per-game manifest {atlas, particles, ui, font, sfx, music}; preloadGameAssets(key)
web/src/render/particles.ts     pooled emitter (fixed 128), tint cache, presets: burst / puff / sparkle / streak; seeded RNG
web/src/render/hud.ts           nine-slice panel, score pill, timer badge, combo star, progress bar (UI Pack atlas)
web/src/assets/kenney/<game>/   committed bake output, imported with ?url so Vite emits hashed files
web/src/assets/kenney/shared/   particles.webp (128 px cells), ui.webp, kenney-future-subset.woff2
```

- **Lazy loading.** Game modules import atlas URLs with `?url` and JSON inline, so assets are emitted only from lazy chunks and get hashed, immutable-cacheable names. `catalogManifest.ts` calls `preloadGameAssets(key)` in parallel with the game's code chunk when a card is focused or the play route opens. The loader never blocks the first frame: until the atlas resolves, the renderer uses the existing `r.sprite` procedural fallback, as it does today.
- **Bake output is committed.** WebGL output differs slightly between GPUs and SwiftShader, so CI does not re-bake. It checks the manifest against the atlas JSON, and the sizes.
- **SFX.** Reuse `audioBus.loadSamples` and `music`. Each game gets a `sfx` map from semantic name to file. Proposed Dumpling Catch mapping, to be confirmed by ear: `pop`→`drop_002`, `plop`→`impactSoft_medium_000`, `hiss`→`error_004`, `sparkle`→`glass_002`, `tick`→`tick_001`, `cheer`→`jingles_PIZZI01`, start→`jingles_STEEL00`. UI taps use `ui-pack/Sounds/tap-a`.
- **Font.** Subset Kenney Future to `A–Z 0–9 +×:!` as woff2 (≤ 8 kB), loaded per game through the `FontFace` API. The system font is the fallback.
- **Other games.** Each game gets its own audit pass later; the pipeline stays the same. Candidates: Jelly Bonk (Food Kit `pudding`, `donut`, `cupcake`), Statue Stop (UI Pack plus fallback statues), Dragon Paddle (fallback low-poly dragon boat), Rooftop Rush (direct GLB load in its existing Three.js scene).

## 5. Budgets, license, tests

**Budgets.** First load is unchanged at ≤ 55 kB gzip: no asset URLs and no loader code go into the entry chunk. The loader (~1.5 kB gzip) lives in a lazy `game-assets-*` chunk that is added to `LAZY_ONLY`. Per-game lazy limits, enforced by a new asset rule in `bundle-budget.mjs` that matches the emitted `assets/*.webp|ogg|woff2` files:

| Asset (Dumpling Catch) | Limit | Measured / estimate |
| --- | --- | --- |
| Sprite atlas (~14 frames, 256 px cells, WebP q90) | ≤ 40 kB | **22.8 kB measured** for 8 frames (PNG would be 115 kB) |
| Background (pre-composed 1280×720 WebP) | ≤ 60 kB | estimate |
| Shared particles (≈8 × 128 px) | ≤ 25 kB | **2–7 kB each, measured** |
| Shared UI atlas + font subset | ≤ 25 kB | estimate |
| SFX (7 clips) + jingles | ≤ 70 kB | **5–17 kB each, measured** |
| Music loop (existing) | 41 kB | unchanged |

That is ≤ ~260 kB per game, fetched lazily. Deleting `art.ts` also removes 2.6 kB gzip from the dumpling chunk. Raw source GLBs kept in the repo stay ≤ 200 kB (`steamer` 45 kB and `lights-colored` 78 kB are the largest).

**License.** Kenney assets are CC0, so attribution is not required, but we credit anyway:
- Add a `## Credits` section to the README: "Art and sound: Kenney ([kenney.nl](https://kenney.nl)), CC0: Food Kit, Particle Pack, UI Pack, Holiday Kit, Background Elements Redux, Interface Sounds, Impact Sounds, Music Jingles."
- Change the README sentence about "procedurally generated art".
- Keep each pack's `License.txt` next to its sources.
- Fallback models remain our own work under MIT.

**Tests and review artifacts.**
- Unit tests (Vitest, happy-dom):
  - The atlas loader parses frames, throws on a missing frame at load time, and caches.
  - Every sprite id the game draws exists in `atlas.json`, and every `sfx` name maps to a file.
  - Particle pool output is deterministic under a fixed seed.
  - Nine-slice math is correct.
  - `dumplingArt.test.ts` is rewritten against the atlas.
- Budget: CI runs `bundle-budget.mjs`, covering first load plus the new per-game asset rule.
- E2E: extend `dumpling-showcase.spec.ts`:
  - Assert that **no `/assets/*.webp|ogg` request** happens on the home screen before the game opens.
  - Assert no 404s.
  - Wait for a `data-art-ready` attribute on the stage, then take intro, practice, play, and results screenshots, plus a video with `E2E_VIDEO=1`.
- Review artifacts: before/after screenshots in `docs/plans/showcase/kenney/`, the bake contact sheet `atlas-preview.png`, and a short gameplay `.webm` in the implementation PR.

## 6. Risks

- **Cultural fit.** Kenney's food style is generic. The Mid-Autumn identity (Chef Bao, lanterns, mooncake) depends on our fallbacks, so they must hold up next to Kenney's models. Plan for one Blender pass if the primitives look too crude.
- **The dumpling is a shumai.** `dim-sum` has an open top, not a pleated jiaozi. It reads as "dumpling" in the mockup; a fallback jiaozi is optional.
- **`pepper.glb` reads as a carrot** at a glance, even with the red palette. Alternatives are `paprika.glb` or a curved fallback chili. Decide in review.
- **3D-baked sprites next to the flat 2D UI Pack and background** could clash. Mitigate with a shared palette and soft contact shadows, and keep the UI minimal.
- **Size creep** from 256 px cells or a full font. The per-asset rule in `bundle-budget.mjs` makes this fail CI.
- **Non-deterministic bake** across GPUs. Commit the outputs and review the contact sheet visually; do not pixel-diff in CI.

## 7. Implementation order (follow-up PRs)

1. Bake tooling, Dumpling Catch atlas, the shared `atlas.ts`, and the budget rule. Swap `r.image` sources, delete `art.ts`, and keep the procedural fallback.
2. Background, particles, and HUD (shared modules), then SFX remap and credits.
3. Owner review of screenshots and video, then port the pipeline to the other four games, one PR per game.
