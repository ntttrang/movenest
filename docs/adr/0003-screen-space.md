# ADR 0003: Screen space for play, iso for the renderer

## Status

Accepted (Phase 4).

## Context

MediaPipe landmarks are normalized, and the preview is mirrored so a player’s left is the left side of the screen. The canvas renderer measures x in iso units (normalized x times aspect) so a circle stays a circle.

## Decision

Motion primitives and minigame physics stay in normalized screen space, the same space as `handsSpan` and `headCollider`. Torso length `L` comes from the aspect-corrected body. Anything passed to `renderer.px()` is converted with `toIso()` first.

## Consequences

A game can test collisions without knowing the canvas size. Drawing a ghost outline or a depth line must call `toIso` or the mark lands in the wrong place. Identity sort uses the mirrored screen x, so “left player” matches what the family sees.
