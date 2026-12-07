import type {
  FamilyId,
  PlanLabResult,
  PlanStrategy,
  PlayerId,
  SessionResult,
  WeeklyPlanDay,
} from '@movenest/shared'
import type { FamilyRepository } from '../lib/repository.js'
import type { BedrockClient } from './bedrock.js'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export interface PlanLabInput {
  familyId: FamilyId
  playerId: PlayerId
  days: number
}

/** Deterministic checks before the evaluator ranks plans. */
export function verifyPlan(plan: WeeklyPlanDay[]): string[] {
  const errors: string[] = []
  if (plan.length !== 7) errors.push('plan must have 7 days')
  const minutes = plan.reduce((sum, d) => sum + d.minutes, 0)
  if (minutes < 40 || minutes > 300) {
    errors.push(`total minutes ${minutes} outside 40–300 band`)
  }
  if (!plan.some((d) => d.activity.kind === 'rest')) {
    errors.push('missing rest day')
  }
  return errors
}

function buildPlan(strategy: PlanStrategy): WeeklyPlanDay[] {
  return DAYS.map((day, i) => {
    if (strategy === 'consistency') {
      if (day === 'Sun') {
        return { day, activity: { kind: 'rest' }, target: 'Rest', minutes: 10 }
      }
      return {
        day,
        activity: { kind: 'squat' },
        target: '12 squats',
        minutes: 15,
      }
    }
    if (strategy === 'challenge') {
      if (day === 'Wed' || day === 'Sun') {
        return { day, activity: { kind: 'rest' }, target: 'Rest', minutes: 10 }
      }
      return {
        day,
        activity: i % 2 === 0 ? { kind: 'squat' } : { kind: 'targets' },
        target: i % 2 === 0 ? '20 squats' : 'Score 40+',
        minutes: 25,
      }
    }
    // play-first
    if (day === 'Thu') {
      return { day, activity: { kind: 'rest' }, target: 'Rest', minutes: 10 }
    }
    return {
      day,
      activity:
        day === 'Sat' || day === 'Sun'
          ? { kind: 'targets' }
          : { kind: 'yoga', pose: 'tree' },
      target: day === 'Sat' || day === 'Sun' ? 'Play Targets' : 'Hold Tree 20s',
      minutes: 20,
    }
  })
}

function scoreAgainstHistory(
  strategy: PlanStrategy,
  sessions: SessionResult[],
): PlanLabResult['candidates'][number]['scores'] {
  const squatDays = sessions.filter((s) => s.activity.kind === 'squat').length
  const playDays = sessions.filter((s) => s.activity.kind === 'targets').length
  if (strategy === 'consistency') {
    return {
      adherence: squatDays >= 3 ? 0.9 : 0.6,
      progression: 0.5,
      balance: 0.6,
      fun: 0.5,
    }
  }
  if (strategy === 'challenge') {
    return {
      adherence: squatDays >= 4 ? 0.5 : 0.4,
      progression: 0.9,
      balance: 0.7,
      fun: 0.6,
    }
  }
  return {
    adherence: playDays >= 1 ? 0.8 : 0.55,
    progression: 0.4,
    balance: 0.8,
    fun: 0.95,
  }
}

export async function runPlanLab(
  input: PlanLabInput,
  deps: {
    repo: FamilyRepository
    bedrock: BedrockClient
    modelId?: string
  },
): Promise<{
  result: PlanLabResult
  usage: { inputTokens: number; outputTokens: number; toolCalls: number }
}> {
  const sessions = await deps.repo.listSessions(input.familyId, {
    playerId: input.playerId,
    limit: 100,
  })

  const strategies: PlanStrategy[] = ['consistency', 'challenge', 'play-first']
  const candidates = strategies.map((strategy) => {
    const plan = buildPlan(strategy)
    const errors = verifyPlan(plan)
    if (errors.length) {
      throw new Error(`Plan ${strategy} failed checks: ${errors.join(', ')}`)
    }
    return {
      strategy,
      plan,
      scores: scoreAgainstHistory(strategy, sessions),
      rationale: `${strategy} plan fitted to recent history (${sessions.length} sessions).`,
    }
  })

  // Lightweight "evaluator": pick highest average score (no Bedrock call required for offline evals).
  // When MODEL_ID is set and bedrock is real, a future revision can ask the model to explain.
  let recommended: PlanStrategy = candidates[0]!.strategy
  let best = -1
  for (const c of candidates) {
    const avg =
      (c.scores.adherence +
        c.scores.progression +
        c.scores.balance +
        c.scores.fun) /
      4
    if (avg > best) {
      best = avg
      recommended = c.strategy
    }
  }

  return {
    result: {
      candidates,
      recommended,
      comparison: `Recommended ${recommended} based on adherence, progression, balance and fun.`,
    },
    usage: { inputTokens: 0, outputTokens: 0, toolCalls: 0 },
  }
}
