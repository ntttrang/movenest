import fs from 'node:fs'
import { expect, test } from '@playwright/test'

const ARTIFACTS = '/opt/cursor/artifacts'

/**
 * Guest preview has no config.json cloud ids, so Use phone camera talks to
 * the local /pair middleware. Both pages stay on 127.0.0.1 (a secure context);
 * the QR itself uses the LAN address, covered by the smoke assertion.
 */
test('laptop and phone page exchange a camera offer over local signaling', async ({ browser }) => {
  const laptopContext = await browser.newContext()
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    permissions: ['camera'],
  })
  const laptop = await laptopContext.newPage()
  const phone = await phoneContext.newPage()
  try {
    await laptop.goto('/?camera=fixture:standing&timeScale=1#/play/exercise:squat')
    await laptop.getByRole('button', { name: 'Use phone camera' }).click()
    const dialog = laptop.getByRole('dialog', { name: 'Use phone camera' })
    const qr = dialog.getByRole('img', { name: 'Pairing QR code' })
    await expect(qr).toBeVisible({ timeout: 15_000 })
    const code = (await dialog.locator('.phone-code').innerText()).trim()
    expect(code).toMatch(/^\d{6}$/)

    await phone.goto(`/?code=${code}#/phone`)
    await expect(phone.getByLabel('Code')).toHaveValue(code)
    await phone.getByRole('button', { name: 'Start phone camera' }).click()
    await expect(phone.locator('.phone-status')).toHaveText(
      'Keep this page open. The laptop is using this phone as the camera.',
      { timeout: 30_000 },
    )
    await expect(dialog.locator('.phone-status')).toHaveText('Connected. You can set the phone down.', {
      timeout: 30_000,
    })

    if (fs.existsSync(ARTIFACTS)) {
      await laptop.screenshot({ path: `${ARTIFACTS}/phone-local-laptop.png`, fullPage: true })
      await phone.screenshot({ path: `${ARTIFACTS}/phone-local-phone.png`, fullPage: true })
    }
  } finally {
    await phoneContext.close()
    await laptopContext.close()
  }
})
