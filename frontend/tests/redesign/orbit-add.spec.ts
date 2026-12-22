import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { E2E_BASE } from '../test-helpers'
import {
  accountsAddStep,
  centreInside,
  colourOf,
  fanSettled,
  openGate,
  orbitAdd,
  sameColour,
  shadowsOf,
  tourHighlight,
  waitForApp,
} from './orbit-add-helpers'
import type { Locator, Page } from '@playwright/test'
import type { Rgba } from './orbit-add-helpers'

/**
 * The add button at the bottom right and its fan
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
    await quickEntry(page).getByRole('button', { name: 'Close' }).click()
    await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')

    // The page's own add is drawn again, in its header, and opens the account dialog.
    const ownAdd = page.locator('main [data-test-id="add-account-btn"]')
    await expect(ownAdd).toBeVisible()
    await ownAdd.click()
    const dialog = page.getByTestId('add-account-modal')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // And the Accounts tour's step on adding an account points at it, in its own words.
    // Both read again until they agree: the page may still be scrolling from the step before.
    const { card } = await accountsAddStep(page)
    await expect(card).not.toContainText('Press the add button')
    await expect
      .poll(async () =>
        centreInside(await ownAdd.boundingBox(), await tourHighlight(page).boundingBox())
      )
      .toBe(true)
  })
})

test.describe('the add button on a phone with a home indicator (a 34 px bottom inset)', () => {
  // viewport-fit=cover runs the page under an iPhone's home indicator; controls belong above it.
  // Chromium's inset override stands in for the phone, as in menu-button-clearance.spec.ts.
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: {
        top: 47,
        topMax: 47,
        left: 0,
        leftMax: 0,
        bottom: 34,
        bottomMax: 34,
        right: 0,
        rightMax: 0,
      },
    })
  })

  test('stands on the inset where the quick-add button stood, and opens its fan round itself', async ({
    page,
  }) => {
    // The fan's chunk is held back until the quick-add button has been measured in its place.
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(/\/OrbitAdd\/OrbitAdd\.tsx(?:\?|$)/, async (route) => {
      await released
      await route.continue()
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('bills-header')).toBeVisible({ timeout: 30000 })
    const stand = page.getByRole('button', { name: 'Quick add entry' })
    await expect(stand).toBeVisible()
    const held = (await stand.boundingBox())!
    // 16 px off the bottom on a phone, counted from the top of the inset.
    expect(844 - (held.y + held.height)).toBe(34 + 16)

    release()
    const button = orbitAdd(page)
    await expect(button).toBeVisible({ timeout: 30000 })
    await expect(stand).toHaveCount(0)
    expect(await button.boundingBox()).toEqual(held)

    await button.click()
    await expect(fan(page)).toBeVisible()
    await fanSettled(page)
    const centre = { x: held.x + held.width / 2, y: held.y + held.height / 2 }
    const parts = await page.getByTestId('orbit-add-fan').evaluate((root) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom }
      }
      const style = window.getComputedStyle(root)
      const soft = root.querySelector('[data-test-id="orbit-add-soft-focus"]')
      return {
        r: parseFloat(style.getPropertyValue('--r')),
        fy: parseFloat(style.getPropertyValue('--fy')),
        menu: box(root.querySelector('[data-test-id="orbit-add-menu"]')!),
        // The orbit's ring: the one part drawn with no test id of its own.
        line: box(root.querySelector(':scope > div:not([data-test-id])')!),
        discs: [...root.querySelectorAll('[role="menuitem"]')].map((item) =>
          box(item.lastElementChild!)
        ),
        soft: soft
          ? {
              ...box(soft),
              right: soft.getBoundingClientRect().right,
              mask: window.getComputedStyle(soft).maskImage,
            }
          : null,
      }
    })
    // Every part of the open fan is centred on the button, the inset counted as the button counts it.
    for (const [name, part] of [
      ['the menu', parts.menu],
      ['the orbit line', parts.line],
    ] as const) {
      expect(part.x, `${name} across`).toBeCloseTo(centre.x, 0)
      expect(part.y, `${name} down`).toBeCloseTo(centre.y, 0)
    }
    expect(parts.discs).toHaveLength(3)
    for (const [i, disc] of parts.discs.entries()) {
      expect(
        Math.hypot(disc.x - centre.x, disc.y - centre.y),
        `disc ${i} on the orbit`
      ).toBeCloseTo(parts.r, 0)
    }
    // The soft focus reaches from the bottom of the screen to --fy above the button's centre, and
    // its mask is centred on the button.
    const soft = parts.soft
    if (soft) {
      expect(soft.bottom).toBeCloseTo(844, 0)
      expect(soft.top).toBeCloseTo(Math.max(0, centre.y - parts.fy), 0)
      const at = /at calc\(100% - ([\d.]+)px\) calc\(100% - ([\d.]+)px\)/.exec(soft.mask)
      expect(at, `the mask's centre in ${soft.mask.slice(0, 120)}`).not.toBeNull()
      expect(soft.right - Number(at![1]), 'the mask across').toBeCloseTo(centre.x, 0)
      expect(soft.bottom - Number(at![2]), 'the mask down').toBeCloseTo(centre.y, 0)
    }
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`dims the top inset with the rest of the page while the fan is open and shutting, ${theme} theme`, async ({
      page,
    }) => {
      await openGate(page, { theme })
      await waitForApp(page, 'bills')
      /** The drawn colour at (195, y), read from a screenshot in CSS pixels. */
      const drawnAt = async (ys: number[]) => {
        const shot = await page.screenshot({ animations: 'allow', caret: 'hide', scale: 'css' })
        const helper = await page.context().newPage()
        try {
          return await helper.evaluate(
            async ([b64, ys]) => {
              const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
              const bitmap = await window.createImageBitmap(
                new Blob([bytes], { type: 'image/png' })
              )
              const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
              const ctx = canvas.getContext('2d')!
              ctx.drawImage(bitmap, 0, 0)
              return ys.map((y) => Array.from(ctx.getImageData(195, y, 1, 1).data.slice(0, 3)))
            },
            [shot.toString('base64'), ys] as const
          )
        } finally {
          await helper.close()
        }
      }
      // At rest the top inset is the page's ground behind the status bar (index.css, body::before).
      const ground = await colourOf(
        page,
        await page.evaluate(() =>
          window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
        )
      )
      // Just under the inset, the page's own ground (the dark theme's glow is brightest up there).
      const [restTop, restBelow] = await drawnAt([10, 50])
      expect(sameColour([...restTop, 1] as Rgba, ground)).toBe(true)

      await orbitAdd(page).click()
      await expect(fan(page)).toBeVisible()
      await fanSettled(page)
      await page.evaluate(async () => {
        const ending = document
          .getAnimations()
          .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        await Promise.allSettled(ending.map((a) => a.finished))
      })
      /** The largest channel difference between two drawn colours. */
      const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
      const restBand = apart(restTop, restBelow)

      // Open: the inset is dimmed with the page, and runs on into the ground below it with no band.
      const [top, below] = await drawnAt([10, 50])
      expect(apart(top, below), `open: ${top} against ${below}`).toBeLessThanOrEqual(2)
      expect(sameColour([...top, 1] as Rgba, ground), 'open: dimmed').toBe(false)

      // Shut from the button and held half way: the fades paused there (the strip's own among
      // them), and the timer that ends the fade held back until the shot is taken. The inset is
      // still under the dimming, and shows no more of a band than it does at rest.
      await orbitAdd(page).evaluate((el) => {
        const realTimeout = window.setTimeout.bind(window)
        window.setTimeout = (() => 0) as unknown as typeof window.setTimeout
        try {
          ;(el as HTMLButtonElement).click()
        } finally {
          window.setTimeout = realTimeout
        }
        for (const animation of document.getAnimations()) {
          const duration = Number(animation.effect?.getComputedTiming().duration ?? 0)
          animation.pause()
          animation.currentTime = duration / 2
        }
      })
      await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
      const [halfTop, halfBelow] = await drawnAt([10, 50])
      expect(sameColour([...halfTop, 1] as Rgba, ground), 'shutting: still dimmed').toBe(false)
      expect(
        apart(halfTop, halfBelow),
        `shutting: ${halfTop} against ${halfBelow}`
      ).toBeLessThanOrEqual(restBand)
    })
  }
})

/**
 * Let the app's badge evaluation finish, then clear the toasts it raised, as a11y-phone.spec.ts
 * does: on a fresh database the fixture earns its badges on the first page it opens.
 */
async function noToasts(page: Page) {
  await page.evaluate(
    async ([badgesPath, toastsPath]) => {
      type Badges = { refreshAchievements: () => Promise<unknown> }
      type Toasts = { toasts: () => { id: number }[]; removeToast: (id: number) => void }
      await ((await import(/* @vite-ignore */ badgesPath)) as Badges).refreshAchievements()
      const store = (await import(/* @vite-ignore */ toastsPath)) as Toasts
      for (const item of store.toasts()) store.removeToast(item.id)
    },
    ['/src/core/achievementsStore.ts', '/src/core/toastStore.ts']
  )
  await expect(toasts(page)).toHaveCount(0)
}

const toasts = (page: Page) => page.getByRole('region', { name: 'Notifications' }).locator('> *')

/** A toast from the app's own store, through the dev server's module graph, up for a minute. */
async function raiseToast(page: Page, message: string) {
  await page.evaluate(
    async ([path, message]) => {
      type Store = { addToast: (message: string, type: string, opts: object) => void }
      const store = (await import(/* @vite-ignore */ path)) as Store
      store.addToast(message, 'success', { durationMs: 60_000 })
    },
    ['/src/core/toastStore.ts', message] as const
  )
}

test.describe('the add button on a phone, with toasts up', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('while the fan is open, the toasts go where a dialog puts them, clear of every chip', async ({
    page,
  }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await noToasts(page)
    await raiseToast(page, 'Bill saved')
    await orbitAdd(page).click()
    await expect(fan(page)).toBeVisible()
    await raiseToast(page, 'Subscription saved')
    await expect(toasts(page)).toHaveCount(2)
    await fanSettled(page)

    const drawn = await page.evaluate(() => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      }
      const container = document.querySelector('[role="region"][aria-label="Notifications"]')!
      const items = [
        ...document.querySelectorAll('[data-test-id="orbit-add-menu"] [role="menuitem"]'),
      ]
      return {
        container: box(container),
        toasts: [...container.children].map(box),
        chips: items.map((item) => {
          const shown = (el: Element) => {
            const r = el.getBoundingClientRect()
            const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            return at !== null && item.contains(at)
          }
          const pill = item.querySelector('[data-pill]')!
          const disc = item.lastElementChild!
          return {
            name: item.textContent?.trim() ?? '',
            parts: [box(pill), box(disc)],
            shown: shown(pill) && shown(disc),
          }
        }),
      }
    })
    expect(drawn.chips).toHaveLength(3)
    for (const chip of drawn.chips) {
      expect(chip.shown, `${chip.name} is drawn over whatever lies under it`).toBe(true)
      for (const part of chip.parts) {
        for (const [i, toast] of drawn.toasts.entries()) {
          const apart =
            toast.bottom <= part.top ||
            toast.top >= part.bottom ||
            toast.right <= part.left ||
            toast.left >= part.right
          expect(apart, `toast ${i} and ${chip.name}`).toBe(true)
        }
      }
    }

    // Where a dialog puts them: the quick entry, opened from the fan.
    await chip(page, 'Add transaction').click()
    await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
    await expect(toasts(page)).toHaveCount(2)
    const underDialog = await page
      .getByRole('region', { name: 'Notifications' })
      .evaluate((el) => el.getBoundingClientRect().top)
    expect(drawn.container.top).toBeCloseTo(underDialog, 0)
  })
})

/** Focus on nothing in particular, as after a press on something that takes no focus. */
async function restFocus(page: Page) {
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
}

/** Is the quick entry open? Shut, it stays in the page without aria-modal. */
async function quickEntryOpen(page: Page) {
  return (await quickEntry(page).getAttribute('aria-modal')) === 'true'
}

test.describe('the add fan and the quick entry, one at a time', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('Escape shuts the fan wherever focus is, and focus goes back to the button', async ({
    page,
  }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await expect(fan(page)).toBeVisible()
    await restFocus(page)
    await page.keyboard.press('Escape')
    await expectShut(page)
  })

  test('T with the fan open does what Add transaction does, from the fan and from outside it', async ({
    page,
  }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    for (const where of ['in the fan', 'outside the fan']) {
      await orbitAdd(page).click()
      await expect(fan(page)).toBeVisible()
      if (where === 'outside the fan') await restFocus(page)
      await page.keyboard.press('t')
      await expect(quickEntry(page), where).toHaveAttribute('aria-modal', 'true')
      await expect(orbitAdd(page), where).toHaveAttribute('aria-expanded', 'false')
      await expect(fan(page), where).toHaveCount(0)
      await quickEntry(page).getByRole('button', { name: 'Close' }).click()
      await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')
    }
  })

  test('N with the fan open shuts it, with focus outside the fan too', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await expect(fan(page)).toBeVisible()
    await restFocus(page)
    await page.keyboard.press('n')
    await expectShut(page)
    expect(await quickEntryOpen(page)).toBe(false)
  })

  test('the command bar shuts the fan as it opens', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await expect(fan(page)).toBeVisible()
    await page.keyboard.press('Control+k')
    await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(fan(page)).toHaveCount(0)
  })

  test("a press on a toast's action with the fan open runs the action and shuts the fan", async ({
    page,
  }) => {
    await pressToastOverFan(page, () => page.getByRole('button', { name: 'Undo' }).click())
    // Escape and T after it act on nothing left open behind: T opens the quick entry alone.
    await page.keyboard.press('Escape')
    await restFocus(page)
    await page.keyboard.press('t')
    await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
    await expect(fan(page)).toHaveCount(0)
  })
})

// The toast stands at the top while the fan is open, and goes back to the foot as the fan shuts. A
// fan that shut as the finger came down moved the toast from under it, and Undo was never pressed.
test.describe('the add fan and a toast on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("a tap on a toast's action with the fan open runs the action and shuts the fan", async ({
    page,
  }) => {
    await pressToastOverFan(page, () => page.getByRole('button', { name: 'Undo' }).tap())
  })
})

/** Opens the fan, raises a toast with Undo, presses Undo as `press` does: it ran, the fan is shut. */
async function pressToastOverFan(page: Page, press: () => Promise<void>) {
  await openGate(page)
  await waitForApp(page, 'bills')
  await noToasts(page)
  await orbitAdd(page).click()
  await expect(fan(page)).toBeVisible()
  await fanSettled(page)
  await page.evaluate(async (path) => {
    type Store = { addToast: (message: string, type: string, opts: object) => void }
    const store = (await import(/* @vite-ignore */ path)) as Store
    store.addToast('Bill deleted', 'success', {
      durationMs: 60_000,
      action: {
        label: 'Undo',
        onClick: () => {
          Object.assign(window, { undone: true })
        },
      },
    })
  }, '/src/core/toastStore.ts')
  await press()
  await expect.poll(() => page.evaluate(() => 'undone' in window)).toBe(true)
  await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(fan(page)).toHaveCount(0)
}
