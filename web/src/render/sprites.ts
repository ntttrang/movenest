import type { SpriteOpts } from '../engine/activity'
import type { Vec2 } from '../engine/types'

/**
 * Original procedural cast and props. Circles and blobs only — no imported art.
 * Kip is a round teal nestmate, Pia a rounded triangle, Tock a wind-up robot,
 * Chef Bao a steamed-bun chef.
 */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  id: string,
  at: Vec2,
  o: SpriteOpts = {},
): void {
  const scale = o.scale ?? 1
  const s = 18 * scale
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.rotate(o.rot ?? 0)
  ctx.globalAlpha = o.alpha ?? 1
  switch (id) {
    case 'kip':
      blob(ctx, s, '#3dd6c6', 'round')
      break
    case 'pia':
      blob(ctx, s, '#ff8c5a', 'triangle')
      break
    case 'tock':
      robot(ctx, s, false)
      break
    case 'tock-back':
      robot(ctx, s, true)
      break
    case 'bao':
      bao(ctx, s)
      break
    case 'dumpling':
      bun(ctx, s * 0.7, '#f4e1c1')
      break
    case 'chili':
      chili(ctx, s * 0.7)
      break
    case 'jelly':
      blob(ctx, s * 0.8, '#7ad7ff', 'round')
      break
    case 'helmet':
      helmet(ctx, s)
      break
    case 'basket':
      basket(ctx, s)
      break
    case 'lantern':
      lantern(ctx, s)
      break
    case 'pancake':
      bun(ctx, s * 0.9, '#e8b15a')
      break
    case 'boat':
      boat(ctx, s)
      break
    case 'flower':
      blob(ctx, s * 0.55, '#ff8fb8', 'round')
      break
    case 'ufo':
      ufo(ctx, s)
      break
    case 'comet':
      blob(ctx, s * 0.6, '#d7e4ff', 'round')
      break
    default:
      blob(ctx, s * 0.5, '#eef0ff', 'round')
  }
  ctx.restore()
}

function blob(
  ctx: CanvasRenderingContext2D,
  s: number,
  color: string,
  shape: 'round' | 'triangle',
): void {
  ctx.fillStyle = color
  ctx.beginPath()
  if (shape === 'round') {
    ctx.arc(0, 0, s, 0, Math.PI * 2)
  } else {
    ctx.moveTo(0, -s)
    ctx.lineTo(s, s * 0.8)
    ctx.quadraticCurveTo(0, s * 0.4, -s, s * 0.8)
    ctx.closePath()
  }
  ctx.fill()
  ctx.fillStyle = '#1b1f33'
  ctx.beginPath()
  ctx.arc(-s * 0.28, -s * 0.1, s * 0.12, 0, Math.PI * 2)
  ctx.arc(s * 0.28, -s * 0.1, s * 0.12, 0, Math.PI * 2)
  ctx.fill()
}

function robot(ctx: CanvasRenderingContext2D, s: number, back: boolean): void {
  ctx.fillStyle = '#c9d2e6'
  ctx.fillRect(-s * 0.7, -s * 0.4, s * 1.4, s * 1.1)
  ctx.fillStyle = back ? '#8ea0c0' : '#3dd6c6'
  ctx.beginPath()
  ctx.arc(0, -s * 0.85, s * 0.45, 0, Math.PI * 2)
  ctx.fill()
  if (!back) {
    ctx.fillStyle = '#1b1f33'
    ctx.fillRect(-s * 0.22, -s * 0.95, s * 0.14, s * 0.14)
    ctx.fillRect(s * 0.08, -s * 0.95, s * 0.14, s * 0.14)
  }
}

function bao(ctx: CanvasRenderingContext2D, s: number): void {
  bun(ctx, s, '#fff6ea')
  ctx.fillStyle = '#ff8c5a'
  ctx.fillRect(-s * 0.7, s * 0.15, s * 1.4, s * 0.28)
}

function bun(ctx: CanvasRenderingContext2D, s: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(0, 0, s, s * 0.72, 0, 0, Math.PI * 2)
  ctx.fill()
}

function chili(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.strokeStyle = '#d34545'
  ctx.lineWidth = s * 0.45
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-s * 0.2, -s)
  ctx.quadraticCurveTo(s, 0, 0, s)
  ctx.stroke()
  ctx.strokeStyle = '#3dd6c6'
  ctx.lineWidth = s * 0.15
  ctx.beginPath()
  ctx.moveTo(-s * 0.2, -s)
  ctx.lineTo(-s * 0.5, -s * 1.2)
  ctx.stroke()
}

function helmet(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.strokeStyle = '#d7e4ff'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, s, Math.PI, 0)
  ctx.stroke()
  ctx.fillStyle = 'rgba(122, 215, 255, 0.25)'
  ctx.beginPath()
  ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2)
  ctx.fill()
}

function basket(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.strokeStyle = '#e8b15a'
  ctx.lineWidth = 3
  ctx.strokeRect(-s, -s * 0.35, s * 2, s * 0.7)
  ctx.beginPath()
  ctx.moveTo(-s, -s * 0.35)
  ctx.lineTo(0, -s)
  ctx.lineTo(s, -s * 0.35)
  ctx.stroke()
}

function lantern(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.fillStyle = '#ffb25a'
  ctx.beginPath()
  ctx.ellipse(0, 0, s * 0.7, s, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff3d0'
  ctx.fillRect(-2, -s * 1.15, 4, s * 0.25)
}

function boat(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.fillStyle = '#3dd6c6'
  ctx.beginPath()
  ctx.moveTo(-s, 0)
  ctx.quadraticCurveTo(0, s, s, 0)
  ctx.lineTo(-s, 0)
  ctx.fill()
  ctx.fillStyle = '#ff8c5a'
  ctx.fillRect(-4, -s, 8, s)
}

function ufo(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.fillStyle = '#9b8cff'
  ctx.beginPath()
  ctx.ellipse(0, 0, s, s * 0.35, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#d7e4ff'
  ctx.beginPath()
  ctx.arc(0, -s * 0.2, s * 0.35, Math.PI, 0)
  ctx.fill()
}
