/**
 * Settings in six sections (core/settingsStore.ts): General, Account, Plan & billing, Household,
 * Data and About, with API access as a subview in Data. Signed in as the fixture account.
 *
 * - The six fit the rail at phone, tablet and desktop widths in English and Croatian, even and
 *   with no sideways scroll or clipped labels.
 * - Plan & billing opens directly from the rail (no back control to Account), keeps its address
 *   (`#settings?view=billing`), and still opens from `#settings?view=billing`,
 *   `#settings?tab=billing`, Email reminders' "See plans" and browser Back.
 * - Manage account opens Account, from the rail and from the phone's profile panel: a signed-in
 *   account was asked to sign in there before.
 * - API access opens from its row in Data, names its section, takes Back, and opens from the
 *   address (`view`); old link names (api, exports) still open.
 * - Sign out stands at the top right of Account's first card, a finger's size, beside its title at
 *   320 px too. It is not pressed here: that would sign out the account every spec shares
 *   (accountSection.test.tsx presses it).
 * - The Danger zone and Delete account read at 4.5:1 or more in both themes: in the light theme
 *   they were drawn in colours made for the dark one (1.86:1 to 2.32:1).
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const SECTIONS = ['General', 'Account', 'Plan & billing', 'Household', 'Data', 'About']
const SECTIONS_HR = ['Općenito', 'Račun', 'Plan i naplata', 'Kućanstvo', 'Podaci', 'O aplikaciji']
const RAIL_SIZES = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
] as const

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

async function assertRailClean(page: Page, viewportWidth: number, labels: readonly string[]) {
  const rail = page.getByRole('navigation', { name: 'Settings sections' })
  await expect(rail.locator('small')).toHaveText([...labels])
  const metrics = await rail.evaluate((el) => {
    const railRect = el.getBoundingClientRect()
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('button')].map((btn) => {
      const r = btn.getBoundingClientRect()
      const small = btn.querySelector('small')!
      const sr = small.getBoundingClientRect()
      return {
        text: (small.textContent ?? '').trim(),
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        fontSize: parseFloat(getComputedStyle(small).fontSize),
        captionOverflow: small.scrollWidth > small.clientWidth + 1,
        captionOutside: sr.left < r.left - 1 || sr.right > r.right + 1,
      }
    })
    return {
      railScrollOverflow: el.scrollWidth > el.clientWidth + 1,
      pageScrollOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      railRect: { left: railRect.left, right: railRect.right },
      buttons,
    }
  })
  expect(metrics.railScrollOverflow, 'rail has no sideways scroll').toBe(false)
  expect(metrics.pageScrollOverflow, 'page has no sideways scroll').toBe(false)
  expect(metrics.buttons).toHaveLength(labels.length)

  const widths = metrics.buttons.map((b) => b.width)
  const heights = metrics.buttons.map((b) => b.height)
  expect(Math.max(...widths) - Math.min(...widths), 'even button widths').toBeLessThanOrEqual(2)
  expect(Math.max(...heights) - Math.min(...heights), 'even button heights').toBeLessThanOrEqual(2)

  for (let i = 0; i < metrics.buttons.length; i++) {
    const b = metrics.buttons[i]!
    expect(b.height, `${b.text} height`).toBeGreaterThanOrEqual(44)
    expect(b.width, `${b.text} width`).toBeGreaterThanOrEqual(44)
    expect(b.fontSize, `${b.text} font size`).toBeGreaterThanOrEqual(12)
    expect(b.captionOverflow, `${b.text} caption not cut`).toBe(false)
    expect(b.captionOutside, `${b.text} caption stays inside button`).toBe(false)
    expect(b.left, `${b.text} left inside rail`).toBeGreaterThanOrEqual(metrics.railRect.left - 1)
    expect(b.right, `${b.text} right inside rail`).toBeLessThanOrEqual(metrics.railRect.right + 1)
    expect(b.right, `${b.text} stays in viewport`).toBeLessThanOrEqual(viewportWidth + 1)
    for (let j = i + 1; j < metrics.buttons.length; j++) {
      const o = metrics.buttons[j]!
      const overlaps =
        b.left < o.right - 1 && b.right > o.left + 1 && b.top < o.bottom - 1 && b.bottom > o.top + 1
      expect(overlaps, `${b.text} and ${o.text} do not overlap`).toBe(false)
    }
  }
}

for (const viewport of RAIL_SIZES) {
  test.describe(`rail at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, contextOptions: { reducedMotion: 'reduce' } })

    test('six sections fit evenly in English and Croatian with nothing cut', async ({ page }) => {
      await openSettings(page)
      await assertRailClean(page, viewport.width, SECTIONS)

      // Longer labels, as Croatian has them.
      await page.evaluate((hr) => {
        const captions = document.querySelectorAll<HTMLElement>(
          '[data-test-id^="settings-tab-"] small'
        )
        hr.forEach((label, i) => {
          if (captions[i]) captions[i].textContent = label
        })
      }, SECTIONS_HR)
      await assertRailClean(page, viewport.width, SECTIONS_HR)
    })
  })
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport })

    test('Plan & billing opens directly from the rail with no back control', async ({ page }) => {
      await openSettings(page)
      const tab = page.getByTestId('settings-tab-billing')
      await tab.click()
      await expect(tab).toHaveAttribute('aria-current', 'page')
      await expect(section(page, 'billing')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Your plan', level: 2 })).toBeVisible()
      await expect(page.getByTestId('settings-subview-back')).toHaveCount(0)
      expect(new URL(page.url()).hash).toBe('#settings?view=billing')

      // Switching to another tab clears the billing query so reload stays there.
      await page.getByTestId('settings-tab-general').click()
      await expect(section(page, 'general')).toBeVisible()
      expect(new URL(page.url()).hash).toBe('#settings')

      // Account shows the current plan name and links straight to Plan & billing; Back returns.
      await page.getByTestId('settings-tab-account').click()
      const planRow = page.getByTestId('settings-account-plan')
      await expect(planRow).toContainText('Ultimate')
      const planLink = page.getByTestId('settings-account-plan-link')
      await planLink.click()
      await expect(section(page, 'billing')).toBeVisible()
      await expect(tab).toHaveAttribute('aria-current', 'page')
      expect(new URL(page.url()).hash).toBe('#settings?view=billing')
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()
      await expect(planLink).toBeFocused()
    })

    test('API access opens from its row, names its section, and Back returns to the row', async ({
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
      await row.click()
      await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()
      await page.getByTestId('settings-subview-back').click()
      await expect(section(page, 'data')).toBeVisible()
      await expect(row).toBeFocused()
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

    await openSettings(page, '#settings?view=billing')
    await expect(section(page, 'billing')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Your plan', level: 2 })).toBeVisible()
    await tall(page.getByTestId('settings-section-billing').getByRole('button'), 'Plan & billing')
  })
})

test('links open their place, including #settings?view=billing, See plans and Back', async ({
  page,
}) => {
  await openSettings(page, '#settings?tab=data&view=api')
  await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()

  await openSettings(page, '#settings?view=billing')
  await expect(section(page, 'billing')).toBeVisible()
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'Your plan', level: 2 })).toBeVisible()
  await expect(page.getByTestId('settings-subview-back')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#settings?view=billing')

  await openSettings(page, '#settings?tab=billing')
  await expect(section(page, 'billing')).toBeVisible()
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('settings-subview-back')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#settings?view=billing')

  await openSettings(page, '#settings?tab=api')
  await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()

  await openSettings(page, '#settings?tab=exports')
  await expect(section(page, 'household')).toBeVisible()
  await expect(page.locator('[data-test-id^="household-profile-"]').first()).toBeVisible({
    timeout: 20_000,
  })
})

test('Email reminders See plans opens Plan & billing and Back returns to General', async ({
  page,
}) => {
  await page.route('**/api/billing/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ plan: 'free', status: null, renews_at: null, configured: false }),
    })
  })
  await openSettings(page, '#settings')
  const seePlans = page.getByRole('button', { name: 'See plans' })
  await expect(seePlans).toBeVisible({ timeout: 20_000 })
  await seePlans.click()
  await expect(section(page, 'billing')).toBeVisible()
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page')
  expect(new URL(page.url()).hash).toBe('#settings?view=billing')

  await page.goBack()
  await expect(section(page, 'general')).toBeVisible()
  await expect(seePlans).toBeFocused()
})

test('Profile dialog Upgrade opens Plan & billing and Back returns to Dashboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.route('**/api/profiles', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 402,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Free plan is limited to 2 profiles. Upgrade for more.' }),
      })
      return
    }
    await route.continue()
  })
  await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('profile-dropdown-btn').click({ timeout: 30_000 })
  await page.getByTestId('profile-create-item').click()
  const modal = page.getByTestId('profile-modal')
  await expect(modal).toBeVisible()
  await page.getByTestId('profile-name-input').fill('Extra Space')
  await page.getByTestId('profile-create-submit').click()
  const upgrade = modal.getByRole('button', { name: 'Upgrade' })
  await expect(upgrade).toBeVisible()
  await upgrade.click()

  await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('settings-subview-back')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#settings?view=billing')

  await page.goBack()
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 20_000 })
})

test('local-first hides Plan & billing from the rail and ignores #settings?view=billing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoServerless(page, 'settings?view=billing', 'settings-header')
  await expect(page.getByTestId('settings-tab-billing')).toHaveCount(0)
  await expect(page.getByTestId('settings-tab-account')).toHaveCount(0)
  await expect(section(page, 'general')).toBeVisible()
  await assertRailClean(page, 390, ['General', 'Household', 'Data', 'About'])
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
