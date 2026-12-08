import type { SlotHud } from '../../../engine/activity'
import type { Slot, SlotInfo } from '../../../engine/types'

export interface RoundBits {
  startedAt: number
  durationMs: number
  points: [number, number]
  hits: [number, number]
  misses: [number, number]
  names: [string, string]
  colors: [string, string]
  slots: Slot[]
}

export function blankRound(
  slots: readonly SlotInfo[],
  nowMs: number,
  durationMs: number,
): RoundBits {
  const points: [number, number] = [0, 0]
  const hits: [number, number] = [0, 0]
  const misses: [number, number] = [0, 0]
  const names: [string, string] = ['Kip', 'Pia']
  const colors: [string, string] = ['#3dd6c6', '#ff8c5a']
  const played: Slot[] = []
  for (const s of slots) {
    played.push(s.slot)
    names[s.slot] = s.name
    colors[s.slot] = s.color
  }
  return { startedAt: nowMs, durationMs, points, hits, misses, names, colors, slots: played }
}

export function roundHud(state: RoundBits, cue: string): SlotHud[] {
  return state.slots.map((slot) => ({
    label: state.names[slot] ?? 'Kip',
    primary: `${state.points[slot] ?? 0} pts`,
    cue,
    color: state.colors[slot] ?? '#7ad7ff',
  }))
}

export function roundOver(state: RoundBits, nowMs: number): boolean {
  return nowMs - state.startedAt >= state.durationMs
}

/** Status chip on the stage. No-op under node tests. */
export function paintChip(id: string, text: string): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let el = document.getElementById(id)
  if (!el) {
    el = document.createElement('p')
    el.id = id
    el.className = 'minigame-chip'
    stage.appendChild(el)
  }
  el.textContent = text
}
