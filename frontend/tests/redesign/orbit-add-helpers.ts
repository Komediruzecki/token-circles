import { expect } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Page } from '@playwright/test'

/**
 * Shared by the add button's specs: clean rail state as the page loads, and the page's readiness.
 */

/**
 * Reset sidebar pinning for the first document of this page, and pick a theme. A reload keeps what
 * the page itself stored.
 */
export async function openGate(
  page: Page,
  options: { theme?: 'light' | 'dark' | 'dusk' | 'patina' } = {}
) {
  await page.addInitScript((theme) => {
    try {
      if (sessionStorage.getItem('orbit-add-spec') === '1') return
      sessionStorage.setItem('orbit-add-spec', '1')
      localStorage.removeItem('sidebarPinned')
      if (theme) localStorage.setItem('finance-theme', theme)
    } catch {
      /* a frame without storage */
    }
  }, options.theme ?? null)
}

/** The add button: "Add" on a page with adds of its own, "Add transaction" elsewhere. */
export const orbitAdd = (page: Page) => page.getByTestId('orbit-add-btn')

const READY: Record<string, string> = {
  bills: 'bills-header',
  accounts: 'accounts-header',
  transactions: 'page-transactions',
  dashboard: 'dashboard-container',
}

/**
 * Open a page by its address and wait until it and the add button are drawn: the page by `ready`,
 * its test id, where given.
 */
export async function waitForApp(page: Page, route: string, ready?: string) {
  await page.goto(`${E2E_BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId(ready ?? READY[route] ?? `page-${route}`)).toBeVisible({
    timeout: 30000,
  })
  await expect(orbitAdd(page)).toBeVisible({ timeout: 30000 })
}

/**
 * Until the open fan has finished moving: its chips travelled out and their labels unrolled. A
 * transition cancelled on the way rejects its `finished`, so each round waits for every one to
 * settle either way, then looks again for any that started meanwhile.
 */
export async function fanSettled(page: Page) {
  await page.getByTestId('orbit-add-fan').evaluate(async (fan) => {
    for (;;) {
      const moving = fan
        .getAnimations({ subtree: true })
        .filter((a) => a.playState === 'running' || a.pending)
      if (moving.length === 0) return
      await Promise.allSettled(moving.map((a) => a.finished))
    }
  })
}

/** A colour as numbers: red, green and blue from 0 to 255, alpha from 0 to 1. */
export type Rgba = [number, number, number, number]

/**
 * Any CSS colour the page can resolve (a token's value, a computed colour in whatever space the
 * browser writes it), as numbers: drawn on a one-pixel canvas and read back.
 */
export function colourOf(page: Page, css: string): Promise<Rgba> {
  return page.evaluate((css) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.fillStyle = '#123456'
    ctx.fillStyle = css
    if (ctx.fillStyle === '#123456' && css.trim().toLowerCase() !== '#123456') {
      throw new Error(`not a colour: ${css}`)
    }
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    return [r, g, b, Math.round((a / 255) * 1000) / 1000] as [number, number, number, number]
  }, css)
}

/** What the screen paints at each point, in CSS pixels. */
export async function pixelsAt(page: Page, points: number[][]): Promise<Rgba[]> {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64')
  return page.evaluate(
    async ({ png, points }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${png}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return points.map(([x, y]) => {
        const [r, g, b, a] = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data
        return [r, g, b, a / 255] as [number, number, number, number]
      })
    },
    { png, points }
  )
}

/** The contrast of two solid colours, as WCAG counts it. */
export function contrastOf(a: Rgba, b: Rgba): number {
  const [x, y] = [a, b].map(([r, g, b]) => {
    const [lr, lg, lb] = [r, g, b].map((v) => {
      const s = v / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
  })
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Whether two colours are the same, give or take `tolerance` on each channel (alpha in 1/255). */
export function sameColour(a: Rgba, b: Rgba, tolerance = 2): boolean {
  return (
    a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tolerance) &&
    Math.abs(a[3] - b[3]) * 255 <= tolerance + 1
  )
}

/** The tour highlight's border, which the spotlight draws once a step has found its target. */
export const tourHighlight = (page: Page) =>
  page.locator('svg[class*="backdropSvg"] rect[stroke-width="2"]')

/**
 * Start the Accounts tour from the Tours list and walk it to its step on adding an account. The
 * step's card, and the box its highlight draws, as the spotlight draws them.
 */
export async function accountsAddStep(page: Page) {
  await page.getByTestId('whats-new-btn').click()
  const picker = page.getByRole('dialog', { name: 'Tours' })
  await picker.getByRole('radio', { name: /^Accounts/ }).check()
  await picker.getByTestId('tour-continue-btn').click()
  const card = page.locator('[data-tour-card]')
  await expect(card).toBeVisible()
  const title = card.getByRole('heading', { level: 3 })
  for (let step = 0; step < 12; step++) {
    if ((await title.textContent()) === 'Add an account') break
    await card.getByRole('button', { name: 'Next' }).click()
  }
  await expect(title).toHaveText('Add an account')
  const glow = tourHighlight(page)
  await expect(glow).toHaveCount(1)
  // Read once it has stopped moving: a step can still be scrolling its target into view.
  let box = await glow.boundingBox()
  await expect
    .poll(async () => {
      const now = await glow.boundingBox()
      const same = JSON.stringify(now) === JSON.stringify(box)
      box = now
      return same
    })
    .toBe(true)
  return { card, box }
}

/** Whether `inner`'s centre lies inside `outer`. */
export function centreInside(
  inner: { x: number; y: number; width: number; height: number } | null,
  outer: { x: number; y: number; width: number; height: number } | null
): boolean {
  if (!inner || !outer) return false
  const x = inner.x + inner.width / 2
  const y = inner.y + inner.height / 2
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height
}
