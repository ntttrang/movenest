/**
 * Synthetic squat-loop fixture built from shared skeleton helpers.
 * Frames are landmark-only (never images) for fixture-camera mode.
 */
import {
  packPose,
  standingPose,
  squatBottomPose,
  type LandmarkPoint,
  type SkeletonRecording,
} from '@movenest/shared'

function interpolatePose(
  a: LandmarkPoint[],
  b: LandmarkPoint[],
  t: number,
): LandmarkPoint[] {
  const u = Math.min(1, Math.max(0, t))
  return a.map((pa, i) => {
    const pb = b[i]!
    return {
      x: pa.x + (pb.x - pa.x) * u,
      y: pa.y + (pb.y - pa.y) * u,
      visibility: pa.visibility ?? 1,
    }
  })
}

/**
 * A still standing lead-in (so the squat counter can calibrate its baseline),
 * then standing → bottom → standing cycles (~2 s each at 30 fps).
 */
export function buildSquatLoopRecording(
  cycles = 4,
  fps = 30,
  leadInMs = 3000,
): SkeletonRecording {
  const stand = standingPose()
  const bottom = squatBottomPose()
  const cycleMs = 2000
  const frames: SkeletonRecording['frames'] = []
  const frameMs = 1000 / fps

  for (let t = 0; t < leadInMs; t += frameMs) {
    frames.push({ t: Math.round(t), poses: [packPose(stand)] })
  }

  for (let c = 0; c < cycles; c++) {
    const base = leadInMs + c * cycleMs
    for (let t = 0; t <= cycleMs; t += frameMs) {
      const phase = t / cycleMs
      // Down for first half, up for second.
      const blend = phase < 0.5 ? phase * 2 : (1 - phase) * 2
      const pose = interpolatePose(stand, bottom, blend)
      frames.push({
        t: Math.round(base + t),
        poses: [packPose(pose)],
      })
    }
  }

  return {
    v: 1,
    landmarkCount: 33,
    frames,
  }
}

export const SQUAT_LOOP_FIXTURE = buildSquatLoopRecording()
