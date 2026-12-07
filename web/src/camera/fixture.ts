import {
  POSE_CONNECTIONS,
  unpackPose,
  type LandmarkPoint,
  type SkeletonRecording,
} from '@movenest/shared'
import { getFixtureRecording } from '../engine/__fixtures__'
import { stopStream } from './webcam'

export interface FixturePlayer {
  name: string
  /** Sample poses at fixture-local time (already time-scaled by caller). */
  posesAt(fixtureTimeMs: number): LandmarkPoint[][]
  readonly connections: typeof POSE_CONNECTIONS
  readonly recording: SkeletonRecording
}

export interface FixtureCamera extends FixturePlayer {
  stream: MediaStream
  stop: () => void
}

/**
 * Blank looping canvas stream so <video> stays "live" without a webcam.
 * Pose landmarks come from the fixture, not MediaPipe.
 */
export function createBlankStream(
  width = 640,
  height = 360,
  fps = 30,
): { stream: MediaStream; stop: () => void } {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create canvas for fixture stream')

  const paint = () => {
    ctx.fillStyle = '#1a1f2e'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#2a3144'
    ctx.fillRect(width * 0.15, height * 0.1, width * 0.7, height * 0.8)
  }
  paint()

  if (typeof canvas.captureStream !== 'function') {
    throw new Error('canvas.captureStream is not available in this environment')
  }

  const stream = canvas.captureStream(fps)
  const timer = window.setInterval(paint, 1000 / fps)
  return {
    stream,
    stop: () => {
      window.clearInterval(timer)
      stopStream(stream)
    },
  }
}

function sampleRecording(
  recording: SkeletonRecording,
  fixtureTimeMs: number,
): LandmarkPoint[][] {
  if (recording.frames.length === 0) return []
  const lastT = recording.frames[recording.frames.length - 1]!.t
  const loopT =
    lastT <= 0 ? 0 : ((fixtureTimeMs % (lastT + 1)) + (lastT + 1)) % (lastT + 1)

  let frame = recording.frames[0]!
  for (const candidate of recording.frames) {
    if (candidate.t <= loopT) frame = candidate
    else break
  }
  return frame.poses.map((flat) => unpackPose(flat, recording.landmarkCount))
}

/** Landmark player only (no MediaStream) — usable in unit tests. */
export function createFixturePlayer(name: string): FixturePlayer {
  const recording = getFixtureRecording(name)
  if (!recording) {
    throw new Error(
      `Unknown fixture "${name}". Try ?camera=fixture:squat or fixture:standing`,
    )
  }
  return {
    name,
    posesAt: (t) => sampleRecording(recording, t),
    connections: POSE_CONNECTIONS,
    recording,
  }
}

/**
 * Load a named skeleton fixture and a blank video stream for fixture-camera mode.
 */
export function createFixtureCamera(name: string): FixtureCamera {
  const player = createFixturePlayer(name)
  const blank = createBlankStream()
  return {
    ...player,
    stream: blank.stream,
    stop: blank.stop,
  }
}

/** Parse `?camera=fixture:<name>` from a search string. */
export function parseFixtureCameraParam(
  search: string = typeof location !== 'undefined' ? location.search : '',
): string | null {
  const raw = new URLSearchParams(search).get('camera')
  if (!raw?.startsWith('fixture:')) return null
  const name = raw.slice('fixture:'.length).trim()
  return name || null
}

/** Parse `?timeScale=` (default 1). */
export function parseTimeScale(
  search: string = typeof location !== 'undefined' ? location.search : '',
): number {
  const raw = new URLSearchParams(search).get('timeScale')
  if (raw == null || raw === '') return 1
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.min(32, n)
}
