/**
 * The circles as drawn: the seven names fit beside the drawing at every width and never cover each
 * other, a circle's sheet holds the keyboard and gives focus back, Progress stands on one flat
 * colour in both themes and the sky is back on the next page, and a link inside running text keeps
 * a 48 px target without spreading the lines apart. Local-first, on the workspace in
 * circles-fixture.ts.
 */
import { expect, test } from '@playwright/test'
import { aSpaceOnly, aYear, go } from './circles-fixture'
import type { Locator, Page } from '@playwright/test'

const DESKTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }

/**
 * The tops of the lines a paragraph's words sit on, and its line height. Read from the text itself,
 * so a link's padded box does not count as a line.
 */
async function lineTops(paragraph: Locator): Promise<{ tops: number[]; lineHeight: number }> {
  return paragraph.evaluate((p) => {
    const tops = new Set<number>()
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.width > 0) tops.add(Math.round(rect.top * 2) / 2)
      }
    }
    return {
      tops: [...tops].sort((a, b) => a - b),
      lineHeight: parseFloat(window.getComputedStyle(p).lineHeight),
    }
  })
}

/** The largest step from one line's top to the next. */
const widestGap = (tops: number[]): number =>
  Math.max(...tops.slice(1).map((top, i) => top - tops[i]))

/** A note in running text: two lines or more, spaced as the paragraph says, and a 48 px Change. */
async function spacedLikeItsParagraph(note: Locator): Promise<void> {
  await expect(note).toBeVisible({ timeout: 30_000 })
  const { tops, lineHeight } = await lineTops(note)
  expect(tops.length).toBeGreaterThanOrEqual(2)
  expect(widestGap(tops)).toBeLessThanOrEqual(lineHeight + 1)
  const change = await note.getByRole('link', { name: 'Change' }).boundingBox()
  expect(change!.height).toBeGreaterThanOrEqual(48)
  expect(change!.width).toBeGreaterThanOrEqual(48)
}

async function inTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => {
    localStorage.setItem('finance-theme', t)
  }, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 30_000 })
}

/** The names the drawing carries: each one's words as boxes, and the ink the drawing puts there. */
async function namesDrawn(page: Page) {
  return page.getByTestId('progress-circles').evaluate((path) =>
    [...path.querySelectorAll<HTMLElement>('[data-circle-row]')].map((row) => {
      const words = [...row.children]
        .filter((el) => el.tagName !== 'I')
        .map((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const { left, right, top, bottom } = range.getBoundingClientRect()
          return { says: el.textContent, left, right, top, bottom }
        })
      const box = row.getBoundingClientRect()
      return { circle: row.dataset.circleRow, height: box.height, top: box.top, words }
    })
  )
}

test.describe('The circles as drawn', () => {
  test.beforeEach(() => {
    test.setTimeout(150_000)
  })

  test('the seven names at every width: each inside the screen, on its own row, none over another', async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await aYear(page)
    for (const width of [320, 360, 390, 430, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      await go(page, 'progress')
      await expect(page.locator('[data-circle-row="4"]')).toContainText('of 3 months', {
        timeout: 30_000,
      })
      const names = await namesDrawn(page)
      expect(names, `${width}`).toHaveLength(7)
      const right = await page.evaluate(() => document.documentElement.clientWidth)
      const all = names.flatMap((name) => name.words.map((w) => ({ ...w, circle: name.circle })))
      for (const word of all) {
        const where = `${width}, circle ${word.circle}: ${word.says}`
        expect(word.left, where).toBeGreaterThanOrEqual(0)
        expect(word.right, where).toBeLessThanOrEqual(right)
      }
      for (const [i, one] of all.entries()) {
        // A figure's box is taller than its digits and reaches its own name's, so these are pairs
        // of different circles.
        for (const other of all.slice(i + 1).filter((w) => w.circle !== one.circle)) {
          const over =
            Math.min(one.right, other.right) - Math.max(one.left, other.left) > 0.5 &&
            Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 3
          expect(over, `${width}: "${one.says}" over "${other.says}"`).toBe(false)
        }
      }
      for (const name of names)
        expect(name.height, `${width}: circle ${name.circle}`).toBeGreaterThanOrEqual(44)
    }
  })

  test('a circle opens from the keyboard, holds focus, and gives it back', async ({ page }) => {
    await aSpaceOnly(page)
    await aYear(page)
    await page.setViewportSize(DESKTOP)
    await go(page, 'progress')
    const row = page.locator('[data-circle-row="4"]')
    await expect(row).toContainText('of 3 months', { timeout: 30_000 })
    await expect(async () => {
      await row.focus()
      await expect(row).toBeFocused({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    await page.keyboard.press('Enter')
    const sheet = page.getByTestId('progress-sheet')
    await expect(sheet).toBeFocused()
    // Round the sheet and back to its start: Tab never reaches the page behind it.
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(row).toBeFocused()
  })

  test("one colour for the phone's strip and its status bar, and the theme's ground under every page", async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await page.setViewportSize(PHONE)
    /** What stands still at the top: the strip, and the status bar over it. */
    const top = () =>
      page.evaluate(() => {
        const context = document.createElement('canvas').getContext('2d')!
        const rgb = (css: string) => {
          context.clearRect(0, 0, 1, 1)
          context.fillStyle = css
          context.fillRect(0, 0, 1, 1)
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).join(' ')
        }
        const painted = (el: Element) => rgb(getComputedStyle(el).backgroundColor)
        return {
          strip: painted(document.querySelector('[data-rail-strip]')!),
          bar: rgb(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content),
        }
      })
    const seen: string[] = []
    for (const theme of ['light', 'dark'] as const) {
      await go(page, 'dashboard')
      await inTheme(page, theme)
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 30_000 })
      // The theme's place is drawn on the root, and no page paints over it.
      const ground = () =>
        page.evaluate(() => ({
          root: getComputedStyle(document.documentElement).backgroundImage,
          over: [document.body, document.querySelector('main')!].map(
            (el) =>
              `${getComputedStyle(el).backgroundColor} ${getComputedStyle(el).backgroundImage}`
          ),
        }))
      const elsewhere = await ground()
      expect(elsewhere.root, theme).toContain('gradient')
      expect(elsewhere.over, theme).toEqual(['rgba(0, 0, 0, 0) none', 'rgba(0, 0, 0, 0) none'])
      await go(page, 'progress')
      await expect(page.getByTestId('circle-row')).toHaveCount(7, { timeout: 30_000 })
      expect(await ground(), `${theme}: the same on Progress`).toEqual(elsewhere)
      await expect
        .poll(async () => new Set(Object.values(await top())).size, `${theme}: one colour`)
        .toBe(1)
      seen.push((await top()).strip)
    }
    expect(new Set(seen).size, 'a colour for each theme').toBe(2)
  })

  test('a link inside running text at phone width: a 48 px Change, and the lines as the paragraph spaces them', async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await aYear(page)
    await page.setViewportSize(PHONE)
    await go(page, 'progress/4')
    await page.getByTestId('circle-compare').locator('summary').first().click()
    await spacedLikeItsParagraph(page.getByTestId('circle-compare-region'))
    await go(page, 'dashboard')
    await page.getByTestId('dashboard-focus-wealth').click()
    await spacedLikeItsParagraph(page.getByTestId('savings-gauge-region'))
  })
})
