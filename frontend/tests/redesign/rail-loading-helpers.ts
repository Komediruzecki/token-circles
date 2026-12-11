import type { Page } from '@playwright/test'

/**
 * Shared by rail-loading.spec.ts (the dev server) and rail-build.spec.ts (a real build): how the
 * Orbit rail arrives with the gate open.
 */

/** The rail's module: the dev server's source file, or a build's chunk. */
export const RAIL_MODULE = /\/(?:OrbitRail\/OrbitRail\.tsx(?:\?|$)|assets\/OrbitRail-[\w-]+\.js$)/

export const railBox = (page: Page) => page.locator('[data-test-id="app-shell"] > [data-layout]')
export const placeholder = (page: Page) => page.getByTestId('rail-placeholder')

export interface Frame {
  /** main's left edge, or null while there is no main to draw. */
  readonly main: number | null
  readonly rail: boolean
  readonly held: boolean
}

/**
 * From the first frame on: where main starts, and whether the rail or its placeholder is drawn.
 * Read in requestAnimationFrame, so once per frame, just before it paints.
 */
export async function recordFrames(page: Page) {
  await page.addInitScript(() => {
    const frames: Array<{ main: number | null; rail: boolean; held: boolean }> = []
    ;(window as unknown as { __railFrames: typeof frames }).__railFrames = frames
    const tick = () => {
      const main = document.querySelector('main')
      const box = main?.getBoundingClientRect()
      frames.push({
        main: box && box.width > 0 ? box.left : null,
        rail: document.querySelector('[data-test-id="app-shell"] > [data-layout]') !== null,
        held: document.querySelector('[data-test-id="rail-placeholder"]') !== null,
      })
      // Twenty seconds at 60 frames a second, then stop.
      if (frames.length < 1200) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

export const framesOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { __railFrames: Frame[] }).__railFrames)

/**
 * Thirty more frames, about half a second, once the page looks done: time for the page's own
 * content and the rail's moon to land, counted in frames the recorder has seen.
 */
export async function settled(page: Page) {
  const seen = (await framesOf(page)).length
  await page.waitForFunction(
    (n) => (window as unknown as { __railFrames: unknown[] }).__railFrames.length >= n,
    // The recorder stops at 1200 frames.
    Math.min(seen + 30, 1200)
  )
}

/** A route handler that holds every request it gets until `release()`. */
export function holdBack() {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const asked: string[] = []
  return {
    asked,
    release: () => {
      release()
    },
    wait: async (url: string) => {
      asked.push(url)
      await held
    },
  }
}

/** The rail's or the placeholder's ground: its background and its right border's colour. */
export const groundOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const style = window.getComputedStyle(el)
    return { background: style.backgroundColor, border: style.borderRightColor }
  })
