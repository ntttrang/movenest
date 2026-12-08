/** Lazy helpers for Dumpling Catch demo / pointer play (keeps entry slim). */

export async function openCatchBotFixture(seed = 7) {
  const { createCatchBotFixture } = await import('./dumplingPreview')
  return createCatchBotFixture(seed)
}

export async function openPointerFixture(
  getTarget: () => { x: number; y: number },
  stage: HTMLElement,
  pointerTarget: { x: number; y: number },
) {
  const onKey = (e: KeyboardEvent) => {
    const step = 0.02
    if (e.key === 'ArrowLeft') pointerTarget.x = Math.max(0.15, pointerTarget.x - step)
    if (e.key === 'ArrowRight') pointerTarget.x = Math.min(0.85, pointerTarget.x + step)
    if (e.key === 'ArrowUp') pointerTarget.y = Math.max(0.35, pointerTarget.y - step)
    if (e.key === 'ArrowDown') pointerTarget.y = Math.min(0.85, pointerTarget.y + step)
  }
  window.addEventListener('keydown', onKey)
  const onMove = (e: PointerEvent) => {
    const r = stage.getBoundingClientRect()
    pointerTarget.x = Math.min(0.9, Math.max(0.1, (e.clientX - r.left) / r.width))
    pointerTarget.y = Math.min(0.9, Math.max(0.35, (e.clientY - r.top) / r.height))
  }
  stage.addEventListener('pointermove', onMove)
  const { createPointerFixture } = await import('./dumplingPreview')
  const fixture = await createPointerFixture(getTarget)
  const prevStop = fixture.stop
  fixture.stop = () => {
    window.removeEventListener('keydown', onKey)
    stage.removeEventListener('pointermove', onMove)
    prevStop()
  }
  return fixture
}
