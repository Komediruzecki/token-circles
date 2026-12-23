/**
 * On a tablet every control takes a fingertip too. From 769 px the app draws its desktop layout,
 * and on a tablet that layout is used with a finger: a sweep at 820x1180 on 23 December 2026 found
 * 16 px row checkboxes and 18 px column headers on Transactions, 23 px tabs under Counterparties'
 * orbit, 28 px month arrows and 38 px tabs and filters nearly everywhere. With a coarse pointer they
 * take a 44 px area that draws nothing; with a mouse they are as they were.
 *
 * fingertips.ts says how a control is measured and what is not held to it. Here also not: the
 * nodes of Accounts' circles, which are as large as their balance. Portrait and landscape,
 * local-first on the example data, and Settings signed in too. Presses nothing.
 */
import { expect, test } from '@playwright/test'
import { FINGERTIP_PAGES, FINGERTIP_SETTINGS, openPage, small } from './fingertips'
import { gotoServerless, login } from './test-helpers'

/** A circle on Accounts is drawn as large as its share of the money. */
const EXEMPT = ['[data-test-id^="account-circle-node-"]']

/** The phone's walks, and the pages they leave out. */
const PAGES = [...FINGERTIP_PAGES, ['carCosts', 'grossNet', 'settings?tab=household']]

const TABLETS = [
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
]

for (const viewport of TABLETS) {
  test.describe(`a ${viewport.width}x${viewport.height} tablet`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    for (const pages of PAGES) {
      test(`every control takes a fingertip: ${pages.join(', ')}`, async ({ page }) => {
        test.setTimeout(150_000)
        await gotoServerless(page, 'dashboard', 'dashboard-header')
        for (const route of pages) {
          await openPage(page, route)
          expect.soft(await small(page, { exempt: EXEMPT, meet: true }), route).toEqual([])
        }
      })
    }

    test('every control takes a fingertip: Settings, signed in', async ({ page }) => {
      test.setTimeout(150_000)
      await login(page)
      for (const route of FINGERTIP_SETTINGS) {
        await openPage(page, route)
        expect.soft(await small(page, { exempt: EXEMPT, meet: true }), route).toEqual([])
      }
    })
  })
}
