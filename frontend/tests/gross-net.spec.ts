import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { aSpaceIn } from './circles-fixture'
import { caseStamp, MODES, sweepProfiles, toasts, viaApp } from './form-errors-helpers'
import { phoneFloors } from './phone-floors'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

/**
 * Gross to net in a real browser: the layout from 320 to 1440 px in both themes with long amounts,
 * the coins falling into their lines, the town list by keyboard, and the year on a clock far from
 * UTC. The sum itself is held in src/core/__tests__/payEngine.test.ts. Invented amounts throughout.
 */

const PAGE = '[data-test-id="gross-net-page"]'
/** Kept per profile: the example profiles are the first three. */
const SETTINGS = [1, 2, 3].map((id) => `grossNetCalculatorSettings:local:${id}`)
const byId = (page: Page, id: string) => page.getByTestId(`gross-net-${id}`)

async function open(page: Page, settings: object = {}, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript(
    ([keys, value, chosen]) => {
      localStorage.setItem('finance-theme', chosen)
      for (const key of keys) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
    },
    [SETTINGS, JSON.stringify(settings), theme] as const
  )
  await gotoServerless(page, 'grossNet', 'gross-net-answer')
}

/** Put an amount in as a person does, and let the coins land. */
async function enter(page: Page, amount: string) {
  await byId(page, 'amount').fill(amount)
  await byId(page, 'amount').press('Enter')
  await settled(page)
}

/** Until nothing on the page moves. */
async function settled(page: Page) {
  await page.locator(PAGE).evaluate(async (el) => {
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished))
  })
}

/** What is wrong with the layout: nothing, when the list is empty. */
async function faults(page: Page): Promise<string[]> {
  return page.locator(PAGE).evaluate((root) => {
    const out: string[] = []
    const sideways = document.documentElement.scrollWidth - window.innerWidth
    if (sideways > 0) out.push(`scrolls sideways by ${sideways}`)
    const field = root.querySelector<HTMLInputElement>('#gross-net-amount')!
    if (field.scrollWidth > field.clientWidth + 1) out.push(`the amount is cut: ${field.value}`)
    for (const el of root.querySelectorAll('h1, h2, p, b, small, span, dd, button')) {
      const box = el.getBoundingClientRect()
      if (box.width > 1 && (box.right > window.innerWidth + 0.5 || box.left < -0.5)) {
        out.push(`runs off the screen: ${el.textContent.slice(0, 30)}`)
      }
    }
    // Advanced: a row's words and what stands at its end never meet, and no amount is cut.
    for (const row of root.querySelectorAll('[data-test-id="gross-net-advanced"] [class*="row"]')) {
      const [words, end] = [...row.children].map((el) => el.getBoundingClientRect())
      if (words && end && words.width > 0 && words.right > end.left + 0.5) {
        out.push(`runs into its value: ${row.textContent.slice(0, 40)}`)
      }
    }
    for (const input of root.querySelectorAll<HTMLInputElement>('input')) {
      if (input.scrollWidth > input.clientWidth + 1) out.push(`an amount is cut: ${input.value}`)
    }
    for (const el of root.querySelectorAll('[role="radio"], [role="tab"]')) {
      const range = document.createRange()
      range.selectNodeContents(el)
      if (range.getClientRects().length > 1) out.push(`a choice breaks in two: ${el.textContent}`)
    }
    for (const coins of root.querySelectorAll<HTMLElement>('[data-coins]')) {
      const row = coins.closest('dd')!.parentElement!
      const amount = coins.closest('dd')!.textContent
      const box = coins.getBoundingClientRect()
      // inset(0 R% 0 L%): the slice starts L% into the roll.
      const start = Number(/([\d.]+)%\)$/.exec(coins.style.clipPath)?.[1] ?? 0)
      const left = box.left + (box.width * start) / 100
      for (const words of row.querySelectorAll('small, dd > span, [data-info-tip] svg')) {
        const w = words.getBoundingClientRect()
        const beside = w.right <= left || w.bottom <= box.top + 1 || w.top >= box.bottom - 1
        if (!beside && !amount.includes('€0.00')) out.push(`coins over the words of ${amount}`)
      }
    }
    const cost = root.querySelector('[data-test-id="gross-net-cost"]')!.closest('div')!
    const name = document.createRange()
    name.selectNodeContents(
      [...cost.querySelectorAll('*')].find((el) => el.firstChild?.nodeValue?.startsWith('Costs'))!
        .firstChild!
    )
    if (name.getClientRects().length > 1) out.push('"Costs your employer" breaks in two')
    const ends = [...root.querySelectorAll('dd > span')].map((el) => el.getBoundingClientRect())
    if (ends.some((box) => Math.abs(box.right - ends[0]!.right) > 0.5)) {
      out.push('the amounts do not line up')
    }
    return out
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`nothing is cut, covered or too small from 320 to 1440 px, ${theme}`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, {}, theme)
    await expect(byId(page, 'header')).toContainText('Croatia')
    for (const width of [320, 360, 390, 768, 820, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      // An ordinary pay, a net of 1,560,000.00 a year, and the most the field takes.
      for (const amount of ['2000', '130000', '1000000']) {
        await enter(page, amount)
        expect(await faults(page), `${amount} at ${width} px`).toEqual([])
      }
      if (width <= 768) {
        expect(await phoneFloors(page, [PAGE], 44), `${width} px`).toEqual({
          targets: [],
          text: [],
        })
      }
    }
    await byId(page, 'turn').click()
    await page.setViewportSize({ width: 320, height: 844 })
    await enter(page, '130000')
    await expect(byId(page, 'answer')).toHaveText(/^€\d{3},\d{3}\.\d\d$/)
    expect(await faults(page), 'the gross for a net of 130,000 at 320 px').toEqual([])
  })
}

/** Everything in Advanced set to its longest words and amounts. */
const LOADED = {
  mode: 'advanced',
  year: 2026,
  amount: 13_000_000,
  children: 9,
  other: 100_000_000,
  firstJob: true,
  childShare: 5000,
  dependants: 6,
  disability: 'partial',
  extras: { award: 100_000_000, bonus: 70_000, home: 84_000, gift: 126_000 },
  age: 'to30',
  months: 11,
}
const GROUPS = ['kind', 'allowance', 'extras', 'settlement']

for (const theme of ['light', 'dark'] as const) {
  test(`Advanced with every row open holds from 320 to 1440 px, ${theme}`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, LOADED, theme)
    for (const id of GROUPS) await byId(page, id).locator('summary').click()
    for (const width of [320, 360, 390, 768, 820, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      for (const per of ['month', 'year']) {
        await byId(page, `per-${per}`).click()
        await settled(page)
        expect(await faults(page), `${per} at ${width} px`).toEqual([])
      }
      if (width <= 768) {
        expect(await phoneFloors(page, [PAGE], 44), `${width} px`).toEqual({
          targets: [],
          text: [],
        })
      }
    }
  })
}

test('Simple says what counts from Advanced on one line of a phone, and leads to it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, { year: 2026, amount: 125_000, other: 10_000, children: 1, childShare: 5000 })
  const line = byId(page, 'counted')
  await expect(line).toHaveText('From AdvancedSecond job, 1 child shared')
  expect((await line.boundingBox())!.height).toBeLessThan(60)
  await line.click()
  await expect(byId(page, 'kind')).toHaveAttribute('open', '')
  await expect(byId(page, 'kind').locator('summary')).toBeFocused()
  await expect(byId(page, 'other')).toHaveValue('100')
  // With everything set the line grows, and still keeps to its row.
  await page.setViewportSize({ width: 320, height: 844 })
  await byId(page, 'allowance').locator('summary').click()
  await byId(page, 'disability-full').click()
  await byId(page, 'dependants-more').click()
  await byId(page, 'tab-simple').click()
  await settled(page)
  expect(await faults(page)).toEqual([])
})

test('Advanced by keyboard: the tabs, a row, a choice and an amount', async ({ page }) => {
  await open(page, { year: 2026 })
  await byId(page, 'tab-simple').focus()
  await page.keyboard.press('ArrowRight')
  await expect(byId(page, 'tab-advanced')).toBeFocused()
  await expect(byId(page, 'tab-advanced')).toHaveAttribute('aria-selected', 'true')
  await byId(page, 'kind').locator('summary').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(byId(page, 'paid-as-salary')).toBeFocused()
  // One stop for the whole choice, then the next question.
  await page.keyboard.press('Tab')
  await expect(byId(page, 'other')).toBeFocused()
  await page.keyboard.type('600')
  await page.keyboard.press('Tab')
  await expect(byId(page, 'kind-value')).toHaveText('Salary, two jobs')
  await expect(byId(page, 'scheme-both')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(byId(page, 'scheme-first')).toBeFocused()
  await expect(byId(page, 'scheme-first')).toHaveAttribute('aria-checked', 'true')
  await page.reload()
  await expect(byId(page, 'kind-value')).toHaveText('Salary, two jobs, first pillar', {
    timeout: 30_000,
  })
})

test('the answer stays in sight while a row is open: a bar on a phone, beside it when wide', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, { mode: 'advanced', year: 2026 })
  const bar = byId(page, 'bar')
  await expect(byId(page, 'answer')).toBeInViewport()
  await expect(bar).toBeHidden()
  await byId(page, 'extras').locator('summary').click()
  await expect(bar).toBeVisible()
  await expect(bar).toHaveText(`Net a month${await byId(page, 'answer').textContent()}`)
  const at = (await bar.boundingBox())!
  expect(Math.round(at.y + at.height)).toBe(844)
  expect([at.x, at.width].map(Math.round)).toEqual([0, 390])
  await byId(page, 'answer').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 2000)
  await expect(bar).toBeHidden()
  // Also on a tablet, where the page is still one column.
  await page.setViewportSize({ width: 820, height: 700 })
  await byId(page, 'tab-advanced').scrollIntoViewIfNeeded()
  await expect(bar).toBeVisible()
  // Two columns need no bar: the answer keeps its place beside the questions.
  await page.setViewportSize({ width: 1280, height: 600 })
  for (const id of ['kind', 'allowance', 'settlement'])
    await byId(page, id).locator('summary').click()
  await byId(page, 'returned').scrollIntoViewIfNeeded()
  await expect(byId(page, 'answer')).toBeInViewport()
  await expect(bar).toBeHidden()
})

test('the words stand on the shared gutter, and the title on one line with its year', async ({
  page,
}) => {
  await open(page, { amount: 90000, year: 2026 })
  for (const [width, gutter] of [
    [320, 16],
    [359, 16],
    [360, 20],
    [390, 20],
    [768, 20],
  ] as const) {
    await page.setViewportSize({ width, height: 844 })
    const measured = await page.locator(PAGE).evaluate((root) => {
      const box = (id: string) =>
        root.querySelector(`[data-test-id="gross-net-${id}"]`)!.getBoundingClientRect()
      const title = root.querySelector('h1')!.getBoundingClientRect()
      const apart = (title.top + title.bottom - box('year').top - box('year').bottom) / 2
      return {
        gutters: [title.left, box('roll').left, window.innerWidth - box('year').right].map(
          Math.round
        ),
        oneLine: Math.abs(apart) < 8,
      }
    })
    expect(measured, `${width} px`).toEqual({ gutters: [gutter, gutter, gutter], oneLine: true })
  }
  // The longest round thing the note says about a small pay fits a common phone.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(byId(page, 'note')).toHaveText('Under the 2026 full-time minimum, €1,050 gross.')
  const lines = await byId(page, 'note').evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
  })
  expect(lines).toBe(1)
})

test('the sheets hold their targets and text on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await open(page)
  await byId(page, 'town').click()
  await expect(byId(page, 'towns')).toHaveCSS('opacity', '1')
  await settled(page)
  expect(await phoneFloors(page, ['[data-test-id="gross-net-towns"]'], 44)).toEqual({
    targets: [],
    text: [],
  })
  await page.keyboard.press('Escape')
  await expect(byId(page, 'town')).toBeFocused()
  await byId(page, 'sources-open').click()
  // Standing still: on its way in, 44 px measures as 43.999996.
  await expect(byId(page, 'sources')).toHaveCSS('opacity', '1')
  expect(await phoneFloors(page, ['[data-test-id="gross-net-sources"]'], 44)).toEqual({
    targets: [],
    text: [],
  })
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(sideways).toBeLessThanOrEqual(0)
})

test('the parts fall one after another, and only by transform and clip-path', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await settled(page)
  await byId(page, 'amount').fill('3500')
  // The answer is there before anything moves.
  await expect(byId(page, 'answer')).toHaveText('€2,294.00')
  const moves = await byId(page, 'amount').evaluate((field) => {
    field.blur()
    return document
      .querySelector('[data-test-id="gross-net-page"]')!
      .getAnimations({ subtree: true })
      .filter((a) => !(a instanceof CSSTransition))
      .map((a) => {
        const effect = a.effect as KeyframeEffect
        const { delay, duration } = effect.getTiming()
        const moved = effect
          .getKeyframes()
          .flatMap((frame) => Object.keys(frame))
          .filter((name) => !['offset', 'computedOffset', 'easing', 'composite'].includes(name))
        return { delay, duration, moved: [...new Set(moved)] }
      })
  })
  expect(moves).toEqual([
    { delay: 160, duration: 320, moved: ['transform'] },
    { delay: 480, duration: 320, moved: ['transform'] },
    { delay: 800, duration: 320, moved: ['transform'] },
    { delay: 1120, duration: 320, moved: ['clipPath'] },
  ])
})

test('the coins are drawn, and again when the theme changes on another page', async ({ page }) => {
  await open(page, {}, 'light')
  await settled(page)
  /**
   * Leave for another page, change the theme there after this many frames, and come back: are the
   * coins drawn anew? None and one are a switch too quick for the page to be measured hidden.
   */
  const redrawnAfter = (frames: number) =>
    page.evaluate(async (wait) => {
      const green = () => {
        const roll = document.querySelector('[data-test-id="gross-net-roll"]')!
        const canvas = roll.querySelectorAll('canvas')[2]!
        const at = canvas.getContext('2d')!
        return [...at.getImageData(canvas.width / 200, canvas.height / 2, 1, 1).data].join(' ')
      }
      const go = (hash: string) =>
        new Promise<void>((resolve) => {
          const there = () => {
            queueMicrotask(resolve)
          }
          window.addEventListener('hashchange', there, { once: true })
          window.location.hash = hash
        })
      const root = document.documentElement
      const before = green()
      await go('compound')
      for (let frame = 0; frame < wait; frame++) await new Promise(requestAnimationFrame)
      const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light'
      root.setAttribute('data-theme', next)
      root.setAttribute('data-scheme', next)
      await go('grossNet')
      const end = performance.now() + 3000
      while (green() === before && performance.now() < end) {
        await new Promise(requestAnimationFrame)
      }
      return before.endsWith(' 255') && green() !== before
    }, frames)
  await expect(byId(page, 'roll').locator('canvas').nth(2)).toBeVisible()
  for (const frames of [0, 1, 3, 30]) {
    expect(await redrawnAfter(frames), `${frames} frames away`).toBe(true)
  }
})

test('passes axe, with the page and with each sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await settled(page)
  await page.addScriptTag({ content: axe.source })
  const check = (root: string) =>
    page.evaluate(async (selector) => {
      const result = await (window as unknown as { axe: typeof axe }).axe.run(selector)
      return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)
    }, root)
  expect(await check(PAGE)).toEqual([])
  await byId(page, 'town').click()
  await expect(byId(page, 'town-search')).toBeFocused()
  expect(await check('[data-test-id="gross-net-towns"]')).toEqual([])
  await page.keyboard.press('Escape')
  await byId(page, 'sources-open').click()
  await expect(byId(page, 'sources')).toBeVisible()
  expect(await check('[data-test-id="gross-net-sources"]')).toEqual([])
  await page.keyboard.press('Escape')
  await byId(page, 'tab-advanced').click()
  for (const id of GROUPS) await byId(page, id).locator('summary').click()
  await settled(page)
  expect(await check(PAGE)).toEqual([])
})

test('nothing moves for someone who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await byId(page, 'amount').fill('3500')
  const moving = await byId(page, 'amount').evaluate((field) => {
    field.blur()
    return document
      .querySelector('[data-test-id="gross-net-page"]')!
      .getAnimations({ subtree: true }).length
  })
  expect(moving).toBe(0)
  await expect(byId(page, 'answer')).toHaveText('€2,294.00')
})

test('a town is found by keyboard, without its accents, and kept', async ({ page }) => {
  await open(page)
  await byId(page, 'town').focus()
  await page.keyboard.press('Enter')
  await expect(byId(page, 'town-search')).toBeFocused()
  await page.keyboard.type('cakovec')
  await page.keyboard.press('Enter')
  await expect(byId(page, 'towns')).toHaveCount(0)
  await expect(byId(page, 'town-name')).toHaveText('Čakovec')
  await expect(byId(page, 'town')).toBeFocused()
  await page.reload()
  await expect(byId(page, 'town-name')).toHaveText('Čakovec', { timeout: 30_000 })
})

test('it counts in euro when the app is set to dollars', async ({ page }) => {
  await aSpaceIn(page, 'USD')
  expect(await page.evaluate(() => localStorage.getItem('localCurrency'))).toBe('USD')
  await open(page)
  await expect(byId(page, 'answer')).toHaveText('€1,370.00')
  await expect(page.locator(PAGE)).not.toContainText('$')
  await byId(page, 'sources-open').click()
  await expect(byId(page, 'sources')).toContainText('€600')
  await expect(byId(page, 'sources')).not.toContainText('$')
})

test('it is the first of the calculators in the menu, by its country', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page)
  await page.locator('[aria-controls="rail-group-calculators"]').click()
  const links = page.locator('#rail-group-calculators [data-test-id^="nav-link-"]')
  await expect(links.first()).toHaveText('Gross to net (Croatia)')
  await expect(links.first()).toHaveAttribute('data-test-id', 'nav-link-grossNet')
})

test.describe('the year on the person’s calendar', () => {
  // UTC+14: the first of January comes there while it is still December in UTC.
  test.use({ timezoneId: 'Pacific/Kiritimati' })

  test('is the new one on their first of January, and a picked one stays', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-31T10:30:00Z'))
    await open(page)
    await expect(byId(page, 'year')).toHaveValue('2027')
    await byId(page, 'year').selectOption('2026')
    await expect(page.locator(PAGE)).toContainText('Rates for Zagreb, 2026.')
    await page.reload()
    await expect(byId(page, 'year')).toHaveValue('2026', { timeout: 30_000 })
  })
})

/** A day of last month on this machine's calendar. */
function lastMonth(day: string): string {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${day}`
}

interface Category {
  id: number
  name: string
  type: string
}

for (const mode of MODES) {
  test.describe(`in the app, ${mode.name}`, () => {
    let stamp = ''
    test.afterEach(async ({ page }) => {
      await sweepProfiles(page, mode, stamp)
    })

    test('starts from the salary that arrived, and puts the net in Retirement and back', async ({
      page,
    }) => {
      stamp = caseStamp()
      const goTo = (route: string) =>
        page.evaluate((hash) => {
          window.location.hash = hash
        }, route)
      const income = page.getByTestId('retirement-input-income')
      await mode.open(
        page,
        'retirement',
        (p) => p.getByTestId('retirement-mode-advanced'),
        `Pay ${stamp}`
      )
      // The example data has pay of its own: out of totals, it does not count.
      for (const old of await viaApp<Category[]>(page, 'GET', '/api/categories')) {
        if (old.type !== 'income') continue
        await viaApp(page, 'PUT', `/api/categories/${old.id}`, {
          ...old,
          exclude_from_totals: true,
        })
      }
      const { id } = await viaApp<Category>(page, 'POST', '/api/categories', {
        name: 'Pla\u0107a',
        type: 'income',
        color: '#2f855a',
        icon: 'wallet',
      })
      for (const [day, amount] of [
        ['10', 1000],
        ['24', 370],
      ] as const) {
        await viaApp(page, 'POST', '/api/transactions', {
          type: 'income',
          description: 'Pay',
          category_id: id,
          date: lastMonth(day),
          amount,
          currency: 'EUR',
        })
      }

      await goTo('grossNet')
      await byId(page, 'amount').fill('')
      await expect(byId(page, 'start')).toHaveText(/^Start from [A-Z][a-z]+'s salary, €1,370\.00$/)
      await byId(page, 'start').press('Enter')
      await expect(byId(page, 'amount')).toBeFocused()
      await expect(byId(page, 'amount')).toHaveValue('1,370')
      await expect(byId(page, 'salary')).toContainText('2 payments, equal to this net')

      const use = byId(page, 'use')
      await use.click()
      await expect(use).toHaveText(/has this net$/)
      await toasts(page).getByRole('button', { name: 'Undo' }).click()
      await expect(use).toHaveText('Use this net in Retirement')
      await expect(toasts(page)).toContainText('is back to €')
      await use.click()
      await expect(use).toHaveText(/has this net$/)

      // The page that was open all along has it too.
      await goTo('retirement')
      await page.getByTestId('retirement-mode-advanced').click()
      await expect(income).toHaveValue(/^1,?370$/)
    })
  })
}
