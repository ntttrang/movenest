import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ARTIFACTS = '/opt/cursor/artifacts'
const SHOWCASE = path.join(ROOT, 'docs/plans/showcase')
const KENNEY = path.join(ROOT, 'docs/plans/showcase/kenney')

async function shot(page: Page, name: string, dirs: string[] = [ARTIFACTS, SHOWCASE, KENNEY]) {
  for (const dir of dirs) {
    const dest = path.join(dir, name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    await page.screenshot({ path: dest, fullPage: true })
  }
}

test.describe('Dumpling Catch showcase', () => {
  test('home does not fetch Kenney game assets before play', async ({ page }) => {
    const assetHits: string[] = []
    page.on('request', (req) => {
      const u = req.url()
      if (/\.(webp|ogg)(\?|$)/i.test(u) && /\/assets\//.test(u)) assetHits.push(u)
    })
    await page.goto('/')
    await expect(page.locator('#home-shell, .home-shell, .carousel-track').first()).toBeVisible({
      timeout: 20_000,
    })
    await page.waitForTimeout(1500)
    expect(assetHits, assetHits.join('\n')).toEqual([])
  })

  test('intro → practice → play with smooth fps and demo mode', async ({ page }) => {
    test.setTimeout(120_000)
    const pageErrors: string[] = []
    const failed: string[] = []
    page.on('pageerror', (err) => pageErrors.push(String(err)))
    page.on('response', (res) => {
      if (res.status() === 404 && /\.(webp|ogg|woff2|json)/i.test(res.url())) failed.push(res.url())
    })

    await page.goto(
      '/?camera=fixture:catch-bot&slowDetect=150#/play/game%3Adumpling-catch',
    )

    await expect(page.getByRole('button', { name: 'Watch a demo' })).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.locator('#auth-details')).toBeVisible()
    await expect(page.locator('#stage')).toBeVisible()

    // Fixture auto-starts when ?camera=fixture:*
    await expect
      .poll(async () => (await page.locator('#player-cards').innerText()) ?? '', {
        timeout: 90_000,
      })
      .toMatch(/pts|hands|catch|Great|Show/i)

    await expect(page.locator('#stage')).toHaveAttribute('data-art-ready', '1', { timeout: 30_000 })
    await shot(page, 'dumpling-showcase-intro-or-play.png')

    await expect
      .poll(
        async () => {
          const fps = await page.evaluate(() => (window as unknown as { __movenestFps?: number }).__movenestFps ?? 0)
          return fps
        },
        { timeout: 60_000 },
      )
      .toBeGreaterThanOrEqual(50)

    await expect
      .poll(async () => (await page.locator('#player-cards').innerText()) ?? '', {
        timeout: 90_000,
      })
      .toMatch(/[1-9]\d* pts|[1-9]\d* caught|[1-9] caught/i)

    await shot(page, 'dumpling-showcase-midplay.png')

    // Watch a demo banner + no saves
    const before = await page.evaluate(async () => {
      const keys = Object.keys(localStorage).filter((k) => k.includes('session') || k.includes('movenest'))
      return keys.length
    })
    await page.getByRole('button', { name: 'Watch a demo' }).click()
    await expect(page.locator('#demo-banner')).toBeVisible({ timeout: 15_000 })
    await shot(page, 'dumpling-showcase-demo-banner.png')
    await page.waitForTimeout(2000)
    const after = await page.evaluate(async () => {
      const keys = Object.keys(localStorage).filter((k) => k.includes('session'))
      return keys.length
    })
    expect(after).toBeLessThanOrEqual(before + 0)

    expect(pageErrors.filter((e) => /Catalog games run through/i.test(e))).toEqual([])
    expect(failed, failed.join('\n')).toEqual([])
  })

  test('records a ~25s demo video', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    await page.goto(
      '/?camera=fixture:catch-bot&slowDetect=50&timeScale=2#/play/game%3Adumpling-catch',
    )
    await expect(page.locator('#stage')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('#stage')).toHaveAttribute('data-art-ready', '1', { timeout: 30_000 })
    await page.waitForTimeout(25_000)
    await shot(page, 'dumpling-showcase-end.png')
    void testInfo
  })
})
