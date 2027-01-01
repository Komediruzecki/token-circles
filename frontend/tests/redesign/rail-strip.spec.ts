import { expect, test } from '@playwright/test'
import { atRest } from '../test-helpers'
import { openGate, PORTRAIT_INSETS, railBox, shell, toggle } from './rail-phone-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * A phone's top strip: the `Toggle sidebar` button sits in a band of its own,
 * 44 px under the top safe area, on the page's ground with a hairline under it, so the page scrolls
 * under the band and never under the toggle. Beside the toggle the band names the page once the
 * page's own title has gone under it. Phones held upright, touch, notched and not.
 */

const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]

const strip = (page: Page) => page.locator('[data-test-id="app-shell"] > [class*="_strip_"]')
const stripName = (page: Page) => strip(page).locator('[class*="_strip-name_"]')
const box = async (target: Locator) => (await target.boundingBox())!
const title = (page: Page) => page.locator('main h1').filter({ visible: true })

/**
 * Transactions as the page receives them, repeated so the compact redesigned ledger runs past
 * 1.5 viewports on a tall phone when the scroll-sweep tests exercise the top strip. Served to
 * this page only: the database is not touched.
 */
async function moreTransactions(page: Page) {
  await page.route(
    (url) => url.pathname === '/api/transactions',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      try {
        const response = await route.fetch()
        const payload = (await response.json()) as
          { id: number; description?: string }[] | { rows?: { id: number; description?: string }[] }
        const list = Array.isArray(payload) ? payload : (payload.rows ?? [])
        // On the first of a month the list is short: as many copies as a long page takes on any day.
        const times = Math.max(3, Math.ceil(40 / Math.max(1, list.length)))
        const copies = Array.from({ length: times }, (_, i) => i + 1).flatMap((n) =>
          list.map((tx) => ({
            ...tx,
            id: tx.id + n * 100000,
            description: `${tx.description ?? 'Entry'} ${n + 1}`,
          }))
        )
        const merged = [...list, ...copies]
        await route.fulfill({
          response,
          json: Array.isArray(payload) ? merged : { ...payload, rows: merged },
        })
      } catch {
        // Test tore down while a background refetch was still in flight.
      }
    }
  )
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

/** Scrolls the window to `y` and waits for the frame after, where the strip has read it. */
async function scrollTo(page: Page, y: number) {
  await page.evaluate(async (to) => {
    window.scrollTo({ top: to, behavior: 'instant' })
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }, y)
}

for (const viewport of PHONES) {
  test.describe(`the top strip on a ${viewport.width} x ${viewport.height} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    for (const insets of [PORTRAIT_INSETS, {}]) {
      const top = insets.top ?? 0
      test(`is 44 px under a ${top} px top inset, on the page's ground, with the toggle in it`, async ({
        page,
      }) => {
        await openGate(page, { insets })
        await expect(shell(page)).toHaveAttribute('data-rail', 'drawer')
        expect(await box(strip(page))).toEqual({
          x: 0,
          y: 0,
          width: viewport.width,
          height: 44 + top,
        })
        const look = await strip(page).evaluate((el) => {
          const css = window.getComputedStyle(el)
          const probe = document.createElement('div')
          probe.style.background = 'var(--bg)'
          document.body.append(probe)
          const ground = window.getComputedStyle(probe).backgroundColor
          probe.remove()
          return {
            background: css.backgroundColor,
            ground,
            hairline: `${css.borderBottomWidth} ${css.borderBottomStyle}`,
          }
        })
        expect(look.background).toBe(look.ground)
        expect(look.hairline).toBe('1px solid')
        // The toggle: a 44 px square in the band, centred on the drawer's token line, 31 px in.
        expect(await box(toggle(page))).toEqual({ x: 9, y: top, width: 44, height: 44 })
        const hit = await toggle(page).evaluate((el) => {
          const r = el.getBoundingClientRect()
          const on = (x: number, y: number) => el.contains(document.elementFromPoint(x, y))
          return {
            inside: on(r.left + 1, r.top + 1) && on(r.right - 1, r.bottom - 1),
            under: on(r.left + r.width / 2, r.bottom + 1),
          }
        })
        expect(hit).toEqual({ inside: true, under: false })
      })
    }

    test('starts the page 12 px under the strip, and lets nothing scroll between it and the toggle', async ({
      page,
    }) => {
      await moreTransactions(page)
      await openGate(page, { insets: PORTRAIT_INSETS, hash: 'transactions' })
      await expect(title(page)).toBeVisible({ timeout: 30000 })
      await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 30000 })
      const edge = 44 + 47
      const padding = await page
        .locator('main')
        .evaluate((el) => window.getComputedStyle(el).paddingTop)
      expect(padding).toBe(`${edge + 12}px`)
      // A sweep down the page: under the toggle's middle and corners lies the strip, then the page.
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      expect(height).toBeGreaterThan(viewport.height * 1.5)
      const covered: string[] = []
      for (let y = 0; y < height - viewport.height; y += 37) {
        await scrollTo(page, y)
        const under = await toggle(page).evaluate((el) => {
          const r = el.getBoundingClientRect()
          const points = [
            [r.left + r.width / 2, r.top + r.height / 2],
            [r.left + 1, r.top + 1],
            [r.right - 1, r.bottom - 1],
          ]
          return points.map(([x, y]) => {
            const stack = document.elementsFromPoint(x, y).filter((hit) => !el.contains(hit))
            return stack.at(0)?.getAttribute('class') ?? ''
          })
        })
        for (const hit of under) if (!hit.includes('_strip_')) covered.push(`${y}: ${hit}`)
      }
      expect(covered).toEqual([])
    })

    test(`names the page once its title has gone under the strip, and only then${viewport.width === 390 ? ' @smoke' : ''}`, async ({
      page,
    }) => {
      await moreTransactions(page)
      await openGate(page, { insets: PORTRAIT_INSETS, hash: 'transactions' })
      await expect(title(page)).toBeVisible({ timeout: 30000 })
      await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 30000 })
      await expect(stripName(page)).toHaveText('Transactions')
      await expect(stripName(page)).not.toHaveAttribute('data-shown')
      await expect(stripName(page)).toHaveCSS('opacity', '0')
      // Half the title under the strip: not yet.
      const edge = 44 + 47
      const at = await box(title(page))
      await scrollTo(page, Math.round(at.y + at.height / 2 - edge))
      await expect(stripName(page)).not.toHaveAttribute('data-shown')
      // All of it: the name.
      await scrollTo(page, Math.ceil(at.y + at.height - edge) + 1)
      await expect(stripName(page)).toHaveAttribute('data-shown', '')
      await expect(stripName(page)).toHaveCSS('opacity', '1')
      // Back up: gone again.
      await scrollTo(page, 0)
      await expect(stripName(page)).not.toHaveAttribute('data-shown')
    })

    test('gives the page name the room up to the icons, and never runs under them', async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS, hash: 'emergency' })
      await expect(title(page)).toBeVisible({ timeout: 30000 })
      const icons = strip(page).getByRole('button')
      const firstIcon = async () =>
        Math.min(
          ...(await Promise.all((await icons.all()).map((icon) => box(icon)))).map(({ x }) => x)
        )
      // Longer than any page's name, so it is cut wherever the icons begin.
      await stripName(page).evaluate((el) => {
        el.textContent = 'A page with a very long name of its own, longer than any phone is wide'
      })
      const name = await box(stripName(page))
      const end = name.x + name.width
      expect(end).toBeLessThanOrEqual(await firstIcon())
      expect(end).toBeGreaterThan((await firstIcon()) - 6)
    })

    test('names a page with no title of its own all the time: one that failed to load', async ({
      page,
    }) => {
      // Throw inside the loaded page component rather than aborting its module request: an aborted
      // dynamic import is a stale-chunk error that escalates to bootRecovery / the root update
      // screen, whereas a render failure inside the page stays in the per-page PageFailure view.
      await page.route(/\/src\/features\/Tags\.tsx/, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: 'export default function BrokenTags() { throw new Error("Simulated page failure"); }',
        })
      )
      await openGate(page, { insets: PORTRAIT_INSETS })
      await page.evaluate(() => {
        window.location.hash = 'tags'
      })
      // What App shows for a page that did not load (PageFailure). Its heading says so, in sight
      // under the strip, and is not the page's own title: the strip names the page all the time.
      const said = page
        .getByTestId('page-failure')
        .getByRole('heading', { name: "This page didn't load" })
      await expect(said).toBeVisible({ timeout: 30000 })
      const band = await box(strip(page))
      expect((await box(said)).y).toBeGreaterThanOrEqual(band.y + band.height)
      await expect(title(page)).toHaveCount(0)
      await expect(stripName(page)).toHaveText('Tags')
      await expect(stripName(page)).toHaveAttribute('data-shown', '')
    })

    test('names the next page by its own title, not the last one', async ({ page }) => {
      await moreTransactions(page)
      await openGate(page, { insets: PORTRAIT_INSETS, hash: 'transactions' })
      await expect(title(page)).toBeVisible({ timeout: 30000 })
      await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 30000 })
      await scrollTo(page, 400)
      await expect(stripName(page)).toHaveAttribute('data-shown', '')
      await page.evaluate(() => {
        window.location.hash = 'categories'
      })
      await expect(title(page)).toHaveText(/Categories/, { timeout: 30000 })
      await scrollTo(page, 0)
      await expect(stripName(page)).toHaveText('Categories')
      await expect(stripName(page)).not.toHaveAttribute('data-shown')
    })
  })
}

/** Raises a toast through the app's own store, as anything that saves does. */
async function raiseToast(page: Page, message: string) {
  await page.evaluate(async (text) => {
    const path = '/src/core/toastStore.ts'
    const store = (await import(/* @vite-ignore */ path)) as {
      addToast: (message: string, type?: string) => void
    }
    store.addToast(text, 'success')
  }, message)
  const toast = page.getByRole('region', { name: 'Notifications' }).getByText(message)
  await expect(toast).toBeVisible()
  // Read where it rests, not where it slides in from.
  await toast.evaluate(async (el) => {
    const host = el.closest('[role="region"]') ?? el
    await Promise.all(host.getAnimations({ subtree: true }).map((a) => a.finished))
  })
  return toast
}

test.describe('the top strip and what pins or lands under it', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const edge = 44 + 47

  test('stops whatever is scrolled into view under the strip, not behind it', async ({ page }) => {
    await openGate(page, { insets: PORTRAIT_INSETS, hash: 'settings' })
    await expect(title(page)).toBeVisible({ timeout: 30000 })
    expect(
      await page.evaluate(() => window.getComputedStyle(document.documentElement).scrollPaddingTop)
    ).toBe(`${edge}px`)
    // The page rises into its place as it opens.
    await atRest(page)
    const last = page.locator('main h2').filter({ visible: true }).last()
    await last.evaluate((el) => {
      el.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    // The page scrolls by whole pixels, so a heading at a fraction of one stops up to one short.
    expect((await box(last)).y).toBeGreaterThan(edge - 1)
  })

  test('pins the period bar 8 px under the strip', async ({ page }) => {
    await openGate(page, {
      insets: PORTRAIT_INSETS,
      hash: 'budgets',
      store: { 'finance-sticky-period-bar': 'true' },
    })
    const bar = page.getByTestId('budgets-page').getByTestId('period-bar')
    await expect(bar).toBeVisible({ timeout: 30000 })
    const rest = await box(bar)
    await scrollTo(page, rest.y + 400)
    await expect.poll(async () => (await box(bar)).y).toBe(edge + 8)
  })

  test('lands a toast at the bottom at rest, under the strip while a dialog is open, and under an open drawer', async ({
    page,
  }) => {
    await openGate(page, { insets: PORTRAIT_INSETS, hash: 'transactions' })
    await expect(title(page)).toBeVisible({ timeout: 30000 })
    const fab = page.getByTestId('orbit-add-btn')
    await expect(fab).toBeVisible({ timeout: 20000 })

    // At rest: at the bottom, above the quick add button.
    let toast = await raiseToast(page, 'Saved at rest')
    const low = await box(toast)
    expect(low.y + low.height).toBeLessThanOrEqual((await box(fab)).y)

    // A dialog open: across the top, under the strip and clear of the toggle.
    await fab.tap()
    await expect(page.getByRole('dialog', { name: 'Add transaction' })).toBeVisible()
    toast = await raiseToast(page, 'Saved over a dialog')
    const high = await box(toast)
    expect(high.y).toBeGreaterThanOrEqual(edge)
    await page
      .getByRole('dialog', { name: 'Add transaction' })
      .getByRole('button', { name: 'Close' })
      .tap()
    await expect.poll(() => page.locator('[aria-modal="true"]').count()).toBe(0)

    // The drawer open: under it and under its scrim, so no toast lies over a row or the toggle.
    await toggle(page).tap()
    await expect.poll(async () => (await box(railBox(page))).x).toBe(0)
    toast = await raiseToast(page, 'Saved under the drawer')
    const under = await toast.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const y = r.top + r.height / 2
      return [r.left + 20, r.right - 20].map((x) => el.contains(document.elementFromPoint(x, y)))
    })
    expect(under).toEqual([false, false])
  })
})

test.describe('the top strip, in motion', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("fades the name with the rail's short duration", async ({ page }) => {
    await openGate(page, { hash: 'transactions' })
    await expect(stripName(page)).toHaveCSS('transition-duration', '0.12s')
    await expect(stripName(page)).toHaveCSS('transition-property', 'opacity')
  })

  test('swaps the name with no fade under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openGate(page, { hash: 'transactions' })
    await expect(stripName(page)).toHaveCSS('transition-duration', '0s')
  })

  test('lies under the open drawer, which takes its line: the wordmark where the name is', async ({
    page,
  }) => {
    await moreTransactions(page)
    await openGate(page, { insets: PORTRAIT_INSETS, hash: 'transactions' })
    await expect(title(page)).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 30000 })
    await scrollTo(page, 400)
    await expect(stripName(page)).toHaveAttribute('data-shown', '')
    await toggle(page).tap()
    await expect.poll(async () => (await box(railBox(page))).x).toBe(0)
    const name = await box(stripName(page))
    const mark = await box(railBox(page).locator('[class*="_wordmark_"]'))
    expect(mark.x).toBe(name.x)
    expect(Math.abs(mark.y + mark.height / 2 - (name.y + name.height / 2))).toBeLessThanOrEqual(1)
    // The toggle stays put on the drawer's head, in the drawer's ink.
    expect(await box(toggle(page))).toEqual({ x: 9, y: 47, width: 44, height: 44 })
    const ink = await toggle(page).evaluate((el) => {
      const probe = document.createElement('div')
      probe.style.color = 'var(--sidebar-text)'
      document.body.append(probe)
      const want = window.getComputedStyle(probe).color
      probe.remove()
      return { have: window.getComputedStyle(el).color, want }
    })
    expect(ink.have).toBe(ink.want)
  })
})
