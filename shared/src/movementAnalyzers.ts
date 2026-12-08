import {
  expandSlotPose,
  unpackPose,
  type LandmarkPoint,
  type SkeletonRecording,
  type SlotRecording,
} from './recording.js'

export type AnyRecording = SkeletonRecording | SlotRecording

export interface MovementSummary {
  activityKey: string
  analyzer: 'squat' | 'hold' | 'jack' | 'lunge' | 'generic'
  summary: string
  depthL?: number
  tempoMs?: number
  sway?: number
  cadencePerSec?: number
  left?: number
  right?: number
}

function poseAt(recording: AnyRecording, flat: number[]): LandmarkPoint[] {
  if (recording.v === 2) return expandSlotPose(recording, flat)
  return unpackPose(flat, recording.landmarkCount)
}

function samples(recording: AnyRecording): Array<{ t: number; pose: LandmarkPoint[] }> {
  const out: Array<{ t: number; pose: LandmarkPoint[] }> = []
  for (const frame of recording.frames) {
    const flat = recording.v === 2 ? frame.poses[0] : frame.poses[0]
    if (!flat) continue
    out.push({ t: frame.t, pose: poseAt(recording, flat) })
  }
  return out
}

function mid(pose: LandmarkPoint[], a: number, b: number): { x: number; y: number } | null {
  const p = pose[a]
  const q = pose[b]
  if (!p || !q || (p.visibility ?? 1) < 0.4 || (q.visibility ?? 1) < 0.4) return null
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
}

function analyzerFor(key: string): MovementSummary['analyzer'] {
  if (key.includes('squat') && !key.includes('hold')) return 'squat'
  if (key.includes('hold') || key.includes('plank') || key.startsWith('pose:') || key.startsWith('flow:')) return 'hold'
  if (key.includes('jack')) return 'jack'
  if (key.includes('lunge')) return 'lunge'
  return 'generic'
}

export function analyzeMovement(recording: AnyRecording, activityKey?: string): MovementSummary {
  const key = activityKey ?? (recording.v === 2 ? recording.activityKey : 'exercise:squat')
  const kind = analyzerFor(key)
  const frames = samples(recording)
  const first = frames[0]?.pose
  const hip0 = first ? mid(first, 23, 24) : null
  const sh0 = first ? mid(first, 11, 12) : null
  const L = hip0 && sh0 ? Math.max(0.05, Math.hypot(sh0.x - hip0.x, sh0.y - hip0.y)) : 0.25

  if (kind === 'squat') {
    let depthL = 0
    let downAt: number | null = null
    const tempos: number[] = []
    let lastUp: number | null = null
    for (const frame of frames) {
      const hip = mid(frame.pose, 23, 24)
      if (!hip || !hip0) continue
      const depth = (hip.y - hip0.y) / L
      depthL = Math.max(depthL, depth)
      if (depth > 0.2 && downAt === null) downAt = frame.t
      if (downAt !== null && depth < 0.08) {
        if (lastUp !== null) tempos.push(frame.t - lastUp)
        lastUp = frame.t
        downAt = null
      }
    }
    const tempoMs = tempos.length ? Math.round(tempos.reduce((a, b) => a + b, 0) / tempos.length) : 0
    const rounded = Math.round(depthL * 100) / 100
    return {
      activityKey: key,
      analyzer: 'squat',
      depthL: rounded,
      tempoMs,
      summary: `Squat depth ${rounded} L, tempo ${tempoMs} ms.`,
    }
  }

  if (kind === 'hold') {
    const xs = frames
      .map((frame) => mid(frame.pose, 23, 24)?.x)
      .filter((x): x is number => x !== undefined)
    const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
    const sway = xs.length
      ? Math.round((Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length) / L) * 1000) / 1000
      : 0
    return {
      activityKey: key,
      analyzer: 'hold',
      sway,
      summary: `Hold sway ${sway} L.`,
    }
  }

  if (kind === 'jack') {
    const rest = first ? Math.abs((first[27]?.x ?? 0.5) - (first[28]?.x ?? 0.5)) : 0.1
    let opens = 0
    let open = false
    for (const frame of frames) {
      const span = Math.abs((frame.pose[27]?.x ?? 0) - (frame.pose[28]?.x ?? 0))
      const isOpen = span > rest * 1.4
      if (isOpen && !open) opens += 1
      open = isOpen
    }
    const seconds = Math.max(0.001, ((frames[frames.length - 1]?.t ?? 0) - (frames[0]?.t ?? 0)) / 1000)
    const cadencePerSec = Math.round((opens / seconds) * 100) / 100
    return {
      activityKey: key,
      analyzer: 'jack',
      cadencePerSec,
      summary: `Jack cadence ${cadencePerSec} per second.`,
    }
  }

  if (kind === 'lunge') {
    let left = 0
    let right = 0
    for (const frame of frames) {
      const kL = frame.pose[25]
      const kR = frame.pose[26]
      if (!kL || !kR) continue
      if (kL.y + 0.08 < kR.y) left += 1
      else if (kR.y + 0.08 < kL.y) right += 1
    }
    return {
      activityKey: key,
      analyzer: 'lunge',
      left,
      right,
      summary: `Lunges left ${left}, right ${right}.`,
    }
  }

  const reps = recording.v === 2 ? recording.events.filter((event) => event.type === 'rep').length : frames.length
  return {
    activityKey: key,
    analyzer: 'generic',
    summary: `${reps} recorded samples.`,
  }
}
