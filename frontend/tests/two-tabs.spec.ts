/**
 * Two tabs of one signed-in browser editing the same bill.
 *
 * Tab B opens the bill's editor. Tab A then changes the amount. Tab B shows the new amount without
 * a reload (core/tabSync.ts), and its editor, still open with the values it loaded, changes the
 * due date. Both changes stay.
 *
 * Before, tab B kept its old list until it had been away for a minute, and its editor sent every
 * field on save, so the old amount went back over tab A's.
 */
import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'
import { setAmount, setDay } from './line-form'
import type { Locator, Page } from '@playwright/test'

interface Bill {
  id: number
  name: string
  amount: number
  due_date: string
}

/** A request through the app's own API client. */
async function viaApp<T = unknown>(
  page: Page,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  body?: unknown
): Promise<T> {
  const answer = await page.evaluate(
    async (req) => {
      const spec = '/src/core/api.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        apiGet: (url: string) => Promise<unknown>
        apiPost: (url: string, body: unknown) => Promise<unknown>
        apiDelete: (url: string) => Promise<unknown>
      }
      if (req.method === 'GET') return mod.apiGet(req.url)
      if (req.method === 'POST') return mod.apiPost(req.url, req.body)
      return mod.apiDelete(req.url)
    },
    { method, url, body }
  )
  return answer as T
}

/** An amount as the app writes it, in the profile's currency. */
async function money(page: Page, amount: number): Promise<string> {
  return page.evaluate(async (value) => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      formatCurrency: (amount: number) => string
    }
    return mod.formatCurrency(value)
  }, amount)
}

/** YYYY-MM-DD, `days` from today on this calendar. */
function daysFromToday(days: number): string {
  const day = new Date()
  day.setDate(day.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

function row(page: Page, name: string): Locator {
  return page.getByTestId('recurring-row').filter({
    has: page.getByTestId('recurring-row-name').getByText(name, { exact: true }),
  })
}

async function openBills(page: Page): Promise<void> {
  await login(page)
  await navigateToRoute(page, 'bills')
  await expect(page.getByTestId('bills-header')).toBeVisible({ timeout: 20_000 })
}

/** Opens the editor of the bill called `name` from its row's drawer. */
async function openEditor(page: Page, name: string): Promise<void> {
  await row(page, name).click()
  const drawer = page.getByTestId('recurring-detail-drawer')
  await expect(drawer).toBeVisible()
  await drawer.getByTestId('drawer-edit-btn').click()
  await expect(page.getByTestId('bill-modal-title')).toHaveText('Edit bill')
}

test.describe('two tabs editing one bill', () => {
  let stamp = ''

  test.beforeEach(() => {
    test.setTimeout(120_000)
    stamp = `${Date.now().toString(36)}${test.info().parallelIndex}`
  })

  test.afterEach(async ({ page }) => {
    if (!stamp) return
    const bills = await viaApp<Bill[]>(page, 'GET', '/api/bills')
    for (const bill of bills.filter((b) => b.name.includes(stamp))) {
      await viaApp(page, 'DELETE', `/api/bills/${bill.id}`)
    }
  })

  test("tab B shows tab A's new amount without a reload, and its own due date change keeps it @smoke", async ({
    page,
  }) => {
    const name = `zz-two-tabs-${stamp}`
    const tabA = page
    await openBills(tabA)
    const firstDue = daysFromToday(10)
    const laterDue = daysFromToday(20)
    const created = await viaApp<{ id: number }>(tabA, 'POST', '/api/bills', {
      name,
      amount: 20,
      dueDate: firstDue,
      category_id: null,
      frequency: 'monthly',
      autopay: false,
      type: 'bill',
    })
    await expect(row(tabA, name)).toBeVisible()

    const tabB = await tabA.context().newPage()
    await openBills(tabB)
    await expect(row(tabB, name)).toContainText(await money(tabB, 20))

    // Tab B opens the editor with the bill as it loaded it.
    await openEditor(tabB, name)
    await expect(tabB.getByTestId('bill-form-amount')).toHaveAttribute('data-value', '20')
    await expect(tabB.getByTestId('bill-form-date')).toHaveAttribute('data-value', firstDue)

    // Tab A changes the amount.
    await openEditor(tabA, name)
    await setAmount(tabA.getByTestId('bill-form-amount'), '27.50')
    await tabA.getByTestId('bill-form-submit').click()
    await expect(tabA.getByTestId('bill-modal')).toBeHidden()

    // Tab B's list follows, with no reload and without coming back from away.
    await expect(row(tabB, name)).toContainText(await money(tabB, 27.5), { timeout: 10_000 })

    // Tab B's editor, still holding the amount it opened with, changes only the due date.
    await expect(tabB.getByTestId('bill-form-amount')).toHaveAttribute('data-value', '20')
    await setDay(tabB.getByTestId('bill-form-date'), laterDue)
    await tabB.getByTestId('bill-form-submit').click()
    await expect(tabB.getByTestId('bill-modal')).toBeHidden()

    const stored = await viaApp<Bill>(tabA, 'GET', `/api/bills/${created.id}`)
    expect(Number(stored.amount)).toBe(27.5)
    expect(stored.due_date).toBe(laterDue)

    await tabB.close()
  })
})
