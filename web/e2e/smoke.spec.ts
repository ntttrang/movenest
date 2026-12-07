import { test, expect, type Page } from '@playwright/test'

/**
 * Smoke: fixture-camera flows are deterministic (no MediaPipe); the single
 * demo-pose test proves the self-hosted WASM + model load and a skeleton draws.
 */

const repsText = (page: Page) => page.locator('#player-cards .player-reps').first().textContent()

test.describe('MoveNest smoke', () => {
  test('home shell renders', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.brand')).toHaveText('MoveNest')
    await expect(page.getByRole('button', { name: 'Try demo pose' })).toBeVisible()
    await expect(page.locator('#overlay')).toBeVisible()
  })

  test('fixture camera counts squat reps', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=2')
    await expect(page.locator('#mode-badge')).toContainText(/Fixture/i)
    await expect
      .poll(async () => Number(await repsText(page)), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(2)
  })

  test('round summary, activity switch and a single saved session', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=16')
    await page.keyboard.press('2')
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('#history li')).toHaveCount(1)

    await page.locator('#btn-summary-close').click()
    await page.keyboard.press('1')
    await expect(page.locator('#activity-hint')).toContainText('Squats', { timeout: 15_000 })
    await expect(page.locator('#history li')).toHaveCount(1)
  })

  test('Try demo pose loads self-hosted MediaPipe and draws a skeleton', async ({ page }) => {
    const requested: string[] = []
    page.on('request', (r) => requested.push(r.url()))
    await page.goto('/')
    await page.getByRole('button', { name: 'Try demo pose' }).click()
    await expect(page.locator('#player-cards .player-angle').first()).toContainText('Depth', {
      timeout: 90_000,
    })
    expect(requested.some((u) => u.includes('/vendor/mediapipe/pose_landmarker_lite.task'))).toBe(true)
    expect(requested.some((u) => u.includes('/vendor/mediapipe/wasm/'))).toBe(true)
    expect(requested.filter((u) => /jsdelivr|storage\.googleapis\.com\/mediapipe/.test(u))).toEqual([])
  })
})
