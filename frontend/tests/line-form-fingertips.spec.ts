/**
 * The controls of a form on a line take a fingertip on a phone, also those that come up under a question:
 * the days of its calendar, the choices of its list and the field that finds one among many.
 */
import { expect, test } from '@playwright/test'
import { small } from './fingertips'
import { openChoices, sheetAtRest } from './line-form'
import { gotoServerless, openFullTransactionForm } from './test-helpers'
import type { Locator } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('a finger reaches every day, every choice and what is asked around them', async ({ page }) => {
  await gotoServerless(page, 'dashboard', 'dashboard-header')
  await openFullTransactionForm(page)
  const form = page.getByTestId('tx-modal')
  await sheetAtRest(form)
  // Seven days stand side by side in what a phone is wide, so there they may meet.
  const missed = () => small(page, { within: '[data-test-id="tx-modal"]', meet: true })

  await form.getByTestId('tx-date').click()
  await expect(form.getByTestId('tx-date-calendar').getByRole('gridcell')).toHaveCount(42)
  await sheetAtRest(form)
  expect(await missed(), 'with the calendar open').toEqual([])

  await openChoices(form, 'tx-category')
  await expect(form.getByPlaceholder('Find')).toBeVisible()
  await sheetAtRest(form)
  expect(await missed(), 'with the categories open').toEqual([])
})

test('the arrow to the next month stands over the last day where a phone is 320 px wide', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await gotoServerless(page, 'dashboard', 'dashboard-header')
  await openFullTransactionForm(page)
  const form = page.getByTestId('tx-modal')
  await form.getByTestId('tx-date').click()
  const calendar = form.getByTestId('tx-date-calendar')
  // No month has a longer name.
  await calendar.getByRole('combobox', { name: 'Month' }).selectOption({ label: 'September' })
  await sheetAtRest(form)
  const right = async (what: Locator) => {
    const box = await what.boundingBox()
    return Math.round(box!.x + box!.width)
  }
  const next = calendar.getByRole('button', { name: 'Next month' })
  expect(await right(next)).toBe(await right(calendar.getByRole('gridcell').nth(6)))
  await next.click()
  await expect(calendar.getByRole('combobox', { name: 'Month' })).toHaveValue('10')
})
