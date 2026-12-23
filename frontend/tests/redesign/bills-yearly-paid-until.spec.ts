/**
 * A yearly subscription renewed ahead of its anniversary, on a 360 px phone. Mark paid on its row,
 * and the row reads "Paid until" the same day a year on, offers no second payment, scrolls nothing
 * sideways and cuts none of its words off. Its year was the calendar year: the audit's renewal,
 * marked paid 25 days early, still read "Due in 25 days", and read unpaid again on 1 January.
 * Invented values only, in a profile of its own.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'

const PHONE = { width: 360, height: 800 }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The day `days` from today on this machine's calendar, YYYY-MM-DD, as the app dates a payment. */
function dayFromToday(days: number): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "11 Jan 2028", as the app writes a day. */
const written = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`

test.describe('a yearly subscription on a 360 px phone', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test('reads "Paid until" the same day a year on once it is marked paid early', async ({
    page,
  }) => {
    const fixture = await firstProfileId(page)
    const made = await page.request.post(`${E2E_BASE}/api/profiles`, {
      headers: { 'X-Profile-Id': String(fixture) },
      data: { name: `zz-yearly-${Date.now().toString(36)}` },
    })
    expect(made.ok(), `POST /api/profiles: ${made.status()}`).toBeTruthy()
    const { id: profile } = (await made.json()) as { id: number }
    const headers = { 'X-Profile-Id': String(profile) }

    try {
      const due = dayFromToday(25)
      const created = await page.request.post(`${E2E_BASE}/api/bills`, {
        headers,
        data: {
          name: 'Sample Cloud Storage',
          amount: 89,
          dueDate: iso(due),
          frequency: 'yearly',
          type: 'subscription',
          autopay: false,
        },
      })
      expect(created.ok(), `POST /api/bills: ${created.status()}`).toBeTruthy()

      await page.addInitScript((pid) => {
        localStorage.setItem('currentProfileId', String(pid))
        sessionStorage.removeItem('tc:tab-profile')
        localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
      }, profile)
      await login(page)
      await navigateToRoute(page, 'bills')

      const row = page.getByTestId('recurring-row').filter({ hasText: 'Sample Cloud Storage' })
      await expect(row).toBeVisible({ timeout: 30_000 })
      await expect(row).toContainText('Due in 25d')

      // On a phone the row opens its drawer, which holds Mark paid.
      await row.getByTestId('recurring-row-name').tap()
      const drawer = page.getByTestId('recurring-detail-drawer')
      await expect(drawer).toBeVisible()
      await drawer.getByTestId('drawer-mark-paid-btn').tap()
      // Mark paid asks how: no charge near the date, so it was paid outside the app.
      const sheet = page.getByTestId('mark-paid-sheet')
      await expect(sheet).toBeVisible()
      await sheet.getByTestId('mark-paid-outside').tap()
      await expect(sheet).toBeHidden()
      // A year on, on the month's last day when it is shorter (29 February).
      const lastDay = new Date(due.getFullYear() + 1, due.getMonth() + 1, 0).getDate()
      const nextYear = new Date(
        due.getFullYear() + 1,
        due.getMonth(),
        Math.min(due.getDate(), lastDay)
      )
      await expect(row).toContainText(`Paid until ${written(nextYear)}`)
      await expect(row).not.toContainText('Due in')
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(drawer).toBeHidden()

      // Nothing scrolls sideways, and the words under the amount fit their box.
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      const words = row.locator('[class*="rowDue"]')
      await expect(words).toContainText('Paid until')
      const fit = await words.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      expect(fit.scroll, `due words ${fit.scroll}px in a ${fit.client}px box`).toBeLessThanOrEqual(
        fit.client + 1
      )
    } finally {
      await page.request.delete(`${E2E_BASE}/api/profiles/${profile}`, {
        headers: { 'X-Profile-Id': String(fixture) },
      })
    }
  })
})
