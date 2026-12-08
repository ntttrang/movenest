import { describe, expect, it } from 'vitest'
import { nineSliceRects } from '../hud'

describe('nine-slice math', () => {
  it('splits a panel into nine destination rects', () => {
    const rects = nineSliceRects(
      { w: 100, h: 60 },
      { x: 10, y: 20, w: 200, h: 80 },
      { left: 10, right: 10, top: 8, bottom: 8 },
    )
    expect(rects).toHaveLength(9)
    // Corners keep slice size
    expect(rects[0]).toMatchObject({ dx: 10, dy: 20, dw: 10, dh: 8, sx: 0, sy: 0 })
    expect(rects[2]).toMatchObject({ dw: 10, dh: 8 })
    // Center stretches
    const center = rects[4]
    expect(center.dw).toBe(180)
    expect(center.dh).toBe(64)
    expect(center.sw).toBe(80)
    expect(center.sh).toBe(44)
  })
})
