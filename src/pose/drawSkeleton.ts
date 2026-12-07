import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

export const PLAYER_COLORS = ['#3dd6c6', '#ff8c5a'] as const

type Connection = { start: number; end: number }

/**
 * Draw pose skeletons on a canvas sized to the video.
 * Landmarks are normalized [0,1]; one distinct color per person.
 */
export function drawSkeletons(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  poses: NormalizedLandmark[][],
  connections: Connection[],
  colors: readonly string[] = PLAYER_COLORS,
): void {
  ctx.clearRect(0, 0, width, height)

  poses.forEach((landmarks, poseIndex) => {
    const color = colors[poseIndex % colors.length] ?? colors[0]
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = Math.max(3, width * 0.004)
    ctx.lineCap = 'round'

    for (const { start, end } of connections) {
      const a = landmarks[start]
      const b = landmarks[end]
      if (!a || !b) continue
      if ((a.visibility ?? 1) < 0.4 || (b.visibility ?? 1) < 0.4) continue
      ctx.beginPath()
      ctx.moveTo(a.x * width, a.y * height)
      ctx.lineTo(b.x * width, b.y * height)
      ctx.stroke()
    }

    for (const lm of landmarks) {
      if ((lm.visibility ?? 1) < 0.4) continue
      ctx.beginPath()
      ctx.arc(lm.x * width, lm.y * height, Math.max(4, width * 0.006), 0, Math.PI * 2)
      ctx.fill()
    }
  })
}
