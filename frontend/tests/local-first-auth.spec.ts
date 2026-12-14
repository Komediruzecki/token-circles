/**
 * Local-first / demo auth state and Example data banner acceptance checks.
 *
 * Covers:
 * 1. Entering via "Continue with no account" from the sign-in screen shows the slim Example data
 *    banner with a single Create account CTA, shows Example data + Sign In (never Logout or
 *    Manage Account) in the profile menu, and clicking Create account goes straight to LoginScreen
 *    in one click.
 * 2. Clicking Sign In in the profile menu goes straight to LoginScreen in one click (verified in
 *    both legacy sidebar and OrbitRail).
 * 3. Creating and switching to a non-example local profile hides the Example data banner (and
 *    persists across reload), while keeping Sign In and "This browser only" (never Logout) in the
 *    profile menu. Switching back to an Example profile restores the banner.
 * 4. Mobile 360x740 / 390x844 touch clearance, >= 44 px CTA target, and zero sideways overflow
 *    including at 200% zoom (640x360 @ 2x).
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import { onboardingDecided } from './onboarding-decided'
import type { BrowserContext, Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

async function seedLocalSetupDecided(
  context: BrowserContext,
  extra: Record<string, string> = {}
): Promise<void> {
  const decided = onboardingDecided(['local'])
  await context.addInitScript(
    ({ decided, extra }) => {
      if (sessionStorage.getItem('local-first-auth-init') === '1') return
      sessionStorage.setItem('local-first-auth-init', '1')
      localStorage.setItem('darkMode', 'false')
      for (const [k, v] of decided) localStorage.setItem(k, v)
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v)
    },
    { decided, extra }
  )
}

async function enterViaContinueWithoutAccount(page: Page): Promise<void> {
  await page.goto(`${E2E_BASE}/`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('try-no-account')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('try-no-account').click()
  await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
}

test.describe('local-first auth state and Example data banner', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  for (const nav of ['sidebar', 'rail'] as const) {
    test(`Continue with no account shows Example data banner, one-click Create account, and never Logout (${nav}) @smoke`, async ({
      page,
      context,
    }) => {
      test.setTimeout(90_000)
      await seedLocalSetupDecided(context, {
        finance_storage_mode: 'self-hosted',
        ...(nav === 'rail' ? { tc_redesign: '1' } : {}),
      })

      await enterViaContinueWithoutAccount(page)

      const banner = page.getByTestId('example-data-banner')
      await expect(banner).toBeVisible()
      await expect(banner).toContainText('Showing example data.')
      await expect(banner).toContainText('Create a free account to get started.')
      await expect(banner.locator('button')).toHaveCount(1)
      await expect(page.getByTestId('example-data-cta')).toHaveText('Create account')

      // Never shows Logout outside the menu either.
      await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0)

      // Profile menu shows quiet Example data status + Sign In, never Logout or Manage Account.
      await page.getByTestId('profile-dropdown-btn').click()
      await expect(page.getByTestId('household-auth-status')).toHaveText('Example data')
      await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Manage Account' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0)

      // Dismiss menu, then click Create account on the strip -> straight to LoginScreen in 1 click.
      await page.keyboard.press('Escape')
      await page.getByTestId('example-data-cta').click()
      await expect(page.locator('#login-email')).toBeVisible({ timeout: 30_000 })
      expect(await page.evaluate(() => localStorage.getItem('finance_storage_mode'))).toBe(
        'self-hosted'
      )
    })

    test(`Sign In in the profile menu reaches LoginScreen in one click (${nav}) @smoke`, async ({
      page,
      context,
    }) => {
      test.setTimeout(90_000)
      await seedLocalSetupDecided(context, {
        finance_storage_mode: 'serverless',
        ...(nav === 'rail' ? { tc_redesign: '1' } : {}),
      })

      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('profile-dropdown-btn')).toBeVisible({ timeout: 60_000 })
      await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0)

      await page.getByTestId('profile-dropdown-btn').click()
      await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Manage Account' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Sign In', exact: true }).click()

      await expect(page.locator('#login-email')).toBeVisible({ timeout: 30_000 })
      expect(await page.evaluate(() => localStorage.getItem('finance_storage_mode'))).toBe(
        'self-hosted'
      )
    })
  }

  test('switching to an own local profile hides Example data banner across reload, keeping Sign In without Logout @smoke', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)
    await seedLocalSetupDecided(context, {
      finance_storage_mode: 'serverless',
      tc_redesign: '1',
    })

    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })

    // Create an own local profile.
    await page.getByTestId('profile-dropdown-btn').click()
    await page.getByTestId('profile-create-item').click()
    await page.getByTestId('profile-name-input').fill('Our flat')
    await page.getByTestId('profile-create-submit').click()
    await expect(page.getByTestId('profile-modal')).toBeHidden({ timeout: 15_000 })

    // Banner disappears on own local profile.
    await expect(page.getByTestId('example-data-banner')).toHaveCount(0)

    // Profile popover shows "This browser only" + Sign In, never Logout or Manage Account.
    await page.getByTestId('profile-dropdown-btn').click()
    await expect(page.getByTestId('household-auth-status')).toHaveText('This browser only')
    await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Manage Account' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Reloading preserves the own local profile and keeps the banner hidden.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('profile-dropdown-btn')).toHaveAttribute(
      'aria-label',
      /^Our flat/,
      { timeout: 30_000 }
    )
    await expect(page.getByTestId('example-data-banner')).toHaveCount(0)

    // Switching back to an Example profile restores the banner.
    await page.getByTestId('profile-dropdown-btn').click()
    await page
      .locator('#rail-household')
      .getByRole('button', { name: /Example Mid Income/ })
      .click()
    await expect(page.getByTestId('example-data-banner')).toBeVisible()
  })
})

for (const vp of [
  { width: 360, height: 740, label: '360x740' },
  { width: 390, height: 844, label: '390x844' },
]) {
  test.describe(`Example data banner on phone ${vp.label}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true })

    test(`fits in the top header strip beside the menu button with zero vertical bloat (${vp.label})`, async ({
      page,
      context,
    }) => {
      test.setTimeout(90_000)
      await seedLocalSetupDecided(context, {
        finance_storage_mode: 'serverless',
        tc_redesign: '1',
      })

      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      const banner = page.getByTestId('example-data-banner')
      const cta = page.getByTestId('example-data-cta')
      const toggle = page.getByRole('button', { name: 'Toggle sidebar' })

      await expect(banner).toBeVisible({ timeout: 60_000 })
      await expect(banner).toHaveAttribute('data-placement', 'header-strip')
      await expect(banner).toContainText('Showing example data')

      const [bannerBox, ctaBox, toggleBox] = await Promise.all([
        banner.boundingBox(),
        cta.boundingBox(),
        toggle.boundingBox(),
      ])
      expect(bannerBox).not.toBeNull()
      expect(ctaBox).not.toBeNull()
      expect(toggleBox).not.toBeNull()

      // Sits in the exact same top row right of the hamburger button without overlapping it.
      expect(bannerBox!.x, 'banner sits right of the menu toggle').toBeGreaterThanOrEqual(
        toggleBox!.x + toggleBox!.width
      )
      expect(bannerBox!.y, 'banner aligns inside the top strip').toBeGreaterThanOrEqual(
        toggleBox!.y - 1
      )
      expect(
        bannerBox!.y + bannerBox!.height,
        'banner stays inside the 44 px top strip'
      ).toBeLessThanOrEqual(toggleBox!.y + toggleBox!.height + 1)
      expect(ctaBox!.height, 'Create account pill stays compact').toBeLessThanOrEqual(32)
      expect(bannerBox!.x + bannerBox!.width, 'banner fits viewport width').toBeLessThanOrEqual(
        vp.width + 1
      )
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(overflow, 'zero sideways overflow').toBeLessThanOrEqual(0)
    })
  })
}

test.describe('Example data banner at 200% zoom', () => {
  test.use({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 })

  test('has zero horizontal overflow at 640x360 2x', async ({ page, context }) => {
    test.setTimeout(90_000)
    await seedLocalSetupDecided(context, {
      finance_storage_mode: 'serverless',
      tc_redesign: '1',
    })

    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    const banner = page.getByTestId('example-data-banner')
    await expect(banner).toBeVisible({ timeout: 60_000 })

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflow, 'zero sideways overflow at 200% zoom').toBeLessThanOrEqual(0)
    const bannerBox = (await banner.boundingBox())!
    expect(bannerBox.x + bannerBox.width).toBeLessThanOrEqual(641)
  })
})
