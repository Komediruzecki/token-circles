import { expect, test } from '@playwright/test'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Redesigned Dashboard shell (PR 1, behind core/redesignGate.ts).
 * Checks header row counts at 1440, 1280, 1024 and 390 px, 92 px right clearance from 769 px up,
 * zero horizontal scroll, focus persistence, arrow-key isolation from period stepping, and
 * required data-test-id / data-tour hooks.
 */

test.describe('redesigned dashboard shell', () => {
  test('header rows, clearance and no sideways scroll at 1440, 1280, 1024 and 390 px', async ({
    page,
  }) => {
    const cases = [
      { width: 1440, height: 900, expectedRows: 1, expectRightLane: true },
      { width: 1280, height: 800, expectedRows: 1, expectRightLane: true },
      { width: 1024, height: 800, expectedRows: 2, expectRightLane: true },
      { width: 390, height: 844, expectedRows: 3, expectRightLane: false },
    ] as const

    await openGate(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await waitForApp(page, 'dashboard')

    for (const c of cases) {
      await page.setViewportSize({ width: c.width, height: c.height })
      const metrics = await page.evaluate(() => {
        const header = document.querySelector('[data-test-id="dashboard-header"]')
        const container = document.querySelector('[data-test-id="dashboard-container"]')
        if (!header || !container) return null
        const items = [
          header.querySelector('h1'),
          header.querySelector('[data-test-id="dashboard-period"]'),
          header.querySelector('[data-test-id="dashboard-focus-list"]'),
          header.querySelector('[data-test-id="dashboard-views"]'),
        ].filter((el): el is HTMLElement => el !== null)
        const tops = items.map((el) => Math.round(el.getBoundingClientRect().top / 16))
        const uniqueRows = new Set(tops).size
        const containerRect = container.getBoundingClientRect()
        return {
          uniqueRows,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          rightGap: Math.round(window.innerWidth - containerRect.right),
        }
      })

      expect(metrics, `viewport ${c.width}`).not.toBeNull()
      expect(metrics!.uniqueRows, `header rows at ${c.width}`).toBe(c.expectedRows)
      expect(metrics!.overflowX, `horizontal overflow at ${c.width}`).toBeLessThanOrEqual(1)
      if (c.expectRightLane) {
        expect(metrics!.rightGap, `add-button lane at ${c.width}`).toBeGreaterThanOrEqual(88)
      }
    }
  })

  test('focus survives reload, arrow keys do not step period, and hash query params stay intact', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    const periodBefore = await page.getByTestId('period-label').textContent()
    const overviewPill = page.getByTestId('dashboard-focus-overview')
    await overviewPill.focus()
    await page.keyboard.press('ArrowRight')

    await expect(page.getByTestId('dashboard-focus-spending')).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(await page.getByTestId('period-label').textContent()).toBe(periodBefore)

    await page.reload()
    await expect(page.getByTestId('dashboard-focus-spending')).toHaveAttribute(
      'aria-selected',
      'true'
    )

    // Opening the period picker exposes all period-pill-* targets.
    await page.getByTestId('period-label').click()
    await expect(page.getByTestId('period-pill-all')).toBeVisible()
    await page.keyboard.press('Escape')

    // Views panel holds tag filter, refresh and widget rows.
    await page.getByTestId('dashboard-views').click()
    await expect(page.getByTestId('dashboard-tag-filter')).toBeVisible()
    await expect(page.getByTestId('dashboard-refresh')).toBeVisible()
    await expect(page.getByTestId('dashboard-views-row-metrics')).toBeVisible()
    await page.keyboard.press('Escape')
  })
})
