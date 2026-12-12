import { expect, test } from '@playwright/test'
import { groupToken, openGate, railBox, shell } from './rail-phone-helpers'
import type { Page } from '@playwright/test'

/**
 * The Orbit rail on a touch screen wider than a phone, with the gate open. The 76 px rail names a
 * token only on hover or keyboard focus, which a finger never gives, so where `(hover: none)`
 * matches it draws the captioned rail instead: 96 px, 44 px tokens, a caption under each. The pin
 * stays where the 76 px rail has it (1024 px and up). Chromium's touch emulation answers
 * `(hover: none)`; turning it off stands in for a trackpad attached to the tablet.
 */

const EVERYDAY = ['dashboard', 'transactions', 'categories', 'accounts', 'bills', 'progress']

/** Each everyday token's height, and where its caption sits against its disc. */
const captions = (page: Page) =>
  page.evaluate((ids) => {
    return ids.map((id) => {
      const token = document.querySelector(`[data-layout] [data-test-id="nav-link-${id}"]`)!
      const disc = token.querySelector('[class*="_disc_"]')!.getBoundingClientRect()
      const pill = token.querySelector('[class*="_pill_"]') as HTMLElement
      const cs = window.getComputedStyle(pill)
      const p = pill.getBoundingClientRect()
      return {
        id,
        height: token.getBoundingClientRect().height,
        disc: disc.width,
        opacity: cs.opacity,
        under: p.top >= disc.bottom - 0.5,
        fontSize: parseFloat(cs.fontSize),
      }
    })
  }, EVERYDAY)

for (const viewport of [
  { width: 1180, height: 820 },
  { width: 1366, height: 1024 },
]) {
  test.describe(`a touch tablet in landscape, ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test(`draws the captioned rail where a hovering pointer gets the 76 px rail${viewport.width === 1180 ? ' @smoke' : ''}`, async ({
      page,
    }) => {
      await openGate(page)
      await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
      await expect(railBox(page)).toHaveAttribute('data-layout', 'captioned')
      await expect(page.locator('main')).toHaveCSS('margin-left', '96px')
      expect((await railBox(page).boundingBox())?.width).toBe(96)
      const railRect = (await railBox(page).boundingBox())!
      for (const token of await captions(page)) {
        expect(token.height, token.id).toBeGreaterThanOrEqual(44)
        expect(token.disc, token.id).toBe(44)
        // The name is there without a hover, under the disc, never under 12 px.
        expect(token.opacity, token.id).toBe('1')
        expect(token.under, token.id).toBe(true)
        expect(token.fontSize, token.id).toBeGreaterThanOrEqual(12)
      }
      // Captions stay at least 8 px inside both edges and group dots sit at least 4 px off their disc.
      const spacing = await page.evaluate(() => {
        const rail = document.querySelector('[data-layout="captioned"]') as HTMLElement
        const r = rail.getBoundingClientRect()
        const txPill = rail.querySelector(
          '[data-test-id="nav-link-transactions"] [class*="_pill_"]'
        ) as HTMLElement
        const range = document.createRange()
        range.selectNodeContents(txPill)
        const textBox = range.getBoundingClientRect()
        const satGaps = [...rail.querySelectorAll('button[aria-controls^="rail-group-"]')].flatMap(
          (btn) => {
            const disc = (
              btn.querySelector('[class*="_disc_"]') as HTMLElement
            ).getBoundingClientRect()
            const cx = disc.x + disc.width / 2
            const cy = disc.y + disc.height / 2
            return [...btn.querySelectorAll('[data-sat]')].map((sat) => {
              const s = sat.getBoundingClientRect()
              return (
                Math.hypot(s.x + s.width / 2 - cx, s.y + s.height / 2 - cy) -
                disc.width / 2 -
                s.width / 2
              )
            })
          }
        )
        return {
          leftGap: textBox.left - r.left,
          rightGap: r.right - textBox.right,
          truncated: txPill.scrollWidth > txPill.clientWidth + 1,
          minSatGap: Math.min(...satGaps),
        }
      })
      expect(railRect.width).toBe(96)
      expect(spacing.truncated).toBe(false)
      expect(spacing.leftGap).toBeGreaterThanOrEqual(8)
      expect(spacing.rightGap).toBeGreaterThanOrEqual(8)
      expect(spacing.minSatGap).toBeGreaterThanOrEqual(4)
      // A tap opens a group, as on the captioned rail of a narrower tablet.
      await groupToken(page, 'reports').tap()
      await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'true')
      await page.locator('#rail-group-reports').getByTestId('nav-link-tags').tap()
      await expect(page.getByTestId('nav-link-tags')).toHaveAttribute('aria-current', 'page')
    })

    test('keeps the pin: it opens the rail, and folds it back to the captioned rail', async ({
      page,
    }) => {
      await openGate(page)
      await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
      // Drawn at 24 px, it answers a finger anywhere in a 44 px square around its centre.
      const pin = page.getByRole('button', { name: 'Keep the sidebar open' })
      const box = (await pin.boundingBox())!
      expect(box.width).toBe(24)
      const reach = await pin.evaluate((el, b) => {
        const cx = b.x + b.width / 2
        const cy = b.y + b.height / 2
        return [
          [-21, -21],
          [21, -21],
          [-21, 21],
          [21, 21],
        ].every(([dx, dy]) => el.contains(document.elementFromPoint(cx + dx, cy + dy)))
      }, box)
      expect(reach).toBe(true)
      await pin.tap()
      await expect(shell(page)).toHaveAttribute('data-rail', 'open')
      await expect(page.locator('main')).toHaveCSS('margin-left', '248px')
      await page.getByRole('button', { name: 'Collapse the sidebar' }).tap()
      await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
      await expect(page.locator('main')).toHaveCSS('margin-left', '96px')
    })
  })
}

test.describe('a touch tablet whose pointer changes, 1180 x 820', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })

  test('follows the media query: a trackpad attached gets the 76 px rail, and back', async ({
    page,
  }) => {
    await openGate(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    expect(await page.evaluate(() => window.matchMedia('(hover: none)').matches)).toBe(false)
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect(page.locator('main')).toHaveCSS('margin-left', '76px')
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    expect(await page.evaluate(() => window.matchMedia('(hover: none)').matches)).toBe(true)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(page.locator('main')).toHaveCSS('margin-left', '96px')
  })
})

test.describe('a touch tablet upright, 820 x 1180', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('stays as it was: captioned, with no pin', async ({ page }) => {
    await openGate(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(railBox(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Keep the sidebar open' })).toHaveCount(0)
  })
})
