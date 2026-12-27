/**
 * Two things the shared materials (src/styles) promise on every page.
 *
 * - A row held at the top of the screen has a solid ground, since others scroll under it. In its place
 *   in the list it stands on the page itself: with a ground there it showed as a box, because the
 *   page's light changes down the screen (redesignShell/flowMarks.ts).
 * - A menu has one arrow. The browser's own is drawn by styles/controls.css, and a page that draws an
 *   arrow itself puts that one out: some menus had both.
 */
import { expect, test } from '@playwright/test'
import { openPage } from './fingertips'
import { atRest, gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

/** The colour painted at each of these places on the screen. */
async function colours(page: Page, places: [x: number, y: number][]) {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64')
  return page.evaluate(
    async ({ png, places }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${png}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return places.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data].join(' '))
    },
    { png, places }
  )
}

test('a day in the list has a ground of its own only while it is held at the top', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  // Mid-month so "this month" on the example household has enough day groups to scroll past the
  // viewport (on the 1st of a month only one day exists, so nothing can pin at the top).
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'))
  await gotoServerless(page, 'transactions', 'transactions-header')
  await atRest(page)
  const days = () =>
    page.getByTestId('transactions-day-group').evaluateAll((rows) => {
      const strip = document.querySelector('[data-rail-strip]')!.getBoundingClientRect().bottom
      return rows
        .map((row) => {
          const top = row.getBoundingClientRect().top
          return {
            held: top <= strip + 1,
            solid: window.getComputedStyle(row).borderImageSource !== 'none',
            inSight: top < window.innerHeight,
          }
        })
        .filter((row) => row.inSight)
    })
  // At the top of the page none is held.
  await expect.poll(async () => (await days()).length).toBeGreaterThan(0)
  await expect.poll(async () => (await days()).some((d) => d.held || d.solid)).toBe(false)

  // One that waits below the screen comes to the top in one go, as on the way back to a scrolled list.
  await page.getByTestId('transactions-day-group').evaluateAll((rows) => {
    const row = rows.find((r) => r.getBoundingClientRect().top > window.innerHeight) ?? rows[3]
    window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY - 20)
  })
  await expect.poll(async () => (await days()).filter((d) => d.held).length).toBeGreaterThan(0)
  await expect.poll(async () => (await days()).filter((d) => d.held && !d.solid)).toEqual([])
  await atRest(page)
  // It goes on where the top strip ends, in the strip's own ground, out to both edges of the screen.
  const strip = (await page.locator('[data-rail-strip]').boundingBox())!
  const under = strip.y + strip.height + 14
  const [here, left, right] = await colours(page, [
    [1, strip.y + 4],
    [1, under],
    [388, under],
  ])
  expect(left).toBe(here)
  expect(right).toBe(here)
  // Further down the list the days still stand on the page.
  await expect.poll(async () => (await days()).some((d) => !d.held && !d.solid)).toBe(true)
})

const PAGES = [
  'dashboard',
  'transactions',
  'budgets',
  'analytics',
  'loans',
  'housing',
  'carCosts',
  'grossNet',
  'settings',
]

test('every menu has one arrow', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await gotoServerless(page, 'dashboard', 'dashboard-header')
  let menus = 0
  for (const hash of PAGES) {
    await openPage(page, hash)
    await atRest(page)
    const arrows = await page.locator('main select').evaluateAll((all) =>
      all
        .filter((el) => el.checkVisibility() && el.getBoundingClientRect().width > 0)
        .map((el) => {
          const box = el.getBoundingClientRect()
          // What a page draws over the menu's right end: an icon beside it, inside its box.
          const drawn = [...(el.parentElement?.querySelectorAll('svg') ?? [])].filter((icon) => {
            const at = icon.getBoundingClientRect()
            return at.width > 0 && at.left > box.right - 44 && at.right <= box.right + 1
          })
          const own = window.getComputedStyle(el).backgroundImage.includes('url(') ? 1 : 0
          return { what: el.getAttribute('aria-label') ?? el.id, arrows: own + drawn.length }
        })
    )
    menus += arrows.length
    expect(
      arrows.filter((menu) => menu.arrows !== 1),
      hash
    ).toEqual([])
  }
  expect(menus).toBeGreaterThan(5)
})
