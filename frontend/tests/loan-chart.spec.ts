/**
 * A loan card opens its payments on a chart under it, and its "…" menu reaches the rest: an extra
 * payment straight away, every payment, Edit and Delete.
 *
 * Local-first (the IndexedDB router): each case makes its own loans in its own browser, so the
 * Worker's shared fixture keeps its one loan and nothing needs sweeping. The cards and the chart
 * are the same code in both modes; the loan the chart has to fetch when signed in is covered by
 * src/features/loans/__tests__/loansPage.test.tsx.
 */
import { expect, test } from '@playwright/test'
import { THEMES } from '../src/core/themes'
import { answerExtra, costForm, sendCostForm } from './loan-costs-forms'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

/** The first of the month `months` months ago, so a payment is made on it every month since. */
function monthsAgo(months: number): string {
  const now = new Date()
  const at = new Date(now.getFullYear(), now.getMonth() - months, 1)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-01`
}

// Three made-up loans part way through: A has made 15 of its 60 payments, B 7 of 36, C 31 of 120.
const LOANS = [
  {
    name: 'zz-chart-a',
    principal: 18000,
    interest_rate: 5,
    term_months: 60,
    start_date: monthsAgo(14),
  },
  {
    name: 'zz-chart-b',
    principal: 9000,
    interest_rate: 7,
    term_months: 36,
    start_date: monthsAgo(6),
  },
  // Six figures owed: the widest amount a card has to keep on one line on a phone.
  {
    name: 'zz-chart-c',
    principal: 300000,
    interest_rate: 4,
    term_months: 120,
    start_date: monthsAgo(30),
  },
]

const card = (page: Page, name: string): Locator =>
  page.getByTestId('loans-item').filter({
    has: page.getByTestId('loans-item-name').getByText(name, { exact: true }),
  })
/** The arrow on the card's bottom edge (the name opens the loan). */
const toggle = (page: Page, name: string): Locator =>
  card(page, name).getByTestId('loans-item-chart-toggle')
const chart = (page: Page): Locator => page.getByTestId('loans-item-chart')
const menu = (page: Page): Locator => page.getByTestId('loans-menu')

/** Saved through the app's own client, so the page reads its list again as after any write. */
async function addLoans(page: Page, loans: typeof LOANS = LOANS): Promise<void> {
  await page.evaluate(async (loans) => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiPost: (url: string, body: unknown) => Promise<unknown>
    }
    for (const loan of loans) await mod.apiPost('/api/loans', loan)
  }, loans)
  for (const loan of loans) await expect(card(page, loan.name)).toHaveCount(1, { timeout: 15_000 })
}

/** Leaves the demo's own loans out: deletes every loan listed, through the app's own client. */
async function removeEveryLoan(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiHouseholdGet: (url: string) => Promise<{ id: number }[]>
      apiDelete: (url: string) => Promise<unknown>
    }
    for (const loan of await mod.apiHouseholdGet('/api/loans')) {
      await mod.apiDelete(`/api/loans/${loan.id}`)
    }
  })
  await expect(page.getByTestId('loans-empty')).toBeVisible({ timeout: 15_000 })
}

// Seven figures owed, made up: the widest amounts the chart's figures have to fit beside each other.
const BIG = {
  name: 'zz-chart-big',
  principal: 1_250_000,
  interest_rate: 3.5,
  term_months: 300,
  start_date: monthsAgo(23),
}

/**
 * How the open chart sits in its box: how far anything in it reaches past the box's border, how
 * far the page scrolls sideways, how far the drawing's width is from its wrap's, how many of the
 * four figures broke onto a second line, and, when the sentence on top wraps, whether its last
 * line is at least half its longest (a word or two alone on the last line is a short one).
 */
function chartFit(page: Page) {
  return chart(page).evaluate((panel) => {
    const box = panel.firstElementChild as HTMLElement
    const style = window.getComputedStyle(box)
    const edge = box.getBoundingClientRect()
    const left = edge.left + parseFloat(style.borderLeftWidth)
    const right = edge.right - parseFloat(style.borderRightWidth)
    let past = 0
    for (const el of box.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      past = Math.max(past, r.right - right, left - r.left)
    }
    const wrapped = [...box.querySelectorAll('[data-test-id="loans-chart-readout"] dd')].filter(
      (dd) =>
        dd.getBoundingClientRect().height > 1.5 * parseFloat(window.getComputedStyle(dd).lineHeight)
    ).length
    const svg = box.querySelector('[data-test-id="loans-payoff-chart"]')!
    const sentence = box.querySelector('[data-test-id="loans-chart-sentence"]')!
    const range = document.createRange()
    range.selectNodeContents(sentence)
    const lines = new Map<number, number>()
    for (const r of range.getClientRects()) {
      const top = Math.round(r.top)
      lines.set(top, (lines.get(top) ?? 0) + r.width)
    }
    const widths = [...lines.values()]
    return {
      past: Math.max(0, Math.round(past)),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      drawing: Math.abs(
        Math.round(svg.getBoundingClientRect().width - svg.parentElement!.clientWidth)
      ),
      wrapped,
      lastLine: widths.length > 1 ? widths[widths.length - 1] / Math.max(...widths) >= 0.5 : true,
    }
  })
}

interface Box {
  name: string
  x: number
  y: number
  w: number
  h: number
}

/** Each card where it sits on the page, not on the screen, which scrolls as a chart opens. */
function cardBoxes(page: Page): Promise<Box[]> {
  return page.getByTestId('loans-item').evaluateAll((cards) =>
    cards.map((c) => {
      const r = c.getBoundingClientRect()
      return {
        name: c.querySelector('[data-test-id="loans-item-name"]')?.textContent ?? '',
        x: Math.round(r.x + window.scrollX),
        y: Math.round(r.y + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
      }
    })
  )
}

/**
 * The open card menu against the card it opens over: the contrast of its edge with the card, and
 * of the focused item's ring with the menu, with the item's outline as drawn. Colours are read the
 * way the screen shows them: each laid over what is behind it.
 */
function menuLook(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const paint = (...layers: string[]): number[] => {
      ctx.clearRect(0, 0, 1, 1)
      for (const colour of layers) {
        ctx.fillStyle = colour
        ctx.fillRect(0, 0, 1, 1)
      }
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
      return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
    }
    const css = (rgb: number[]) => `rgb(${rgb.join(',')})`
    const card = document.querySelector('[data-test-id="loans-item"]')!
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    const item = document.activeElement as HTMLElement
    const style = window.getComputedStyle(menu)
    const itemStyle = window.getComputedStyle(item)
    const cardBg = paint('#fff', window.getComputedStyle(card).backgroundColor)
    const menuBg = paint(css(cardBg), style.backgroundColor)
    const edge = paint(css(cardBg), style.borderTopColor)
    const ring = paint(css(menuBg), itemStyle.outlineColor)
    return {
      edgeVsCard: ratio(edge, cardBg),
      outline:
        itemStyle.outlineStyle === 'none'
          ? 'none'
          : `${itemStyle.outlineStyle} ${itemStyle.outlineWidth}`,
      ringVsMenu: ratio(ring, menuBg),
    }
  })
}

test.describe('the chart under a loan card', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(90_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'loans', 'loans-header')
    await addLoans(page)
  })

  test('opens under its row with the cards beside it where they were, and closes again @smoke', async ({
    page,
  }) => {
    const before = await cardBoxes(page)
    // The first card of a row with another card beside it: the chart goes in after it, and the
    // other cards of the row have to stay above the chart.
    const first = before.find(
      (b) =>
        before.some((o) => o.y === b.y && o.x > b.x) &&
        !before.some((o) => o.y === b.y && o.x < b.x)
    )
    expect(first, `a row of two cards in ${JSON.stringify(before)}`).toBeTruthy()
    const row = before.filter((b) => b.y === first!.y)
    const opener = toggle(page, first!.name)

    await opener.click()
    await expect(chart(page)).toBeVisible()
    await expect(opener).toHaveAttribute('aria-expanded', 'true')
    await expect(opener).toHaveAttribute('aria-controls', (await chart(page).getAttribute('id'))!)

    const after = await cardBoxes(page)
    for (const b of before.filter((c) => c.y <= first!.y)) {
      expect(
        after.find((a) => a.name === b.name),
        `${b.name} stays where it was`
      ).toEqual(b)
    }
    const panel = await chart(page).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return {
        x: Math.round(r.x + window.scrollX),
        y: Math.round(r.y + window.scrollY),
        w: Math.round(r.width),
      }
    })
    const left = Math.min(...before.map((b) => b.x))
    const right = Math.max(...before.map((b) => b.x + b.w))
    expect(panel.y).toBeGreaterThan(Math.max(...row.map((b) => b.y + b.h)))
    expect(panel.x).toBe(left)
    expect(panel.w).toBe(right - left)

    await page.keyboard.press('Escape')
    await expect(chart(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
    await expect(opener).toHaveAttribute('aria-expanded', 'false')

    await opener.click()
    await expect(chart(page)).toBeVisible()
    await opener.click()
    await expect(chart(page)).toHaveCount(0)
  })

  // The arrow is a round pull on the card's bottom edge, wordless, and easy to hit. A plain
  // "Show chart" button stood in for it once, and the card lost its look (22 Dec 2026).
  test('the arrow sits on the middle of the card’s bottom edge, with 44 px to press', async ({
    page,
  }) => {
    for (const width of [390, 320, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      const arrow = toggle(page, 'zz-chart-a')
      await arrow.scrollIntoViewIfNeeded()
      const at = await arrow.evaluate((button) => {
        const card = button.closest('article')!.getBoundingClientRect()
        const disc = button.firstElementChild!
        const round = disc.getBoundingClientRect()
        const next = button.closest('article')!.nextElementSibling?.getBoundingClientRect()
        const press = button.getBoundingClientRect()
        return {
          words: button.textContent!.trim(),
          disc: [round.width, round.height, getComputedStyle(disc).borderRadius],
          fromMiddle: Math.abs(round.left + round.width / 2 - (card.left + card.width / 2)),
          fromEdge: Math.abs(round.top + round.height / 2 - card.bottom),
          press: [press.width, press.height],
          overNext: next && next.top > card.top ? press.bottom > next.top : false,
        }
      })
      expect(at.words, `${width} px`).toBe('')
      expect(at.disc, `${width} px`).toEqual([22, 22, '50%'])
      expect(at.fromMiddle, `${width} px`).toBeLessThanOrEqual(1)
      expect(at.fromEdge, `${width} px`).toBeLessThanOrEqual(1.5)
      expect(at.press, `${width} px`).toEqual([44, 44])
      expect(at.overNext, `${width} px`).toBe(false)
    }
  })

  // The name (and the card around it) used to open the chart. It opens the loan now, and the arrow
  // is the chart's button.
  test('the name opens the loan, not the chart, and Back returns to the name where it was', async ({
    page,
  }) => {
    const name = card(page, 'zz-chart-c').getByTestId('loans-item-name')
    await name.scrollIntoViewIfNeeded()
    const before = await page.evaluate(() => window.scrollY)
    await name.click()
    await expect(page).toHaveURL(/#loans\/\d+\/compare(\?|$)/)
    await expect(chart(page)).toHaveCount(0)
    await page.goBack()
    await expect(card(page, 'zz-chart-c').getByTestId('loans-item-name')).toBeFocused()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before)
    await expect(chart(page)).toHaveCount(0)
  })

  test('marks today on the line and says how far along the loan is @smoke', async ({ page }) => {
    await toggle(page, 'zz-chart-a').click()
    await expect(page.getByTestId('loans-chart-sentence')).toHaveText(
      /^15 of 60 payments made\. The last is due in [A-Z][a-z]+ \d{4}\.$/
    )
    await expect(page.getByTestId('loans-chart-left')).toHaveText('45')
    await expect(page.getByTestId('loans-payoff-today')).toBeVisible()
    await expect(page.getByTestId('loans-payoff-today')).toHaveText('Today')
    await expect(page.getByTestId('loans-payoff-end')).not.toHaveAttribute('data-paid', '')

    // One chart at a time.
    await toggle(page, 'zz-chart-c').click()
    await expect(chart(page)).toHaveCount(1)
    await expect(page.getByTestId('loans-chart-sentence')).toHaveText(/^31 of 120 payments made/)
    await expect(toggle(page, 'zz-chart-a')).toHaveAttribute('aria-expanded', 'false')
  })

  // Pages stay in the document while another is shown, as display: none, which starts a CSS
  // animation over when the page shows again: the opening plays once, when the chart opens.
  test('plays its opening once, not again on coming back to Loans @smoke', async ({ page }) => {
    const running = () =>
      chart(page).evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            // The light on its edge comes on under the pointer, as on every card.
            .filter((a) => (a as CSSTransition).transitionProperty !== '--card-lit')
            .filter((animation) => animation.playState === 'running').length
      )
    await toggle(page, 'zz-chart-a').click()
    await expect(page.getByTestId('loans-payoff-today')).toBeVisible()
    await expect.poll(running).toBe(0)

    await page.evaluate(() => {
      window.location.hash = '#dashboard'
    })
    await expect(chart(page)).toBeHidden()
    await page.evaluate(() => {
      window.location.hash = '#loans'
    })
    await expect(chart(page)).toBeVisible()
    expect(await running()).toBe(0)
  })

  test('the card menu adds an extra payment straight away, from the keyboard @smoke', async ({
    page,
  }) => {
    const trigger = card(page, 'zz-chart-b').getByTestId('loans-item-menu')
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(menu(page)).toBeVisible()
    await expect(page.getByTestId('loans-item-add-extra')).toBeFocused()
    // The item with focus shows it as a ring, not as the faint tint a pointer gets.
    const look = await menuLook(page)
    expect(look.outline).toMatch(/^solid (2|3)px$/)
    expect(look.ringVsMenu).toBeGreaterThanOrEqual(3)
    await page.getByTestId('loans-item-schedule').hover()
    expect(
      await page
        .getByTestId('loans-item-schedule')
        .evaluate((item) => window.getComputedStyle(item).outlineStyle)
    ).toBe('none')
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('loans-item-schedule')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(trigger).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(page.getByTestId('loans-item-add-extra')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#loans\/\d+\/extras(\?|$)/)
    await expect(page.getByTestId('loans-extra-amount')).toBeFocused()

    await page.keyboard.type('500')
    // The day its payment 20 is due.
    await answerExtra(costForm(page, 'extra'), { day: monthsAgo(6 - 19) })
    await sendCostForm(page, 'extra')
    await expect(page.getByTestId('loans-extra-item')).toHaveCount(1)

    // Back on the cards, the chart marks it as planned.
    await page.goBack()
    await expect(page).toHaveURL(/#loans(\?|$)/)
    await toggle(page, 'zz-chart-b').click()
    await expect(page.getByTestId('loans-payoff-extra')).toHaveCount(1)
    await expect(page.getByTestId('loans-payoff-extra')).toHaveAttribute('data-made', 'false')
  })

  // A floating surface draws its own edge: the menu opens over a card of the same colour as its
  // own used to be, and its shadow does not show on a dark page.
  test('the card menu stands apart from the card under it, in every theme @smoke', async ({
    page,
  }) => {
    for (const { id: theme, scheme } of THEMES) {
      await page.evaluate(
        ([id, dark]) => {
          document.documentElement.setAttribute('data-theme', id)
          document.documentElement.setAttribute('data-scheme', dark)
        },
        [theme, scheme]
      )
      const trigger = card(page, 'zz-chart-a').getByTestId('loans-item-menu')
      await trigger.focus()
      await page.keyboard.press('Enter')
      await expect(menu(page)).toBeVisible()
      const look = await menuLook(page)
      expect(look.edgeVsCard, `the menu's edge on the card, ${theme}`).toBeGreaterThanOrEqual(2)
      expect(look.ringVsMenu, `the focus ring on the menu, ${theme}`).toBeGreaterThanOrEqual(3)
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
    }
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test.describe('a short one', () => {
      test.use({ viewport: { width: 390, height: 600 }, reducedMotion: 'reduce' })

      // A chart taller than the room under its card scrolls the page only as far as the card's
      // top, and the page's menu button floats over the top of the screen: the card stops under it.
      test('brings the chart into view with its card clear of the menu button @smoke', async ({
        page,
      }) => {
        const opener = toggle(page, 'zz-chart-c')
        const cardTop = () =>
          card(page, 'zz-chart-c').evaluate((el) => Math.round(el.getBoundingClientRect().top))
        // The card part way down the window, with less room under it than its chart takes. Placed
        // from the card itself: bringing the button into view first leaves it wherever the page's
        // scroll padding says (the strip kept clear for the quick add button moved it 283 px), and
        // the card then started under the menu button before any chart had opened.
        await card(page, 'zz-chart-c').evaluate((el) => {
          window.scrollBy(0, el.getBoundingClientRect().top - 328)
        })
        await scrollSettled(page)
        const button = (await page.getByRole('button', { name: 'Toggle sidebar' }).boundingBox())!
        const under = Math.round(button.y + button.height)
        expect(await cardTop(), 'the card starts clear of the menu button').toBeGreaterThan(under)
        const before = await page.evaluate(() => window.scrollY)
        await opener.tap()
        await expect(chart(page)).toBeVisible()
        await scrollSettled(page)
        expect(
          await page.evaluate(() => window.scrollY),
          'the page scrolled to show the chart'
        ).toBeGreaterThan(before)
        expect(await cardTop()).toBeGreaterThanOrEqual(under)
      })
    })

    test('an open menu is never under the floating add button @smoke', async ({ page }) => {
      // The trigger 600 px down: the menu opens under it and reaches into the button's corner.
      const trigger = card(page, 'zz-chart-a').getByTestId('loans-item-menu')
      await trigger.evaluate((el) => {
        window.scrollBy(0, el.getBoundingClientRect().bottom - 600)
      })
      await trigger.tap()
      await expect(menu(page)).toBeVisible()
      const fab = (await page.getByTestId('orbit-add-btn').boundingBox())!
      const box = (await menu(page).boundingBox())!
      const x0 = Math.max(fab.x, box.x)
      const x1 = Math.min(fab.x + fab.width, box.x + box.width)
      const y0 = Math.max(fab.y, box.y)
      const y1 = Math.min(fab.y + fab.height, box.y + box.height)
      expect(x1 - x0, 'the menu reaches the button across').toBeGreaterThan(4)
      expect(y1 - y0, 'the menu reaches the button down').toBeGreaterThan(4)
      expect(
        await page.evaluate(
          ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('[role="menu"]')),
          [(x0 + x1) / 2, (y0 + y1) / 2]
        )
      ).toBe(true)
    })

    test('the chart opens straight under its card and in view, and the menu stays open @smoke', async ({
      page,
    }) => {
      // Every amount on a card on one line.
      const lines = await card(page, 'zz-chart-c')
        .getByTestId('loans-item-details')
        .locator('dd')
        .evaluateAll((dds) =>
          dds.map(
            (dd) =>
              dd.getBoundingClientRect().height / parseFloat(window.getComputedStyle(dd).lineHeight)
          )
        )
      for (const n of lines) expect(n).toBeLessThan(1.5)

      await toggle(page, 'zz-chart-b').tap()
      await expect(chart(page)).toBeVisible()
      expect(
        await chart(page).evaluate(
          (el) =>
            el.previousElementSibling?.querySelector('[data-test-id="loans-item-name"]')
              ?.textContent
        )
      ).toBe('zz-chart-b')
      // All of it brought into view, clear of the floating add button, its card still on screen
      // above it.
      const fab = page.getByTestId('orbit-add-btn')
      const fabTop = (await fab.boundingBox())!.y
      await expect
        .poll(() => chart(page).evaluate((el) => Math.round(el.getBoundingClientRect().bottom)))
        .toBeLessThanOrEqual(fabTop)
      expect(
        await card(page, 'zz-chart-b').evaluate((el) => el.getBoundingClientRect().top)
      ).toBeGreaterThanOrEqual(0)

      await card(page, 'zz-chart-c').getByTestId('loans-item-menu').tap()
      await expect(menu(page)).toBeVisible()
      // Still open a few frames on, when the scroll events of the tap have all come in.
      await page.evaluate(
        () =>
          new Promise<void>((done) => {
            let frames = 0
            const tick = () => {
              if (++frames < 5) requestAnimationFrame(tick)
              else done()
            }
            requestAnimationFrame(tick)
          })
      )
      await expect(menu(page)).toBeVisible()
      await page.getByTestId('loans-item-schedule').tap()
      await expect(page).toHaveURL(/#loans\/\d+\/schedule(\?|$)/)
    })
  })
})

/** Waits for the page to stop scrolling: ten frames in a row at the same place. */
function scrollSettled(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((done) => {
        let last = window.scrollY
        let still = 0
        const tick = () => {
          if (window.scrollY === last) still++
          else {
            still = 0
            last = window.scrollY
          }
          if (still >= 10) done(last)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
  )
}

test.describe('the chart at any width', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'loans', 'loans-header')
    await addLoans(page, [BIG])
  })

  // From a wide screen through a tablet with the sidebar shown (820 px leaves the box 426 px) to the
  // narrowest phone: the four figures, Close and the drawing stay inside the box, no figure breaks
  // inside (at 320 px, €175,923.83 broke after the 8), and the sentence on top leaves no word or
  // two alone on its last line. Where two figures no longer fit side by side, there is one to a
  // row: at 320 px, and two to a row on a 390 px phone.
  test('keeps its figures, its Close and its drawing inside its box @smoke', async ({ page }) => {
    for (const width of [1440, 1024, 900, 820, 768, 700, 600, 561, 480, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 900 })
      const opener = toggle(page, BIG.name)
      if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click()
      await expect(page.getByTestId('loans-payoff-chart')).toBeVisible()
      await expect
        .poll(() => chartFit(page), { message: `the chart at ${width} px` })
        .toEqual({ past: 0, sideways: 0, drawing: 0, wrapped: 0, lastLine: true })
      if (width === 390 || width === 320) {
        const columns = await page
          .getByTestId('loans-chart-readout')
          .evaluate(
            (readout) =>
              new Set(
                [...readout.children].map((fig) => Math.round(fig.getBoundingClientRect().left))
              ).size
          )
        expect(columns, `figures to a row at ${width} px`).toBe(width === 320 ? 1 : 2)
      }
    }
  })
})

test.describe('one loan on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test.beforeEach(async ({ page }) => {
    test.setTimeout(90_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'loans', 'loans-header')
    await removeEveryLoan(page)
    await addLoans(page, [LOANS[0]])
  })

  // The case the floating add button covered: the only loan, its chart open, the page scrolled to
  // its end. The page's own bottom room (Layout.module.css .main) is what keeps the last payment's
  // month and its mark above the button.
  test('the end of the chart stays above the floating add button @smoke', async ({ page }) => {
    await expect(page.getByTestId('loans-item')).toHaveCount(1)
    await toggle(page, LOANS[0].name).tap()
    await expect(page.getByTestId('loans-payoff-end')).toBeVisible()
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    const fab = (await page.getByTestId('orbit-add-btn').boundingBox())!
    await expect
      .poll(() =>
        page
          .getByTestId('loans-payoff-end')
          .evaluate((end) => Math.ceil(end.getBoundingClientRect().bottom))
      )
      .toBeLessThanOrEqual(fab.y)
    // Scrolled to the end, so nothing more of the page could come out from under the button.
    expect(
      await page.evaluate(
        () =>
          Math.ceil(window.scrollY + window.innerHeight) >=
          document.documentElement.scrollHeight - 1
      )
    ).toBe(true)
  })
})
