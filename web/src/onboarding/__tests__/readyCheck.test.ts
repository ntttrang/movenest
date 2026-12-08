import { describe, expect, it } from 'vitest'
import { standingPose, blankPose } from '@movenest/shared'
import {
  acceptPrivacyPhase,
  assignLobbySlot,
  createReadyCheck,
  shouldSkipReadyCheck,
  tickReadyCheck,
  READY_SKIP_MS,
  CALIBRATION_STILL_MS,
} from '../readyCheck'
import { isHandRaised } from '../raiseHand'
import { hasAcceptedPrivacy, acceptPrivacy } from '../privacy'
import type { Baseline } from '../../engine/types'
import { LM } from '../../engine/landmarks'

function raiseHand(pose: ReturnType<typeof standingPose>) {
  const next = pose.map((p) => ({ ...p }))
  const ls = next[LM.LEFT_SHOULDER]!
  next[LM.LEFT_WRIST] = { ...ls, y: ls.y - 0.2, visibility: 1 }
  return next
}

function shiftPose(pose: ReturnType<typeof standingPose>, dx: number, scaleY = 1) {
  return pose.map((p) => ({
    ...p,
    x: p.x + dx,
    y: 0.5 + (p.y - 0.5) * scaleY,
  }))
}

describe('privacy flag', () => {
  it('stores acceptance in a Storage stub', () => {
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v)
      },
    }
    expect(hasAcceptedPrivacy(storage)).toBe(false)
    acceptPrivacy(storage)
    expect(hasAcceptedPrivacy(storage)).toBe(true)
  })
})

describe('raise hand', () => {
  it('detects a wrist above the shoulder', () => {
    expect(isHandRaised(standingPose())).toBe(false)
    expect(isHandRaised(raiseHand(standingPose()))).toBe(true)
  })
})

describe('Ready Check machine', () => {
  const cfg = { framing: 'full-body' as const, playersNeeded: 1 as const }

  it('starts on privacy until accepted', () => {
    let s = createReadyCheck(cfg, 0, { privacyAccepted: false })
    expect(s.phase).toBe('privacy')
    s = acceptPrivacyPhase(s)
    expect(s.phase).toBe('framing')
  })

  it('skips when baseline is fresh', () => {
    const baseline: Baseline = {
      L0: 0.25,
      W0: 0.18,
      hipY: 0.6,
      shoulderY: 0.35,
      noseY: 0.2,
      kneeY: [0.75, 0.75],
      capturedAtMs: 1_000,
    }
    expect(shouldSkipReadyCheck(baseline, 1_000 + READY_SKIP_MS - 1)).toBe(true)
    expect(shouldSkipReadyCheck(baseline, 1_000 + READY_SKIP_MS + 1)).toBe(false)
    const s = createReadyCheck(cfg, 1_000 + 10_000, {
      privacyAccepted: true,
      lastBaseline: baseline,
    })
    expect(s.phase).toBe('done')
  })

  it('rejects future baselines from scaled clocks', () => {
    const baseline: Baseline = {
      L0: 0.25,
      W0: 0.18,
      hipY: 0.6,
      shoulderY: 0.35,
      noseY: 0.2,
      kneeY: [0.75, 0.75],
      capturedAtMs: 50_000,
    }
    expect(shouldSkipReadyCheck(baseline, 1_000)).toBe(false)
  })

  it('surfaces dark / off-center / sideways framing messages', () => {
    expect(
      tickReadyCheck(createReadyCheck(cfg, 0, { privacyAccepted: true }), {
        nowMs: 0,
        poses: [standingPose()],
        meanLuma: 0.1,
      }).messages,
    ).toContain('more light')

    const leftMsg = tickReadyCheck(createReadyCheck(cfg, 0, { privacyAccepted: true }), {
      nowMs: 0,
      poses: [shiftPose(standingPose(), -0.45)],
      meanLuma: 0.5,
    }).messages
    expect(leftMsg.some((m) => /step/.test(m))).toBe(true)

    const side = tickReadyCheck(
      createReadyCheck(
        { framing: 'side-floor', playersNeeded: 1 },
        0,
        { privacyAccepted: true },
      ),
      { nowMs: 0, poses: [standingPose()], meanLuma: 0.5 },
    )
    expect(side.messages).toContain('turn sideways')
  })

  it('retries calibration when the frame empties', () => {
    let s = createReadyCheck(cfg, 0, { privacyAccepted: true })
    const stand = standingPose()
    s = tickReadyCheck(s, { nowMs: 0, poses: [stand], meanLuma: 0.5 })
    expect(s.phase).toBe('calibrating')
    s = tickReadyCheck(s, { nowMs: 100, poses: [undefined], meanLuma: 0.5 })
    expect(s.phase).toBe('framing')
    expect(s.message).toMatch(/frame|outline|step|Come back/i)
  })

  it('calibrates while still, then waits for a raised hand', () => {
    let s = createReadyCheck(cfg, 0, { privacyAccepted: true })
    const stand = standingPose()
    s = tickReadyCheck(s, { nowMs: 0, poses: [stand], meanLuma: 0.5 })
    expect(s.phase).toBe('calibrating')

    // Feed still samples past the threshold.
    for (let t = 50; t <= CALIBRATION_STILL_MS + 800; t += 50) {
      s = tickReadyCheck(s, { nowMs: t, poses: [stand], meanLuma: 0.5 })
    }
    expect(s.phase).toBe('raise-hand')
    expect(s.baseline).not.toBeNull()

    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 900,
      poses: [raiseHand(stand)],
      meanLuma: 0.5,
    })
    // needs 250 ms hold
    expect(s.phase).toBe('raise-hand')
    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 1200,
      poses: [raiseHand(stand)],
      meanLuma: 0.5,
    })
    expect(s.phase).toBe('done')
  })

  it('2P lobby waits for both players then finishes', () => {
    let s = createReadyCheck(
      {
        framing: 'full-body',
        playersNeeded: 2,
        familyPlayers: [
          { id: 'a', name: 'Ada' },
          { id: 'b', name: 'Bo' },
        ],
        activePlayerId: 'a',
      },
      0,
      { privacyAccepted: true },
    )
    // Jump to lobby via done-ish path: craft state after raise-hand.
    const stand = standingPose()
    s = tickReadyCheck(s, { nowMs: 0, poses: [stand], meanLuma: 0.5 })
    for (let t = 50; t <= CALIBRATION_STILL_MS + 800; t += 50) {
      s = tickReadyCheck(s, { nowMs: t, poses: [stand], meanLuma: 0.5 })
    }
    const raised = raiseHand(stand)
    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 900,
      poses: [raised],
      meanLuma: 0.5,
    })
    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 1200,
      poses: [raised],
      meanLuma: 0.5,
    })
    expect(s.phase).toBe('lobby')
    expect(s.slots[0]?.name).toBe('Ada')

    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 1300,
      poses: [stand],
      meanLuma: 0.5,
    })
    expect(s.phase).toBe('lobby')

    const p2 = shiftPose(stand, 0.25)
    s = tickReadyCheck(s, {
      nowMs: CALIBRATION_STILL_MS + 1400,
      poses: [stand, p2],
      meanLuma: 0.5,
    })
    expect(s.phase).toBe('done')

    s = assignLobbySlot(
      { ...s, phase: 'lobby' },
      1,
      { id: 'b', name: 'Bo' },
    )
    expect(s.slots[1]?.name).toBe('Bo')
  })

  it('does not finalize baseline from an empty pose', () => {
    const empty = blankPose(0)
    let s = createReadyCheck(cfg, 0, { privacyAccepted: true })
    s = tickReadyCheck(s, { nowMs: 0, poses: [empty], meanLuma: 0.5 })
    expect(s.phase).toBe('framing')
    expect(s.baseline).toBeNull()
  })
})
