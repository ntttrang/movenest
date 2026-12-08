import type { FixtureCamera } from '../camera/fixture'
import { createSyntheticCamera } from '../camera/syntheticCamera'
import { audioBus } from '../engine/audio'

let audioReady = false

/** Load dumpling samples + music helpers once. */
export async function ensureDumplingAudio(): Promise<void> {
  if (audioReady) return
  const { attachSamplePlayback } = await import('../engine/audioSamples')
  attachSamplePlayback(audioBus)
  await audioBus.loadSamples(DUMPLING_SAMPLES)
  audioReady = true
}

/** Kip bot fixture for Watch a demo / ?camera=fixture:catch-bot. */
export async function createCatchBotFixture(seed = 7): Promise<FixtureCamera> {
  const { botPose } = await import('../activities/games/dumpling/demoBot')
  const { buildSchedule } = await import('../activities/party/kit/schedule')
  // Keep in sync with dumplingCatch init defaults so scripted hands track real drops.
  const schedule = buildSchedule(seed, {
    durationMs: 30_000,
    count: 8,
    badRatio: 0.25,
    goldRatio: 0.1,
  })
  return createSyntheticCamera({
    name: 'catch-bot',
    posesAt: (tMs) => {
      const drops = schedule.map((d) => ({
        kind: d.kind,
        localX: d.localX,
        tMs: d.tMs,
        y: -0.18 + 0.48 * Math.max(0, (tMs - d.tMs) / 1000),
      }))
      return [botPose({ drops, tMs }, tMs, seed)]
    },
  })
}

/** Mouse / arrow-key wrists without a camera. */
export async function createPointerFixture(
  getTarget: () => { x: number; y: number },
): Promise<FixtureCamera> {
  const { standingPose } = await import('@movenest/shared')
  return createSyntheticCamera({
    name: 'pointer',
    posesAt: () => {
      const target = getTarget()
      const pose = standingPose({ centerX: target.x })
      pose[15] = { x: target.x - 0.07, y: target.y, visibility: 1 }
      pose[16] = { x: target.x + 0.07, y: target.y, visibility: 1 }
      return [pose]
    },
  })
}

/** Kenney CC0 remap (Interface / Impact / Music Jingles / UI Pack). Keep night-market loop. */
export const DUMPLING_SAMPLES: Record<string, string> = {
  pop: '/audio/dumpling/pop.ogg', // drop_002
  plop: '/audio/dumpling/plop.ogg', // impactSoft_medium_000
  hiss: '/audio/dumpling/hiss.ogg', // error_004
  sparkle: '/audio/dumpling/sparkle.ogg', // glass_002
  tick: '/audio/dumpling/tick.ogg', // tick_001
  cheer: '/audio/dumpling/cheer.ogg', // jingles_PIZZA01
  start: '/audio/dumpling/start.ogg', // jingles_STEEL00
  tap: '/audio/dumpling/tap.ogg', // ui-pack tap-a
}

export const DUMPLING_MUSIC = '/audio/dumpling/night-market.ogg'
