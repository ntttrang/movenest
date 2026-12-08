import { describe, expect, it, vi } from 'vitest'
import { createInputRouter, type InputAction } from '../router'

describe('InputRouter', () => {
  it('maps arrow keys and Enter to actions', () => {
    const seen: InputAction[] = []
    const router = createInputRouter((a) => seen.push(a))
    router.start()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(seen).toEqual(['right', 'select', 'back'])
    router.destroy()
  })

  it('ignores keys while typing in inputs', () => {
    const seen: InputAction[] = []
    const router = createInputRouter((a) => seen.push(a))
    router.start()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(seen).toEqual([])
    input.remove()
    router.destroy()
  })

  it('selects a hand target after dwell', () => {
    vi.useFakeTimers()
    const seen: Array<{ a: InputAction; s: string }> = []
    const router = createInputRouter((a, s) => seen.push({ a, s }))
    router.start()
    router.setHandTargets([{ id: 'card-1', x: 0.1, y: 0.1, w: 0.2, h: 0.3 }])
    const t0 = 1_000
    router.tick(t0, [{ x: 0.15, y: 0.2 }])
    expect(router.getHoverProgress()?.id).toBe('card-1')
    expect(router.getHoverProgress()?.progress ?? 0).toBeLessThan(0.1)
    router.tick(t0 + 600, [{ x: 0.15, y: 0.2 }])
    expect(seen.filter((x) => x.a === 'select')).toHaveLength(0)
    router.tick(t0 + 1_250, [{ x: 0.15, y: 0.2 }])
    expect(seen.some((x) => x.a === 'select' && x.s === 'hand')).toBe(true)
    router.destroy()
    vi.useRealTimers()
  })

  it('clears hover when the hand leaves', () => {
    const router = createInputRouter(() => {})
    router.start()
    router.setHandTargets([{ id: 'a', x: 0, y: 0, w: 0.5, h: 0.5 }])
    router.tick(0, [{ x: 0.1, y: 0.1 }])
    expect(router.getHoverProgress()?.id).toBe('a')
    router.tick(100, [{ x: 0.9, y: 0.9 }])
    expect(router.getHoverProgress()).toBeNull()
    router.destroy()
  })

  it('clears hover when hands array is empty', () => {
    const router = createInputRouter(() => {})
    router.start()
    router.setHandTargets([{ id: 'a', x: 0, y: 0, w: 0.5, h: 0.5 }])
    router.tick(0, [{ x: 0.1, y: 0.1 }])
    expect(router.getHoverProgress()?.id).toBe('a')
    router.tick(50, [])
    expect(router.getHoverProgress()).toBeNull()
    router.destroy()
  })
})
