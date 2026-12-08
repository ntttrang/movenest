import fs from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

const ARTIFACTS = '/opt/cursor/artifacts'

/**
 * Every Games carousel activity (plus Squats control) must run from
 * **Try demo pose** with no webcam. Asserts the demo stream loads, the
 * misleading camera-permission copy is gone, the pose loop advances
 * (FPS or HUD leaves Ready), and catalog prefetch does not throw.
 */
const DEMO_PLAYABLES: Array<{ key: string; path: string; hudReady?: RegExp }> = [
  { key: 'exercise:squat', path: '/#/play/exercise:squat', hudReady: /Depth|Go lower|Good rep/i },
  { key: 'game:touch-targets', path: '/#/play/game:touch-targets', hudReady: /Touch the orbs|hits|misses/i },
  { key: 'game:duck-jump', path: '/#/play/game:duck-jump', hudReady: /Stand still|Duck|Jump|cleared/i },
  { key: 'game:dumpling-catch', path: '/#/play/game%3Adumpling-catch', hudReady: /Hands|catch|dumpling|missed|pts/i },
  { key: 'game:jelly-bonk', path: '/#/play/game%3Ajelly-bonk', hudReady: /Bonk|popped|jellyfish/i },
  { key: 'game:statue-stop', path: '/#/play/game%3Astatue-stop', hudReady: /Dance|Freeze|Still|statue/i },
  { key: 'game:rain-maker', path: '/#/play/game%3Arain-maker', hudReady: /Squat|cloud|flower|Rain/i },
  { key: 'game:pancake-stack', path: '/#/play/game%3Apancake-stack', hudReady: /Duck|stack|Pancake/i },
  { key: 'game:dragon-paddle', path: '/#/play/game%3Adragon-paddle', hudReady: /Paddle|Dragon/i },
  { key: 'game:lantern-keeper', path: '/#/play/game%3Alantern-keeper', hudReady: /lantern|Open|Keep/i },
  { key: 'game:chefs-order', path: '/#/play/game%3Achefs-order', hudReady: /Chef|order|Chop|Stir/i },
  { key: 'game:ufo-weave', path: '/#/play/game%3Aufo-weave', hudReady: /Duck|weave|UFO/i },
  { key: 'game:comet-patrol', path: '/#/play/game%3Acomet-patrol', hudReady: /Jog|recharge|Wave|ammo|Comet/i },
  { key: 'game:rooftop-rush', path: '/#/play/game%3Arooftop-rush', hudReady: /m\b|Rooftop|Stumble|Kip|Tock/i },
]

async function shot(page: Page, name: string) {
  if (!fs.existsSync(ARTIFACTS)) return
  await page.screenshot({ path: `${ARTIFACTS}/${name}`, fullPage: true })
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
    await expect
      .poll(async () => (await page.locator('#player-cards').innerText()) ?? '', {
        timeout: 90_000,
      })
      .toMatch(/Bonk|popped/i)
    expect(pageErrors.filter((e) => /Catalog games run through/i.test(e))).toEqual([])
    await shot(page, 'demo-pose-safari-stuck-currentTime.png')
  })

  for (const game of DEMO_PLAYABLES) {
    test(`${game.key} runs from Try demo pose`, async ({ page }) => {
      const pageErrors: string[] = []
      page.on('pageerror', (err) => pageErrors.push(String(err)))

      await page.goto(game.path)
      const demo = page.getByRole('button', { name: 'Try demo pose' })
      await expect(demo).toBeVisible({ timeout: 15_000 })
      await demo.click()

      // Must not leave the user on camera-permission copy for a demo stream.
      await expect
        .poll(async () => (await page.locator('#status').textContent()) ?? '', {
          timeout: 90_000,
        })
        .not.toMatch(/Waiting for camera permission/i)

      // Pose loop advances: FPS counter or HUD leaves the idle Ready card cue.
      await expect
        .poll(
          async () => {
            const fps = (await page.locator('#fps').textContent()) ?? ''
            const hud = (await page.locator('#player-cards').innerText()) ?? ''
            const fpsN = Number((fps.match(/FPS\s+(\d+)/) || [])[1] ?? 0)
            const leftReady = game.hudReady ? game.hudReady.test(hud) : !/\bReady\b/.test(hud)
            return fpsN >= 1 || leftReady
          },
          { timeout: 90_000 },
        )
        .toBe(true)

      expect(
        pageErrors.filter((e) => /Catalog games run through the activity runtime/i.test(e)),
      ).toEqual([])

      const slug = game.key.replace(/[^a-z0-9-]+/gi, '-')
      await shot(page, `demo-pose-after-${slug}.png`)
    })
  }
})
