import { expect } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Page } from '@playwright/test'

/**
 * Shared by the phone and touch rail specs: clean rail state on any width, and a phone's
 * safe-area insets.
 */

export type Theme = 'light' | 'dark'

export interface Insets {
  readonly top?: number
  readonly left?: number
  readonly bottom?: number
  readonly right?: number
}

/** A notched phone held upright: the status bar above, the home indicator below. */
export const PORTRAIT_INSETS: Insets = { top: 47, bottom: 34 }

/**
 * Chromium's safe-area override, standing in for a phone's notch and home indicator: the page runs
 * under them (viewport-fit=cover), and env(safe-area-inset-*) reads these.
 */
export async function setInsets(page: Page, insets: Insets) {
  const cdp = await page.context().newCDPSession(page)
  const { top = 0, left = 0, bottom = 0, right = 0 } = insets
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: {
      top,
      topMax: top,
      left,
      leftMax: left,
      bottom,
      bottomMax: bottom,
      right,
      rightMax: right,
    },
  })
}

/**
 * Opens the app with clean rail state, on the first document only: a reload keeps what the page
 * stored itself. Waits for the shell's main, not for the rail, which may be held back.
 */
export async function openGate(
  page: Page,
  opts: { theme?: Theme; store?: Record<string, string>; hash?: string; insets?: Insets } = {}
) {
  if (opts.insets) await setInsets(page, opts.insets)
  await page.addInitScript(
    ({ theme, store }) => {
      try {
        if (sessionStorage.getItem('rail-phone-spec') === '1') return
        sessionStorage.setItem('rail-phone-spec', '1')
        localStorage.removeItem('sidebarPinned')
        localStorage.removeItem('railGroupsOpen')
        if (theme) localStorage.setItem('finance-theme', theme)
        for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value)
        // A browser that was here before: a first visit opens on the example month.
        if (localStorage.getItem('finance_storage_mode') === null)
          localStorage.setItem('finance_storage_mode', 'serverless')
      } catch {
        /* a frame without storage */
      }
    },
    { theme: opts.theme ?? null, store: opts.store ?? {} }
  )
  await page.goto(`${E2E_BASE}/#${opts.hash ?? 'dashboard'}`, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main')).toBeVisible({ timeout: 30000 })
}

export const shell = (page: Page) => page.getByTestId('app-shell')
export const toggle = (page: Page) => page.getByRole('button', { name: 'Toggle sidebar' })
/** The rail's column, drawn by its chunk: on a phone, the drawer. */
export const railBox = (page: Page) => page.locator('[data-test-id="app-shell"] > [data-layout]')
export const groupToken = (page: Page, id: string) =>
  page.locator(`button[aria-controls="rail-group-${id}"]`)

/** A box rounded to a tenth of a pixel, for numbers a report quotes. */
export const tenth = (v: number) => Math.round(v * 10) / 10
