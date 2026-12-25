/**
 * Secretless household email invites — full-stack E2E against the real Worker and local mailbox.
 *
 * Verifies:
 * 1. Owner opens Settings, Household via `#settings?tab=household`, creates a household, and emails
 *    an invite with zero secret token displayed in the UI or sent in the email.
 * 2. Local DEV_MAIL_SINK receives a branded secretless mail pointing directly to
 *    `/#settings?tab=household`.
 * 3. Invitee sees the unread Notification Bell dot on Dashboard, accepts inline inside Activity,
 *    and joins the household without ever pasting a token.
 * 4. Owner can send and revoke a pending invite cleanly from the Household manager.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, E2E_MAIL_BASE } from './e2e-constants'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signUpAndIn } from './own-account'
import type { Browser, BrowserContext } from '@playwright/test'

async function freshContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: E2E_BASE, storageState: { cookies: [], origins: [] } })
}

async function prepCloudPage(ctx: BrowserContext, userId: number, profileId: number) {
  const flags = onboardingDecided([userId])
  await ctx.addInitScript(
    ({ id, flags: initFlags }) => {
      localStorage.setItem('finance_storage_mode', 'self-hosted')
      localStorage.setItem('currentProfileId', String(id))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
      for (const [key, value] of initFlags) localStorage.setItem(key, value)
    },
    { id: profileId, flags }
  )
}

test.describe('secretless household email invites @smoke', () => {
  test('owner emails a secretless invite, invitee accepts from the Activity bell, and owner can revoke another', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ownerCtx = await freshContext(browser)
    const inviteeCtx = await freshContext(browser)
    const owner = await signUpAndIn(ownerCtx)
    const invitee = await signUpAndIn(inviteeCtx)

    try {
      const ownerProfile = (
        (await (await ownerCtx.request.get('/api/profiles')).json()) as Array<{ id: number }>
      )[0]!.id
      const inviteeProfile = (
        (await (await inviteeCtx.request.get('/api/profiles')).json()) as Array<{ id: number }>
      )[0]!.id

      await prepCloudPage(ownerCtx, owner.id, ownerProfile)
      await prepCloudPage(inviteeCtx, invitee.id, inviteeProfile)

      // 1. Owner navigates directly via `#settings?tab=household` deep-link.
      const ownerPage = await ownerCtx.newPage()
      await ownerPage.goto(`${E2E_BASE}/#settings?tab=household`, { waitUntil: 'domcontentloaded' })
      await expect(ownerPage.getByTestId('cloud-households-card')).toBeVisible({ timeout: 25_000 })
      // Manual token-paste box is gone.
      await expect(ownerPage.getByTestId('household-accept-token')).toHaveCount(0)

      // Create household and invite the second user by email.
      await ownerPage.getByTestId('household-create-name').fill('Linden Street 12')
      await ownerPage.getByTestId('household-create-submit').click()
      await expect(ownerPage.getByTestId('household-invite-email')).toBeVisible({ timeout: 10_000 })

      await ownerPage.getByTestId('household-invite-email').fill(invitee.email)
      await ownerPage.getByTestId('household-invite-submit').click()

      // Pending invite appears with Revoke button and zero token banner.
      await expect(ownerPage.getByTestId('household-issued-token')).toHaveCount(0)
      await expect(ownerPage.getByText(invitee.email)).toBeVisible({ timeout: 10_000 })

      // 2. Verify the real email landed in DEV_MAIL_SINK with zero secret token.
      let inviteMail: { html: string; text: string; subject: string } | null = null
      await expect
        .poll(
          async () => {
            const listRes = await ownerCtx.request.get(
              `${E2E_MAIL_BASE}/mails?to=${encodeURIComponent(invitee.email)}`
            )
            if (!listRes.ok()) return false
            const rows = (await listRes.json()) as Array<{ id: string; subject: string }>
            const match = rows.find((r) => r.subject.includes('household'))
            if (!match) return false
            const fullRes = await ownerCtx.request.get(`${E2E_MAIL_BASE}/mails/${match.id}`)
            if (!fullRes.ok()) return false
            inviteMail = (await fullRes.json()) as { html: string; text: string; subject: string }
            return true
          },
          { timeout: 15_000 }
        )
        .toBe(true)

      expect(inviteMail!.subject).toBe("You're invited to a Token Circles household")
      expect(inviteMail!.html).toContain('/#settings?tab=household')
      expect(inviteMail!.text).toContain('/#settings?tab=household')
      expect(inviteMail!.html).not.toContain('token=')
      expect(inviteMail!.text).not.toContain('token=')
      // The mail names the inviter by address and carries no text the inviter typed (H-S2).
      expect(inviteMail!.text).toContain(owner.email)
      expect(inviteMail!.text).not.toContain('Linden Street 12')

      // 3. Invitee opens Dashboard, sees the Activity bell unread badge, and accepts inline.
      const inviteePage = await inviteeCtx.newPage()
      await inviteePage.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(inviteePage.getByTestId('dashboard-header')).toBeVisible({ timeout: 25_000 })

      const activityBtn = inviteePage.locator('[data-global-utility="activity"]').first()
      await expect(activityBtn).toBeVisible({ timeout: 10_000 })
      // Unread dot must hydrate automatically before opening the bell panel.
      await expect(activityBtn.locator('[data-test-id="dashboard-activity-dot"]')).toBeVisible({
        timeout: 10_000,
      })
      await activityBtn.click()
      await expect(inviteePage.getByTestId('activity-section-household-invites')).toBeVisible({
        timeout: 10_000,
      })
      await expect(inviteePage.getByTestId('activity-section-household-invites')).toContainText(
        'Linden Street 12'
      )

      await inviteePage.locator('[data-test-id^="activity-invite-accept-"]').first().click()
      await expect(inviteePage.getByTestId('activity-section-household-invites')).toHaveCount(0, {
        timeout: 10_000,
      })

      // Verify invitee now sees Linden Street 12 under Settings > Exports.
      await inviteePage.goto(`${E2E_BASE}/#settings?tab=household`, {
        waitUntil: 'domcontentloaded',
      })
      await expect(inviteePage.getByText('Linden Street 12')).toBeVisible({ timeout: 15_000 })

      // 3b. The owner hears about the join (H-S1): a mail naming the address that joined, and an
      // Activity entry whose link opens the household's members, Remove next to the new member.
      let joinedMail: { html: string; text: string; subject: string } | null = null
      await expect
        .poll(
          async () => {
            const listRes = await ownerCtx.request.get(
              `${E2E_MAIL_BASE}/mails?to=${encodeURIComponent(owner.email)}`
            )
            if (!listRes.ok()) return false
            const rows = (await listRes.json()) as Array<{ id: string; subject: string }>
            const match = rows.find((r) => r.subject.includes('joined your'))
            if (!match) return false
            const fullRes = await ownerCtx.request.get(`${E2E_MAIL_BASE}/mails/${match.id}`)
            if (!fullRes.ok()) return false
            joinedMail = (await fullRes.json()) as { html: string; text: string; subject: string }
            return true
          },
          { timeout: 15_000 }
        )
        .toBe(true)
      expect(joinedMail!.subject).toBe('Someone joined your Token Circles household')
      expect(joinedMail!.text).toContain(invitee.email)
      expect(joinedMail!.text).toContain('Linden Street 12')
      expect(joinedMail!.text).toMatch(/\/#settings\?tab=household&household=\d+/)

      await ownerPage.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(ownerPage.getByTestId('dashboard-header')).toBeVisible({ timeout: 25_000 })
      const ownerBell = ownerPage.locator('[data-global-utility="activity"]').first()
      await expect(ownerBell.locator('[data-test-id="dashboard-activity-dot"]')).toBeVisible({
        timeout: 10_000,
      })
      await ownerBell.click()
      await expect(ownerPage.getByText(`${invitee.email} joined Linden Street 12`)).toBeVisible({
        timeout: 10_000,
      })
      await ownerPage.locator('[data-test-id^="activity-open-household-join:"]').first().click()
      const focusedBox = ownerPage.locator('[data-test-id^="household-box-"]:focus')
      await expect(focusedBox).toBeVisible({ timeout: 15_000 })
      await expect(
        focusedBox.getByRole('button', { name: `Remove ${invitee.email} from Linden Street 12` })
      ).toBeVisible()

      // 4. Owner invites another address and revokes it cleanly.
      const revokable = 'revoke-me@example.test'
      await ownerPage.getByTestId('household-invite-email').fill(revokable)
      await ownerPage.getByTestId('household-invite-submit').click()
      // In the list: the notice that it was sent names the address too.
      const listed = ownerPage
        .locator('[data-test-id^="household-pending-invites-"]')
        .getByText(revokable)
      await expect(listed).toBeVisible({ timeout: 10_000 })

      await ownerPage.getByRole('button', { name: `Revoke invite for ${revokable}` }).click()
      await ownerPage
        .locator('[role="alertdialog"], [role="dialog"]')
        .getByRole('button', { name: 'Revoke' })
        .click()
      await expect(listed).toHaveCount(0, { timeout: 10_000 })
    } finally {
      await deleteAccount(inviteeCtx, invitee.email)
      await deleteAccount(ownerCtx, owner.email)
      await inviteeCtx.close()
      await ownerCtx.close()
    }
  })
})
