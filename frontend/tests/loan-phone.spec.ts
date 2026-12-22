/**
 * The Loans page on a phone and on a desktop: every "i" is a small glyph whose 44 px box meets no
 * neighbour, every card keeps its text off its border, every strip scrolls sideways only, and a
 * loan shows the rate it is charged today.
 *
 * Measured, not looked at: each check reads boxes from the rendered page. The "i" was a 44 px ring
 * drawn over the rules above and below its row, the extra payment card's text touched its left
 * border, and the loan's tabs had a 1 px vertical scroll that a phone dragged up and down.
 *
 * Invented loan: 186,000 at 3.10 % over 300 months from 1 May 2023, 2.65 % from payment 25 (interest
 * from 1 April 2025), with 7,500 extra paid on 14 June 2025, 2,000 more with payment 40, two
 * insurance policies and two fees.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, login, navigateToRoute } from './test-helpers'
import type { CDPSession, Locator, Page } from '@playwright/test'

async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

async function viaApp<T = unknown>(
  page: Page,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  body?: unknown
): Promise<T> {
  const answer = await page.evaluate(
    async (req) => {
      const spec = '/src/core/api.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        apiGet: (url: string) => Promise<unknown>
        apiPost: (url: string, body: unknown) => Promise<unknown>
        apiDelete: (url: string) => Promise<unknown>
      }
      if (req.method === 'GET') return mod.apiGet(req.url)
      if (req.method === 'POST') return mod.apiPost(req.url, req.body)
      return mod.apiDelete(req.url)
    },
    { method, url, body }
  )
  return answer as T
}

/** The invented loan, its extra payments, insurance and fees. */
async function addLoan(page: Page, name: string): Promise<number> {
  const { id } = await viaApp<{ id: number }>(page, 'POST', '/api/loans', {
    name,
    principal: 186000,
    interest_rate: 3.1,
    term_months: 300,
    start_date: '2023-05-01',
    rate_periods: [{ rate: 2.65, start_month: 25, end_month: null }],
    repayment_type: 'annuity',
    residual_amount: null,
    interest_method: 'proportional',
    bank_rounding: 1,
    payout_date: '2023-04-03',
    interest_only_months: null,
  })
  await viaApp(page, 'POST', `/api/loans/${id}/prepayments`, {
    amount: 7500,
    note: 'Bonus',
    paid_on: '2025-06-14',
  })
  await viaApp(page, 'POST', `/api/loans/${id}/prepayments`, { month: 40, amount: 2000, note: '' })
  for (const policy of [
    {
      name: 'Property insurance',
      yearly_amount: 260,
      renewal_date: '2023-04-03',
      until_loan_end: 1,
    },
    { name: 'Life insurance', yearly_amount: 190, renewal_date: '2023-05-01', until_loan_end: 0 },
  ]) {
    await viaApp(page, 'POST', `/api/loans/${id}/insurances`, policy)
  }
  for (const fee of [
    { date: '2023-04-03', amount: 450, note: 'Paperwork' },
    { date: '2025-06-14', amount: 40, note: 'Extra payment fee' },
  ]) {
    await viaApp(page, 'POST', `/api/loans/${id}/fees`, fee)
  }
  return id
}

const PANELS = {
  compare: 'loans-compare',
  schedule: 'loans-amortization',
  extras: 'loans-extras',
  costs: 'loans-costs',
} as const

async function openTab(page: Page, id: number, tab: keyof typeof PANELS): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, `#loans/${id}/${tab}`)
  await expect(page.getByTestId(`loans-tab-${tab}`)).toHaveAttribute('aria-selected', 'true', {
    timeout: 20_000,
  })
  await expect(page.getByTestId(PANELS[tab])).toBeVisible()
}

/**
 * What is wrong with each "i" in the panel: a glyph over 20 px, a ring or a fill drawn at rest, a
 * box under 44 px, a press near the box's corners that misses it, or a box that reaches a
 * neighbour: text that is not its own, a control, anything drawn with a border or a background,
 * or the border of a row or card around it. Each "i" is brought to the middle of the screen
 * first, as a phone would show it, clear of the sticky table header.
 */
async function tipFaults(page: Page, panel: Locator): Promise<string[]> {
  const count = await panel.locator('[data-info-tip]').count()
  expect(count, 'the "i" on this tab').toBeGreaterThan(0)
  const faults: string[] = []
  for (let i = 0; i < count; i++) {
    const tip = panel.locator('[data-info-tip]').nth(i)
    await tip.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'center' })
    })
    faults.push(
      ...(await tip.evaluate((tip) => {
        const out: string[] = []
        const name = tip.getAttribute('data-test-id') ?? tip.getAttribute('aria-label') ?? '"i"'
        const box = tip.getBoundingClientRect()
        const glyph = tip.querySelector('svg')!.getBoundingClientRect()
        const style = getComputedStyle(tip)
        if (glyph.width > 20 || glyph.height > 20)
          out.push(`${name}: glyph ${glyph.width}x${glyph.height} px`)
        if (
          parseFloat(style.borderTopWidth) > 0 ||
          style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          style.boxShadow !== 'none'
        )
          out.push(`${name}: draws a ring or a fill around its glyph`)
        if (box.width < 44 || box.height < 44)
          out.push(`${name}: box ${box.width}x${box.height} px`)
        for (const [x, y] of [
          [box.left + 2, box.top + 2],
          [box.right - 2, box.top + 2],
          [box.left + 2, box.bottom - 2],
          [box.right - 2, box.bottom - 2],
        ]) {
          const hit = document.elementFromPoint(x, y)
          if (!hit || !tip.contains(hit)) out.push(`${name}: a press at ${x},${y} misses it`)
        }
        const meets = (r: DOMRect) =>
          r.width > 0 &&
          r.height > 0 &&
          r.left < box.right - 0.5 &&
          r.right > box.left + 0.5 &&
          r.top < box.bottom - 0.5 &&
          r.bottom > box.top + 0.5
        // The rows and cards around it: the box stays inside each one's borders.
        for (let a = tip.parentElement; a && a !== document.body; a = a.parentElement) {
          const s = getComputedStyle(a)
          const r = a.getBoundingClientRect()
          const what = a.getAttribute('data-test-id') ?? a.tagName.toLowerCase()
          if (parseFloat(s.borderTopWidth) > 0 && box.top < r.top + parseFloat(s.borderTopWidth))
            out.push(`${name}: reaches over the top border of ${what}`)
          if (
            parseFloat(s.borderBottomWidth) > 0 &&
            box.bottom > r.bottom - parseFloat(s.borderBottomWidth)
          )
            out.push(`${name}: reaches over the bottom border of ${what}`)
          if (
            parseFloat(s.borderLeftWidth) > 0 &&
            box.left < r.left + parseFloat(s.borderLeftWidth)
          )
            out.push(`${name}: reaches over the left border of ${what}`)
          if (
            parseFloat(s.borderRightWidth) > 0 &&
            box.right > r.right - parseFloat(s.borderRightWidth)
          )
            out.push(`${name}: reaches over the right border of ${what}`)
        }
        // Everything else on the page that draws something where the box is. Fixed layers (the
        // add button, a toast) float over the page and are not its neighbours.
        const floating = (el: Element) => {
          for (let e: Element | null = el; e; e = e.parentElement) {
            if (getComputedStyle(e).position === 'fixed') return true
          }
          return false
        }
        for (const el of document.querySelectorAll('main *')) {
          if (el === tip || tip.contains(el) || el.contains(tip)) continue
          const r = el.getBoundingClientRect()
          if (!meets(r) || floating(el)) continue
          const s = getComputedStyle(el)
          if (s.visibility === 'hidden' || s.opacity === '0') continue
          const what = `${el.tagName.toLowerCase()}${el.getAttribute('data-test-id') ? `[${el.getAttribute('data-test-id')}]` : ''}`
          const control = el.matches('button, a[href], input, select, textarea, [role="tab"]')
          const drawn =
            parseFloat(s.borderTopWidth) > 0 ||
            parseFloat(s.borderBottomWidth) > 0 ||
            parseFloat(s.borderLeftWidth) > 0 ||
            parseFloat(s.borderRightWidth) > 0 ||
            s.backgroundColor !== 'rgba(0, 0, 0, 0)'
          if (control || drawn) out.push(`${name}: meets ${what}`)
          for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue
            const range = document.createRange()
            range.selectNodeContents(node)
            for (const rect of range.getClientRects()) {
              if (meets(rect))
                out.push(`${name}: covers the text "${node.textContent.trim().slice(0, 30)}"`)
            }
          }
        }
        return out
      }))
    )
  }
  return faults
}

/**
 * How close each card's text comes to the inside of its border, against the card padding token:
 * at least the token at the sides, and 10 px above and below, where a 44 px row centres its line.
 */
async function cardFaults(page: Page, cards: Locator): Promise<string[]> {
  const count = await cards.count()
  expect(count, 'cards on this tab').toBeGreaterThan(0)
  const faults: string[] = []
  for (let i = 0; i < count; i++) {
    faults.push(
      ...(await cards.nth(i).evaluate((card) => {
        const out: string[] = []
        const token = parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--card-padding')
        )
        if (!(token >= 16)) out.push(`--card-padding is ${token}`)
        const s = getComputedStyle(card)
        const r = card.getBoundingClientRect()
        const inner = {
          left: r.left + parseFloat(s.borderLeftWidth),
          right: r.right - parseFloat(s.borderRightWidth),
          top: r.top + parseFloat(s.borderTopWidth),
          bottom: r.bottom - parseFloat(s.borderBottomWidth),
        }
        const name = card.getAttribute('data-test-id') ?? card.tagName.toLowerCase()
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const words = node.textContent?.trim()
          if (!words) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          for (const t of range.getClientRects()) {
            if (t.width === 0) continue
            const gaps = {
              left: t.left - inner.left,
              right: inner.right - t.right,
              top: t.top - inner.top,
              bottom: inner.bottom - t.bottom,
            }
            if (gaps.left < token - 0.5 || gaps.right < token - 0.5)
              out.push(
                `${name}: "${words.slice(0, 24)}" ${Math.round(Math.min(gaps.left, gaps.right))} px from a side`
              )
            if (gaps.top < 10 || gaps.bottom < 10)
              out.push(
                `${name}: "${words.slice(0, 24)}" ${Math.round(Math.min(gaps.top, gaps.bottom))} px from the top or bottom`
              )
          }
        }
        return out
      }))
    )
  }
  return faults
}

/** A strip's scrolling, as its computed style and its own scroll range say it. */
async function stripStyle(strip: Locator) {
  return strip.evaluate((el) => {
    const s = getComputedStyle(el)
    const before = el.scrollTop
    el.scrollTop = 12
    const give = el.scrollTop
    el.scrollTop = before
    return {
      overflowY: s.overflowY,
      touchAction: s.touchAction,
      overscrollX: s.overscrollBehaviorX,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      give,
    }
  })
}

async function expectSidewaysOnly(strip: Locator, what: string): Promise<void> {
  const style = await stripStyle(strip)
  expect(style.overflowY, `${what}: overflow-y`).toBe('hidden')
  expect(style.touchAction, `${what}: touch-action`).toBe('pan-x pan-y')
  expect(style.overscrollX, `${what}: overscroll-behavior-x`).toBe('contain')
  expect(style.scrollHeight, `${what}: no vertical scroll range`).toBe(style.clientHeight)
  expect(style.give, `${what}: scrollTop after asking for 12 px`).toBe(0)
}

/** One finger, from one point to another, in twelve moves: what a phone sends. */
async function swipe(
  page: Page,
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number }
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x, y: from.y, id: 1 }],
  })
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12, id: 1 },
      ],
    })
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- a finger's pace between moves
    await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- the scroll settles after the finger lifts
  await page.waitForTimeout(500)
}

/**
 * Real touches on a strip: a sideways swipe scrolls it, a vertical swipe that starts on it scrolls
 * the page, and the strip itself never moves vertically. The finger goes up, scrolling the page
 * down, unless the page is already at its end (the Dashboard's badges sit at its foot): then down.
 */
async function expectTouchScrolling(page: Page, strip: Locator, what: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await strip.evaluate((el) => {
    el.scrollLeft = 0
    const top = el.getBoundingClientRect().top + window.scrollY
    window.scrollTo(0, Math.max(0, top - 200))
  })
  const box = (await strip.boundingBox())!
  const y = box.y + box.height / 2
  await swipe(page, cdp, { x: box.x + box.width * 0.8, y }, { x: box.x + box.width * 0.2, y })
  expect(await strip.evaluate((el) => el.scrollLeft), `${what}: scrolled sideways`).toBeGreaterThan(
    40
  )

  const before = await page.evaluate(() => window.scrollY)
  const room = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY
  )
  const x = box.x + box.width / 2
  await swipe(page, cdp, { x, y }, { x, y: room > 200 ? y - 160 : y + 160 })
  const after = await page.evaluate(() => window.scrollY)
  expect(
    Math.abs(after - before),
    `${what}: the page scrolled by a vertical swipe that started on the strip`
  ).toBeGreaterThan(60)
  expect(await strip.evaluate((el) => el.scrollTop), `${what}: its own vertical scroll`).toBe(0)
  await cdp.detach()
}

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, `${where}: px past the right edge`).toBeLessThanOrEqual(0)
}

const SIZES = [
  { width: 390, height: 655 },
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
] as const

for (const viewport of SIZES) {
  const phone = viewport.width < 768
  test.describe(`Loans at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: phone, isMobile: phone })

    test('every "i" is a small glyph whose 44 px box meets nothing, and cards keep their text off their border', async ({
      page,
    }) => {
      test.setTimeout(150_000)
      await leaveOnboarding(page)
      await gotoServerless(page, 'loans', 'loans-header')
      const id = await addLoan(page, 'Home loan')

      await openTab(page, id, 'costs')
      const costs = page.getByTestId('loans-costs')
      await expect(page.getByTestId('loans-saving')).toHaveCount(2)
      expect(await tipFaults(page, costs), 'the "i" on Costs').toEqual([])
      expect(
        await cardFaults(
          page,
          costs.locator(
            '[data-test-id="loans-costs-summary"], [data-test-id="loans-costs-rates"], [data-test-id="loans-savings"], [data-test-id="loans-policies"], [data-test-id="loans-fees"]'
          )
        ),
        'the cards on Costs'
      ).toEqual([])
      // Each extra payment is a row of its card, padded like its other rows.
      const padding = await page
        .getByTestId('loans-saving')
        .first()
        .evaluate((row) => {
          const s = getComputedStyle(row)
          return [parseFloat(s.paddingLeft), parseFloat(s.paddingRight)]
        })
      for (const side of padding)
        expect(side, 'an extra payment row, at its sides').toBeGreaterThanOrEqual(16)
      await expectNoSidewaysScroll(page, 'Costs')

      await openTab(page, id, 'schedule')
      expect(
        await tipFaults(page, page.getByTestId('loans-amortization')),
        'the "i" on Month by month'
      ).toEqual([])
      await expectNoSidewaysScroll(page, 'Month by month')

      await openTab(page, id, 'extras')
      expect(
        await tipFaults(page, page.getByTestId('loans-extras')),
        'the "i" on Extra payments'
      ).toEqual([])
      expect(
        await cardFaults(page, page.getByTestId('loans-extras').locator('ul')),
        'the cards on Extra payments'
      ).toEqual([])
      await expectNoSidewaysScroll(page, 'Extra payments')
    })

    // The add button floats over What if at 390x655 until the page is scrolled: at its end there is
    // room, with one loan too. (Moving the card's buttons to its left cost the card its look.)
    test("at the page's end the add button meets none of the card's buttons", async ({ page }) => {
      test.skip(!phone, 'the add button floats over the page on a phone only')
      test.setTimeout(120_000)
      await leaveOnboarding(page)
      await gotoServerless(page, 'loans', 'loans-header')
      await addLoan(page, 'Home loan')
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight)
      })
      const add = (await page.getByTestId('orbit-add-btn').boundingBox())!
      const card = page.getByTestId('loans-item').first()
      for (const id of ['loans-item-what-if', 'loans-item-chart-toggle', 'loans-item-menu']) {
        const box = (await card.getByTestId(id).boundingBox())!
        const meets =
          box.x < add.x + add.width &&
          box.x + box.width > add.x &&
          box.y < add.y + add.height &&
          box.y + box.height > add.y
        expect(
          meets,
          `${id} at ${JSON.stringify(box)}, the add button at ${JSON.stringify(add)}`
        ).toBe(false)
        expect(box.height, id).toBeGreaterThanOrEqual(36)
      }
    })

    test('the loan tabs and What if scroll sideways only', async ({ page }) => {
      test.setTimeout(120_000)
      await leaveOnboarding(page)
      await gotoServerless(page, 'loans', 'loans-header')
      const id = await addLoan(page, 'Home loan')
      await openTab(page, id, 'compare')
      const tabs = page.getByRole('tablist', { name: 'Home loan' })
      await expectSidewaysOnly(tabs, 'the loan tabs')
      if (phone) {
        await expectSidewaysOnly(page.getByTestId('loans-templates'), 'What if')
        await expectTouchScrolling(page, tabs, 'the loan tabs')
        await expectTouchScrolling(page, page.getByTestId('loans-templates'), 'What if')
      }
      await expectNoSidewaysScroll(page, 'Compare')
    })
  })
}

test.describe('a tall rail on a phone', () => {
  test.use({ viewport: { width: 390, height: 655 }, hasTouch: true, isMobile: true })

  test("the Dashboard's badges scroll sideways, and an upward swipe on them scrolls the page", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'dashboard', 'badge-rail')
    const shelf = page.getByTestId('badge-rail-shelf')
    await expect(shelf).toBeVisible({ timeout: 30_000 })
    await expectSidewaysOnly(shelf, 'the badge shelf')
    await expectTouchScrolling(page, shelf, 'the badge shelf')
  })
})

/** The rate a loan is charged today, where it showed the loan's first rate. */
const MODES = [
  {
    name: 'cloud',
    goto: async (page: Page) => {
      await leaveOnboarding(page)
      await login(page)
      await navigateToRoute(page, 'loans')
      await expect(page.getByTestId('loans-header')).toBeVisible({ timeout: 20_000 })
    },
  },
  {
    name: 'local-first',
    goto: async (page: Page) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'loans', 'loans-header')
    },
  },
] as const

for (const mode of MODES) {
  test.describe(`The rate today, ${mode.name}`, () => {
    test.use({ viewport: { width: 390, height: 655 }, hasTouch: true, isMobile: true })
    let stamp = ''

    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000)
      stamp = `${Date.now().toString(36)}${test.info().parallelIndex}`
      await mode.goto(page)
    })

    test.afterEach(async ({ page }) => {
      if (mode.name !== 'cloud') return
      const loans = await viaApp<{ id: number; name: string }[]>(page, 'GET', '/api/loans').catch(
        () => []
      )
      for (const loan of loans.filter((l) => l.name.includes(stamp))) {
        await viaApp(page, 'DELETE', `/api/loans/${loan.id}`)
      }
    })

    test('a loan whose rate changed shows the new rate on its card and its page, the change on Rates', async ({
      page,
    }) => {
      const name = `zz-rate-${stamp}`
      const id = await addLoan(page, name)
      await page.evaluate(() => {
        window.location.hash = '#loans'
      })
      const card = page.getByTestId('loans-item').filter({ hasText: name })
      await expect(card.getByTestId('loans-item-rate')).toHaveText('2.65%', { timeout: 20_000 })
      // Only the rate: no line of history under it.
      await expect(card.getByTestId('loans-item-rate')).toHaveText(/^2\.65%$/)

      await openTab(page, id, 'extras')
      await expect(page.getByTestId('loans-detail-rate')).toHaveText('2.65% rate')
      await expect(page.getByTestId('loans-rate-own')).toContainText('3.1%')
      await expect(page.getByTestId('loans-rate-own')).not.toContainText('Now')
      const period = page.getByTestId('loans-rate-period')
      await expect(period).toContainText('From payment 25, interest from 1 Apr 2025')
      await expect(period).toContainText('2.65%')
      await expect(period).toContainText('Now')
    })
  })
}
