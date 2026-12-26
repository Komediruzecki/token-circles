/**
 * A message stands at the foot of the screen, and at its top while a dialog is open. It fades in at
 * its new place, both ways, and is only there at once for someone who asked for less motion. On a
 * phone it stands under the title of a sheet that reaches up to it, and news waits for the sheet.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './test-helpers'
import type { Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

/**
 * What has faded so far, once nothing on the messages' box moves any more. A frame later, so that each
 * fade has been reported, also where the page was too busy to draw any of it.
 */
const faded = async (page: Page) => {
  await page.locator('[data-toast-container]').evaluate(async (box) => {
    await Promise.allSettled(box.getAnimations().map((fade) => fade.finished))
    await new Promise(requestAnimationFrame)
  })
  return page.evaluate(() => (window as unknown as { faded: string[] }).faded.join(' '))
}

/** The example household with one message up, and a record of what fades on the messages' box. */
async function withMessage(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_onboarding:local', 'skipped')
  })
  await page.goto(`${E2E_BASE}/?demo=mid#categories`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('categories-header')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(async (path) => {
    type Toasts = { addToast: (message: string, type: string, opts: object) => void }
    const store = (await import(/* @vite-ignore */ path)) as Toasts
    store.addToast('Budget saved', 'success', { durationMs: 120_000 })
    const faded: string[] = []
    Object.assign(window, { faded })
    document.addEventListener('animationstart', (e) => {
      if (e.target instanceof Element && e.target.matches('[data-toast-container]')) {
        faded.push(/toastsAt(Top|Foot)/.exec(e.animationName)?.[1] ?? e.animationName)
      }
    })
  }, '/src/core/toastStore.ts')
  await expect(page.getByText('Budget saved')).toBeVisible()
}

/** The message's top edge, in a window 720 px tall. */
const top = async (page: Page) =>
  Math.round((await page.getByText('Budget saved').boundingBox())?.y ?? -1)

async function thereAndBack(page: Page) {
  await page.getByTestId('edit-category-btn').first().click()
  await expect.poll(() => top(page)).toBeLessThan(100)
  await faded(page)
  await page.getByRole('button', { name: 'Close category dialog' }).click()
  await expect.poll(() => top(page)).toBeGreaterThan(400)
}

test('a message fades in at the top with a dialog, and at the foot when it shuts', async ({
  page,
}) => {
  await withMessage(page)
  // The box fades in with its first message: this one, or the example's badges if they came before the
  // record began.
  const before = await faded(page)
  expect(before).toMatch(/^(Foot)?$/)
  await thereAndBack(page)
  expect(await faded(page)).toBe(`${before} Top Foot`.trim())
})

test('it stands beside an open drawer, clear of its name and its cross', async ({ page }) => {
  await withMessage(page)
  await page.evaluate(() => {
    window.location.hash = '#accounts'
  })
  await page.locator('[data-test-id^="account-circle-node-"]').first().click()
  const drawer = page.locator('[data-side-sheet]')
  await expect(drawer).toBeVisible()
  await expect.poll(() => top(page)).toBeLessThan(100)
  const [message, edge] = await Promise.all([
    page.locator('[data-toast-container]').boundingBox(),
    drawer.boundingBox(),
  ])
  expect(message!.x).toBeGreaterThan(0)
  expect(message!.x + message!.width).toBeLessThanOrEqual(edge!.x)
})

test('with less motion it is there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await withMessage(page)
  await thereAndBack(page)
  expect(await faded(page)).toBe('')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('it covers neither the title nor the cross of a tall sheet, and news waits', async ({
    page,
  }) => {
    await withMessage(page)
    await page.evaluate(async (path) => {
      type Toasts = { addToast: (message: string, type: string, opts: object) => void }
      const store = (await import(/* @vite-ignore */ path)) as Toasts
      store.addToast('Badge unlocked: One month.', 'success', {
        waits: true,
        durationMs: 120_000,
      })
    }, '/src/core/toastStore.ts')
    const news = page.getByText('Badge unlocked: One month.')
    await expect(news).toBeVisible()
    await page.getByTestId('edit-category-btn').first().click()
    const sheet = page.getByRole('dialog').filter({ visible: true })
    const cross = sheet.getByRole('button', { name: 'Close category dialog' })
    await expect(cross).toBeVisible()
    await expect(news).toHaveCount(0)

    const apart = async (part: ReturnType<Page['locator']>) => {
      const [message, box] = await Promise.all([
        page.locator('[data-toast-container]').boundingBox(),
        part.boundingBox(),
      ])
      return message!.y + message!.height <= box!.y || message!.y >= box!.y + box!.height
    }
    await expect.poll(() => apart(cross)).toBe(true)
    await expect.poll(() => apart(sheet.getByRole('heading').first())).toBe(true)

    await cross.click()
    await expect(news).toBeVisible()
  })
})
