import { expect, test } from '@playwright/test'
import {
  colourOf,
  contrastOf,
  fanSettled,
  openGate,
  orbitAdd,
  pixelsAt,
  sameColour,
  waitForApp,
} from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * What the open add menu stands on (components/OrbitAdd: .disc and .scrim), read from the pixels the
 * browser draws, on a phone and a wide screen in all four themes:
 *
 * - every choice lies inside the button's grown disc, and its word reads there at 7:1 or more;
 * - the page round the disc is dimmed evenly by the rail's ground, 0.6 of it in a light theme and 0.7
 *   in a dark one;
 * - as the menu shuts, its disc goes back into the button, which looks as it does at rest throughout.
 */

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const
const THEMES = ['dark', 'dusk', 'patina', 'light'] as const

const byId = (page: Page, id: string) => page.getByTestId(id)

async function openMenu(page: Page) {
  await orbitAdd(page).click()
  await expect(page.getByRole('menu', { name: 'Add' })).toBeVisible()
  await fanSettled(page)
}

/** The pointer off the button, and the button done fading back from its hover. */
async function leaveButton(page: Page) {
  await page.mouse.move(2, 2)
  await orbitAdd(page).evaluate((el) =>
    Promise.allSettled(el.getAnimations().map((a) => a.finished))
  )
}

for (const { name, viewport } of SIZES) {
  for (const theme of THEMES) {
    test.describe(`the open add menu on a ${name}, ${theme}`, () => {
      test.use({ viewport })

      test('holds every choice on its disc, where the words read', async ({ page }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills')
        await openMenu(page)
        const drawn = await byId(page, 'orbit-add-fan').evaluate((fan) => {
          const disc = fan.querySelector('[data-test-id="orbit-add-disc"]')!.getBoundingClientRect()
          return {
            x: disc.left + disc.width / 2,
            y: disc.top + disc.height / 2,
            r: disc.width / 2,
            rows: [...fan.querySelectorAll('[role="menuitem"]')].map((row) => {
              const box = row.getBoundingClientRect()
              const label = row.querySelector('[data-label]')!
              const word = label.getBoundingClientRect()
              return {
                name: label.textContent!.trim(),
                ink: window.getComputedStyle(label).color,
                // The middle of its far corner, and that corner's radius.
                end: {
                  x: box.left + parseFloat(window.getComputedStyle(row).borderTopLeftRadius),
                  y: box.top + parseFloat(window.getComputedStyle(row).borderTopLeftRadius),
                  r: parseFloat(window.getComputedStyle(row).borderTopLeftRadius),
                },
                corners: [
                  [word.left, word.top],
                  [word.left, word.bottom],
                  [word.right, word.top],
                  [word.right, word.bottom],
                ],
              }
            }),
          }
        })
        expect(drawn.rows).toHaveLength(3)
        await page.addStyleTag({
          content: '[data-test-id="orbit-add-menu"] { visibility: hidden !important }',
        })
        const [disc] = await pixelsAt(page, [[drawn.x, drawn.y - viewport.height * 0.06]])
        for (const row of drawn.rows) {
          const reach = Math.hypot(row.end.x - drawn.x, row.end.y - drawn.y) + row.end.r
          expect(reach, `${row.name} inside the disc`).toBeLessThan(drawn.r)
          const ink = await colourOf(page, row.ink)
          for (const ground of await pixelsAt(page, row.corners)) {
            expect(sameColour(ground, disc, 2), `${row.name} stands on ${ground}`).toBe(true)
            expect(contrastOf(ink, ground), row.name).toBeGreaterThanOrEqual(7)
          }
        }
      })

      test('dims the page round it evenly', async ({ page }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills')
        // A white sheet over the page and under the menu: what is left of its light is the dimming.
        await page.addStyleTag({
          content:
            'html::after { content: ""; position: fixed; inset: 0; z-index: 105; background: #fff; pointer-events: none }',
        })
        await openMenu(page)
        const { width, height } = viewport
        const [r, g, b] = await colourOf(
          page,
          await page.evaluate(() => {
            const root = document.documentElement
            return window
              .getComputedStyle(root)
              .getPropertyValue(root.dataset.scheme === 'light' ? '--bg' : '--sidebar-bg')
              .trim()
          })
        )
        // The page goes back into its own ground, all but closed over it.
        const share = 0.93
        const dimmed = [r, g, b].map((v) => 255 * (1 - share) + v * share)
        const points = [
          [4, 4],
          [width / 2, 4],
          [width - 4, 4],
          [4, height / 2],
          [4, height - 4],
        ]
        for (const [i, seen] of (await pixelsAt(page, points)).entries()) {
          expect(
            sameColour(seen, [dimmed[0], dimmed[1], dimmed[2], 1], 3),
            `${points[i]}: ${seen}`
          ).toBe(true)
        }
      })

      test('goes back into the button, which looks as it does at rest all the way', async ({
        page,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills')
        const box = (await orbitAdd(page).boundingBox())!
        const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
        // Clear of the glyph, which turns.
        const spots = [0, 45, 90, 135, 180, 225, 270, 315].map((turn) => [
          cx + Math.cos((turn * Math.PI) / 180) * (box.width / 2 - 5),
          cy + Math.sin((turn * Math.PI) / 180) * (box.width / 2 - 5),
        ])
        await leaveButton(page)
        const rest = await pixelsAt(page, spots)
        await openMenu(page)
        await leaveButton(page)
        // Halfway through shutting, held there.
        await orbitAdd(page).evaluate((el) => {
          const realTimeout = window.setTimeout.bind(window)
          window.setTimeout = (() => 0) as unknown as typeof window.setTimeout
          try {
            ;(el as HTMLButtonElement).click()
          } finally {
            window.setTimeout = realTimeout
          }
          const fan = document.querySelector('[data-test-id="orbit-add-fan"]')!
          for (const animation of fan.getAnimations({ subtree: true })) {
            animation.pause()
            animation.currentTime = Number(animation.effect?.getComputedTiming().duration ?? 0) / 2
          }
        })
        await expect(byId(page, 'orbit-add-fan')).toHaveAttribute('data-state', 'closing')
        for (const [i, seen] of (await pixelsAt(page, spots)).entries()) {
          expect(sameColour(seen, rest[i], 2), `${seen} against ${rest[i]} at rest`).toBe(true)
        }
      })
    })
  }
}
