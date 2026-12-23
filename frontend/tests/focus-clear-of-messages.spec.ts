/**
 * On a phone a message stands across the screen, above the add button. A control that takes the
 * keyboard's focus is scrolled clear of it: the page keeps the messages' height free at its foot
 * while one is open (--message-room, ToastContainer.tsx). Without that, 12 of the first 90 stops on
 * Categories lay under it. Only a page's last row can still stand there, with nothing left to
 * scroll. The example household, as a guest.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './test-helpers'
import type { Page } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  storageState: { cookies: [], origins: [] },
})

/** The room the page keeps at its foot when it scrolls to something, in px. */
const roomAtFoot = (page: Page) =>
  page.evaluate(() =>
    parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingBottom)
  )

test('a control that takes the focus is never left under a message', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_onboarding:local', 'skipped')
  })
  await page.goto(`${E2E_BASE}/?demo=mid#categories`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('categories-header')).toBeVisible({ timeout: 30_000 })

  // The badges' own message comes first and goes; ours stays for the whole walk.
  await page.evaluate(
    async ([badgesPath, toastsPath]) => {
      type Badges = { refreshAchievements: () => Promise<unknown> }
      type Toasts = {
        toasts: () => { id: number }[]
        removeToast: (id: number) => void
        addToast: (message: string, type: string, opts: object) => void
      }
      await ((await import(/* @vite-ignore */ badgesPath)) as Badges).refreshAchievements()
      const store = (await import(/* @vite-ignore */ toastsPath)) as Toasts
      for (const item of store.toasts()) store.removeToast(item.id)
      store.addToast('Budget saved', 'success', { durationMs: 120_000 })
    },
    ['/src/core/achievementsStore.ts', '/src/core/toastStore.ts']
  )
  const message = page.getByText('Budget saved')
  await expect(message).toBeVisible()
  await expect.poll(() => roomAtFoot(page)).toBeGreaterThan(96 + 40)

  const covered: string[] = []
  let rows = 0
  for (let step = 0; step < 70; step++) {
    await page.keyboard.press('Tab')
    const stop = await page.evaluate(() => {
      const el = document.activeElement
      const toast = document.querySelector('[data-toast-container] > *')
      if (!el || el === document.body || !toast || toast.contains(el)) return null
      const box = el.getBoundingClientRect()
      const over = toast.getBoundingClientRect()
      const root = document.documentElement
      return {
        name: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40),
        inMain: el.closest('main') !== null,
        atEnd: root.scrollTop + window.innerHeight >= root.scrollHeight - 1,
        under: box.top < over.bottom && box.bottom > over.top && box.right > over.left,
      }
    })
    if (stop?.inMain) rows++
    if (stop?.under && !stop.atEnd) covered.push(stop.name)
  }
  expect(rows, 'stops on the page itself').toBeGreaterThan(30)
  expect(covered).toEqual([])

  await page.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect.poll(() => roomAtFoot(page)).toBe(96)
})
