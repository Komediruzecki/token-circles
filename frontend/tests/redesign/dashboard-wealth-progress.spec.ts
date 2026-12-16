import { expect, test } from '@playwright/test'
import { CIRCLE_NAMES } from '../../../shared/guidance/circles'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Redesigned Dashboard Wealth, Progress, and Header Panels (PR 6, behind core/redesignGate.ts).
 * Verifies savings-gauge hooks in Wealth, real CIRCLE_NAMES and 34 ACHIEVEMENTS with zero
 * "points"/"level" copy in Progress, keyboard open/close of panels, no bell dot, and panel
 * non-overlap with the add button at 1440x700 and 390x664.
 */

test.describe('redesigned dashboard wealth, progress, and header panels', () => {
  test('renders Wealth with savings-gauge hooks and Progress with real circles and 34 badges', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    // Wealth preset
    await page.getByTestId('dashboard-focus-wealth').click()
    await expect(page.getByTestId('dashboard-wealth-view')).toBeVisible()
    await expect(page.getByTestId('wealth-networth-card')).toBeVisible()
    await expect(page.getByTestId('wealth-accounts-card')).toBeVisible()
    await expect(page.getByTestId('savings-gauge')).toBeVisible()
    await expect(page.getByTestId('wealth-holdings-card')).toBeVisible()

    // Progress preset
    await page.getByTestId('dashboard-focus-progress').click()
    await expect(page.getByTestId('dashboard-progress-view')).toBeVisible()
    await expect(page.getByTestId('progress-circles-card')).toBeVisible()

    for (const num of [1, 2, 3, 4, 5, 6, 7] as const) {
      await expect(page.getByTestId(`progress-circle-${num}`)).toContainText(CIRCLE_NAMES[num])
    }

    const badgeCount = await page.locator('[data-test-id^="progress-badge-"]').count()
    expect(badgeCount).toBe(34)

    // No fabricated "points" or "level" copy anywhere in Progress.
    const progressText = (
      (await page.getByTestId('dashboard-progress-view').textContent()) ?? ''
    ).toLowerCase()
    expect(progressText).not.toMatch(/\bpoints?\b/)
    expect(progressText).not.toMatch(/\blevels?\b/)
  })

  test('opens and closes header panels by keyboard, clears the activity unread dot, and clears the add button at 1440x700 and 390x664', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1440, height: 700 })
    await waitForApp(page, 'dashboard')

    // Opening the Activity panel and clicking Mark all read (when unread items exist) clears the bell dot.
    await page.getByTestId('dashboard-activity').click()
    await expect(page.getByTestId('dashboard-panel-activity')).toBeVisible()
    const markAllRead = page.getByTestId('activity-mark-all-read')
    if (await markAllRead.isVisible()) {
      await markAllRead.click()
      await expect(markAllRead).toHaveCount(0)
    }
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-panel-activity')).toHaveCount(0)
    if ((await page.getByTestId('dashboard-activity-dot').count()) > 0) {
      await page.getByTestId('dashboard-activity').click()
      await expect(markAllRead).toBeVisible()
      await markAllRead.click()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('dashboard-panel-activity')).toHaveCount(0)
    }
    await expect(page.getByTestId('dashboard-activity-dot')).toHaveCount(0)

    const viewports = [
      { width: 1440, height: 700 },
      { width: 390, height: 664 },
    ] as const

    for (const vp of viewports) {
      await page.setViewportSize(vp)
      if (vp.width <= 768) {
        await expect(page.getByTestId('strip-profile-btn')).toBeVisible()
      } else {
        await expect(page.getByTestId('strip-profile-btn')).toHaveCount(0)
      }

      for (const panel of [
        { trigger: 'dashboard-search', panel: 'dashboard-panel-search' },
        { trigger: 'dashboard-activity', panel: 'dashboard-panel-activity' },
        { trigger: 'dashboard-views', panel: 'dashboard-panel-views' },
      ] as const) {
        const trigger = page.getByTestId(panel.trigger)
        await trigger.focus()
        await page.keyboard.press('Enter')

        const panelLoc = page.getByTestId(panel.panel)
        await expect(panelLoc).toBeVisible()

        // Confirm panel box never overlaps #orbit-add-btn.
        const overlap = await page.evaluate((panelTestId) => {
          const panelEl = document.querySelector(`[data-test-id="${panelTestId}"]`)
          const addBtn =
            document.getElementById('orbit-add-btn') ??
            document.querySelector('[data-test-id="quick-add-btn"]')
          if (!panelEl || !addBtn) return false
          const p = panelEl.getBoundingClientRect()
          const a = addBtn.getBoundingClientRect()
          if (a.width === 0 || a.height === 0) return false
          return !(p.right <= a.left || p.left >= a.right || p.bottom <= a.top || p.top >= a.bottom)
        }, panel.panel)
        expect(overlap, `${panel.panel} at ${vp.width}x${vp.height}`).toBe(false)

        // Escape closes and returns focus to trigger button.
        await page.keyboard.press('Escape')
        await expect(panelLoc).toHaveCount(0)
        await expect(trigger).toBeFocused()
      }
    }
  })
})
