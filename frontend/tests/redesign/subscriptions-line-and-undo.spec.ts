/**
 * On a 360 px phone: a bill under the Dashboard's subscriptions line opens in the bill editor (as
 * an Upcoming row does since #825), and Mark paid on the Bills page can be undone from its toast,
 * which puts the bill's due date back. Invented values only.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { setAmount } from '../line-form'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'
import type { APIRequestContext } from '@playwright/test'

const PHONE = { width: 360, height: 800 }
const TARGET = 44

/** The day `days` from today on this machine, YYYY-MM-DD. */
function dayAhead(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}

async function addBill(
  request: APIRequestContext,
  profileId: number,
  fields: Record<string, unknown>
): Promise<number> {
  const created = await request.post(`${E2E_BASE}/api/bills`, {
    headers: { 'X-Profile-Id': String(profileId) },
    data: { frequency: 'monthly', type: 'bill', autopay: false, ...fields },
  })
  expect(created.ok(), `could not create the bill: ${created.status()}`).toBeTruthy()
  return ((await created.json()) as { id: number }).id
}

async function billOf(request: APIRequestContext, profileId: number, id: number) {
  const res = await request.get(`${E2E_BASE}/api/bills`, {
    headers: { 'X-Profile-Id': String(profileId) },
  })
  const list = (await res.json()) as {
    id: number
    next_due_date: string
    last_paid_date: string | null
  }[]
  return list.find((b) => b.id === id)!
}

test.describe('subscriptions line and Mark paid undo at 360 px', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test("a bill under the line opens the editor from a tap or Enter, and it's 44 px tall", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('dashboard_focus', 'subscriptions')
    })
    await login(page)
    const profileId = await firstProfileId(page)
    const name = `Sample Season Ticket ${Date.now().toString(36)}`
    const id = await addBill(page.request, profileId, {
      name,
      amount: 23.4,
      dueDate: dayAhead(3),
      type: 'subscription',
    })

    try {
      await navigateToRoute(page, 'dashboard')
      // login() rendered the view before the bills existed; a hash change alone keeps that copy.
      await page.reload()
      await expect(page.getByTestId('dashboard-subscriptions-view')).toBeVisible({
        timeout: 30_000,
      })
      const row = page.getByTestId(`subs-phone-item-bill-${id}`)
      await expect(row).toBeVisible({ timeout: 30_000 })
      await row.scrollIntoViewIfNeeded()
      const height = await row.evaluate((el) => el.getBoundingClientRect().height)
      expect(height).toBeGreaterThanOrEqual(TARGET)
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      const editor = page.getByTestId('bill-modal')
      await row.getByTestId('subs-item-open').focus()
      await page.keyboard.press('Enter')
      await expect(editor).toBeVisible()
      await expect(editor.getByTestId('bill-form-name')).toHaveValue(name)
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)

      await row.getByText('23.40').tap()
      await expect(editor).toBeVisible()
      await expect(editor.getByTestId('bill-modal-title')).toHaveText('Edit subscription')
      await expect(editor.getByTestId('bill-form-amount')).toHaveAttribute(
        'data-value',
        /^23\.40?$/
      )
      await setAmount(editor.getByTestId('bill-form-amount'), '31.85')
      await editor.getByTestId('bill-form-submit').click()
      await expect(editor).toHaveCount(0)
      await expect(row).toContainText('31.85', { timeout: 15_000 })
    } finally {
      await page.request.delete(`${E2E_BASE}/api/bills/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  })

  test("Mark paid, then the toast's Undo, puts the due date back", async ({ page }) => {
    await login(page)
    const profileId = await firstProfileId(page)
    const name = `Sample Harbour Fee ${Date.now().toString(36)}`
    const id = await addBill(page.request, profileId, { name, amount: 17.25, dueDate: dayAhead(0) })

    try {
      const before = await billOf(page.request, profileId, id)
      expect(before.last_paid_date).toBeNull()

      await navigateToRoute(page, 'bills')
      const card = page
        .getByTestId('recurring-row')
        .filter({ has: page.getByTestId('recurring-row-name').filter({ hasText: name }) })
      await expect(card).toHaveCount(1, { timeout: 30_000 })
      await card.scrollIntoViewIfNeeded()
      // On a phone the row opens its drawer, which holds Mark paid.
      await card.getByTestId('recurring-row-name').tap()
      const drawer = page.getByTestId('recurring-detail-drawer')
      await expect(drawer).toBeVisible()
      await drawer.getByTestId('drawer-mark-paid-btn').tap()
      // Mark paid asks how: no charge near the date, so it was paid outside the app.
      const sheet = page.getByTestId('mark-paid-sheet')
      await expect(sheet).toBeVisible()
      await sheet.getByTestId('mark-paid-outside').tap()
      await expect(sheet).toBeHidden()

      const toasts = page.getByRole('region', { name: 'Notifications' })
      await expect(toasts.getByText(`Marked "${name}" paid.`)).toBeVisible()
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)
      const paid = await billOf(page.request, profileId, id)
      expect(paid.last_paid_date).not.toBeNull()
      expect(paid.next_due_date).not.toBe(before.next_due_date)

      await toasts.getByRole('button', { name: 'Undo' }).tap()
      await expect(toasts.getByText(`"${name}" is unpaid again.`)).toBeVisible()
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toBeVisible()
      const undone = await billOf(page.request, profileId, id)
      expect(undone.last_paid_date).toBeNull()
      expect(undone.next_due_date).toBe(before.next_due_date)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
    } finally {
      await page.request.delete(`${E2E_BASE}/api/bills/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  })
})
