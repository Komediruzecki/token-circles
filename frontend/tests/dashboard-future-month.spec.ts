import { expect, test } from '@playwright/test'
import { login } from './test-helpers'

/**
 * A month that has not started, on the Dashboard. Picked in December, January used to show the
 * twelve bars up to December with no bar of its own, the last one lit, and a Summary that said
 * January had no entries yet, beside a hero that said what was kept in it.
 *
 * Now the Summary says when it starts, with the bills due in it and their total, there are no
 * change lines, the hero says the month has no entries yet in place of "You kept", and the bars
 * end on it.
 */

/** The 1st of next month on this machine's calendar, and the days until it. */
function nextMonth(): { key: string; name: string; short: string; days: number } {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((first.getTime() - today.getTime()) / 86_400_000)
  const key = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`
  return {
    key,
    name: first.toLocaleString('en-GB', { month: 'long' }),
    short: first.toLocaleString('en-GB', { month: 'short' }),
    days,
  }
}

test('a month that has not started says when it starts, and its bars end on it', async ({
  page,
}) => {
  const next = nextMonth()
  await login(page)
  await page.goto(`/#dashboard?period=${next.key}`)
  const card = page.getByTestId('dashboard-metrics')
  const starts =
    next.days === 1 ? `${next.name} starts tomorrow.` : `${next.name} starts in ${next.days} days.`
  await expect(card.getByTestId('summary-starts')).toHaveText(starts, { timeout: 30000 })
  await expect(card.getByTestId('summary-upcoming-bills')).toContainText(/bills? due/)
  await expect(card.getByRole('radiogroup')).toHaveCount(0)
  await expect(page.getByTestId('dashboard-metric-change')).toHaveCount(0)

  const hero = page.getByTestId('dashboard-charts')
  await expect(hero).toContainText(`No entries in ${next.name} yet.`)
  await expect(hero).not.toContainText(starts)
  await expect(hero).not.toContainText('You kept')
  const ticks = hero.locator('[data-test-id="overview-hero-bars"] svg text')
  await expect(ticks.last()).toHaveText(next.short)
})

test('the month running now names the days its change compares with', async ({ page }) => {
  await login(page)
  await page.goto('/#dashboard')
  const card = page.getByTestId('dashboard-metrics')
  await expect(card.getByTestId('summary-select-kept')).toBeVisible({ timeout: 30000 })
  const now = new Date()
  const before = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const lastBefore = new Date(now.getFullYear(), now.getMonth(), 0).getDate()
  const short = before.toLocaleString('en-GB', { month: 'short' })
  const day = Math.min(now.getDate(), lastBefore)
  const against =
    day >= lastBefore ? `vs ${short}` : day === 1 ? `vs 1 ${short}` : `vs 1–${day} ${short}`
  const expenses = card
    .getByTestId('dashboard-metric-expenses')
    .getByTestId('dashboard-metric-change')
  await expect(expenses).toContainText(against)
  // Whole at 390 px too: the line is never cut.
  await page.setViewportSize({ width: 390, height: 844 })
  const cut = await expenses.evaluate((el) => el.scrollWidth > el.clientWidth + 0.5)
  expect(cut).toBe(false)
})
