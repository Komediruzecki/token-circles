/**
 * On a phone every control takes a fingertip: 44 px each way, on every page, whatever its box looks
 * like. A sweep on 22 December 2026 found 29 kinds that did not: the month picker's year arrows
 * were 18 px wide, a message's × 24, Household's profile rows 22 tall. Most got an area around them
 * that takes the press and draws nothing.
 *
 * What is measured is where a press lands (elementFromPoint, outwards from the control's middle),
 * so a neighbour drawn over a control, or a clipped area, counts against it. Not held to it:
 *
 * - the marks of a chart and the heatmap's days, which are as wide as their time;
 * - a link inside a sentence;
 * - the name in a row that opens on a press anywhere (ROW_NAMES), where the row is held to it.
 *
 * Local-first on the example data, and Settings signed in too. Presses nothing.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, login } from './test-helpers'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const PAGES = [
  ['dashboard', 'accounts', 'bills', 'budgets', 'categories', 'counterparties', 'goals', 'import'],
  ['transactions?period=all', 'analytics', 'loans', 'people', 'portfolio', 'progress', 'housing'],
  ['retirement', 'compound', 'emergency', 'rentBuy', 'transferReviews', 'tags'],
  ['settings?tab=general', 'settings?tab=account', 'settings?tab=data', 'settings?tab=about'],
]

/** The names that do what their whole row does. */
const ROW_NAMES = [
  'account-name',
  'accounts-loan-name',
  'cp-row-name',
  'dashboard-upcoming-open',
  'portfolio-row-name',
  'recurring-row-name',
  'recurring-strip-toggle',
  'transactions-cell-description',
]

/** Every control of the page on screen that a fingertip can miss: its size and its name. */
async function small(page: Page): Promise<string[]> {
  return page.evaluate((rowNames) => {
    const LEAST = 43 // 44 px, less what rounding takes.
    const REACH = 44
    const found: string[] = []
    const CONTROLS =
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=tab], [role=checkbox], [role=radio], summary'
    // A message's own controls first; then the messages are out of the way of the page's.
    const messages = document.querySelector<HTMLElement>('[data-toast-container]')
    const inMessages = [...(messages?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])]
    const inPage = [...document.querySelectorAll<HTMLElement>(CONTROLS)].filter(
      (el) => !inMessages.includes(el)
    )
    for (const el of [...inMessages, ...inPage]) {
      if (messages && el === inPage[0]) messages.style.display = 'none'
      if (!(el instanceof HTMLElement) || (el as HTMLButtonElement).disabled) continue
      if (el.closest('[inert], [aria-hidden=true]')) continue
      const name = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim()
      const day = /^\d+ \w+ \d{4}: /.test(name)
      if (day && el.closest('[data-test-id="analytics-heatmap-card"]')) continue
      const style = getComputedStyle(el)
      const seen = el.getBoundingClientRect()
      if (style.visibility === 'hidden' || style.pointerEvents === 'none') continue
      if (seen.width === 0 || seen.height === 0) continue
      const words = (node: Element | null) => (node?.textContent ?? '').trim()
      if (style.display === 'inline' && words(el.parentElement).length > words(el).length + 8) {
        continue
      }

      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
      const box = el.getBoundingClientRect()
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
      const label = (el as HTMLInputElement).labels?.[0] ?? el.closest('label')
      const takes = (dx: number, dy: number) => {
        const at = document.elementFromPoint(x + dx, y + dy)
        return at !== null && (el.contains(at) || label?.contains(at) === true)
      }
      if (!takes(0, 0)) continue // Under something: another spec's subject.
      const reach = (dx: number, dy: number) => {
        let n = 0
        while (n < REACH && takes(dx * (n + 1), dy * (n + 1))) n++
        return n
      }
      const height = reach(0, -1) + reach(0, 1) + 1
      const width = reach(-1, 0) + reach(1, 0) + 1
      if (height >= LEAST && width >= LEAST) continue

      const id = el.dataset.testId ?? ''
      if (rowNames.includes(id)) {
        // The row takes the press (Solid keeps a delegated onClick as $$click).
        let row: HTMLElement | null = el.parentElement
        while (row && !(row as { $$click?: unknown }).$$click) row = row.parentElement
        if (row && row.getBoundingClientRect().height >= LEAST) continue
      }
      found.push(`${width}x${height} ${el.tagName.toLowerCase()} ${id} "${name.slice(0, 40)}"`)
    }
    messages?.style.removeProperty('display')
    return found
  }, ROW_NAMES)
}

/**
 * Until the page has drawn what it draws: the same controls on screen three times in a row, a third
 * of a second apart. Pages stay in the document hidden, so only what shows is counted.
 */
async function settled(page: Page): Promise<void> {
  const seen: number[] = []
  await expect
    .poll(
      async () => {
        const shown = page.locator('main :is(button, a[href], input, select):visible')
        seen.push(await shown.count())
        const last = seen.slice(-3)
        return last.length === 3 && last[0] > 0 && last.every((n) => n === last[0])
      },
      { intervals: [350], timeout: 20_000 }
    )
    .toBe(true)
}

async function open(page: Page, route: string): Promise<void> {
  await page.evaluate((hash) => {
    location.hash = hash
  }, route)
  await settled(page)
  // A name the router doesn't know shows its "page not found", which has two buttons.
  await expect(page.getByRole('heading', { name: '404' }), route).toHaveCount(0)
}

for (const pages of PAGES) {
  test(`every control takes a fingertip: ${pages.join(', ')}`, async ({ page }) => {
    test.setTimeout(150_000)
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    for (const route of pages) {
      await open(page, route)
      expect.soft(await small(page), route).toEqual([])
    }
  })
}

test('every control takes a fingertip: Settings, signed in', async ({ page }) => {
  test.setTimeout(150_000)
  await login(page)
  for (const route of [
    'settings?tab=general',
    'settings?tab=account',
    'settings?tab=household',
    'settings?tab=data',
    'settings?tab=about',
    'settings?view=api',
    'settings?view=billing',
  ]) {
    await open(page, route)
    expect.soft(await small(page), route).toEqual([])
  }
})
