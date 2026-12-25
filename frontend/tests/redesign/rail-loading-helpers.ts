import type { Locator, Page } from '@playwright/test'

/**
 * Shared by rail-loading.spec.ts (the dev server) and rail-build.spec.ts (a real build): how the
 * Orbit rail arrives.
 */

/** The rail's module: the dev server's source file, or a build's chunk. */
export const RAIL_MODULE = /\/(?:OrbitRail\/OrbitRail\.tsx(?:\?|$)|assets\/OrbitRail-[\w-]+\.js$)/

export const railBox = (page: Page) => page.locator('[data-test-id="app-shell"] > [data-layout]')
export const placeholder = (page: Page) => page.getByTestId('rail-placeholder')
/** The rail's column when its chunk failed to load, and the control that reloads the page. */
export const failedColumn = (page: Page) => page.getByTestId('rail-failed')
export const reloadControl = (page: Page) =>
  failedColumn(page).getByRole('button', { name: 'Reload', exact: true })
/**
 * The app's root crash screen, whatever it says: offline, can't reach, update, didn't load or
 * a bug (ErrorBoundary.tsx crashWords). By its box, not its heading, so a new wording cannot make
 * a "no crash screen" check pass by not matching.
 */
export const crashScreen = (page: Page) => page.getByTestId('crash-modal')

/** Press Tab from the top of the page until `target` has focus; how many presses it took, or 0. */
export async function tabsTo(page: Page, target: Locator, most = 8): Promise<number> {
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
  for (let presses = 1; presses <= most; presses++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return presses
  }
  return 0
}

/**
 * Click `control` and wait for the page to load again: true when a new document replaced the one
 * the click was made on.
 */
export async function reloadsOnClick(page: Page, control: Locator): Promise<boolean> {
  await page.evaluate(() => {
    ;(window as unknown as { __beforeReload?: boolean }).__beforeReload = true
  })
  await Promise.all([page.waitForEvent('load', { timeout: 30000 }), control.click()])
  return page.evaluate(
    () => (window as unknown as { __beforeReload?: boolean }).__beforeReload === undefined
  )
}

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

/** The rail's ground as its tokens give it, in the form groundOf reads: what the rail wears. */
export const tokenGround = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.background = 'var(--rail-face) padding-box, var(--rail-edge) border-box'
    probe.style.borderRight = '1px solid transparent'
    document.body.append(probe)
    const style = window.getComputedStyle(probe)
    const ground = {
      face: style.backgroundImage,
      clip: style.backgroundClip,
      edge: style.borderRight,
    }
    probe.remove()
    return ground
  })

/** The rail's or the placeholder's ground: its face, and the lit edge at its right. */
export const groundOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const style = window.getComputedStyle(el)
    return { face: style.backgroundImage, clip: style.backgroundClip, edge: style.borderRight }
  })
