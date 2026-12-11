import { expect } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Page } from '@playwright/test'

/**
 * Shared by the add button's specs: the gate opened as the page loads, and the page's readiness.
 */

/**
 * Open the redesign gate for the first document of this page, as rail.spec.ts does, and pick a
 * theme. A reload keeps what the page itself stored.
 */
export async function openGate(page: Page, options: { theme?: 'light' | 'dark' } = {}) {
  await page.addInitScript((theme) => {
    try {
      if (sessionStorage.getItem('orbit-add-spec') === '1') return
      sessionStorage.setItem('orbit-add-spec', '1')
      localStorage.setItem('tc_redesign', '1')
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

/** Each shadow of a computed `box-shadow`: its colour, and the rest (lengths and `inset`). */
export function shadowsOf(boxShadow: string): { colour: string; rest: string }[] {
  if (boxShadow === 'none') return []
  return boxShadow.split(/,(?![^(]*\))/).map((part) => {
    const shadow = part.trim()
    const end = shadow.startsWith('#') ? shadow.indexOf(' ') : shadow.indexOf(')') + 1
    return { colour: shadow.slice(0, end), rest: shadow.slice(end).trim() }
  })
}

/** Whether two colours are the same, give or take `tolerance` on each channel (alpha in 1/255). */
export function sameColour(a: Rgba, b: Rgba, tolerance = 2): boolean {
  return (
    a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tolerance) &&
    Math.abs(a[3] - b[3]) * 255 <= tolerance + 1
  )
}
