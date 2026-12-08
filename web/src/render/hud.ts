import type { RendererLike } from '../engine/activity'
import type { Atlas } from '../assets/atlas'
import type { Vec2 } from '../engine/types'

export interface NineSlice {
  x: number
  y: number
  w: number
  h: number
  left: number
  right: number
  top: number
  bottom: number
}

/** Compute nine-slice destination rects for a panel of size dw×dh. */
export function nineSliceRects(
  src: { w: number; h: number },
  dest: { x: number; y: number; w: number; h: number },
  slice: { left: number; right: number; top: number; bottom: number },
): Array<{ sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }> {
  const { left, right, top, bottom } = slice
  const midSw = Math.max(1, src.w - left - right)
  const midSh = Math.max(1, src.h - top - bottom)
  const midDw = Math.max(0, dest.w - left - right)
  const midDh = Math.max(0, dest.h - top - bottom)
  const xs = [
    { s: 0, d: dest.x, w: left },
    { s: left, d: dest.x + left, w: midDw, sw: midSw },
    { s: src.w - right, d: dest.x + left + midDw, w: right },
  ]
  const ys = [
    { s: 0, d: dest.y, h: top },
    { s: top, d: dest.y + top, h: midDh, sh: midSh },
    { s: src.h - bottom, d: dest.y + top + midDh, h: bottom },
  ]
  const out: Array<{
    sx: number
    sy: number
    sw: number
    sh: number
    dx: number
    dy: number
    dw: number
    dh: number
  }> = []
  for (const row of ys) {
    for (const col of xs) {
      out.push({
        sx: col.s,
        sy: row.s,
        sw: col.sw ?? col.w,
        sh: row.sh ?? row.h,
        dx: col.d,
        dy: row.d,
        dw: col.w,
        dh: row.h,
      })
    }
  }
  return out
}

function drawNineSlice(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  dest: { x: number; y: number; w: number; h: number },
  slice = { left: 16, right: 16, top: 16, bottom: 16 },
): void {
  const sw = (image as ImageBitmap).width || 64
  const sh = (image as ImageBitmap).height || 64
  const rects = nineSliceRects({ w: sw, h: sh }, dest, slice)
  for (const r of rects) {
    if (r.dw <= 0 || r.dh <= 0 || r.sw <= 0 || r.sh <= 0) continue
    ctx.drawImage(image, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh)
  }
}

export function drawScorePill(
  r: RendererLike,
  ui: Atlas | null,
  at: Vec2,
  text: string,
  opts?: { color?: string; fontFamily?: string; width?: number },
): void {
  const p = r.px(at)
  const w = Math.min(opts?.width ?? 220, Math.max(120, r.w - 16))
  const h = 64
  const cx = Math.max(w / 2 + 4, Math.min(r.w - w / 2 - 4, p.x))
  const cy = Math.max(h / 2 + 4, Math.min(r.h - h / 2 - 4, p.y))
  const ctx = r.ctx
  ctx.save()
  if (ui?.has('panel')) {
    drawNineSlice(ctx, ui.bitmap('panel'), { x: cx - w / 2, y: cy - h / 2, w, h })
  } else {
    ctx.fillStyle = 'rgba(42, 27, 61, 0.85)'
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h)
  }
  ctx.font = `28px ${opts?.fontFamily ?? 'system-ui'}, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 4
  ctx.strokeStyle = '#2a1b3d'
  ctx.strokeText(text, cx, cy - 2)
  ctx.fillStyle = opts?.color ?? '#ffffff'
  ctx.fillText(text, cx, cy - 2)
  ctx.restore()
}

export function drawTimerBadge(
  r: RendererLike,
  ui: Atlas | null,
  at: Vec2,
  seconds: number,
  opts?: { warn?: boolean; fontFamily?: string },
): void {
  const p = r.px(at)
  const size = 70
  const ctx = r.ctx
  ctx.save()
  if (ui?.has('timer')) {
    ctx.drawImage(ui.bitmap('timer'), p.x - size / 2, p.y - size / 2, size, size)
  } else {
    ctx.fillStyle = opts?.warn ? '#e5484d' : '#3b6fd6'
    ctx.beginPath()
    ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.font = `24px ${opts?.fontFamily ?? 'system-ui'}, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffffff'
  ctx.fillText(String(seconds), p.x, p.y)
  ctx.restore()
}

export function drawComboStar(
  r: RendererLike,
  ui: Atlas | null,
  at: Vec2,
  combo: number,
  opts?: { fontFamily?: string },
): void {
  if (combo < 2) return
  const p = r.px(at)
  const ctx = r.ctx
  ctx.save()
  if (ui?.has('star')) {
    ctx.drawImage(ui.bitmap('star'), p.x - 18, p.y - 18, 36, 36)
  }
  ctx.font = `20px ${opts?.fontFamily ?? 'system-ui'}, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffe08a'
  ctx.fillText(`COMBO ${combo}`, p.x + 22, p.y)
  ctx.restore()
}

export function drawProgressBar(
  r: RendererLike,
  ui: Atlas | null,
  at: Vec2,
  progress01: number,
  opts?: { width?: number; height?: number },
): void {
  const p = r.px(at)
  const w = opts?.width ?? 200
  const h = opts?.height ?? 18
  const ctx = r.ctx
  const t = Math.max(0, Math.min(1, progress01))
  ctx.save()
  if (ui?.has('progress')) {
    ctx.globalAlpha = 0.35
    ctx.drawImage(ui.bitmap('progress'), p.x - w / 2, p.y - h / 2, w, h)
    ctx.globalAlpha = 1
    ctx.save()
    ctx.beginPath()
    ctx.rect(p.x - w / 2, p.y - h / 2, w * t, h)
    ctx.clip()
    ctx.drawImage(ui.bitmap('progress'), p.x - w / 2, p.y - h / 2, w, h)
    ctx.restore()
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.2)'
    ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h)
    ctx.fillStyle = '#ffc857'
    ctx.fillRect(p.x - w / 2, p.y - h / 2, w * t, h)
  }
  ctx.restore()
}
