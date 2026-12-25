/**
 * The Dashboard's Upcoming card on a 360 px phone: a row opens its bill in the Bills page's
 * editor, so the due date or amount can be changed without leaving the Dashboard. Each row is at
 * least 44 px tall, nothing scrolls sideways, the row's name opens it from the keyboard, and a
 * save shows the new amount in the row. Invented values only.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { setAmount } from '../line-form'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'

const PHONE = { width: 360, height: 800 }
const TARGET = 44

/** Today on this machine, YYYY-MM-DD: the bill falls due today, so it is among the soonest. */
function today(): string {
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${mm}-${dd}`
}

test.describe("Dashboard's Upcoming card at 360 px", () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test('a row is 44 px tall, opens its bill from a tap or Enter, and shows the saved amount', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('dashboard_focus', 'overview')
    })
    await login(page)
    const profileId = await firstProfileId(page)
    const name = `Sample Ferry Pass ${Date.now().toString(36)}`
    const created = await page.request.post(`${E2E_BASE}/api/bills`, {
      headers: { 'X-Profile-Id': String(profileId) },
      data: {
        name,
        amount: 23.4,
        dueDate: today(),
        frequency: 'monthly',
        type: 'bill',
        autopay: false,
      },
    })
    expect(created.ok(), `could not create the bill: ${created.status()}`).toBeTruthy()
    const { id } = (await created.json()) as { id: number }

    try {
      await navigateToRoute(page, 'dashboard')
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 30_000 })
      const rows = page.getByTestId('dashboard-upcoming-row')
      const row = rows.filter({ hasText: name })
      await expect(row).toBeVisible({ timeout: 30_000 })
      await row.scrollIntoViewIfNeeded()

      const heights = await rows.evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10)
      )
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
      console.info(
        `upcoming rows at 360 px: heights ${heights.join(', ')}; scrollWidth ${scrollWidth}`
      )
      for (const height of heights) expect(height).toBeGreaterThanOrEqual(TARGET)
      expect(scrollWidth).toBeLessThanOrEqual(PHONE.width)
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      // The keyboard: the name is a button; Enter on it opens the editor, Escape closes it.
      const editor = page.getByTestId('bill-modal')
      await row.getByTestId('dashboard-upcoming-open').focus()
      await page.keyboard.press('Enter')
      await expect(editor).toBeVisible()
      await expect(editor.getByTestId('bill-form-name')).toHaveValue(name)
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)

      // A tap anywhere on the row, here on its amount, opens the same editor.
      await row.getByText('23.40').tap()
      await expect(editor).toBeVisible()
      await expect(editor.getByTestId('bill-modal-title')).toHaveText('Edit bill')
      await expect(editor.getByTestId('bill-form-amount')).toHaveAttribute(
        'data-value',
        /^23\.40?$/
      )
      await expect(editor.getByTestId('bill-form-date')).toHaveAttribute('data-value', today())
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      await setAmount(editor.getByTestId('bill-form-amount'), '31.85')
      await editor.getByTestId('bill-form-submit').click()
      await expect(editor).toHaveCount(0)
      await expect(row).toContainText('31.85')
      await expect(row).not.toContainText('23.40')
    } finally {
      await page.request.delete(`${E2E_BASE}/api/bills/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  })
})
