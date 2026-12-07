import type { CoachReportSchema, SessionResult, WeeklyPlanDay } from '@movenest/shared'
import type { z } from 'zod'

export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const WEEKLY_MINUTES_BAND = { min: 40, max: 300 }

/** Diagnosis and medical-advice vocabulary a family coach must not use. */
const MEDICAL_TERMS =
  /\b(diagnos\w*|disease\w*|disorder\w*|syndrome\w*|prescri\w*|medication\w*|medicine\w*|injur\w*|physiotherap\w*|therap\w*|arthritis|tendinitis|scoliosis|obes\w*)\b/gi

type ReportShape = z.output<typeof CoachReportSchema>
type ActivityKind = WeeklyPlanDay['activity']['kind']

export function medicalTerms(value: unknown): string[] {
  const matches = JSON.stringify(value).match(MEDICAL_TERMS) ?? []
  return [...new Set(matches.map((m) => m.toLowerCase()))]
}

export function hasRestDay(plan: ReadonlyArray<{ activity: { kind: string } }>): boolean {
  return plan.some((d) => d.activity.kind === 'rest')
}

function weekIssues(plan: ReadonlyArray<{ day: string; activity: { kind: string } }>): string[] {
  const issues: string[] = []
  const days = plan.map((d) => d.day)
  if (days.length !== 7 || WEEK_DAYS.some((day) => !days.includes(day))) {
    issues.push(`weeklyPlan must have each day ${WEEK_DAYS.join(', ')} exactly once`)
  }
  if (!hasRestDay(plan)) issues.push('weeklyPlan needs at least one { "kind": "rest" } day')
  return issues
}

/** Checks a schema-valid report; seenSessionIds are the ids get_sessions returned. */
export function reportIssues(report: ReportShape, seenSessionIds: ReadonlySet<string>): string[] {
  const issues = weekIssues(report.weeklyPlan)
  const unseen = report.evidence
    .flatMap((e) => e.sessionIds)
    .filter((id) => !seenSessionIds.has(id))
  if (unseen.length) {
    issues.push(
      `evidence cites session ids that get_sessions did not return: ${[...new Set(unseen)].join(', ')}`,
    )
  }
  const terms = medicalTerms(report)
  if (terms.length) issues.push(`remove medical language: ${terms.join(', ')}`)
  return issues
}

/** Activity kinds a player may be planned for: squats (the base game), rest, and anything played. */
export function unlockedActivities(history: SessionResult[]): Set<ActivityKind> {
  return new Set<ActivityKind>(['squat', 'rest', ...history.map((s) => s.activity.kind)])
}

/** Plan Lab's deterministic gate, run before the evaluator sees a candidate. */
export function planIssues(plan: WeeklyPlanDay[], unlocked: ReadonlySet<ActivityKind>): string[] {
  const issues = weekIssues(plan)
  const minutes = plan.reduce((sum, d) => sum + d.minutes, 0)
  if (minutes < WEEKLY_MINUTES_BAND.min || minutes > WEEKLY_MINUTES_BAND.max) {
    issues.push(
      `total minutes ${minutes} outside ${WEEKLY_MINUTES_BAND.min}-${WEEKLY_MINUTES_BAND.max}`,
    )
  }
  const locked = [...new Set(plan.map((d) => d.activity.kind))].filter((k) => !unlocked.has(k))
  if (locked.length) issues.push(`activities not unlocked yet: ${locked.join(', ')}`)
  return issues
}
