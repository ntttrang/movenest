import {
  CoachReportSchema,
  type FamilyId,
  type PlanCandidate,
  type PlanStrategy,
  type PlayerId,
} from '@movenest/shared'
import { z } from 'zod'
import type { DroppedPlan, PlanLabOutcome } from '../lib/jobs.js'
import type { FamilyRepository } from '../lib/repository.js'
import { DAY_MS } from '../lib/time.js'
import { planIssues, unlockedActivities, WEEKLY_MINUTES_BAND } from './checks.js'
import {
  addUsage,
  bindCoachTools,
  CoachError,
  jsonSchemaPrompt,
  parseJsonReply,
  runToolLoop,
  type ModelConfig,
  type Usage,
} from './runCoach.js'
import type { MovementStatsSource } from './tools.js'

export const STRATEGIES = ['consistency', 'challenge', 'play-first'] as const satisfies readonly PlanStrategy[]

const StrategySchema = z.enum(STRATEGIES)

const GenerationSchema = z.object({
  candidates: z
    .array(
      z.object({
        strategy: StrategySchema,
        plan: CoachReportSchema.shape.weeklyPlan,
        rationale: z.string().min(1).max(400),
      }),
    )
    .length(STRATEGIES.length),
})

const Rubric = z.number().int().min(1).max(5)

const JudgementSchema = z.object({
  scores: z.array(
    z.object({
      strategy: StrategySchema,
      adherence: Rubric,
      progression: Rubric,
      balance: Rubric,
      fun: Rubric,
    }),
  ),
  recommended: StrategySchema,
  comparison: z.string().min(1).max(800),
})

const STRATEGY_BRIEFS: Record<PlanStrategy, string> = {
  consistency: 'small daily habits the player will actually keep',
  challenge: 'steady progression that pushes reps, points or hold time up',
  'play-first': 'games first, so moving feels like play',
}

function generatorSystem(unlocked: ReadonlySet<string>): string {
  return `You are MoveNest Plan Lab. Use get_player_profile and get_sessions, then write one 7-day plan per strategy:
${STRATEGIES.map((s) => `- ${s}: ${STRATEGY_BRIEFS[s]}`).join('\n')}

Every plan has each day Mon to Sun once, at least one {"kind":"rest"} day, ${WEEKLY_MINUTES_BAND.min}-${WEEKLY_MINUTES_BAND.max} total minutes, and only these activity keys: ${[...unlocked].join(', ')}.
Use get_catalog and get_program so a workout or flow day uses the catalog minutes (within 20%). play-first may schedule a party night. challenge may schedule a workout. consistency may schedule a flow. Do not schedule an activity before its unlockAfter entries have been completed twice.
Never give medical advice. Reply with only a JSON object that matches this JSON Schema:
${jsonSchemaPrompt(GenerationSchema)}`
}

const JUDGE_SYSTEM = `You are an impartial evaluator of family fitness plans. Score each candidate plan against the player's history from 1 (poor) to 5 (excellent) on adherence likelihood, progression, balance and fun, then recommend one and explain the choice in two or three sentences.
Reply with only a JSON object that matches this JSON Schema:
${jsonSchemaPrompt(JudgementSchema)}`

export interface PlanLabInput {
  model: ModelConfig
  repo: FamilyRepository
  familyId: FamilyId
  playerId: PlayerId
  days: number
  nowMs: number
  movementStats: MovementStatsSource
}

/** generate (tool loop) → verify (pure checks, drop with reasons) → judge (separate evaluator call). */
export async function runPlanLab(
  input: PlanLabInput,
): Promise<{ result: PlanLabOutcome; usage: Usage }> {
  const history = await input.repo.listSessions(input.familyId, {
    playerId: input.playerId,
    sinceMs: input.nowMs - input.days * DAY_MS,
    limit: 100,
  })
  const unlocked = unlockedActivities(history)

  const generated = await runToolLoop({
    model: input.model,
    system: generatorSystem(unlocked),
    prompt: `Write the three plans for player ${input.playerId} from the last ${input.days} days of history.`,
    tools: bindCoachTools({
      repo: input.repo,
      familyId: input.familyId,
      nowMs: input.nowMs,
      movementStats: input.movementStats,
      seenSessionIds: new Set(),
      seenSessions: [],
    }),
    parse: (text) => {
      const parsed = parseJsonReply(GenerationSchema, text)
      if (!parsed.ok) return parsed
      const strategies = new Set(parsed.value.candidates.map((c) => c.strategy))
      return strategies.size === STRATEGIES.length
        ? parsed
        : { ok: false, issues: [`write exactly one plan per strategy: ${STRATEGIES.join(', ')}`] }
    },
  })

  const kept: typeof generated.value.candidates = []
  const dropped: DroppedPlan[] = []
  for (const candidate of generated.value.candidates) {
    const issues = planIssues(candidate.plan, unlocked, history)
    if (issues.length) dropped.push({ strategy: candidate.strategy, issues })
    else kept.push(candidate)
  }
  if (kept.length === 0) {
    throw new CoachError(
      'no_valid_plans',
      `Every plan failed the safety checks: ${dropped.map((d) => `${d.strategy} (${d.issues.join('; ')})`).join(', ')}`,
    )
  }

  const keptStrategies = new Set(kept.map((c) => c.strategy))
  const judged = await runToolLoop({
    model: input.model,
    system: JUDGE_SYSTEM,
    prompt: JSON.stringify({
      history: history.map((s) => ({ activity: s.activity, score: s.score, startedAt: s.startedAt })),
      candidates: kept.map(({ strategy, plan }) => ({ strategy, plan })),
    }),
    parse: (text) => {
      const parsed = parseJsonReply(JudgementSchema, text)
      if (!parsed.ok) return parsed
      const scored = parsed.value.scores.map((s) => s.strategy)
      const issues: string[] = []
      if (scored.length !== keptStrategies.size || scored.some((s) => !keptStrategies.has(s))) {
        issues.push(`score each candidate exactly once: ${[...keptStrategies].join(', ')}`)
      }
      if (!keptStrategies.has(parsed.value.recommended)) {
        issues.push(`recommended must be one of: ${[...keptStrategies].join(', ')}`)
      }
      return issues.length ? { ok: false, issues } : parsed
    },
  })

  const scoresBy = new Map(judged.value.scores.map((s) => [s.strategy, s]))
  const candidates: PlanCandidate[] = kept.map((c) => {
    const { adherence, progression, balance, fun } = scoresBy.get(c.strategy)!
    return {
      strategy: c.strategy,
      plan: c.plan,
      rationale: c.rationale,
      scores: { adherence, progression, balance, fun },
    }
  })
  return {
    result: {
      candidates,
      recommended: judged.value.recommended,
      comparison: judged.value.comparison,
      dropped,
    },
    usage: addUsage(generated.usage, judged.usage),
  }
}
