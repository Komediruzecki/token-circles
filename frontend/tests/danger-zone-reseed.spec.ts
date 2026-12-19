/**
 * Settings, Danger Zone, Reseed Demo Data in local-first, at 360x800 and 1280x800.
 *
 * maff's decision: the reseed deletes the selected example profile or all of them, never a profile
 * the person made. The confirmation says what goes and what stays.
 *
 * 1. With the person's own profile as the Target Profile, the confirmation offers no choice, says
 *    their profile is kept, and names it.
 * 2. With an example as the Target Profile it offers that example only, or all of them, and the
 *    lines follow the choice.
 * 3. Reseeding the one example leaves the person's profile and its rows as they were, keeps the
 *    example's profile id, and fills it with fresh rows.
 *
 * EVIDENCE_DIR, when set, receives a screenshot of each confirmation.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import { onboardingDecided } from './onboarding-decided'
import type { BrowserContext, Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

const EVIDENCE_DIR = process.env.EVIDENCE_DIR

type Row = Record<string, unknown>

async function startLocal(context: BrowserContext): Promise<void> {
  const decided = onboardingDecided(['local'])
  await context.addInitScript(
    ({ decided }) => {
      if (sessionStorage.getItem('danger-reseed-init') === '1') return
      sessionStorage.setItem('danger-reseed-init', '1')
      localStorage.setItem('darkMode', 'false')
      localStorage.setItem('finance_storage_mode', 'serverless')
      for (const [k, v] of decided) localStorage.setItem(k, v)
    },
    { decided }
  )
}

/** Every row of `store` in the local database. */
async function rows(page: Page, store: string): Promise<Row[]> {
  return page.evaluate(
    (name) =>
      new Promise<Row[]>((resolve, reject) => {
        const open = indexedDB.open('finance-manager')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const request = db.transaction(name, 'readonly').objectStore(name).getAll()
          request.onsuccess = () => {
            db.close()
            resolve(request.result as Row[])
          }
          request.onerror = () => reject(request.error)
        }
      }),
    store
  )
}

/** Adds the person's own profile with one transaction, straight into the local database. */
async function addOwnProfile(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('finance-manager')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['profiles', 'transactions'], 'readwrite')
          const add = tx.objectStore('profiles').add({
            name: 'Our flat',
            created_at: '2026-11-01T09:00:00.000Z',
          })
          add.onsuccess = () => {
            tx.objectStore('transactions').add({
              profile_id: add.result,
              description: 'Invented groceries',
              amount: 31.4,
              type: 'expense',
              date: '2026-11-02',
              currency: 'EUR',
              category_id: null,
              account_id: null,
              created_at: '2026-11-02T09:00:00.000Z',
              updated_at: '2026-11-02T09:00:00.000Z',
            })
          }
          tx.oncomplete = () => {
            db.close()
            resolve(add.result as number)
          }
          tx.onerror = () => reject(tx.error)
        }
      })
  )
}

async function shoot(page: Page, name: string): Promise<void> {
  if (!EVIDENCE_DIR) return
  await page
    .getByTestId('danger-reseed-confirm')
    .screenshot({ path: `${EVIDENCE_DIR}/${name}.png` })
}

/** No element wider than the page, and every choice a 44 px target on a phone. */
async function fits(page: Page, phone: boolean): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0)
  if (!phone) return
  for (const choice of await page.locator('[data-test-id="danger-reseed-scope"] label').all()) {
    const box = await choice.boundingBox()
    // Rounded, as the other touch-target checks round it: layout lands on sub-pixels (43.99997 at
    // 360 px), and a 44 px target that the browser lays out a hair short is still one.
    expect(Math.round(box!.height), 'choice is a 44 px target').toBeGreaterThanOrEqual(44)
  }
}

for (const vp of [
  { width: 360, height: 800, label: '360x800', phone: true },
  { width: 1280, height: 800, label: '1280x800', phone: false },
]) {
  test.describe(`Reseed Demo Data at ${vp.label}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      ...(vp.phone ? { hasTouch: true, isMobile: true } : {}),
    })

    test('resets the chosen example and keeps the profile the person made', async ({
      page,
      context,
    }) => {
      test.setTimeout(180_000)
      await startLocal(context)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })
      const own = await addOwnProfile(page)
      const profiles = await rows(page, 'profiles')
      const mid = profiles.find((p) => p.name === 'Example Mid Income')!.id as number
      const ownRowsBefore = (await rows(page, 'transactions')).filter((r) => r.profile_id === own)
      const midRowIdsBefore = new Set(
        (await rows(page, 'transactions')).filter((r) => r.profile_id === mid).map((r) => r.id)
      )

      await page.goto(`${E2E_BASE}/#settings?tab=exports`, { waitUntil: 'domcontentloaded' })
      await page.reload({ waitUntil: 'domcontentloaded' })
      const select = page.locator('#danger-profile-select')
      await expect(select).toBeVisible({ timeout: 60_000 })

      // 1. The person's own profile: no choice, and it is named as kept.
      await select.selectOption(String(own))
      await page.getByTestId('danger-reseed-button').click()
      const confirm = page.getByTestId('danger-reseed-confirm')
      await expect(confirm).toContainText('"Our flat" is your own profile')
      await expect(page.getByTestId('danger-reseed-scope')).toHaveCount(0)
      const lines = page.getByTestId('danger-reseed-lines')
      const resets = page.getByTestId('danger-reseed-resets').locator('li')
      // Each profile it resets, with when it was made and its rows, so one of the person's own
      // would stand out by more than its name.
      await expect(resets).toHaveCount(3)
      await expect(resets.nth(0)).toHaveText(
        /^Example Low Income, made \d{1,2} [A-Z][a-z]{2} \d{4}, [\d,]+ transactions$/
      )
      await expect(confirm).toContainText(
        'Deletes everything in them and fills them with fresh sample data:'
      )
      await expect(lines).toContainText('Keeps your own profiles as they are: Our flat.')
      await expect(lines).toContainText("This can't be undone.")
      await fits(page, vp.phone)
      await shoot(page, `reseed-own-target-${vp.label}`)
      await confirm.getByRole('button', { name: 'Cancel' }).click()

      // 2. An example: that one only, or all of them.
      await select.selectOption(String(mid))
      await page.getByTestId('danger-reseed-button').click()
      await expect(page.getByTestId('danger-reseed-scope-profile')).toBeChecked()
      await expect(page.getByTestId('danger-reseed-scope')).toContainText('Only Example Mid Income')
      await expect(resets).toHaveCount(1)
      await expect(resets.nth(0)).toContainText('Example Mid Income, made ')
      await expect(confirm).toContainText(
        'Deletes everything in it and fills it with fresh sample data:'
      )
      await expect(lines).toContainText(
        'Leaves Example Low Income and Example High Income as they are.'
      )
      await expect(lines).toContainText('Keeps your own profiles as they are: Our flat.')
      await fits(page, vp.phone)
      await shoot(page, `reseed-example-only-${vp.label}`)
      await page.getByTestId('danger-reseed-scope-all').check()
      await expect(resets).toHaveCount(3)
      await expect(lines).not.toContainText('Leaves Example')
      await shoot(page, `reseed-example-all-${vp.label}`)
      await page.getByTestId('danger-reseed-scope-profile').check()

      // 3. Reseed that example. The example in use stays in use.
      const current = await page.evaluate(() => localStorage.getItem('currentProfileId'))
      await Promise.all([
        page.waitForEvent('load', { timeout: 120_000 }),
        page.getByTestId('danger-reseed-confirm-button').click(),
      ])
      await expect(page.getByTestId('profile-dropdown-btn')).toBeVisible({ timeout: 60_000 })
      expect(await page.evaluate(() => localStorage.getItem('currentProfileId'))).toBe(current)

      const after = await rows(page, 'profiles')
      expect(after.map((p) => p.name).sort()).toEqual([
        'Example High Income',
        'Example Low Income',
        'Example Mid Income',
        'Our flat',
      ])
      expect(after.find((p) => p.name === 'Example Mid Income')!.id).toBe(mid)
      const transactions = await rows(page, 'transactions')
      expect(transactions.filter((r) => r.profile_id === own)).toEqual(ownRowsBefore)
      const midRows = transactions.filter((r) => r.profile_id === mid)
      expect(midRows.length).toBeGreaterThan(1000)
      expect(midRows.filter((r) => midRowIdsBefore.has(r.id))).toEqual([])
    })
  })
}
