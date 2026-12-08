import type { Score } from '@movenest/shared'

export function scoreValue(score: Score | null | undefined): number {
  if (!score) return 0
  switch (score.kind) {
    case 'points':
      return score.points
    case 'reps':
      return score.reps
    case 'hold':
      return score.bestHoldMs
    case 'time':
      return score.ms
    case 'match':
      return score.stars
    case 'workout':
      return score.formScore
    case 'flow':
      return score.avgMatch
  }
}

export function clampPoints(n: number): number {
  return Math.max(0, Math.round(n))
}

export function pointsScore(points: number, hits: number, misses: number): Score {
  return {
    kind: 'points',
    points: clampPoints(points),
    hits: Math.max(0, Math.round(hits)),
    misses: Math.max(0, Math.round(misses)),
  }
}

/** Tie shares a star (owner decision 4). */
export function starsForScores(scores: readonly number[]): [number, number] {
  const a = scores[0] ?? 0
  const b = scores[1] ?? 0
  if (a === b) return [1, 1]
  return a > b ? [1, 0] : [0, 1]
}

export function matchWinner(stars: readonly [number, number]): '0' | '1' | 'tie' {
  if (stars[0] === stars[1]) return 'tie'
  return stars[0] > stars[1] ? '0' : '1'
}
