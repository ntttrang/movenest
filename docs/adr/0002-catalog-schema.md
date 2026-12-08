# ADR 0002: One catalog, additive session schema

## Status

Accepted (Phase 2, extended in Phases 4–7).

## Context

Games, exercises, workouts, poses, and flows need one key space for the carousel, the coach, and saved sessions. Old sessions used `squat`, `targets`, `dodge`, and `yoga`.

## Decision

`ACTIVITY_CATALOG` in `@movenest/shared` is the list of playable keys. `activityKey` maps a v1 activity onto that list (`squat` → `exercise:squat`). Session records stay compatible: `v` is optional, and v2 adds `context` (match id, sequence id) and `metrics` (cues, holds, fallback). New score kinds (`workout`, `flow`, `match`) sit beside `reps` and `points`.

The coach reads minutes, families, and `unlockAfter` from this catalog. It does not hardcode a second list.

## Consequences

A plan that states the wrong length for a workout or flow is dropped (±20%). An activity with `unlockAfter` waits until each prerequisite has two completed sessions. Old sessions still load.
