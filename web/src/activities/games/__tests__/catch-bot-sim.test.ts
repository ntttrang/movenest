import { describe, expect, it } from 'vitest'
import { createActivityRuntime } from '../../../engine/runtime'
import { buildSchedule } from '../../party/kit/schedule'
import { botPose } from '../dumpling/demoBot'

describe('catch-bot aligned sim', () => {
  it('scores catches with seed 7 and play-clock poses', async () => {
    const seed = 7
    const runtime = createActivityRuntime()
    const def = await runtime.load('game:dumpling-catch')
    const run = runtime.start(def, {
      seed,
      slots: [{ slot: 0, playerId: 'p1' as never, name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      skipIntro: true,
      introMs: 0,
      practiceMs: 0,
      durationMs: 30_000,
      config: { durationMs: 30_000, count: 8, badRatio: 0.25, goldRatio: 0.1 },
    })
    const schedule = buildSchedule(seed, {
      durationMs: 30_000,
      count: 8,
      badRatio: 0.25,
      goldRatio: 0.1,
    })
    for (let t = 0; t < 34_000; t += 50) {
      const playT = Math.max(0, t - 3000)
      const drops = schedule.map((d) => ({
        kind: d.kind,
        localX: d.localX,
        tMs: d.tMs,
        y: -0.18 + 0.48 * Math.max(0, (playT - d.tMs) / 1000),
      }))
      const pose = botPose({ drops, tMs: playT }, playT, seed)
      run.onPoses([pose], t)
      if (run.phase === 'summary') break
    }
    const hud = run.hud()
    expect(hud[0]?.detail).toMatch(/[1-9] caught|[1-9]\d* caught/)
  })

  it('still catches with 150ms pose cadence (slowDetect-like)', async () => {
    const seed = 7
    const runtime = createActivityRuntime()
    const def = await runtime.load('game:dumpling-catch')
    const run = runtime.start(def, {
      seed,
      slots: [{ slot: 0, playerId: 'p1' as never, name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      skipIntro: true,
      introMs: 0,
      practiceMs: 0,
      durationMs: 30_000,
      config: { durationMs: 30_000, count: 8, badRatio: 0.25, goldRatio: 0.1 },
    })
    const schedule = buildSchedule(seed, {
      durationMs: 30_000,
      count: 8,
      badRatio: 0.25,
      goldRatio: 0.1,
    })
    for (let t = 0; t < 34_000; t += 150) {
      const playT = Math.max(0, t - 3000)
      const drops = schedule.map((d) => ({
        kind: d.kind,
        localX: d.localX,
        tMs: d.tMs,
        y: -0.18 + 0.48 * Math.max(0, (playT - d.tMs) / 1000),
      }))
      const pose = botPose({ drops, tMs: playT }, playT, seed)
      run.onPoses([pose], t)
      if (run.phase === 'summary') break
    }
    const hud = run.hud()
    expect(hud[0]?.detail).toMatch(/[1-9] caught|[1-9]\d* caught/)
  })
})
