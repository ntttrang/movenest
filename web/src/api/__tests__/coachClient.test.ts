import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CoachApiError,
  requestCoachReport,
  waitForCoachReport,
} from '../coachClient'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('coachClient', () => {
  it('surfaces 429 quota errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({}),
      }),
    )
    await expect(
      requestCoachReport('https://api.example', async () => 'tok', 'player-1'),
    ).rejects.toMatchObject({
      name: 'CoachApiError',
      status: 429,
      message: expect.stringMatching(/quota/i),
    })
  })

  it('polls until the job is done', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          job: {
            status: 'pending',
            jobId: 'job1',
            createdAt: '2026-12-07T00:00:00.000Z',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          job: {
            status: 'done',
            jobId: 'job1',
            createdAt: '2026-12-07T00:00:00.000Z',
            result: {
              summary: 'Nice work this week.',
              wins: ['Showed up three times'],
              focus: [
                {
                  area: 'depth',
                  why: 'Knees stayed high',
                  cue: 'Sit lower',
                },
              ],
              weeklyPlan: [
                {
                  day: 'Mon',
                  activity: { kind: 'squat' },
                  target: '10 reps',
                  minutes: 10,
                },
                {
                  day: 'Tue',
                  activity: { kind: 'rest' },
                  target: 'Rest',
                  minutes: 10,
                },
                {
                  day: 'Wed',
                  activity: { kind: 'targets' },
                  target: '1 round',
                  minutes: 10,
                },
                {
                  day: 'Thu',
                  activity: { kind: 'yoga', pose: 'tree' },
                  target: '20s hold',
                  minutes: 10,
                },
                {
                  day: 'Fri',
                  activity: { kind: 'squat' },
                  target: '12 reps',
                  minutes: 10,
                },
                {
                  day: 'Sat',
                  activity: { kind: 'rest' },
                  target: 'Rest',
                  minutes: 10,
                },
                {
                  day: 'Sun',
                  activity: { kind: 'dodge' },
                  target: '1 round',
                  minutes: 10,
                },
              ],
              evidence: [],
            },
            usage: { inputTokens: 10, outputTokens: 20, toolCalls: 1 },
          },
        }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const report = await waitForCoachReport(
      'https://api.example',
      async () => 'tok',
      'job1',
      { intervalMs: 1, timeoutMs: 1000 },
    )
    expect(report.summary).toMatch(/Nice work/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('throws CoachApiError without a token', async () => {
    await expect(
      requestCoachReport('https://api.example', async () => null, 'p1'),
    ).rejects.toBeInstanceOf(CoachApiError)
  })
})
