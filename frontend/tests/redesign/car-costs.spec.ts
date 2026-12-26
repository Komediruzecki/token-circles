import { expect, test } from '@playwright/test'
import { aSpaceIn } from '../circles-fixture'
import { E2E_BASE } from '../e2e-constants'
import { openGate, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Car Costs in a browser, on the Worker: what is typed is still there after a reload, the road has
 * a dash for each cent of the figure above it, and nothing overflows or gets too small to press or
 * read at the widths the app is used at, for a small car and for one with nine-digit amounts.
 */

const CAR = {
  name: 'Hatchback',
  worth: 9500,
  registeredYear: 2018,
  kmPerYear: 12000,
  power: 'petrol',
  owed: { amount: 2333.63, rate: 4.9, months: 7 },
  costs: { insurance: { amount: 120, per: 'month' }, parking: { amount: 45, per: 'month' } },
}
/** Long amounts and a long name: the layout's hard case. */
const DEAR = {
  ...CAR,
  name: 'The long name of a family estate car',
  worth: 148500000,
  owed: { amount: 96500000, rate: 7.9, months: 72 },
  costs: { insurance: { amount: 3150000, per: 'year' }, tolls: { amount: 480000, per: 'month' } },
}

/** Saves these cars as the page would, for the profile the fixture signs in to. */
async function putCars(page: Page, cars: unknown[]) {
  const profile = await page.evaluate(() => localStorage.getItem('currentProfileId') ?? '1')
  const answer = await page.request.put(`${E2E_BASE}/api/calculator/car-costs`, {
    headers: { 'X-Profile-Id': profile },
    data: { cars },
  })
  expect(answer.status()).toBe(200)
}

async function open(page: Page, cars: unknown[], currency = 'EUR') {
  // The example's own amounts are in euros; another currency starts on a space of its own.
  if (currency !== 'EUR') await aSpaceIn(page, currency)
  await waitForApp(page, 'carCosts', 'car-fields')
  await putCars(page, cars)
  await page.reload()
  await expect(page.getByTestId('car-fields')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
}

/** What the entries, bills and loans of a year say, with names and amounts as long as they get. */
const YEAR = [
  '2025-12',
  ...Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
]
const group = (category: number | null, name: string, seen: string | null, cents: number) => ({
  category,
  payee: name.toLowerCase(),
  name,
  bill: null,
  seen,
  loan: null,
  entries: 1240,
  cents: YEAR.map(() => cents),
  spent: 12 * cents,
})
const FOUND = {
  months: YEAR,
  groups: [
    group(1, 'Example Petrol', null, 312345678),
    group(null, 'Gas', 'gas', 6100),
    group(null, 'The Long Lane Parking Garage and Car Wash', 'garage', 148500099),
    group(null, 'Example Transit Pass', 'transit', 4800),
    group(3, 'The Example Bank on the Corner of the Square', 'installment', 168200000),
    group(3, 'Example Motors, New and Used', 'price', 148500000),
    group(null, 'INA EXAMPLE', 'station', 148500000),
    group(null, 'An Unusually Long Payee Name Without Any Car In It', null, 987654321),
  ],
  categories: [
    { id: 1, name: 'Fuel for the long way to the coast and back', profile: 1 },
    { id: 3, name: 'Car', profile: 1 },
  ],
  bills: [
    {
      id: 7,
      name: 'Car insurance for the estate, all of it',
      profile: 1,
      category: null,
      frequency: 'semi-annually',
      cents: 378000000,
    },
  ],
  loans: [
    {
      id: 4,
      name: 'Car loan at the bank on the corner',
      profile: 1,
      owed: 9650000000,
      payment: 168200000,
      spent: 0,
      debt: Array.from({ length: 72 }, (_, i) => ({
        interest: 1000,
        principal: 134027777,
        left: 9650000000 - (i + 1) * 134027777,
      })),
    },
  ],
}
const findEntries = (page: Page) =>
  page.route('**/api/calculator/car-costs/entries', (route) => route.fulfill({ json: FOUND }))

/** What is wrong with the layout of the page, or of the list over it, in words. */
const faults = (page: Page, of = 'car-costs-page') =>
  page.evaluate((id) => {
    const found: string[] = []
    const width = document.documentElement.clientWidth
    const root = document.querySelector(`[data-test-id="${id}"]`)!
    // The page's words end where the line under its tabs does.
    const gutter = root.querySelector('[role="tablist"]')?.parentElement?.getBoundingClientRect()
    const inHeader = (el: Element) => el.closest('header') !== null
    const shown = [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
      const box = el.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && !inHeader(el)
    })
    if (document.documentElement.scrollWidth > width) found.push('the page scrolls sideways')
    for (const el of shown) {
      const box = el.getBoundingClientRect()
      const name = el.dataset.testId ?? el.getAttribute('aria-label') ?? el.textContent.slice(0, 24)
      if (el.matches('button, input, select, a') && (box.height < 43.5 || box.width < 43.5)) {
        found.push(`${name}: ${box.width.toFixed(0)}x${box.height.toFixed(0)} to press`)
      }
      const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())
      if (!own) continue
      if (parseFloat(window.getComputedStyle(el).fontSize) < 12) found.push(`${name}: under 12px`)
      const [from, to] = gutter ? [gutter.left, gutter.right] : [0, width]
      const line = document.createRange()
      line.selectNodeContents(el)
      const text = line.getBoundingClientRect()
      // A box of one pixel is for a screen reader alone.
      if (box.width > 1 && (text.left < from - 1.5 || text.right > to + 1.5)) {
        found.push(`${name}: past the edge`)
      }
    }
    const drawn = '[data-test-id="car-road"] text, [data-test-id="car-ruler"] text'
    const names = [...root.querySelectorAll(drawn)].map((el) => ({
      name: el.textContent,
      box: el.getBoundingClientRect(),
    }))
    names.forEach((a, i) => {
      for (const b of names.slice(i + 1)) {
        const across = a.box.left < b.box.right && b.box.left < a.box.right
        const down = a.box.top < b.box.bottom - 3 && b.box.top < a.box.bottom - 3
        if (across && down) found.push(`${a.name} runs into ${b.name}`)
      }
    })
    return found
  }, of)

const SIZES = [
  [320, 640],
  [360, 740],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
] as const

test.describe.configure({ mode: 'serial' })

for (const [label, cars, theme] of [
  ['no car yet', [], 'dark'],
  ['a car with a loan', [CAR], 'light'],
  ['a dear car with a long name', [DEAR], 'dark'],
] as const) {
  test(`${label}: nothing overflows or gets too small from 320 to 1280 px`, async ({ page }) => {
    await openGate(page, { theme })
    await open(page, [...cars])
    await page.getByTestId('car-part-registration').getByRole('button').first().click()
    await page.getByTestId('car-advanced').click()
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => faults(page), { message: `${width} px` }).toEqual([])
    }
  })
}

/** Every line that opens, open. */
async function openLines(page: Page) {
  const shut = page.locator('[data-test-id$="-line"][aria-expanded="false"]')
  while ((await shut.count()) > 0) await shut.first().click()
}

for (const [label, cars, theme, currency] of [
  ['no car yet', [], 'light', 'EUR'],
  ['a car with a loan', [CAR], 'dark', 'EUR'],
  ['a dear car', [DEAR], 'light', 'EUR'],
  ['a dear car in a currency written in letters', [DEAR], 'dark', 'CHF'],
  ['a car worth nothing', [{ ...CAR, worth: 0, owed: null }], 'dark', 'EUR'],
  ['40,000 km a year', [{ ...CAR, owed: null, kmPerYear: 40000 }], 'light', 'EUR'],
] as const) {
  test(`What if and Afford with ${label}: nothing overflows from 320 to 1280 px`, async ({
    page,
  }) => {
    test.slow()
    await openGate(page, { theme })
    await open(page, [...cars], currency)
    for (const choice of ['sell', 'cheaper', 'electric', 'less', 'afford']) {
      await page.getByTestId(choice === 'afford' ? 'car-tab-afford' : 'car-tab-what-if').click()
      if (choice !== 'afford') await page.getByTestId(`car-choice-${choice}`).click()
      else await expect(page.getByTestId('car-ruler')).toBeVisible()
      await expect(page.getByTestId('car-costs-page')).toContainText(
        currency === 'CHF' ? 'CHF' : '€'
      )
      await openLines(page)
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height })
        await expect.poll(() => faults(page), { message: `${choice}, ${width} px` }).toEqual([])
      }
    }
  })
}

test('the amounts under the choices make way for their names on a narrow phone', async ({
  page,
}) => {
  await openGate(page)
  await open(page, [DEAR])
  await page.getByTestId('car-tab-what-if').click()
  const small = page.getByTestId('car-choices').locator('small')
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(small).toHaveCount(4)
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(small).toHaveCount(0)
  await expect(page.getByTestId('car-choices').getByRole('radio')).toHaveText([
    'Sell it',
    'Cheaper car',
    'Electric',
    'Drive less',
  ])
})

test('What if by keyboard: the arrows choose, and the figures follow', async ({ page }) => {
  await openGate(page)
  await open(page, [CAR])
  await page.getByTestId('car-tab-costs').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/#carCosts\/what-if/)
  await expect(page.getByTestId('car-tab-what-if')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('car-choice-sell')).toBeFocused()
  const saved = await page.getByTestId('car-saved').textContent()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('car-choice-cheaper')).toBeFocused()
  await expect(page.getByTestId('car-choice-cheaper')).toBeChecked()
  await expect(page.getByTestId('car-saved')).not.toHaveText(saved ?? '')
  await page.reload()
  await expect(page.getByTestId('car-choices')).toBeVisible({ timeout: 30_000 })
})

test('what is typed on What if and Afford is there after a reload', async ({ page }) => {
  await openGate(page)
  await open(page, [CAR])
  await page.getByTestId('car-tab-what-if').click()
  await page.getByTestId('car-passes-more').click()
  await page.getByTestId('car-tab-afford').click()
  await page.getByTestId('car-net-pay').fill('2.150')
  await page.getByTestId('car-net-pay').blur()
  await expect(page.getByTestId('car-tab-status')).toHaveText('Saved')
  await page.reload()
  await expect(page.getByTestId('car-net-pay')).toHaveValue('€2,150', { timeout: 30_000 })
  await page.getByTestId('car-tab-what-if').click()
  await expect(page.getByTestId('car-passes')).toHaveText('2')
})

test('the list of what belongs to the car fits from 320 to 1280 px, and what it counts too', async ({
  page,
}) => {
  await findEntries(page)
  await openGate(page, { theme: 'light' })
  await open(page, [])
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => faults(page), { message: `offer, ${width} px` }).toEqual([])
    await page.getByTestId('car-found-open').click()
    const list = page.getByTestId('car-found-sheet')
    await expect(list.locator('[data-row]')).toHaveCount(9)
    await expect
      .poll(() => faults(page, 'car-found-sheet'), { message: `list, ${width} px` })
      .toEqual([])
    // The button is there without scrolling, however long the list.
    await expect(page.getByTestId('car-found-use')).toBeInViewport({ ratio: 1 })
    await page.getByTestId('car-found-add').click()
    await expect(page.getByTestId('car-found-search')).toBeFocused()
    await expect(page.getByTestId('car-found-search')).toBeInViewport({ ratio: 1 })
    await expect
      .poll(() => faults(page, 'car-found-sheet'), { message: `search, ${width} px` })
      .toEqual([])
    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    await expect(page.getByTestId('car-found-open')).toBeFocused()
  }

  await page.getByTestId('car-found-open').click()
  await page.getByTestId('car-found-use').click()
  await expect(page.getByTestId('car-status')).toHaveText('Saved')
  // The offer has made way for a row, which has the focus now.
  await expect(page.getByTestId('car-found-open')).toBeFocused()
  await expect(page.getByTestId('car-found-open')).toContainText('From your entries')
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => faults(page), { message: `counted, ${width} px` }).toEqual([])
  }
})

test('the list works from the keyboard, and a press on a row ticks it', async ({ page }) => {
  await findEntries(page)
  await openGate(page)
  await open(page, [])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId('car-found-open').press('Enter')
  const list = page.getByTestId('car-found-sheet')
  const gas = list.getByRole('checkbox', { name: /^Gas/ })
  await expect(gas).not.toBeChecked()
  await gas.focus()
  await page.keyboard.press('Space')
  await expect(gas).toBeChecked()
  // The box covers its whole row: the middle of it is on the name.
  const pass = list.getByRole('checkbox', { name: /^Example Transit Pass/ })
  expect((await pass.boundingBox())!.width).toBeGreaterThan(150)
  await pass.click()
  await expect(pass).toBeChecked()
  // Focus stays in the list, past its last button and round to its first.
  await page.getByTestId('car-found-add').focus()
  await page.keyboard.press('Tab')
  await expect(list.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByTestId('car-found-add')).toBeFocused()
})

test('the list does not lie over the page or the tab the person went on to', async ({ page }) => {
  await findEntries(page)
  await openGate(page)
  await open(page, [])
  await page.getByTestId('car-found-open').click()
  await expect(page.getByTestId('car-found-sheet')).toBeVisible()
  await page.evaluate(() => {
    window.location.hash = '#calculators'
  })
  await expect(page.getByTestId('car-costs-page')).toBeHidden()
  await expect(page.getByTestId('car-found-sheet')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByTestId('car-figure')).toBeVisible()
  await expect(page.getByTestId('car-found-sheet')).toHaveCount(0)

  // Nor over another tab of its own page.
  await page.getByTestId('car-found-open').click()
  await expect(page.getByTestId('car-found-sheet')).toBeVisible()
  await page.evaluate(() => {
    window.location.hash = '#carCosts/afford'
  })
  await expect(page.getByTestId('car-pay')).toBeVisible()
  await expect(page.getByTestId('car-found-sheet')).toHaveCount(0)
})

test('an answer changes the figure at once and is there after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openGate(page)
  await open(page, [])
  const month = page.getByTestId('car-month')
  const before = await month.textContent()
  await page.getByTestId('car-worth').fill('21.500')
  await page.getByTestId('car-worth').blur()
  await expect(page.getByTestId('car-worth')).toHaveValue('€21,500')
  await expect(month).not.toHaveText(before ?? '')
  const after = await month.textContent()
  await expect(page.getByTestId('car-status')).toHaveText('Saved')

  await page.reload()
  await expect(page.getByTestId('car-worth')).toHaveValue('€21,500', { timeout: 30_000 })
  await expect(month).toHaveText(after ?? '')
})

test('an answer still being typed is there after a reload', async ({ page }) => {
  await openGate(page)
  await open(page, [CAR])
  await page.getByTestId('car-worth').fill('7000')
  await page.reload()
  await expect(page.getByTestId('car-worth')).toHaveValue('€7,000', { timeout: 30_000 })
})

test('the words stand the page gutter from both edges of a phone', async ({ page }) => {
  await openGate(page)
  await open(page, [CAR])
  for (const [width, gutter] of [
    [320, 16],
    [360, 20],
    [768, 20],
  ] as const) {
    await page.setViewportSize({ width, height: 800 })
    // Polled: the app's own frame follows a new width a moment later.
    const edges = () =>
      page.getByTestId('car-fields').evaluate((el) => {
        const box = el.getBoundingClientRect()
        return [box.left, document.documentElement.clientWidth - box.right]
      })
    await expect.poll(edges, { message: `${width} px` }).toEqual([gutter, gutter])
  }
})

test('the road has a dash for each cent above it, and names clear of each other', async ({
  page,
}) => {
  await openGate(page)
  await open(page, [CAR])
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    const cents = parseInt((await page.getByTestId('car-km-cost').textContent()) ?? '', 10)
    expect(cents).toBeGreaterThan(20)
    await expect(page.getByTestId('car-road').locator('rect')).toHaveCount(cents)
  }
})

test('the i beside "a month" stands on the middle of its words', async ({ page }) => {
  await openGate(page)
  await open(page, [CAR])
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    const off = await page.getByTestId('car-figure').evaluate((figure) => {
      const words = [...figure.querySelectorAll('span')].find((el) => el.textContent === 'a month')!
      const glyph = figure.querySelector('svg')!.getBoundingClientRect()
      const line = document.createRange()
      line.selectNodeContents(words)
      const box = line.getBoundingClientRect()
      return Math.abs(glyph.top + glyph.height / 2 - (box.top + box.height / 2))
    })
    expect(off, `${width} px`).toBeLessThan(2)
  }
})

test('the figures stay in sight while the answers change', async ({ page }) => {
  await openGate(page)
  await page.setViewportSize({ width: 390, height: 560 })
  await open(page, [])
  // On a phone the questions come first. The bar has both figures until the big one is on screen,
  // from the moment the page's title has scrolled away: before that it lay over the title.
  const bar = page.getByTestId('car-verdict')
  await expect(page.getByTestId('car-figure')).not.toBeInViewport()
  await expect(bar).toBeHidden()
  await page.evaluate(() => {
    window.scrollTo(0, 60)
  })
  await expect(bar).toBeVisible()
  await expect(bar).toContainText(/€\d+/)
  // A strip under the header, from edge to edge on the page's ground: nothing shows around it.
  const strip = await bar.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const look = window.getComputedStyle(el)
    const above = document.elementFromPoint(box.width / 2, box.top - 2)!
    return {
      left: box.left,
      right: window.innerWidth - box.right,
      radius: look.borderRadius,
      ground:
        look.backgroundColor ===
        window.getComputedStyle(document.querySelector('[data-rail-strip]')!).backgroundColor,
      underHeader: !el.closest('[data-test-id="car-costs-page"]')!.contains(above),
    }
  })
  expect(strip).toEqual({ left: 0, right: 0, radius: '0px', ground: true, underHeader: true })
  await page.getByTestId('car-month').scrollIntoViewIfNeeded()
  await expect(bar).toBeHidden()

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByTestId('car-part-tied').scrollIntoViewIfNeeded()
  await expect(page.getByTestId('car-month')).toBeInViewport()
})

for (const theme of ['dark', 'light'] as const) {
  test(`the dashes stand out from the tarmac, 3 to 1, in ${theme}`, async ({ page }) => {
    await openGate(page, { theme })
    await open(page, [CAR])
    const ratios = await page.getByTestId('car-road').evaluate((road) => {
      const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const light = (colour: string) => {
        pen.fillStyle = colour
        pen.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((byte) => {
          const part = byte / 255
          return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const tarmac = light(window.getComputedStyle(road.querySelector('path')!).stroke)
      return [...road.querySelectorAll('rect')].map((dash) => {
        const { fill, stroke } = window.getComputedStyle(dash)
        const [high, low] = [light(fill === 'none' ? stroke : fill), tarmac].sort((a, b) => b - a)
        return (high + 0.05) / (low + 0.05)
      })
    })
    expect(ratios.length).toBeGreaterThan(20)
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(3)
  })
}
