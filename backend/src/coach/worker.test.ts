import { asFamilyId, asJobId, asPlayerId } from '@movenest/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CoachJob } from '../lib/jobs.js'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import { answer, scriptedBedrock, validReport } from '../testing/fakes.js'
import { MAX_TURNS } from './runCoach.js'
import { noRecordings } from './tools.js'
import { processCoachJob } from './worker.js'

const family = asFamilyId('family-a')
const pending: CoachJob = {
  kind: 'report',
  input: { playerId: asPlayerId('mom'), days: 14 },
  status: 'pending',
  jobId: asJobId('01JOB0000000000000000000000'),
  createdAt: '2026-12-07T03:00:00.000Z',
}

async function setup(replies: Parameters<typeof scriptedBedrock>[0]) {
  const repo = new FamilyRepository(new InMemoryDocumentStore())
  await repo.saveJob(family, pending)
  const bedrock = scriptedBedrock(replies)
  const deps = {
    repo,
    model: { bedrock, modelId: 'm', maxTokens: 500, maxTurns: MAX_TURNS },
    movementStats: noRecordings,
    now: () => Date.parse('2026-12-07T03:00:05.000Z'),
  }
  const event = { familyId: family, jobId: pending.jobId }
  return { repo, bedrock, deps, event }
}

describe('processCoachJob', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('marks the job done with the report and usage, keeping createdAt', async () => {
    const { repo, deps, event } = await setup([answer(validReport([]))])

    await processCoachJob(event, deps)

    expect(await repo.getJob(family, pending.jobId)).toEqual({
      ...pending,
      status: 'done',
      result: validReport([]),
      usage: { inputTokens: 200, outputTokens: 50, toolCalls: 0 },
    })
  })

  it('does nothing when the same event is delivered again', async () => {
    const { bedrock, deps, event } = await setup([answer(validReport([]))])

    await processCoachJob(event, deps)
    await processCoachJob(event, deps)

    expect(bedrock.requests).toHaveLength(1)
  })

  it('marks the job failed when the coach cannot produce a valid report', async () => {
    const { repo, deps, event } = await setup([answer('nope'), answer('nope again')])
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await processCoachJob(event, deps)

    expect(await repo.getJob(family, pending.jobId)).toMatchObject({
      status: 'failed',
      createdAt: pending.createdAt,
    })
  })

  it('hides infrastructure errors behind a friendly message', async () => {
    const { repo, deps, event } = await setup([
      () => {
        throw Object.assign(new Error('AccessDeniedException: arn:aws:bedrock...'), { name: 'AccessDeniedException' })
      },
    ])
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    await processCoachJob(event, deps)

    const job = await repo.getJob(family, pending.jobId)
    expect(job).toMatchObject({ status: 'failed' })
    expect(JSON.stringify(job)).not.toContain('arn:aws')
    expect(JSON.stringify(logged.mock.calls)).toContain('AccessDeniedException')
  })
})
