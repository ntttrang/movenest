import { z } from 'zod'

/** Hard cap on a gzipped recording body (also enforced on the api PutObject IAM). */
export const MAX_RECORDING_BYTES = 512 * 1024

/** Target sample rate while recording (~10 Hz keeps size under the P9 budget). */
export const RECORDING_SAMPLE_HZ = 10

/** Soft budget from PLAN P9: gzipped size should stay under 200 kB per minute of play. */
export const MAX_RECORDING_BYTES_PER_MINUTE = 200 * 1024

export const LANDMARK_COUNT = 33

/**
 * Compact skeleton recording: landmarks only (never video/images).
 * Each pose is a flat float array of length landmarkCount * 3: x, y, visibility.
 * Coordinates are quantized to 3 decimals on encode.
 */
export interface SkeletonRecording {
  v: 1
  landmarkCount: number
  /** Milliseconds from session start for each frame. */
  frames: Array<{
    t: number
    poses: number[][]
  }>
}

export const SkeletonRecordingSchema = z.object({
  v: z.literal(1),
  landmarkCount: z.number().int().positive().default(LANDMARK_COUNT),
  frames: z.array(
    z.object({
      t: z.number().nonnegative(),
      poses: z.array(z.array(z.number()).min(3)),
    }),
  ),
})

export type LandmarkPoint = { x: number; y: number; visibility?: number }

function quantize(n: number, digits = 3): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** Pack one pose's landmarks into the compact flat array. */
export function packPose(landmarks: LandmarkPoint[], landmarkCount = LANDMARK_COUNT): number[] {
  const out: number[] = []
  for (let i = 0; i < landmarkCount; i++) {
    const lm = landmarks[i]
    out.push(quantize(lm?.x ?? 0), quantize(lm?.y ?? 0), quantize(lm?.visibility ?? 0, 2))
  }
  return out
}

/** Unpack a compact flat array back into landmark points. */
export function unpackPose(flat: number[], landmarkCount = LANDMARK_COUNT): LandmarkPoint[] {
  const out: LandmarkPoint[] = []
  for (let i = 0; i < landmarkCount; i++) {
    const base = i * 3
    out.push({
      x: flat[base] ?? 0,
      y: flat[base + 1] ?? 0,
      visibility: flat[base + 2] ?? 0,
    })
  }
  return out
}

export function createEmptyRecording(landmarkCount = LANDMARK_COUNT): SkeletonRecording {
  return { v: 1, landmarkCount, frames: [] }
}

/**
 * Append a sampled frame. Drops the frame when under the sample interval,
 * and stops accepting frames once the uncompressed JSON would exceed the hard cap.
 */
export function appendRecordingFrame(
  recording: SkeletonRecording,
  tMs: number,
  poses: LandmarkPoint[][],
  opts: { sampleHz?: number; maxUncompressedBytes?: number } = {},
): SkeletonRecording {
  const sampleHz = opts.sampleHz ?? RECORDING_SAMPLE_HZ
  const maxBytes = opts.maxUncompressedBytes ?? MAX_RECORDING_BYTES * 4
  const minInterval = 1000 / sampleHz
  const last = recording.frames[recording.frames.length - 1]
  if (last && tMs - last.t < minInterval) return recording

  const next: SkeletonRecording = {
    ...recording,
    frames: [
      ...recording.frames,
      {
        t: Math.round(tMs),
        poses: poses.map((p) => packPose(p, recording.landmarkCount)),
      },
    ],
  }
  if (estimateUncompressedBytes(next) > maxBytes) return recording
  return next
}

export function estimateUncompressedBytes(recording: SkeletonRecording): number {
  // Avoid JSON.stringify on every frame in hot paths by approximating:
  // ~header + per frame (t + poses * landmarkCount * 3 numbers * ~6 chars).
  const header = 48
  const perLandmark = 6 * 3
  let body = 0
  for (const frame of recording.frames) {
    body += 12 + frame.poses.length * (recording.landmarkCount * perLandmark + 4)
  }
  return header + body
}

export function encodeRecording(recording: SkeletonRecording): string {
  const parsed = SkeletonRecordingSchema.parse(recording)
  return JSON.stringify(parsed)
}

export function decodeAnyRecording(raw: string): SkeletonRecording | SlotRecording {
  const value: unknown = JSON.parse(raw)
  if (value && typeof value === 'object' && (value as { v?: number }).v === 2) {
    return SlotRecordingSchema.parse(value)
  }
  return SkeletonRecordingSchema.parse(value)
}

export function decodeRecording(raw: string | SkeletonRecording): SkeletonRecording {
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw
  return SkeletonRecordingSchema.parse(value)
}

/** 17 joints used by v2 recordings. Order is the packed order. */
export const CORE17_INDICES = [
  0, 7, 8, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 28,
] as const

export interface RecordingEvent {
  t: number
  type: string
  data?: string
}

export interface SlotRecording {
  v: 2
  slot: number
  activityKey: string
  landmarkSet: 'mp33' | 'core17'
  landmarkCount: number
  joints: number[]
  frames: Array<{ t: number; poses: number[][] }>
  events: RecordingEvent[]
}

export const SlotRecordingSchema = z.object({
  v: z.literal(2),
  slot: z.number().int().nonnegative(),
  activityKey: z.string().min(1),
  landmarkSet: z.enum(['mp33', 'core17']),
  landmarkCount: z.number().int().positive(),
  joints: z.array(z.number().int().nonnegative()),
  frames: z.array(
    z.object({
      t: z.number().nonnegative(),
      poses: z.array(z.array(z.number())),
    }),
  ),
  events: z.array(
    z.object({
      t: z.number().nonnegative(),
      type: z.string(),
      data: z.string().optional(),
    }),
  ),
})

export function createSlotRecording(
  slot: number,
  activityKey: string,
  landmarkSet: 'mp33' | 'core17' = 'core17',
): SlotRecording {
  const joints = landmarkSet === 'core17' ? [...CORE17_INDICES] : Array.from({ length: LANDMARK_COUNT }, (_, i) => i)
  return {
    v: 2,
    slot,
    activityKey,
    landmarkSet,
    landmarkCount: joints.length,
    joints,
    frames: [],
    events: [],
  }
}

function packJoints(landmarks: LandmarkPoint[], joints: readonly number[]): number[] {
  const out: number[] = []
  for (const index of joints) {
    const lm = landmarks[index]
    out.push(quantize(lm?.x ?? 0), quantize(lm?.y ?? 0), quantize(lm?.visibility ?? 0, 2))
  }
  return out
}

/** Expand a packed v2 pose back to a 33-landmark list (missing joints stay at 0). */
export function expandSlotPose(recording: SlotRecording, flat: number[]): LandmarkPoint[] {
  const out: LandmarkPoint[] = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0, visibility: 0 }))
  recording.joints.forEach((index, i) => {
    const base = i * 3
    out[index] = {
      x: flat[base] ?? 0,
      y: flat[base + 1] ?? 0,
      visibility: flat[base + 2] ?? 0,
    }
  })
  return out
}

/**
 * Keep one player's pose. `poses[slot]` is the only body stored.
 * A missing slot drops the frame.
 */
export function appendSlotFrame(
  recording: SlotRecording,
  tMs: number,
  poses: LandmarkPoint[][],
  events: RecordingEvent[] = [],
): SlotRecording {
  const pose = poses[recording.slot]
  const minInterval = 1000 / RECORDING_SAMPLE_HZ
  const last = recording.frames[recording.frames.length - 1]
  const frames = !pose || (last && tMs - last.t < minInterval)
    ? recording.frames
    : [...recording.frames, { t: Math.round(tMs), poses: [packJoints(pose, recording.joints)] }]
  return {
    ...recording,
    frames,
    events: events.length === 0 ? recording.events : [...recording.events, ...events],
  }
}

/** Split a v1 multi-pose recording into one v2 recording per slot. */
export function perSlotRecordings(
  recording: SkeletonRecording,
  activityKey: string,
  landmarkSet: 'mp33' | 'core17' = 'core17',
): SlotRecording[] {
  const slots = recording.frames.reduce((n, frame) => Math.max(n, frame.poses.length), 0)
  return Array.from({ length: slots }, (_, slot) => {
    let next = createSlotRecording(slot, activityKey, landmarkSet)
    for (const frame of recording.frames) {
      const packed = frame.poses[slot]
      if (!packed) continue
      const poses: LandmarkPoint[][] = []
      poses[slot] = unpackPose(packed, recording.landmarkCount)
      next = appendSlotFrame(next, frame.t, poses)
    }
    return next
  })
}

/** Games and party rounds upload only when the family opts in. */
export function shouldUploadRecording(activityKey: string, gamesOptIn: boolean): boolean {
  if (activityKey.startsWith('game:') || activityKey.startsWith('party:')) return gamesOptIn
  return true
}

/** MediaPipe Pose connections used for offline replay (no MediaPipe dependency). */
export const POSE_CONNECTIONS: ReadonlyArray<{ start: number; end: number }> = [
  { start: 0, end: 1 },
  { start: 1, end: 2 },
  { start: 2, end: 3 },
  { start: 3, end: 7 },
  { start: 0, end: 4 },
  { start: 4, end: 5 },
  { start: 5, end: 6 },
  { start: 6, end: 8 },
  { start: 9, end: 10 },
  { start: 11, end: 12 },
  { start: 11, end: 13 },
  { start: 13, end: 15 },
  { start: 15, end: 17 },
  { start: 15, end: 19 },
  { start: 15, end: 21 },
  { start: 17, end: 19 },
  { start: 12, end: 14 },
  { start: 14, end: 16 },
  { start: 16, end: 18 },
  { start: 16, end: 20 },
  { start: 16, end: 22 },
  { start: 18, end: 20 },
  { start: 11, end: 23 },
  { start: 12, end: 24 },
  { start: 23, end: 24 },
  { start: 23, end: 25 },
  { start: 24, end: 26 },
  { start: 25, end: 27 },
  { start: 26, end: 28 },
  { start: 27, end: 29 },
  { start: 28, end: 30 },
  { start: 29, end: 31 },
  { start: 30, end: 32 },
  { start: 27, end: 31 },
  { start: 28, end: 32 },
]
