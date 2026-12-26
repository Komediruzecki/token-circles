/**
 * A profile shared as View only: the household member sees every record in it and changes none.
 *
 * The real app against the real Worker. The owner seeds a profile and shares it with the
 * household as View only; the member opens it and finds its transactions under the reason, with
 * Switch to their own profile, and no way to add, edit or delete one. The add button answers with
 * the Worker's own sentence instead of opening an entry, and a change sent to the API anyway is
 * refused with it.
 */
import { expect, test } from '@playwright/test'
import { HOUSEHOLD_ACCESS } from '../../shared/householdAccess'
import { seedProfile } from './e2e-seed'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import type { Browser, BrowserContext } from '@playwright/test'

async function freshContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: E2E_BASE, storageState: { cookies: [], origins: [] } })
}

test.describe('a profile shared as View only @smoke', () => {
  test('shows its records with no way to change one, says why, and the Worker refuses a change', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ownerCtx = await freshContext(browser)
    const memberCtx = await freshContext(browser)
    const owner = await signUpAndIn(ownerCtx)
    const member = await signUpAndIn(memberCtx)
    try {
      const ownerProfile = (
        (await (await ownerCtx.request.get('/api/profiles')).json()) as { id: number }[]
      )[0].id
      await seedProfile(ownerCtx.request, ownerProfile)
      const memberProfile = (
        (await (await memberCtx.request.get('/api/profiles')).json()) as {
          id: number
          name: string
        }[]
      )[0]

      const created = await ownerCtx.request.post('/api/households', {
        data: { name: 'Elm Sample House' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const householdId = ((await created.json()) as { id: number }).id
      const invite = await ownerCtx.request.post(`/api/households/${householdId}/invites`, {
        data: { email: member.email, role: 'member' },
      })
      expect(invite.ok(), await invite.text()).toBeTruthy()
      const { id: inviteId } = (await invite.json()) as { id: number }
      const accepted = await memberCtx.request.post(`/api/households/invites/${inviteId}/accept`)
      expect(accepted.ok(), await accepted.text()).toBeTruthy()
      const shared = await ownerCtx.request.put(`/api/profiles/${ownerProfile}/visibility`, {
        data: { visibility: 'household_view', household_id: householdId },
      })
      expect(shared.ok(), await shared.text()).toBeTruthy()

      // The Worker: the member reads the records and may not change them.
      const read = await memberCtx.request.get('/api/transactions', {
        headers: { 'X-Profile-Id': String(ownerProfile) },
      })
      expect(read.ok(), await read.text()).toBeTruthy()
      const refused = await memberCtx.request.post('/api/transactions', {
        headers: { 'X-Profile-Id': String(ownerProfile) },
        data: {
          description: 'Sample kettle',
          amount: 12,
          type: 'expense',
          date: new Date().toISOString().slice(0, 10),
        },
      })
      expect(refused.status()).toBe(403)
      expect(((await refused.json()) as { error: string }).error).toBe(HOUSEHOLD_ACCESS.viewOnly)

      // The member, on the owner's profile.
      const flags = onboardingDecided([member.id])
      await memberCtx.addInitScript(
        ({ id, flags }) => {
          localStorage.setItem('finance_storage_mode', 'self-hosted')
          localStorage.setItem('darkMode', 'false')
          localStorage.setItem('currentProfileId', String(id))
          sessionStorage.removeItem('tc:tab-profile')
          localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
          for (const [key, value] of flags) localStorage.setItem(key, value)
        },
        { id: ownerProfile, flags }
      )
      const page = await memberCtx.newPage()
      await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })

      const banner = page.getByTestId('view-only-banner')
      await expect(banner).toBeVisible({ timeout: 15_000 })
      await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 15_000 })
      await expect(page.getByTestId('add-transaction-btn')).toHaveCount(0)
      await expect(page.getByTestId('transactions-actions')).toHaveCount(0)
      // Each row disables selection with the reason, and opening a row shows a read-only drawer
      // with the same refusal and no Save or Delete controls.
      const firstRow = page.getByTestId('transactions-row').first()
      const rowCheckbox = firstRow.locator('input[type="checkbox"]')
      await expect(rowCheckbox).toBeDisabled()
      await expect(rowCheckbox).toHaveAttribute('title', HOUSEHOLD_ACCESS.viewOnly)
      await firstRow.click()
      const drawer = page.getByTestId('tx-modal')
      await expect(drawer).toBeVisible()
      await expect(drawer.getByTestId('tx-readonly-notice')).toContainText(
        HOUSEHOLD_ACCESS.viewOnly
      )
      await expect(drawer.getByTestId('tx-amount')).toBeDisabled()
      await expect(drawer.getByTestId('tx-save-btn')).toHaveCount(0)
      await expect(drawer.getByTestId('tx-drawer-more')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(drawer).toBeHidden()

      // The add button stays, dimmed, and says why instead of opening an entry.
      const add = page.getByRole('button', { name: 'Quick add entry' })
      await expect(add).toHaveAttribute('aria-disabled', 'true')
      // Playwright waits for an aria-disabled button to turn enabled; a browser still delivers the
      // press, and that press is what makes the button say why.
      await add.click({ force: true })
      const notice = page.locator('[data-toast-container] [role="status"]', {
        hasText: HOUSEHOLD_ACCESS.viewOnly,
      })
      await expect(notice).toBeVisible()
      await expect(
        notice.getByRole('button', { name: `Switch to ${memberProfile.name}` })
      ).toBeVisible()
      // The entry stays mounted while shut, and is modal only when open.
      await expect(
        page.locator('[role="dialog"][aria-label="Add transaction"][aria-modal="true"]')
      ).toHaveCount(0)

      // Switch to their own profile: the adds are back.
      const switchButton = page.getByTestId('view-only-switch')
      await expect(switchButton).toHaveText(`Switch to ${memberProfile.name}`)
      await switchButton.click()
      await expect(banner).toHaveCount(0)
      await expect(page.getByTestId('orbit-add-btn')).toBeVisible({ timeout: 15_000 })
      expect(await page.evaluate(() => localStorage.getItem('currentProfileId'))).toBe(
        String(memberProfile.id)
      )
    } finally {
      await deleteAccount(memberCtx, member.email)
      await deleteAccount(ownerCtx, owner.email)
      await memberCtx.close()
      await ownerCtx.close()
    }
  })
})
