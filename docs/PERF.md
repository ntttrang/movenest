# Performance notes

Gzip sizes are level 9, the same numbers `scripts/bundle-budget.mjs` prints. First load is the entry chunk plus its static imports (today: the entry and zod).

| Phase | First load | Notable chunks |
| --- | --- | --- |
| 4 Nest Party | 51.70 kB | minigames 1.5–1.8 kB, kit 0.79 kB |
| 5 Breathe & Bend | under 55 kB | yoga 2.39 kB |
| 6 Nest Gym | under 55 kB | gym under 20 kB |
| 7 Coach catalog | under 55 kB | no web chunk change |
| 8 Rooftop Rush | under 55 kB | rooftop chunks 115.90 kB |
| 9 Comet Patrol | 52.75 kB | comet chunk 1.97 kB |
| 10 Party pool | 52.80 kB | rain 1.27, pancake 1.09, dragon 1.48, lantern 0.98, chef 1.00, ufo 1.25 kB |
| 11 Gym and yoga | 52.82 kB | yoga 4.25 kB, gym 5.36 kB |
| 12 Recordings and metrics | 53.35 kB | entry 26.78 kB + zod 26.58 kB |
| 13 Phone Cam | 53.73 kB | entry 27.15 kB + zod 26.58 kB; phone chunks lazy |
| 14 Docs | 53.73 kB | unchanged; documentation only |
| Phone Cam QR (follow-up) | 53.86 kB | lazy `uqr` 4.26 kB; not on first load |
| Current `main` (re-measured) | 53.86 kB | entry 27.28 kB + zod 26.58 kB; gate ≤ 55 kB |
| Local Phone Cam | 54.96 kB | entry 28.38 kB + zod 26.58 kB. This tree re-measured 55.12 kB before the player API was made lazy (same pattern as match upload), which puts first load back under the gate |

The first-load gate is **55 kB gzip** (entry plus static imports). Catalog descriptions are a lazy chunk and are not part of that number. Vision and Amplify stay off the home graph. Phase 4 measured entry 25.13 kB + zod 26.58 kB. Phase 9 measured entry 26.18 kB + zod 26.58 kB. Phase 10 measured entry 26.22 kB + zod 26.58 kB. Phase 11 measured entry 26.24 kB + zod 26.58 kB. Phase 12 measured entry 26.78 kB + zod 26.58 kB. Phase 13 measured entry 27.15 kB + zod 26.58 kB. Current `main` re-measured entry 27.28 kB + zod 26.58 kB.

Playwright fixture cameras (`?camera=fixture:squat`, `standing`, `duo`) cover the home, party podium, Mountain outline, and Wake-Up Five summary.
