/**
 * Rows waiting at a balance check, on a phone (L4a): an import leaves out the rows dated inside a
 * check that counts, and its result card lists them with the question of what the bank shows now
 * (6.1.0, WaitingRows.tsx); after a reload they wait in the account's Balance check, where Skip
 * keeps one out and the higher figure imports the rest with the check kept, asking nothing more.
 * Both places fit a 360 px wide screen with no sideways scroll, and every button is a fingertip
 * target (44 px or more both ways). Local-first, with a made-up account and checks
 * written straight into this browser's store, and made-up rows pasted on the Import page.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const LONG_ACCOUNT = 'Example everyday account with a name long enough to wrap'

// Three rows inside the 30 Nov check, one after it.
const PASTED_CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  `2026-11-10,Example market with a receipt line long enough to wrap,-10.25,Food,${LONG_ACCOUNT},expense`,
  `2026-11-12,Example bakery,-2.50,Food,${LONG_ACCOUNT},expense`,
  `2026-11-14,Example kiosk,-1.25,Food,${LONG_ACCOUNT},expense`,
  `2026-12-03,Example cafe,-4.75,Food,${LONG_ACCOUNT},expense`,
].join('\n')

/** An account with its opening on 1 Oct and a check on 30 Nov that matched the rows: it counts. */
async function seedCheckedAccount(page: Page): Promise<void> {
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const profileId = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['accounts', 'account_anchors'], 'readwrite')
          const add = tx.objectStore('accounts').add({
            name,
            type: 'giro',
            balance: 1000,
            starting_balance: 1000,
            starting_date: '2026-10-01',
            currency: 'EUR',
            drift_tolerance: null,
            drift_check: 1,
            profile_id: profileId,
            created_at: '2026-10-01T08:00:00.000Z',
          })
          add.onsuccess = () => {
            const accountId = add.result as number
            const anchor = (fields: Record<string, unknown>) => ({
              account_id: accountId,
              profile_id: profileId,
              balance: 1000,
              currency: 'EUR',
              holds: null,
              note: '',
              drift_at_save: null,
              accepted_at: null,
              created_at: '2026-12-01T08:00:00.000Z',
              updated_at: '2026-12-01T08:00:00.000Z',
              ...fields,
            })
            tx.objectStore('account_anchors').add(
              anchor({ as_of_date: '2026-10-01', source: 'migrated' })
            )
            tx.objectStore('account_anchors').add(
              anchor({ as_of_date: '2026-11-30', source: 'you', drift_at_save: 0 })
            )
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => {
            reject(tx.error ?? new Error('could not seed the account'))
          }
        }
        request.onerror = () => {
          reject(request.error ?? new Error('could not open the store'))
        }
      }),
    LONG_ACCOUNT
  )
}

/** Nothing inside `root` reaches past its right edge, it scrolls nowhere sideways, and it fits. */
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

/** Every button in `root`, as a tap meets it, is 44 px or more both ways. */
async function expectFingertips(root: Locator, atLeast: number): Promise<void> {
  await atRest(root.page())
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

test.describe('rows waiting at a balance check, at 360 px', () => {
  test('wait in the import result, then in the Balance check after a reload, where Import anyway and Skip decide them @smoke', async ({
    page,
  }) => {
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seedCheckedAccount(page)
    await page.evaluate(() => {
      window.location.hash = 'import'
    })

    // Paste the rows and import them all.
    await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('import-tab-paste-csv').click()
    await page.getByTestId('import-paste-textarea').fill(PASTED_CSV)
    await page.getByTestId('import-paste-parse').click()
    await page.getByTestId('import-continue-mapping').click()
    await page.getByTestId('import-continue-preview').click()
    await page.getByTestId('import-execute').click()

    // The result: one row in, three waiting at the check, and the question.
    await expect(page.getByTestId('import-result')).toHaveText(
      'Imported 1 transaction (3 waiting at a balance check)',
      { timeout: 15_000 }
    )
    const card = page.getByTestId('import-after-waiting')
    await expect(card).toBeVisible()
    await expect(card).toContainText(`3 rows wait at your 30 Nov 2026 check on ${LONG_ACCOUNT}.`)
    await expect(card.getByTestId('waiting-row')).toHaveCount(3)
    await expect(card).toContainText('What does your bank show now?')
    await expectFits(card)
    await expectFingertips(card, 8)

    // After a reload they wait in the account's Balance check, which the account card points to.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.evaluate(() => {
      window.location.hash = 'accounts'
    })
    const line = page.getByTestId('account-balance-check')
    await expect(line.getByTestId('account-balance-check-waiting')).toHaveText(
      '3 rows waiting at a check',
      { timeout: 30_000 }
    )
    await expectFits(page.getByTestId('account-card'))
    await line.getByTestId('account-balance-check-open').click()

    const dialog = page.getByTestId('balance-check')
    const waiting = dialog.getByTestId('balance-check-waiting')
    await expect(waiting).toBeVisible()
    await expect(waiting).toContainText(`3 rows wait at your 30 Nov 2026 check on ${LONG_ACCOUNT}.`)
    await expect(waiting.getByTestId('waiting-row')).toHaveCount(3)
    await expectFits(dialog)
    await expectFingertips(waiting, 8)

    // Skip the first one: it leaves the list, and later imports skip it too. The figures follow.
    await waiting.getByTestId('waiting-row').first().getByTestId('waiting-row-skip').click()
    await expect(waiting.getByTestId('waiting-row')).toHaveCount(2)
    await expect(waiting).toContainText(`2 rows wait at your 30 Nov 2026 check on ${LONG_ACCOUNT}.`)
    await expect(waiting.getByRole('radio')).toHaveText(['€991.50', '€995.25', 'Another amount'])

    // The higher figure: the bank's balance had the rows, so the check stays and nothing asks.
    await waiting.getByTestId('waiting-figure-keep').click()
    await expect(waiting.getByTestId('waiting-check-lines')).toHaveText(
      // The year shows once the check is from another year than today.
      /^30 Nov( 2026)? check stays €1,000\.00$/
    )
    await expectFits(dialog)
    await waiting.getByTestId('waiting-import-answer').click()
    await expect(waiting).toHaveCount(0)
    await expect(page.getByTestId('confirm-accept')).toHaveCount(0)
    await expect(dialog.getByTestId('balance-check-now')).toHaveText('€995.25')
  })
})
