/**
 * Deleted rows your imports skip, on a phone (owner decision, 13 Dec 2026): the list fits a 360 px
 * wide screen with no sideways scroll, every button in it is a fingertip target (44 px or more
 * both ways), and Import again lets a row back in. Local-first, with made-up deleted rows written
 * straight into this browser's store, as an import and a delete leave them.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const LONG_ACCOUNT = 'Example everyday account with a name long enough to wrap'
const ROWS = [
  {
    date: '2026-10-03',
    description: 'Example corner bakery, two loaves and a receipt line long enough to wrap twice',
    amount: -7.4,
    account: LONG_ACCOUNT,
  },
  { date: '2026-10-04', description: 'Example bus pass', amount: -32, account: 'Example card' },
  {
    date: '2026-10-05',
    description: 'Example refund from the hardware shop',
    amount: 15.99,
    account: LONG_ACCOUNT,
  },
]

/** The records three deleted imported rows leave in this browser's store. */
async function seedDeletedRows(page: Page): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const profileId = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('transaction_sources', 'readwrite')
          rows.forEach((row, i) =>
            tx.objectStore('transaction_sources').add({
              profile_id: profileId,
              transaction_id: null,
              side: 'both',
              kind: 'csv',
              source_ref: 'example-statement.csv',
              external_id: null,
              posted_date: row.date,
              raw_amount: row.amount,
              raw_currency: 'EUR',
              raw_description: row.description,
              raw_account: row.account,
              raw_counterparty: '',
              raw_row: null,
              raw_type: '',
              raw_category: '',
              raw_fingerprint: `r1:example${i}`,
              occurrence: 1,
              state: null,
              status: 'deleted',
              import_id: 'example-import',
              row_number: i + 1,
              created_at: '2026-10-06T08:00:00.000Z',
              updated_at: `2026-10-07T08:0${i}:00.000Z`,
            })
          )
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => {
            reject(tx.error ?? new Error('could not seed the deleted rows'))
          }
        }
        request.onerror = () => {
          reject(request.error ?? new Error('could not open the store'))
        }
      }),
    ROWS
  )
}

test.describe('deleted rows your imports skip, at 360 px', () => {
  test('fit the screen, take a fingertip, and Import again lets a row back in @smoke', async ({
    page,
  }) => {
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seedDeletedRows(page)
    await page.evaluate(() => {
      window.location.hash = 'import'
    })

    const card = page.getByTestId('deleted-rows')
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card.getByTestId('deleted-row')).toHaveCount(3)
    await expect(card.getByRole('heading', { level: 2 })).toHaveText(
      'Deleted rows your imports skip (3)'
    )
    await expect(card.getByTestId('deleted-row').first()).toContainText(
      'Example refund from the hardware shop'
    )

    // Nothing in the list reaches past its card, and the card scrolls nowhere sideways.
    const overflow = await card.evaluate((root) => {
      const edge = root.getBoundingClientRect().right
      const past = [...root.querySelectorAll('*')]
        .filter((el) => el.getBoundingClientRect().right > edge + 0.5)
        .map((el) => (el.textContent ?? '').trim().slice(0, 40))
      return { past, scrolls: root.scrollWidth - root.clientWidth }
    })
    expect(overflow).toEqual({ past: [], scrolls: 0 })
    expect(await card.evaluate((root) => root.getBoundingClientRect().right)).toBeLessThanOrEqual(
      360
    )

    // Every button in the list, as a tap meets it.
    const buttons = await card.locator('button').evaluateAll((all) =>
      all.map((button) => {
        const box = button.getBoundingClientRect()
        return {
          name: button.getAttribute('aria-label') ?? (button.textContent ?? '').trim(),
          w: Math.round(box.width),
          h: Math.round(box.height),
        }
      })
    )
    expect(buttons.length).toBeGreaterThanOrEqual(4)
    for (const button of buttons) {
      expect(button.h, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
      expect(button.w, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
    }

    await card.getByTestId('deleted-row-import-again').first().click()
    await expect(card.getByTestId('deleted-row')).toHaveCount(2)
    await expect(card.getByRole('heading', { level: 2 })).toHaveText(
      'Deleted rows your imports skip (2)'
    )
  })
})
