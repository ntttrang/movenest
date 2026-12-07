import type { CameraStatus } from '../camera/webcam'
import type { ActivityHud } from '../activities/types'
import { ACTIVITY_OPTIONS, type ActivityChoice } from '../activities/registry'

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

function choiceValue(choice: ActivityChoice): string {
  if (choice.id === 'yoga') return `yoga:${choice.pose}`
  return choice.id
}

export function parseActivityChoice(value: string): ActivityChoice {
  if (value.startsWith('yoga:')) {
    const pose = value.slice(5)
    if (pose === 'tree' || pose === 'warrior2' || pose === 'chair') {
      return { id: 'yoga', pose }
    }
  }
  if (value === 'targets' || value === 'dodge' || value === 'squat') {
    return { id: value }
  }
  return { id: 'squat' }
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

      <nav class="activity-bar" aria-label="Activity">
        <label class="activity-label">
          Activity
          <select id="activity-select" class="activity-select">
            ${ACTIVITY_OPTIONS.map(
              (o) =>
                `<option value="${choiceValue(o.choice)}">${o.label}</option>`,
            ).join('')}
          </select>
        </label>
        <p id="activity-hint" class="activity-hint">Squats · stand so hips, knees and ankles are visible.</p>
      </nav>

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
            <button type="button" id="btn-reset" class="btn ghost" disabled>Save &amp; reset</button>
          </div>
        </section>

        <aside class="hud" aria-label="Scores">
          <div id="player-cards" class="player-cards"></div>
          <p class="hint">Up to 2 people. Sessions save locally until you sign in.</p>
        </aside>
      </main>

      <section class="panels" aria-label="History and coach">
        <div class="panel">
          <div class="panel-head">
            <h2>Leaderboard</h2>
            <div class="panel-controls">
              <select id="lb-period" aria-label="Leaderboard period">
                <option value="week">This week</option>
                <option value="all">All time</option>
              </select>
              <select id="lb-activity" aria-label="Leaderboard activity">
                <option value="squat">Squats</option>
                <option value="targets">Targets</option>
                <option value="yoga">Yoga · Warrior II</option>
                <option value="dodge">Dodge</option>
              </select>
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
      </section>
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

export function renderActivityHud(
  container: HTMLElement,
  players: ActivityHud[],
): void {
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
        <p class="player-reps">${p.primary}</p>
        <p class="player-cue">${p.cue}</p>
        <p class="player-angle">${p.detail ?? ''}</p>
      </article>
    `,
    )
    .join('')
}

export function activityHint(choice: ActivityChoice): string {
  switch (choice.id) {
    case 'squat':
      return 'Squats · stand so hips, knees and ankles are visible.'
    case 'targets':
      return 'Touch Targets · reach for the orbs with your hands. Speeds up over 60s.'
    case 'dodge':
      return 'Duck & Jump · duck under high bars, jump over low ones.'
    case 'yoga':
      return `Yoga · ${choice.pose === 'warrior2' ? 'Warrior II' : choice.pose[0]!.toUpperCase() + choice.pose.slice(1)} · hold the pose; accuracy ≥ 80% counts hold time.`
  }
}
