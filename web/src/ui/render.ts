import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { SquatCue, SquatCounterState } from '../logic/squatCounter'
import type { CameraStatus } from '../camera/webcam'

export interface PlayerHud {
  label: string
  reps: number
  cue: SquatCue
  angle: number | null
  color: string
}

function cueText(cue: SquatCue): string {
  switch (cue) {
    case 'go_lower':
      return 'Go lower'
    case 'good_rep':
      return 'Good rep!'
    case 'ready':
      return 'Ready'
    default:
      return ''
  }
}

function statusMessage(status: CameraStatus, detail?: string): string {
  switch (status) {
    case 'idle':
      return 'Allow the camera so MoveNest can see your movement.'
    case 'requesting':
      return 'Waiting for camera permission…'
    case 'ready':
      return ''
    case 'denied':
      return detail ?? 'Camera permission denied. Allow access and try again.'
    case 'unavailable':
      return detail ?? 'No camera available. Try Demo mode with a sample pose.'
    case 'error':
      return detail ?? 'Something went wrong with the camera.'
    default:
      return ''
  }
}

export function mountShell(root: HTMLElement): void {
  root.innerHTML = `
    <div class="app">
      <header class="top">
        <div class="brand-block">
          <p class="brand">MoveNest</p>
          <p class="tagline">Your body is the controller</p>
        </div>
        <div class="top-meta">
          <span id="mode-badge" class="mode-badge">Guest · local only</span>
          <span id="fps" class="fps" aria-live="polite">FPS —</span>
        </div>
      </header>
      <section id="auth-panel" class="auth-panel" hidden>
        <p class="auth-title">Family sign-in</p>
        <p id="auth-hint" class="auth-hint"></p>
        <form id="auth-form" class="auth-form">
          <label>Email <input id="auth-email" type="email" autocomplete="username" required /></label>
          <label>Password <input id="auth-password" type="password" autocomplete="current-password" required minlength="8" /></label>
          <div class="auth-actions">
            <button type="submit" class="btn primary" id="btn-signin">Sign in</button>
            <button type="button" class="btn ghost" id="btn-signup">Sign up</button>
            <button type="button" class="btn ghost" id="btn-demo-login">Demo family</button>
            <button type="button" class="btn ghost" id="btn-signout" hidden>Sign out</button>
          </div>
        </form>
        <p id="auth-status" class="auth-status" role="status"></p>
      </section>

      <main class="layout">
        <section class="stage-wrap">
          <div id="stage" class="stage mirrored" aria-label="Webcam stage">
            <video id="video" playsinline muted></video>
            <canvas id="overlay"></canvas>
          </div>
          <p id="status" class="status" role="status"></p>
          <div class="actions">
            <button type="button" id="btn-start" class="btn primary">Start camera</button>
            <button type="button" id="btn-demo" class="btn ghost">Try demo pose</button>
            <button type="button" id="btn-reset" class="btn ghost" disabled>Reset reps</button>
          </div>
        </section>

        <aside class="hud" aria-label="Rep counters">
          <div id="player-cards" class="player-cards"></div>
          <p class="hint">Stand far enough for hips, knees, and ankles to be visible. Up to 2 people.</p>
        </aside>
      </main>
    </div>
  `
}

export function renderStatus(
  el: HTMLElement,
  status: CameraStatus,
  detail?: string,
): void {
  const msg = statusMessage(status, detail)
  el.textContent = msg
  el.dataset.state = status
  el.hidden = !msg
}

export function renderPlayers(container: HTMLElement, players: PlayerHud[]): void {
  if (players.length === 0) {
    container.innerHTML = `
      <article class="player-card empty">
        <p class="player-label">Players</p>
        <p class="player-reps">—</p>
        <p class="player-cue">Start the camera to begin</p>
      </article>
    `
    return
  }

  container.innerHTML = players
    .map(
      (p) => `
      <article class="player-card" style="--player-color: ${p.color}">
        <p class="player-label">${p.label}</p>
        <p class="player-reps">${p.reps}</p>
        <p class="player-cue">${cueText(p.cue)}</p>
        <p class="player-angle">${
          p.angle === null ? '' : `${Math.round(p.angle)}° knee`
        }</p>
      </article>
    `,
    )
    .join('')
}

export function playersFromStates(states: SquatCounterState[]): PlayerHud[] {
  return states.map((s, i) => ({
    label: `Player ${i + 1}`,
    reps: s.reps,
    cue: s.cue,
    angle: s.smoothedAngle,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
  }))
}
