/**
 * The example month a browser's first visit opens on (src/features/firstMonth), in a real browser.
 *
 * 1. It opens by itself, before any Dashboard is seen, and no step of it scrolls, at 320, 390, a
 *    phone on its side, a tablet and a computer. Nothing in it lies over anything else at the
 *    narrowest: the ring, its title and the rows keep clear of each other.
 * 2. A finger turns the ring one stop at a time, a swipe and the keys go a step, and the back gesture
 *    takes one back.
 * 3. Not now leads to the Dashboard with one button back in, and the month never opens again.
 * 4. Start with no account opens one empty profile, with nothing of the example in it.
 * 5. Basic goes on to Create account.
 * 6. Sign in, on its first step and in the note over the example data, leads to one's own data.
 * 7. A demo link and a link to a page show what they name, also in a tab that was in the month.
 * 8. Back from paying, in a browser that never signed in, leads to the account.
 */
import { expect, test } from '@playwright/test'
import { E2E_EMAIL, E2E_PASSWORD } from './e2e-constants'
import type { Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

const STEPS = ['start', 'statements', 'bills', 'mail', 'left', 'car', 'kept', 'offer']

const month = (page: Page) => page.getByTestId('first-month')
const at = async (page: Page, step: string) => {
  await expect(month(page)).toHaveAttribute('data-step', step)
}

async function visit(page: Page, path = '/') {
  await page.goto(path)
  await expect(month(page)).toBeVisible({ timeout: 60_000 })
}

async function goToOffer(page: Page) {
  for (const step of STEPS.slice(1)) {
    await page.getByTestId('first-month-next').click()
    await at(page, step)
  }
}

/** The example profiles and the person's own, as the local database has them, and their entries. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ id: number; name: string; entries: number }[]>((resolve, reject) => {
        const open = indexedDB.open('finance-manager')
        open.onerror = () => {
          reject(open.error ?? new Error('not opened'))
        }
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['profiles', 'transactions', 'accounts'])
          const all = ['profiles', 'transactions', 'accounts'].map((name) =>
            tx.objectStore(name).getAll()
          )
          tx.oncomplete = () => {
            db.close()
            const [profiles, ...rows] = all.map(
              ({ result }) => result as { id: number; name: string; profile_id: number }[]
            )
            resolve(
              profiles.map(({ id, name }) => ({
                id,
                name,
                entries: rows.flat().filter((row) => row.profile_id === id).length,
              }))
            )
          }
        }
      })
  )

for (const [name, width, height] of [
  ['a small phone', 320, 640],
  ['a phone', 390, 844],
  ['a phone on its side', 844, 390],
  ['a tablet', 820, 1180],
  ['a computer', 1440, 900],
] as const) {
  test(`opens by itself on ${name}, and no step scrolls`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      new MutationObserver(() => {
        const now = document.querySelector('[data-test-id="first-month"]')
          ? 'month'
          : document.querySelector('[data-test-id="app-shell"]')
            ? 'app'
            : 'boot'
        if (seen.at(-1) !== now) seen.push(now)
      }).observe(document, { childList: true, subtree: true })
    })
    await visit(page)
    // The app goes on starting under it, and its boot screen, which lies over everything, has gone.
    await expect(page.getByTestId('boot-loader')).toHaveCount(0)
    await expect(page.getByTestId('app-shell')).toBeAttached({ timeout: 60_000 })
    await expect(page.getByTestId('app-shell')).toHaveAttribute('inert', '')
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
      'boot',
      'month',
    ])
    for (const [index, step] of STEPS.entries()) {
      if (index > 0) await page.getByTestId('first-month-next').click()
      await at(page, step)
      const fits = await month(page).evaluate((screen) => {
        const box = (test: string) =>
          screen.querySelector(`[data-test-id="${test}"]`)!.getBoundingClientRect()
        const ring = box('first-month-ring')
        const title = box('first-month-title')
        return {
          tall: screen.scrollHeight - screen.clientHeight,
          wide: screen.scrollWidth - screen.clientWidth,
          // The ring beside or under the title, never over it.
          over:
            Math.min(ring.right, title.right) - Math.max(ring.left, title.left) > 1 &&
            Math.min(ring.bottom, title.bottom) - Math.max(ring.top, title.top) > 1,
        }
      })
      expect(fits, step).toEqual({ tall: 0, wide: 0, over: false })
    }
  })
}

test('turns under a finger one stop at a time, and the back gesture takes a step back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page)
  const ring = (await page.getByTestId('first-month-ring').boundingBox())!
  const on = (day: number) => {
    const angle = (day / 31) * Math.PI * 2 - Math.PI / 2
    const far = (ring.width / 240) * 102
    return [
      ring.x + ring.width / 2 + Math.cos(angle) * far,
      ring.y + ring.height / 2 + Math.sin(angle) * far,
    ] as const
  }
  // Round to the 12th in one pull: still only the next stop.
  await page.mouse.move(...on(1))
  await page.mouse.down()
  for (let day = 1.5; day <= 12; day += 0.5) await page.mouse.move(...on(day))
  await page.mouse.up()
  await at(page, 'statements')

  await page.keyboard.press('ArrowRight')
  await at(page, 'bills')
  await page.goBack()
  await at(page, 'statements')
})

test('Not now leads to the Dashboard with one way back in, and it never opens again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page)
  await page.getByTestId('first-month-next').click()
  await at(page, 'statements')
  // A phone that had put the tab away loads the page again: the month goes on where it was.
  await page.reload()
  await at(page, 'statements')

  await page.getByTestId('first-month-not-now').click()
  await expect(month(page)).toHaveCount(0)
  await expect(page.getByTestId('first-month-open')).toBeVisible({ timeout: 60_000 })
  await page.reload()
  await expect(page.getByTestId('first-month-open')).toBeVisible({ timeout: 60_000 })
  await expect(month(page)).toHaveCount(0)

  await page.getByTestId('first-month-open').click()
  await at(page, 'start')
})

test('Start with no account opens one empty profile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await visit(page)
  await goToOffer(page)
  await page.getByTestId('first-month-go').dblclick()
  await expect(month(page)).toHaveCount(0, { timeout: 60_000 })
  await expect(page.getByTestId('app-shell')).not.toHaveAttribute('inert')
  const own = (await stored(page)).filter(({ name }) => !name.startsWith('Example '))
  expect(own).toEqual([{ id: expect.any(Number), name: 'Personal Profile', entries: 0 }])
  expect(await page.evaluate(() => localStorage.getItem('currentProfileId'))).toBe(
    String(own[0]!.id)
  )
  await expect(page.getByTestId('first-month-chip')).toHaveCount(0)
  await expect(page.getByTestId('example-data-banner')).toHaveCount(0)
})

test('Basic goes on to Create account', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await visit(page)
  await goToOffer(page)
  await page.getByTestId('first-month-annual').check({ force: true })
  await expect(page.getByTestId('first-month-go')).toHaveText('Get Basic for €30 a year')
  await page.getByTestId('first-month-go').click()
  await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(month(page)).toHaveCount(0)
})

for (const [name, width, height] of [
  ['a phone', 390, 844],
  ['a computer', 1440, 900],
] as const) {
  test(`somebody with an account finds the way to their own data on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await visit(page)
    await page.getByTestId('first-month-sign-in').click()
    await expect(page.locator('#login-email')).toBeVisible({ timeout: 60_000 })
    await expect(month(page)).toHaveCount(0)
    await page.locator('#login-email').fill(E2E_EMAIL)
    await page.locator('#login-password').fill(E2E_PASSWORD)
    await expect(page.locator('button[type="submit"]')).toHaveText('Sign in')
    await page.locator('button[type="submit"]').click()
    // In account mode only somebody signed in sees the Dashboard.
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
    expect(await page.evaluate(() => localStorage.getItem('finance_storage_mode'))).toBe(
      'self-hosted'
    )
    await expect(page.locator('#login-email')).toHaveCount(0)
    await expect(page.getByTestId('example-data-banner')).toHaveCount(0)
    await expect(month(page)).toHaveCount(0)
  })

  test(`and after Not now, in the note over the example data, on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await visit(page)
    await page.getByTestId('first-month-not-now').click()
    await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })
    if (width < 600) await page.getByTestId('example-data-toggle').click()
    await page.getByTestId('example-data-sign-in').click()
    await expect(page.locator('#login-email')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('button[type="submit"]')).toHaveText('Sign in')
  })
}

test('gives way to a link opened in the same tab, and the app behind it takes no keys', async ({
  page,
}) => {
  await visit(page)
  await page.getByTestId('first-month-next').click()
  await at(page, 'statements')
  await expect(page.getByTestId('app-shell')).toBeAttached({ timeout: 60_000 })
  await page.keyboard.press('Control+k')
  await page.getByTestId('first-month-not-now').click()
  await expect(page.getByTestId('first-month-open')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('[aria-modal="true"]:visible')).toHaveCount(0)

  await page.getByTestId('first-month-open').click()
  await at(page, 'start')
  await page.goto('/?demo=high')
  await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 60_000 })
  await expect(month(page)).toHaveCount(0)
})

for (const path of ['/?demo=mid', '/#transactions']) {
  test(`stays away from ${path}`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 60_000 })
    await expect(month(page)).toHaveCount(0)
  })
}

const PAID = '/?billing=success&plan=basic&interval=annual#settings'

test('back from a payment in another browser, the way leads to the account', async ({ page }) => {
  await page.goto(PAID)
  await expect(page.locator('#login-email')).toBeVisible({ timeout: 60_000 })
  await expect(month(page)).toHaveCount(0)
  // Google sign-in comes back to the plain address, in the same tab.
  await page.goto('/')
  await page.locator('#login-email').fill(E2E_EMAIL)
  await page.locator('#login-password').fill(E2E_PASSWORD)
  await page.locator('button[type="submit"]').click()
  // Signed in, Settings is on Billing and waits for the plan that was paid for.
  await expect(page.getByTestId('settings-tab-billing')).toHaveAttribute('aria-current', 'page', {
    timeout: 60_000,
  })
  await expect(page.getByText('Confirming your subscription with Stripe…').first()).toBeVisible()
})

test('back from a payment, going on with no account stays that way', async ({ page }) => {
  await page.goto(PAID)
  await page.getByTestId('try-no-account').click()
  await expect(page.locator('#login-email')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.getByTestId('settings-section-general')).toBeVisible({ timeout: 60_000 })
  await page.reload()
  await expect(page.getByTestId('settings-section-general')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('#login-email')).toHaveCount(0)
})
