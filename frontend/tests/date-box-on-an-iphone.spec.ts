/**
 * An iPhone draws a date box left to itself as a menu button, with a padding and a content-box of its own: as
 * wide as its row it ran 18 px past it (styles/controls.css). The forms ask for a day on a line, which is no
 * date box. A tag's rule still has two. No engine Playwright runs on Linux draws them as an iPhone does, so
 * this asks whether they are left to it.
 *
 * Local-first, with a tag made for it.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, openPageAdd } from './test-helpers'

test.use({ viewport: { width: 390, height: 844 } })

test("the date boxes of a tag's rule are the app's own, not the phone's", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
  })
  await page.goto(`${E2E_BASE}/#tags`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await expect(page.locator('[data-tour="tags-header"]')).toBeVisible({ timeout: 30_000 })
  await openPageAdd(page, 'add-tag-btn')
  await page.getByTestId('tag-form-name').fill('Example trip')
  await page.getByTestId('tag-form-submit').click()
  await page.locator('[data-test-id^="tag-rules-"]').first().click()

  const days = page.getByTestId('tag-rule-editor').locator('input[type="date"]')
  await expect(days).toHaveCount(2)
  const drawn = days.evaluateAll((boxes) => boxes.map((box) => getComputedStyle(box).appearance))
  expect(await drawn).toEqual(['none', 'none'])
})
