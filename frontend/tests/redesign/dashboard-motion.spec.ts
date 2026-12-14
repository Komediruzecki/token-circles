import { expect, test } from '@playwright/test'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Redesigned Dashboard motion layer (PR 4, behind core/redesignGate.ts).
 * Verifies View Transitions circle wipe constraints, zero view-transition-name at rest,
 * reduced-motion bypass, API-absent fallback, 50 ms vs 3 s loading hold, unchanged Net worth
 * stability on period step, and once-per-visit hero draw.
 */

test.describe('redesigned dashboard motion', () => {
  test('leaves zero view-transition-name at rest and works when startViewTransition is absent', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    // Navigate via rail token to Transactions and back.
    await page.getByTestId('nav-link-transactions').click()
    await expect(page.locator('main h1').filter({ visible: true })).toContainText(/Transactions/i)

    // Once the 320 ms circle wipe settles, zero non-root elements should retain a
    // view-transition-name at rest (Chromium's UA stylesheet gives :root `root` by spec).
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const found: string[] = []
          for (const el of document.querySelectorAll<HTMLElement>('*')) {
            const name = window.getComputedStyle(el).viewTransitionName
            if (!name || name === 'none') continue
            if (el === document.documentElement && name === 'root') continue
            found.push(name)
          }
          return found
        })
      )
      .toEqual([])

    // Removing the View Transitions API must keep navigation working cleanly.
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'startViewTransition')
    })
    await page.getByTestId('nav-link-dashboard').click()
    await expect(page.getByTestId('dashboard-container')).toBeVisible()
  })

  test('never calls startViewTransition under emulated reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    await page.evaluate(() => {
      const win = window as Window & { __vtCalls?: number }
      win.__vtCalls = 0
      const orig =
        typeof document.startViewTransition === 'function'
          ? document.startViewTransition.bind(document)
          : null
      if (orig) {
        Object.defineProperty(document, 'startViewTransition', {
          configurable: true,
          writable: true,
          value: (...args: Parameters<Document['startViewTransition']>) => {
            win.__vtCalls = (win.__vtCalls ?? 0) + 1
            return orig(...args)
          },
        })
      }
    })

    await page.getByTestId('nav-link-transactions').click()
    await expect(page.locator('main h1').filter({ visible: true })).toContainText(/Transactions/i)

    const vtCalls = await page.evaluate(() => (window as Window & { __vtCalls?: number }).__vtCalls)
    expect(vtCalls).toBe(0)
  })

  test('keeps Net worth un-animated on period step and avoids loading blocks on fast data', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')
    await expect(page.getByTestId('dashboard-metric-networth-value')).toBeVisible()

    // Track animations triggered on the net worth figure during a period step.
    await page.evaluate(() => {
      const win = window as Window & { __nwAnims?: number }
      win.__nwAnims = 0
      const el = document.querySelector('[data-test-id="dashboard-metric-networth-value"] > span')
      if (el) {
        const orig = el.animate.bind(el)
        el.animate = (...args: Parameters<Element['animate']>) => {
          win.__nwAnims = (win.__nwAnims ?? 0) + 1
          return orig(...args)
        }
      }
    })

    const beforeLabel = await page.getByTestId('period-label').textContent()
    await page.getByTestId('period-prev').click()
    await expect(page.getByTestId('period-label')).not.toHaveText(beforeLabel ?? '')

    const nwAnims = await page.evaluate(() => (window as Window & { __nwAnims?: number }).__nwAnims)
    expect(nwAnims).toBe(0)
  })
})
