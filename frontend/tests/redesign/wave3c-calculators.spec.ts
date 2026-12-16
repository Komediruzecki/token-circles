import { expect, test } from '@playwright/test'
import { sweepUnderAddButton } from './add-button-sweep'
import { openGate, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Wave-3c Calculators Redesign acceptance checks:
 * - Compound Interest, Rent vs. Buy, and Emergency Fund at 1440x900, 390x844, and 360x740
 *   across Orbit Dark and Dawn Light.
 * - Live slider/input reactivity without network spinner flash.
 * - Native SVG charts with zero Chart.js <canvas>.
 * - Zero horizontal overflow, >= 16px mobile input font size, and answer-first chart ordering on phones.
 */

const CALCULATORS = [
  {
    route: 'compound',
    ready: 'compound-header',
    svg: 'compound-chart-svg',
    kpi: 'compound-kpi-strip',
    chartCard: 'compound-chart-card',
    assumptionsCard: 'compound-assumptions',
  },
  {
    route: 'rentBuy',
    ready: 'rent-buy-header',
    svg: 'rent-buy-chart-svg',
    kpi: 'comparison-card',
    chartCard: 'rent-buy-chart-card',
    assumptionsCard: 'rent-buy-assumptions',
  },
  {
    route: 'emergency',
    ready: 'emergency-header',
    svg: 'emergency-trajectory-svg',
    kpi: 'emergency-kpi-strip',
    chartCard: 'emergency-runway-card',
    assumptionsCard: 'emergency-simulator',
  },
] as const

async function auditLayout(page: Page, contextLabel: string, checkMobileInputs: boolean) {
  const audit = await page.evaluate((mobile) => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth
    const canvases = document.querySelectorAll('main canvas').length
    const smallInputs: Array<{ id: string; fontSize: number }> = []
    if (mobile) {
      const els = document.querySelectorAll<HTMLElement>(
        'main input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]), main select'
      )
      for (const el of els) {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        const style = window.getComputedStyle(el)
        if (style.visibility === 'hidden' || style.display === 'none') continue
        const size = Number.parseFloat(style.fontSize)
        if (Number.isFinite(size) && size < 15.9) {
          smallInputs.push({
            id: el.getAttribute('data-test-id') || el.id || el.tagName,
            fontSize: size,
          })
        }
      }
    }
    return { overflowX, canvases, smallInputs }
  }, checkMobileInputs)

  expect(audit.canvases, `${contextLabel}: zero Chart.js canvas`).toBe(0)
  expect(audit.overflowX, `${contextLabel}: zero horizontal overflow`).toBeLessThanOrEqual(1)
  if (checkMobileInputs) {
    expect(audit.smallInputs, `${contextLabel}: all visible inputs >= 16px`).toEqual([])
  }
}

test.describe('Wave-3c Calculators desktop (1440x900) in Orbit Dark and Dawn Light', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  for (const theme of ['dark', 'light'] as const) {
    test(`renders all 3 redesigned calculators cleanly in ${theme} theme with live updates`, async ({
      page,
    }) => {
      await openGate(page, { theme })

      // 1) Compound Interest: live preset + slider + Advanced + bands toggle
      await waitForApp(page, 'compound', 'compound-header')
      await expect(page.getByTestId('compound-chart-svg')).toBeVisible()
      await auditLayout(page, `1440 ${theme} compound`, false)

      const balBefore = await page.getByTestId('compound-kpi-balance').textContent()
      await page.getByTestId('compound-preset-30y').click()
      await expect(page.getByTestId('compound-kpi-balance')).not.toHaveText(balBefore ?? '')
      await page.getByTestId('compound-mode-advanced').click()
      await expect(page.getByTestId('compound-freq-select')).toBeVisible()
      await page.getByTestId('compound-toggle-real').click()
      await expect(page.getByTestId('compound-header-meta')).toContainText('Real')

      // 2) Rent vs. Buy: live input + ownership disclosure + chart view toggles + rent-buy contracts
      await waitForApp(page, 'rentBuy', 'rent-buy-header')
      await expect(page.getByTestId('rent-buy-chart-svg')).toBeVisible()
      await auditLayout(page, `1440 ${theme} rentBuy`, false)

      // Defaults leave the renter narrowly ahead; 5% home value growth makes buying win.
      await expect(page.getByTestId('break-even-message')).toContainText(
        /renting leaves you ahead/i
      )
      await page.getByTestId('appreciation-input').fill('5')
      await expect(page.getByTestId('break-even-message')).toContainText(/buying becomes cheaper/i)
      const rentBefore = await page.getByTestId('total-rent-paid').textContent()
      await page.getByTestId('rent-monthly-input').fill('1600')
      await expect(page.getByTestId('total-rent-paid')).not.toHaveText(rentBefore ?? '')
      await page.getByTestId('horizon-input').fill('25')
      await expect(page.getByTestId('rent-scenario-card')).toContainText('Rent Scenario (25 years)')
      await expect(page.getByTestId('buy-scenario-card')).toContainText('Buy Scenario (25 years)')
      await page.getByTestId('rent-buy-ownership-toggle').click()
      await expect(page.getByTestId('hoa-input')).toBeVisible()
      await expect(page.getByTestId('rent-buy-ownership-panel')).toContainText('Monthly HOA')
      await page.getByTestId('rent-buy-chart-wealth').click()
      await expect(page.getByTestId('rent-buy-chart-card')).toContainText(
        'Home value minus loan owed'
      )

      // 3) Emergency Fund: live baseline + what-if simulation + Profile baseline restore
      await waitForApp(page, 'emergency', 'emergency-header')
      await expect(page.getByTestId('emergency-gauge-svg')).toBeVisible()
      await expect(page.getByTestId('emergency-trajectory-svg')).toBeVisible()
      await auditLayout(page, `1440 ${theme} emergency`, false)

      await page.getByTestId('emergency-spend-input').fill('2500')
      await page.getByTestId('emergency-cash-input').fill('15000')
      await expect(page.getByTestId('emergency-kpi-runway')).toHaveText('6.0 mo')
      await expect(page.getByTestId('emergency-kpi-gap')).toContainText('Target met')
      await page.getByTestId('emergency-target-12').click()
      await expect(page.getByTestId('emergency-kpi-gap')).toContainText('left')
      await page.getByTestId('emergency-profile-baseline').click()
      await expect(page.getByTestId('emergency-source-badge')).toContainText('From profile')
    })
  }
})

test.describe('Wave-3c Calculators mobile (390x844 and 360x740) answer-first & 0px overflow', () => {
  for (const vp of [
    { name: '390x844', width: 390, height: 844 },
    { name: '360x740', width: 360, height: 740 },
  ]) {
    test.describe(vp.name, () => {
      test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true })

      test('places KPI strip and SVG chart above sliders with >= 16px inputs and 0px overflow', async ({
        page,
      }) => {
        await openGate(page, { theme: 'dark' })

        for (const calc of CALCULATORS) {
          await waitForApp(page, calc.route, calc.ready)
          await expect(page.getByTestId(calc.svg)).toBeVisible({ timeout: 30000 })
          await auditLayout(page, `${vp.name} ${calc.route}`, true)

          // Verify answer-first ordering: KPI strip sits above chart, and chart sits above sliders.
          const kpiBox = await page.getByTestId(calc.kpi).boundingBox()
          const chartBox = await page.getByTestId(calc.chartCard).boundingBox()
          const formBox = await page.getByTestId(calc.assumptionsCard).boundingBox()
          expect(kpiBox, `${vp.name} ${calc.route} kpiBox`).not.toBeNull()
          expect(chartBox, `${vp.name} ${calc.route} chartBox`).not.toBeNull()
          expect(formBox, `${vp.name} ${calc.route} formBox`).not.toBeNull()
          expect(kpiBox!.y).toBeLessThan(chartBox!.y)
          expect(chartBox!.y).toBeLessThan(formBox!.y)

          if (vp.width === 390) {
            // Wait for any route-change ripple overlay (fixed inset:0 svg outside app-shell) to clear.
            await expect
              .poll(() => page.locator('body > div[aria-hidden="true"] svg').count(), {
                timeout: 5000,
              })
              .toBe(0)
            const sweep = await sweepUnderAddButton(page, 16)
            expect(sweep.end, `${vp.name} ${calc.route} clear of FAB at scroll end`).toEqual({
              controls: [],
              texts: [],
              graphics: [],
            })
          }
        }
      })
    })
  }
})

test.describe('Wave-3c Calculators tablet (1024x768) and landscape phone (740x360) overflow lock', () => {
  for (const vp of [
    { name: '1024x768', width: 1024, height: 768, touch: false },
    { name: '740x360', width: 740, height: 360, touch: true },
  ]) {
    test.describe(vp.name, () => {
      test.use({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        isMobile: vp.touch,
      })

      test('maintains zero horizontal overflow across all 3 calculators', async ({ page }) => {
        await openGate(page, { theme: 'dark' })
        for (const calc of CALCULATORS) {
          await waitForApp(page, calc.route, calc.ready)
          await expect(page.getByTestId(calc.svg)).toBeVisible({ timeout: 30000 })
          await auditLayout(page, `${vp.name} ${calc.route}`, vp.touch)
        }
      })
    })
  }
})
