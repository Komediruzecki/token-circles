/**
 * maff's report on a 360 px phone: with last year picked, the Dashboard's expenses chart said what
 * was spent that year, but a tapped month bar opened that month of the current year. The bars were
 * the last twelve months whatever the period. Now the bars are the year's, and a bar's drawer
 * lists that month of the year: last year's entry, not this year's from the same month.
 * Invented values only.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { sideways } from '../phone-floors'
import { firstProfileId, login, navigateToRoute } from '../test-helpers'

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true })

test("a month bar of last year's expenses opens that month of last year", async ({ page }) => {
  const year = new Date().getFullYear()
  const tag = Date.now().toString(36)
  const lastYears = `Sample Ferry Ticket ${tag}`
  const thisYears = `Sample Bus Pass ${tag}`

  await page.addInitScript(() => {
    localStorage.setItem('dashboard_focus', 'overview')
    localStorage.setItem('dashboard_summary_metric', 'expenses')
  })
  await login(page)
  const profileId = await firstProfileId(page)
  const ids: number[] = []
  for (const [description, date] of [
    [lastYears, `${year - 1}-03-14`],
    [thisYears, `${year}-03-14`],
  ]) {
    const created = await page.request.post(`${E2E_BASE}/api/transactions`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profileId) },
      data: { description, amount: 37.25, type: 'expense', date },
    })
    expect(created.ok(), `could not create ${description}: ${created.status()}`).toBeTruthy()
    ids.push(((await created.json()) as { id: number }).id)
  }

  try {
    await navigateToRoute(page, 'dashboard')
    const dashboard = page.getByTestId('dashboard-container')
    await expect(dashboard).toBeVisible({ timeout: 30_000 })

    // Pick last year from the period picker, as maff did.
    await dashboard.getByTestId('period-label').click()
    const picker = page.getByRole('dialog', { name: 'Choose period' })
    await picker.getByRole('button', { name: 'Previous year' }).click()
    await picker.getByTestId('period-pill-year').click()
    await expect(picker).toBeHidden()
    await expect(dashboard.getByTestId('period-label')).toHaveText(String(year - 1))

    const march = page.locator(`[data-test-id^="svg-bar-"][aria-label^="Mar ${year - 1}:"]`)
    await expect(march).toBeVisible({ timeout: 30_000 })
    // No bar of this year is drawn for last year.
    await expect(
      page.locator(`[data-test-id^="svg-bar-"][aria-label^="Mar ${year}:"]`)
    ).toHaveCount(0)
    await march.tap()

    const drawer = page.getByTestId('trace-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByTestId('trace-drawer-title')).toHaveText(`Expenses · Mar ${year - 1}`)
    const rows = drawer.getByTestId('trace-drawer-tx-row')
    await expect(rows.filter({ hasText: lastYears })).toHaveCount(1, { timeout: 15_000 })
    await expect(rows.filter({ hasText: thisYears })).toHaveCount(0)
    await expect(drawer).toContainText(`January ${year - 1} to December ${year - 1}`)
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  } finally {
    for (const id of ids) {
      await page.request.delete(`${E2E_BASE}/api/transactions/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  }
})
