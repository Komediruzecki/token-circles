/**
 * Transfers to check & Unlink UI, on a 360 px phone (L4b):
 * - Paste CSV creates a late pair (3 days apart) and two shape c card/wallet pairs on one route.
 * - ImportAfter links straight to #transfers-to-check ("Review 3 transfers").
 * - On #transfers-to-check: zero sideways scroll at 360 px, >= 44 px fingertip buttons.
 * - "Link all 1 as suggested" previews before linking.
 * - Shape c destination choice with "Do the same for the 1 other like this" previews and links both.
 * - On #transactions: linked transfer shows "From 2 rows", drawer shows linked card, and Unlink
 *   previews both rows before splitting them back apart.
 * - Back on #transfers-to-check: "Check existing transactions" finds nothing because the unlinked
 *   pair is remembered as kept_apart.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const ACCOUNTS = [
  { name: 'Checking', balance: 1000 },
  { name: 'Savings', balance: 0 },
  { name: 'Pocket', balance: 0 },
  { name: 'Shared', balance: 0 },
] as const

const PASTED_CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-07-01,To savings,100.00,Savings,Checking,Transfer',
  '2026-07-04,July savings arrival,100.00,Savings,Checking,Transfer',
  '2026-07-10,Wallet**0000*,20.00,Pocket,Checking,Transfer',
  '2026-07-11,Top-up from Checking,20.00,Shared,Checking,Transfer',
  '2026-07-20,Wallet**0000*,35.00,Pocket,Checking,Transfer',
  '2026-07-21,Top-up from Checking,35.00,Shared,Checking,Transfer',
].join('\n')

async function seedAccounts(page: Page): Promise<void> {
  await page.evaluate(
    (accounts) =>
      new Promise<void>((resolve, reject) => {
        const profileId = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['accounts'], 'readwrite')
          const store = tx.objectStore('accounts')
          for (const acct of accounts) {
            store.add({
              name: acct.name,
              type: 'giro',
              balance: acct.balance,
              starting_balance: acct.balance,
              starting_date: '2026-01-01',
              currency: 'EUR',
              drift_tolerance: null,
              drift_check: 0,
              profile_id: profileId,
              created_at: '2026-01-01T08:00:00.000Z',
            })
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error ?? new Error('could not seed accounts'))
        }
        request.onerror = () => reject(request.error ?? new Error('could not open db'))
      }),
    ACCOUNTS
  )
}

async function expectFits(root: Locator): Promise<void> {
  const overflow = await root.evaluate((el) => {
    const edge = el.getBoundingClientRect().right
    const past = [...el.querySelectorAll('*')]
      .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
      .map((child) => (child.textContent ?? '').trim().slice(0, 40))
    return { past, scrolls: el.scrollWidth - el.clientWidth }
  })
  expect(overflow).toEqual({ past: [], scrolls: 0 })
  expect(await root.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(360)
  expect(
    await root.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
}

async function expectFingertips(root: Locator, atLeast: number): Promise<void> {
  const buttons = await root.locator('button').evaluateAll((all) =>
    all.map((button) => {
      const box = button.getBoundingClientRect()
      return {
        name: button.getAttribute('aria-label') ?? (button.textContent ?? '').trim(),
        w: Math.round(box.width),
        h: Math.round(box.height),
      }
    })
  )
  expect(buttons.length).toBeGreaterThanOrEqual(atLeast)
  for (const button of buttons) {
    expect(button.h, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
    expect(button.w, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
  }
}

test.describe('Transfers to check and Unlink UI at 360 px', () => {
  test('reviews pairs and card/wallet top-ups with previews, then unlinks from Transactions @smoke', async ({
    page,
  }) => {
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seedAccounts(page)

    await page.evaluate(() => {
      window.location.hash = 'import'
    })
    await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('import-tab-paste-csv').click()
    await page.getByTestId('import-paste-textarea').fill(PASTED_CSV)
    await page.getByTestId('import-paste-parse').click()
    await page.getByTestId('import-continue-mapping').click()
    await page.getByTestId('import-continue-preview').click()
    await page.getByTestId('import-execute-all').click()

    // ImportAfter offers a direct link to #transfers-to-check.
    const reviewLink = page.getByTestId('import-after-review-transfers')
    await expect(reviewLink).toBeVisible({ timeout: 15_000 })
    await expect(reviewLink).toContainText('Review 3 transfers')
    await reviewLink.click()

    // Transfers to check page loads with both Possible pairs and Card or wallet sections.
    await expect(page.getByTestId('page-transfer-reviews')).toBeVisible({ timeout: 15_000 })
    const pairSection = page.getByTestId('section-pair')
    const walletSection = page.getByTestId('section-card-wallet')
    await expect(pairSection).toBeVisible()
    await expect(walletSection).toBeVisible()
    await expect(page.getByTestId('count-pair')).toHaveText('1')
    await expect(page.getByTestId('count-card-wallet')).toHaveText('2')

    // Verify 360 px layout fit and >= 44 px fingertip targets.
    await expectFits(pairSection)
    await expectFits(walletSection)
    await expectFingertips(pairSection, 4)
    await expectFingertips(walletSection, 8)

    // 1. Bulk "Link all 1 as suggested" previews before linking.
    await page.getByTestId('bulk-link-pair').click()
    await expect(page.getByText('Link 1 pair as suggested?')).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    await expect(pairSection).toHaveCount(0)

    // 2. Shape c card/wallet choice with sameRoute previews and links both top-ups.
    const firstWalletCard = walletSection.getByTestId('review-card-wallet').first()
    await firstWalletCard.getByTestId('review-same-route').check()
    await firstWalletCard
      .getByTestId('review-pick-destination')
      .filter({ hasText: 'Shared' })
      .click()
    await expect(page.getByText('Link 2 top-ups to Shared?')).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('transfer-reviews-empty')).toBeVisible()

    // 3. Navigate to Transactions (July 2026) -> verify "From 2 rows" and Unlink flow.
    await page.evaluate(() => {
      window.location.hash = 'transactions?period=2026-07'
    })
    await expect(page.getByTestId('transactions-mobile-list')).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByTestId('transactions-row').filter({ hasText: 'From 2 rows' })
    ).toHaveCount(3)

    // Tap the July savings linked transfer to open TransactionDetailDrawer.
    const savingsRow = page
      .getByTestId('transactions-row')
      .filter({ hasText: 'July savings arrival' })
      .first()
    await savingsRow.getByTestId('transactions-cell-description').click()
    await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
    await expect(page.getByTestId('tx-linked-card')).toContainText('Built from 2 imported rows')

    // Click Unlink -> preview confirm dialog shows both rows -> confirm splits it.
    await page.getByTestId('tx-unlink-btn').click()
    await expect(page.getByText('Unlink this transfer?')).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('tx-detail-drawer')).toHaveCount(0)
    await expect(
      page.getByTestId('transactions-row').filter({ hasText: 'From 2 rows' })
    ).toHaveCount(2)
    await expect(page.getByTestId('transactions-row')).toHaveCount(4)

    // 4. Back on #transfers-to-check -> scan finds 0 because unlinked pair is kept_apart.
    await page.evaluate(() => {
      window.location.hash = 'transfers-to-check'
    })
    await expect(page.getByTestId('transfer-reviews-empty')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('transfer-reviews-empty-scan').click()
    await expect(page.getByText('No unlinked transfer pairs found.')).toBeVisible()
  })
})
