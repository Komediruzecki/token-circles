/**
 * Charges pay bills on their own, on a 360 px phone. A charge that fits the bill pays it when the
 * Bills page reads it, with no question; one that is too far from the bill's amount waits in
 * Payments to check, and Mark paid there links it. Each test runs in a profile of its own, with
 * invented values.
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
    data: { name: `zz-to-check-${Date.now().toString(36)}` },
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

/** A monthly bill due today and its bank's charge, today, for `charged`. */
async function billAndCharge(
  request: APIRequestContext,
  headers: Record<string, string>,
  bill: { name: string; amount: number; description: string; charged: number }
): Promise<{ bill: number; charge: number }> {
  const created = await request.post(`${E2E_BASE}/api/bills`, {
    headers,
    data: {
      name: bill.name,
      amount: bill.amount,
      dueDate: iso(today()),
      frequency: 'monthly',
      type: 'subscription',
      autopay: false,
    },
  })
  expect(created.ok(), `POST /api/bills: ${created.status()}`).toBeTruthy()
  const charged = await request.post(`${E2E_BASE}/api/transactions`, {
    headers,
    data: {
      type: 'expense',
      description: bill.description,
      amount: bill.charged,
      date: iso(today()),
    },
  })
  expect(charged.ok(), `POST /api/transactions: ${charged.status()}`).toBeTruthy()
  return {
    bill: ((await created.json()) as { id: number }).id,
    charge: ((await charged.json()) as { id: number }).id,
  }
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

test.describe('Payments to check on a 360 px phone', () => {
  test.use({ viewport: PHONE, hasTouch: true })

  test('asks about a charge too far from the amount, and Mark paid links it', async ({ page }) => {
    const profile = await ownProfile(page)
    try {
      const name = 'Sample Music Family'
      const { bill, charge } = await billAndCharge(page.request, profile.headers, {
        name,
        amount: 9.99,
        description: 'SAMPLE MUSIC FAMILY 2290',
        charged: 14.99,
      })

      await signInTo(page, profile.id)
      const section = page.getByTestId('payments-to-check')
      await expect(section).toBeVisible({ timeout: 30_000 })
      const item = section.getByTestId('payment-check')
      await expect(item).toHaveCount(1)
      await expect(item).toContainText(`${dayMonth(today())} · SAMPLE MUSIC FAMILY`)
      await expect(item).toContainText(`Is this your ${name} payment?`)
      await expect(item).toContainText('14.99')
      await expect(item).toContainText('instead of')
      // Both answers are thumb-sized, and nothing scrolls sideways.
      for (const id of ['payment-check-pay', 'payment-check-decline']) {
        const box = await item.getByTestId(id).boundingBox()
        expect(box!.height, `${id} is ${box!.height}px tall`).toBeGreaterThanOrEqual(44)
      }
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      await item.getByTestId('payment-check-pay').tap()
      await expect(section).toBeHidden()
      expect(await latestPayment(page.request, profile.headers, bill)).toMatchObject({
        kind: 'confirmed',
        transaction_id: charge,
      })

      const drawer = await openDrawer(page, name)
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Linked to a charge · ${dayMonth(today())}`
      )
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)
    } finally {
      await dropProfile(page, profile.id)
    }
  })

  test('a charge that fits the bill pays it with no question', async ({ page }) => {
    const profile = await ownProfile(page)
    try {
      const name = 'Sample Cloud Storage'
      const { bill, charge } = await billAndCharge(page.request, profile.headers, {
        name,
        amount: 25,
        description: 'SAMPLE CLOUD STORAGE 0081',
        charged: 25.4,
      })

      await signInTo(page, profile.id)
      const drawer = await openDrawer(page, name)
      await expect(drawer.getByTestId('recurring-drawer-due')).toHaveText(
        `Linked to a charge · ${dayMonth(today())}`
      )
      await expect(drawer.getByTestId('drawer-mark-paid-btn')).toHaveCount(0)
      await expect(page.getByTestId('payments-to-check')).toHaveCount(0)
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      expect(await latestPayment(page.request, profile.headers, bill)).toMatchObject({
        kind: 'matched',
        transaction_id: charge,
      })
    } finally {
      await dropProfile(page, profile.id)
    }
  })
})
