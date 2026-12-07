# ADR 0001: One activity runtime, lazy chunks

## Status

Accepted (Phase 4–7).

## Context

Phase 1 owned squat, targets, dodge, and three yoga poses inside `main.ts`. Party rounds, yoga flows, and workouts need the same intro, countdown, slot lock, and summary without growing that file.

## Decision

`ActivityRuntime` owns intro → countdown → play → summary. Each activity is an `ActivityDefinition` loaded by key from `catalogManifest.ts`. The home graph does not statically import a game, a flow, or the gym. Vite `onlyExplicitManualChunks` keeps a named chunk from pulling shared landmark helpers back into the first load.

Phase 1 solo screens stay on the old loop so existing fixture tests keep their HUD. New catalog keys go through the runtime.

## Consequences

A new activity is a lazy module plus a catalog key. The first-load budget stays on the shell at 55 kB gzip. Catalog descriptions are a separate lazy chunk. `main.ts` still wires routes and saving; the round clock lives in the runtime.
