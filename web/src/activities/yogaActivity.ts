import type { Score } from '@movenest/shared'
import {
  accuracyColor,
  drawHoldRing,
  fillUnmirroredText,
} from '../engine/draw'
import { LM } from '../engine/landmarks'
import { isStill, motionEnergy } from '../engine/motion'
import { angleDegrees, type LandmarkLike } from '../logic/angles'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule } from './types'

/** Poses implemented in Phase 1; catalog YogaPoseId grows ahead of playable defs. */
export type PlayableYogaPoseId = 'tree' | 'warrior2' | 'chair'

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
  id: PlayableYogaPoseId
  label: string
  /** Primary (e.g. left-standing) joint set. */
  joints: JointTarget[]
  /** Optional mirrored joint set; best of primary/mirror is used. */
  mirrorJoints?: JointTarget[]
}

// Landmark indices: L/R shoulder 11/12, elbow 13/14, wrist 15/16, hip 23/24, knee 25/26, ankle 27/28
export const YOGA_POSES: Record<PlayableYogaPoseId, YogaPoseDef> = {
  tree: {
    id: 'tree',
    label: 'Tree',
    // Stand on RIGHT leg (~straight), lift LEFT foot to inner thigh (~bent).
    joints: [
      { a: 24, b: 26, c: 28, targetDeg: 170, toleranceDeg: 30, label: 'standing knee' },
      { a: 23, b: 25, c: 27, targetDeg: 45, toleranceDeg: 40, label: 'lifted leg' },
      { a: 11, b: 13, c: 15, targetDeg: 40, toleranceDeg: 50, label: 'arms' },
      { a: 12, b: 14, c: 16, targetDeg: 40, toleranceDeg: 50, label: 'arms R' },
    ],
    // Mirror: stand on LEFT, lift RIGHT.
    mirrorJoints: [
      { a: 23, b: 25, c: 27, targetDeg: 170, toleranceDeg: 30, label: 'standing knee' },
      { a: 24, b: 26, c: 28, targetDeg: 45, toleranceDeg: 40, label: 'lifted leg' },
      { a: 11, b: 13, c: 15, targetDeg: 40, toleranceDeg: 50, label: 'arms' },
      { a: 12, b: 14, c: 16, targetDeg: 40, toleranceDeg: 50, label: 'arms R' },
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
    mirrorJoints: [
      { a: 24, b: 26, c: 28, targetDeg: 100, toleranceDeg: 30, label: 'front knee' },
      { a: 23, b: 25, c: 27, targetDeg: 165, toleranceDeg: 25, label: 'back leg' },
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

function meanAccuracy(
  landmarks: LandmarkLike[],
  joints: JointTarget[],
): { mean: number | null; perJoint: Array<number | null> } {
  const perJoint = joints.map((j) => jointAccuracy(landmarks, j))
  const scores = perJoint.filter((a): a is number => a !== null)
  if (scores.length === 0) return { mean: null, perJoint }
  return {
    mean: scores.reduce((s, v) => s + v, 0) / scores.length,
    perJoint,
  }
}

export function poseAccuracy(
  landmarks: LandmarkLike[],
  pose: YogaPoseDef,
): number | null {
  const primary = meanAccuracy(landmarks, pose.joints)
  if (!pose.mirrorJoints) return primary.mean
  const mirror = meanAccuracy(landmarks, pose.mirrorJoints)
  if (primary.mean === null) return mirror.mean
  if (mirror.mean === null) return primary.mean
  return Math.max(primary.mean, mirror.mean)
}

/** Best-matching joint set (primary or mirror) for drawing part-by-part colors. */
export function bestJointAccuracies(
  landmarks: LandmarkLike[],
  pose: YogaPoseDef,
): { joints: JointTarget[]; perJoint: Array<number | null> } {
  const primary = meanAccuracy(landmarks, pose.joints)
  if (!pose.mirrorJoints) {
    return { joints: pose.joints, perJoint: primary.perJoint }
  }
  const mirror = meanAccuracy(landmarks, pose.mirrorJoints)
  if ((mirror.mean ?? -1) > (primary.mean ?? -1)) {
    return { joints: pose.mirrorJoints, perJoint: mirror.perJoint }
  }
  return { joints: pose.joints, perJoint: primary.perJoint }
}

export interface YogaPlayerState {
  accuracy: number | null
  holdMs: number
  bestHoldMs: number
  holding: boolean
  accuracySum: number
  accuracySamples: number
  prevPose: LandmarkLike[] | null
  jointAccuracies: Array<number | null>
  activeJoints: JointTarget[]
}

export interface YogaActivityState {
  poseId: PlayableYogaPoseId
  players: YogaPlayerState[]
  lastTs: number | null
}

const HOLD_THRESHOLD = 0.8

function emptyPlayer(def: YogaPoseDef): YogaPlayerState {
  return {
    accuracy: null,
    holdMs: 0,
    bestHoldMs: 0,
    holding: false,
    accuracySum: 0,
    accuracySamples: 0,
    prevPose: null,
    jointAccuracies: def.joints.map(() => null),
    activeJoints: def.joints,
  }
}

export function createYogaActivity(poseId: PlayableYogaPoseId): ActivityModule<YogaActivityState> {
  const def = YOGA_POSES[poseId]
  return {
    id: `yoga-${poseId}`,
    label: `Yoga · ${def.label}`,
    activityFor: () => ({ kind: 'yoga', pose: poseId }),
    init(playerCount) {
      return {
        poseId,
        lastTs: null,
        players: Array.from({ length: Math.max(1, playerCount) }, () => emptyPlayer(def)),
      }
    },
    step(state, poses, nowMs) {
      const dt = state.lastTs === null ? 0 : Math.min(100, nowMs - state.lastTs)
      const n = Math.max(state.players.length, poses.length, 1)
      const players: YogaPlayerState[] = []
      for (let i = 0; i < n; i++) {
        const prev = state.players[i] ?? emptyPlayer(def)
        const pose = poses[i]
        const accuracy = pose ? poseAccuracy(pose, def) : null
        const jointInfo = pose
          ? bestJointAccuracies(pose, def)
          : { joints: def.joints, perJoint: def.joints.map(() => null) }
        const energy = pose ? motionEnergy(pose, prev.prevPose) : 1
        const still = isStill(energy)
        const shapeOk = accuracy !== null && accuracy >= HOLD_THRESHOLD
        const holding = shapeOk && still
        const holdMs = holding ? prev.holdMs + dt : shapeOk ? prev.holdMs : 0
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
          prevPose: pose ? pose.map((lm) => ({ ...lm })) : null,
          jointAccuracies: jointInfo.perJoint,
          activeJoints: jointInfo.joints,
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
        else if (p.accuracy >= HOLD_THRESHOLD) cue = 'Still — hold it'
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
    draw(ctx, state, width, height) {
      ctx.font = `700 ${Math.round(height * 0.04)}px Nunito, system-ui, sans-serif`
      fillUnmirroredText(
        ctx,
        width,
        def.label,
        width / 2,
        height * 0.08,
      )

      for (let pi = 0; pi < state.players.length; pi++) {
        const p = state.players[pi]!
        const pose = p.prevPose
        if (!pose) continue
        const color = PLAYER_COLORS[pi % PLAYER_COLORS.length] ?? '#3dd6c6'

        for (let ji = 0; ji < p.activeJoints.length; ji++) {
          const joint = p.activeJoints[ji]!
          const acc = p.jointAccuracies[ji] ?? null
          const a = pose[joint.a]
          const b = pose[joint.b]
          const c = pose[joint.c]
          if (!a || !b || !c) continue
          ctx.strokeStyle = accuracyColor(acc)
          ctx.lineWidth = 6
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(a.x * width, a.y * height)
          ctx.lineTo(b.x * width, b.y * height)
          ctx.lineTo(c.x * width, c.y * height)
          ctx.stroke()
          ctx.fillStyle = accuracyColor(acc)
          for (const pt of [a, b, c]) {
            ctx.beginPath()
            ctx.arc(pt.x * width, pt.y * height, 7, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        const nose = pose[LM.NOSE]
        if (nose) {
          const progress = Math.min(1, p.holdMs / 3000)
          drawHoldRing(
            ctx,
            nose.x * width,
            nose.y * height - height * 0.08,
            height * 0.06,
            progress,
            color,
          )
        }
      }
    },
  }
}
