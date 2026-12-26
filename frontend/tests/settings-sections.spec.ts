/**
 * Settings in five sections (core/settingsStore.ts): General (with About at its end), Account,
 * Billing, Household and Data, with API access as a subview in Data. Signed in as the fixture
 * account.
 *
 * - The five fit the rail in one row on every phone from 320 px up, and as a column on tablets
 *   and desktops, in English, Croatian and German, with no sideways scroll or clipped labels.
 * - Billing opens directly from the rail (no back control to Account), keeps its address
 *   (`#settings?view=billing`), and still opens from `#settings?view=billing`,
 *   `#settings?tab=billing`, Email reminders' "See plans", Create profile's Upgrade and Back.
 * - `#settings?tab=about` opens General and scrolls to the About part, also from inside the app,
 *   after a reload, with Back, and while Email reminders loads above it.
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
import { PLAN_FULL } from '../../shared/profileSchema'
import { E2E_BASE } from './e2e-constants'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const SECTIONS = ['General', 'Account', 'Billing', 'Household', 'Data']
const SECTIONS_HR = ['Općenito', 'Račun', 'Naplata', 'Kućanstvo', 'Podaci']
const SECTIONS_DE = ['Allgemein', 'Konto', 'Abrechnung', 'Haushalt', 'Daten']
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

function hashParts(page: Page) {
  const raw = new URL(page.url()).hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
  return {
    route: q < 0 ? raw : raw.slice(0, q),
    tab: params.get('tab'),
    view: params.get('view'),
    period: params.get('period'),
  }
}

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

  const heights = metrics.buttons.map((b) => b.height)
  expect(Math.max(...heights) - Math.min(...heights), 'even button heights').toBeLessThanOrEqual(2)

  if (viewportWidth <= 720) {
    // Strictly one row on phones, with even gaps between adjacent items.
    const tops = metrics.buttons.map((b) => b.top)
    expect(Math.max(...tops) - Math.min(...tops), 'single row on phone').toBeLessThanOrEqual(2)
    const gaps = metrics.buttons.slice(1).map((b, i) => b.left - metrics.buttons[i]!.right)
    expect(Math.max(...gaps) - Math.min(...gaps), 'even horizontal gaps').toBeLessThanOrEqual(2)
  } else {
    // Vertical column on tablets and desktops: every button shares the column width.
    const widths = metrics.buttons.map((b) => b.width)
    expect(Math.max(...widths) - Math.min(...widths), 'even column widths').toBeLessThanOrEqual(2)
  }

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

    test('five sections fit on one row in English, Croatian and German with nothing cut', async ({
      page,
    }) => {
      await openSettings(page)
      await assertRailClean(page, viewport.width, SECTIONS)

      for (const labels of [SECTIONS_HR, SECTIONS_DE]) {
        await page.evaluate((words) => {
          const captions = document.querySelectorAll<HTMLElement>(
            '[data-test-id^="settings-tab-"] small'
          )
          words.forEach((label, i) => {
            if (captions[i]) captions[i].textContent = label
          })
        }, labels)
        await assertRailClean(page, viewport.width, labels)
      }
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
      expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })

      // Switching to another tab clears the billing query so reload stays there.
      await page.getByTestId('settings-tab-general').click()
      await expect(section(page, 'general')).toBeVisible()
      expect(hashParts(page)).toMatchObject({ route: 'settings', view: null, tab: null })

      // Account shows the current plan name and links straight to Billing; Back returns.
      await page.getByTestId('settings-tab-account').click()
      const planRow = page.getByTestId('settings-account-plan')
      await expect(planRow).toContainText('Ultimate')
      const planLink = page.getByTestId('settings-account-plan-link')
      await expect(planLink).toHaveText('Billing')
      await planLink.click()
      await expect(section(page, 'billing')).toBeVisible()
      await expect(tab).toHaveAttribute('aria-current', 'page')
      expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })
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
      expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'api', tab: null })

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
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })

  await openSettings(page, '#settings?tab=billing')
  await expect(section(page, 'billing')).toBeVisible()
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('settings-subview-back')).toHaveCount(0)
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })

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
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })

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
        // As the Worker answers it (worker/src/routes/profiles.ts): the dialog goes by the code.
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Your plan allows up to 2 profiles. Upgrade for more.',
          code: PLAN_FULL,
        }),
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
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', tab: null })

  await page.goBack()
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 20_000 })
})

test('switching Settings sections keeps the selected ?period= parameter across reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${E2E_BASE}/#dashboard?period=2026-03`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('nav-link-settings').click()
  await expect(section(page, 'general')).toBeVisible()
  expect(hashParts(page).period).toBe('2026-03')

  await page.getByTestId('settings-tab-billing').click()
  await expect(section(page, 'billing')).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: 'billing', period: '2026-03' })

  await page.getByTestId('settings-tab-account').click()
  await expect(section(page, 'account')).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', view: null, period: '2026-03' })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('settings-header')).toBeVisible({ timeout: 30_000 })
  expect(hashParts(page).period).toBe('2026-03')

  await page.getByTestId('nav-link-dashboard').click()
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
  expect(hashParts(page).period).toBe('2026-03')
})

test('View logs closes when picking Account, Household, Data, Billing or Change and Back returns to the caller', async ({
  page,
}) => {
  await page.route('**/api/billing/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ plan: 'free', status: null, renews_at: null, configured: false }),
    })
  })

  // View logs (#logs?period=2026-03) -> Account drops #logs, keeps period, closes logs,
  // survives reload, and Back from Billing (with and without reload) returns to Account.
  await openSettings(page, '#settings?period=2026-03')
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'logs', period: '2026-03' })

  await page.getByTestId('settings-tab-account').click()
  await expect(section(page, 'account')).toBeVisible()
  expect(hashParts(page)).toMatchObject({
    route: 'settings',
    tab: null,
    view: null,
    period: '2026-03',
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(section(page, 'account')).toBeVisible({ timeout: 30_000 })
  expect(hashParts(page)).toMatchObject({ route: 'settings', period: '2026-03' })

  await page.getByTestId('settings-account-plan-link').click()
  await expect(section(page, 'billing')).toBeVisible()
  await page.goBack()
  await expect(section(page, 'account')).toBeVisible()
  await page.getByTestId('settings-account-plan-link').click()
  await expect(section(page, 'billing')).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
  await page.goBack()
  await expect(section(page, 'account')).toBeVisible()

  await page.getByTestId('settings-tab-general').click()
  await expect(section(page, 'general')).toBeVisible()
  await expect(page.getByRole('button', { name: 'View logs' })).toBeVisible()

  // View logs -> Household drops #logs and keeps period.
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  await page.getByTestId('settings-tab-household').click()
  await expect(section(page, 'household')).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', period: '2026-03' })

  // View logs -> Data drops #logs, keeps period, and Back from API access returns to Data.
  await page.getByTestId('settings-tab-general').click()
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  await page.getByTestId('settings-tab-data').click()
  await expect(section(page, 'data')).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', period: '2026-03' })
  await page.getByTestId('settings-row-api').click()
  await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()
  await page.goBack()
  await expect(section(page, 'data')).toBeVisible()

  // View logs -> "Change" beside email address in General drops #logs, keeps period, closes logs.
  await page.getByTestId('settings-tab-general').click()
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  await page.getByTestId('settings-reminders-change-address').click()
  await expect(section(page, 'account')).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', period: '2026-03' })
  await page.getByTestId('settings-tab-general').click()
  await expect(page.getByRole('button', { name: 'View logs' })).toBeVisible()

  // View logs -> Billing rail -> General does not leave logs stuck open.
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  await page.getByTestId('settings-tab-billing').click()
  await expect(section(page, 'billing')).toBeVisible()
  await page.getByTestId('settings-tab-general').click()
  await expect(section(page, 'general')).toBeVisible()
  await expect(page.getByRole('button', { name: 'View logs' })).toBeVisible()

  // View logs (#logs) -> See plans -> Back returns to General (not stuck on Billing).
  await page.getByRole('button', { name: 'View logs' }).click()
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()
  const seePlans = page.getByRole('button', { name: 'See plans' })
  await expect(seePlans).toBeVisible({ timeout: 20_000 })
  await seePlans.click()
  await expect(section(page, 'billing')).toBeVisible()
  await page.goBack()
  await expect(section(page, 'general')).toBeVisible()
  await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Hide logs' })).toBeVisible()

  // Picking General in the rail while #logs is open drops #logs, keeps period, and closes logs.
  await page.getByTestId('settings-tab-general').click()
  await expect(page.getByRole('button', { name: 'View logs' })).toBeVisible()
  expect(hashParts(page)).toMatchObject({ route: 'settings', period: '2026-03' })
})

test('household link #settings?tab=household&household=<id> focuses the household box cold and warm', async ({
  page,
}) => {
  const sampleHouseholds = [
    {
      id: 42,
      name: 'Example Cedar House',
      role: 'owner',
      created_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          user_id: 1,
          email: 'owner@example.test',
          username: 'Owner',
          role: 'owner',
          joined_at: '2026-01-01T00:00:00.000Z',
          is_self: true,
        },
      ],
      pending_invites: [],
      profiles: [],
    },
  ]
  await page.route('**/api/households', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(sampleHouseholds),
      })
      return
    }
    await route.continue()
  })

  // Cold open (mail link)
  await openSettings(page, '#settings?tab=household&household=42')
  await expect(section(page, 'household')).toBeVisible()
  await expect(page.getByTestId('household-box-42')).toBeFocused({ timeout: 15_000 })

  // Warm navigation from Dashboard (Settings already mounted behind display: none)
  await page.evaluate(() => {
    window.location.hash = '#dashboard'
  })
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
  await page.evaluate(() => {
    window.location.hash = '#settings?tab=household&household=42'
  })
  await expect(section(page, 'household')).toBeVisible()
  await expect(page.getByTestId('household-box-42')).toBeFocused({ timeout: 15_000 })
})

test('leaving Settings before households load drops pending household focus for later visits', async ({
  page,
}) => {
  const sampleHouseholds = [
    {
      id: 42,
      name: 'Example Cedar House',
      role: 'owner',
      created_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          user_id: 1,
          email: 'owner@example.test',
          username: 'Owner',
          role: 'owner',
          joined_at: '2026-01-01T00:00:00.000Z',
          is_self: true,
        },
      ],
      pending_invites: [],
      profiles: [],
    },
  ]
  let releaseHouseholds!: () => void
  let holdOnce = true
  const householdsRequested = new Promise<void>((resolve) => {
    void page.route('**/api/households', async (route) => {
      if (route.request().method() === 'GET') {
        if (holdOnce) {
          holdOnce = false
          resolve()
          await new Promise<void>((r) => {
            releaseHouseholds = r
          })
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(sampleHouseholds),
        })
        return
      }
      await route.continue()
    })
  })

  await openSettings(page, '#settings?tab=household&household=42')
  await expect(section(page, 'household')).toBeVisible()
  await householdsRequested

  // Leave Settings before /api/households answers.
  await page.evaluate(() => {
    window.location.hash = '#dashboard'
  })
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
  releaseHouseholds()
  await page.waitForTimeout(200)

  // A later ordinary visit to #settings must not focus or scroll to household 42.
  await page.evaluate(() => {
    window.location.hash = '#settings'
  })
  await expect(section(page, 'household')).toBeVisible()
  await page.waitForTimeout(200)
  const active = await page.evaluate(() => document.activeElement?.getAttribute('data-test-id'))
  expect(active).not.toBe('household-box-42')
})

test('local-first shows General, Household and Data on one row and ignores #settings?view=billing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoServerless(page, 'settings?view=billing', 'settings-header')
  await expect(page.getByTestId('settings-tab-billing')).toHaveCount(0)
  await expect(page.getByTestId('settings-tab-account')).toHaveCount(0)
  await expect(page.getByTestId('settings-tab-about')).toHaveCount(0)
  await expect(section(page, 'general')).toBeVisible()
  await assertRailClean(page, 390, ['General', 'Household', 'Data'])
})

test.describe('#settings?tab=about lands on About at the foot of General', () => {
  test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: 'reduce' } })

  test('opens General, scrolls to About on load, reload, in-app navigation, Back and while content loads above it', async ({
    page,
  }) => {
    // Hold /api/notifications/settings so Email reminders mounts ABOVE About after initial scroll.
    let releaseNotifications!: () => void
    let heldNotifications = true
    const notificationsRequested = new Promise<void>((resolve) => {
      void page.route('**/api/notifications/settings', async (route) => {
        if (heldNotifications) {
          heldNotifications = false
          resolve()
          await new Promise<void>((r) => {
            releaseNotifications = r
          })
        }
        await route.continue()
      })
    })

    await openSettings(page, '#settings?tab=about')
    await expect(section(page, 'general')).toBeVisible()
    await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: 'About Token Circles', level: 2 })).toBeVisible()
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
    expect(hashParts(page)).toMatchObject({ route: 'settings', tab: 'about', view: null })

    // Release Email reminders above About: About stays in view instead of being pushed off-screen.
    await notificationsRequested
    releaseNotifications()
    await expect(page.getByTestId('settings-reminders-address')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
    const topAfterLoad = await page
      .getByTestId('settings-about')
      .evaluate((el) => el.getBoundingClientRect().top)
    expect(topAfterLoad).toBeGreaterThanOrEqual(40)
    expect(topAfterLoad).toBeLessThan(260)

    // Reload keeps About in view.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('settings-reminders-address')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })

    // In-app navigation from another tab (Data -> #settings?tab=about) and from Dashboard + Back.
    await page.getByTestId('settings-tab-data').click()
    await expect(section(page, 'data')).toBeVisible()
    expect(hashParts(page)).toMatchObject({ route: 'settings', tab: null, view: null })
    await page.evaluate(() => {
      window.location.hash = '#settings?tab=about'
    })
    await expect(section(page, 'general')).toBeVisible()
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })

    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => {
      window.location.hash = '#settings?tab=about'
    })
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 15_000 })
    await page.goBack()
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
  })

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ] as const) {
    for (const delayMs of [300, 1200] as const) {
      test(`lands with About at the top when cards above load after ${delayMs} ms (${vp.name})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await page.route('**/api/notifications/settings', async (route) => {
          await new Promise((r) => setTimeout(r, delayMs))
          await route.continue()
        })
        await page.route('**/api/settings', async (route) => {
          await new Promise((r) => setTimeout(r, delayMs))
          await route.continue()
        })
        await openSettings(page, '#settings?tab=about')
        await expect(page.getByTestId('settings-reminders-address')).toBeVisible({
          timeout: 15_000,
        })
        await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
        const pos = await page.getByTestId('settings-about').evaluate((el) => {
          const r = el.getBoundingClientRect()
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight
          return {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            scrollY: Math.round(window.scrollY),
            maxScroll: Math.round(maxScroll),
            atBottom: window.scrollY >= maxScroll - 2,
          }
        })
        expect(
          pos.top,
          `About top in view after ${delayMs} ms on ${vp.name}`
        ).toBeGreaterThanOrEqual(0)
        expect(pos.bottom, `About wholly in view on ${vp.name}`).toBeLessThanOrEqual(vp.height)
        expect(
          pos.top <= 80 || pos.atBottom,
          `About at top or scrolled to end (top=${pos.top}, scrollY=${pos.scrollY}/${pos.maxScroll})`
        ).toBe(true)
      })
    }
  }
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`Settings Back after reload (${reducedMotion} motion)`, () => {
    test.use({
      viewport: { width: 390, height: 844 },
      contextOptions: { reducedMotion },
    })

    test('Back returns to Account, Household and Data after reload, and pressing active section adds no history entries', async ({
      page,
    }) => {
      // 1. Account -> Billing link -> reload -> Back ends in Account (focusing Account tab).
      await openSettings(page, '#settings')
      await page.getByTestId('settings-tab-account').click()
      await page.getByTestId('settings-account-plan-link').click()
      await expect(section(page, 'billing')).toBeVisible()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()
      await expect(page.getByTestId('settings-tab-account')).toHaveAttribute('aria-current', 'page')
      await expect(page.getByTestId('settings-tab-account')).toBeFocused()

      // 2. Pressing the active Billing tab again adds no history entry and keeps Back returning to Account.
      await page.getByTestId('settings-account-plan-link').click()
      await expect(section(page, 'billing')).toBeVisible()
      const lengthBefore = await page.evaluate(() => history.length)
      await page.getByTestId('settings-tab-billing').click()
      await page.getByTestId('settings-tab-billing').click()
      expect(await page.evaluate(() => history.length)).toBe(lengthBefore)
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()
      await expect(page.getByTestId('settings-account-plan-link')).toBeFocused()

      // Same after reload on Billing: Back still returns to Account.
      await page.getByTestId('settings-account-plan-link').click()
      await expect(section(page, 'billing')).toBeVisible()
      await page.getByTestId('settings-tab-billing').click()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()

      // 3. Household -> #settings?view=billing -> reload -> Back returns to Household.
      await page.getByTestId('settings-tab-household').click()
      await expect(section(page, 'household')).toBeVisible()
      await page.evaluate(() => {
        window.location.hash = '#settings?view=billing'
      })
      await expect(section(page, 'billing')).toBeVisible()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
      await page.goBack()
      await expect(section(page, 'household')).toBeVisible()

      // 4. Data -> #settings?tab=about -> reload -> Back returns to Data.
      await page.getByTestId('settings-tab-data').click()
      await expect(section(page, 'data')).toBeVisible()
      await page.evaluate(() => {
        window.location.hash = '#settings?tab=about'
      })
      await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 15_000 })
      await page.goBack()
      await expect(section(page, 'data')).toBeVisible()

      // 5. Account -> Billing link -> Back -> Forward -> Back focuses Account's rail item, not body.
      await page.getByTestId('settings-tab-account').click()
      await page.getByTestId('settings-account-plan-link').click()
      await expect(section(page, 'billing')).toBeVisible()
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()
      await expect(page.getByTestId('settings-account-plan-link')).toBeFocused()
      await page.goForward()
      await expect(section(page, 'billing')).toBeVisible()
      await page.goBack()
      await expect(section(page, 'account')).toBeVisible()
      await expect(page.getByTestId('settings-tab-account')).toBeFocused()
    })
  })
}

test.describe('Billing Back, focus fallback, About return stack, and narrow-rail scroll', () => {
  test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: 'reduce' } })

  test('history.state merges with other features fields and ignores broken or old state', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await openSettings(page, '#settings')
    await page.evaluate(() => {
      history.replaceState(
        { tcProgressFrom: 'page', tcHistoryStep: 0, keepMe: 'yes' },
        '',
        window.location.hash
      )
    })
    await page.getByTestId('settings-tab-account').click()
    await expect(section(page, 'account')).toBeVisible()
    const merged = await page.evaluate(() => history.state as Record<string, unknown>)
    expect(merged.tcProgressFrom).toBe('page')
    expect(merged.tcHistoryStep).toBe(0)
    expect(merged.keepMe).toBe('yes')
    expect(merged.tcSettingsTab).toBe('account')

    // Broken or non-object state falls back cleanly to the section in the address without errors.
    for (const bad of ['legacy', [1, 2], { tcSettingsTab: 'nope' }, { tcSettingsTab: 'billing' }]) {
      await page.evaluate((s) => {
        history.replaceState(s, '', '#settings')
      }, bad)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(section(page, 'general')).toBeVisible({ timeout: 30_000 })
    }
    expect(errors).toEqual([])
  })

  test('Email reminders See plans -> reload -> Back leaves Billing to General', async ({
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
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(section(page, 'billing')).toBeVisible({ timeout: 30_000 })
    await page.goBack()
    await expect(section(page, 'general')).toBeVisible()
    await expect(page.getByTestId('settings-tab-general')).toBeFocused()
  })

  test('See plans from #settings?tab=about returns to See plans focused, and chained Back from Data ends in Data', async ({
    page,
  }) => {
    await page.route('**/api/billing/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ plan: 'free', status: null, renews_at: null, configured: false }),
      })
    })

    // Direct #settings?tab=about -> scroll up to See plans -> click -> Back lands on See plans.
    await openSettings(page, '#settings?tab=about')
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
    const seePlans = page.getByRole('button', { name: 'See plans' })
    await expect(seePlans).toBeVisible({ timeout: 20_000 })
    await seePlans.scrollIntoViewIfNeeded()
    await seePlans.click()
    await expect(section(page, 'billing')).toBeVisible()
    await page.goBack()
    await expect(section(page, 'general')).toBeVisible()
    await expect(seePlans).toBeFocused()
    await expect(seePlans).toBeInViewport()

    // Chain: Data -> link to #settings?tab=about -> See plans -> Back -> Back ends in Data.
    await page.getByTestId('settings-tab-data').click()
    await expect(section(page, 'data')).toBeVisible()
    await page.evaluate(() => {
      window.location.hash = '#settings?tab=about'
    })
    await expect(page.getByTestId('settings-about')).toBeInViewport({ timeout: 10_000 })
    await seePlans.scrollIntoViewIfNeeded()
    await seePlans.click()
    await expect(section(page, 'billing')).toBeVisible()

    await page.goBack()
    await expect(section(page, 'general')).toBeVisible()
    await expect(seePlans).toBeFocused()

    await page.goBack()
    await expect(section(page, 'data')).toBeVisible()
  })

  test('one Back leaves the section on screen: linked sections, API access, Forward and the rail', async ({
    page,
  }) => {
    const go = (hash: string) =>
      page.evaluate((h) => {
        window.location.hash = h
      }, hash)
    const pick = async (tab: string) => {
      await page.getByTestId(`settings-tab-${tab}`).click()
      await expect(section(page, tab)).toBeVisible()
    }
    const toDashboard = async () => {
      await page.goBack()
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
    }
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

    // General, a link to Account, Back and Forward: the two share one address.
    await go('#settings')
    await expect(section(page, 'general')).toBeVisible({ timeout: 15_000 })
    await go('#settings?tab=account')
    await expect(section(page, 'account')).toBeVisible()
    await page.goBack()
    await expect(section(page, 'general')).toBeVisible()
    await page.goForward()
    await expect(section(page, 'account')).toBeVisible()
    await pick('general')
    await toDashboard()

    // Data, a link to API access, its own way back.
    await go('#settings')
    await pick('data')
    await go('#settings?view=api')
    await expect(page.getByRole('heading', { name: 'API access', level: 2 })).toBeVisible()
    await page.getByTestId('settings-subview-back').click()
    await expect(page.getByTestId('settings-row-api')).toBeVisible()
    await toDashboard()

    // Account, Billing, Back, Data, Forward to Billing, Data.
    await go('#settings')
    await pick('account')
    await page.getByTestId('settings-account-plan-link').click()
    await expect(section(page, 'billing')).toBeVisible()
    await page.goBack()
    await expect(section(page, 'account')).toBeVisible()
    await pick('data')
    await page.goForward()
    await expect(section(page, 'billing')).toBeVisible()
    await pick('data')
    await toDashboard()

    // Account, Billing, then Account in the rail.
    await go('#settings')
    await pick('account')
    await page.getByTestId('settings-account-plan-link').click()
    await expect(section(page, 'billing')).toBeVisible()
    await pick('account')
    await toDashboard()
  })

  test('an unknown section in the address leaves Billing', async ({ page }) => {
    await openSettings(page, '#settings?view=billing')
    await expect(section(page, 'billing')).toBeVisible()
    await page.evaluate(() => {
      window.location.hash = '#settings?tab=bogus'
    })
    await expect(section(page, 'general')).toBeVisible()
  })

  test('chosen rail item scrolls into view in a 160 px rail (320x640 at 200% zoom) without moving the page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 160, height: 320 })
    await openSettings(page, '#settings?view=billing')
    await expect(section(page, 'billing')).toBeVisible()
    await expect(page.getByTestId('settings-billing-status')).toBeVisible({ timeout: 15_000 })
    const check = await page.evaluate(() => {
      const rail = document.querySelector<HTMLElement>('[aria-label="Settings sections"]')!
      const btn = document.querySelector<HTMLElement>('[data-test-id="settings-tab-billing"]')!
      const rr = rail.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      return {
        railOverflow: rail.scrollWidth > rail.clientWidth,
        btnLeft: br.left,
        btnRight: br.right,
        railLeft: rr.left,
        railRight: rr.right,
        scrollY: Math.round(window.scrollY),
      }
    })
    expect(check.railOverflow, 'rail scrolls horizontally at 160 px').toBe(true)
    expect(check.btnLeft, 'Billing left inside rail').toBeGreaterThanOrEqual(check.railLeft - 1)
    expect(check.btnRight, 'Billing right inside rail').toBeLessThanOrEqual(check.railRight + 1)
    expect(check.scrollY, 'page did not scroll').toBe(0)

    // Scroll the page down, then open Data via hash: Data enters view in the rail without scrolling page.
    await page.evaluate(() => window.scrollTo(0, 120))
    const yBefore = await page.evaluate(() => Math.round(window.scrollY))
    expect(yBefore).toBeGreaterThan(0)
    await page.evaluate(() => {
      window.location.hash = '#settings?tab=data'
    })
    await expect(section(page, 'data')).toBeVisible()
    const afterData = await page.evaluate(() => {
      const rail = document.querySelector<HTMLElement>('[aria-label="Settings sections"]')!
      const btn = document.querySelector<HTMLElement>('[data-test-id="settings-tab-data"]')!
      const rr = rail.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      return {
        btnLeft: br.left,
        btnRight: br.right,
        railLeft: rr.left,
        railRight: rr.right,
        scrollY: Math.round(window.scrollY),
      }
    })
    expect(afterData.btnLeft, 'Data left inside rail').toBeGreaterThanOrEqual(
      afterData.railLeft - 1
    )
    expect(afterData.btnRight, 'Data right inside rail').toBeLessThanOrEqual(
      afterData.railRight + 1
    )
    expect(afterData.scrollY, 'switching tab in rail did not move page scroll').toBe(yBefore)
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
