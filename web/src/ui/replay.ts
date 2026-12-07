import {
  POSE_CONNECTIONS,
  expandSlotPose,
  unpackPose,
  type SkeletonRecording,
  type SlotRecording,
} from '@movenest/shared'
import { drawSkeletons, PLAYER_COLORS } from '../pose/drawSkeleton'

export interface ReplayController {
  stop: () => void
}

/**
 * Redraw a skeleton recording onto a canvas. Loops once; call stop() to cancel.
 */
export function playSkeletonReplay(
  canvas: HTMLCanvasElement,
  recording: SkeletonRecording | SlotRecording,
  opts: { width?: number; height?: number; onDone?: () => void } = {},
): ReplayController {
  const width = opts.width ?? canvas.width ?? 640
  const height = opts.height ?? canvas.height ?? 360
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    opts.onDone?.()
    return { stop: () => undefined }
  }

  let raf = 0
  let stopped = false
  const startWall = performance.now()
  const startT = recording.frames[0]?.t ?? 0

  const tick = (now: number) => {
    if (stopped) return
    if (recording.frames.length === 0) {
      opts.onDone?.()
      return
    }
    const elapsed = now - startWall
    const targetT = startT + elapsed
    let frame = recording.frames[0]!
    for (const candidate of recording.frames) {
      if (candidate.t <= targetT) frame = candidate
      else break
    }
    const poses = frame.poses.map((flat) => {
      const points = recording.v === 2 ? expandSlotPose(recording, flat) : unpackPose(flat, recording.landmarkCount)
      return points.map((p) => ({
        x: p.x,
        y: p.y,
        z: 0,
        visibility: p.visibility ?? 1,
      }))
    })
    drawSkeletons(ctx, width, height, poses, [...POSE_CONNECTIONS], PLAYER_COLORS)

    const lastT = recording.frames[recording.frames.length - 1]!.t
    if (targetT >= lastT) {
      opts.onDone?.()
      return
    }
    raf = requestAnimationFrame(tick)
  }

  raf = requestAnimationFrame(tick)
  return {
    stop: () => {
      stopped = true
      if (raf) cancelAnimationFrame(raf)
    },
  }
}

export function mountReplayModal(root: HTMLElement): {
  open: (title: string, recording: SkeletonRecording | SlotRecording) => void
  close: () => void
} {
  let controller: ReplayController | null = null

  const overlay = document.createElement('div')
  overlay.className = 'replay-overlay'
  overlay.hidden = true
  overlay.innerHTML = `
    <div class="replay-dialog" role="dialog" aria-modal="true" aria-label="Skeleton replay">
      <div class="replay-head">
        <h3 class="replay-title"></h3>
        <button type="button" class="btn ghost compact replay-close">Close</button>
      </div>
      <canvas class="replay-canvas" width="640" height="360"></canvas>
      <p class="replay-note">Skeleton landmarks only — no video was stored.</p>
    </div>
  `
  root.appendChild(overlay)

  const titleEl = overlay.querySelector('.replay-title') as HTMLElement
  const canvas = overlay.querySelector('.replay-canvas') as HTMLCanvasElement
  const closeBtn = overlay.querySelector('.replay-close') as HTMLButtonElement

  const close = () => {
    controller?.stop()
    controller = null
    overlay.hidden = true
  }

  closeBtn.addEventListener('click', close)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  return {
    open(title, recording) {
      controller?.stop()
      titleEl.textContent = title
      overlay.hidden = false
      controller = playSkeletonReplay(canvas, recording, {
        onDone: () => {
          /* leave last frame visible */
        },
      })
    },
    close,
  }
}
