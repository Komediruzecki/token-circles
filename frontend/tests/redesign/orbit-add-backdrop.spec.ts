import { expect, test } from '@playwright/test'
import {
  askForLessTransparency,
  buttonCentre,
  dimming,
  fanBox,
  inBlankPage,
  inkContrast,
  meanLuminance,
  NO_PAGE_GLYPHS,
  ONLY_THE_BACKDROP,
  ONLY_THE_SOFT_FOCUS_ON_SQUARES,
  openFan,
  pixelDifference,
  softFocusStrength,
  steadyShot,
  textBoxesIn,
} from './orbit-add-backdrop-helpers'
import { colourOf, openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * What sits behind the open add fan (components/OrbitAdd: .scrim and .soft-focus), measured on the
 * pixels the browser draws, with the redesign gate open. Signed in as the fixture account, whose
 * seed puts bills, accounts, holdings and categories next to the fan.
 *
 * - The page is dimmed evenly, as drawn: the rail's navy at 0.6 in the light theme and 0.7 in the
 *   dark, the fan's area included. On a blank white page the dimming is read all over the screen.
 * - With soft focus the page is also out of focus round the fan. The fan's box is every disc and
 *   pill and the button, 8 px round them; on a phone it runs on to the right edge, the full width
 *   the pills reach. Each page text box that meets it is drawn twice, as it is and with its glyphs
 *   left out, and the strongest pixel the glyphs change gives the contrast the text reads at: no
 *   more than 1.3:1. Within a blur's reach of the screen's edges the blur has less page to take in
 *   (the screen ends there), and the text it leaves is held to a looser limit.
 * - The soft focus adds no darkness of its own: the page near the fan is as light with it as with
 *   the dimming alone, and far from the fan the two are the same.
 * - On a page of fine squares the soft focus shows how strong it is: at its strongest over the box,
 *   easing back into focus away from the fan, never rising, with no step or kink anywhere, and
 *   nothing at all in the screen's far corner.
 * - With less transparency asked for, it is the dimming alone.
 */

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const
const THEMES = ['light', 'dark'] as const
/**
 * Bills has three chips, the others two. The seed puts text beside the fan on each, and on Bills
 * `moreBills` lengthens the list so it does on a desktop too.
 */
const PAGES = [
  { route: 'bills', ready: 'bills-header' },
  { route: 'accounts', ready: 'accounts-header' },
  { route: 'portfolio', ready: 'portfolio-header' },
  { route: 'categories', ready: 'categories-header' },
] as const

/** How dimmed the page behind the fan is, as drawn. */
const DIMMING = { light: 0.6, dark: 0.7 } as const
/** The most a page text may read at over the fan's box. */
const MOST_TEXT_CONTRAST = 1.3
/** Within this many CSS px of the screen's edges a blur runs out of page to take in. */
const EDGE = 24
/** The most a page text may read at there. */
const MOST_TEXT_CONTRAST_AT_EDGE = 1.8
/** How much darker, in CIE lightness L*, the page near the fan may be with soft focus. */
const MOST_DARKENING = 1

/** What a test measured, kept with its result (the JSON reporter carries it). */
async function attach(measured: unknown) {
  await test.info().attach('measured', {
    body: JSON.stringify(measured),
    contentType: 'application/json',
  })
}

/**
 * Bills as the page receives them, each four times over (new ids and names), so the list runs on
 * under the fan. The seed's own two bills end above it on a desktop, and a test must not depend on
 * bills an earlier run left behind. Served to this page only: the database is not touched.
 */
async function moreBills(page: Page) {
  await page.route(
    (url) => url.pathname === '/api/bills',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      try {
        const response = await route.fetch()
        if (!response.ok()) {
          await route.fulfill({ response })
          return
        }
        const bills = (await response.json()) as { id: number; name: string }[]
        const copies = [1, 2, 3].flatMap((n) =>
          bills.map((bill) => ({
            ...bill,
            id: bill.id + n * 100000,
            name: `${bill.name} ${n + 1}`,
          }))
        )
        await route.fulfill({ response, json: [...bills, ...copies] })
      } catch {
        // Test tore down while a background refetch was still in flight.
      }
    }
  )
}

/**
 * Accounts as the page receives them, repeated so the compact redesigned accounts directory runs
 * behind the bottom-right fan on desktop. Served to this page only: the database is not touched.
 */
async function moreAccounts(page: Page) {
  await page.route(
    (url) => url.pathname === '/api/accounts',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      try {
        const response = await route.fetch()
        if (!response.ok()) {
          await route.fulfill({ response })
          return
        }
        const accounts = (await response.json()) as { id: number; name: string }[]
        const copies = [1, 2, 3, 4].flatMap((n) =>
          accounts.map((acc) => ({
            ...acc,
            id: acc.id + n * 100000,
            name: `${acc.name} ${n + 1}`,
          }))
        )
        await route.fulfill({ response, json: [...accounts, ...copies] })
      } catch {
        // Test tore down while a background refetch was still in flight.
      }
    }
  )
}

/**
 * Holdings as the page receives them, repeated so the compact redesigned holdings and allocation
 * cards extend behind the bottom-right fan on desktop. Served to this page only: the database is
 * not touched.
 */
async function moreHoldings(page: Page) {
  await page.route(
    (url) => url.pathname === '/api/portfolio/holdings',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      try {
        const response = await route.fetch()
        if (!response.ok()) {
          await route.fulfill({ response })
          return
        }
        const raw = (await response.json()) as {
          id: number
          ticker: string
          shares: number
          purchase_price: number
          purchase_date: string
          notes?: string | null
          profile_id?: number
        }[]
        const base =
          raw.length > 0
            ? raw
            : [
                {
                  id: 8001,
                  ticker: 'VWCE',
                  shares: 42,
                  purchase_price: 108.4,
                  purchase_date: '2025-03-10',
                  notes: 'Global All-World UCITS ETF',
                  profile_id: 1,
                },
                {
                  id: 8002,
                  ticker: 'MSFT',
                  shares: 12,
                  purchase_price: 380.0,
                  purchase_date: '2025-05-14',
                  notes: 'Microsoft Corporation',
                  profile_id: 1,
                },
                {
                  id: 8003,
                  ticker: 'SGLD',
                  shares: 18,
                  purchase_price: 195.5,
                  purchase_date: '2025-07-02',
                  notes: 'Physical Gold ETC',
                  profile_id: 1,
                },
              ]
        const copies = [1, 2, 3, 4].flatMap((n) =>
          base.map((holding) => ({
            ...holding,
            id: holding.id + n * 100000,
            ticker: `${holding.ticker}${n + 1}`,
          }))
        )
        await route.fulfill({ response, json: [...base, ...copies] })
      } catch {
        // Test tore down while a background refetch was still in flight.
      }
    }
  )
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

async function shotWithAndWithoutGlyphs(page: Page) {
  const shown = await steadyShot(page)
  const style = await page.addStyleTag({ content: NO_PAGE_GLYPHS })
  const bare = await steadyShot(page)
  await style.evaluate((el) => el.parentNode?.removeChild(el))
  return [shown, bare]
}

for (const { name, viewport } of SIZES) {
  for (const theme of THEMES) {
    test.describe(`behind the open fan on a ${name}, ${theme} theme`, () => {
      test.use({ viewport, deviceScaleFactor: 2 })

      for (const { route, ready } of PAGES) {
        test(`no text on ${route} reads behind the fan, and the soft focus adds no darkness`, async ({
          page,
          context,
        }) => {
          await openGate(page, { theme })
          if (route === 'bills') await moreBills(page)
          if (route === 'accounts') await moreAccounts(page)
          if (route === 'portfolio') await moreHoldings(page)
          await waitForApp(page, route, ready)
          await page.waitForLoadState('networkidle')
          await openFan(page)
          const box = await fanBox(page)
          const boxes = await textBoxesIn(page, box)
          expect(boxes.length, 'the seed puts page text behind the fan').toBeGreaterThan(0)

          const read = await inBlankPage(
            context,
            await shotWithAndWithoutGlyphs(page),
            inkContrast,
            {
              boxes,
              scale: 2,
              edge: EDGE,
            }
          )
          expect(
            read.reduce((n, box) => n + box.inked, 0),
            'the glyphs change some pixels'
          ).toBeGreaterThan(0)
          for (const { text, inside, atEdge } of read) {
            expect.soft(inside, `"${text}" behind the fan`).toBeLessThanOrEqual(MOST_TEXT_CONTRAST)
            expect
              .soft(atEdge, `"${text}" behind the fan, at the screen's edge`)
              .toBeLessThanOrEqual(MOST_TEXT_CONTRAST_AT_EDGE)
          }

          // The same screen with the dimming alone, as with less transparency asked for.
          const withSoftFocus = await steadyShot(page)
          await askForLessTransparency(page)
          const dimmedOnly = await steadyShot(page)
          const regions = {
            near: box,
            far: {
              left: 0,
              top: 0,
              right: Math.round(viewport.width / 4),
              bottom: Math.round(viewport.height / 4),
            },
          }
          const [soft, alone] = await inBlankPage(
            context,
            [withSoftFocus, dimmedOnly],
            meanLuminance,
            { regions, scale: 2 }
          )
          await attach({ box, read, lightness: { soft, alone } })
          expect(soft.far.lightness).toBeCloseTo(alone.far.lightness, 1)
          expect(alone.near.lightness - soft.near.lightness).toBeLessThanOrEqual(MOST_DARKENING)
          expect(withSoftFocus.equals(dimmedOnly), 'less transparency changes the screen').toBe(
            false
          )
        })
      }

      test('the page is dimmed evenly, the fan included, with soft focus and without', async ({
        page,
        context,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills', 'bills-header')
        await openFan(page)
        const box = await fanBox(page)
        // The rail's navy, the dimming's colour, as this theme has it.
        const token = await page
          .getByTestId('orbit-add-scrim')
          .evaluate((scrim) =>
            window.getComputedStyle(scrim).getPropertyValue('--sidebar-bg').trim()
          )
        const navy = (await colourOf(page, token)).slice(0, 3)
        await page.addStyleTag({ content: ONLY_THE_BACKDROP })
        for (const backdrop of ['soft focus', 'the dimming alone']) {
          if (backdrop === 'the dimming alone') await askForLessTransparency(page)
          const density = await inBlankPage(context, [await steadyShot(page)], dimming, {
            box,
            navy,
            scale: 2,
          })
          await attach({ backdrop, density })
          const least = DIMMING[theme] - 0.01
          const most = DIMMING[theme] + 0.01
          expect.soft(density.least, `${backdrop}: least`).toBeGreaterThan(least)
          expect.soft(density.most, `${backdrop}: most`).toBeLessThan(most)
          expect
            .soft(density.overBox.least, `${backdrop}: least over the fan`)
            .toBeGreaterThan(least)
          expect.soft(density.overBox.most, `${backdrop}: most over the fan`).toBeLessThan(most)
        }
      })

      test('the soft focus eases back into focus away from the fan, with no edge', async ({
        page,
        context,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills', 'bills-header')
        await openFan(page)
        const box = await fanBox(page)
        const centre = await buttonCentre(page)
        await page.addStyleTag({ content: ONLY_THE_SOFT_FOCUS_ON_SQUARES })
        const strength = await inBlankPage(context, [await steadyShot(page)], softFocusStrength, {
          centre,
          box,
          scale: 2,
          edge: EDGE,
        })
        await attach({ box, centre, strength })
        expect(strength.overBox, 'at its strongest over the fan').toBeGreaterThan(0.95)
        expect(strength.far, "nothing in the screen's far corner").toBeLessThan(0.02)
        for (const [ray, { bend, rise }] of Object.entries(strength.rays)) {
          expect.soft(rise, `${ray}: never stronger further from the fan`).toBeLessThan(0.02)
          expect.soft(bend, `${ray}: no step or kink`).toBeLessThan(0.1)
        }

        await askForLessTransparency(page)
        const without = await inBlankPage(context, [await steadyShot(page)], softFocusStrength, {
          centre,
          box,
          scale: 2,
          edge: EDGE,
        })
        await attach({ lessTransparency: without })
        expect(without.overBox, 'less transparency: the dimming alone').toBeLessThan(0.05)
      })

      test('shutting, the page comes back into focus as everything fades, with no jump', async ({
        page,
        context,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills', 'bills-header')
        await openFan(page)
        const box = await fanBox(page)
        const centre = await buttonCentre(page)
        await page.addStyleTag({ content: ONLY_THE_SOFT_FOCUS_ON_SQUARES })
        // Half way through shutting, held there: the fan as it is drawn while it fades, without
        // the timer that takes it away at the end.
        await page.getByTestId('orbit-add-fan').evaluate((fan) => {
          fan.setAttribute('data-state', 'closing')
          for (const animation of fan.getAnimations({ subtree: true })) {
            const duration = Number(animation.effect?.getComputedTiming().duration ?? 0)
            animation.pause()
            animation.currentTime = duration / 2
          }
        })
        const shot = await page.screenshot({ animations: 'allow', caret: 'hide' })
        const strength = await inBlankPage(context, [shot], softFocusStrength, {
          centre,
          box,
          scale: 2,
          edge: EDGE,
        })
        await attach({ halfWay: strength })
        expect(strength.overBox, 'still out of focus half way').toBeGreaterThan(0.2)
        expect(strength.overBox, 'and on its way back').toBeLessThan(0.9)
      })

      test('shutting, the button stays above the fading backdrop and looks as it does at rest', async ({
        page,
        context,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills', 'bills-header')
        // The button turns from the close back to its resting look in one step, so whatever
        // differs from rest below is what is drawn over it.
        await page.addStyleTag({
          content: `[data-test-id="orbit-add-btn"], [data-test-id="orbit-add-btn"] * {
            transition: none !important; }`,
        })
        const button = orbitAdd(page)
        await button.focus()
        // Inside the button's edge: its own opaque disc and plus, with no page behind.
        const inner = await button.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const inset = r.width * 0.15
          return {
            left: r.left + inset,
            top: r.top + inset,
            right: r.right - inset,
            bottom: r.bottom - inset,
          }
        })
        const rest = await steadyShot(page)
        await openFan(page)
        // Shut from the button and held half way: the fades paused there, and the timers the
        // press starts (the one that ends the fade among them) held back until the shot is taken.
        await button.evaluate((el) => {
          const held: (() => void)[] = []
          const realTimeout = window.setTimeout.bind(window)
          window.setTimeout = ((fn: () => void) => {
            held.push(fn)
            return 0
          }) as unknown as typeof window.setTimeout
          try {
            ;(el as HTMLButtonElement).click()
          } finally {
            window.setTimeout = realTimeout
          }
          const fan = document.querySelector('[data-test-id="orbit-add-fan"]')
          for (const animation of fan?.getAnimations({ subtree: true }) ?? []) {
            const duration = Number(animation.effect?.getComputedTiming().duration ?? 0)
            animation.pause()
            animation.currentTime = duration / 2
          }
          Object.assign(window, {
            endHeldShut: () => {
              held.forEach((fn) => {
                fn()
              })
            },
          })
        })
        await expect(page.getByTestId('orbit-add-fan')).toHaveAttribute('data-state', 'closing')
        const halfShut = await page.screenshot({ animations: 'allow', caret: 'hide' })
        const difference = await inBlankPage(context, [rest, halfShut], pixelDifference, {
          box: inner,
          scale: 2,
        })
        await attach({ inner, difference })
        await page.evaluate(() => {
          ;(window as unknown as { endHeldShut: () => void }).endHeldShut()
        })
        await expect(page.getByTestId('orbit-add-fan')).toHaveAttribute('data-state', 'closed')
        expect(
          difference.most,
          'the button half way through shutting, against rest'
        ).toBeLessThanOrEqual(2)
      })
    })
  }
}
