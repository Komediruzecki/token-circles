/**
 * A stack overflow on a phone, as Copy details reports it from the real page.
 *
 * maff's report from an iPhone (19 Dec 2026) held 25 lines of a stack that repeats a pair of
 * frames thousands of times: all of them near its top. The page now asks for 5000 frames of every
 * error's stack before any of its own code runs (index.html), where V8 keeps 10 and WebKit 100, and
 * Copy details folds repeats and keeps the first 15 and last 15 lines (ErrorBoundary.tsx stackOf).
 * This runs a real overflow in Chromium at 390x655 and reads what Copy details copies: the 5000
 * frames, one call repeated, come out as one line and a count.
 */
import { expect, test } from '@playwright/test'
import { navigateToRoute } from './test-helpers'

test.use({ viewport: { width: 390, height: 655 }, hasTouch: true })

test('Copy details on a stack overflow folds its 5000 frames to one line and a count', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Whatever Copy details copies, kept where the test can read it.
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          ;(window as unknown as { __copied?: string }).__copied = text
          return Promise.resolve()
        },
      },
    })
  })
  await navigateToRoute(page, 'transactions')
  await expect(page.getByTestId('page-transactions')).toBeVisible()

  expect(await page.evaluate(() => Error.stackTraceLimit)).toBe(5000)

  // An overflow with nothing to catch it, from a task of its own, as a frame callback would be.
  await page.evaluate(() => {
    setTimeout(() => {
      const deeper = (n: number): number => deeper(n + 1) + 1
      deeper(0)
    }, 0)
  })
  await expect(page.getByTestId('crash-modal')).toBeVisible()
  await page.getByTestId('crash-copy-details').click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? ''))
    .toContain('Stack:')
  const report = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied!)

  expect(report).toContain('Error: RangeError: Maximum call stack size exceeded')
  // 5000 frames of the same call, folded to one line and a count.
  const folded = /… the line above, (\d+) more times/.exec(report)
  expect(folded, report).not.toBeNull()
  expect(Number(folded![1])).toBeGreaterThan(4900)
  expect(report.split('\n').length).toBeLessThan(20)
})
