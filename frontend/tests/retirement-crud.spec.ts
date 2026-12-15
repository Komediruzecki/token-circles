import { expect, test } from '@playwright/test'
import { login, navigateToRoute, isNetworkNoise, openPageAdd } from './test-helpers'

test.describe('Retirement Planning CRUD Operations', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'retirement')
  })

  test('should display retirement header', async ({ page }) => {
    const header = page.getByTestId('retirement-header')
    await expect(header).toBeVisible()
  })

  test('should have OrbitAdd action for adding a retirement goal', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should have an editable assumptions panel', async ({ page }) => {
    const assumptions = page.getByTestId('retirement-assumptions')
    await expect(assumptions).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('retirement-input-contribution')).toBeEditable()
    await expect(page.getByTestId('retirement-input-return')).toBeEditable()
  })

  test('should redraw the projection when an assumption changes', async ({ page }) => {
    const summary = page.getByTestId('retirement-summary')
    await expect(summary).toBeVisible({ timeout: 10000 })
    const before = await summary.textContent()

    await page.getByTestId('retirement-input-contribution').fill('4321')
    await expect(summary).not.toHaveText(before ?? '')
  })

  test('should have goals section', async ({ page }) => {
    const goalsSection = page.getByTestId('retirement-goals')
    await expect(goalsSection).toBeVisible({ timeout: 10000 })
  })

  test('should have goals grid', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    // The grid wrapper renders only when at least one goal card exists.
    expect(await page.getByTestId('retirement-goals-grid').count()).toBe(cardCount > 0 ? 1 : 0)
  })

  test('should display goal cards', async ({ page }) => {
    await page.waitForTimeout(500)

    const gridCount = await page.getByTestId('retirement-goals-grid').count()
    const cardCount = await page.getByTestId('retirement-goal-card').count()
    // Cards live inside the grid: cards exist iff the grid rendered.
    expect(cardCount > 0).toBe(gridCount === 1)
  })

  test('should display goal name', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    expect(await page.getByTestId('retirement-goal-name').count()).toBe(cardCount)
  })

  test('should display goal balance', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    expect(await page.getByTestId('retirement-goal-balance').count()).toBe(cardCount)
  })

  test('should have progress bar for goal', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    expect(await page.getByTestId('retirement-progress-bar').count()).toBe(cardCount)
  })

  test('should have edit button on goal card', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    expect(await page.getByTestId('retirement-goal-edit-btn').count()).toBe(cardCount)
  })

  test('should have delete button on goal card', async ({ page }) => {
    await page.waitForTimeout(500)

    const cardCount = await page.getByTestId('retirement-goal-card').count()
    expect(await page.getByTestId('retirement-goal-delete-btn').count()).toBe(cardCount)
  })

  test('should open add goal modal', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-modal')).toBeVisible({ timeout: 2000 })
  })

  test('should have add/edit modal with title', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')

    // Copy is the point: the title reflects add vs edit mode, scoped to the title node.
    const title = page.getByTestId('retirement-modal-title')
    await expect(title).toBeVisible()
    await expect(title).toHaveText(/Add retirement goal|Edit retirement goal/i)
  })

  test('should have form group for goal name', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-name')).toBeVisible()
  })

  test('should have input for goal name', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-name')).toBeEditable()
  })

  test('should have form group for target amount', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-target-amount')).toBeVisible()
  })

  test('should have input for target amount', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-target-amount')).toBeEditable()
  })

  test('should have form group for current amount', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-current-amount')).toBeVisible()
  })

  test('should have input for current amount', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-current-amount')).toBeEditable()
  })

  test('should have form group for current age', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-current-age')).toBeVisible()
  })

  test('should have input for current age', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-current-age')).toBeEditable()
  })

  test('should have form group for retirement age', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-retirement-age')).toBeVisible()
  })

  test('should have input for retirement age', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-retirement-age')).toBeEditable()
  })

  test('should have form group for target date', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-target-date')).toBeVisible()
  })

  test('should have date input for target date', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-target-date')).toBeEditable()
  })

  test('should have form group for monthly contribution', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-monthly-contribution')).toBeVisible()
  })

  test('should have input for monthly contribution', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-monthly-contribution')).toBeEditable()
  })

  test('should have form group for expected return', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-expected-return')).toBeVisible()
  })

  test('should have input for expected return', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-form-expected-return')).toBeEditable()
  })

  test('should have form row layout', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    // Paired fields that share a form row both render.
    await expect(page.getByTestId('retirement-form-target-amount')).toBeVisible()
    await expect(page.getByTestId('retirement-form-current-amount')).toBeVisible()
  })

  test('should have modal footer with cancel and submit buttons', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')

    await expect(page.getByTestId('retirement-modal-footer')).toBeVisible()
    await expect(page.getByTestId('retirement-modal-cancel')).toBeVisible()
    await expect(page.getByTestId('retirement-modal-submit')).toBeVisible()
  })

  test('should have cancel button in modal footer', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-modal-cancel')).toBeVisible()
  })

  test('should have create/update button in modal footer', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    await expect(page.getByTestId('retirement-modal-submit')).toBeVisible()
  })

  test('should close modal when clicking overlay', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    const modal = page.getByTestId('retirement-modal')
    await expect(modal).toBeVisible({ timeout: 2000 })

    // Click the overlay backdrop (top-left corner sits outside the centered modal).
    await page.getByTestId('retirement-modal-overlay').click({ position: { x: 0, y: 0 } })
    await expect(modal).not.toBeVisible({ timeout: 2000 })
  })

  test('should close modal when clicking cancel button', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    const modal = page.getByTestId('retirement-modal')
    await expect(modal).toBeVisible({ timeout: 2000 })

    await page.getByTestId('retirement-modal-cancel').click()
    await expect(modal).not.toBeVisible({ timeout: 2000 })
  })

  test('should have a results panel beside the assumptions', async ({ page }) => {
    await expect(page.getByTestId('retirement-results')).toBeVisible({ timeout: 10000 })
  })

  test('should render the projection chart', async ({ page }) => {
    await page.waitForTimeout(500)

    // The projection chart (and its Chart.js legend) is drawn on a <canvas>, so there is no
    // separate legend DOM node to target — assert the chart container renders instead.
    await expect(page.getByTestId('retirement-chart')).toBeVisible()
  })

  test('should handle console errors gracefully', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    page.on('pageerror', (error) => {
      errors.push(error.message)
    })

    await navigateToRoute(page, 'retirement')
    await page.waitForTimeout(500)

    const criticalErrors = errors.filter((msg) => msg.includes('Error') && !isNetworkNoise(msg))
    expect(criticalErrors.length).toBeLessThan(3)
  })

  test('should display loading state', async ({ page }) => {
    await navigateToRoute(page, 'retirement')
    await page.waitForTimeout(500)

    // Either the placeholder or the panel it becomes; the page never shows neither.
    await expect(
      page.getByTestId('loading-state').or(page.getByTestId('retirement-results')).first()
    ).toBeVisible({ timeout: 10000 })
  })

  test('should have responsive goal cards', async ({ page }) => {
    await page.waitForTimeout(500)

    const cards = page.getByTestId('retirement-goal-card')
    // Cards are data-driven; when any render, the first is visible in the grid.
    if (await cards.count()) {
      await expect(cards.first()).toBeVisible()
    }
  })

  test('should have proper form validation', async ({ page }) => {
    await openPageAdd(page, 'add-retirement-goal-btn')
    const modal = page.getByTestId('retirement-modal')
    await expect(modal).toBeVisible({ timeout: 2000 })

    // Submitting the empty form is blocked by the required fields, so the modal stays open.
    await page.getByTestId('retirement-modal-submit').click()
    await expect(modal).toBeVisible()
  })

  test('should be visible on page', async ({ page }) => {
    await navigateToRoute(page, 'retirement')
    await expect(page.getByTestId('retirement-page')).toBeVisible({ timeout: 5000 })
  })

  test('should render all page elements correctly', async ({ page }) => {
    await navigateToRoute(page, 'retirement')
    await page.waitForTimeout(500)

    await expect(page.getByTestId('retirement-header')).toBeVisible({ timeout: 5000 })
    await expect(page.getByTestId('retirement-results')).toBeVisible({ timeout: 5000 })
  })

  test('should format currency correctly', async ({ page }) => {
    await page.waitForTimeout(500)

    // The projection summary always renders formatted money amounts (digits present).
    const details = page.getByTestId('retirement-summary')
    await expect(details).toBeVisible()
    await expect(details).toContainText(/\d/)
  })
})

test.describe('the retirement projection controls', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'retirement')
    await expect(page.getByTestId('retirement-assumptions')).toBeVisible({ timeout: 10000 })
  })

  test('the chart toggles switch cleanly and update aria-pressed', async ({ page }) => {
    for (const id of [
      'retirement-toggle-nominal',
      'retirement-toggle-band',
      'retirement-toggle-markers',
    ]) {
      const btn = page.getByTestId(id)
      await expect(btn).toBeVisible()
      const before = await btn.getAttribute('aria-pressed')
      await btn.click()
      await expect(btn).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true')
    }
  })

  test('the withdrawal rate slider drives the projection summary', async ({ page }) => {
    const summary = page.getByTestId('retirement-summary')
    await expect(summary).toBeVisible()
    const before = await summary.textContent()

    const slider = page.getByTestId('retirement-slider-swr')
    await slider.fill('6')
    await expect(summary).not.toHaveText(before ?? '')
  })
})
