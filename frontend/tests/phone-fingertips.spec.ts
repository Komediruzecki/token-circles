/**
 * On a phone every control takes a fingertip: 44 px each way, on every page, whatever its box looks
 * like. A sweep on 22 December 2026 found 29 kinds that did not: the month picker's year arrows
 * were 18 px wide, a message's × 24, Household's profile rows 22 tall. Most got an area around them
 * that takes the press and draws nothing.
 *
 * fingertips.ts says how a control is measured and what is not held to it. Local-first on the
 * example data, and Settings signed in too. Presses nothing.
 */
import { expect, test } from '@playwright/test'
import { FINGERTIP_PAGES, FINGERTIP_SETTINGS, openPage, small } from './fingertips'
import { gotoServerless, login } from './test-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

for (const pages of FINGERTIP_PAGES) {
  test(`every control takes a fingertip: ${pages.join(', ')}`, async ({ page }) => {
    test.setTimeout(150_000)
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    for (const route of pages) {
      await openPage(page, route)
      expect.soft(await small(page), route).toEqual([])
    }
  })
}

test('every control takes a fingertip: Settings, signed in', async ({ page }) => {
  test.setTimeout(150_000)
  await login(page)
  for (const route of FINGERTIP_SETTINGS) {
    await openPage(page, route)
    expect.soft(await small(page), route).toEqual([])
  }
})
