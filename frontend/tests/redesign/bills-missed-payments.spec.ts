/**
 * Missed payments on a 360 px phone. In a profile that doesn't import, a monthly bill due 8 days
 * ago with no payment asks on its Bills row and in Activity: "Did you pay Sample Home Loan this
 * month?". Paid outside the app on the row answers it, and the question leaves both. A
 * subscription with no charge asks "Did you cancel it?", and Stop tracking pauses it. No sideways
 * scroll, and every action is at least 44 px tall. The test runs in a profile of its own, with
 * invented values.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'
import type { Locator, Page } from '@playwright/test'

const PHONE = { width: 360, height: 800 }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Today on this machine's calendar, as the app reads the date. */
function today(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

const daysAgo = (n: number) => {
  const d = today()
  d.setDate(d.getDate() - n)
  return d
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "10 Dec", as the question writes the date. */
const dayMonth = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`

async function ownProfile(page: Page): Promise<{ id: number; headers: Record<string, string> }> {
  const fixture = await firstProfileId(page)
  const made = await page.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'X-Profile-Id': String(fixture) },
    data: { name: `zz-missed-${Date.now().toString(36)}` },
  })
  expect(made.ok(), `POST /api/profiles: ${made.status()}`).toBeTruthy()
  const { id } = (await made.json()) as { id: number }
  return { id, headers: { 'X-Profile-Id': String(id) } }
}

async function dropProfile(page: Page, id: number): Promise<void> {
  const fixture = await firstProfileId(page)
  await page.request.delete(`${E2E_BASE}/api/profiles/${id}`, {
    headers: { 'X-Profile-Id': String(fixture) },
  })
}

async function addBill(page: Page, headers: Record<string, string>, data: Record<string, unknown>) {
  const created = await page.request.post(`${E2E_BASE}/api/bills`, {
    headers,
    data: { frequency: 'monthly', dueDate: iso(daysAgo(8)), ...data },
  })
  expect(created.ok(), `POST /api/bills: ${created.status()}`).toBeTruthy()
  return ((await created.json()) as { id: number }).id
}

async function signInTo(page: Page, profile: number): Promise<void> {
  await page.addInitScript((pid) => {
    localStorage.setItem('currentProfileId', String(pid))
    sessionStorage.removeItem('tc:tab-profile')
    localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
  }, profile)
  await login(page)
  await navigateToRoute(page, 'bills')
}

/** Every button under `root` is at least 44 px tall. */
async function expectTallButtons(root: Locator): Promise<void> {
  const buttons = root.locator('button')
  const count = await buttons.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < count; i++) {
    const box = await buttons.nth(i).boundingBox()
    expect(box, `button ${i}`).not.toBeNull()
    expect(
      box!.height,
      `${await buttons.nth(i).textContent()} is 44 px tall`
    ).toBeGreaterThanOrEqual(44)
  }
}

test.describe('Missed payments on a 360 px phone', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test('asks on the row and in Activity, Paid outside the app answers it, and Stop tracking pauses a subscription', async ({
    page,
  }) => {
    const profile = await ownProfile(page)
    try {
      const loanName = 'Sample Home Loan'
      const videoName = 'Sample Video Plus'
      const loan = await addBill(page, profile.headers, {
        name: loanName,
        amount: 640,
        type: 'bill',
      })
      const video = await addBill(page, profile.headers, {
        name: videoName,
        amount: 9.99,
        type: 'subscription',
      })
      // "this month", or "last month" when 8 days ago was in the month before.
      const period = daysAgo(8).getMonth() === today().getMonth() ? 'this' : 'last'
      const question = `Did you pay ${loanName} ${period} month? The payment due ${dayMonth(daysAgo(8))} hasn't shown up.`

      await signInTo(page, profile.id)
      const loanRow = page.getByTestId('recurring-row').filter({ hasText: loanName })
      await expect(loanRow.getByTestId('missed-question')).toHaveText(question, { timeout: 30_000 })
      const prompt = loanRow.getByTestId('missed-payment')
      await expectTallButtons(prompt)
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      // Activity asks the same, under Needs you.
      await page.locator('[data-global-utility="activity"]').first().tap()
      const needsYou = page.getByTestId('activity-section-needs-you')
      await expect(needsYou).toBeVisible({ timeout: 15_000 })
      await expect(needsYou).toContainText(question)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      await page.keyboard.press('Escape')
      await expect(needsYou).toBeHidden()

      // Paid outside the app answers it: the question leaves the row and Activity.
      await prompt.getByTestId('missed-paid-outside').tap()
      await expect(loanRow.getByTestId('missed-payment')).toHaveCount(0, { timeout: 15_000 })
      const payments = await page.request.get(`${E2E_BASE}/api/bills/${loan}/payments`, {
        headers: profile.headers,
      })
      expect(payments.ok()).toBeTruthy()
      expect(((await payments.json()) as { payments: unknown[] }).payments).toEqual([
        expect.objectContaining({ kind: 'outside', occurrence: iso(daysAgo(8)) }),
      ])
      await page.locator('[data-global-utility="activity"]').first().tap()
      await expect(page.getByTestId('activity-panel-body')).toBeVisible()
      await expect(page.getByTestId('activity-panel-body')).not.toContainText(loanName)
      await page.keyboard.press('Escape')

      // The subscription asks whether it was cancelled; Stop tracking pauses it.
      const videoRow = page.getByTestId('recurring-row').filter({ hasText: videoName })
      await expect(videoRow.getByTestId('missed-question')).toHaveText(
        `The ${videoName} charge due ${dayMonth(daysAgo(8))} hasn't shown up. Did you cancel it?`
      )
      await expectTallButtons(videoRow.getByTestId('missed-payment'))
      await videoRow.getByTestId('missed-stop-tracking').tap()
      await expect(page.getByTestId('recurring-row').filter({ hasText: videoName })).toHaveCount(
        0,
        { timeout: 15_000 }
      )
      const listed = await page.request.get(`${E2E_BASE}/api/bills`, { headers: profile.headers })
      const row = ((await listed.json()) as { id: number; is_active: number }[]).find(
        (b) => b.id === video
      )
      expect(row?.is_active).toBe(0)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
    } finally {
      await dropProfile(page, profile.id)
    }
  })
})
