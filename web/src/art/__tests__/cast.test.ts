import { describe, expect, it, vi } from 'vitest'
import { drawKip, drawPia, drawLantern } from '../cast'
import { getCardArt } from '../cards'

function mockCtx(): CanvasRenderingContext2D {
  const calls: string[] = []
  return {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    beginPath: () => calls.push('beginPath'),
    arc: () => calls.push('arc'),
    ellipse: () => calls.push('ellipse'),
    fill: () => calls.push('fill'),
    stroke: () => calls.push('stroke'),
    moveTo: () => calls.push('moveTo'),
    lineTo: () => calls.push('lineTo'),
    quadraticCurveTo: () => calls.push('quadraticCurveTo'),
    closePath: () => calls.push('closePath'),
    fillRect: () => calls.push('fillRect'),
    strokeRect: () => calls.push('strokeRect'),
    roundRect: () => calls.push('roundRect'),
    createLinearGradient: () => ({
      addColorStop: vi.fn(),
    }),
    createRadialGradient: () => ({
      addColorStop: vi.fn(),
    }),
    set fillStyle(_v: string) {
      calls.push('fillStyle')
    },
    set strokeStyle(_v: string) {
      calls.push('strokeStyle')
    },
    set lineWidth(_v: number) {
      calls.push('lineWidth')
    },
    set globalAlpha(_v: number) {
      calls.push('globalAlpha')
    },
    setLineDash: () => calls.push('setLineDash'),
    _calls: calls,
  } as unknown as CanvasRenderingContext2D & { _calls: string[] }
}

describe('procedural cast art', () => {
  it('draws Kip/Pia/lantern without throwing', () => {
    const ctx = mockCtx()
    expect(() => drawKip(ctx, 60, 60, 40)).not.toThrow()
    expect(() => drawPia(ctx, 60, 60, 40)).not.toThrow()
    expect(() => drawLantern(ctx, 60, 40, 30)).not.toThrow()
  })

  it('paints known and fallback card art', () => {
    const ctx = mockCtx() as CanvasRenderingContext2D & { _calls: string[] }
    getCardArt('game:touch-targets').paint(ctx, 160, 100)
    getCardArt('exercise:high-knees').paint(ctx, 160, 100)
    expect(ctx._calls.includes('fillRect')).toBe(true)
  })
})
