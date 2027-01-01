/**
 * Balance checks on a phone (L3): the Accounts page lists a check that is off, an account's
 * Balance check comes up from the bottom and says by how much and which way (with what the app
 * counted, what the account allows and the period), and it all fits a 360 px wide screen with no
 * sideways scroll and every button a fingertip target (44 px or more both ways). Accept keeps the
 * difference on record. Local-first, with a made-up account, row and checks written straight into
 * this browser's store.
 */
import { expect, test } from '@playwright/test'
import { small } from './fingertips'
import { keysUp, room, withKeys } from './on-screen-keys'
import { atRest, gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const LONG_ACCOUNT = 'Example everyday account with a name long enough to wrap'

/** An account with one row, its opening check and a statement check 20.00 below the app's count. */
async function seedCheckedAccount(page: Page): Promise<void> {
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const profileId = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['accounts', 'transactions', 'account_anchors'], 'readwrite')
          const add = tx.objectStore('accounts').add({
            name,
            type: 'giro',
            balance: 950,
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
            tx.objectStore('transactions').add({
              profile_id: profileId,
              type: 'expense',
              description: 'Example groceries',
              amount: 30,
              currency: 'EUR',
              date: '2026-10-10',
              account_id: accountId,
              created_at: '2026-10-10T08:00:00.000Z',
            })
            const anchor = (fields: Record<string, unknown>) => ({
              account_id: accountId,
              profile_id: profileId,
              currency: 'EUR',
              holds: null,
              note: '',
              drift_at_save: null,
              accepted_at: null,
              created_at: '2026-10-15T08:00:00.000Z',
              updated_at: '2026-10-15T08:00:00.000Z',
              ...fields,
            })
            tx.objectStore('account_anchors').add(
              anchor({ as_of_date: '2026-09-30', balance: 1000, source: 'migrated' })
            )
            tx.objectStore('account_anchors').add(
              anchor({
                as_of_date: '2026-10-14',
                balance: 950,
                source: 'statement',
                holds: 70,
                drift_at_save: -20,
              })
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
}

/** Every button in `root`, as a tap meets it, is 44 px or more both ways. */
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

test.describe('balance checks, at 360 px', () => {
  test('list a check that is off, open its reset view, fit the screen and accept @smoke', async ({
    page,
  }) => {
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seedCheckedAccount(page)
    await page.evaluate(() => {
      window.location.hash = 'accounts'
    })

    // Balance checks, at the top of Accounts: the one check that is off.
    const checks = page.getByTestId('balance-checks')
    await expect(checks).toBeVisible({ timeout: 30_000 })
    await expect(checks.getByTestId('balance-checks-item')).toHaveCount(1)
    await expect(checks).toContainText('1 check is off by more than its account allows.')
    await expectFits(checks)
    await expectFingertips(checks, 1)

    // The account's own line, and its Balance check.
    const accountCard = page.getByTestId('account-card')
    await expect(accountCard).toContainText('Checked 14 Oct')
    const line = page.getByTestId('account-balance-check')
    await expect(line).toContainText('1 check to look at')
    await expectFingertips(line, 1)
    await expectFits(accountCard)
    await line.getByTestId('account-balance-check-open').click()

    const dialog = page.getByTestId('balance-check')
    await expect(dialog).toBeVisible()
    await atRest(page)
    // It stands on the bottom edge, with its one button in sight.
    const sheet = await dialog.boundingBox()
    expect(Math.round((sheet?.y ?? 0) + (sheet?.height ?? 0))).toBe(740)
    await expect(dialog.getByTestId('balance-check-enter-today')).toBeInViewport()
    await expect(dialog.getByTestId('balance-check-line').first()).toContainText('950.00')
    const reset = dialog.getByTestId('balance-check-reset')
    await expect(reset).toBeVisible()
    await expect(reset.getByTestId('balance-check-difference')).toHaveText(
      '€20.00 less than the app counted.'
    )
    await expect(reset).toContainText('The app counted')
    await expect(reset).toContainText('970.00')
    await expect(reset).toContainText('1 Oct to 14 Oct 2026, 1 row')
    await expect(dialog.getByTestId('balance-check-holds')).toContainText('70.00 held')
    await expectFits(dialog)
    await expectFingertips(dialog, 3)

    // Today's balance opens its form, which fits too, and its Save is the one button at the foot.
    await dialog.getByTestId('balance-check-enter-today').click()
    await expect(dialog.getByTestId('balance-check-today-input')).toBeVisible()
    await expect(dialog.getByTestId('balance-check-today-save')).toBeInViewport()
    await expect(dialog.getByTestId('balance-check-enter-today')).toHaveCount(0)
    await expectFits(dialog)
    // "Overdrawn" is drawn 36 px high, and a finger gets it 4 px around as well.
    expect(await small(page, { within: '[data-test-id="balance-check"]' })).toEqual([])

    // What is asked has room for its last word on the narrowest phone too.
    await page.setViewportSize({ width: 320, height: 640 })
    const beyond = dialog
      .getByText("Your bank's balance now", { exact: true })
      .evaluate((words) => {
        const row = words.closest('[data-line]')!.getBoundingClientRect()
        return words.getBoundingClientRect().left + words.scrollWidth - row.right
      })
    expect(await beyond).toBeLessThanOrEqual(0)
    await page.setViewportSize({ width: 360, height: 740 })

    await reset.getByTestId('balance-check-accept').click()
    await expect(dialog.getByTestId('balance-check-reset')).toHaveCount(0)
    await expect(dialog.getByTestId('balance-check-line').first()).toContainText('accepted')
    await dialog.getByTestId('balance-check-close').click()
    await expect(page.getByTestId('balance-checks')).toHaveCount(0)
  })
})

test.describe('balance checks with the Orbit add button, on a 390 px phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("the card's Balance check and the list's Open stay clear of the add button", async ({
    page,
  }) => {
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seedCheckedAccount(page)
    await page.evaluate(() => {
      window.location.hash = 'accounts'
    })
    const open = page.getByTestId('balance-checks-open')
    const check = page.getByTestId('account-balance-check-open')
    await expect(open).toBeVisible({ timeout: 30_000 })
    await expect(check).toBeVisible()

    // A phone has no lane: the add button rests at the bottom right and the page scrolls under
    // it. A control is clear of it at every scroll position when it ends left of the button's
    // disc and the 6 px halo around it, the circle redesign/add-button-sweep.ts measures.
    const discLeft = await page.getByTestId('orbit-add-btn').evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.left - 6
    })
    for (const control of [open, check]) {
      const box = await control.boundingBox()
      expect(box, 'the control is on the page').not.toBeNull()
      const right = Math.round((box?.x ?? 0) + (box?.width ?? 0))
      expect(right, `${await control.innerText()} ends at ${right}px`).toBeLessThanOrEqual(
        Math.floor(discLeft)
      )
    }
  })
})

for (const [name, size, taken] of [
  ['held upright', { width: 390, height: 844 }, 440],
  ['320 px wide', { width: 320, height: 568 }, 340],
  ['on its side', { width: 844, height: 390 }, 240],
] as const) {
  test.describe(`today's balance, on a phone ${name}`, () => {
    test.use({ viewport: size })

    test('is typed with its question and Save in sight over the keyboard', async ({ page }) => {
      await withKeys(page, taken)
      await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
      await page.getByTestId('onboarding-skip').click()
      await page.getByTestId('confirm-accept').click()
      await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
      await seedCheckedAccount(page)
      await page.evaluate(() => {
        window.location.hash = 'accounts'
      })
      await page.getByTestId('account-balance-check-open').tap({ timeout: 30_000 })
      const dialog = page.getByTestId('balance-check')
      await atRest(page)
      await dialog.getByTestId('balance-check-enter-today').tap()
      const field = dialog.getByTestId('balance-check-today-input')
      await expect(field).toBeFocused()
      await expect.poll(() => keysUp(page), 'one tap brings the keyboard').toBe(true)
      await expect.poll(() => room(page)).toBe(size.height - taken)
      await atRest(page)

      const save = dialog.getByTestId('balance-check-today-save')
      const covered = () =>
        page.evaluate(
          ([left, ...found]) =>
            found.flatMap((one) => {
              const el = document.querySelector(`[data-test-id="${String(one)}"]`)!
              const seen = el.closest('[data-line]') ?? el
              const { top, bottom } = seen.getBoundingClientRect()
              const { x, y, width, height } = el.getBoundingClientRect()
              const met = document.elementFromPoint(x + width / 2, y + height / 2)
              return top >= 0 && bottom <= Number(left) + 1 && seen.contains(met)
                ? []
                : [`${String(one)}: ${top} to ${bottom} of ${String(left)}`]
            }),
          [size.height - taken, 'balance-check-today-input', 'balance-check-today-save'] as const
        )
      await expect.poll(covered).toEqual([])

      // Nothing typed is refused, and what that says is in sight as well.
      await save.tap()
      const words = dialog.getByText('Enter the balance as a number, like 1250.')
      await expect(words).toBeVisible()
      await expect
        .poll(() => words.evaluate((el) => Math.round(el.getBoundingClientRect().bottom)))
        .toBeLessThanOrEqual(size.height - taken)
      // And so is the button for a balance below zero ("Overdrawn" here): an iPhone's keys have no minus.
      // On its side it slid under the keyboard, below what was said.
      const below = dialog.getByTestId('balance-check-today-input-below')
      await expect(below).toHaveText('Overdrawn')
      await expect
        .poll(() =>
          below.evaluate((el, left) => {
            const { top, bottom, x, y, width, height } = el.getBoundingClientRect()
            const met = document.elementFromPoint(x + width / 2, y + height / 2)
            return top >= 0 && bottom <= left + 1 && el.contains(met)
              ? 'in sight'
              : `${Math.round(top)} to ${Math.round(bottom)} of ${left}`
          }, size.height - taken)
        )
        .toBe('in sight')

      await page.keyboard.type('950')
      await save.tap()
      await expect(dialog.getByTestId('balance-check-today-input')).toHaveCount(0)
      await expect(dialog.getByTestId('balance-check-line').first()).toContainText('950.00')
    })
  })
}
