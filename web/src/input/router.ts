/**
 * InputRouter — keyboard + Gamepad API + optional hand-hover dwell.
 * Pure-ish: callers feed hand points; gamepad is polled via tick().
 */

export type InputAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'select'
  | 'back'
  | 'fullscreen'
  | 'mute'

export type InputHandler = (action: InputAction, source: 'keyboard' | 'gamepad' | 'hand') => void

const KEY_MAP: Record<string, InputAction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  d: 'right',
  D: 'right',
  w: 'up',
  W: 'up',
  s: 'down',
  S: 'down',
  Enter: 'select',
  ' ': 'select',
  Space: 'select',
  Escape: 'back',
  Backspace: 'back',
  f: 'fullscreen',
  F: 'fullscreen',
  m: 'mute',
  M: 'mute',
}

/** Standard gamepad: D-pad 12–15, A=0, B=1, Start=9 */
const PAD_BUTTON: Record<number, InputAction> = {
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
  0: 'select',
  1: 'back',
  9: 'select',
}

const AXIS_DEADZONE = 0.55
const PAD_REPEAT_MS = 220
const HAND_DWELL_MS = 1200

export interface HandTarget {
  id: string
  /** Axis-aligned box in the same space as hand points (0..1 or px — caller consistent). */
  x: number
  y: number
  w: number
  h: number
}

export interface InputRouter {
  start: () => void
  stop: () => void
  /** Call from rAF with optional hand tip positions (normalized 0..1). */
  tick: (nowMs: number, hands?: ReadonlyArray<{ x: number; y: number }>) => void
  setHandTargets: (targets: HandTarget[]) => void
  /** 0..1 progress toward selecting the hovered target, or null. */
  getHoverProgress: () => { id: string; progress: number } | null
  destroy: () => void
}

export function createInputRouter(onAction: InputHandler): InputRouter {
  let running = false
  let targets: HandTarget[] = []
  let hoverId: string | null = null
  let hoverStart: number | null = null
  let lastNow = 0
  let lastPadFire = 0
  /** pad.index → buttonIndex → pressed */
  const prevButtons = new Map<number, Map<number, boolean>>()

  const onKeyDown = (e: KeyboardEvent) => {
    if (!running) return
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    const action = KEY_MAP[e.key] ?? KEY_MAP[e.code]
    if (!action) return
    // Space/Enter on home should not scroll.
    if (action === 'select' || action === 'left' || action === 'right' || action === 'up' || action === 'down') {
      e.preventDefault()
    }
    onAction(action, 'keyboard')
  }

  const start = () => {
    if (running) return
    running = true
    window.addEventListener('keydown', onKeyDown)
  }

  const stop = () => {
    running = false
    window.removeEventListener('keydown', onKeyDown)
  }

  const setHandTargets = (next: HandTarget[]) => {
    targets = next
  }

  const hitTarget = (x: number, y: number): HandTarget | null => {
    for (const t of targets) {
      if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) return t
    }
    return null
  }

  const tickGamepad = (nowMs: number) => {
    const pads = navigator.getGamepads?.() ?? []
    for (const pad of pads) {
      if (!pad) continue
      let padPrev = prevButtons.get(pad.index)
      if (!padPrev) {
        padPrev = new Map()
        prevButtons.set(pad.index, padPrev)
      }
      for (const [idx, action] of Object.entries(PAD_BUTTON)) {
        const i = Number(idx)
        const pressed = !!pad.buttons[i]?.pressed
        const was = padPrev.get(i) ?? false
        if (pressed && !was) {
          onAction(action, 'gamepad')
          lastPadFire = nowMs
        }
        padPrev.set(i, pressed)
      }
      const ax = pad.axes[0] ?? 0
      const ay = pad.axes[1] ?? 0
      if (nowMs - lastPadFire >= PAD_REPEAT_MS) {
        if (ax <= -AXIS_DEADZONE) {
          onAction('left', 'gamepad')
          lastPadFire = nowMs
        } else if (ax >= AXIS_DEADZONE) {
          onAction('right', 'gamepad')
          lastPadFire = nowMs
        } else if (ay <= -AXIS_DEADZONE) {
          onAction('up', 'gamepad')
          lastPadFire = nowMs
        } else if (ay >= AXIS_DEADZONE) {
          onAction('down', 'gamepad')
          lastPadFire = nowMs
        }
      }
    }
  }

  const tickHands = (nowMs: number, hands: ReadonlyArray<{ x: number; y: number }>) => {
    let hit: HandTarget | null = null
    for (const h of hands) {
      hit = hitTarget(h.x, h.y)
      if (hit) break
    }
    if (!hit) {
      hoverId = null
      hoverStart = null
      return
    }
    if (hoverId !== hit.id || hoverStart == null) {
      hoverId = hit.id
      hoverStart = nowMs
      return
    }
    if (nowMs - hoverStart >= HAND_DWELL_MS) {
      onAction('select', 'hand')
      hoverStart = nowMs + 10_000 // refractory until leave
    }
  }

  const tick = (nowMs: number, hands?: ReadonlyArray<{ x: number; y: number }>) => {
    if (!running) return
    lastNow = nowMs
    tickGamepad(nowMs)
    if (hands === undefined) return
    if (hands.length === 0) {
      hoverId = null
      hoverStart = null
      return
    }
    tickHands(nowMs, hands)
  }

  const getHoverProgress = () => {
    if (!hoverId || hoverStart == null) return null
    const elapsed = lastNow - hoverStart
    if (elapsed < 0) return null
    return { id: hoverId, progress: Math.min(1, elapsed / HAND_DWELL_MS) }
  }

  return {
    start,
    stop,
    tick,
    setHandTargets,
    getHoverProgress,
    destroy: () => {
      stop()
      targets = []
    },
  }
}

export const HAND_DWELL_MS_EXPORT = HAND_DWELL_MS
