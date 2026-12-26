/**
 * The Dashboard stands still while its figures come in.
 *
 * Your next step is worked out from every entry, so it comes after the rest of the page. Until 23
 * December 2026 it pushed that page down by its own height, 291 px with the gap, about two seconds
 * after the first figures. Its place is held now, at the height it had last time
 * (components/guidance/DashboardNextStep.tsx). So is the Summary's, whose rows are higher on a
 * tablet held upright (features/dashboardRedesign/SummaryCard.tsx).
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

interface Frame {
  /** The card's place is held. */
  place: boolean
  /** The card stands. */
  card: boolean
  /**
   * Where the Summary under it starts, from the top of the page. Its place in the layout: a card
   * rises 12 px into that place as the page opens, which moves nothing beside it.
   */
  top: number
  /** How high the Summary is. */
  height: number
  /** The Summary has its figures. Net worth's row is drawn with real ones only, not with an error. */
  figures: boolean
}

/** Keep every frame from the Summary's first one until the card stands and the figures do. */
async function watchFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const frames: Frame[] = []
    Object.assign(window, { nextStepFrames: frames })
    const find = (id: string) => document.querySelector(`[data-test-id="${id}"]`)
    const placeOf = (el: HTMLElement) => {
      let top = 0
      for (let at: Element | null = el; at instanceof HTMLElement; at = at.offsetParent)
        top += at.offsetTop
      return top
    }
    const look = () => {
      const summary = find('dashboard-metrics') as HTMLElement | null
      const card = find('next-step-card') !== null
      const figures = find('dashboard-metric-networth') !== null
      if (summary) {
        frames.push({
          place: find('next-step-place') !== null,
          card,
          top: placeOf(summary),
          height: summary.offsetHeight,
          figures,
        })
      }
      if (!card || !figures) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
}

const framesOf = (page: Page): Promise<Frame[]> =>
  page.evaluate(() => (window as unknown as { nextStepFrames: Frame[] }).nextStepFrames)

/**
 * The card and the figures are worked out apart, and either may come first. A page left before it had
 * its figures has no height of them to remember.
 */
const bothStand = (page: Page) =>
  expect
    .poll(async () => (await framesOf(page)).at(-1), { timeout: 60_000 })
    .toMatchObject({ card: true, figures: true })

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`Your next step takes the place held for it at ${viewport.width} px`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(viewport)
    await watchFrames(page)

    // A first visit: the place is there from the first frame of the page under it.
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await bothStand(page)
    const first = await framesOf(page)
    expect(first.some((f) => f.place && !f.card)).toBe(true)
    expect(first.filter((f) => !f.place && !f.card)).toEqual([])

    // The next one: the place is as high as the card was, so nothing moves when it comes.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await bothStand(page)
    const tops = (await framesOf(page)).map((f) => f.top)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1)
  })
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 834, height: 1194 },
]) {
  test(`the Summary is as high while it loads as with its figures at ${viewport.width} px`, async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await watchFrames(page)
    const changes = async () => {
      const heights = (await framesOf(page)).map((f) => f.height)
      return Math.max(...heights) - Math.min(...heights)
    }

    // A first visit knows the rows and not yet whether net worth has a line of parts: 20 px.
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await bothStand(page)
    expect(await changes()).toBeLessThanOrEqual(21)

    // The next one knows that too.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await bothStand(page)
    expect(await changes()).toBeLessThanOrEqual(1)
    await context.close()
  })
}
