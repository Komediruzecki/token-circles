import { expect, test } from '@playwright/test'
import { openGate } from './rail-phone-helpers'

/**
 * Budgets between 769 and 1023 px, a phone held sideways and a tablet held upright. Side by side,
 * Monthly pace got so narrow that its words ran across the ring, and the table's fixed columns left
 * a category two letters.
 */

test.use({ hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } })

for (const viewport of [
  { width: 844, height: 390 },
  { width: 820, height: 1180 },
]) {
  test(`Budgets' words fit at ${viewport.width} x ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await openGate(page, { hash: 'budgets' })
    await expect(page.getByTestId('budgets-allocation-row').first()).toBeVisible({ timeout: 30000 })
    await page.evaluate(() => document.fonts.ready)

    // How far each line's furthest corner stays inside the ring.
    const room = await page.getByTestId('budgets-orbit-card').evaluate((card) => {
      const ring = card.querySelector<SVGCircleElement>('[class*="_orbitInnerTrack_"]')!
      const box = ring.getBoundingClientRect()
      const scale = ring.getScreenCTM()!.a
      const inner =
        box.width / 2 - (parseFloat(window.getComputedStyle(ring).strokeWidth) * scale) / 2
      return [...card.querySelectorAll('[class*="_orbitValue_"], [class*="_orbitSub_"]')].map(
        (line) => {
          const b = line.getBoundingClientRect()
          const x = Math.max(
            ...[b.left, b.right].map((v) => Math.abs(v - box.left - box.width / 2))
          )
          const y = Math.max(
            ...[b.top, b.bottom].map((v) => Math.abs(v - box.top - box.height / 2))
          )
          return inner - Math.hypot(x, y)
        }
      )
    })
    expect(room.length).toBeGreaterThanOrEqual(2)
    expect(Math.min(...room)).toBeGreaterThan(2)

    const cut = await page
      .getByTestId('budget-allocations')
      .evaluate((table) =>
        [...table.querySelectorAll('th, [class*="_allocCatName_"], [class*="_moneyCell_"]')]
          .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
          .map((cell) => cell.textContent)
      )
    expect(cut).toEqual([])
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0)
  })
}
