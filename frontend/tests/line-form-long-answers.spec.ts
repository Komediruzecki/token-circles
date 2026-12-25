/**
 * A form on a line at a phone's width, with answers that need its whole row.
 *
 * What is asked stands beside the answer, and steps out of the way of a long one. It took the last
 * hundredths of a pixel with it, so an answer that fits stood on two lines. And From and To are told apart
 * by those words alone when both are an account, so there they stay.
 */
import { expect, test } from '@playwright/test'
import { choose } from './line-form'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

/** How many lines the answer takes, and how wide the words beside it are. */
const rowOf = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((row) => {
    const label = row.querySelector<HTMLElement>('[data-label]')!
    const answer = [...row.children].find((child) => child !== label)!
    const words = document.createRange()
    words.selectNode(answer.firstChild!)
    const tops = new Set([...words.getClientRects()].map((line) => Math.round(line.top)))
    const seen = label.getBoundingClientRect()
    return {
      lines: tops.size,
      room: row.getBoundingClientRect().right - answer.getBoundingClientRect().right,
      asks: seen.width >= label.scrollWidth ? Math.round(seen.width) : 0,
    }
  })

test('an answer that fits its row stands on one line, and From and To stay', async ({ page }) => {
  await gotoServerless(page, 'settings?tab=household', 'who-owes-whom-card')
  await page.getByTestId('open-cross-transfer-btn').click()
  const form = page.getByTestId('cross-transfer-modal')
  await expect(form).toBeVisible()

  // "Example Mid Income borrowed it" leaves less room than "What happened" needs.
  const happened = await rowOf(page, 'cross-transfer-role')
  expect(happened.room).toBeLessThan(80)
  expect(happened.lines).toBe(1)

  for (const [testId, name] of [
    ['cross-transfer-from', 'From'],
    ['cross-transfer-to', 'To'],
  ] as const) {
    await choose(form, testId, /^Investment Account/)
    const row = page.getByTestId(testId)
    // As if somebody had called it that.
    await row.evaluate((element) => {
      const label = element.querySelector('[data-label]')
      const answer = [...element.children].find((child) => child !== label)!
      answer.firstChild!.textContent = 'The account the whole flat pays its bills from'
    })
    const { lines, asks } = await rowOf(page, testId)
    expect(lines).toBe(2)
    expect(asks).toBeGreaterThan(20)
    await expect(row.getByText(name, { exact: true })).toBeVisible()
  }
})
