import {
  ACTIVITY_CATALOG,
  activityKey,
  type ActivityKey,
  type CoachReportSchema,
  type SessionResult,
  type WeeklyPlanDay,
} from '@movenest/shared'
import type { z } from 'zod'

export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const WEEKLY_MINUTES_BAND = { min: 40, max: 300 }

/** Diagnosis and medical-advice vocabulary a family coach must not use. */
const MEDICAL_TERMS =
  /\b(diagnos\w*|disease\w*|disorder\w*|syndrome\w*|prescri\w*|medication\w*|medicine\w*|injur\w*|physiotherap\w*|therap\w*|arthritis|tendinitis|scoliosis|obes\w*)\b/gi

type ReportShape = z.output<typeof CoachReportSchema>

/** Rest plus catalog activity keys a player may be planned for. */
export type UnlockToken = ActivityKey | 'rest'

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

/** Form-cue ids a focus line must back with metrics.cues. */
export const FORM_CUE_IDS = [
  'sit_lower',
  'knees_out',
  'chest_up',
  'step_back',
  'knee_over_ankle',
  'arms_up',
  'feet_wider',
  'knees_higher',
  'keep_going',
  'stand_tall',
  'stay_still',
  'body_line',
  'go_lower',
  'hinge_hips',
] as const

export function cueToken(text: string): string | null {
  const norm = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  for (const id of FORM_CUE_IDS) {
    if (norm === id || norm.includes(id)) return id
  }
  return null
}

/** A named form cue must show up in metrics.cues of a cited session. */
export function cueGroundingIssues(report: ReportShape, sessions: readonly SessionResult[]): string[] {
  const byId = new Map<string, SessionResult>(sessions.map((s) => [s.id, s]))
  const issues: string[] = []
  for (const focus of report.focus) {
    const token = cueToken(focus.cue)
    if (!token) continue
    const cited = report.evidence.flatMap((e) => e.sessionIds)
    const backed = cited.some((id) => (byId.get(id)?.metrics?.cues?.[token] ?? 0) > 0)
    if (!backed) issues.push(`cue "${focus.cue}" is not backed by metrics.cues.${token} in a cited session`)
  }
  return issues
}

/** Workout and flow days must stay within 20% of the catalog length. */
export function catalogMinuteIssues(plan: readonly WeeklyPlanDay[]): string[] {
  const issues: string[] = []
  for (const day of plan) {
    if (day.activity.kind === 'rest') continue
    const key = activityKey(day.activity)
    const entry = ACTIVITY_CATALOG[key]
    if (!entry || (entry.family !== 'workout' && entry.family !== 'flow')) continue
    const lo = entry.minutes * 0.8
    const hi = entry.minutes * 1.2
    if (day.minutes < lo || day.minutes > hi) {
      issues.push(
        `${day.day} ${entry.title} is ${day.minutes} min; catalog is ${entry.minutes} min (±20%)`,
      )
    }
  }
  return issues
}

/** unlockAfter entries must have been completed twice before they can be planned. */
export function unlockOrderIssues(plan: readonly WeeklyPlanDay[], history: readonly SessionResult[]): string[] {
  const counts = new Map<string, number>()
  for (const session of history) {
    const key = activityKey(session.activity)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const issues: string[] = []
  for (const day of plan) {
    if (day.activity.kind === 'rest') continue
    const key = activityKey(day.activity)
    const needs = ACTIVITY_CATALOG[key]?.unlockAfter ?? []
    for (const prereq of needs) {
      if ((counts.get(prereq) ?? 0) < 2) {
        issues.push(`${key} needs ${prereq} completed twice`)
      }
    }
  }
  return issues
}

/** Checks a schema-valid report; seenSessionIds are the ids get_sessions returned. */
export function reportIssues(
  report: ReportShape,
  seenSessionIds: ReadonlySet<string>,
  sessions: readonly SessionResult[] = [],
): string[] {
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
  issues.push(...cueGroundingIssues(report, sessions))
  issues.push(...catalogMinuteIssues(report.weeklyPlan))
  issues.push(...unlockOrderIssues(report.weeklyPlan, sessions))
  return issues
}

function planActivityToken(activity: WeeklyPlanDay['activity']): UnlockToken {
  if (activity.kind === 'rest') return 'rest'
  return activityKey(activity)
}

/**
 * Unlocked plan tokens: base squat + rest, every played activity key, and
 * beginner catalog entries in any family the player has already touched.
 */
export function unlockedActivities(history: SessionResult[]): Set<UnlockToken> {
  const unlocked = new Set<UnlockToken>(['exercise:squat', 'rest'])
  const playedFamilies = new Set<(typeof ACTIVITY_CATALOG)[ActivityKey]['family']>()
  for (const s of history) {
    const key = activityKey(s.activity)
    unlocked.add(key)
    const entry = ACTIVITY_CATALOG[key]
    if (entry) playedFamilies.add(entry.family)
  }
  for (const entry of Object.values(ACTIVITY_CATALOG)) {
    if (entry.hidden) continue
    if (playedFamilies.has(entry.family) && entry.level === 'beginner') {
      unlocked.add(entry.key)
    }
  }
  return unlocked
}

/** Plan Lab's deterministic gate, run before the evaluator sees a candidate. */
export function planIssues(
  plan: WeeklyPlanDay[],
  unlocked: ReadonlySet<UnlockToken>,
  history: readonly SessionResult[] = [],
): string[] {
  const issues = weekIssues(plan)
  const minutes = plan.reduce((sum, d) => sum + d.minutes, 0)
  if (minutes < WEEKLY_MINUTES_BAND.min || minutes > WEEKLY_MINUTES_BAND.max) {
    issues.push(
      `total minutes ${minutes} outside ${WEEKLY_MINUTES_BAND.min}-${WEEKLY_MINUTES_BAND.max}`,
    )
  }
  const locked = [...new Set(plan.map((d) => planActivityToken(d.activity)))].filter(
    (k) => !unlocked.has(k),
  )
  if (locked.length) issues.push(`activities not unlocked yet: ${locked.join(', ')}`)
  issues.push(...catalogMinuteIssues(plan))
  issues.push(...unlockOrderIssues(plan, history))
  return issues
}
