import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'
import type { Page } from '@playwright/test'

/**
 * The Overview's view settings (Views): Your next step folds in place and can be switched off
 * there, both survive a reload, and Reset to defaults brings them back. Reset itself looked dead
 * before: its hover moved its fill by a step too small to see (rgb(14 20 48) to rgb(23 36 67) in the
 * dark theme, rgb(238 242 252) to rgb(242 245 253) in the light one), and at the defaults a press
 * did nothing and said nothing.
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
  test('Reset to defaults says why it cannot be pressed, and has a hover and a focus ring', async ({
    page,
  }) => {
    await openOverview(page, false)
    await openViews(page)
    const reset = page.getByTestId('dashboard-views-reset')
    await expect(reset).toHaveText('Reset to defaults')
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByTestId('dashboard-views-reset-note')).toHaveText('Already at defaults.')

    await page.getByTestId('dashboard-views-row-recurring-insights').locator('input').click()
    await expect(reset).not.toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByTestId('dashboard-views-reset-note')).toHaveCount(0)

    const fill = () => reset.evaluate((el) => getComputedStyle(el).backgroundColor)
    const rest = await fill()
    await reset.hover()
    await expect.poll(fill).not.toBe(rest)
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
    await expect(page.getByTestId('dashboard-views-reset-note')).toHaveText('Back to defaults.')
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
    await expect(reset).toBeFocused()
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
    await row.locator('input').click()
    await expect(page.getByTestId('next-step-card')).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('next-step-card')).toHaveCount(0)
    await openViews(page)
    await expect(
      page.getByTestId('dashboard-views-row-next-step').locator('input')
    ).not.toBeChecked()
    await page.getByTestId('dashboard-views-reset').click()
    await expect(page.getByTestId('dashboard-views-row-next-step').locator('input')).toBeChecked()
    // The circles are worked out when the card is first asked for, which this page has not done.
    await expect(page.getByTestId('next-step-card')).toBeVisible({ timeout: 30000 })
  })
})
