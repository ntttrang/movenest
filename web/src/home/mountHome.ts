import { prefetchActivity } from '../activities/manifest'
import { cardArtDataUrl } from '../art/cards'
import { createInputRouter, type InputRouter } from '../input/router'
import { navigate, type AppRoute } from '../router/hash'
import {
  choiceFromPlayKey,
  gamesCards,
  workoutsCards,
  type HomeCard,
} from './catalogCards'
import {
  focusedCard,
  moveCarousel,
  renderCarouselSection,
  type CarouselState,
} from './carousel'

export interface HomeMount {
  destroy: () => void
  getFocus: () => HomeCard | null
  /** Feed fixture/hand points (normalized 0..1) for dwell select. */
  tickHands: (nowMs: number, hands: ReadonlyArray<{ x: number; y: number }>) => void
}

function buildArtUrls(cards: HomeCard[]): Record<string, string> {
  const urls: Record<string, string> = {}
  for (const c of cards) {
    try {
      urls[c.key] = cardArtDataUrl(c.key)
    } catch {
      urls[c.key] = ''
    }
  }
  return urls
}

export function mountHome(
  root: HTMLElement,
  opts: { onPlay?: (key: string) => void } = {},
): HomeMount {
  const games = gamesCards()
  const workouts = workoutsCards()
  const artUrls = buildArtUrls([...games, ...workouts])

  let state: CarouselState = { section: 'games', index: 0 }
  let input: InputRouter | null = null
  let raf = 0

  const paint = () => {
    const gamesFocus = state.section === 'games' ? state.index : -1
    const workoutsFocus = state.section === 'workouts' ? state.index : -1
    const hover = input?.getHoverProgress() ?? null
    root.innerHTML = `
      <div class="home-shell" id="home-shell">
        <header class="home-hero">
          <p class="brand">MoveNest</p>
          <p class="tagline">Your body is the controller</p>
          <nav class="home-nav" aria-label="Primary">
            <a href="#/" class="home-nav-link is-active">Play</a>
            <a href="#/family" class="home-nav-link">Family</a>
            <a href="#/coach" class="home-nav-link">Coach</a>
          </nav>
        </header>
        <p class="home-hint" id="home-hint">Arrow keys or D-pad to browse · Enter to play · hand-hover when pose is active</p>
        ${renderCarouselSection('Games', games, gamesFocus, 'games', artUrls, hover)}
        ${renderCarouselSection('Workouts', workouts, workoutsFocus, 'workouts', artUrls, hover)}
      </div>
    `
    // Focus the active card for keyboard users / AT.
    const activeId =
      state.section === 'games'
        ? `games-card-${state.index}`
        : `workouts-card-${state.index}`
    const el = root.querySelector(`#${activeId}`) as HTMLElement | null
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })

    // Prefetch focused playable activity chunk.
    const focused = focusedCard(state, games, workouts)
    if (focused?.playable) {
      const choice = choiceFromPlayKey(focused.key)
      if (choice) prefetchActivity(choice)
    }

    updateHandTargets()
  }

  const updateHandTargets = () => {
    if (!input) return
    const shell = root.querySelector('#home-shell')
    if (!shell) return
    const shellBox = shell.getBoundingClientRect()
    if (shellBox.width <= 0) return
    const buttons = root.querySelectorAll<HTMLElement>('.home-card')
    const targets = [...buttons].map((btn) => {
      const r = btn.getBoundingClientRect()
      return {
        id: `${btn.dataset.section}:${btn.dataset.index}`,
        x: (r.left - shellBox.left) / shellBox.width,
        y: (r.top - shellBox.top) / shellBox.height,
        w: r.width / shellBox.width,
        h: r.height / shellBox.height,
      }
    })
    input.setHandTargets(targets)
  }

  const cardAt = (section: 'games' | 'workouts', index: number): HomeCard | null => {
    const list = section === 'games' ? games : workouts
    return list[index] ?? null
  }

  const activate = (card: HomeCard | null) => {
    if (!card) return
    if (!card.playable) {
      const hint = root.querySelector('#home-hint')
      if (hint) hint.textContent = `${card.title} lands in a later phase — pick a highlighted card.`
      return
    }
    if (card.key === 'party:nest-party') {
      navigate({ name: 'party' })
      return
    }
    opts.onPlay?.(card.key)
    navigate({ name: 'play', key: card.key })
  }

  const focusFromHoverId = (id: string): boolean => {
    const [sectionRaw, indexRaw] = id.split(':')
    if (sectionRaw !== 'games' && sectionRaw !== 'workouts') return false
    const index = Number(indexRaw)
    if (!Number.isFinite(index)) return false
    if (state.section === sectionRaw && state.index === index) return false
    state = { section: sectionRaw, index }
    return true
  }

  const onAction = (
    action: import('../input/router').InputAction,
    source: 'keyboard' | 'gamepad' | 'hand',
  ) => {
    if (action === 'fullscreen' || action === 'mute') {
      window.dispatchEvent(new CustomEvent('movenest:shell-action', { detail: action }))
      return
    }
    if (action === 'back') {
      navigate({ name: 'home' })
      return
    }
    if (action === 'select') {
      if (source === 'hand') {
        const hover = input?.getHoverProgress()
        if (hover) {
          focusFromHoverId(hover.id)
          const [sectionRaw, indexRaw] = hover.id.split(':')
          if (sectionRaw === 'games' || sectionRaw === 'workouts') {
            activate(cardAt(sectionRaw, Number(indexRaw)))
            return
          }
        }
      }
      activate(focusedCard(state, games, workouts))
      return
    }
    if (action === 'left' || action === 'right' || action === 'up' || action === 'down') {
      state = moveCarousel(state, action, games.length, workouts.length)
      paint()
    }
  }

  input = createInputRouter(onAction)
  input.start()

  const onRootClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest('.home-card') as HTMLElement | null
    if (!btn) return
    const section = btn.dataset.section as 'games' | 'workouts'
    const index = Number(btn.dataset.index)
    state = { section, index }
    paint()
    activate(cardAt(section, index))
  }
  root.addEventListener('click', onRootClick)

  const loop = (now: number) => {
    input?.tick(now)
    const hover = input?.getHoverProgress()
    // Keep keyboard focus in sync with the hovered card so rings and ARIA match.
    if (hover && focusFromHoverId(hover.id)) {
      paint()
      raf = requestAnimationFrame(loop)
      return
    }
    // Lightweight hover ring update without full repaint when only progress changes.
    const ring = root.querySelector('.hover-ring') as HTMLElement | null
    if (hover) {
      const expectedId = `${hover.id.replace(':', '-card-')}`
      if (!ring || ring.parentElement?.closest('.home-card')?.id !== expectedId) {
        paint()
      } else {
        ring.style.setProperty('--p', String(hover.progress))
      }
    } else if (ring) {
      ring.remove()
    }
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)

  paint()

  const api: HomeMount = {
    destroy: () => {
      cancelAnimationFrame(raf)
      input?.destroy()
      root.removeEventListener('click', onRootClick)
      root.innerHTML = ''
      if ((window as unknown as { __movenestHome?: HomeMount }).__movenestHome === api) {
        delete (window as unknown as { __movenestHome?: HomeMount }).__movenestHome
      }
    },
    getFocus: () => focusedCard(state, games, workouts),
    tickHands: (nowMs, hands) => {
      input?.tick(nowMs, hands)
    },
  }
  ;(window as unknown as { __movenestHome?: HomeMount }).__movenestHome = api
  return api
}

/** Family screen: history + leaderboard host; panels filled by play/app. */
export function mountFamily(root: HTMLElement): { destroy: () => void } {
  root.innerHTML = `
    <div class="home-shell">
      <header class="home-hero">
        <p class="brand">MoveNest</p>
        <p class="tagline">Family nest</p>
        <nav class="home-nav" aria-label="Primary">
          <a href="#/" class="home-nav-link">Play</a>
          <a href="#/family" class="home-nav-link is-active">Family</a>
          <a href="#/coach" class="home-nav-link">Coach</a>
        </nav>
      </header>
      <section class="panels family-panels" aria-label="Family history and leaderboard" id="family-panels">
        <div class="panel">
          <div class="panel-head">
            <h2>Leaderboard</h2>
            <div class="panel-controls">
              <select id="lb-period" aria-label="Leaderboard period">
                <option value="week">This week</option>
                <option value="all">All time</option>
              </select>
              <select id="lb-activity" aria-label="Leaderboard activity"></select>
            </div>
          </div>
          <div id="leaderboard" class="panel-body"></div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <h2>Session history</h2>
            <button type="button" id="btn-refresh-history" class="btn ghost compact">Refresh</button>
          </div>
          <div id="history" class="panel-body"></div>
        </div>
        <div class="panel" id="players-panel">
          <p class="auth-title">Family players</p>
          <div class="players-row">
            <label>Active player
              <select id="player-select" class="activity-select" aria-label="Active player"></select>
            </label>
            <form id="player-create-form" class="player-create-form">
              <input id="player-name" type="text" maxlength="40" placeholder="New player name" required />
              <button type="submit" class="btn ghost compact">Add</button>
            </form>
          </div>
          <p id="players-status" class="auth-status" role="status"></p>
        </div>
      </section>
    </div>
  `
  return { destroy: () => { root.innerHTML = '' } }
}

export function mountCoachScreen(root: HTMLElement): { destroy: () => void } {
  root.innerHTML = `
    <div class="home-shell">
      <header class="home-hero">
        <p class="brand">MoveNest</p>
        <p class="tagline">AI Coach</p>
        <nav class="home-nav" aria-label="Primary">
          <a href="#/" class="home-nav-link">Play</a>
          <a href="#/family" class="home-nav-link">Family</a>
          <a href="#/coach" class="home-nav-link is-active">Coach</a>
        </nav>
      </header>
      <section class="panels" id="coach-panels">
        <div class="panel" id="coach-panel">
          <div class="panel-head">
            <h2>AI Coach</h2>
            <div class="panel-controls">
              <button type="button" id="btn-coach" class="btn primary compact">Get report</button>
              <button type="button" id="btn-plan-lab" class="btn ghost compact">Plan Lab</button>
            </div>
          </div>
          <p id="coach-status" class="panel-status" role="status"></p>
          <div id="coach-result" class="panel-body"></div>
        </div>
        <section id="auth-panel" class="auth-panel">
          <p class="auth-title">Family sign-in</p>
          <p id="auth-hint" class="auth-hint">Sign in to sync coach reports (5 / day on the demo family).</p>
          <form id="auth-form" class="auth-form">
            <label>Email <input id="auth-email" type="email" autocomplete="username" required /></label>
            <label>Password <input id="auth-password" type="password" autocomplete="current-password" required minlength="8" /></label>
            <label id="confirm-code-label" hidden>Confirmation code
              <input id="auth-confirm-code" type="text" inputmode="numeric" autocomplete="one-time-code" />
            </label>
            <div class="auth-actions">
              <button type="submit" class="btn primary" id="btn-signin">Sign in</button>
              <button type="button" class="btn ghost" id="btn-signup">Sign up</button>
              <button type="button" class="btn ghost" id="btn-confirm" hidden>Confirm code</button>
              <button type="button" class="btn ghost" id="btn-demo-login">Demo family</button>
              <button type="button" class="btn ghost" id="btn-signout" hidden>Sign out</button>
            </div>
          </form>
          <p id="auth-status" class="auth-status" role="status"></p>
        </section>
      </section>
    </div>
  `
  return { destroy: () => { root.innerHTML = '' } }
}

export type { AppRoute }
