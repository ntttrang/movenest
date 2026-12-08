import type { ActivityKey } from '@movenest/shared'
import { drawKip, drawLantern, drawPia, KIP_COLOR, PIA_COLOR } from './cast'

export interface CardArtSpec {
  key: ActivityKey
  accent: string
  /** Draw into a canvas sized to the card face. */
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
}

function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number, a: string, b: string) {
  // Prefer gradients; fall back to flat fills in test DOM environments.
  try {
    const g = ctx.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, a)
    g.addColorStop(1, b)
    ctx.fillStyle = g
  } catch {
    ctx.fillStyle = a
  }
  ctx.fillRect(0, 0, w, h)
  try {
    const vg = ctx.createRadialGradient(w * 0.5, h * 0.4, 0, w * 0.5, h * 0.5, w * 0.7)
    vg.addColorStop(0, 'rgba(15,18,32,0)')
    vg.addColorStop(1, 'rgba(15,18,32,0.35)')
    ctx.fillStyle = vg
    ctx.fillRect(0, 0, w, h)
  } catch {
    /* ignore */
  }
}

function paintDefault(ctx: CanvasRenderingContext2D, w: number, h: number, accent: string) {
  backdrop(ctx, w, h, '#1a2040', '#12162a')
  drawKip(ctx, w * 0.35, h * 0.48, Math.min(w, h) * 0.18)
  drawPia(ctx, w * 0.65, h * 0.52, Math.min(w, h) * 0.17)
  drawLantern(ctx, w * 0.82, h * 0.22, Math.min(w, h) * 0.18)
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.5
  ctx.lineWidth = 2
  ctx.strokeRect(8, 8, w - 16, h - 16)
  ctx.globalAlpha = 1
}

const SPECS: Partial<Record<ActivityKey, CardArtSpec>> = {
  'game:touch-targets': {
    key: 'game:touch-targets',
    accent: KIP_COLOR,
    paint: (ctx, w, h) => {
      backdrop(ctx, w, h, '#152238', '#0f1a2e')
      drawKip(ctx, w * 0.5, h * 0.55, Math.min(w, h) * 0.2)
      ctx.fillStyle = PIA_COLOR
      for (const [x, y, r] of [
        [0.22, 0.28, 0.04],
        [0.78, 0.32, 0.05],
        [0.35, 0.22, 0.035],
        [0.62, 0.2, 0.045],
      ] as const) {
        ctx.beginPath()
        ctx.arc(w * x, h * y, Math.min(w, h) * r, 0, Math.PI * 2)
        ctx.fill()
      }
    },
  },
  'game:duck-jump': {
    key: 'game:duck-jump',
    accent: PIA_COLOR,
    paint: (ctx, w, h) => {
      backdrop(ctx, w, h, '#241828', '#14101e')
      drawPia(ctx, w * 0.5, h * 0.55, Math.min(w, h) * 0.2)
      ctx.strokeStyle = KIP_COLOR
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(w * 0.15, h * 0.35)
      ctx.lineTo(w * 0.85, h * 0.35)
      ctx.stroke()
      ctx.strokeStyle = PIA_COLOR
      ctx.beginPath()
      ctx.moveTo(w * 0.2, h * 0.72)
      ctx.lineTo(w * 0.8, h * 0.72)
      ctx.stroke()
    },
  },
  'exercise:squat': {
    key: 'exercise:squat',
    accent: KIP_COLOR,
    paint: (ctx, w, h) => {
      backdrop(ctx, w, h, '#182430', '#101820')
      drawKip(ctx, w * 0.5, h * 0.42, Math.min(w, h) * 0.16)
      ctx.strokeStyle = KIP_COLOR
      ctx.setLineDash([6, 6])
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(w * 0.15, h * 0.7)
      ctx.lineTo(w * 0.85, h * 0.7)
      ctx.stroke()
      ctx.setLineDash([])
    },
  },
  'pose:tree': {
    key: 'pose:tree',
    accent: KIP_COLOR,
    paint: (ctx, w, h) => {
      backdrop(ctx, w, h, '#14241e', '#0e1814')
      drawKip(ctx, w * 0.5, h * 0.5, Math.min(w, h) * 0.18)
      ctx.strokeStyle = '#6ddea0'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, 0, Math.PI * 2)
      ctx.stroke()
    },
  },
  'party:nest-party': {
    key: 'party:nest-party',
    accent: PIA_COLOR,
    paint: (ctx, w, h) => {
      backdrop(ctx, w, h, '#2a1c28', '#181018')
      drawKip(ctx, w * 0.35, h * 0.5, Math.min(w, h) * 0.15)
      drawPia(ctx, w * 0.65, h * 0.52, Math.min(w, h) * 0.15)
      drawLantern(ctx, w * 0.5, h * 0.22, Math.min(w, h) * 0.2)
    },
  },
}

export function getCardArt(key: ActivityKey): CardArtSpec {
  const found = SPECS[key]
  if (found) return found
  return {
    key,
    accent: KIP_COLOR,
    paint: (ctx, w, h) => paintDefault(ctx, w, h, KIP_COLOR),
  }
}

/** Paint art into an offscreen canvas and return a data URL (for <img>). */
export function cardArtDataUrl(key: ActivityKey, w = 320, h = 200): string {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  getCardArt(key).paint(ctx, w, h)
  return canvas.toDataURL('image/png')
}
