/**
 * On a tablet the dialogs, sheets and drawers take a fingertip too, as the pages do
 * (tablet-fingertips.spec.ts). A sweep on 23 December 2026 at 820x1180 with touch found 34 px close
 * buttons in seven of them (30 px in the period picker), the tour menu's 30 px tabs and 32 to 36 px
 * buttons, 40 px choices in Record money and the counterparty drawer, and 19 px bill names in a
 * calendar day. With a coarse pointer each takes a 44 px area that draws nothing, or meets its
 * neighbour's. The period picker's year arrows (39 px wide) and the checkboxes of Mark paid and the
 * category form (38 px) already meet their neighbours' areas.
 *
 * Each case opens one from its page and measures the controls inside it alone (fingertips.ts says
 * how). Local-first on the example data, portrait and landscape. Presses only what opens them.
 */
import { expect, test } from '@playwright/test'
import { openPage, small } from './fingertips'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

const OPEN = '[role="dialog"][aria-modal="true"]'

/** Open the first person's row on People: Record money and the menu are in it. */
async function openPerson(page: Page): Promise<void> {
  const row = page.getByTestId('person-row-toggle').first()
  await expect(row).toBeVisible({ timeout: 15_000 })
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
}

/** Where each dialog lives, and the press that opens it. */
const DIALOGS: Array<[string, string, (page: Page) => Promise<void>]> = [
  ['the tour menu', 'dashboard', (page) => page.getByTestId('whats-new-btn').first().click()],
  ['the period picker', 'dashboard', (page) => page.getByTestId('period-label').first().click()],
  ['a bill', 'bills', (page) => page.getByTestId('recurring-row-name').first().click()],
  [
    'Mark paid',
    'bills',
    (page) => page.locator('[data-test-id^="row-mark-paid-"]:visible').first().click(),
  ],
  [
    'a day of the calendar with a bill to pay',
    'bills',
    async (page) => {
      // A day with a bill still to pay: its row holds Pay beside the bill's name.
      await page.getByTestId('bills-tab-calendar').click()
      const days = page.locator('button[data-test-id^="cal-day-"]:visible')
      await expect(days.first()).toBeVisible()
      for (let i = 0; i < (await days.count()); i++) {
        await days.nth(i).click()
        await expect(page.locator(OPEN)).toHaveCount(1)
        if (await page.locator('[data-test-id^="day-drawer-pay-"]:visible').count()) return
        await page.keyboard.press('Escape')
        await expect(page.locator(OPEN)).toHaveCount(0)
      }
      throw new Error('no day with a bill to pay')
    },
  ],
  ['a category', 'categories', (page) => page.getByTestId('edit-category-btn').first().click()],
  [
    'a person',
    'people',
    async (page) => {
      await openPerson(page)
      await page.getByTestId('person-panel-menu').click()
      await page.getByTestId('person-edit-btn').click()
    },
  ],
  [
    'Record money',
    'people',
    async (page) => {
      await openPerson(page)
      await page.getByTestId('record-money-btn').click()
    },
  ],
  ['a holding', 'portfolio', (page) => page.getByTestId('portfolio-row-name').first().click()],
  [
    'a counterparty',
    'counterparties',
    (page) => page.getByTestId('meridian-row-btn').first().click(),
  ],
  [
    'a retirement goal',
    'retirement',
    (page) => page.getByRole('button', { name: 'Add retirement goal' }).first().click(),
  ],
]

for (const viewport of [
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
]) {
  test.describe(`dialogs on a ${viewport.width}x${viewport.height} tablet`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test('every control in a dialog takes a fingertip', async ({ page }) => {
      test.setTimeout(180_000)
      // Mid-month so the example household's Bill Calendar still has unpaid bills in this month
      // (from the 27th on, every monthly bill in Example Mid Income is already paid).
      await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'))
      await gotoServerless(page, 'dashboard', 'dashboard-header')
      for (const [name, route, open] of DIALOGS) {
        await openPage(page, route)
        await open(page)
        // Off the dialog: an "i" that comes up under a resting mouse opens, and Escape shuts that first.
        await page.mouse.move(1, 1)
        const dialog = page.locator(OPEN).last()
        await expect(dialog, name).toBeVisible({ timeout: 10_000 })
        // The sheet slides in; measure where it stops. What follows a scroll (a track's faded end)
        // runs for as long as it is there.
        await expect
          .poll(() =>
            dialog.evaluate(
              (el) =>
                el.getAnimations({ subtree: true }).filter((a) => a.timeline === document.timeline)
                  .length
            )
          )
          .toBe(0)
        expect.soft(await small(page, { meet: true, within: OPEN }), name).toEqual([])
        await page.keyboard.press('Escape')
        await expect(page.locator(OPEN)).toHaveCount(0)
      }
    })
  })
}
