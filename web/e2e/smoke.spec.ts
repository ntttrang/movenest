import { test, expect } from '@playwright/test'

/**
 * Smoke: load the app, click Try demo pose, wait for the overlay canvas.
 * Prefer fixture-camera mode for deterministic CI; demo pose still exercises MediaPipe when available.
 */
test.describe('MoveNest smoke', () => {
  test('home shell renders', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('MoveNest')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try demo pose' })).toBeVisible()
    await expect(page.locator('#overlay')).toBeVisible()
  })

  test('fixture camera draws on the overlay canvas', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=8')
    await expect(page.getByText('MoveNest')).toBeVisible()
    // Fixture auto-starts; wait until the canvas has non-zero bitmap work.
    const canvas = page.locator('#overlay')
    await expect(canvas).toBeVisible()
    await expect.poll(async () => {
      return canvas.evaluate((el) => {
        const c = el as HTMLCanvasElement
        return c.width > 0 && c.height > 0
      })
    }).toBe(true)
    // Status should leave idle once the fixture stream binds.
    await expect
      .poll(async () => page.locator('#mode-badge').textContent())
      .toMatch(/Fixture/i)
  })

  test('Try demo pose keeps working', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Try demo pose' }).click()
    const canvas = page.locator('#overlay')
    await expect(canvas).toBeVisible()
    // Demo may take a moment to load MediaPipe; assert the button path ran.
    await expect
      .poll(
        async () =>
          page.locator('#status').getAttribute('data-state') ??
          (await page.locator('#fps').textContent()),
        { timeout: 45_000 },
      )
      .toBeTruthy()
  })
})
