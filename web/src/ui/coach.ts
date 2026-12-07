import {
  ACTIVITY_CATALOG,
  activityKey,
  type CoachReport,
  type PlanLabResult,
  type PlanStrategy,
} from '@movenest/shared'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function activityLabel(day: CoachReport['weeklyPlan'][number]): string {
  if (day.activity.kind === 'rest') return 'Rest'
  const title = ACTIVITY_CATALOG[activityKey(day.activity)]?.title
  if (title) return title
  if (day.activity.kind === 'yoga') return `yoga · ${day.activity.pose}`
  return day.activity.kind
}

export function renderCoachReport(container: HTMLElement, report: CoachReport): void {
  container.innerHTML = `
    <article class="coach-report">
      <p class="coach-summary">${escapeHtml(report.summary)}</p>
      <h3>Wins</h3>
      <ul>${report.wins.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
      <h3>Focus</h3>
      <ul>
        ${report.focus
          .map(
            (f) => `
          <li>
            <strong>${escapeHtml(f.area)}</strong> — ${escapeHtml(f.why)}
            <em>${escapeHtml(f.cue)}</em>
          </li>`,
          )
          .join('')}
      </ul>
      <h3>7-day plan</h3>
      <ol class="week-plan">
        ${report.weeklyPlan
          .map(
            (d) => `
          <li>
            <span class="day">${d.day}</span>
            <span class="act">${escapeHtml(activityLabel(d))}</span>
            <span class="target">${escapeHtml(d.target)}</span>
            <span class="mins">${d.minutes} min</span>
          </li>`,
          )
          .join('')}
      </ol>
      ${
        report.evidence.length
          ? `<h3>Evidence</h3><ul>${report.evidence
              .map(
                (e) =>
                  `<li>${escapeHtml(e.claim)} <span class="muted">(${e.sessionIds.length} sessions)</span></li>`,
              )
              .join('')}</ul>`
          : ''
      }
    </article>
  `
}

function strategyLabel(s: PlanStrategy): string {
  switch (s) {
    case 'consistency':
      return 'Consistency'
    case 'challenge':
      return 'Challenge'
    case 'play-first':
      return 'Play-first'
  }
}

export function renderPlanLab(container: HTMLElement, result: PlanLabResult): void {
  container.innerHTML = `
    <article class="plan-lab">
      <p class="coach-summary">${escapeHtml(result.comparison)}</p>
      <p class="plan-rec">Recommended: <strong>${strategyLabel(result.recommended)}</strong></p>
      <div class="plan-grid">
        ${result.candidates
          .map((c) => {
            const total = Object.values(c.scores).reduce((a, b) => a + b, 0)
            return `
            <div class="plan-card${c.strategy === result.recommended ? ' recommended' : ''}">
              <h3>${strategyLabel(c.strategy)}</h3>
              <p class="plan-rationale">${escapeHtml(c.rationale)}</p>
              <ul class="plan-scores">
                <li>Adherence ${c.scores.adherence}</li>
                <li>Progression ${c.scores.progression}</li>
                <li>Balance ${c.scores.balance}</li>
                <li>Fun ${c.scores.fun}</li>
                <li><strong>Total ${total}</strong></li>
              </ul>
              <ol class="week-plan compact">
                ${c.plan
                  .map(
                    (d) => `
                  <li>
                    <span class="day">${d.day}</span>
                    <span class="act">${escapeHtml(activityLabel(d))}</span>
                    <span class="mins">${d.minutes}m</span>
                  </li>`,
                  )
                  .join('')}
              </ol>
            </div>`
          })
          .join('')}
      </div>
    </article>
  `
}

export function renderCoachError(container: HTMLElement, message: string): void {
  container.innerHTML = `<p class="coach-error" role="alert">${escapeHtml(message)}</p>`
}
