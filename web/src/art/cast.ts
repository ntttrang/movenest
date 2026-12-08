/**
 * Procedural cast art — Kip (round teal nestmate) and Pia (rounded-triangle orange).
 * Path data only; no rasters (Decision 3).
 */

export const KIP_COLOR = '#3dd6c6'
export const PIA_COLOR = '#ff8c5a'

/** Draw Kip: soft circle blob with eyes. */
export function drawKip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save()
  ctx.fillStyle = KIP_COLOR
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  // Cheeks
  ctx.globalAlpha = 0.35
  ctx.beginPath()
  ctx.ellipse(cx - r * 0.45, cy + r * 0.15, r * 0.22, r * 0.14, 0, 0, Math.PI * 2)
  ctx.ellipse(cx + r * 0.45, cy + r * 0.15, r * 0.22, r * 0.14, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  // Eyes
  ctx.fillStyle = '#0f1220'
  ctx.beginPath()
  ctx.arc(cx - r * 0.28, cy - r * 0.12, r * 0.12, 0, Math.PI * 2)
  ctx.arc(cx + r * 0.28, cy - r * 0.12, r * 0.12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(cx - r * 0.24, cy - r * 0.16, r * 0.045, 0, Math.PI * 2)
  ctx.arc(cx + r * 0.32, cy - r * 0.16, r * 0.045, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Draw Pia: rounded triangle blob. */
export function drawPia(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save()
  ctx.fillStyle = PIA_COLOR
  ctx.beginPath()
  const top = { x: cx, y: cy - r * 1.05 }
  const bl = { x: cx - r * 0.95, y: cy + r * 0.85 }
  const br = { x: cx + r * 0.95, y: cy + r * 0.85 }
  ctx.moveTo(top.x, top.y)
  ctx.quadraticCurveTo(cx - r * 1.1, cy, bl.x, bl.y)
  ctx.quadraticCurveTo(cx, cy + r * 1.15, br.x, br.y)
  ctx.quadraticCurveTo(cx + r * 1.1, cy, top.x, top.y)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#0f1220'
  ctx.beginPath()
  ctx.arc(cx - r * 0.28, cy - r * 0.05, r * 0.11, 0, Math.PI * 2)
  ctx.arc(cx + r * 0.28, cy - r * 0.05, r * 0.11, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(cx - r * 0.24, cy - r * 0.09, r * 0.04, 0, Math.PI * 2)
  ctx.arc(cx + r * 0.32, cy - r * 0.09, r * 0.04, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Tiny lantern accent for Mid-Autumn flavor (Decision 1). */
export function drawLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
): void {
  ctx.save()
  ctx.fillStyle = '#ffd27a'
  ctx.strokeStyle = '#ff8c5a'
  ctx.lineWidth = Math.max(1, s * 0.08)
  ctx.beginPath()
  ctx.roundRect(x - s * 0.35, y - s * 0.45, s * 0.7, s * 0.75, s * 0.12)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x, y - s * 0.45)
  ctx.lineTo(x, y - s * 0.7)
  ctx.stroke()
  ctx.restore()
}
