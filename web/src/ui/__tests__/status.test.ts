import { describe, expect, it } from 'vitest'
import { renderStatus } from '../render'

describe('renderStatus', () => {
  it('shows the Loading demo pose detail instead of camera-permission copy', () => {
    const el = document.createElement('p')
    renderStatus(el, 'requesting', 'Loading demo pose…')
    expect(el.textContent).toBe('Loading demo pose…')
    expect(el.dataset.state).toBe('requesting')
    expect(el.hidden).toBe(false)
  })

  it('falls back to camera-permission copy when requesting has no detail', () => {
    const el = document.createElement('p')
    renderStatus(el, 'requesting')
    expect(el.textContent).toBe('Waiting for camera permission…')
  })
})
