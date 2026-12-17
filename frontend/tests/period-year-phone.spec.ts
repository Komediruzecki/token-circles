/**
 * A whole year on a 360 px phone: the picker's year pill selects last year, the header arrows then
 * step a year at a time and say so, the year survives a reload, and stepping forward into the
 * current year lands on Year to date. The open picker fits the screen with no sideways scroll, and
 * the year pill and both arrows are fingertip targets (44 px or more both ways).
 */
import { expect, test } from '@playwright/test'
import { getByTestId, navigateToRoute } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true })

const header = (page: Page) => getByTestId(page, 'dashboard-container')
const label = (page: Page) => header(page).getByTestId('period-label')
const prev = (page: Page) => header(page).getByTestId('period-prev')
const next = (page: Page) => header(page).getByTestId('period-next')

async function expectFingertip(target: Locator, what: string) {
  const box = await target.boundingBox()
  expect(box, what).not.toBeNull()
  expect(box!.width, `${what} width`).toBeGreaterThanOrEqual(44)
  expect(box!.height, `${what} height`).toBeGreaterThanOrEqual(44)
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('picks last year from the picker and steps through years with the header arrows', async ({
  page,
}) => {
  const year = new Date().getFullYear()
  await navigateToRoute(page, 'dashboard')
  await expect(label(page)).toBeVisible()

  // The ring opens on this year, where Year to date already covers the whole year.
  await label(page).click()
  const picker = page.getByRole('dialog', { name: 'Choose period' })
  await expect(picker).toBeVisible()
  await expect(picker.getByTestId('period-pill-year')).toHaveCount(0)
  await expect(picker.getByTestId('period-pill-ytd')).toBeVisible()

  // One year back on the ring, and the pill for that year sits just before All time.
  await picker.getByRole('button', { name: 'Previous year' }).click()
  const yearPill = picker.getByTestId('period-pill-year')
  await expect(yearPill).toHaveText(String(year - 1))
  const order = await picker
    .locator('[data-test-id^="period-pill-"]')
    .evaluateAll((pills) => pills.map((p) => p.getAttribute('data-test-id')))
  expect(order.slice(-2)).toEqual(['period-pill-year', 'period-pill-all'])
  await expectFingertip(yearPill, 'the year pill')
  // Seven pills would leave All time alone on a third row; the year shares it instead.
  const yearTop = (await yearPill.boundingBox())!.y
  const allTop = (await picker.getByTestId('period-pill-all').boundingBox())!.y
  expect(Math.abs(yearTop - allTop), 'the year pill and All time share a row').toBeLessThan(2)
  expect(await sidewaysScroll(page), 'sideways scroll with the picker open').toBeLessThanOrEqual(0)

  await yearPill.click()
  await expect(picker).toBeHidden()
  await expect(label(page)).toHaveText(String(year - 1))
  await expect(page).toHaveURL(new RegExp(`period=${year - 1}(&|$)`))

  // The arrows now step a year at a time, and their names say so.
  await expect(prev(page)).toHaveAttribute('aria-label', 'Previous year')
  await expect(next(page)).toHaveAttribute('aria-label', 'Next year')
  await expectFingertip(prev(page), 'Previous year')
  await expectFingertip(next(page), 'Next year')

  await prev(page).click()
  await expect(label(page)).toHaveText(String(year - 2))
  await expect(page).toHaveURL(new RegExp(`period=${year - 2}(&|$)`))

  // A reload keeps the year.
  await page.reload()
  await expect(label(page)).toHaveText(String(year - 2))
  await expect(prev(page)).toHaveAttribute('aria-label', 'Previous year')

  await next(page).click()
  await expect(label(page)).toHaveText(String(year - 1))
  // Into the current year: Year to date, the pill that already meant "this year".
  await next(page).click()
  await expect(label(page)).toHaveText('Year to date')
  await expect(page).toHaveURL(/period=ytd/)
  expect(await sidewaysScroll(page), 'sideways scroll on the page').toBeLessThanOrEqual(0)
})
