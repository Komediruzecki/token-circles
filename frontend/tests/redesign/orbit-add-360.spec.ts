import { expect, test } from '@playwright/test'
import { fanSettled, openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * The add button's fan on a 360 px phone, on the pages with adds of their own. The quarter orbit
 * is tuned for 390 px; at 360 it left Add transaction, due left of the button, 74 px for a label
 * that needs 101, and cut it to "Add trans…". Here every label is drawn whole, every chip stays
 * 12 px inside the screen, and no chip touches another or the button.
 *
 * Signed in as the fixture account.
 */

const PAGES = [
  { route: 'people', ready: 'people-header' },
  { route: 'accounts', ready: 'accounts-header' },
  { route: 'bills', ready: 'bills-header' },
]

const fan = (page: Page) => page.getByRole('menu', { name: 'Add' })

interface Part {
  label: string
  cut: number
  pill: { left: number; top: number; right: number; bottom: number }
  disc: { x: number; y: number; r: number }
}

async function openFan(page: Page, route: string, ready: string): Promise<Part[]> {
  await openGate(page)
  await waitForApp(page, route, ready)
  await orbitAdd(page).click()
  await expect(fan(page)).toBeVisible()
  await fanSettled(page)
  return fan(page).evaluate((menu) =>
    [...menu.querySelectorAll('[role="menuitem"]')].map((item) => {
      const label = item.querySelector<HTMLElement>('[data-pill] > span')!
      const pill = item.querySelector('[data-pill]')!.getBoundingClientRect()
      const disc = item.lastElementChild!.getBoundingClientRect()
      return {
        label: label.textContent!.trim(),
        // How much of the label its ellipsis hides: 0 when it is drawn whole.
        cut: label.scrollWidth - label.clientWidth,
        pill: { left: pill.left, top: pill.top, right: pill.right, bottom: pill.bottom },
        disc: { x: disc.left + disc.width / 2, y: disc.top + disc.height / 2, r: disc.width / 2 },
      }
    })
  )
}

const rectsMeet = (a: Part['pill'], b: Part['pill']) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

const discMeetsRect = (d: Part['disc'], r: Part['pill']) => {
  const nx = Math.min(Math.max(d.x, r.left), r.right)
  const ny = Math.min(Math.max(d.y, r.top), r.bottom)
  return Math.hypot(d.x - nx, d.y - ny) < d.r
}

test.describe('the add fan at 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true })

  for (const { route, ready } of PAGES) {
    test(`on ${route}, every label is whole and every chip on the screen`, async ({ page }) => {
      const parts = await openFan(page, route, ready)
      expect(parts.length).toBeGreaterThanOrEqual(2)
      expect(parts.map((p) => p.label)).toContain('Add transaction')
      const button = await orbitAdd(page).boundingBox()
      for (const [i, part] of parts.entries()) {
        expect(part.cut, `"${part.label}" is cut short`).toBeLessThanOrEqual(0)
        expect(
          part.pill.left,
          `"${part.label}" stays 12 px inside the screen`
        ).toBeGreaterThanOrEqual(12)
        expect(part.pill.right).toBeLessThanOrEqual(360)
        // Clear of the button: the disc's centre is further from it than both radii.
        const bx = button!.x + button!.width / 2
        const by = button!.y + button!.height / 2
        expect(Math.hypot(part.disc.x - bx, part.disc.y - by)).toBeGreaterThan(
          part.disc.r + button!.width / 2
        )
        for (const other of parts.slice(i + 1)) {
          expect(rectsMeet(part.pill, other.pill), `${part.label} and ${other.label}`).toBe(false)
          expect(discMeetsRect(other.disc, part.pill), `${part.label} over ${other.label}`).toBe(
            false
          )
          expect(discMeetsRect(part.disc, other.pill), `${other.label} over ${part.label}`).toBe(
            false
          )
        }
      }
      if (route === 'people') {
        await page.screenshot({
          path: process.env.ADD_FAN_SHOT ?? test.info().outputPath('add-fan-360.png'),
        })
      }
    })
  }
})

test.describe('the add fan at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('keeps the quarter orbit where every label fits', async ({ page }) => {
    const parts = await openFan(page, 'bills', 'bills-header')
    await expect(page.getByTestId('orbit-add-fan')).toHaveAttribute('data-layout', 'orbit')
    for (const part of parts) expect(part.cut).toBeLessThanOrEqual(0)
  })
})
