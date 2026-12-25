/**
 * Settings in five sections (core/settingsStore.ts): General, Account, Household, Data and About,
 * with Plan & billing and API access as subviews. Signed in as the fixture account.
 *
 * - The five fit the rail at 390 px and at 1280 px, with no sideways scroll.
 * - Manage account opens Account, from the rail and from the phone's profile panel: a signed-in
 *   account was asked to sign in there before.
 * - A subview opens from its row, says which section it belongs to, takes Back, and opens from the
 *   address (`view`); the names links used before 6.0.1 (billing, api, exports) still open.
 * - Sign out stands at the top right of Account's first card, a finger's size, beside its title at
 *   320 px too. It is not pressed here: that would sign out the account every spec shares
 *   (accountSection.test.tsx presses it).
 * - The Danger zone and Delete account read at 4.5:1 or more in both themes: in the light theme
 *   they were drawn in colours made for the dark one (1.86:1 to 2.32:1).
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import type { Locator, Page } from '@playwright/test'

const SECTIONS = ['General', 'Account', 'Household', 'Data', 'About']

async function openSettings(page: Page, hash = '#settings'): Promise<void> {
  await page.goto(`${E2E_BASE}/${hash}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('settings-header')).toBeVisible({ timeout: 30_000 })
}

const section = (page: Page, name: string) => page.getByTestId(`settings-section-${name}`)

/** Contrast of the element's text over what is behind it (as a11y-phone.spec.ts reads it). */
async function contrastOf(target: Locator): Promise<number> {
  return target.evaluate((el) => {
    type C = { r: number; g: number; b: number; a: number }
    const parse = (s: string): C | null => {
      const m = /rgba?\(([^)]+)\)/.exec(s)
      if (!m) return null
      const p = m[1]
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number)
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
    }
    const over = (top: C, under: C): C => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
      a: 1,
    })
    const lum = (c: C) => {
      const f = (v: number) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
    }
    const layers: C[] = []
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor)
      if (c && c.a > 0) {
        layers.push(c)
        if (c.a >= 1) break
      }
    }
    let ground: C = { r: 255, g: 255, b: 255, a: 1 }
    for (const layer of layers.reverse()) ground = over(layer, ground)
    const ink = parse(getComputedStyle(el).color)!
    const text = over(ink, ground)
    const [hi, lo] = [lum(text), lum(ground)].sort((a, b) => b - a)
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
  })
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport })

    test('the five sections fit the rail, in order, with no sideways scroll', async ({ page }) => {
      await openSettings(page)
      const rail = page.getByRole('navigation', { name: 'Settings sections' })
      await expect(rail.locator('small')).toHaveText(SECTIONS)
      const fits = await rail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
      expect(fits).toBe(true)
      const pageFits = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1
      )
      expect(pageFits).toBe(true)
    })

    test('a subview opens from its row, names its section, and Back returns to the row', async ({
      page,
    }) => {
      await openSettings(page)
      await page.getByTestId('settings-tab-data').click()
      const row = page.getByTestId('settings-row-api')
      await expect(row).toContainText('API access')
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
      await row.click()
      await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeFocused()
      const back = page.getByTestId('settings-subview-back')
      await expect(back).toHaveText('Data')
      expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
      expect(new URL(page.url()).hash).toBe('#settings?view=api')

      await page.goBack()
      await expect(section(page, 'data')).toBeVisible()
      await expect(row).toBeFocused()

      // The back control does the same.
      await page.getByTestId('settings-tab-account').click()
      await page.getByTestId('settings-row-billing').click()
      await expect(page.getByRole('heading', { name: 'Plan & billing', level: 2 })).toBeVisible()
      await page.getByTestId('settings-subview-back').click()
      await expect(section(page, 'account')).toBeVisible()
      await expect(page.getByTestId('settings-row-billing')).toBeFocused()
    })
  })
}

test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('every control in Account, Household and Plan & billing is 44 px tall on a phone', async ({
    page,
  }) => {
    const tall = async (target: Locator, name: string) => {
      for (const one of await target.all()) {
        if (!(await one.isVisible())) continue
        const box = await one.boundingBox()
        // Rounded, as the other phone specs read it: CI laid one out at 43.99993896484375 px.
        expect(Math.round(box?.height ?? 0), name).toBeGreaterThanOrEqual(44)
      }
    }
    await openSettings(page, '#settings?tab=account')
    await expect(page.getByTestId('settings-security')).toBeVisible()
    const security = page.getByTestId('settings-security')
    await expect(security.getByRole('button').first()).toBeVisible({ timeout: 15_000 })
    await tall(security.getByRole('button'), 'Security buttons (two-step, passkeys, devices)')
    await tall(page.getByTestId('settings-email-sign-in').getByRole('button'), 'Email and sign-in')

    await page.getByTestId('settings-tab-household').click()
    const rows = page.locator('[data-test-id^="household-profile-"]')
    await expect(rows.first()).toBeVisible({ timeout: 20_000 })
    await tall(rows.getByRole('button', { name: 'Edit' }), 'Edit')
    await tall(page.getByRole('button', { name: 'Select all' }), 'Select all')
    await tall(page.getByRole('button', { name: 'Clear', exact: true }), 'Clear')

    await openSettings(page, '#settings?tab=billing')
    await expect(page.getByRole('heading', { name: 'Plan & billing', level: 2 })).toBeVisible()
    await tall(page.getByTestId('settings-section-account').getByRole('button'), 'Plan & billing')
  })
})

test('links open their place, the names used before 6.0.1 too', async ({ page }) => {
  await openSettings(page, '#settings?tab=data&view=api')
  await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()

  await openSettings(page, '#settings?tab=billing')
  await expect(page.getByRole('heading', { name: 'Plan & billing', level: 2 })).toBeVisible()
  await expect(page.getByTestId('settings-subview-back')).toHaveText('Account')
  // Opened from a link, its back control goes to the section, not out of Settings.
  await page.getByTestId('settings-subview-back').click()
  await expect(section(page, 'account')).toBeVisible()

  await openSettings(page, '#settings?tab=api')
  await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()

  await openSettings(page, '#settings?tab=exports')
  await expect(section(page, 'household')).toBeVisible()
  await expect(page.locator('[data-test-id^="household-profile-"]').first()).toBeVisible({
    timeout: 20_000,
  })
})

test('Manage account opens Account from the rail, never a sign-in', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('profile-dropdown-btn').click({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Manage account' }).click()
  await expect(section(page, 'account')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('settings-email-sign-in')).toBeVisible()
  await expect(page.getByTestId('settings-security')).toBeVisible()
  await expect(page.getByTestId('settings-sign-out')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
})

test('Manage account opens Account from the phone panel, never a sign-in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('strip-profile-btn').click({ timeout: 30_000 })
  await page.getByTestId('profile-panel-manage-account').click()
  await expect(section(page, 'account')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('settings-email-sign-in')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
})

test.describe('Sign out on the smallest phone', () => {
  test.use({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
    // The cards slide in as the page opens, and between two pixels 44 px reads as 43.99998.
    contextOptions: { reducedMotion: 'reduce' },
  })

  test('stands beside the title of the first Account card', async ({ page }) => {
    await openSettings(page, '#settings?tab=account')
    const card = page.getByTestId('settings-email-sign-in')
    const button = card.getByTestId('settings-sign-out')
    const title = card.getByRole('heading', { level: 2 })
    await expect(button).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('settings-sign-out')).toHaveCount(1)

    const fits = async () => {
      // All three at once: something above the card may still load and move them.
      const at = await card.evaluate((el) => {
        const box = (target: Element) => {
          const { left, right, top, bottom } = target.getBoundingClientRect()
          return { left, right, height: bottom - top, middle: (top + bottom) / 2 }
        }
        return {
          card: box(el),
          button: box(el.querySelector('[data-test-id="settings-sign-out"]')!),
          title: box(el.querySelector('h2')!),
          page: document.documentElement.scrollWidth,
        }
      })
      // A finger's size, with its words on one line, to the right of the title and in the card.
      expect(at.button.height).toBeGreaterThanOrEqual(44)
      expect(at.button.height).toBeLessThan(50)
      expect(at.button.left).toBeGreaterThanOrEqual(at.title.right)
      expect(at.button.right).toBeLessThanOrEqual(at.card.right)
      expect(Math.abs(at.button.middle - at.title.middle)).toBeLessThan(2)
      expect(at.page).toBeLessThanOrEqual(320)
    }
    await fits()
    // Longer words, as a translation has them.
    await title.evaluate((el) => (el.textContent = 'Elektronička pošta i prijava'))
    await button.evaluate((el) => (el.lastChild!.textContent = 'Odjavite se'))
    await fits()
  })
})

for (const theme of ['light', 'dark'] as const) {
  test(`the Danger zone and Delete account read at 4.5:1 or more (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('finance-theme', t)
    }, theme)
    await openSettings(page, '#settings?tab=data')
    const danger = section(page, 'data')
    const picker = danger.locator('#danger-profile-select')
    await expect(picker).toBeVisible({ timeout: 30_000 })
    const targets: Array<[string, Locator]> = [
      ['the profile picker', picker],
      ['Delete transactions', danger.getByRole('button', { name: 'Delete transactions' })],
      ['Delete profile', danger.getByRole('button', { name: 'Delete profile' })],
    ]
    for (const strong of await danger.locator('strong').all()) {
      targets.push([`"${await strong.innerText()}"`, strong])
    }
    for (const [name, target] of targets) {
      expect(await contrastOf(target), name).toBeGreaterThanOrEqual(4.5)
    }

    await page.getByTestId('settings-tab-account').click()
    const remove = page.getByRole('button', { name: 'Delete account' })
    await expect(remove).toBeVisible()
    expect(await contrastOf(remove), 'Delete account').toBeGreaterThanOrEqual(4.5)
  })
}
