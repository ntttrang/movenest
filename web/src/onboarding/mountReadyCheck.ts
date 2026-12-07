import type { ReadyCheckState, ReadyPhase } from './readyCheck'
import { PRIVACY_COPY } from './privacy'

export interface ReadyCheckMount {
  root: HTMLElement
  update: (state: ReadyCheckState) => void
  destroy: () => void
}

const PHASE_TITLE: Record<ReadyPhase, string> = {
  privacy: 'Before you move',
  framing: 'Find your frame',
  calibrating: 'Calibrating',
  'raise-hand': 'Ready?',
  lobby: 'Two-player lobby',
  done: 'Go!',
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string | boolean | undefined> = {},
  ...kids: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue
    if (k === 'className') node.className = String(v)
    else if (k === 'text') node.textContent = String(v)
    else if (v === true) node.setAttribute(k, '')
    else node.setAttribute(k, String(v))
  }
  for (const kid of kids) {
    node.append(typeof kid === 'string' ? document.createTextNode(kid) : kid)
  }
  return node
}

export function mountReadyCheck(
  host: HTMLElement,
  opts: { onAcceptPrivacy?: () => void } = {},
): ReadyCheckMount {
  const root = el('div', {
    className: 'ready-check',
    id: 'ready-check',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'ready-check-title',
  })
  host.appendChild(root)

  let lastSig = ''

  const paint = (state: ReadyCheckState) => {
    if (state.phase === 'done') {
      root.hidden = true
      lastSig = 'done'
      return
    }
    root.hidden = false
    const msg = state.message ?? state.messages[0] ?? ''
    const sig = `${state.phase}|${msg}|${state.framingOk}|${state.stillSinceMs ?? ''}|${state.slots.map((s) => s.name).join(',')}`
    // Avoid tearing down the privacy button (and other controls) every frame.
    if (sig === lastSig) return
    lastSig = sig

    root.replaceChildren()

    if (state.phase === 'privacy') {
      const btn = el('button', {
        type: 'button',
        className: 'btn primary',
        id: 'ready-privacy-ok',
        text: 'Got it',
      })
      btn.addEventListener('click', () => opts.onAcceptPrivacy?.())
      root.append(
        el(
          'div',
          { className: 'ready-card' },
          el('p', { className: 'brand ready-brand', text: 'MoveNest' }),
          el('h2', { id: 'ready-check-title', text: PHASE_TITLE.privacy }),
          el('p', { className: 'ready-copy', text: PRIVACY_COPY }),
          btn,
        ),
      )
      return
    }

    const calibrated = state.phase === 'raise-hand' || state.phase === 'lobby'
    const checks: Array<[string, boolean]> = [
      ['Framing', state.framingOk],
      ['Lighting', !state.messages.includes('more light')],
      [
        'Calibration',
        calibrated || (state.phase === 'calibrating' && !!state.stillSinceMs),
      ],
      ['Hand', state.phase === 'lobby'],
    ]

    const checklist = el('ul', {
      className: 'ready-checklist',
      'aria-label': 'Ready check progress',
    })
    for (const [label, ok] of checks) {
      checklist.append(
        el(
          'li',
          { className: ok ? 'is-ok' : undefined },
          el('span', { text: ok ? '✓' : '·' }),
          ` ${label}`,
        ),
      )
    }

    const card = el(
      'div',
      { className: 'ready-card ready-card-live' },
      el('p', { className: 'brand ready-brand', text: 'MoveNest' }),
      el('h2', { id: 'ready-check-title', text: PHASE_TITLE[state.phase] }),
      el('p', {
        className: 'ready-status',
        role: 'status',
        'aria-live': 'polite',
        text: msg,
      }),
      checklist,
    )

    if (state.phase === 'lobby') {
      const lobby = el('div', {
        className: 'ready-lobby',
        'aria-label': 'Player slots',
      })
      for (const s of state.slots) {
        const slot = el('div', { className: 'ready-slot' })
        slot.style.setProperty('--slot', s.color)
        slot.append(
          el('span', { className: 'ready-slot-name', text: s.name }),
          el('span', {
            className: 'ready-slot-meta',
            text: s.slot === 0 ? 'Left · Kip' : 'Right · Pia',
          }),
        )
        lobby.append(slot)
      }
      card.append(lobby)
    }

    root.append(card)
  }

  return {
    root,
    update: paint,
    destroy: () => {
      root.remove()
    },
  }
}
