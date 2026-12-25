import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'
import type { Page } from '@playwright/test'

/**
 * The Overview's view settings (Views): Your next step folds in place and can be switched off
 * there, both survive a reload, and Reset to defaults brings them back. Reset stands at the end of the
 * cards only while something is changed: before, a press at the defaults did nothing and said nothing.
 * What the page counts is not a view, so the filter by a tag stands beside Views, not in it.
 */

async function openViews(page: Page) {
  await page.getByTestId('dashboard-views').click()
  await expect(page.getByTestId('dashboard-panel-views')).toBeVisible()
}

/** The Dashboard, and with `card` its Your next step, which waits on the circles being worked out. */
async function openOverview(page: Page, card = true) {
  await login(page)
  await navigateToRoute(page, 'dashboard')
  await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 30000 })
  if (card) await expect(page.getByTestId('next-step-card')).toBeVisible({ timeout: 60000 })
}

test.describe('Overview view settings', () => {
  test('Reset to defaults is there only while something is changed, with a hover and a focus ring', async ({
    page,
  }) => {
    await openOverview(page, false)
    await openViews(page)
    const reset = page.getByTestId('dashboard-views-reset')
    await expect(page.getByTestId('dashboard-views-row-metrics')).toBeVisible()
    await expect(reset).toHaveCount(0)

    await page.getByTestId('dashboard-views-row-recurring-insights').getByRole('switch').click()
    await expect(reset).toHaveText('Reset to defaults')

    const ink = () => reset.evaluate((el) => getComputedStyle(el).color)
    const rest = await ink()
    await reset.hover()
    await expect.poll(ink).not.toBe(rest)
    await page.mouse.move(0, 0)

    await reset.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const ring = await reset.evaluate((el) => {
      const s = getComputedStyle(el)
      return `${s.outlineStyle} ${s.outlineWidth}`
    })
    expect(ring).toBe('solid 2px')

    await page.keyboard.press('Enter')
    const note = page.getByTestId('dashboard-views-reset-note')
    await expect(note).toHaveText('Back to defaults.')
    await expect(note).toBeFocused()
    await expect(reset).toHaveCount(0)
  })

  test('the filter by a tag stands beside Views, and is lit while a tag is chosen', async ({
    page,
  }) => {
    await page.route('**/api/tags', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: [{ id: 3, name: 'Household', color: '#3b82f6' }] })
        : route.fallback()
    )
    await openOverview(page, false)
    const filter = page.getByTestId('dashboard-tag-filter')
    await expect(filter).toHaveAccessibleName('Filter dashboard by tag')
    await filter.selectOption({ label: 'Household' })
    await expect(page.getByTestId('dashboard-tag-banner')).toContainText('Household')
    await expect(page).toHaveURL(/[?&]tag=3\b/)
    await page.getByTestId('dashboard-tag-clear').click()
    await expect(page.getByTestId('dashboard-tag-banner')).toHaveCount(0)
    await expect(filter).toHaveValue('')
  })

  test('Your next step folds in place and stays folded after a reload', async ({ page }) => {
    await openOverview(page)
    const card = page.getByTestId('next-step-card')
    const fold = card.getByTestId('next-step-collapse')
    await expect(fold).toHaveAttribute('aria-expanded', 'true')
    const open = (await card.boundingBox())!.height
    await fold.click()
    await expect(fold).toHaveAttribute('aria-expanded', 'false')
    await expect(card.getByTestId('next-step-why')).toHaveCount(0)
    await expect(card.getByTestId('next-step-title')).toBeVisible()
    expect((await card.boundingBox())!.height).toBeLessThan(open / 2)

    await page.reload()
    await expect(page.getByTestId('next-step-card')).toHaveAttribute('data-folded', 'true', {
      timeout: 30000,
    })

    await openViews(page)
    await page.getByTestId('dashboard-views-reset').click()
    await expect(page.getByTestId('next-step-card')).not.toHaveAttribute('data-folded', 'true')
    await expect(page.getByTestId('next-step-why')).toBeVisible()
  })

  test('Your next step is switched off in Views, stays off after a reload, and comes back', async ({
    page,
  }) => {
    await openOverview(page)
    await openViews(page)
    const row = page.getByTestId('dashboard-views-row-next-step')
    await expect(row).toContainText('Your next step')
    await row.getByRole('switch').click()
    await expect(page.getByTestId('next-step-card')).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('next-step-card')).toHaveCount(0)
    await openViews(page)
    await expect(row.getByRole('switch')).not.toBeChecked()
    await page.getByTestId('dashboard-views-reset').click()
    await expect(row.getByRole('switch')).toBeChecked()
    // The circles are worked out when the card is first asked for, which this page has not done.
    await expect(page.getByTestId('next-step-card')).toBeVisible({ timeout: 30000 })
  })
})
