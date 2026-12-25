/**
 * The years on Progress as drawn, with 26 prints on file: the seal over its figures on a phone and
 * beside them on a desktop, nothing past the screen's edge down to 320 px, the heading clear of the
 * menu button where a link lands, the seal's marks at 3:1 on their ground in both themes, a page
 * light enough for thirty years, and the opening motion: once a visit, never under reduced motion.
 * Local-first, on the example profiles (every month from January 2000) or a new space.
 *
 * The app clips sideways overflow (`overflow-x: clip` on html, body and `.main`), so the page
 * itself never scrolls sideways: a part too wide is cut off at the screen's edge instead. These
 * tests measure the right edge of what is drawn.
 */
import { expect, test } from '@playwright/test'
import { aSpaceIn, aSpaceOnly, go } from './circles-fixture'
import { phoneFloors } from './phone-floors'
import { aMonth, monthsBack, write } from './prints-fixture'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1280, height: 800 }

/**
 * The example profile's prints, on Progress. Not at `#progress/prints`: that address holds the
 * page at its prints for three seconds, against a test that scrolls by script.
 */
async function examplePrints(page: Page, address = 'progress'): Promise<void> {
  await gotoServerless(page, address, 'progress-header')
  await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
    timeout: 60_000,
  })
}

/** Where `ids` are once the page stands still: in the same places twice, 100 ms apart. */
async function standing(page: Page, ...ids: string[]) {
  const read = () =>
    page.evaluate(
      (all) =>
        all.map((id) => {
          const el = document.querySelector(`[data-test-id="${id}"]`)!
          const { x, y, width, height } = el.getBoundingClientRect()
          return { x, y, width, height }
        }),
      ids
    )
  let boxes: Awaited<ReturnType<typeof read>> = []
  await expect
    .poll(
      async () => {
        const before = JSON.stringify(boxes)
        boxes = await read()
        return JSON.stringify(boxes) === before
      },
      { intervals: [100], timeout: 15_000 }
    )
    .toBe(true)
  return boxes
}

/** As a phone a sixth as fast as this machine. */
async function slowly(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 })
}

async function inTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => {
    localStorage.setItem('finance-theme', t)
  }, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 30_000 })
  await expect(page.getByTestId('prints-seal')).toBeVisible({ timeout: 60_000 })
}

/** WCAG contrast of two `rgb(...)` colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const two = (n: number): string => String(n).padStart(2, '0')

/** The CSS animations running in what `testId` holds. */
const running = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
    )

test.describe('Prints as drawn', () => {
  test.beforeEach(() => {
    test.setTimeout(120_000)
  })

  test('26 prints at 320, 360 and 390: the seal over its figures, nothing past the screen, on the page and in the sheet', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE)
    await examplePrints(page)
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const [seal, kept] = await standing(page, 'prints-seal', 'prints-kept')
      expect(kept.y, `${width}: the figures under the seal`).toBeGreaterThanOrEqual(
        seal.y + seal.height
      )
      for (const part of ['progress-prints', 'progress-years']) {
        const right = await page
          .getByTestId(part)
          .first()
          .evaluate((el) =>
            Math.max(
              ...[el, ...el.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)
            )
          )
        expect(right, `${width}: the right edge of ${part}`).toBeLessThanOrEqual(width + 0.5)
      }
    }
    await page.getByTestId('prints-seal').click()
    const sheet = page.getByTestId('progress-sheet')
    await expect(sheet).toBeVisible()
    await page.getByTestId('prints-months').locator('summary').click()
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 })
      expect(
        await sheet.evaluate((el) => el.scrollWidth - el.clientWidth),
        `${width}: the sheet, scrolled sideways`
      ).toBe(0)
      expect(await phoneFloors(page, ['[data-test-id="print-view"]'], 44), `${width}`).toEqual({
        targets: [],
        text: [],
      })
    }
  })

  test('a year from December to November at 320, 360 and 390: its heading leaves room for its buttons', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE)
    await aSpaceOnly(page)
    // The two longest names a print can have, whichever month this runs in.
    const year = ['2023-12', ...Array.from({ length: 11 }, (_, i) => `2024-${two(i + 1)}`)]
    await write(
      page,
      year.flatMap((month) => aMonth(month))
    )
    await go(page, 'progress/prints')
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
      timeout: 60_000,
    })
    for (const [width, gutter] of [
      [320, 16],
      [360, 20],
      [390, 20],
    ]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.getByTestId('prints-title')).toHaveText('Dec 2023 to Nov 2024')
      for (const button of ['prints-info', 'prints-share']) {
        const box = (await page.getByTestId(button).boundingBox())!
        expect(box.width, `${width}: ${button}`).toBeGreaterThanOrEqual(22)
        expect(box.x + box.width, `${width}: the right edge of ${button}`).toBeLessThanOrEqual(
          width - gutter + 0.5
        )
      }
    }
    // The whole names where there is room, and always for a screen reader.
    await expect(page.getByTestId('prints-share')).toHaveAttribute(
      'aria-label',
      'Share the print for December 2023 to November 2024'
    )
    await page.setViewportSize(DESKTOP)
    await expect(page.getByTestId('prints-title')).toHaveText('December 2023 to November 2024')
    // Its sheet has a line for the whole names, or two.
    await page.getByTestId('prints-seal').click()
    const sheet = page.getByTestId('progress-sheet')
    await expect(page.getByTestId('print-title')).toHaveText('December 2023 to November 2024')
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      expect(
        await sheet.evaluate((el) => el.scrollWidth - el.clientWidth),
        `${width}: the sheet, scrolled sideways`
      ).toBe(0)
    }
  })

  test('seven-figure sums in forints at 320: on the page and in the sheet, none past the edge', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await aSpaceIn(page, 'HUF')
    await write(
      page,
      monthsBack(12).flatMap((m) => aMonth(m, 4, 1_450_000, 420_000, 185_500))
    )
    await go(page, 'progress')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('prints-kept')).toContainText('HUF', { timeout: 60_000 })
    /** How far the words in `id` reach past the box they are in; 0 when they don't. */
    const past = (id: string) =>
      page.getByTestId(id).evaluate((root) => {
        const edge = root.getBoundingClientRect().right
        const range = document.createRange()
        return Math.max(
          0,
          ...[...root.querySelectorAll('strong, dd, td, th, b, span')].map((el) => {
            range.selectNodeContents(el)
            return range.getBoundingClientRect().right - edge
          })
        )
      })
    expect(await past('progress-page')).toBe(0)
    await page.getByTestId('prints-seal').click()
    await page.getByTestId('prints-months').locator('summary').click()
    expect(await past('print-view')).toBe(0)
  })

  test('26 prints at 1280: the seal beside its figures', async ({ page }) => {
    await page.setViewportSize(DESKTOP)
    await examplePrints(page)
    const [seal, kept] = await standing(page, 'prints-seal', 'prints-kept')
    expect(kept.x).toBeGreaterThanOrEqual(seal.x + seal.width)
    expect(kept.y).toBeLessThan(seal.y + seal.height)
  })

  test('the page stays light with 26 prints on file: under 150 kB of markup', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await examplePrints(page)
    const bytes = await page
      .getByTestId('progress-page')
      .evaluate((el) => new TextEncoder().encode(el.outerHTML).length)
    expect(bytes).toBeLessThan(150_000)
  })

  // Up to 768 px the menu button is fixed at the top left, and every "See my print" lands at
  // #progress/prints with the newest print scrolled to the top: its heading must land clear of the
  // button, and stay clear once the page has held it there. At 390, and at 700, where the button
  // still shows.
  for (const width of [PHONE.width, 700]) {
    test(`landing at #progress/prints at ${width}, the print's heading sits clear of the menu button`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: PHONE.height })
      await examplePrints(page, 'progress/prints')
      const heading = page.getByTestId('prints-title')
      const menu = page.getByRole('button', { name: 'Toggle sidebar' })
      await expect(menu).toBeVisible()
      await expect
        .poll(async () => (await heading.boundingBox())?.y, { timeout: 10_000 })
        .toBeLessThan(160)
      // Past the page's 3 s hold, so this is where it stays.
      await page.waitForTimeout(3500)
      const h = (await heading.boundingBox())!
      const m = (await menu.boundingBox())!
      const overlap = {
        x: Math.min(h.x + h.width, m.x + m.width) - Math.max(h.x, m.x),
        y: Math.min(h.y + h.height, m.y + m.height) - Math.max(h.y, m.y),
      }
      expect(h.y, 'the heading near the top of the screen').toBeLessThan(160)
      expect(
        overlap.x <= 0 || overlap.y <= 0,
        `the heading ${JSON.stringify(h)} and the menu button ${JSON.stringify(m)}`
      ).toBe(true)
    })
  }

  test('the line of years from the keyboard: each year in words, its ring round the whole line', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE)
    await examplePrints(page)
    const range = page.getByTestId('progress-year-range')
    await range.focus()
    await page.keyboard.press('End')
    const last = await range.getAttribute('aria-valuetext')
    await page.keyboard.press('ArrowLeft')
    const before = await range.getAttribute('aria-valuetext')
    expect(last).toMatch(/^\d{4}, .*(kept|more out than in)$/)
    expect(before).not.toBe(last)
    await expect(page.getByTestId('progress-year-row')).toContainText(before!.split(', ')[0])
    expect(
      await range.evaluate((el) => getComputedStyle(el.parentElement!).outlineStyle),
      'the focus ring'
    ).toBe('solid')
  })

  test('the line of years under a finger: put down far from the year being read, and slid', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await slowly(page)
    await examplePrints(page)
    await page.getByTestId('progress-years-strip').evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
    })
    const read = page.getByTestId('progress-year-row').locator('b')
    const range = page.getByTestId('progress-year-range')
    const last = Number(await range.getAttribute('max'))
    const years = (
      await page.getByTestId('progress-years').locator('p span').allTextContents()
    ).map(Number)
    const touch = await context.newCDPSession(page)
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [{ x: x + at * width, y: y + height / 2 }],
      })
    await expect(read).toHaveText(String(years[1] - 1))
    // Measured last thing before the finger comes down.
    const [{ x, y, width, height }] = await standing(page, 'progress-years-strip')
    await finger('touchStart', 0.01)
    await expect(read, 'put down').toHaveText(String(years[0]))
    for (const at of [0.1, 0.3, 0.6]) await finger('touchMove', at)
    await expect(read, 'slid').toHaveText(String(years[0] + Math.round(0.6 * last)))
    await finger('touchEnd')
    await expect(range).toHaveJSProperty('valueAsNumber', Math.round(0.6 * last))
    expect(await range.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none')
    await context.close()
  })

  test("the seal's marks hold 3:1 on their ground in both themes", async ({ page }) => {
    await page.setViewportSize(PHONE)
    await aSpaceOnly(page)
    // Five months that keep money and one that spends more than came in: ink, band and copper.
    await write(page, [
      ...monthsBack(7, 3).flatMap((m) => aMonth(m)),
      ...aMonth(monthsBack(2, 2)[0], 4, 3000, 4000),
    ])
    await go(page, 'progress/prints/next')
    await expect(page.getByTestId('prints-figure')).toHaveAttribute('data-months', '6', {
      timeout: 30_000,
    })
    for (const theme of ['light', 'dark'] as const) {
      await inTheme(page, theme)
      await expect(page.getByTestId('prints-figure')).toHaveAttribute('data-months', '6', {
        timeout: 30_000,
      })
      const colours = await page.getByTestId('progress-sheet').evaluate((sheet) => {
        const stroke = (sel: string) => getComputedStyle(sheet.querySelector(sel)!).stroke
        const { backgroundImage } = getComputedStyle(sheet)
        return {
          // Every colour of the sheet's face, the first of its layers (the other is its edge).
          grounds:
            /^\w+-gradient\((?:[^()]|\([^()]*\))*\)/
              .exec(backgroundImage)?.[0]
              .match(/rgb\([^)]*\)/g) ?? [],
          ink: stroke('.seal-petal path'),
          band: stroke('.seal-band[style*="seal-band"] path'),
          copper: stroke('.seal-band[style*="seal-copper"] path'),
        }
      })
      expect(colours.grounds.length, `${theme}: the sheet's face`).toBeGreaterThan(1)
      for (const mark of ['ink', 'band', 'copper'] as const) {
        for (const ground of colours.grounds) {
          expect(
            contrast(colours[mark], ground),
            `${theme} ${mark}: ${colours[mark]} on ${ground}`
          ).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  // The page is drawn a part at a time, each once what is over it stands still. Layout shift is what
  // Chromium adds up (web.dev/articles/cls): under 0.1 is good.
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ]) {
    for (const state of ['26 prints', 'no entries', 'nothing to look at']) {
      test(`what is drawn at ${width} is not moved by what follows it: ${state}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height })
        if (state !== '26 prints') {
          await aSpaceOnly(page)
          if (state === 'nothing to look at') await write(page, aMonth('2024-03'))
          await go(page, 'progress')
        }
        await slowly(page)
        if (state === '26 prints') await examplePrints(page)
        else await page.reload({ waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('badges-all')).toBeAttached({ timeout: 60_000 })
        await expect(page.getByTestId('advice-empty')).toHaveCount(
          state === 'nothing to look at' ? 1 : 0
        )
        await standing(page, 'progress-page')
        const moved = await page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              new PerformanceObserver((list) => {
                const shifts = list.getEntries() as (PerformanceEntry & { value: number })[]
                resolve(shifts.reduce((sum, shift) => sum + shift.value, 0))
              }).observe({ type: 'layout-shift', buffered: true })
              setTimeout(() => {
                resolve(0)
              }, 1000)
            })
        )
        expect(moved).toBeLessThan(0.05)
      })
    }
  }

  test('reduced motion: the page and a sheet arrive finished', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(PHONE)
    await gotoServerless(page, 'progress', 'progress-header')
    await expect(page.getByTestId('circle-row')).toHaveCount(7, { timeout: 60_000 })
    expect(await running(page, 'progress-page')).toBe(0)
    await page.locator('[data-circle-row="1"]').click()
    await expect(page.getByTestId('progress-sheet')).toBeVisible()
    expect(await running(page, 'progress-sheet')).toBe(0)
  })

  test('the circles are drawn growing once a visit, not on every return', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await gotoServerless(page, 'dashboard', 'dashboard-container')
    await go(page, 'progress')
    await expect(page.getByTestId('circle-row')).toHaveCount(7, { timeout: 60_000 })
    expect(await running(page, 'progress-circles')).toBeGreaterThan(0)
    await expect.poll(() => running(page, 'progress-circles')).toBe(0)
    // Long enough for the page to have put its opening away.
    await page.waitForTimeout(2000)
    await go(page, 'dashboard')
    await expect(page.getByTestId('dashboard-container')).toBeVisible()
    await go(page, 'progress')
    await expect(page.getByTestId('circle-row').first()).toBeVisible()
    expect(await running(page, 'progress-circles')).toBe(0)
  })
})
