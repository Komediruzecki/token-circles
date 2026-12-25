/**
 * Analytics on a 360 px phone with a custom range: the page followed only a year or a month's year,
 * so a range carried over from another page left every figure on the year it showed before. Now
 * the header names the range, Expenses counts only its days, and the Expenses drawer lists the
 * range's entries and not those a day either side of it. Invented values only.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true })

test("a custom range on Analytics counts and lists only the range's days", async ({ page }) => {
  // A range of a past year no other spec writes to, so its figures are this spec's alone.
  const tag = Date.now().toString(36)
  const inside = `Sample Kayak Rental ${tag}`
  const before = `Sample Ferry Ticket ${tag}`
  const after = `Sample Bus Pass ${tag}`

  await login(page)
  const profileId = await firstProfileId(page)
  const ids: number[] = []
  for (const [description, date, amount] of [
    [before, '2019-03-11', 500],
    [inside, '2019-04-20', 37.25],
    [after, '2019-07-06', 800],
  ] as const) {
    const created = await page.request.post(`${E2E_BASE}/api/transactions`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profileId) },
      data: { description, amount, type: 'expense', date },
    })
    expect(created.ok(), `could not create ${description}: ${created.status()}`).toBeTruthy()
    ids.push(((await created.json()) as { id: number }).id)
  }

  try {
    await navigateToRoute(page, 'analytics?from=2019-03-12&to=2019-07-05')
    const header = page.getByTestId('analytics-header')
    await expect(header).toBeVisible({ timeout: 30_000 })
    const picked = page.getByTestId('analytics-trends-year')
    await expect(picked.locator('option:checked')).toHaveText('12 Mar – 5 Jul 2019')

    const expenses = page.getByTestId('analytics-monthly-expense')
    await expect(expenses).toContainText('37', { timeout: 30_000 })
    await expect(expenses).not.toContainText('837')
    await expenses.tap()

    const drawer = page.getByTestId('trace-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByTestId('trace-drawer-title')).toHaveText('Expenses')
    await expect(drawer.getByTestId('trace-drawer-days')).toHaveText('12 Mar – 5 Jul 2019')
    const rows = drawer.getByTestId('trace-drawer-tx-row')
    await expect(rows.filter({ hasText: inside })).toHaveCount(1, { timeout: 15_000 })
    await expect(rows.filter({ hasText: before })).toHaveCount(0)
    await expect(rows.filter({ hasText: after })).toHaveCount(0)
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  } finally {
    for (const id of ids) {
      await page.request.delete(`${E2E_BASE}/api/transactions/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  }
})
