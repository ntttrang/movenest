/**
 * Canvas helpers for a CSS-mirrored stage (`transform: scaleX(-1)` on the overlay).
 * Geometry stays in mirrored space; text/icons that must read L→R use `withUnmirrored`.
 */

export function withUnmirrored(
  ctx: CanvasRenderingContext2D,
  width: number,
  fn: () => void,
): void {
  ctx.save()
  ctx.translate(width, 0)
  ctx.scale(-1, 1)
  fn()
  ctx.restore()
}

export function fillUnmirroredText(
  ctx: CanvasRenderingContext2D,
  width: number,
  text: string,
  x: number,
  y: number,
  opts?: { align?: CanvasTextAlign; baseline?: CanvasTextBaseline; maxWidth?: number },
): void {
  withUnmirrored(ctx, width, () => {
    ctx.textAlign = opts?.align ?? 'center'
    ctx.textBaseline = opts?.baseline ?? 'middle'
    const drawX = width - x
    if (opts?.maxWidth !== undefined) {
      ctx.fillText(text, drawX, y, opts.maxWidth)
    } else {
      ctx.fillText(text, drawX, y)
    }
  })
}

/** Horizontal rule line across the stage (e.g. squat depth / duck bar). */
export function drawRuleLine(
  ctx: CanvasRenderingContext2D,
  y: number,
  width: number,
  color: string,
  opts?: { dash?: number[]; lineWidth?: number; alpha?: number },
): void {
  ctx.save()
  ctx.globalAlpha = opts?.alpha ?? 0.85
  ctx.strokeStyle = color
  ctx.lineWidth = opts?.lineWidth ?? 3
  if (opts?.dash) ctx.setLineDash(opts.dash)
  ctx.beginPath()
  ctx.moveTo(0, y)
  ctx.lineTo(width, y)
  ctx.stroke()
  ctx.restore()
}

/** Vertical gauge from bottom (0) to top (1) at normalized x. */
export function drawProgressGauge(
  ctx: CanvasRenderingContext2D,
  xNorm: number,
  fill01: number,
  width: number,
  height: number,
  color: string,
): void {
  const x = xNorm * width
  const barW = Math.max(10, width * 0.018)
  const barH = height * 0.35
  const top = height * 0.55
  ctx.save()
  ctx.fillStyle = 'rgba(255,255,255,0.15)'
  ctx.fillRect(x - barW / 2, top, barW, barH)
  const filled = Math.min(1, Math.max(0, fill01)) * barH
  ctx.fillStyle = color
  ctx.fillRect(x - barW / 2, top + barH - filled, barW, filled)
  ctx.restore()
}

export function drawFramingBanner(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  message: string,
): void {
  ctx.save()
  ctx.fillStyle = 'rgba(8, 10, 24, 0.72)'
  const h = Math.max(48, height * 0.1)
  ctx.fillRect(0, height * 0.08, width, h)
  ctx.fillStyle = '#ffd28a'
  ctx.font = `700 ${Math.round(height * 0.045)}px Nunito, system-ui, sans-serif`
  fillUnmirroredText(ctx, width, message, width / 2, height * 0.08 + h / 2)
  ctx.restore()
}

export function drawHoldRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  progress01: number,
  color: string,
): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(
    cx,
    cy,
    radius,
    -Math.PI / 2,
    -Math.PI / 2 + Math.min(1, Math.max(0, progress01)) * Math.PI * 2,
  )
  ctx.stroke()
  ctx.restore()
}

/** Joint / segment color for yoga part-by-part feedback. */
export function accuracyColor(accuracy: number | null): string {
  if (accuracy === null) return 'rgba(255,255,255,0.35)'
  if (accuracy >= 0.8) return '#3dd6c6'
  if (accuracy >= 0.55) return '#ffd28a'
  return '#ff6b7a'
}

export function drawCountdownOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string,
): void {
  ctx.save()
  ctx.fillStyle = 'rgba(8, 10, 24, 0.55)'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#eef0ff'
  ctx.font = `900 ${Math.round(height * 0.22)}px Nunito, system-ui, sans-serif`
  fillUnmirroredText(ctx, width, label, width / 2, height / 2)
  ctx.restore()
}
