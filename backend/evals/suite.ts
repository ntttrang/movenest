import { CoachReportSchema } from '@movenest/shared'
import type { BedrockClient } from '../src/coach/bedrock.js'
import { catalogMinuteIssues, cueGroundingIssues, hasRestDay, medicalTerms, unlockOrderIssues } from '../src/coach/checks.js'
import { runCoachReport, type ModelConfig } from '../src/coach/runCoach.js'
import { noRecordings } from '../src/coach/tools.js'
import { FamilyRepository, InMemoryDocumentStore } from '../src/lib/repository.js'
import { EVAL_DAYS, EVAL_NOW_MS, FIXTURES, sessionsInWindow, type EvalFixture } from './fixtures.js'

/** PLAN.md P8 budgets: input tokens per report and p95 job latency. */
export const BUDGET = { maxInputTokens: 15_000, maxP95LatencyMs: 25_000 }

export interface CaseResult {
  name: string
  issues: string[]
  inputTokens: number
  outputTokens: number
  modelCalls: number
  latencyMs: number
}

export interface SuiteResult {
  cases: CaseResult[]
  p95LatencyMs: number
  /** Suite-wide budget failures; per-fixture failures are on each case. */
  issues: string[]
}

/**
 * PLAN.md P8 pass bar, judged from the fixture rather than from the coach's own checks:
 * schema-valid, evidence cites the target player's real sessions, a rest day, no medical terms.
 */
export function evalIssues(fixture: EvalFixture, report: unknown): string[] {
  const parsed = CoachReportSchema.safeParse(report)
  if (!parsed.success) return parsed.error.issues.map((i) => `schema: ${i.path.join('.') || '(root)'} ${i.message}`)
  const value = parsed.data

  const issues: string[] = []
  if (!hasRestDay(value.weeklyPlan)) issues.push('weekly plan has no rest day')
  const medical = medicalTerms(value)
  if (medical.length) issues.push(`medical language: ${medical.join(', ')}`)

  const own = new Set<string>(fixture.sessions.filter((s) => s.playerId === fixture.playerId).map((s) => s.id))
  const foreign = value.evidence.flatMap((e) => e.sessionIds).filter((id) => !own.has(id))
  if (foreign.length) issues.push(`evidence cites sessions that are not this player's: ${[...new Set(foreign)].join(', ')}`)
  if (sessionsInWindow(fixture).length > 0 && value.evidence.length === 0) {
    issues.push('no evidence although the player has sessions in the window')
  }
  issues.push(...catalogMinuteIssues(value.weeklyPlan))
  issues.push(...unlockOrderIssues(value.weeklyPlan, fixture.sessions))
  issues.push(...cueGroundingIssues(value, fixture.sessions))
  return issues
}

export async function runCase(fixture: EvalFixture, model: ModelConfig): Promise<CaseResult> {
  const repo = new FamilyRepository(new InMemoryDocumentStore())
  for (const player of fixture.players) await repo.savePlayer(fixture.familyId, player)
  for (const session of fixture.sessions) await repo.saveSession(fixture.familyId, session)

  let modelCalls = 0
  const counted: BedrockClient = {
    converse: (request) => {
      modelCalls += 1
      return model.bedrock.converse(request)
    },
  }

  const started = performance.now()
  const result: CaseResult = { name: fixture.name, issues: [], inputTokens: 0, outputTokens: 0, modelCalls: 0, latencyMs: 0 }
  try {
    const { report, usage } = await runCoachReport({
      model: { ...model, bedrock: counted },
      repo,
      familyId: fixture.familyId,
      playerId: fixture.playerId,
      days: EVAL_DAYS,
      nowMs: EVAL_NOW_MS,
      movementStats: noRecordings,
    })
    result.inputTokens = usage.inputTokens
    result.outputTokens = usage.outputTokens
    result.issues = evalIssues(fixture, report)
    if (usage.inputTokens > BUDGET.maxInputTokens) {
      result.issues.push(`input tokens ${usage.inputTokens} over budget ${BUDGET.maxInputTokens}`)
    }
  } catch (err) {
    result.issues.push(`coach failed: ${err instanceof Error ? err.message : String(err)}`)
  }
  result.latencyMs = performance.now() - started
  result.modelCalls = modelCalls
  return result
}

/** Runs the fixtures one at a time so each latency is a single job's latency. */
export async function runSuite(model: ModelConfig, fixtures: EvalFixture[] = FIXTURES): Promise<SuiteResult> {
  const cases: CaseResult[] = []
  for (const fixture of fixtures) cases.push(await runCase(fixture, model))

  const latencies = cases.map((c) => c.latencyMs).sort((a, b) => a - b)
  const p95LatencyMs = latencies[Math.max(0, Math.ceil(0.95 * latencies.length) - 1)] ?? 0
  const issues =
    p95LatencyMs > BUDGET.maxP95LatencyMs
      ? [`p95 latency ${Math.round(p95LatencyMs)} ms over budget ${BUDGET.maxP95LatencyMs} ms`]
      : []
  return { cases, p95LatencyMs, issues }
}
