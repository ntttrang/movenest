import type { FramingRequirement } from '../engine/types'

/** Draw a soft person silhouette guide for the framing phase. */
export function drawFramingSilhouette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  requirement: FramingRequirement,
): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(61, 214, 198, 0.55)'
  ctx.fillStyle = 'rgba(61, 214, 198, 0.08)'
  ctx.lineWidth = Math.max(2, w * 0.004)
  ctx.setLineDash([8, 10])

  const cx = w * 0.5
  const top = requirement === 'upper-body' ? h * 0.12 : h * 0.08
  const bottom =
    requirement === 'upper-body'
      ? h * 0.72
      : requirement === 'hips-up'
        ? h * 0.88
        : h * 0.92
  const bodyW = w * (requirement === 'side-floor' ? 0.42 : 0.28)
  const headR = Math.min(w, h) * 0.055

  // Head
  ctx.beginPath()
  ctx.arc(cx, top + headR, headR, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  // Torso + legs as rounded capsule
  const torsoTop = top + headR * 2.1
  const left = cx - bodyW / 2
  const right = cx + bodyW / 2
  ctx.beginPath()
  ctx.moveTo(left, torsoTop)
  ctx.lineTo(left, bottom - 12)
  ctx.quadraticCurveTo(left, bottom, cx, bottom)
  ctx.quadraticCurveTo(right, bottom, right, bottom - 12)
  ctx.lineTo(right, torsoTop)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  if (requirement === 'side-floor') {
    ctx.setLineDash([])
    ctx.font = `600 ${Math.round(h * 0.035)}px system-ui,sans-serif`
    ctx.fillStyle = 'rgba(255,140,90,0.9)'
    ctx.textAlign = 'center'
    ctx.fillText('Turn sideways', cx, h * 0.06)
  }

  ctx.restore()
}
