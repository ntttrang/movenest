import fs from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

const ARTIFACTS = '/opt/cursor/artifacts'

async function shot(page: Page, name: string) {
  if (!fs.existsSync(ARTIFACTS)) return
  await page.screenshot({ path: `${ARTIFACTS}/${name}`, fullPage: true })
}

/**
 * Smoke: home carousel + fixture-camera play flows. Fixture mode is
 * deterministic (no MediaPipe); demo-pose proves self-hosted WASM loads.
 */

const repsText = (page: Page) => page.locator('#player-cards .player-reps').first().textContent()

async function waitForHome(page: Page) {
  await expect(page.getByRole('listbox', { name: 'Games' })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.home-card').first()).toBeVisible()
}

test.describe('MoveNest smoke', () => {
  test('carousel home renders Games and Workouts', async ({ page }) => {
    await page.goto('/#/')
    await waitForHome(page)
    await expect(page.locator('.brand').first()).toHaveText('MoveNest')
    await expect(page.getByRole('listbox', { name: 'Workouts' })).toBeVisible()
    await expect(page.getByRole('option', { name: /Dumpling Catch/i }).first()).toBeVisible()
    await expect(page.getByRole('option', { name: /Nest Party/i }).first()).not.toHaveClass(/is-locked/)
    await expect(page.getByRole('option', { name: /Touch Targets/i })).toHaveCount(0)
    await expect(page.getByRole('option', { name: /Comet Patrol/i })).toHaveCount(0)
    await expect(page.getByRole('option', { name: /Reverse Lunge/i })).toHaveCount(0)
    await shot(page, 'phase4-home-carousel.png')
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('option', { name: /Dumpling Catch/i }).first()).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  test('keyboard select opens a playable card', async ({ page }) => {
    await page.goto('/#/')
    await waitForHome(page)
    // Games[0] is Nest Party; move to Dumpling Catch (index 1).
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('option', { name: /Dumpling Catch/i }).first()).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/play\/game%3Adumpling-catch|#\/play\/game:dumpling-catch/)
    await expect(page.getByRole('button', { name: 'Try demo pose' })).toBeVisible({
      timeout: 15_000,
    })
  })

  test('hand-hover dwell selects a playable card', async ({ page }) => {
    await page.goto('/#/')
    await waitForHome(page)
    // Drive InputRouter dwell via the home test hook (fixture-mode stand-in).
    await page.evaluate(async () => {
      const home = (
        window as unknown as {
          __movenestHome?: {
            tickHands: (now: number, hands: Array<{ x: number; y: number }>) => void
          }
        }
      ).__movenestHome
      if (!home) throw new Error('__movenestHome missing')
      const shell = document.querySelector('#home-shell')
      const card = document.querySelector<HTMLElement>('[data-card-key="game:dumpling-catch"]')
      if (!shell || !card) throw new Error('home card missing')
      const shellBox = shell.getBoundingClientRect()
      const r = card.getBoundingClientRect()
      const hand = {
        x: (r.left + r.width / 2 - shellBox.left) / shellBox.width,
        y: (r.top + r.height / 2 - shellBox.top) / shellBox.height,
      }
      const t0 = performance.now()
      for (let t = 0; t <= 1400; t += 100) {
        home.tickHands(t0 + t, [hand])
        await new Promise((r) => setTimeout(r, 16))
      }
    })
    await expect(page).toHaveURL(/#\/play\/game%3Adumpling-catch|#\/play\/game:dumpling-catch/, {
      timeout: 10_000,
    })
  })

  test('home carousel has listbox semantics (a11y smoke)', async ({ page }) => {
    await page.goto('/#/')
    await waitForHome(page)
    const games = page.getByRole('listbox', { name: 'Games' })
    await expect(games).toHaveAttribute('aria-activedescendant', /games-card-/)
    const options = games.getByRole('option')
    await expect(options.first()).toHaveAttribute('aria-selected', 'true')
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'false')
    // Focused card is the only tab stop in the track.
    await expect(options.first()).toHaveAttribute('tabindex', '0')
    await expect(options.nth(1)).toHaveAttribute('tabindex', '-1')
  })

  test('fixture camera counts squat reps', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=2')
    await expect(page.locator('#mode-badge')).toContainText(/Fixture/i, { timeout: 15_000 })
    await expect
      .poll(async () => Number(await repsText(page)), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(2)
  })

  test('round summary, activity switch and a single saved session', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=16')
    await expect(page.locator('#mode-badge')).toContainText(/Fixture/i, { timeout: 15_000 })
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
    await page.goto('/#/play/exercise:squat')
    await expect(page.getByRole('button', { name: 'Try demo pose' })).toBeVisible({
      timeout: 15_000,
    })
    await page.getByRole('button', { name: 'Try demo pose' }).click()
    await expect(page.locator('#player-cards .player-angle').first()).toContainText('Depth', {
      timeout: 90_000,
    })
    expect(requested.some((u) => u.includes('/vendor/mediapipe/pose_landmarker_lite.task'))).toBe(true)
    expect(requested.some((u) => u.includes('/vendor/mediapipe/wasm/'))).toBe(true)
    expect(requested.filter((u) => /jsdelivr|storage\.googleapis\.com\/mediapipe/.test(u))).toEqual([])
  })

  test('family route shows leaderboard panel', async ({ page }) => {
    await page.goto('/#/family')
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByRole('heading', { name: 'Session history' })).toBeVisible()
  })

  test('coach route shows AI coach panel', async ({ page }) => {
    await page.goto('/#/coach')
    await expect(page.getByRole('heading', { name: 'AI Coach' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByRole('button', { name: 'Get report' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Demo family' })).toBeVisible()
  })

  test('Ready Check runs on fixture when ready=1', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('movenest.privacyAccepted', '1')
      } catch {
        /* ignore */
      }
    })
    await page.goto('/?camera=fixture:standing&timeScale=8&ready=1#/play/exercise:squat')
    await expect(page.locator('#ready-check')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('#ready-check-title')).toBeVisible()
    // Standing fixture should pass framing and reach raise-hand / calibrating.
    await expect
      .poll(async () => (await page.locator('#ready-check-title').textContent()) ?? '', {
        timeout: 20_000,
      })
      .toMatch(/Calibrating|Ready\?|Find your frame/)
    // Accessibility confirm during raise-hand (fixture has no raised wrist).
    await expect
      .poll(async () => {
        const title = (await page.locator('#ready-check-title').textContent()) ?? ''
        if (/Ready\?/.test(title)) {
          await page.keyboard.press('Enter')
          return 'confirmed'
        }
        return title
      }, { timeout: 25_000 })
      .toBe('confirmed')
    // Enter must dismiss the gate — not just fire without effect.
    await expect(page.locator('#ready-check')).toBeHidden({ timeout: 10_000 })
    await expect(page.locator('#mode-badge')).toContainText(/Fixture/i, { timeout: 20_000 })
  })

  test('Nest Party reaches the podium on a two-player fixture', async ({ page }) => {
    await page.goto('/?camera=fixture:duo&timeScale=24&partyRounds=3&partySeed=2#/party')
    await expect(page.locator('#party-podium')).toBeVisible({ timeout: 45_000 })
    await expect(page.locator('#party-podium')).toContainText(/Kip/)
    await expect(page.locator('#party-podium')).toContainText(/Pia/)
    await expect(page.locator('#history')).toContainText(/Nest Party/, { timeout: 10_000 })
    await shot(page, 'phase4-party-podium.png')
  })

  test('Mountain outline turns green limb by limb on a standing fixture', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=8#/play/pose%3Amountain')
    const torso = page.locator('#yoga-outline [data-seg="torso"]')
    await expect(torso).toHaveAttribute('data-match', '1', { timeout: 20_000 })
    await expect(page.locator('#yoga-outline [data-seg="left-thigh"]')).toHaveAttribute('data-match', '1')
    await shot(page, 'phase5-mountain-outline.png')
  })

  test('Wake-Up Five reaches the summary on a squat fixture', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=4&blockMs=2000#/play/workout%3Awake-up-five')
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('#round-summary')).toContainText(/Wake-Up Five/)
    await expect(page.locator('#history')).toContainText(/Wake-Up Five/)
    await expect(page.locator('#history')).toContainText(/Jumping Jack|Squat/)
    await shot(page, 'phase6-wakeup-summary.png')
  })

  test('Rooftop Rush finishes against Tock and with two players', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=16#/play/game%3Arooftop-rush')
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('#round-summary')).toContainText(/Rooftop Rush|Kip/)
    await expect(page.locator('#history')).toContainText(/Rooftop Rush/)
    await shot(page, 'phase8-rooftop-summary.png')

    await page.goto('/?camera=fixture:duo&timeScale=16#/play/game%3Arooftop-rush')
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
  })

  test('Moon Breath finishes the box breath with nobody required to match a pose', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=32&breath=kids#/play/flow%3Amoon-breath')
    await expect(page.locator('#moon-phase')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
    await shot(page, 'phase11-moon-breath.png')
  })

  test('hidden Rain Maker still plays with ?showHidden=1', async ({ page }) => {
    await page.goto('/?camera=fixture:squat&timeScale=16&showHidden=1#/play/game%3Arain-maker')
    await expect(page.locator('#rain-flowers')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('#round-summary')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('#history')).toContainText(/Rain Maker/)
    await shot(page, 'phase10-rain-summary.png')
  })

  test('phone camera page takes a code and local pairing shows a QR on this server', async ({ page }) => {
    await page.goto('/?code=123456#/phone')
    await expect(page.getByRole('heading', { name: 'Phone camera' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByLabel('Code')).toHaveValue('123456')
    await expect(page.getByText('Keep this page open. The laptop is using this phone as the camera.')).toHaveCount(0)
    await shot(page, 'phase13-phone.png')

    await page.goto('/?camera=fixture:standing&timeScale=1#/play/exercise:squat')
    const phone = page.getByRole('button', { name: 'Use phone camera' })
    await expect(phone).toBeVisible({ timeout: 15_000 })
    await phone.click()
    const dialog = page.getByRole('dialog', { name: 'Use phone camera' })
    const qr = dialog.getByRole('img', { name: 'Pairing QR code' })
    await expect(qr).toBeVisible({ timeout: 15_000 })
    const url = await qr.getAttribute('data-phone-url')
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?code=\d{6}#\/phone$/)
    await expect(dialog).not.toContainText(/Sign in/)
    await shot(page, 'phase13-phone-local-qr.png')
  })

  test('laptop Use phone camera shows a scannable QR for the pairing URL', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=1&phoneQr=1#/play/exercise:squat')
    const phone = page.getByRole('button', { name: 'Use phone camera' })
    await expect(phone).toBeVisible({ timeout: 15_000 })
    await phone.click()
    const dialog = page.getByRole('dialog', { name: 'Use phone camera' })
    const qr = dialog.getByRole('img', { name: 'Pairing QR code' })
    await expect(qr).toBeVisible({ timeout: 15_000 })
    const url = await qr.getAttribute('data-phone-url')
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?code=\d{6}#\/phone$/)
    await expect(dialog.locator('.phone-code')).toHaveText(/\d{6}/)
    await expect(dialog.locator('.phone-link')).toContainText(url ?? '')
    await shot(page, 'phase13-phone-qr.png')
  })

  test('Escape from the phone QR dialog does not leave it stuck on Home', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=1&phoneQr=1#/play/exercise:squat')
    const phone = page.getByRole('button', { name: 'Use phone camera' })
    await expect(phone).toBeVisible({ timeout: 15_000 })
    await phone.click()
    const dialog = page.getByRole('dialog', { name: 'Use phone camera' })
    await expect(dialog.getByRole('img', { name: 'Pairing QR code' })).toBeVisible({ timeout: 15_000 })
    await expect(dialog.locator('.phone-code')).toHaveText(/\d{6}/)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox', { name: 'Games' })).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('dialog', { name: 'Use phone camera' })).toHaveCount(0)
  })

  test('a lost rooftop graphics context returns home', async ({ page }) => {
    await page.goto('/?camera=fixture:standing&timeScale=1#/play/game%3Arooftop-rush')
    const canvas = page.locator('#rooftop-canvas')
    await expect(canvas).toBeVisible({ timeout: 20_000 })
    await canvas.dispatchEvent('webglcontextlost')
    await expect(page.getByRole('listbox', { name: 'Games' })).toBeVisible({ timeout: 10_000 })
  })
})
