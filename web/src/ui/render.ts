import type { CameraStatus } from '../camera/webcam'
import type { ActivityHud } from '../activities/types'
import { ACTIVITY_OPTIONS, type ActivityChoice } from '../activities/manifest'
import { isActivityKey, type ActivityKey, type Player } from '@movenest/shared'

function statusMessage(status: CameraStatus, detail?: string): string {
  switch (status) {
    case 'idle':
      return 'Allow the camera so MoveNest can see your movement.'
    case 'requesting':
      return detail ?? 'Waiting for camera permission…'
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
  if (choice.id === 'catalog') return choice.key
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
  // Catalog keys from ACTIVITY_OPTIONS (e.g. game:dumpling-catch).
  if (isActivityKey(value)) {
    return { id: 'catalog', key: value }
  }
  return { id: 'squat' }
}

export type LeaderboardActivityValue = ActivityKey

/** Static play chrome. Uses a fragment so we never assign to Element.innerHTML. */
export function mountShell(root: HTMLElement): void {
  const html = `
    <div class="app" id="app-shell">
      <header class="top">
        <div class="brand-block">
          <p class="brand">MoveNest</p>
          <p class="tagline">Your body is the controller</p>
          <nav class="play-top-nav" aria-label="Primary">
            <a href="#/" class="home-nav-link">Home</a>
            <a href="#/family" class="home-nav-link">Family</a>
            <a href="#/coach" class="home-nav-link">Coach</a>
          </nav>
        </div>
        <div class="top-meta">
          <span id="mode-badge" class="mode-badge">Guest · local only</span>
          <span id="fps" class="fps" aria-live="polite">FPS —</span>
          <button type="button" id="btn-mute" class="btn ghost compact" aria-pressed="false" title="Mute (M)">Sound on</button>
          <button type="button" id="btn-fullscreen" class="btn ghost compact" title="Fullscreen (F)">Fullscreen</button>
        </div>
      </header>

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
        <p class="keys-hint">Keys: Space start/reset · 1–6 activity · F fullscreen · M mute · Esc exit</p>
      </nav>

      <main class="layout">
        <section class="stage-wrap">
          <div id="stage" class="stage mirrored" aria-label="Webcam stage">
            <video id="video" playsinline muted></video>
            <canvas id="overlay"></canvas>
            <p id="demo-banner" class="demo-banner" hidden role="status">Preview: Kip is playing. Press Start camera to play yourself.</p>
          </div>
          <p id="status" class="status" role="status"></p>
          <div class="actions">
            <button type="button" id="btn-start" class="btn primary">Start camera</button>
            <button type="button" id="btn-phone" class="btn ghost">Use phone camera</button>
            <button type="button" id="btn-demo" class="btn ghost compact">Try demo pose</button>
            <button type="button" id="btn-pointer" class="btn ghost compact" hidden>Play without camera</button>
            <button type="button" id="btn-reset" class="btn ghost" disabled>Save &amp; reset</button>
            <button type="button" id="btn-download-landmarks" class="btn ghost" hidden>Download landmarks</button>
          </div>
        </section>

        <aside class="hud" aria-label="Scores">
          <div id="player-cards" class="player-cards"></div>
          <p class="hint">Up to 2 people. Left-of-screen is Player 1. Sessions save locally until you sign in.</p>
        </aside>
      </main>

      <details id="auth-details" class="auth-details">
        <summary>Family sign-in</summary>
        <section id="auth-panel" class="auth-panel">
          <p class="auth-title">Family sign-in</p>
          <p id="auth-hint" class="auth-hint"></p>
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

        <section id="players-panel" class="players-panel" hidden>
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
        </section>
      </details>

      <section class="panels" aria-label="History and coach" id="panels">
        <div class="panel">
          <div class="panel-head">
            <h2>Leaderboard</h2>
            <div class="panel-controls">
              <select id="lb-period" aria-label="Leaderboard period">
                <option value="week">This week</option>
                <option value="all">All time</option>
              </select>
              <select id="lb-activity" aria-label="Leaderboard activity">
                <option value="exercise:squat">Squats</option>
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

      <div id="round-summary" class="round-summary" hidden role="dialog" aria-modal="true" aria-labelledby="round-summary-title">
        <div class="round-summary-card">
          <h2 id="round-summary-title">Round complete</h2>
          <div id="round-summary-body"></div>
          <div class="round-summary-actions">
            <button type="button" id="btn-play-again" class="btn primary">Play again</button>
            <button type="button" id="btn-summary-close" class="btn ghost">Close</button>
          </div>
        </div>
      </div>
    </div>
  `
  root.replaceChildren()
  root.append(document.createRange().createContextualFragment(html))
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

function para(cls: string, text: string): HTMLParagraphElement {
  const p = document.createElement('p')
  p.className = cls
  p.textContent = text
  return p
}

function fillCard(
  card: HTMLElement,
  rows: Array<readonly [string, string]>,
): void {
  for (const [cls, text] of rows) card.append(para(cls, text))
}

export function renderActivityHud(
  container: HTMLElement,
  players: ActivityHud[],
): void {
  const signature = players
    .map((p) => `${p.label}|${p.primary}|${p.cue}|${p.detail ?? ''}|${p.color}`)
    .join('||')
  if (container.dataset.hudSig === signature) return
  container.dataset.hudSig = signature

  container.replaceChildren()
  if (players.length === 0) {
    const card = document.createElement('article')
    card.className = 'player-card empty'
    fillCard(card, [
      ['player-label', 'Players'],
      ['player-reps', '—'],
      ['player-cue', 'Start the camera to begin'],
    ])
    container.append(card)
    return
  }

  for (const p of players) {
    const card = document.createElement('article')
    card.className = 'player-card'
    card.style.setProperty('--player-color', p.color)
    fillCard(card, [
      ['player-label', p.label],
      ['player-reps', p.primary],
      ['player-cue', p.cue],
      ['player-angle', p.detail ?? ''],
    ])
    container.append(card)
  }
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
    case 'catalog':
      return choice.key
  }
}

export function renderPlayerSelect(
  select: HTMLSelectElement,
  players: Player[],
  activeId: string | null,
): void {
  select.replaceChildren()
  for (const p of players) {
    const opt = document.createElement('option')
    opt.value = p.id
    opt.textContent = p.name
    if (p.id === activeId) opt.selected = true
    select.append(opt)
  }
}

export function showRoundSummary(
  root: HTMLElement,
  rows: Array<{ label: string; primary: string; detail?: string; color: string }>,
  title = 'Round complete',
): void {
  const overlay = root.querySelector('#round-summary') as HTMLElement
  const body = root.querySelector('#round-summary-body') as HTMLElement
  const titleEl = root.querySelector('#round-summary-title') as HTMLElement
  titleEl.textContent = title
  body.replaceChildren()
  for (const r of rows) {
    const article = document.createElement('article')
    article.className = 'summary-row'
    article.style.setProperty('--player-color', r.color)
    fillCard(article, [
      ['player-label', r.label],
      ['player-reps', r.primary],
      ['player-angle', r.detail ?? ''],
    ])
    body.append(article)
  }
  overlay.hidden = false
}

export function hideRoundSummary(root: HTMLElement): void {
  const overlay = root.querySelector('#round-summary') as HTMLElement
  if (overlay) overlay.hidden = true
}

export function setBigScreenMode(enabled: boolean): void {
  document.body.classList.toggle('big-screen', enabled)
}
