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

export function mountReadyCheck(
  host: HTMLElement,
  opts: { onAcceptPrivacy?: () => void } = {},
): ReadyCheckMount {
  const root = document.createElement('div')
  root.className = 'ready-check'
  root.id = 'ready-check'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'ready-check-title')
  host.appendChild(root)

  const paint = (state: ReadyCheckState) => {
    if (state.phase === 'done') {
      root.hidden = true
      return
    }
    root.hidden = false
    const msg = state.message ?? state.messages[0] ?? ''
    if (state.phase === 'privacy') {
      root.innerHTML = `
        <div class="ready-card">
          <p class="brand ready-brand">MoveNest</p>
          <h2 id="ready-check-title">${PHASE_TITLE.privacy}</h2>
          <p class="ready-copy">${PRIVACY_COPY}</p>
          <button type="button" class="btn primary" id="ready-privacy-ok">Got it</button>
        </div>
      `
      root.querySelector('#ready-privacy-ok')?.addEventListener('click', () => {
        opts.onAcceptPrivacy?.()
      })
      return
    }

    const calibrated =
      state.phase === 'raise-hand' || state.phase === 'lobby'
    const checks = [
      ['Framing', state.framingOk],
      ['Lighting', !state.messages.includes('more light')],
      [
        'Calibration',
        calibrated || (state.phase === 'calibrating' && !!state.stillSinceMs),
      ],
      ['Hand', state.phase === 'lobby'],
    ] as const

    root.innerHTML = `
      <div class="ready-card ready-card-live">
        <p class="brand ready-brand">MoveNest</p>
        <h2 id="ready-check-title">${PHASE_TITLE[state.phase]}</h2>
        <p class="ready-status" role="status" aria-live="polite">${msg}</p>
        <ul class="ready-checklist" aria-label="Ready check progress">
          ${checks
            .map(
              ([label, ok]) =>
                `<li class="${ok ? 'is-ok' : ''}"><span>${ok ? '✓' : '·'}</span> ${label}</li>`,
            )
            .join('')}
        </ul>
        ${
          state.phase === 'lobby'
            ? `<div class="ready-lobby" aria-label="Player slots">
                ${state.slots
                  .map(
                    (s) =>
                      `<div class="ready-slot" style="--slot:${s.color}">
                        <span class="ready-slot-name">${s.name}</span>
                        <span class="ready-slot-meta">${s.slot === 0 ? 'Left · Kip' : 'Right · Pia'}</span>
                      </div>`,
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
    `
  }

  return {
    root,
    update: paint,
    destroy: () => {
      root.remove()
    },
  }
}
