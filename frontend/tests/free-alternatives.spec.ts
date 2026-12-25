/**
 * The free alternatives to a subscription, in the two sheets a subscription opens in: the drawer
 * on Bills and the editor the Dashboard's Subscriptions view opens. At 390, 360 and 1280 px, in
 * both themes: the row opens the list in the same sheet, nothing on the page lies over it, it does
 * not scroll sideways, its text and its controls keep the phone floors, axe finds nothing, Tab
 * stays in it, and Back returns to the row. Local-first, on the demo data the app seeds itself.
 *
 * EVIDENCE_DIR, when set, receives a screenshot of each list.
 */
import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { phoneFloors, sideways } from './phone-floors'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

const EVIDENCE_DIR = process.env.EVIDENCE_DIR
const LIST = '[data-test-id="free-alternatives-view"]'
const ROW = '[data-test-id="free-alternatives-row"]'

const SCREENS = [
  { width: 390, height: 844, phone: true },
  { width: 360, height: 740, phone: true },
  { width: 1280, height: 860, phone: false },
]

/** Opens `name` from the Bills list, in its drawer. */
async function openOnBills(page: Page, name: string): Promise<Locator> {
  await gotoServerless(page, 'bills', 'bills-unified-list')
  await page
    .getByTestId('bills-unified-list')
    .getByTestId('recurring-row-name')
    .filter({ hasText: name })
    .first()
    .click()
  return page.getByTestId('recurring-detail-drawer').getByRole('dialog')
}

/** Opens `name` from the Dashboard's Subscriptions view, in the bill editor. */
async function openOnDashboard(page: Page, name: string, phone: boolean): Promise<Locator> {
  await gotoServerless(page, 'dashboard?focus=subscriptions', 'dashboard-subscriptions-view')
  const opener = phone
    ? page.locator('[data-test-id^="subs-phone-item-"]')
    : page.getByTestId('subs-table-row').getByTestId('subs-table-open')
  await opener.filter({ hasText: name }).first().click()
  return page.getByTestId('bill-modal')
}

/**
 * What a tap at the corners and the middle of the part of `sheet` on screen lands on, when it is
 * not the sheet: the page's header and add button have both lain over an editor.
 */
const over = (sheet: Locator) =>
  sheet.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const right = Math.min(box.right, window.innerWidth)
    const bottom = Math.min(box.bottom, window.innerHeight)
    const at: [number, number][] = [
      [box.left + 24, box.top + 24],
      [right - 40, box.top + 24],
      [(box.left + right) / 2, (box.top + bottom) / 2],
      [right - 40, bottom - 40],
    ]
    return at
      .map(([x, y]) => document.elementFromPoint(x, y))
      .filter((hit) => hit === null || !el.contains(hit))
      .map((hit) => hit?.outerHTML.slice(0, 120) ?? 'nothing')
  })

async function checkSheet(page: Page, sheet: Locator, name: string, phone: boolean) {
  // Toasts run across the top over any dialog, by design, and leave by themselves.
  await page.addStyleTag({ content: '[data-toast-container]{visibility:hidden!important}' })
  const row = sheet.getByRole('button', { name: /^Free alternatives \d+$/ })
  await row.scrollIntoViewIfNeeded()
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const place = await sheet.evaluate((el) => el.scrollTop)
  await row.click()

  await expect(sheet).toHaveAccessibleName(`Free alternatives to ${name}`)
  const list = sheet.locator(LIST)
  await expect(list.getByRole('heading', { level: 2 })).toBeFocused()
  expect(await sheet.evaluate((el) => el.scrollTop)).toBe(0)
  await expect.poll(() => over(sheet)).toEqual([])

  // Every program open: the longest the list gets.
  const shut = list.locator('button[aria-expanded="false"]')
  for (let left = await shut.count(); left > 0; left--) {
    await shut.first().click()
    await expect(shut).toHaveCount(left - 1)
  }
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  // Nothing in the sheet scrolls sideways. The sheet's own box is no measure of that: the layer it is
  // painted on stands a pixel out under its edge (formDialog.module.css, .ground), and its questions
  // scroll in a part of their own.
  expect(
    await sheet.evaluate((el) =>
      [el, ...el.querySelectorAll<HTMLElement>('*')]
        .filter((part) => ['auto', 'scroll'].includes(getComputedStyle(part).overflowX))
        .filter((part) => part.scrollWidth - part.clientWidth > 0)
        .map((part) => `${part.tagName.toLowerCase()}.${part.getAttribute('class') ?? ''}`)
    )
  ).toEqual([])
  if (phone) expect(await phoneFloors(page, [LIST], 44)).toEqual({ targets: [], text: [] })

  await page.addScriptTag({ content: axe.source })
  const violations = await page.evaluate(
    async ([include]) => {
      const result = await (window as unknown as { axe: typeof axe }).axe.run(
        { include: [[include]] },
        { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }
      )
      return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)
    },
    [LIST]
  )
  expect(violations).toEqual([])

  // Tab stays in the list, past its last stop and back from its first.
  const inList = () => list.evaluate((el) => el.contains(document.activeElement))
  const stops = await list.locator('button, a').count()
  await list.getByRole('button', { name: `Back to ${name}` }).focus()
  await page.keyboard.press('Shift+Tab')
  expect(await inList()).toBe(true)
  for (let i = 0; i < stops; i++) await page.keyboard.press('Tab')
  expect(await inList()).toBe(true)

  await list.getByRole('button', { name: `Back to ${name}` }).click()
  await expect(list).toHaveCount(0)
  await expect(row).toBeFocused()
  expect(await sheet.evaluate((el) => el.scrollTop)).toBe(place)
}

for (const { width, height, phone } of SCREENS) {
  for (const theme of ['dark', 'light'] as const) {
    test.describe(`at ${width} px, ${theme}`, () => {
      test.use({
        viewport: { width, height },
        isMobile: phone,
        hasTouch: phone,
        colorScheme: theme,
      })

      test.beforeEach(() => {
        test.setTimeout(90_000)
      })

      test('in the drawer on Bills', async ({ page }) => {
        const sheet = await openOnBills(page, 'iCloud+')
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await checkSheet(page, sheet, 'iCloud+', phone)
        if (!EVIDENCE_DIR) return
        await sheet.locator(ROW).click()
        await page.screenshot({ path: `${EVIDENCE_DIR}/bills-${width}-${theme}.png` })
      })

      test("in the editor from the Dashboard's Subscriptions view", async ({ page }) => {
        const sheet = await openOnDashboard(page, 'Netflix', phone)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await checkSheet(page, sheet, 'Netflix', phone)
        if (!EVIDENCE_DIR) return
        await sheet.locator(ROW).click()
        await page.screenshot({ path: `${EVIDENCE_DIR}/dashboard-${width}-${theme}.png` })
      })
    })
  }
}
