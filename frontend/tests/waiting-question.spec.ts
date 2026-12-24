/**
 * Rows waiting at a balance check, asked as one question (6.1.0, WaitingRows.tsx): "What does
 * your bank show now?". At 360, 390, 820 (a tablet, by touch) and 1280 px: the import's card asks it, a row that looks like
 * a payment typed by hand is Same payment, the lower figure moves the check with the rows and the
 * account shows it; Another amount takes the nearer figure and leaves its difference in Balance
 * checks. Nothing scrolls sideways, every control is a fingertip target, and focus lands on the
 * card's line once the block empties. Local-first, with made-up data written into this browser's
 * store and made-up rows pasted on the Import page.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const ACCOUNT = 'Example everyday'

// Three rows inside the 12 Oct check, one after it.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  `2026-10-07,Example market,-12.40,Food,${ACCOUNT},expense`,
  `2026-10-09,Example bakery,-31.50,Food,${ACCOUNT},expense`,
  `2026-10-10,Example kiosk,-20.10,Food,${ACCOUNT},expense`,
  `2026-10-13,Example cafe,-15.20,Food,${ACCOUNT},expense`,
].join('\n')

/**
 * An account opened on 23 Aug with 400.00, a rent and croissants typed by hand, and a 12 Oct check
 * of 240.00 its rows matched: it counts. The croissants are the bakery's payment in the person's
 * words and their own category, so nothing joins them and the bakery's row names them as its twin.
 */
async function seed(page: Page): Promise<void> {
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const profileId = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(
            ['accounts', 'account_anchors', 'transactions', 'categories'],
            'readwrite'
          )
          const category = tx.objectStore('categories').add({
            name: 'Example treats',
            type: 'expense',
            color: '#aa5500',
            icon: 'tag',
            profile_id: profileId,
          })
          const add = tx.objectStore('accounts').add({
            name,
            type: 'giro',
            balance: 240,
            starting_balance: 400,
            starting_date: '2026-08-23',
            currency: 'EUR',
            drift_tolerance: null,
            drift_check: 1,
            profile_id: profileId,
            created_at: '2026-08-23T08:00:00.000Z',
          })
          add.onsuccess = () => {
            const accountId = add.result as number
            const anchor = (fields: Record<string, unknown>) => ({
              account_id: accountId,
              profile_id: profileId,
              currency: 'EUR',
              holds: null,
              note: '',
              drift_at_save: null,
              accepted_at: null,
              created_at: '2026-10-12T08:00:00.000Z',
              updated_at: '2026-10-12T08:00:00.000Z',
              ...fields,
            })
            tx.objectStore('account_anchors').add(
              anchor({ as_of_date: '2026-08-23', balance: 400, source: 'migrated' })
            )
            tx.objectStore('account_anchors').add(
              anchor({
                as_of_date: '2026-10-12',
                balance: 240,
                source: 'you',
                drift_at_save: 0,
                rows_at_save: 2,
                rows_from: '2026-08-23',
              })
            )
            for (const [description, amount, date, categoryId] of [
              ['Example rent', 128.5, '2026-08-25', null],
              ['Croissants', 31.5, '2026-10-08', category.result],
            ] as const) {
              tx.objectStore('transactions').add({
                description,
                amount,
                date,
                type: 'expense',
                currency: 'EUR',
                exchange_rate: 1,
                account_id: accountId,
                transfer_account_id: null,
                category_id: categoryId,
                profile_id: profileId,
                notes: '',
                beneficiary: '',
                payor: '',
                created_at: `${date}T09:00:00.000Z`,
                updated_at: `${date}T09:00:00.000Z`,
              })
            }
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
    ACCOUNT
  )
}

async function importRows(page: Page): Promise<Locator> {
  await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
  await page.getByTestId('onboarding-skip').click()
  await page.getByTestId('confirm-accept').click()
  await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
  await seed(page)
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-paste-csv').click()
  await page.getByTestId('import-paste-textarea').fill(CSV)
  await page.getByTestId('import-paste-parse').click()
  await page.getByTestId('import-continue-mapping').click()
  await page.getByTestId('import-continue-preview').click()
  await page.getByTestId('import-execute').click()
  await expect(page.getByTestId('import-result')).toHaveText(
    'Imported 1 transaction (3 waiting at a balance check)',
    { timeout: 15_000 }
  )
  const card = page.getByTestId('import-after-waiting')
  await expect(card).toBeVisible()
  return card
}

/** Nothing inside `root` reaches past its right edge, and the page scrolls nowhere sideways. */
async function expectFits(root: Locator, width: number): Promise<void> {
  const overflow = await root.evaluate((el) => {
    const edge = el.getBoundingClientRect().right
    return [...el.querySelectorAll('*')]
      .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
      .map((child) => (child.textContent ?? '').trim().slice(0, 40))
  })
  expect(overflow).toEqual([])
  expect(await root.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width)
  expect(
    await root.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
}

/** Every button and box in `root`, as a tap meets it, is 44 px or more high (and wide). */
async function expectFingertips(root: Locator): Promise<void> {
  const controls = await root.locator('button, input').evaluateAll((all) =>
    all.map((control) => {
      const box = control.getBoundingClientRect()
      return {
        name: control.getAttribute('aria-label') ?? (control.textContent ?? '').trim(),
        w: Math.round(box.width),
        h: Math.round(box.height),
      }
    })
  )
  expect(controls.length).toBeGreaterThan(0)
  for (const control of controls) {
    expect(control.h, `${control.name}: ${control.w}x${control.h}`).toBeGreaterThanOrEqual(44)
    expect(control.w, `${control.name}: ${control.w}x${control.h}`).toBeGreaterThanOrEqual(44)
  }
}

/** The account's balance and its 12 Oct check, as this browser's store holds them. */
async function stored(page: Page): Promise<{ balance: number; check: number }> {
  return page.evaluate(
    () =>
      new Promise<{ balance: number; check: number }>((resolve, reject) => {
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['accounts', 'account_anchors'])
          const accounts = tx.objectStore('accounts').getAll()
          const anchors = tx.objectStore('account_anchors').getAll()
          tx.oncomplete = () => {
            db.close()
            const account = (accounts.result as Array<{ name: string; balance: number }>).find(
              (a) => a.name === 'Example everyday'
            )!
            const check = (anchors.result as Array<{ as_of_date: string; balance: number }>).find(
              (a) => a.as_of_date === '2026-10-12'
            )!
            resolve({
              balance: Math.round(account.balance * 100) / 100,
              check: Math.round(check.balance * 100) / 100,
            })
          }
          tx.onerror = () => reject(tx.error ?? new Error('read'))
        }
        request.onerror = () => reject(request.error ?? new Error('open'))
      })
  )
}

/** The figures as they read, lowest first. */
const figures = (root: Locator) => root.getByRole('radio')

// 820 px is a tablet held upright: the computer's layout, used with a finger.
for (const width of [360, 390, 820, 1280]) {
  test.describe(`the question at ${width} px`, () => {
    test.use({
      viewport: { width, height: width < 600 ? 800 : width < 1000 ? 1180 : 900 },
      ...(width < 1000 ? { hasTouch: true, isMobile: true } : {}),
    })

    test('the lower figure moves the check, and a twin is Same payment', async ({ page }) => {
      const card = await importRows(page)
      await expect(card).toContainText('What does your bank show now?')
      await expect(card.getByTestId('waiting-twin')).toContainText(/Already in: Croissants, 8 Oct/)
      // The bakery is in no sum until it is told apart.
      await expect(card.getByTestId('waiting-import-answer')).toHaveText('Import 2 rows')
      await expect(figures(card)).toHaveText(['€192.30', '€224.80', 'Another amount'])
      await expect(card.getByTestId('waiting-import-answer')).toBeDisabled()
      await expectFits(card, width)
      await expectFingertips(card)

      // Same payment: the bakery is skipped, the figures stay.
      await card.getByTestId('waiting-twin-same').click()
      await expect(card.getByTestId('waiting-row')).toHaveCount(2)
      await expect(figures(card).first()).toHaveText('€192.30')

      // Pick the lower figure: the line under it says what the check becomes, in place.
      const before = await card.getByTestId('waiting-check-lines').boundingBox()
      await figures(card).first().click()
      await expect(figures(card).first()).toHaveAttribute('aria-checked', 'true')
      await expect(card.getByTestId('waiting-check-lines')).toHaveText(
        /^12 Oct( 2026)? check €240\.00 → €207\.50$/
      )
      expect((await card.getByTestId('waiting-check-lines').boundingBox())?.height).toBe(
        before?.height
      )
      await card.getByTestId('waiting-import-answer').click()
      await expect(
        page.getByText('2 rows imported. Example everyday is €192.30 now.')
      ).toBeVisible()
      // The card's own balance list follows.
      await expect(page.getByTestId('import-balance-today')).toHaveText('€192.30')
      await expect(card.getByTestId('import-after-waiting-done')).toBeVisible()
      await expect(card.getByTestId('import-after-waiting-done')).toBeFocused()

      // The account shows it, and its check moved with the rows.
      await page.evaluate(() => {
        window.location.hash = 'accounts'
      })
      // The card writes whole units; the Balance check writes the cents.
      await expect(page.getByTestId('account-balance').first()).toHaveText('€192', {
        timeout: 30_000,
      })
      await expectFits(page.getByTestId('account-card').first(), width)
      expect(await stored(page)).toEqual({ balance: 192.3, check: 207.5 })
    })

    test('another amount takes the nearer figure and leaves the difference in Balance checks', async ({
      page,
    }) => {
      await importRows(page)
      // After a reload the rows wait in the account's Balance check, asked the same way.
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.evaluate(() => {
        window.location.hash = 'accounts'
      })
      await page.getByTestId('account-balance-check-open').click({ timeout: 30_000 })
      const waiting = page.getByTestId('balance-check-waiting')
      await expect(waiting).toContainText('What does your bank show now?')
      await waiting.getByTestId('waiting-twin-another').click()
      await expect(figures(waiting)).toHaveText(['€160.80', '€224.80', 'Another amount'])
      await waiting.getByTestId('waiting-figure-other').click()
      await waiting.getByTestId('waiting-other-amount').fill('162.80')
      await expect(waiting.getByTestId('waiting-check-lines')).toHaveText(
        /^12 Oct( 2026)? check €240\.00 → €176\.00$/
      )
      await expectFits(page.getByTestId('balance-check'), width)
      await expectFingertips(waiting)
      await waiting.getByTestId('waiting-import-answer').click()
      await expect(page.getByText("Today's balance saved. Difference +€2.00.")).toBeVisible()
      await expect(waiting).toHaveCount(0)
      await expect(page.getByTestId('balance-check-now')).toHaveText('€162.80')
      await page.getByTestId('balance-check-close').click()

      // The difference waits in Balance checks, at the top of Accounts.
      const checks = page.getByTestId('balance-checks')
      await expect(checks.getByTestId('balance-checks-item')).toHaveCount(1)
      await expect(checks).toContainText(ACCOUNT)
      await expectFits(checks, width)
    })
  })
}
