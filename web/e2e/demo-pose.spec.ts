import fs from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

const ARTIFACTS = '/opt/cursor/artifacts'

/**
 * Focused Games carousel activities (plus Squats control) must run from
 * **Try demo pose** with no webcam. Hidden arcade titles stay in code but are
 * not deep-linked unless `?showHidden=1`.
 */
const DEMO_PLAYABLES: Array<{
  key: string
  path: string
  hudPlaying: RegExp
  /** Dumpling Catch overhaul renames the button to Watch a demo (catch-bot). */
  demoButton?: string
}> = [
  { key: 'exercise:squat', path: '/#/play/exercise:squat', hudPlaying: /Depth|Go lower|Good rep/i },
  {
    key: 'game:dumpling-catch',
    path: '/#/play/game%3Adumpling-catch',
    hudPlaying: /Hands|catch|dumpling|missed|pts/i,
    demoButton: 'Watch a demo',
  },
  { key: 'game:jelly-bonk', path: '/#/play/game%3Ajelly-bonk', hudPlaying: /Bonk|popped/i },
  { key: 'game:statue-stop', path: '/#/play/game%3Astatue-stop', hudPlaying: /Dance|Freeze|Still|statue/i },
  { key: 'game:dragon-paddle', path: '/#/play/game%3Adragon-paddle', hudPlaying: /Paddle|Dragon/i },
  {
    key: 'game:rooftop-rush',
    path: '/#/play/game%3Arooftop-rush',
    hudPlaying: /m\b|Rooftop|Stumble|Kip|Tock/i,
  },
]

const HIDDEN_DEMO_KEYS = [
  'game:touch-targets',
  'game:duck-jump',
  'game:rain-maker',
  'game:pancake-stack',
  'game:lantern-keeper',
  'game:chefs-order',
  'game:ufo-weave',
  'game:comet-patrol',
] as const

async function shot(page: Page, name: string) {
  if (!fs.existsSync(ARTIFACTS)) return
  await page.screenshot({ path: `${ARTIFACTS}/${name}`, fullPage: true })
}

function fpsOf(text: string | null): number {
  return Number((text ?? '').match(/FPS\s+(\d+)/)?.[1] ?? 0)
}

/** Status empty (ready) + HUD left Ready + FPS ticking on two samples ~1s apart. */
async function assertDemoLoopRunning(page: Page, hudPlaying: RegExp) {
  await expect
    .poll(async () => (await page.locator('#status').textContent()) ?? '', { timeout: 90_000 })
    .toBe('')

  await expect
    .poll(async () => (await page.locator('#player-cards').innerText()) ?? '', { timeout: 90_000 })
    .toMatch(hudPlaying)

  // Two spaced FPS samples — a stalled loop after the first HUD paint fails this.
  await expect
    .poll(async () => fpsOf(await page.locator('#fps').textContent()), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(1)
  const first = fpsOf(await page.locator('#fps').textContent())
  await page.waitForTimeout(1100)
  const second = fpsOf(await page.locator('#fps').textContent())
  expect(first).toBeGreaterThanOrEqual(1)
  expect(second).toBeGreaterThanOrEqual(1)
}

test.describe('Try demo pose — every game', () => {
  test('Safari-like stuck currentTime still advances Jelly Bonk', async ({ page }) => {
    // Reproduce the WebKit failure mode: canvas.captureStream leaves currentTime at 0.
    await page.addInitScript(() => {
      const proto = HTMLVideoElement.prototype
      Object.defineProperty(proto, 'currentTime', {
        configurable: true,
        get() {
          return 0
        },
        set() {
          /* ignore — stay stuck */
        },
      })
    })
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(String(err)))
    await page.goto('/#/play/game%3Ajelly-bonk')
    await page.getByRole('button', { name: 'Try demo pose' }).click()
    await assertDemoLoopRunning(page, /Bonk|popped/i)
    expect(pageErrors.filter((e) => /Catalog games run through/i.test(e))).toEqual([])
    await shot(page, 'demo-pose-safari-stuck-currentTime.png')
  })

  for (const game of DEMO_PLAYABLES) {
    test(`${game.key} runs from Try demo pose`, async ({ page }) => {
      const pageErrors: string[] = []
      page.on('pageerror', (err) => pageErrors.push(String(err)))

      await page.goto(game.path)
      const demoLabel = game.demoButton ?? 'Try demo pose'
      const demo = page.getByRole('button', { name: demoLabel })
      await expect(demo).toBeVisible({ timeout: 15_000 })
      await demo.click()

      // Must not leave the user on camera-permission / loading copy.
      await expect
        .poll(async () => (await page.locator('#status').textContent()) ?? '', {
          timeout: 90_000,
        })
        .not.toMatch(/Waiting for camera permission|Loading demo pose|Loading demo…/i)

      await assertDemoLoopRunning(page, game.hudPlaying)

      expect(
        pageErrors.filter((e) => /Catalog games run through the activity runtime/i.test(e)),
      ).toEqual([])

      const slug = game.key.replace(/[^a-z0-9-]+/gi, '-')
      await shot(page, `demo-pose-after-${slug}.png`)
    })
  }

  test('hidden games redirect home without Try demo pose', async ({ page }) => {
    for (const key of HIDDEN_DEMO_KEYS) {
      await page.goto(`/#/play/${encodeURIComponent(key)}`)
      await expect(page.getByRole('listbox', { name: 'Games' })).toBeVisible({ timeout: 15_000 })
      await expect(page.getByRole('button', { name: 'Try demo pose' })).toHaveCount(0)
    }
  })
})
