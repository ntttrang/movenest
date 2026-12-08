import { POSE_CONNECTIONS, type LandmarkPoint } from '@movenest/shared'
import { createBlankStream } from './fixture'
import type { FixtureCamera } from './fixture'

export interface SyntheticCameraOpts {
  name: string
  /** Return poses for fixture-local time (ms). */
  posesAt: (tMs: number) => LandmarkPoint[][]
  width?: number
  height?: number
  fps?: number
}

/**
 * Blank video stream + callback poses. Generalises fixture cameras for demo
 * bots and pointer play without MediaPipe.
 */
export function createSyntheticCamera(opts: SyntheticCameraOpts): FixtureCamera {
  const blank = createBlankStream(opts.width, opts.height, opts.fps)
  return {
    name: opts.name,
    stream: blank.stream,
    stop: blank.stop,
    posesAt: opts.posesAt,
    connections: POSE_CONNECTIONS,
    recording: {
      v: 1,
      landmarkCount: 33,
      frames: [],
    },
  }
}
