/**
 * Mark paid on a 360 px phone asks how the bill was paid. A charge already in the app is linked and
 * no second expense is added; with no charge near the date, Paid outside the app records the
 * payment with no transaction. Mark paid added an expense every time, so a bill whose bank charge
 * was already imported counted twice. Each test runs in a profile of its own, with invented values.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'
import type { APIRequestContext, Page } from '@playwright/test'

const PHONE = { width: 360, height: 800 }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Today on this machine's calendar, as the app dates a payment. */
function today(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "17 Dec", as the drawer writes the day of a payment. */
const dayMonth = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`

/** A profile of the test's own, so no other bill or charge is near the date. */
async function ownProfile(page: Page): Promise<{ id: number; headers: Record<string, string> }> {
  const fixture = await firstProfileId(page)
  const made = await page.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'X-Profile-Id': String(fixture) },
    data: { name: `zz-mark-paid-${Date.now().toString(36)}` },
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

async function addBill(
  request: APIRequestContext,
  headers: Record<string, string>,
  name: string,
  amount: number
): Promise<number> {
  const created = await request.post(`${E2E_BASE}/api/bills`, {
    headers,
    data: {
      name,
      amount,
      dueDate: iso(today()),
      frequency: 'monthly',
      type: 'subscription',
      autopay: false,
    },
  })
  expect(created.ok(), `POST /api/bills: ${created.status()}`).toBeTruthy()
  return ((await created.json()) as { id: number }).id
}

async function transactionsIn(
  request: APIRequestContext,
  headers: Record<string, string>
): Promise<{ id: number; description: string }[]> {
  const listed = await request.get(`${E2E_BASE}/api/transactions?limit=50`, { headers })
  expect(listed.ok(), `GET /api/transactions: ${listed.status()}`).toBeTruthy()
  return ((await listed.json()) as { rows: { id: number; description: string }[] }).rows
}

async function latestPayment(
  request: APIRequestContext,
  headers: Record<string, string>,
  bill: number
): Promise<{ kind: string; transaction_id: number | null } | null> {
  const read = await request.get(`${E2E_BASE}/api/bills/${bill}`, { headers })
  expect(read.ok(), `GET /api/bills/${bill}: ${read.status()}`).toBeTruthy()
  return (
    (await read.json()) as { latest_payment: { kind: string; transaction_id: number | null } }
  ).latest_payment
}

/** Opens the bill's drawer from its row, then Mark paid's sheet from the drawer. */
async function openSheet(page: Page, name: string) {
  const row = page.getByTestId('recurring-row').filter({ hasText: name })
  await expect(row).toBeVisible({ timeout: 30_000 })
  // On a phone the row opens its drawer, which holds Mark paid.
  await row.getByTestId('recurring-row-name').tap()
  const drawer = page.getByTestId('recurring-detail-drawer')
  await expect(drawer).toBeVisible()
  await drawer.getByTestId('drawer-mark-paid-btn').tap()
  const sheet = page.getByTestId('mark-paid-sheet')
  await expect(sheet).toBeVisible()
  return { row, drawer, sheet }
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

test.describe('Mark paid on a 360 px phone', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test('links the charge already in the app, and adds no expense', async ({ page }) => {
    const profile = await ownProfile(page)
    try {
      const name = 'Sample Streaming Plus'
      const bill = await addBill(page.request, profile.headers, name, 9.99)
      // 12.49 is too far from 9.99 for the charge to pay the bill on its own when the page reads
      // the bills (shared/billMatcher.ts): it waits in Payments to check, and the sheet offers it.
      const charged = await page.request.post(`${E2E_BASE}/api/transactions`, {
        headers: profile.headers,
        data: {
          type: 'expense',
          description: 'SAMPLE STREAMING PLUS 4411',
          amount: 12.49,
          date: iso(today()),
        },
      })
      expect(charged.ok(), `POST /api/transactions: ${charged.status()}`).toBeTruthy()
      const charge = ((await charged.json()) as { id: number }).id

      await signInTo(page, profile.id)
      const { drawer, sheet } = await openSheet(page, name)

      await expect(sheet).toContainText('Which charge paid it?')
      const offered = sheet.getByTestId('mark-paid-charge')
      await expect(offered).toHaveCount(1)
      await expect(offered).toContainText('SAMPLE STREAMING PLUS')
      await expect(offered.locator('input')).toBeChecked()
      // The charge fits the sheet: nothing scrolls sideways, and its line is no wider than its box.
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      const fit = await offered.evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
      }))
      expect(fit.scroll, `charge ${fit.scroll}px in a ${fit.client}px box`).toBeLessThanOrEqual(
        fit.client + 1
      )

      await sheet.getByTestId('mark-paid-link').tap()
      await expect(sheet).toBeHidden()
      const toasts = page.getByRole('region', { name: 'Notifications' })
      await expect(toasts.getByText(`Marked "${name}" paid.`)).toBeVisible()
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Linked to a charge · ${dayMonth(today())}`
      )
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)

      // One transaction, the bank's, and the payment names it.
      expect((await transactionsIn(page.request, profile.headers)).map((t) => t.id)).toEqual([
        charge,
      ])
      expect(await latestPayment(page.request, profile.headers, bill)).toMatchObject({
        kind: 'confirmed',
        transaction_id: charge,
      })
    } finally {
      await dropProfile(page, profile.id)
    }
  })

  test('records a payment made outside the app, with no transaction', async ({ page }) => {
    const profile = await ownProfile(page)
    try {
      const name = 'Sample Window Cleaner'
      const bill = await addBill(page.request, profile.headers, name, 25)

      await signInTo(page, profile.id)
      const { drawer, sheet } = await openSheet(page, name)

      await expect(sheet.getByTestId('mark-paid-none')).toHaveText('No matching charge yet.')
      await expect(sheet.getByTestId('mark-paid-link')).toHaveCount(0)
      // A profile with no import starts with the expense ticked; cleared, nothing is added.
      const addExpense = sheet.getByTestId('mark-paid-add-expense')
      await expect(addExpense).toBeChecked()
      await addExpense.tap()
      await expect(addExpense).not.toBeChecked()
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      await sheet.getByTestId('mark-paid-outside').tap()
      await expect(sheet).toBeHidden()
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Paid outside the app · ${dayMonth(today())}`
      )
      expect(await transactionsIn(page.request, profile.headers)).toEqual([])
      expect(await latestPayment(page.request, profile.headers, bill)).toMatchObject({
        kind: 'outside',
        transaction_id: null,
      })
    } finally {
      await dropProfile(page, profile.id)
    }
  })
})
