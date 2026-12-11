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

/** Until the open fan has finished moving: its chips travelled out and their labels unrolled. */
export async function fanSettled(page: Page) {
  await page.getByTestId('orbit-add-fan').evaluate(async (fan) => {
    await Promise.all(fan.getAnimations({ subtree: true }).map((a) => a.finished))
  })
}
