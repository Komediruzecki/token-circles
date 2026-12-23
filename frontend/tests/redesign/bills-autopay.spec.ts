/**
 * Autopay records the payment, on a 360 px phone. A bill with autopay on, due today, reads paid
 * when the Bills page opens, and its drawer says autopay recorded it; once the bank's charge comes
 * in within the bill's tolerance, the charge takes that payment's place, the app's expense goes,
 * and the drawer says the bill is linked to a charge. The test runs in a profile of its own, with
 * invented values.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'
import type { APIRequestContext, Page } from '@playwright/test'

const PHONE = { width: 360, height: 800 }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Today on this machine's calendar, as the app reads the date. */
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
    data: { name: `zz-autopay-${Date.now().toString(36)}` },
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

async function payments(
  request: APIRequestContext,
  headers: Record<string, string>,
  bill: number
): Promise<{ kind: string; transaction_id: number | null }[]> {
  const read = await request.get(`${E2E_BASE}/api/bills/${bill}/payments`, { headers })
  expect(read.ok(), `GET /api/bills/${bill}/payments: ${read.status()}`).toBeTruthy()
  return ((await read.json()) as { payments: { kind: string; transaction_id: number | null }[] })
    .payments
}

async function transactionIds(
  request: APIRequestContext,
  headers: Record<string, string>
): Promise<number[]> {
  const read = await request.get(`${E2E_BASE}/api/transactions`, { headers })
  expect(read.ok(), `GET /api/transactions: ${read.status()}`).toBeTruthy()
  const body = (await read.json()) as { rows?: { id: number }[] } | { id: number }[]
  return (Array.isArray(body) ? body : (body.rows ?? [])).map((row) => row.id)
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

/** Opens the bill's drawer from its row. */
async function openDrawer(page: Page, name: string) {
  const row = page.getByTestId('recurring-row').filter({ hasText: name })
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.getByTestId('recurring-row-name').tap()
  const drawer = page.getByTestId('recurring-detail-drawer')
  await expect(drawer).toBeVisible()
  return drawer
}

test.describe('Autopay on a 360 px phone', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test("records the payment on its due date, and the bank's charge takes its place", async ({
    page,
  }) => {
    const profile = await ownProfile(page)
    try {
      const name = 'Sample Video Plus'
      const created = await page.request.post(`${E2E_BASE}/api/bills`, {
        headers: profile.headers,
        data: {
          name,
          amount: 9.99,
          dueDate: iso(today()),
          frequency: 'monthly',
          type: 'subscription',
          autopay: true,
        },
      })
      expect(created.ok(), `POST /api/bills: ${created.status()}`).toBeTruthy()
      const bill = ((await created.json()) as { id: number }).id

      // Opening Bills records the payment: the bill reads paid, autopay's.
      await signInTo(page, profile.id)
      let drawer = await openDrawer(page, name)
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Autopay recorded it · ${dayMonth(today())}`
      )
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      const [recorded] = await payments(page.request, profile.headers, bill)
      expect(recorded).toMatchObject({ kind: 'autopay' })
      expect(await transactionIds(page.request, profile.headers)).toEqual([
        recorded!.transaction_id,
      ])

      // The bank's charge comes in, 0.21 over: within the tolerance, it takes the payment's place.
      const charged = await page.request.post(`${E2E_BASE}/api/transactions`, {
        headers: profile.headers,
        data: {
          type: 'expense',
          description: 'SAMPLE VIDEO PLUS 7310',
          amount: 10.2,
          date: iso(today()),
        },
      })
      expect(charged.ok(), `POST /api/transactions: ${charged.status()}`).toBeTruthy()
      const charge = ((await charged.json()) as { id: number }).id

      await page.reload()
      await navigateToRoute(page, 'bills')
      drawer = await openDrawer(page, name)
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Linked to a charge · ${dayMonth(today())}`
      )
      await expect(page.getByTestId('payments-to-check')).toHaveCount(0)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      expect(await payments(page.request, profile.headers, bill)).toEqual([
        expect.objectContaining({ kind: 'matched', transaction_id: charge }),
      ])
      expect(await transactionIds(page.request, profile.headers)).toEqual([charge])
    } finally {
      await dropProfile(page, profile.id)
    }
  })
})
