import {
  packPose,
  standingPose,
  type SkeletonRecording,
} from '@movenest/shared'
import { SQUAT_LOOP_FIXTURE } from './squat-loop'

const DUO: SkeletonRecording = {
  v: 1,
  landmarkCount: 33,
  frames: [
    {
      t: 0,
      poses: [packPose(standingPose({ centerX: 0.32 })), packPose(standingPose({ centerX: 0.68 }))],
    },
    {
      t: 20_000,
      poses: [packPose(standingPose({ centerX: 0.32 })), packPose(standingPose({ centerX: 0.68 }))],
    },
  ],
}

export type FixtureName = 'squat' | 'standing' | 'duo'

const STANDING: SkeletonRecording = {
  v: 1,
  landmarkCount: 33,
  frames: [
    { t: 0, poses: [packPose(standingPose())] },
    { t: 16_000, poses: [packPose(standingPose())] },
  ],
}

const FIXTURES: Record<FixtureName, SkeletonRecording> = {
  squat: SQUAT_LOOP_FIXTURE,
  standing: STANDING,
  duo: DUO,
}

export function listFixtureNames(): FixtureName[] {
  return Object.keys(FIXTURES) as FixtureName[]
}

export function getFixtureRecording(name: string): SkeletonRecording | null {
  if (name in FIXTURES) return FIXTURES[name as FixtureName]
  return null
}

export { SQUAT_LOOP_FIXTURE }
