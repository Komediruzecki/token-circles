/**
 * The wheel of bills as it is drawn: every circle and every name clear of the others and on the card, at
 * a phone's width and a desk's, whichever category is open. Turned by a finger, from anywhere on it and
 * whichever way that swipes, while beside it and under it the page scrolls as ever.
 *
 * On a tablet the first drawing of it turned only sideways, and a swipe up or down did nothing.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerless } from '../test-helpers'
import type { Page } from '@playwright/test'

interface Drawn {
  what: string
  left: number
  right: number
  top: number
  bottom: number
  /** A circle's corners are free. */
  round: boolean
}

/** Every circle and every piece of text on the wheel that is to be seen, in px from its card's corner. */
function drawn(page: Page): Promise<{ all: Drawn[]; width: number; height: number }> {
  return page.getByTestId('orbit-wheel').evaluate((wheel) => {
    const from = wheel.getBoundingClientRect()
    const place = (what: string, box: DOMRect, round: boolean): Drawn => ({
      what,
      left: box.left - from.left,
      right: box.right - from.left,
      top: box.top - from.top,
      bottom: box.bottom - from.top,
      round,
    })
    const all: Drawn[] = [...wheel.querySelectorAll('button')].map((button) =>
      place(button.getAttribute('aria-label') ?? '', button.getBoundingClientRect(), true)
    )
    const walk = document.createTreeWalker(wheel, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.textContent?.trim()
      const holder = node.parentElement!
      if (!text || window.getComputedStyle(holder).opacity === '0') continue
      // Text inside its own circle ("+2") belongs to that circle.
      if (holder.closest('button') && !holder.closest('[aria-hidden]')) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const words = range.getBoundingClientRect()
      const seen = holder.getBoundingClientRect()
      const left = Math.max(words.left, seen.left)
      const right = Math.min(words.right, seen.right)
      all.push(place(text, new DOMRect(left, words.top, right - left, words.height), false))
    }
    return { all, width: from.width, height: from.height }
  })
}

/** How far a circle is from a box of text, px. */
function clear(circle: Drawn, box: Drawn): number {
  const [x, y] = [(circle.left + circle.right) / 2, (circle.top + circle.bottom) / 2]
  const dx = x - Math.max(box.left, Math.min(x, box.right))
  const dy = y - Math.max(box.top, Math.min(y, box.bottom))
  return Math.hypot(dx, dy) - (circle.right - circle.left) / 2
}

function apart(a: Drawn, b: Drawn): number {
  if (a.round && b.round) {
    const reach = (a.right - a.left + b.right - b.left) / 2
    return (
      Math.hypot(
        (a.left + a.right - b.left - b.right) / 2,
        (a.top + a.bottom - b.top - b.bottom) / 2
      ) - reach
    )
  }
  if (a.round) return clear(a, b)
  if (b.round) return clear(b, a)
  return Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)
}

/** The names that an orbit runs through, by what is drawn of it, and how much of the inner one that is. */
const orbits = (page: Page, names: Drawn[]) =>
  page.getByTestId('orbit-wheel').evaluate((wheel, words) => {
    const from = wheel.getBoundingClientRect()
    const crossed = new Set<string>()
    const [inner, outer] = ['orbit-groups', 'orbit-bills'].map((id) =>
      wheel.querySelector<SVGPathElement>(`[data-test-id="${id}"]`)!
    )
    for (const path of [inner, outer]) {
      const toScreen = path.getScreenCTM()!
      for (let at = 0; at < path.getTotalLength(); at += 2) {
        const { x, y } = path.getPointAtLength(at).matrixTransform(toScreen)
        const [left, top] = [x - from.left, y - from.top]
        for (const one of words)
          if (left > one.left && left < one.right && top > one.top && top < one.bottom)
            crossed.add(one.what)
      }
    }
    return { crossed: [...crossed], inner: inner.getTotalLength() }
  }, names)

const groups = (page: Page) => page.locator('[data-test-id^="orbit-cluster-"]')
const open = (page: Page) => page.getByTestId('orbit-core-label')

async function toWheel(page: Page) {
  await gotoServerless(page, 'bills', 'bills-header')
  await page.getByTestId('orbit-wheel').scrollIntoViewIfNeeded()
  await atRest(page)
}

for (const size of [
  { width: 320, height: 700 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
]) {
  test.describe(`the wheel of bills at ${size.width} px`, () => {
    test.use({ viewport: size, hasTouch: size.width < 1000, isMobile: size.width < 800 })

    test('keeps every circle and every name clear of the others, whichever is open', async ({
      page,
    }) => {
      await toWheel(page)
      const count = await groups(page).count()
      expect(count).toBeGreaterThan(2)
      // As it stands before anybody has touched it, and then with each of them open.
      for (let i = -1; i < count; i++) {
        if (i >= 0) await groups(page).nth(i).click()
        await atRest(page)
        const name = `${i < 0 ? 'untouched, ' : ''}${await open(page).textContent()}`
        const { all, width, height } = await drawn(page)
        for (const [at, one] of all.entries()) {
          expect(one.left, `${name}: ${one.what}, left`).toBeGreaterThanOrEqual(-1)
          expect(one.right, `${name}: ${one.what}, right`).toBeLessThanOrEqual(width + 1)
          expect(one.top, `${name}: ${one.what}, top`).toBeGreaterThanOrEqual(-1)
          expect(one.bottom, `${name}: ${one.what}, bottom`).toBeLessThanOrEqual(height + 1)
          for (const other of all.slice(at + 1))
            // A letter's box is a little taller than its line.
            expect(apart(one, other), `${name}: ${one.what} and ${other.what}`).toBeGreaterThan(-2)
        }
        const lines = await orbits(
          page,
          all.filter((one) => !one.round)
        )
        expect(lines.crossed, `${name}: names with an orbit through them`).toEqual([])
        expect(lines.inner, `${name}: the orbit is still seen`).toBeGreaterThan(120)
      }
    })
  })
}

test.describe('the wheel of bills under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  /** A finger from one point by a way, in steps, held a moment before it lets go. */
  async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', part: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd' ? [] : [{ x: from.x + dx * part, y: from.y + dy * part, id: 1 }],
      })
    await touch('touchStart', 0)
    for (let i = 1; i <= 12; i++) await touch('touchMove', i / 12)
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- a finger that stops before it lifts
    await page.waitForTimeout(150)
    await touch('touchMove', 1)
    await touch('touchEnd', 1)
    await cdp.detach()
  }

  /** The wheel's middle on the screen, and how far its circles stand from it. */
  const middle = (page: Page) =>
    page.getByTestId('orbit-wheel').evaluate((wheel) => {
      const box = wheel.getBoundingClientRect()
      const px = (name: string) => parseFloat(window.getComputedStyle(wheel).getPropertyValue(name))
      return { x: box.left + px('--cx'), y: box.top + px('--cy'), reach: px('--inner') }
    })
  const scrolled = (page: Page) =>
    page.evaluate(() => {
      const main = document.querySelector('main')
      return Math.round(window.scrollY + (main?.scrollTop ?? 0))
    })

  test.beforeEach(async ({ page }) => {
    await toWheel(page)
    await page.getByTestId('orbit-wheel').evaluate((wheel) => {
      wheel.scrollIntoView({ block: 'center' })
    })
    await atRest(page)
  })

  for (const [way, at, dx, dy] of [
    ['up', [0.95, 0.3], -20, -120],
    ['down', [-0.95, -0.3], 20, 120],
    ['to the left', [0.3, 0.95], -120, -20],
    ['to the right', [-0.3, -0.95], 120, 20],
  ] as const) {
    test(`turns with a swipe ${way}, and the page stays where it is`, async ({ page }) => {
      const [name, y] = [await open(page).textContent(), await scrolled(page)]
      const wheel = await middle(page)
      const from = { x: wheel.x + at[0] * wheel.reach, y: wheel.y + at[1] * wheel.reach }
      await swipe(page, from, dx, dy)
      await atRest(page)
      await expect(open(page)).not.toHaveText(name!)
      expect(await scrolled(page)).toBe(y)
      // The one it came to rest on is the one the list shows.
      await expect(groups(page).and(page.locator('[aria-expanded="true"]'))).toHaveCount(1)
    })
  }

  test('lets the page scroll from its bills and from beside it', async ({ page }) => {
    const wheel = await middle(page)
    const y = await scrolled(page)
    await swipe(page, { x: wheel.x, y: wheel.y + 170 }, 0, -140)
    await expect.poll(() => scrolled(page)).toBeGreaterThan(y + 60)
  })
})

test('a colour picked on the wheel is on its category everywhere', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await toWheel(page)
  await page.getByTestId('orbit-paint').click()
  await page.getByTestId('orbit-palette').getByRole('button', { name: 'Violet' }).click()
  await expect(
    page.locator('[data-test-id^="orbit-cluster-"][aria-expanded="true"]')
  ).toHaveAttribute('data-own', '')
  await page.keyboard.press('Escape')
  const category = (await open(page).textContent())!
  await page.reload()
  await expect(page.getByTestId('orbit-wheel')).toBeVisible()
  await expect(
    page.locator('[data-test-id^="orbit-cluster-"][data-own]').filter({ hasText: category })
  ).toHaveCount(1)
})
