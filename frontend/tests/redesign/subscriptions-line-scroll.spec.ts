/**
 * The Dashboard's bills and subscriptions line on a tablet in landscape and on desktops. Charges
 * share a node only when they fall on the same day, and that node is a stack of brand circles
 * captioned with its day, count and total, which opens the day's list. A month with more nodes than
 * the card holds at a readable spacing scrolls sideways (mouse drag, wheel, arrow keys) instead of
 * squeezing its nodes over each other; a month that fits never scrolls. A node with one bill opens
 * that bill's editor in one tap; a drag never opens anything. Invented values only, each
 * test in a profile of its own so no other spec's bills land on its line.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { firstProfileId, login } from '../test-helpers'
import { dayAhead, lineClashes } from './subscription-line-helpers'
import type { Page } from '@playwright/test'

const SIZES = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]

interface Charge {
  name: string
  amount: number
  day: number
}

const STACK_3_DAY = 14
const STACK_5_DAY = 20

/** Twenty days with charges in one month: more than any of these cards holds at a readable spacing. */
const MONTH: Charge[] = [
  ...[1, 2, 3, 4, 6, 7, 9, 10, 12, 16, 17, 19, 22, 23, 25, 26, 28, 29].map((day, i) => ({
    name: `Sample Service ${String.fromCharCode(65 + i)}`,
    amount: 5 + i * 1.25,
    day,
  })),
  { name: 'Sample Gym Membership', amount: 39, day: STACK_3_DAY },
  { name: 'Sample Music Family', amount: 16.99, day: STACK_3_DAY },
  { name: 'Sample Phone Line', amount: 25, day: STACK_3_DAY },
  { name: 'Sample Water Bill', amount: 31.5, day: STACK_5_DAY },
  { name: 'Sample News Digital', amount: 9.99, day: STACK_5_DAY },
  { name: 'Sample Parking Permit', amount: 18, day: STACK_5_DAY },
  { name: 'Sample Home Insurance', amount: 44.2, day: STACK_5_DAY },
  { name: 'Sample Video Cloud', amount: 7.99, day: STACK_5_DAY },
]

/** Three days with charges: room to spare on every card. */
const FEW: Charge[] = [
  { name: 'Sample Streamly Plus', amount: 12.99, day: 3 },
  { name: 'Sample Cloud Locker', amount: 2.99, day: STACK_3_DAY },
  { name: 'Sample Broadband', amount: 35, day: STACK_3_DAY },
  { name: 'Sample Language App', amount: 6.99, day: 27 },
]

const euro = (amount: number) => `€${amount.toFixed(2)}`

/**
 * Opens the Subscriptions focus in a new profile holding only `charges`, runs `body`, then deletes
 * the profile with its bills.
 */
async function withLine(
  page: Page,
  size: { width: number; height: number },
  charges: Charge[],
  body: (scroller: ReturnType<Page['getByTestId']>) => Promise<void>
) {
  await page.setViewportSize(size)
  const fixture = await firstProfileId(page)
  const made = await page.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'X-Profile-Id': String(fixture) },
    data: { name: `zz-subs-line-${Date.now().toString(36)}` },
  })
  expect(made.ok(), `POST /api/profiles: ${made.status()}`).toBeTruthy()
  const { id: profile } = (await made.json()) as { id: number }
  try {
    for (const c of charges) {
      const res = await page.request.post(`${E2E_BASE}/api/bills`, {
        headers: { 'X-Profile-Id': String(profile) },
        data: {
          name: c.name,
          amount: c.amount,
          dueDate: dayAhead(c.day),
          frequency: 'monthly',
          type: 'subscription',
          autopay: false,
        },
      })
      expect(res.ok(), `could not create ${c.name}: ${res.status()}`).toBeTruthy()
    }
    await page.addInitScript((pid) => {
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
      localStorage.setItem('dashboard_focus', 'subscriptions')
    }, profile)
    await login(page)
    const line = page.getByTestId('subs-timeline-desktop')
    await expect(line).toBeVisible({ timeout: 30_000 })
    await expect(line.getByRole('button')).toHaveCount(new Set(charges.map((c) => c.day)).size)
    await body(page.getByTestId('subs-line-scroller'))
  } finally {
    await page.request.delete(`${E2E_BASE}/api/profiles/${profile}`, {
      headers: { 'X-Profile-Id': String(fixture) },
    })
  }
}

const scrollLeft = (scroller: ReturnType<Page['getByTestId']>) =>
  scroller.evaluate((el) => el.scrollLeft)

test.describe('subscriptions line: same-day stacks and sideways scrolling', () => {
  for (const size of SIZES) {
    const at = `${size.width}x${size.height}`

    test(`${at}: a same-day stack shows its count and total and opens the day's list`, async ({
      page,
    }) => {
      await withLine(page, size, MONTH, async (scroller) => {
        const three = MONTH.filter((c) => c.day === STACK_3_DAY)
        const line = page.getByTestId('subs-timeline-desktop')
        const stack3 = line.getByTestId(`subs-cluster-${dayAhead(STACK_3_DAY)}`)
        await expect(stack3).toHaveAttribute('data-stack-count', '3')
        await expect(stack3.locator('[data-stack-face]')).toHaveCount(3)
        await expect(stack3.locator('[data-stack-more]')).toHaveCount(0)
        const total3 = euro(three.reduce((s, c) => s + c.amount, 0))
        const label = (await stack3.getAttribute('aria-label')) ?? ''
        expect(label).toContain(`3 charges on`)
        expect(label).toContain(total3)
        for (const c of three) expect(label).toContain(c.name)
        await expect(
          scroller.locator('[data-line-label="stack"]', { hasText: `3 · ${total3}` })
        ).toBeAttached()

        // Five on one day: three brand circles, then "+2".
        const stack5 = line.getByTestId(`subs-cluster-${dayAhead(STACK_5_DAY)}`)
        await expect(stack5).toHaveAttribute('data-stack-count', '5')
        await expect(stack5.locator('[data-stack-face]')).toHaveCount(3)
        await expect(stack5.locator('[data-stack-more]')).toHaveText('+2')

        // Nothing on the line is drawn over anything else, scrolled or not.
        const { count, clashes } = await lineClashes(line)
        expect(count).toBeGreaterThan(20)
        expect(clashes).toEqual([])

        await stack3.click()
        const detail = page.getByTestId('subs-cluster-detail')
        await expect(detail).toBeVisible()
        await expect(detail.locator('[data-test-id^="subs-cluster-item-"]')).toHaveCount(3)
        await expect(stack3).toHaveAttribute('aria-expanded', 'true')
        await detail.getByRole('button', { name: 'Close' }).click()
        await expect(detail).toHaveCount(0)

        // A row of the day's list opens that bill's editor.
        await stack3.click()
        await detail.getByTestId('subs-item-open').first().click()
        await expect(page.getByTestId('bill-modal')).toBeVisible()
      })
    })

    test(`${at}: with many charges a mouse drag scrolls the line and opens nothing`, async ({
      page,
    }) => {
      await withLine(page, size, MONTH, async (scroller) => {
        await expect(scroller).toHaveAttribute('data-scrolls', 'true')
        const fit = await scroller.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }))
        expect(fit.sw).toBeGreaterThan(fit.cw)
        // The line opens on today, at its start.
        expect(await scrollLeft(scroller)).toBe(0)

        const node = scroller.getByTestId(`subs-day-${dayAhead(2)}`)
        const box = (await node.boundingBox())!
        const cx = box.x + box.width / 2
        const cy = box.y + box.height / 2
        await page.mouse.move(cx, cy)
        await page.mouse.down()
        for (let i = 1; i <= 10; i++) await page.mouse.move(cx - i * 20, cy)
        await page.mouse.up()

        expect(await scrollLeft(scroller)).toBeGreaterThan(150)
        await expect(page.getByTestId('subs-cluster-detail')).toHaveCount(0)
        await expect(page.getByTestId('bill-modal')).toHaveCount(0)
        expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
        // The edge that hides more of the line fades.
        await expect(scroller).toHaveAttribute('data-fade-start', 'true')
      })
    })

    test(`${at}: a click on a single node of a scrolled line opens its editor`, async ({
      page,
    }) => {
      await withLine(page, size, MONTH, async (scroller) => {
        await scroller.evaluate((el) => {
          el.scrollLeft = el.scrollWidth
        })
        const last = MONTH.find((c) => c.day === 29)!
        const node = scroller.getByTestId(`subs-day-${dayAhead(29)}`)
        // A press that wobbles a pixel or two is still a click, not a drag.
        const box = (await node.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2)
        await page.mouse.up()
        // One tap: the bill's editor, with no day list in between.
        const editor = page.getByTestId('bill-modal')
        await expect(editor).toBeVisible()
        await expect(editor.getByTestId('bill-form-name')).toHaveValue(last.name)
        await expect(page.getByTestId('subs-cluster-detail')).toHaveCount(0)
      })
    })

    test(`${at}: the wheel and the arrow keys scroll the line`, async ({ page }) => {
      await withLine(page, size, MONTH, async (scroller) => {
        const box = (await scroller.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.wheel(300, 0)
        await expect.poll(() => scrollLeft(scroller)).toBeGreaterThan(100)

        await scroller.evaluate((el) => {
          el.scrollLeft = 0
        })
        await scroller.focus()
        await page.keyboard.press('ArrowRight')
        await expect.poll(() => scrollLeft(scroller)).toBeGreaterThan(100)
        const before = await scrollLeft(scroller)
        await page.keyboard.press('ArrowLeft')
        await expect.poll(() => scrollLeft(scroller)).toBeLessThan(before)
      })
    })

    test(`${at}: when everything fits, the line does not scroll`, async ({ page }) => {
      await withLine(page, size, FEW, async (scroller) => {
        await expect(scroller).toHaveAttribute('data-scrolls', 'false')
        await expect(scroller).not.toHaveAttribute('tabindex', /.*/)
        const fit = await scroller.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }))
        expect(fit.sw).toBeLessThanOrEqual(fit.cw)

        const box = (await scroller.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.wheel(300, 0)
        await page.mouse.down()
        await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 })
        await page.mouse.up()
        expect(await scrollLeft(scroller)).toBe(0)

        const stack = scroller.getByTestId(`subs-cluster-${dayAhead(STACK_3_DAY)}`)
        await expect(stack).toHaveAttribute('data-stack-count', '2')
        const { clashes } = await lineClashes(page.getByTestId('subs-timeline-desktop'))
        expect(clashes).toEqual([])
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
        expect(sideways).toBeLessThanOrEqual(0)
      })
    })
  }
})
