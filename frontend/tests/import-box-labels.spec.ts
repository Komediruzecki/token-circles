/**
 * The boxes on Map columns and Preview carry their labels inside, as the sign-in fields do
 * (components/form/FloatingInput.tsx). At every width a label is there whole: not cut at its end,
 * and not at the tail of a "g" either, which a line as short as the letters did. The boxes take a
 * fingertip, and nothing runs off the screen. Local-first, invented rows.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-10-01,Example market,-42.10,Groceries,Checking,expense',
  '2026-10-02,Example rent,-650.00,Housing,Savings pot,expense',
  '2026-10-02,Example rent,-650.00,Housing,Savings pot,expense',
].join('\n')

/** What is wrong with the labelled boxes in `area`: cut labels, short boxes. */
function faults(area: Locator): Promise<string[]> {
  return area.evaluate((root) =>
    [...root.querySelectorAll('label')]
      .filter((label) => label.control?.matches('input[type="date"], input[inputmode="decimal"]'))
      .flatMap((label) => {
        const name = label.textContent ?? ''
        const found: string[] = []
        if (label.scrollWidth > label.clientWidth) found.push(`${name}: cut at its end`)
        if (label.scrollHeight > label.clientHeight) found.push(`${name}: cut at its foot`)
        const box = (label.control as HTMLElement).getBoundingClientRect()
        if (box.height < 44) found.push(`${name}: ${box.height}px high`)
        if (box.right > window.innerWidth) found.push(`${name}: past the screen's edge`)
        return found
      })
  )
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

for (const { width, height, phone } of [
  { width: 320, height: 640, phone: true },
  { width: 390, height: 844, phone: true },
  { width: 540, height: 900, phone: false },
  { width: 800, height: 1100, phone: false },
  { width: 1100, height: 800, phone: false },
  { width: 1280, height: 800, phone: false },
]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone })

    test('every label in the import stands whole in its box', async ({ page }) => {
      await gotoServerless(page, 'import', 'import-header')
      await page.getByTestId('import-tab-paste-csv').click()
      await page.getByTestId('import-paste-textarea').fill(CSV)
      await page.getByTestId('import-paste-parse').click()
      await page.getByTestId('import-continue-mapping').click()

      const types = page.getByTestId('import-category-types')
      const account = types.getByRole('group', { name: 'Savings pot' })
      await expect(account).toBeVisible()
      const card = page.getByTestId('import-map-values')
      await expect(card.getByLabel('Tracking start date', { exact: true })).toBeVisible()
      expect(await faults(card)).toEqual([])
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      // At rest the label stands where the value goes; typing finds it at the box's top edge.
      const balance = account.getByLabel('Starting balance')
      const label = account.locator('label', { hasText: 'Starting balance' })
      const top = async () => (await label.boundingBox())!.y - (await balance.boundingBox())!.y
      expect(await top()).toBeGreaterThan(10)
      await balance.fill('1200')
      await expect.poll(top).toBeLessThan(8)
      await balance.blur()
      expect(await top()).toBeLessThan(8)
      expect(await faults(card)).toEqual([])

      await page.getByTestId('import-continue-preview').click()
      const period = page.getByRole('group', { name: 'Date range' })
      await expect(period.getByLabel('From')).toBeVisible({ timeout: 20_000 })
      expect(await faults(period)).toEqual([])
      expect(await sideways(page)).toBeLessThanOrEqual(0)

      // The pills say what the table shows, with no word before them.
      const pills = page.getByRole('group', { name: 'Rows shown' })
      const words = await pills.getByRole('button').allTextContents()
      expect(words[0]).toContain('All')
      expect(await pills.textContent()).toBe(words.join(''))
    })
  })
}
