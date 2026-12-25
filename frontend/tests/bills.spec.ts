import { expect, test, type Page } from '@playwright/test'
import { login, navigateToRoute, openPageAdd } from './test-helpers'

test.describe('Bills', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'bills')
  })

  test('should display bills header', async ({ page }) => {
    const header = page.getByTestId('bills-header')
    await expect(header).toBeVisible()
  })

  test('should have OrbitAdd action for adding a bill', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should display bills KPI strip and orbit card', async ({ page }) => {
    await expect(page.getByTestId('bills-kpi-strip')).toBeVisible()
    await expect(page.getByTestId('kpi-monthly-pace')).toBeVisible()
    await expect(page.getByTestId('kpi-remaining')).toBeVisible()
    await expect(page.getByTestId('bills-orbit-card')).toBeVisible()
  })

  test('should display recurring rows with name and amount', async ({ page }) => {
    await expect(page.getByTestId('bills-unified-list')).toBeVisible()
    await expect(page.getByTestId('recurring-row').first()).toBeVisible()
    await expect(page.getByTestId('recurring-row-name').first()).toBeVisible()
    await expect(page.getByTestId('recurring-row-amount').first()).toBeVisible()
  })

  test('should open detail drawer with an edit button, and delete in its menu', async ({
    page,
  }) => {
    await page.getByTestId('recurring-row').first().click()
    const drawer = page.getByTestId('recurring-detail-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByTestId('drawer-edit-btn')).toBeVisible()
    await drawer.getByTestId('recurring-drawer-more').click()
    await expect(page.getByTestId('drawer-delete-btn')).toBeVisible()
  })

  test('should have pay bill button on unpaid rows', async ({ page }) => {
    await expect(page.locator('[data-test-id^="row-mark-paid-"]').first()).toBeVisible()
  })

  test('should open add bill modal from OrbitAdd', async ({ page }) => {
    await openPageAdd(page, 'add-bill-btn')
    await expect(page.getByTestId('bill-modal')).toBeVisible()
  })
})

const SIZES = [
  { width: 1440, height: 900 },
  { width: 820, height: 1180 },
  { width: 390, height: 844 },
]

/**
 * The tab strip as drawn: each tab's lines, whether it scrolls, and whether `active` is whole.
 * Null while the strip or the tab is not on the page.
 */
function tabStrip(page: Page, active: string) {
  return page.evaluate((activeId) => {
    const strip = document.querySelector<HTMLElement>('[data-tour="bills-tabs"]')
    const chosen = document.querySelector(`[data-test-id="${activeId}"]`)
    if (!strip || !chosen) return null
    const edge = strip.getBoundingClientRect()
    const tabs = [...strip.querySelectorAll<HTMLElement>('button')].map((tab) => {
      const lines: number[] = []
      const words = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT)
      for (let node = words.nextNode(); node; node = words.nextNode()) {
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) {
          const top = Math.round(rect.top)
          if (!lines.some((existing) => Math.abs(existing - top) <= 4)) lines.push(top)
        }
      }
      return { text: tab.textContent!.trim(), lines: lines.length }
    })
    const box = chosen.getBoundingClientRect()
    return {
      tabs,
      scrolls: strip.scrollWidth > strip.clientWidth,
      whole: box.left >= edge.left - 0.5 && box.right <= edge.right + 0.5,
    }
  }, active)
}

// Review of 19 Nov, round 4: at 390 px "Regular bills" took two lines in the tab strip.
test.describe('the tab strip @smoke', () => {
  test('keeps each tab on one line, scrolls sideways where they do not fit, and shows the tab chosen', async ({
    page,
  }) => {
    await navigateToRoute(page, 'bills')
    for (const size of SIZES) {
      await page.setViewportSize(size)
      for (const tab of ['calendar', 'subscriptions', 'overview'] as const) {
        const id = `bills-tab-${tab}`
        await expect(page.locator('[data-tour="bills-tabs"]')).toBeVisible()
        const stays = await page.evaluate((tabId) => {
          const strip = document.querySelector<HTMLElement>('[data-tour="bills-tabs"]')!
          strip.scrollLeft = 0
          document.querySelector<HTMLElement>(`[data-test-id="${tabId}"]`)!.click()
          return strip.isConnected
        }, id)
        const where = `${tab} at ${size.width} px`
        expect(stays, `the strip, as ${where} opens`).toBe(true)
        await expect.poll(async () => (await tabStrip(page, id))?.whole, where).toBe(true)
        const strip = (await tabStrip(page, id))!
        for (const each of strip.tabs) expect(each.lines, `${each.text}, ${where}`).toBe(1)
      }
    }
  })
})

// Review of 19 Nov, round 5: the calendar's first load swapped the whole page, the tab strip with
// it, for the page's loading state. Only the calendar's place waits now.
test.describe('the calendar @smoke', () => {
  test('waits for its first month in its own place, with the header and the tab strip on the page', async ({
    page,
  }) => {
    await navigateToRoute(page, 'bills')
    await expect(page.locator('[data-tour="bills-tabs"]')).toBeVisible()
    // The month is held until the page has been looked at, so the wait is on the screen.
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let asked!: () => void
    const asking = new Promise<void>((resolve) => {
      asked = resolve
    })
    await page.route(
      (url) => url.pathname === '/api/bills/calendar',
      async (route) => {
        asked()
        await held
        await route.continue()
      }
    )
    await page.getByTestId('bills-tab-calendar').click()
    await asking

    await expect(page.locator('[data-tour="bills-tabs"]')).toBeVisible()
    await expect(page.getByTestId('bills-header')).toBeVisible()
    await expect(page.getByTestId('bill-calendar-loading')).toBeVisible()

    release()
    await expect(page.getByTestId('bill-calendar-grid')).toBeVisible()
    await expect(page.getByTestId('bill-calendar-loading')).toHaveCount(0)
  })
})
