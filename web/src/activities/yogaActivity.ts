import type { Score, YogaPoseId } from '@movenest/shared'
import { angleDegrees, type LandmarkLike } from '../logic/angles'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule } from './types'

/** Joint triple: landmark indices a-b-c with target interior angle at b. */
export interface JointTarget {
  a: number
  b: number
  c: number
  targetDeg: number
  toleranceDeg: number
  label: string
}

export interface YogaPoseDef {
  id: YogaPoseId
  label: string
  joints: JointTarget[]
}

// Landmark indices: L/R shoulder 11/12, elbow 13/14, wrist 15/16, hip 23/24, knee 25/26, ankle 27/28
export const YOGA_POSES: Record<YogaPoseId, YogaPoseDef> = {
  tree: {
    id: 'tree',
    label: 'Tree',
    joints: [
      { a: 24, b: 26, c: 28, targetDeg: 30, toleranceDeg: 35, label: 'standing knee' },
      { a: 23, b: 25, c: 27, targetDeg: 160, toleranceDeg: 35, label: 'lifted leg' },
      { a: 11, b: 13, c: 15, targetDeg: 60, toleranceDeg: 50, label: 'arms' },
    ],
  },
  warrior2: {
    id: 'warrior2',
    label: 'Warrior II',
    joints: [
      { a: 23, b: 25, c: 27, targetDeg: 100, toleranceDeg: 30, label: 'front knee' },
      { a: 24, b: 26, c: 28, targetDeg: 165, toleranceDeg: 25, label: 'back leg' },
      { a: 13, b: 11, c: 12, targetDeg: 170, toleranceDeg: 30, label: 'arm line' },
      { a: 14, b: 12, c: 11, targetDeg: 170, toleranceDeg: 30, label: 'arm line R' },
    ],
  },
  chair: {
    id: 'chair',
    label: 'Chair',
    joints: [
      { a: 23, b: 25, c: 27, targetDeg: 100, toleranceDeg: 30, label: 'L knee' },
      { a: 24, b: 26, c: 28, targetDeg: 100, toleranceDeg: 30, label: 'R knee' },
      { a: 11, b: 23, c: 25, targetDeg: 100, toleranceDeg: 35, label: 'torso lean' },
    ],
  },
}

export function jointAccuracy(
  landmarks: LandmarkLike[],
  joint: JointTarget,
  minVisibility = 0.45,
): number | null {
  const a = landmarks[joint.a]
  const b = landmarks[joint.b]
  const c = landmarks[joint.c]
  if (!a || !b || !c) return null
  if (
    (a.visibility ?? 1) < minVisibility ||
    (b.visibility ?? 1) < minVisibility ||
    (c.visibility ?? 1) < minVisibility
  ) {
    return null
  }
  const deg = angleDegrees(a, b, c)
  if (!Number.isFinite(deg)) return null
  return Math.max(0, 1 - Math.abs(deg - joint.targetDeg) / joint.toleranceDeg)
}

export function poseAccuracy(
  landmarks: LandmarkLike[],
  pose: YogaPoseDef,
): number | null {
  const scores: number[] = []
  for (const j of pose.joints) {
    const a = jointAccuracy(landmarks, j)
    if (a !== null) scores.push(a)
  }
  if (scores.length === 0) return null
  return scores.reduce((s, v) => s + v, 0) / scores.length
}

export interface YogaPlayerState {
  accuracy: number | null
  holdMs: number
  bestHoldMs: number
  holding: boolean
  accuracySum: number
  accuracySamples: number
}

export interface YogaActivityState {
  poseId: YogaPoseId
  players: YogaPlayerState[]
  lastTs: number | null
}

const HOLD_THRESHOLD = 0.8

export function createYogaActivity(poseId: YogaPoseId): ActivityModule<YogaActivityState> {
  const def = YOGA_POSES[poseId]
  return {
    id: `yoga-${poseId}`,
    label: `Yoga · ${def.label}`,
    activityFor: () => ({ kind: 'yoga', pose: poseId }),
    init(playerCount) {
      return {
        poseId,
        lastTs: null,
        players: Array.from({ length: Math.max(1, playerCount) }, () => ({
          accuracy: null,
          holdMs: 0,
          bestHoldMs: 0,
          holding: false,
          accuracySum: 0,
          accuracySamples: 0,
        })),
      }
    },
    step(state, poses, nowMs) {
      const dt = state.lastTs === null ? 0 : Math.min(100, nowMs - state.lastTs)
      const n = Math.max(state.players.length, poses.length, 1)
      const players: YogaPlayerState[] = []
      for (let i = 0; i < n; i++) {
        const prev = state.players[i] ?? {
          accuracy: null,
          holdMs: 0,
          bestHoldMs: 0,
          holding: false,
          accuracySum: 0,
          accuracySamples: 0,
        }
        const pose = poses[i]
        const accuracy = pose ? poseAccuracy(pose, def) : null
        const holding = accuracy !== null && accuracy >= HOLD_THRESHOLD
        const holdMs = holding ? prev.holdMs + dt : 0
        const accuracySum =
          accuracy !== null ? prev.accuracySum + accuracy : prev.accuracySum
        const accuracySamples =
          accuracy !== null ? prev.accuracySamples + 1 : prev.accuracySamples
        players.push({
          accuracy,
          holdMs,
          bestHoldMs: Math.max(prev.bestHoldMs, holdMs),
          holding,
          accuracySum,
          accuracySamples,
        })
      }
      return { poseId, players, lastTs: nowMs }
    },
    result(state, playerIndex): Score | null {
      const p = state.players[playerIndex]
      if (!p || p.bestHoldMs < 500) return null
      const avg =
        p.accuracySamples > 0 ? p.accuracySum / p.accuracySamples : (p.accuracy ?? 0)
      return {
        kind: 'hold',
        bestHoldMs: Math.round(p.bestHoldMs),
        avgAccuracy: Math.min(1, Math.max(0, avg)),
      }
    },
    hud(state) {
      return state.players.map((p, i) => {
        const pct = p.accuracy === null ? '—' : `${Math.round(p.accuracy * 100)}%`
        let cue = 'Match the pose'
        if (p.accuracy === null) cue = 'Step into frame'
        else if (p.holding) cue = 'Hold…'
        else if (p.accuracy >= 0.55) cue = 'Almost — adjust'
        else cue = 'Find the shape'
        return {
          label: `Player ${i + 1}`,
          primary: `${(p.bestHoldMs / 1000).toFixed(1)}s`,
          cue,
          detail: `Accuracy ${pct} · hold ${(p.holdMs / 1000).toFixed(1)}s`,
          color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
        }
      })
    },
  }
}
