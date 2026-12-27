/**
 * Whether every control takes a fingertip: 44 px each way, whatever its box looks like. Used by
 * phone-fingertips.spec.ts (390 px) and tablet-fingertips.spec.ts (820 and 1180 px with touch).
 *
 * What is measured is where a press lands (elementFromPoint, outwards from the control's middle),
 * so a neighbour drawn over a control, or a clipped area, counts against it, and a control whose
 * middle is another control's press is named as under it. Not held to it:
 *
 * - the marks of a chart and the heatmap's days, which are as wide as their time;
 * - a link inside a sentence;
 * - the name in a row that opens on a press anywhere (ROW_NAMES), where the row is held to it;
 * - whatever the caller's `exempt` selectors match, each with its reason beside the call.
 *
 * With `meet`, controls closer together than 44 px may share the room between them: a side may stop
 * short where the next control's area starts, so long as the control keeps 24 px that way. A control
 * in a table row lower than 44 px may take the row's height (24 px at least) and 44 px across.
 */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

/** The pages in four walks, so the walks run side by side. */
export const FINGERTIP_PAGES = [
  ['dashboard', 'accounts', 'bills', 'budgets', 'categories', 'counterparties', 'goals', 'import'],
  ['transactions?period=all', 'analytics', 'loans', 'people', 'portfolio', 'progress', 'housing'],
  ['retirement', 'compound', 'emergency', 'rentBuy', 'transferReviews', 'tags'],
  ['settings?tab=general', 'settings?tab=account', 'settings?tab=data', 'settings?tab=about'],
]

/** Settings' tabs and views, signed in. */
export const FINGERTIP_SETTINGS = [
  'settings?tab=general',
  'settings?tab=account',
  'settings?tab=billing',
  'settings?tab=household',
  'settings?tab=data',
  'settings?tab=about',
  'settings?view=api',
  'settings?view=billing',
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
  'transactions-row-name',
]

interface Measure {
  /** Selectors of controls not held to it. */
  exempt?: string[]
  /** Whether two controls closer than 44 px may meet between them (24 px at least). */
  meet?: boolean
  /** Only the controls inside the last shown element this selector matches: an open dialog. */
  within?: string
}

/** Every control of the page on screen that a fingertip can miss: its size and its name. */
export async function small(
  page: Page,
  { exempt = [], meet = false, within = '' }: Measure = {}
): Promise<string[]> {
  return page.evaluate(
    ([rowNames, waived, meets, rootSelector]) => {
      const LEAST = 43 // 44 px, less what rounding takes.
      const REACH = 44
      const SHARED = 24 // The least a control keeps where it meets another.
      const found: string[] = []
      const CONTROLS =
        'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=tab], [role=checkbox], [role=radio], summary'
      const roots = rootSelector
        ? [...document.querySelectorAll<HTMLElement>(rootSelector)].filter((el) =>
            el.checkVisibility()
          )
        : [document.documentElement]
      const root = roots.at(-1)
      if (!root) return [`nothing shown matches ${rootSelector}`]
      // A message's own controls first; then the messages are out of the way of the page's. In a
      // dialog only the dialog's count, and the messages are out of its way from the start.
      const messages = document.querySelector<HTMLElement>('[data-toast-container]')
      if (messages && rootSelector) messages.style.display = 'none'
      const inMessages = rootSelector
        ? []
        : [...(messages?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])]
      const inPage = [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter(
        (el) => !inMessages.includes(el)
      )
      for (const el of [...inMessages, ...inPage]) {
        if (messages && el === inPage[0]) messages.style.display = 'none'
        if (!(el instanceof HTMLElement) || (el as HTMLButtonElement).disabled) continue
        if (el.closest('[inert], [aria-hidden=true]')) continue
        if (waived.some((selector) => el.closest(selector))) continue
        const name = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim()
        const day = /^\d+ \w+ \d{4}: /.test(name)
        const heatmaps =
          '[data-test-id="analytics-heatmap-card"], [data-test-id="dashboard-year-grid"]'
        if (day && el.closest(heatmaps)) continue
        const style = window.getComputedStyle(el)
        const seen = el.getBoundingClientRect()
        if (style.visibility === 'hidden' || style.pointerEvents === 'none') continue
        if (seen.width === 0 || seen.height === 0) continue
        // Inside a closed <details>: it keeps a box, but nothing is drawn there to press.
        if (!el.checkVisibility()) continue
        const words = (node: Element | null) => (node?.textContent ?? '').trim()
        if (style.display === 'inline' && words(el.parentElement).length > words(el).length + 8) {
          continue
        }

        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
        const box = el.getBoundingClientRect()
        let x = box.left + box.width / 2
        const y = box.top + box.height / 2
        // A line that is one press, as a form's switch is, has its "i" standing on it. Where the "i"
        // is at the line's middle, the finger's room is looked for beside it.
        const info = document.elementFromPoint(x, y)?.closest('[data-info-tip]')
        if (info && !el.contains(info) && box.width >= 4 * REACH) x += box.width / 4
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue
        const label = (el as HTMLInputElement).labels?.[0] ?? el.closest('label')
        const takes = (dx: number, dy: number) => {
          const at = document.elementFromPoint(x + dx, y + dy)
          return at !== null && (el.contains(at) || label?.contains(at) === true)
        }
        if (!takes(0, 0)) {
          // A press at its middle is another control's: an area grown over it. Under anything
          // else (a message, a sheet) it is another spec's subject.
          const at = document.elementFromPoint(x, y)
          const owner = at?.closest(CONTROLS) ?? at?.closest('label')
          if (owner && !owner.contains(el) && owner !== label) {
            const whose = owner.getAttribute('aria-label') ?? (owner.textContent ?? '').trim()
            const id = el.dataset.testId ?? ''
            found.push(
              `under "${whose.slice(0, 30)}": ${el.tagName.toLowerCase()} ${id} "${name.slice(0, 40)}"`
            )
          }
          continue
        }
        /** Another control's area: the press there is that control's. */
        const another = (dx: number, dy: number) => {
          const at = document.elementFromPoint(x + dx, y + dy)
          const owner = at?.closest(CONTROLS) ?? at?.closest('label')
          return owner !== null && owner !== undefined && owner !== el
        }
        /** How far the area reaches one way, and whether it ends where another control's starts. */
        const reach = (dx: number, dy: number) => {
          let n = 0
          while (n < REACH && takes(dx * (n + 1), dy * (n + 1))) n++
          return { n, met: n < REACH && another(dx * (n + 1), dy * (n + 1)) }
        }
        const across = (a: { n: number; met: boolean }, b: { n: number; met: boolean }) => {
          const whole = a.n + b.n + 1
          const half = (LEAST - 1) / 2
          const shared = meets && (a.n >= half || a.met) && (b.n >= half || b.met)
          return { whole, enough: whole >= LEAST || (shared && whole >= SHARED) }
        }
        const tall = across(reach(0, -1), reach(0, 1))
        const wide = across(reach(-1, 0), reach(1, 0))
        const [height, width] = [tall.whole, wide.whole]
        // In a table a control may take its row's height, when the row is lower than a fingertip.
        const row = el.closest('td, th')?.parentElement?.getBoundingClientRect().height ?? 0
        if (meets && row >= SHARED && height >= Math.min(LEAST, row - 1)) tall.enough = true
        if (tall.enough && wide.enough) continue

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
    },
    [ROW_NAMES, exempt, meet, within] as const
  )
}

/**
 * Until the page has drawn what it draws: the same controls on screen three times in a row, a third
 * of a second apart. Pages stay in the document hidden, so only what shows is counted, and only the
 * page's own: the bar above it has a button while the page still loads. A card that says it is still
 * busy, or a list of skeleton rows, is not there yet.
 */
async function settled(page: Page): Promise<void> {
  const seen: number[] = []
  await expect
    .poll(
      async () => {
        const shown = page.locator(
          'main [data-page-active="true"] :is(button, a[href], input, select):visible'
        )
        const busy = await page.evaluate(() => {
          const shownPage = document.querySelector('main [data-page-active="true"]')
          const seen = (selector: string) =>
            [...(shownPage?.querySelectorAll(selector) ?? [])].some((el) => el.checkVisibility())
          // Transactions keeps skeleton rows under the loaded ones, for the next batch.
          return (
            seen('[aria-busy="true"]') ||
            (seen('[data-test-id="transactions-skeleton"]') && !seen('[data-vkey]'))
          )
        })
        seen.push(busy ? -1 : await shown.count())
        const last = seen.slice(-3)
        return last.length === 3 && last[0] > 0 && last.every((n) => n === last[0])
      },
      { intervals: [350], timeout: 20_000 }
    )
    .toBe(true)
}

/** The page shown now, as the page host names it. */
const shownPage = (page: Page) =>
  page.evaluate(
    () =>
      document
        .querySelector('[data-page-container][data-page-active="true"]')
        ?.getAttribute('data-page-container') ?? ''
  )

/** The page at `route`, once it has drawn what it draws. */
export async function openPage(page: Page, route: string): Promise<void> {
  const before = await shownPage(page)
  const from = await page.evaluate(() => window.location.hash.slice(1).split('?')[0])
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, route)
  // Another page: until the host shows it, the last page's controls hold still and would count.
  if (before && from !== route.split('?')[0]) {
    await expect.poll(() => shownPage(page), { timeout: 20_000 }).not.toBe(before)
  }
  await settled(page)
  // A name the router doesn't know shows its "page not found", which has two buttons.
  await expect(page.getByRole('heading', { name: '404' }), route).toHaveCount(0)
}
