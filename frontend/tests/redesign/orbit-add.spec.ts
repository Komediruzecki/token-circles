import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { E2E_BASE } from '../test-helpers'
import {
  colourOf,
  fanSettled,
  openGate,
  orbitAdd,
  sameColour,
  shadowsOf,
  waitForApp,
} from './orbit-add-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The add button at the bottom right and its fan, with the redesign gate open
 * (components/OrbitAdd). Signed in as the fixture account, whose seed has accounts, bills and
 * transactions. The fan's chunk is a module of its own on the dev server, so a route on it stands
 * in for a chunk that fails to arrive.
 *
 * Bills has two adds of its own, Accounts one, Transactions none.
 */

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const

const fan = (page: Page) => page.getByRole('menu', { name: 'Add' })
const chip = (page: Page, name: string) => fan(page).getByRole('menuitem', { name })
const quickEntry = (page: Page) => page.getByRole('dialog', { name: 'Add transaction' })

async function expectShut(page: Page) {
  const button = orbitAdd(page)
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(fan(page)).toHaveCount(0)
  await expect(button).toBeFocused()
}

for (const { name, viewport } of SIZES) {
  test.describe(`the add button on a ${name}, ${viewport.width} px`, () => {
    test.use({ viewport })

    test(`opens the fan on Bills and shuts it by every route, focus back on the button @smoke`, async ({
      page,
    }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      const button = orbitAdd(page)
      await expect(button).toHaveAccessibleName('Add')
      await expect(button).toHaveAttribute('aria-haspopup', 'menu')

      // A press: focus lands on the top chip.
      await button.click()
      await expect(button).toHaveAttribute('aria-expanded', 'true')
      await expect(fan(page)).toMatchAriaSnapshot(`
        - menuitem "Add bill"
        - menuitem "Add subscription"
        - menuitem "Add transaction"
      `)
      await expect(chip(page, 'Add bill')).toBeFocused()
      await page.keyboard.press('Escape')
      await expectShut(page)

      // Enter on the button, then Tab out.
      await page.keyboard.press('Enter')
      await expect(chip(page, 'Add bill')).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(chip(page, 'Add subscription')).toBeFocused()
      await page.keyboard.press('Tab')
      await expectShut(page)

      // Space, then a press on the dimmed page.
      await page.keyboard.press('Space')
      await expect(fan(page)).toBeVisible()
      await page.mouse.click(20, 120)
      await expectShut(page)

      // The close.
      await button.click()
      await expect(fan(page)).toBeVisible()
      await button.click()
      await expectShut(page)
    })

    test('walks the chips with the arrow keys and opens the dialog of each', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      const button = orbitAdd(page)

      await button.click()
      await page.keyboard.press('End')
      await expect(chip(page, 'Add transaction')).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('bill-modal-title')).toHaveText('Add Subscription')
      await expect(fan(page)).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('bill-modal')).toHaveCount(0)
      await expect(button).toBeFocused()

      await button.click()
      await chip(page, 'Add bill').click()
      await expect(page.getByTestId('bill-modal-title')).toHaveText('Add Bill')
      await page.keyboard.press('Escape')
      await expect(button).toBeFocused()

      await button.click()
      await chip(page, 'Add transaction').click()
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
    })

    test('on Accounts offers Add account, which opens the account dialog', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'accounts')
      await orbitAdd(page).click()
      await expect(fan(page)).toMatchAriaSnapshot(`
        - menuitem "Add account"
        - menuitem "Add transaction"
      `)
      await fan(page).getByTestId('add-account-btn').click()
      await expect(page.getByTestId('add-account-modal')).toBeVisible()
    })

    test('on Transactions is Add transaction, and opens the quick entry at once', async ({
      page,
    }) => {
      await openGate(page)
      await waitForApp(page, 'transactions')
      const button = orbitAdd(page)
      await expect(button).toHaveAccessibleName('Add transaction')
      await expect(button).not.toHaveAttribute('aria-haspopup')
      await expect(button.locator('[data-sat]')).toHaveCount(0)
      await button.click()
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
      await expect(fan(page)).toHaveCount(0)
    })

    test('keeps every chip on the screen and clear of the next one', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      await orbitAdd(page).click()
      await expect(fan(page)).toBeVisible()
      await fanSettled(page)
      const parts = await fan(page).evaluate((menu) =>
        [...menu.querySelectorAll('[role="menuitem"]')].map((item) => {
          const pill = item.querySelector('[data-pill]')!.getBoundingClientRect()
          const disc = item.lastElementChild!.getBoundingClientRect()
          return {
            pill: { left: pill.left, top: pill.top, bottom: pill.bottom, right: pill.right },
            disc: {
              x: disc.left + disc.width / 2,
              y: disc.top + disc.height / 2,
              r: disc.width / 2,
            },
          }
        })
      )
      expect(parts).toHaveLength(3)
      const touch = viewport.width <= 768
      for (const [i, part] of parts.entries()) {
        expect(part.disc.r * 2).toBe(touch ? 48 : 40)
        expect(part.pill.left, `chip ${i} stays 12 px inside the screen`).toBeGreaterThanOrEqual(12)
        const next = parts[i + 1]
        if (next) {
          // The next disc sits lower and further left; the pill above it keeps 8 px.
          const gap = next.disc.y - next.disc.r - part.pill.bottom
          expect(gap, `chip ${i} to the next disc`).toBeGreaterThanOrEqual(8)
        }
      }
    })

    test('passes axe with the fan open', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      await orbitAdd(page).click()
      await expect(fan(page)).toBeVisible()
      await fanSettled(page)
      await page.addScriptTag({ content: axe.source })
      const violations = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: typeof axe }).axe.run(
          { include: [['[data-test-id="orbit-add-fan"]'], ['[data-test-id="orbit-add-btn"]']] },
          { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }
        )
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)
      })
      expect(violations).toEqual([])
    })
  })
}

test.describe('the add button, wherever the screen', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('stays in the rail navy in the light theme', async ({ page }) => {
    await openGate(page, { theme: 'light' })
    await waitForApp(page, 'bills')
    const button = orbitAdd(page)
    const rest = await button.evaluate((el) => {
      const style = window.getComputedStyle(el)
      const root = window.getComputedStyle(document.documentElement)
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        background: style.backgroundColor,
        accent: root.getPropertyValue('--sidebar-accent').trim(),
        navy: root.getPropertyValue('--sidebar-bg').trim(),
        raise: root.getPropertyValue('--sidebar-raise').trim(),
        shadow: style.boxShadow,
      }
    })
    expect(rest.theme).toBe('light')
    // The rail's lit token: the accent, ringed in 2 px of the rail's navy.
    const accent = await colourOf(page, rest.accent)
    const navy = await colourOf(page, rest.navy)
    expect(accent).toEqual([110, 155, 255, 1])
    expect(navy).toEqual([10, 14, 28, 1])
    expect(sameColour(await colourOf(page, rest.background), accent)).toBe(true)
    const ring = shadowsOf(rest.shadow).find((s) => s.rest === '0px 0px 0px 2px')
    expect(ring).toBeDefined()
    expect(sameColour(await colourOf(page, ring!.colour), navy)).toBe(true)

    // Opened from the keyboard, so the pointer is not resting on the button and its hover look.
    await button.focus()
    await page.keyboard.press('Enter')
    await expect(fan(page)).toBeVisible()
    // The open button and the pills on the rail's raise (once the button's colour has turned).
    // The dimming, in the rail's ground, is measured in orbit-add-backdrop.spec.ts.
    const raise = await colourOf(page, rest.raise)
    expect(raise).toEqual([16, 26, 56, 1])
    const backgroundOf = async (el: Locator) =>
      colourOf(page, await el.evaluate((e) => window.getComputedStyle(e).backgroundColor))
    await expect.poll(async () => sameColour(await backgroundOf(button), raise)).toBe(true)
    await expect
      .poll(async () =>
        sameColour(await backgroundOf(fan(page).locator('[data-pill]').first()), raise)
      )
      .toBe(true)
    // Open, the accent ring inside and the accent's glow under it, as drawn: the same azure as
    // the resting button, never a deeper blue.
    const openLook = async () => {
      const shadows = shadowsOf(
        await button.evaluate((el) => window.getComputedStyle(el).boxShadow)
      )
      return Promise.all(
        shadows.map(async ({ colour, rest }) => ({ colour: await colourOf(page, colour), rest }))
      )
    }
    await expect
      .poll(async () => {
        const look = await openLook()
        const ring = look.find((s) => s.rest.endsWith('inset'))
        const glow = look.find((s) => !s.rest.endsWith('inset'))
        return [
          ring?.rest,
          ring && sameColour(ring.colour, [accent[0], accent[1], accent[2], 1]),
          glow?.rest,
          glow && sameColour(glow.colour, [accent[0], accent[1], accent[2], 0.6]),
        ]
      })
      .toEqual(['0px 0px 0px 1.5px inset', true, '0px 10px 26px -8px', true])
  })

  test('leaves the period alone while the fan has the arrow keys', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    const hash = () => page.evaluate(() => window.location.hash)
    const before = await hash()
    await orbitAdd(page).click()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    expect(await hash()).toBe(before)
    await expect(chip(page, 'Add subscription')).toBeFocused()
  })

  test('puts the passkey offer aside while the fan is open, and back after', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('fm:offer-passkey', '1')
    })
    await page.route('**/api/auth/passkeys', (route) => route.fulfill({ json: { passkeys: [] } }))
    await openGate(page)
    await waitForApp(page, 'bills')
    const offer = page.getByTestId('passkey-nudge')
    await expect(offer).toBeVisible()
    await orbitAdd(page).click()
    await expect(fan(page)).toBeVisible()
    await expect(offer).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(offer).toBeVisible()
  })

  test('with the fan chunk failing, the quick-add button stands in on every page @smoke', async ({
    page,
  }) => {
    const asked: string[] = []
    await page.route(
      /\/(?:OrbitAdd\/OrbitAdd\.tsx(?:\?|$)|assets\/OrbitAdd-[\w-]+\.js$)/,
      (route) => {
        asked.push(route.request().url())
        return route.abort()
      }
    )
    await openGate(page)
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('bills-header')).toBeVisible({ timeout: 30000 })
    // The app asked for the chunk and was refused: asked once the request has gone out, which can
    // be after the page's own header has drawn.
    await expect.poll(() => asked.length).toBeGreaterThan(0)

    // No crash screen: the app is there, and so is a button where the add button would be.
    await expect(page.getByTestId('app-shell')).toBeVisible()
    const stand = page.getByRole('button', { name: 'Quick add entry' })
    await expect(stand).toBeVisible()
    await expect(orbitAdd(page)).toHaveCount(0)
    await stand.click()
    await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
    await quickEntry(page).getByRole('button', { name: 'Close' }).click()
    await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')

    await page.evaluate(() => {
      window.location.hash = 'accounts'
    })
    await expect(page.getByTestId('accounts-header')).toBeVisible({ timeout: 30000 })
    await stand.click()
    await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
  })
})
