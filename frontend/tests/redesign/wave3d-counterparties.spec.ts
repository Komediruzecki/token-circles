import { expect, test } from '@playwright/test'
import { hitArea } from '../hit-area'
import { atRest, E2E_BASE } from '../test-helpers'
import { sweepUnderAddButton } from './add-button-sweep'
import type { Page } from '@playwright/test'

/**
 * Wave-3d acceptance suite:
 * 1. Counterparties Redesign at 1440x900, 390x844, and 360x740 across Orbit Dark & Dawn Light.
 * 2. Compact Flow Meridian (< 360px height), accurate directional KPI copy, desktop card height
 *    alignment, group pill switching, Shops < €25 threshold toggle, and Detail Drawer open/close
 *    with group override persistence.
 * 3. Mobile 390px FAB clearance sweep (zero interactive controls under + FAB) & >= 16px inputs.
 * 4. Import pill-based view switcher (role="tablist", role="tab", keyboard Arrow nav, single-row
 *    44px phone pill rail with zero vertical wrapping or page overflow).
 */

async function assertZeroOverflowAndInputs(page: Page, label: string, enforce16px: boolean) {
  const audit = await page.evaluate((check16) => {
    const smallInputs: Array<{ tag: string; label: string; size: number }> = []
    const clipped: Array<{ tag: string; label: string; right: number; viewport: number }> = []
    const els = document.querySelectorAll<HTMLElement>(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]):not([type="file"]), select, textarea'
    )
    for (const el of els) {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      const style = window.getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      const name =
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('data-test-id') ||
        el.tagName.toLowerCase()
      const size = parseFloat(style.fontSize)
      if (check16 && Number.isFinite(size) && size < 15.9) {
        smallInputs.push({ tag: el.tagName.toLowerCase(), label: name, size })
      }
      if (rect.right > window.innerWidth + 1) {
        clipped.push({
          tag: el.tagName.toLowerCase(),
          label: name,
          right: Math.round(rect.right),
          viewport: window.innerWidth,
        })
      }
    }
    return {
      smallInputs,
      clipped,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  }, enforce16px)

  expect(audit.smallInputs, `${label}: inputs < 16px`).toEqual([])
  expect(audit.clipped, `${label}: inputs clipped past viewport`).toEqual([])
  expect(audit.overflowX, `${label}: horizontal overflow`).toBeLessThanOrEqual(1)
}

/**
 * Boot local-first ?demo=high, then add a two-way person,
 * a small one-off shop (< €25), and an unnamed memo so every Wave-3d grouping & filtering
 * path is exercised with realistic data.
 */
async function openDemoCounterparties(page: Page, theme: 'dark' | 'light') {
  await page.addInitScript((chosenTheme) => {
    try {
      localStorage.setItem('theme', chosenTheme)
      localStorage.setItem('finance_onboarding:local', 'skipped')
    } catch {
      /* frame without storage */
    }
  }, theme)

  await page.goto(`${E2E_BASE}/?demo=high#counterparties`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('counterparties-header')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('cp-kpi-strip')).toBeVisible({ timeout: 30_000 })

  await page.evaluate(async () => {
    const apiPath = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ apiPath)) as {
      apiGet: <T>(url: string) => Promise<T>
      apiPost: <T>(url: string, body: unknown) => Promise<T>
    }
    const accounts = await mod.apiGet<Array<{ id: number }>>('/api/accounts')
    const categories =
      await mod.apiGet<Array<{ id: number; name: string; type: string }>>('/api/categories')
    const accountId = accounts[0]?.id
    const salaryCat = categories.find((c) => c.type === 'income')?.id ?? null
    const eatingCat =
      categories.find((c) => c.name.toLowerCase().includes('eating'))?.id ??
      categories.find((c) => c.type === 'expense')?.id ??
      null

    const today = new Date()
    const iso = (daysAgo: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo)
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${y}-${m}-${day}`
    }

    await mod.apiPost('/api/transactions', {
      description: 'Train tickets split',
      amount: 140,
      type: 'income',
      date: iso(2),
      payor: 'Helena Kovac',
      beneficiary: '',
      account_id: accountId,
      category_id: salaryCat,
      transfer_role: 'reimbursement',
    })
    await mod.apiPost('/api/transactions', {
      description: 'Dinner bill covered',
      amount: 85,
      type: 'expense',
      date: iso(4),
      beneficiary: 'Helena Kovac',
      payor: '',
      account_id: accountId,
      category_id: eatingCat,
    })
    await mod.apiPost('/api/transactions', {
      description: 'POS Bakery',
      amount: 6.4,
      type: 'expense',
      date: iso(1),
      beneficiary: 'Corner Bakery 04',
      payor: '',
      account_id: accountId,
      category_id: eatingCat,
    })
    await mod.apiPost('/api/transactions', {
      description: 'Unnamed POS Memo 991',
      amount: 4.5,
      type: 'expense',
      date: iso(1),
      beneficiary: '',
      payor: '',
      account_id: accountId,
      category_id: eatingCat,
    })
  })

  await expect(page.getByTestId('cp-group-people')).toContainText('Helena Kovac', {
    timeout: 15_000,
  })
}

test.describe('Wave-3d Counterparties & Import pill switcher on desktop (1440x900)', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  })

  for (const theme of ['dark', 'light'] as const) {
    test(`renders Counterparties, compact Flow Meridian, Drawer, and Import pills in ${theme} theme`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await openDemoCounterparties(page, theme)
      await assertZeroOverflowAndInputs(page, `1440 ${theme} counterparties`, false)

      // Accurate directional cash-flow KPI copy (zero "We Owe" / "Owed to Us" and no unnamed leak)
      const kpiText = await page.getByTestId('cp-kpi-strip').innerText()
      expect(kpiText).toContain('Two-way net')
      expect(kpiText).toContain('Received')
      expect(kpiText).toContain('Paid out')
      expect(kpiText).toContain('Tracked entities')
      expect(kpiText).not.toContain('We Owe')
      expect(kpiText).not.toContain('Owed to Us')
      await expect(page.getByTestId('page-counterparties')).not.toContainText(
        'Unnamed POS Memo 991'
      )

      // Flow Meridian stays strictly compact (< 360px height)
      const meridianBox = await page.getByTestId('flow-meridian').boundingBox()
      expect(meridianBox).not.toBeNull()
      expect(meridianBox!.height).toBeLessThan(360)

      // Desktop left c5 and right c7 cards stretch to matching height
      const leftCardBox = await page.getByTestId('cp-meridian-card').boundingBox()
      const rightCardBox = await page.getByTestId('cp-directory-card').boundingBox()
      expect(leftCardBox).not.toBeNull()
      expect(rightCardBox).not.toBeNull()
      expect(Math.abs(leftCardBox!.height - rightCardBox!.height)).toBeLessThanOrEqual(4)

      // Overview collapses Shops into footer summary bar -> View shops switches to Shops pill
      await expect(page.getByTestId('cp-shops-summary')).toBeVisible()
      await page.getByTestId('cp-view-shops-btn').click()
      await expect(page.getByTestId('cp-tab-shops')).toHaveAttribute('aria-selected', 'true')

      // Hide small (< €25) is ON by default -> hides Corner Bakery 04 until toggled off
      const toggle = page.getByTestId('cp-hide-small-toggle')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('cp-group-shops')).not.toContainText('Corner Bakery 04')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByTestId('cp-group-shops')).toContainText('Corner Bakery 04')

      // Switch back to Overview and open Detail Drawer for Helena Kovac
      await page.getByTestId('cp-tab-overview').click()
      await page.getByTestId('cp-row-name').filter({ hasText: 'Helena Kovac' }).first().click()
      const drawer = page.getByTestId('counterparty-detail-drawer')
      await expect(drawer).toBeVisible()
      await expect(page.getByTestId('cp-drawer-title')).toHaveText('Helena Kovac')
      await expect(page.getByTestId('cp-drawer-tx-row')).toHaveCount(2)

      // Reclassify Helena Kovac -> Org and verify Reset to auto works
      await page.getByTestId('cp-group-opt-orgs').click()
      await expect(page.getByTestId('cp-drawer-reset-auto')).toBeVisible()
      await page.getByTestId('cp-drawer-reset-auto').click()
      await expect(page.getByTestId('cp-drawer-reset-auto')).toHaveCount(0)

      // Close drawer cleanly
      await page.getByTestId('cp-drawer-close').click()
      await expect(drawer).toHaveCount(0)

      // Navigate to Import and verify segmented pill switcher + keyboard Arrow nav
      await page.evaluate(() => {
        window.location.hash = 'import'
      })
      await expect(page.getByTestId('import-header')).toHaveText('Import', { timeout: 20_000 })
      const tablist = page.locator('[role="tablist"][data-tour="import-methods"]')
      await expect(tablist).toBeVisible()
      const sheetsTab = page.getByTestId('import-tab-google-sheets')
      const bankTab = page.getByTestId('import-tab-bank-imports')
      await expect(sheetsTab).toHaveAttribute('role', 'tab')
      await expect(sheetsTab).toHaveAttribute('aria-selected', 'true')

      await sheetsTab.focus()
      await page.keyboard.press('ArrowRight')
      await expect(bankTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByTestId('bank-file-input')).toBeAttached()
      await page.keyboard.press('ArrowLeft')
      await expect(sheetsTab).toHaveAttribute('aria-selected', 'true')
      await assertZeroOverflowAndInputs(page, `1440 ${theme} import`, false)
    })
  }
})

test.describe('Wave-3d mobile layout, FAB clearance, and single-row Import pill rail', () => {
  for (const vp of [
    { name: '390x844 Orbit Dark', width: 390, height: 844, theme: 'dark' as const },
    { name: '390x844 Dawn Light', width: 390, height: 844, theme: 'light' as const },
    { name: '360x740 Orbit Dark', width: 360, height: 740, theme: 'dark' as const },
  ]) {
    test.describe(vp.name, () => {
      test.use({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: true,
        isMobile: true,
        storageState: { cookies: [], origins: [] },
      })

      test('zero overflow, >= 16px inputs, compact Flow Meridian, FAB clearance, and single-row Import pills', async ({
        page,
      }) => {
        test.setTimeout(90_000)
        await openDemoCounterparties(page, vp.theme)
        await assertZeroOverflowAndInputs(page, `${vp.name} counterparties`, true)

        const meridianBox = await page.getByTestId('flow-meridian').boundingBox()
        expect(meridianBox).not.toBeNull()
        expect(meridianBox!.height).toBeLessThan(360)

        // Expand mobile search and verify >= 16px input + live filter
        await page.getByTestId('cp-mobile-search-toggle').click()
        const mobileSearch = page.getByTestId('cp-mobile-search-input')
        await expect(mobileSearch).toBeVisible()
        await assertZeroOverflowAndInputs(page, `${vp.name} mobile search`, true)
        await mobileSearch.fill('Helena')
        await expect(page.getByTestId('cp-row')).toHaveCount(1)
        await page.getByTestId('cp-mobile-search-toggle').click()

        // Tap row -> opens bottom-sheet drawer cleanly with zero overflow
        await page.getByTestId('cp-row-name').first().click()
        await expect(page.getByTestId('counterparty-detail-drawer')).toBeVisible()
        await assertZeroOverflowAndInputs(page, `${vp.name} drawer`, true)
        await page.getByTestId('cp-drawer-close').click()
        await expect(page.getByTestId('counterparty-detail-drawer')).toHaveCount(0)

        // On 390x844, verify zero interactive controls sit under the bottom-right + FAB
        if (vp.width === 390 && vp.theme === 'dark') {
          const sweep = await sweepUnderAddButton(page, 6)
          expect(sweep.controlHits).toEqual([])
        }

        // Navigate to Import and verify single-row 44px horizontally scrollable pill rail
        await page.evaluate(() => {
          window.location.hash = 'import'
        })
        await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 20_000 })
        await assertZeroOverflowAndInputs(page, `${vp.name} import`, true)

        // Measure all 4 tabs in one synchronous layout frame so page entrance transitions
        // cannot drift y between sequential CDP queries.
        const tabBoxes = await page.evaluate(() => {
          const ids = [
            'import-tab-google-sheets',
            'import-tab-bank-imports',
            'import-tab-file-upload',
            'import-tab-paste-csv',
          ]
          return ids.map((id) => {
            const el = document.querySelector(`[data-test-id="${id}"]`) as HTMLElement | null
            if (!el) return null
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, width: r.width, height: r.height }
          })
        })
        for (const box of tabBoxes) {
          expect(box).not.toBeNull()
          // Single row: all tabs share the same top y coordinate (zero vertical wrapping)
          expect(Math.abs(box!.y - tabBoxes[0]!.y)).toBeLessThanOrEqual(2)
        }
        // Drawn 30 px tall and 44 px to a finger, in the row that scrolls sideways too.
        // Asked once the page has come to rest: while it fades in, no tap reaches it.
        await atRest(page)
        for (const tab of await page.locator('[data-test-id^="import-tab-"]').all()) {
          const { w, h } = await hitArea(tab)
          expect(h, `${await tab.innerText()}: ${w}x${h}`).toBeGreaterThanOrEqual(44)
        }
        const sheetUrlBox = await page.getByTestId('import-sheet-url').boundingBox()
        expect(sheetUrlBox).not.toBeNull()
        expect(sheetUrlBox!.y + sheetUrlBox!.height).toBeLessThanOrEqual(vp.height)
      })
    })
  }
})
