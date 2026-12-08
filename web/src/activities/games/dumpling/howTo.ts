import type { RendererLike } from '../../../engine/activity'
import { toIso } from '../../../render/renderer'
import { peekDumplingArt } from './art'

/** Animated how-to-play card: Kip slides a basket under a dumpling and dodges a chili. */
export function drawHowToCard(r: RendererLike, tMs: number, aspect: number): void {
  const art = peekDumplingArt()
  const loop = ((tMs % 2800) + 2800) % 2800
  const u = loop / 2800

  // Dim card backdrop
  const ctx = r.ctx
  ctx.save()
  ctx.fillStyle = 'rgba(29, 24, 56, 0.72)'
  ctx.fillRect(r.w * 0.12, r.h * 0.12, r.w * 0.76, r.h * 0.62)
  ctx.strokeStyle = '#ffc857'
  ctx.lineWidth = 3
  ctx.strokeRect(r.w * 0.12, r.h * 0.12, r.w * 0.76, r.h * 0.62)
  ctx.restore()

  r.text('Dumpling Catch', toIso({ x: 0.5, y: 0.2 }, aspect), { size: 36, color: '#ffc857' })
  r.text('Hold your hands out like a tray. Catch dumplings, dodge chilies.', toIso({ x: 0.5, y: 0.3 }, aspect), {
    size: 16,
    color: '#d5dcf2',
  })

  const dumplingY = 0.35 + u * 0.35
  const chiliY = 0.38 + ((u + 0.35) % 1) * 0.35
  const basketX = 0.35 + Math.sin(u * Math.PI * 2) * 0.18
  const chiliX = 0.7

  if (art && r.image) {
    r.image(art.dumpling, toIso({ x: basketX, y: dumplingY }, aspect), { scale: 0.7 })
    r.image(art.chili, toIso({ x: chiliX, y: chiliY }, aspect), { scale: 0.65 })
    r.image(art['basket-idle'], toIso({ x: basketX, y: 0.68 }, aspect), { scale: 0.9 })
    r.image(art['bao-idle'], toIso({ x: 0.5, y: 0.42 }, aspect), { scale: 0.7 })
  } else {
    r.sprite('dumpling', toIso({ x: basketX, y: dumplingY }, aspect), { scale: 0.9 })
    r.sprite('chili', toIso({ x: chiliX, y: chiliY }, aspect), { scale: 0.9 })
    r.sprite('basket', toIso({ x: basketX, y: 0.68 }, aspect), { scale: 1 })
    r.sprite('bao', toIso({ x: 0.5, y: 0.42 }, aspect), { scale: 1.1 })
  }

  r.text('Space or raise hands to skip', toIso({ x: 0.5, y: 0.78 }, aspect), {
    size: 14,
    color: '#a3a9c9',
  })
}

export function practiceHint(opts: {
  handsVisible: boolean
  spanValid: boolean
  tooWide: boolean
}): string {
  if (!opts.handsVisible) return 'Show both hands'
  if (opts.tooWide || !opts.spanValid) return 'Bring your hands closer'
  return 'Great! Catch it!'
}
