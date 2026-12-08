import type { ActivityChoice } from '../activities/registry'
import type { Baseline } from '../engine/types'
import type { Player } from '@movenest/shared'
import { framingForChoice, wantsReadyCheck } from './gate'
import {
  acceptPrivacyPhase,
  confirmRaiseHand,
  createReadyCheck,
  tickReadyCheck,
  type ReadyCheckState,
} from './readyCheck'
import { acceptPrivacy } from './privacy'
import { drawFramingSilhouette } from './silhouette'
import { meanVideoLuma } from './luma'
import { mountReadyCheck, type ReadyCheckMount } from './mountReadyCheck'
import type { LandmarkLike } from '../logic/angles'

export interface ReadySession {
  getState: () => ReadyCheckState | null
  /** Feed one frame; returns true when Ready Check just finished. */
  onFrame: (input: {
    ctx: CanvasRenderingContext2D
    width: number
    height: number
    video: HTMLVideoElement
    nowMs: number
    poses: Array<LandmarkLike[] | undefined>
    isFixture: boolean
  }) => boolean
  handleKey: (key: string, code: string) => 'handled' | 'done' | 'ignore'
  destroy: () => void
}

export async function beginReadySession(opts: {
  host: HTMLElement
  choice: ActivityChoice
  familyPlayers: Player[]
  activePlayerId: string | null
  lastBaseline: Baseline | null
  search?: string
  hasFixture?: boolean
  isDemo?: boolean
  nowMs?: number
}): Promise<{ session: ReadySession | null; skipped: boolean; baseline: Baseline | null }> {
  const run = wantsReadyCheck(opts.search ?? location.search, {
    hasFixture: opts.hasFixture,
    isDemo: opts.isDemo,
  })
  if (!run) return { session: null, skipped: true, baseline: opts.lastBaseline }

  const playersParam = new URLSearchParams(opts.search ?? location.search).get('players')
  const playersNeeded: 1 | 2 = playersParam === '2' ? 2 : 1

  let state: ReadyCheckState | null = createReadyCheck(
    {
      framing: framingForChoice(opts.choice),
      playersNeeded,
      // Soften "step closer" for laptop / small-room framing (roadmap PR 3.2).
      beginner: true,
      familyPlayers: opts.familyPlayers.map((p) => ({ id: p.id, name: p.name })),
      activePlayerId: opts.activePlayerId,
    },
    // Always wall-clock so fixture timeScale cannot invent a "future" baseline.
    performance.now(),
    { lastBaseline: opts.lastBaseline },
  )

  if (state.phase === 'done') {
    return { session: null, skipped: true, baseline: state.baseline }
  }

  let mount: ReadyCheckMount | null = mountReadyCheck(opts.host, {
    onAcceptPrivacy: () => {
      acceptPrivacy()
      if (state) {
        state = acceptPrivacyPhase(state)
        mount?.update(state)
      }
    },
  })
  mount.update(state)

  const session: ReadySession = {
    getState: () => state,
    onFrame: (input) => {
      if (!state || state.phase === 'done') return false
      if (state.phase !== 'privacy') {
        drawFramingSilhouette(input.ctx, input.width, input.height, state.config.framing)
      }
      const luma = input.isFixture ? 0.5 : meanVideoLuma(input.video) ?? undefined
      // Pose landmarks are normalized 0..1 — keep aspect=1 so left/right limits stay symmetric.
      state = tickReadyCheck(state, {
        nowMs: performance.now(),
        poses: input.poses,
        meanLuma: luma,
        aspect: 1,
      })
      mount?.update(state)
      return state.phase === 'done'
    },
    handleKey: (key, code) => {
      if (!state || state.phase === 'done') return 'ignore'
      if (key === 'Escape') return 'ignore'
      if (key !== 'Enter' && code !== 'Space') return 'handled'
      if (state.phase === 'privacy') {
        acceptPrivacy()
        state = acceptPrivacyPhase(state)
        mount?.update(state)
        return 'handled'
      }
      if (state.phase === 'raise-hand') {
        state = confirmRaiseHand(state, performance.now())
        mount?.update(state)
        return state.phase === 'done' ? 'done' : 'handled'
      }
      return 'handled'
    },
    destroy: () => {
      mount?.destroy()
      mount = null
      state = null
    },
  }

  return { session, skipped: false, baseline: null }
}

export function sessionBaselineOf(session: ReadySession | null): Baseline | null {
  return session?.getState()?.baseline ?? null
}
