import type {
  OutlineSeg,
  RendererLike,
  SpriteOpts,
  StrokeOpts,
  TextOpts,
} from '../engine/activity'
import type { Vec2 } from '../engine/types'
import { drawSprite } from './sprites'

/**
 * Canvas renderer. Positions passed to px() are iso screen units
 * (x already multiplied by aspect). Normalized landmark space converts with toIso().
 */
export function toIso(p: Vec2, aspect: number): Vec2 {
  return { x: p.x * aspect, y: p.y }
}

export function createRenderer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): RendererLike {
  const aspect = w / Math.max(1, h)
  const api: RendererLike = {
    w,
    h,
    ctx,
    px(p) {
      return { x: (p.x / aspect) * w, y: p.y * h }
    },
    len(units) {
      return units * h
    },
    text(s, at, o) {
      const p = api.px(at)
      ctx.save()
      ctx.globalAlpha = 1
      ctx.fillStyle = o?.color ?? '#eef0ff'
      ctx.font = `${o?.size ?? 28}px system-ui, sans-serif`
      ctx.textAlign = o?.align ?? 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(s, p.x, p.y)
      ctx.restore()
    },
    line(a, b, o) {
      const pa = api.px(a)
      const pb = api.px(b)
      ctx.save()
      ctx.strokeStyle = o?.color ?? '#eef0ff'
      ctx.lineWidth = o?.width ?? 3
      ctx.beginPath()
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
      ctx.stroke()
      ctx.restore()
    },
    ring(at, r, progress01, o) {
      const p = api.px(at)
      const rad = api.len(r)
      ctx.save()
      ctx.strokeStyle = o?.color ?? '#3dd6c6'
      ctx.lineWidth = o?.width ?? 6
      ctx.beginPath()
      ctx.arc(p.x, p.y, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp01(progress01))
      ctx.stroke()
      ctx.restore()
    },
    sprite(id, at, o) {
      drawSprite(ctx, id, api.px(at), o)
    },
    attach(id, body, anchor) {
      const aspectNow = w / Math.max(1, h)
      if (anchor === 'head') {
        const nose = body.joints[0]
        if (!nose) return
        drawSprite(ctx, id, api.px(toIso(nose, aspectNow)), { scale: Math.max(0.6, body.L * 4) })
        return
      }
      const lw = body.joints[15]
      const rw = body.joints[16]
      if (!lw || !rw) return
      const mid = toIso({ x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 }, aspectNow)
      drawSprite(ctx, id, api.px(mid), { scale: Math.max(0.7, body.L * 3.2) })
    },
    outline(segments) {
      for (const seg of segments) api.line(seg.a, seg.b, { color: seg.color, width: 8 })
    },
    burst(at, kind) {
      const p = api.px(at)
      ctx.save()
      ctx.fillStyle = kind === 'chili' ? '#ff6b7a' : '#f5d76e'
      ctx.globalAlpha = 0.85
      ctx.beginPath()
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    },
  }
  return api
}

function clamp01(n: number): number {
  if (n < 0) return 0
  if (n > 1) return 1
  return n
}

export type { TextOpts, StrokeOpts, SpriteOpts, OutlineSeg }
