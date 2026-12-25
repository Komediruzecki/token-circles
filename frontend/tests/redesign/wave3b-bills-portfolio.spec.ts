import { expect, test } from '@playwright/test'
import { atRest } from '../test-helpers'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Wave-3b Bills & Subscriptions + Portfolio Redesign acceptance checks:
 * 1. Zero horizontal overflow & >= 16px touch inputs at 360x740, 390x844, and 1440x900.
 * 2. A dark and a light theme verified across both pages.
 * 3. Brand icon WCAG 4.5:1 contrast across monochrome (Apple, GitHub, Resend, Vercel, Notion)
 *    and chromatic (Spotify, Claude, Netflix) tiles in both.
 * 4. Bills & Subscriptions: unified Overview tab default (zero empty void), 2-tier Recurring
 *    Orbit cluster spoke expansion + dynamic center readout + synced list filter, height-aligned
 *    Orbit + Calendar cards on desktop, CalendarDayDrawer, RecurringDetailDrawer, mobile breakdown tray.
 * 5. Portfolio: the theme's own card, dynamic class filter pills, RankedBars Allocation with Holding | Class toggle,
 *    HoldingDetailDrawer with solid --card-bg, 16px mobile inputs, and ConfirmButton delete.
 */

async function assertZeroOverflowAnd16pxInputs(
  page: Page,
  contextLabel: string,
  check16px: boolean
) {
  const audit = await page.evaluate((enforce16) => {
    const violations: Array<{ tag: string; label: string; fontSize: number }> = []
    const clipped: Array<{ tag: string; label: string; right: number; viewport: number }> = []
    const els = document.querySelectorAll<HTMLElement>(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]):not([type="file"]), select, textarea'
    )
    for (const el of els) {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      const style = window.getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      const label =
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('name') ||
        el.className
      const size = parseFloat(style.fontSize)
      if (enforce16 && Number.isFinite(size) && size < 15.9) {
        violations.push({ tag: el.tagName.toLowerCase(), label, fontSize: size })
      }
      if (rect.right > window.innerWidth + 1) {
        clipped.push({
          tag: el.tagName.toLowerCase(),
          label,
          right: Math.round(rect.right),
          viewport: window.innerWidth,
        })
      }
    }
    return {
      violations,
      clipped,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  }, check16px)

  expect(audit.violations, `${contextLabel}: visible inputs < 16px`).toEqual([])
  expect(audit.clipped, `${contextLabel}: inputs clipped past viewport`).toEqual([])
  expect(audit.overflowX, `${contextLabel}: horizontal overflow`).toBeLessThanOrEqual(1)
}

/** Realistic multi-brand recurring payload served to this test page only (does not mutate DB). */
async function mockRichBillsAndCalendar(page: Page) {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const iso = (d: number) => `${year}-${pad(month)}-${pad(Math.min(28, Math.max(1, d)))}`
  const firstDow = new Date(year, month - 1, 1).getDay()

  const bills = [
    {
      id: 9001,
      name: 'Apple iCloud+',
      amount: 2.99,
      due_date: iso(16),
      next_due_date: iso(16),
      category_id: 101,
      category_name: 'Cloud',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9002,
      name: 'GitHub Copilot',
      amount: 10,
      due_date: iso(18),
      next_due_date: iso(18),
      category_id: 102,
      category_name: 'Developer',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9003,
      name: 'Vercel Pro',
      amount: 20,
      due_date: iso(18),
      next_due_date: iso(18),
      category_id: 102,
      category_name: 'Developer',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9004,
      name: 'Resend',
      amount: 20,
      due_date: iso(21),
      next_due_date: iso(21),
      category_id: 102,
      category_name: 'Developer',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9005,
      name: 'Notion Plus',
      amount: 10,
      due_date: iso(22),
      next_due_date: iso(22),
      category_id: 103,
      category_name: 'Productivity',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9006,
      name: 'Spotify',
      amount: 10.99,
      due_date: iso(10),
      next_due_date: iso(10),
      category_id: 104,
      category_name: 'Entertainment',
      frequency: 'monthly',
      paid: true,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9007,
      name: 'Claude Pro',
      amount: 20,
      due_date: iso(24),
      next_due_date: iso(24),
      category_id: 105,
      category_name: 'AI',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
    {
      id: 9008,
      name: 'Netflix',
      amount: 15.99,
      due_date: iso(26),
      next_due_date: iso(26),
      category_id: 104,
      category_name: 'Entertainment',
      frequency: 'monthly',
      paid: false,
      autopay: 1,
      profile_id: 1,
      type: 'subscription',
      is_active: 1,
    },
  ]

  await page.route(
    (url) => url.pathname === '/api/bills',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({ status: 200, json: bills })
    }
  )

  await page.route(
    (url) => url.pathname === '/api/bills/calendar',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        json: {
          year,
          month,
          monthLabel: `${now.toLocaleString('en-US', { month: 'long' })} ${year}`,
          firstDow,
          days: {
            '16': [
              {
                id: 9001,
                name: 'Apple iCloud+',
                amount: 2.99,
                paid: false,
                autopay: true,
                type: 'subscription',
                category_name: 'Cloud',
                is_overdue: false,
              },
            ],
            '18': [
              {
                id: 9002,
                name: 'GitHub Copilot',
                amount: 10,
                paid: false,
                autopay: true,
                type: 'subscription',
                category_name: 'Developer',
                is_overdue: false,
              },
              {
                id: 9003,
                name: 'Vercel Pro',
                amount: 20,
                paid: false,
                autopay: true,
                type: 'subscription',
                category_name: 'Developer',
                is_overdue: false,
              },
            ],
          },
          summary: { billCount: 3, totalAmount: 32.99, paidAmount: 0, unpaidAmount: 32.99 },
        },
      })
    }
  )
}

/** Realistic multi-class portfolio payload served to this test page only (does not mutate DB). */
async function mockRichPortfolio(page: Page) {
  const holdings = [
    {
      id: 9501,
      ticker: 'VWCE',
      shares: 42,
      purchase_price: 108.4,
      purchase_date: '2025-03-10',
      notes: 'Vanguard FTSE All-World UCITS ETF',
      profile_id: 1,
      created_at: '2025-03-10T10:00:00Z',
      currentPrice: 124.5,
      marketValue: 5229,
      costBasis: 4552.8,
      gain: 676.2,
      gainPercent: 14.85,
    },
    {
      id: 9502,
      ticker: 'AAPL',
      shares: 12,
      purchase_price: 176.2,
      purchase_date: '2025-06-15',
      notes: 'Apple Inc.',
      profile_id: 1,
      created_at: '2025-06-15T10:00:00Z',
      currentPrice: 210.0,
      marketValue: 2520,
      costBasis: 2114.4,
      gain: 405.6,
      gainPercent: 19.18,
    },
    {
      id: 9503,
      ticker: 'MSFT',
      shares: 8,
      purchase_price: 402.1,
      purchase_date: '2025-08-20',
      notes: 'Microsoft Corporation',
      profile_id: 1,
      created_at: '2025-08-20T10:00:00Z',
      currentPrice: 430.0,
      marketValue: 3440,
      costBasis: 3216.8,
      gain: 223.2,
      gainPercent: 6.94,
    },
    {
      id: 9504,
      ticker: 'SGLD',
      shares: 15,
      purchase_price: 192.0,
      purchase_date: '2025-09-05',
      notes: 'Physical Gold ETC',
      profile_id: 1,
      created_at: '2025-09-05T10:00:00Z',
      currentPrice: 212.0,
      marketValue: 3180,
      costBasis: 2880.0,
      gain: 300.0,
      gainPercent: 10.42,
    },
  ]

  await page.route(
    (url) => url.pathname === '/api/portfolio/holdings',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({ status: 200, json: holdings })
    }
  )

  await page.route(
    (url) => url.pathname === '/api/portfolio/summary',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        json: {
          totalValue: 14369,
          totalCostBasis: 12764,
          totalGain: 1605,
          totalGainPercent: 12.57,
          holdingCount: holdings.length,
        },
      })
    }
  )
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test.describe('Wave-3b Bills & Subscriptions desktop + theme brand contrast', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`renders Orbit, height-aligned Calendar, spoke expansion, drawer, and >= 4.5:1 brand tiles in ${theme} theme at 1440x900`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await mockRichBillsAndCalendar(page)
      await openGate(page, { theme })
      await waitForApp(page, 'bills', 'bills-header')

      await expect(page.getByTestId('bills-header')).toHaveText('Bills & Subscriptions')
      await expect(page.getByTestId('bills-tab-overview')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByTestId('recurring-orbit')).toBeVisible()
      await expect(page.getByTestId('bills-calendar-card')).toBeVisible()
      await expect(page.getByTestId('recurring-row')).toHaveCount(8)

      // No legacy subtitle
      await expect(page.getByText('Track upcoming payments and never miss a due date')).toHaveCount(
        0
      )

      // Orbit & Calendar cards are side-by-side and height-aligned on desktop
      const orbitBox = await page.getByTestId('bills-orbit-card').boundingBox()
      const calBox = await page.getByTestId('bills-calendar-card').boundingBox()
      expect(orbitBox).not.toBeNull()
      expect(calBox).not.toBeNull()
      expect(Math.abs(orbitBox!.y - calBox!.y)).toBeLessThanOrEqual(2)
      expect(Math.abs(orbitBox!.height - calBox!.height)).toBeLessThanOrEqual(4)

      // Brand icon tile WCAG 4.5:1 contrast check across all rendered tiles in this theme
      const lowContrast = await page.evaluate(() => {
        function parseRgb(str: string): [number, number, number] {
          const canvas = document.createElement('canvas')
          canvas.width = 1
          canvas.height = 1
          const ctx = canvas.getContext('2d')!
          ctx.fillStyle = str
          ctx.fillRect(0, 0, 1, 1)
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
          return [r, g, b]
        }

        function lum([r, g, b]: [number, number, number]) {
          const lin = [r, g, b].map((c) => {
            const s = c / 255
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          })
          return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
        }
        const fails: string[] = []
        const tiles = document.querySelectorAll<HTMLElement>(
          '[data-test-id="recurring-row"] [data-test-id="recurring-icon-tile"]'
        )
        for (const tile of tiles) {
          const style = window.getComputedStyle(tile)
          const fg = parseRgb(style.color)
          const bg = parseRgb(style.backgroundColor)
          const l1 = lum(fg)
          const l2 = lum(bg)
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
          if (ratio < 4.5) {
            const name =
              tile.closest('[data-test-id="recurring-row"]')?.textContent?.slice(0, 24) ?? 'tile'
            fails.push(
              `${name}: ${ratio.toFixed(2)}:1 (fg=${style.color}, bg=${style.backgroundColor})`
            )
          }
        }
        return fails
      })
      expect(lowContrast, `${theme} brand icon tiles contrast < 4.5:1`).toEqual([])

      // A category brings its own bills out, names itself in the middle and filters the list
      await page.getByTestId('orbit-cluster-developer').click()
      await expect(page.getByTestId('orbit-satellite-9002')).toBeVisible()
      await expect(page.getByTestId('orbit-core-label')).toHaveText('Developer')
      await expect(page.getByTestId('recurring-row')).toHaveCount(3)

      // Every name and every amount on the wheel stays inside it
      await atRest(page)
      const cutOff = await page.getByTestId('orbit-wheel').evaluate((wheel) => {
        const box = wheel.getBoundingClientRect()
        const words = document.createTreeWalker(wheel, NodeFilter.SHOW_TEXT)
        const out: string[] = []
        for (let word = words.nextNode(); word; word = words.nextNode()) {
          if (!word.textContent?.trim()) continue
          if (!word.parentElement!.checkVisibility({ opacityProperty: true })) continue
          const range = document.createRange()
          range.selectNodeContents(word)
          const at = range.getBoundingClientRect()
          const past = [
            box.left - at.left,
            at.right - box.right,
            box.top - at.top,
            at.bottom - box.bottom,
          ]
          if (Math.max(...past) > 2)
            out.push(`${word.textContent.trim()}: ${Math.round(Math.max(...past))} px`)
        }
        return out
      })
      expect(cutOff, `${theme} words past the wheel`).toEqual([])

      // Clicking a calendar day opens CalendarDayDrawer
      await page.getByTestId('cal-day-18').click()
      await expect(page.getByTestId('calendar-day-drawer')).toBeVisible()
      await expect(page.getByTestId('day-drawer-item-9002')).toBeVisible()
      await page.getByTestId('calendar-day-drawer-close').click()
      await expect(page.getByTestId('calendar-day-drawer')).toHaveCount(0)

      // Clicking a row opens RecurringDetailDrawer with solid --card-bg
      await page.getByTestId('recurring-row').first().click()
      await expect(page.getByTestId('recurring-detail-drawer')).toBeVisible()
      await expect(page.getByTestId('drawer-mark-paid-btn')).toBeVisible()
      await page.getByTestId('recurring-drawer-more').click()
      await expect(page.getByTestId('drawer-delete-btn')).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByTestId('recurring-drawer-close').click()
      await expect(page.getByTestId('recurring-detail-drawer')).toHaveCount(0)

      await assertZeroOverflowAnd16pxInputs(page, `Bills ${theme} 1440`, false)
    })
  }
})

test.describe('Wave-3b Portfolio desktop + standard theme tokens + drawer', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`draws the ${theme} theme's card, dynamic filters, RankedBars, and HoldingDetailDrawer at 1440x900`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await mockRichPortfolio(page)
      await openGate(page, { theme })
      await waitForApp(page, 'portfolio', 'portfolio-header')

      await expect(page.getByTestId('portfolio-header')).toHaveText('Portfolio')
      await expect(page.getByTestId('portfolio-holdings')).toBeVisible({ timeout: 30000 })
      await expect(page.getByTestId('portfolio-holding-row').first()).toBeVisible()
      await expect(page.getByTestId('portfolio-allocation-bars')).toBeVisible()
      // No Add holding button inside <main> (OrbitAdd fan owns add-holding-btn)
      await expect(page.locator('main [data-test-id="add-holding-btn"]')).toHaveCount(0)
      await expect(page.getByTestId('refresh-prices-btn')).toBeVisible()

      // The card is the theme's own surface.
      const card = await page.getByTestId('portfolio-holdings-card').evaluate((el) => {
        const probe = document.createElement('i')
        probe.style.color = 'var(--card-bg)'
        document.body.append(probe)
        const surface = window.getComputedStyle(probe).color
        probe.remove()
        return { surface, paint: window.getComputedStyle(el).backgroundImage }
      })
      expect(card.paint, `${theme} portfolio card`).toContain(card.surface)

      // Dynamic class filter pills (seeded VWCE -> ETFs, AAPL & MSFT -> Equities)
      const totalRows = await page.getByTestId('portfolio-holding-row').count()
      expect(totalRows).toBeGreaterThanOrEqual(3)
      await page.getByTestId('portfolio-filter-etfs').click()
      await expect(page.getByTestId('portfolio-filter-etfs')).toHaveAttribute(
        'aria-selected',
        'true'
      )
      expect(await page.getByTestId('portfolio-holding-row').count()).toBeLessThan(totalRows)
      await page.getByTestId('portfolio-filter-all').click()
      await expect(page.getByTestId('portfolio-holding-row')).toHaveCount(totalRows)

      // Allocation RankedBars Holding <-> Class toggle
      await page.getByTestId('alloc-mode-class').click()
      await expect(page.getByTestId('alloc-mode-class')).toHaveAttribute('aria-pressed', 'true')
      await page.getByTestId('alloc-mode-holding').click()
      await expect(page.getByTestId('alloc-mode-holding')).toHaveAttribute('aria-pressed', 'true')

      // Clicking a holding row opens 420px right slide-over HoldingDetailDrawer
      await page.getByTestId('portfolio-holding-row').first().click()
      const drawer = page.getByTestId('holding-detail-drawer')
      await expect(drawer).toBeVisible()
      // Its figures to read, and no field beside them: Edit opens the form in the drawer's place.
      await expect(page.getByTestId('holding-drawer-facts')).toBeVisible()
      await expect(drawer.locator('input')).toHaveCount(0)
      await page.getByTestId('holding-edit-btn').click()
      await expect(drawer).toHaveCount(0)
      await expect(page.getByTestId('portfolio-form-shares')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('portfolio-modal')).toHaveCount(0)
      await page.getByTestId('portfolio-holding-row').first().click()
      await expect(drawer).toBeVisible()

      // Delete, in the menu beside the cross, opens ConfirmDialog alertdialog (no native browser confirm)
      await page.getByTestId('holding-drawer-more').click()
      await page.getByTestId('holding-delete-btn').click()
      const confirmDialog = page.getByRole('alertdialog').last()
      await expect(confirmDialog).toBeVisible()
      await confirmDialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(confirmDialog).toHaveCount(0)

      await page.getByTestId('holding-drawer-close').click()
      await expect(drawer).toHaveCount(0)

      await assertZeroOverflowAnd16pxInputs(page, `Portfolio ${theme} 1440`, false)
    })
  }
})

test.describe('Wave-3b mobile viewports (390x844 and 360x740)', () => {
  for (const vp of [
    { name: '390x844 phone', width: 390, height: 844 },
    { name: '360x740 small phone', width: 360, height: 740 },
  ]) {
    test.describe(vp.name, () => {
      test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true })

      test('Bills & Subscriptions renders with zero overflow, the wheel open, and 16px touch modals', async ({
        page,
      }) => {
        await mockRichBillsAndCalendar(page)
        await openGate(page, { theme: 'dark' })
        await waitForApp(page, 'bills', 'bills-header')

        await expect(page.getByTestId('recurring-orbit')).toBeVisible()
        await expect(page.getByTestId('recurring-row').first()).toBeVisible()
        await assertZeroOverflowAnd16pxInputs(page, `Bills ${vp.name}`, true)

        // Tapping a category turns it to the bottom, and its bills come out under it
        await page.getByTestId('orbit-cluster-developer').click()
        await expect(page.getByTestId('orbit-core-label')).toHaveText('Developer')
        await expect(page.getByTestId('orbit-satellite-9002')).toBeVisible()
        await atRest(page)
        await assertZeroOverflowAnd16pxInputs(page, `Bills wheel ${vp.name}`, true)

        // Tapping row opens bottom sheet drawer without auto-focusing inputs
        await page.getByTestId('recurring-row').first().click()
        await expect(page.getByTestId('recurring-detail-drawer')).toBeVisible()
        const focusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(['input', 'select', 'textarea']).not.toContain(focusedTag)
        await page.getByTestId('recurring-drawer-close').click()
        await expect(page.getByTestId('recurring-detail-drawer')).toHaveCount(0)

        // Opening Add Bill modal via OrbitAdd has >= 16px inputs and zero clipping
        await orbitAdd(page).click()
        await page.getByRole('menuitem', { name: 'Add bill' }).click()
        await expect(page.getByTestId('bill-modal')).toBeVisible()
        await assertZeroOverflowAnd16pxInputs(page, `Bills Add modal ${vp.name}`, true)
      })

      test('Portfolio renders mobile cards with zero overflow and touch-safe HoldingDetailDrawer', async ({
        page,
      }) => {
        await mockRichPortfolio(page)
        await openGate(page, { theme: 'dark' })
        await waitForApp(page, 'portfolio', 'portfolio-header')

        await expect(page.getByTestId('portfolio-mobile-list')).toBeVisible({ timeout: 30000 })
        await expect(page.getByTestId('portfolio-mobile-row').first()).toBeVisible()
        await assertZeroOverflowAnd16pxInputs(page, `Portfolio ${vp.name}`, true)

        await page.getByTestId('portfolio-mobile-row').first().click()
        await expect(page.getByTestId('holding-detail-drawer')).toBeVisible()
        const focusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(['input', 'select', 'textarea']).not.toContain(focusedTag)
        await assertZeroOverflowAnd16pxInputs(page, `Portfolio drawer ${vp.name}`, true)
        await page.getByTestId('holding-drawer-close').click()
        await expect(page.getByTestId('holding-detail-drawer')).toHaveCount(0)
      })
    })
  }
})
