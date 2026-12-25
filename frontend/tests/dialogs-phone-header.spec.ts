/**
 * Dialogs and sheets on a phone stay clear of the top of the screen: the strip with the menu
 * button, and the status bar's ground strip above it on a phone that lets the page run under its
 * notch (`body::before` in styles/index.css, as tall as the top safe-area inset).
 *
 * Reported on an iPhone 13 Pro: the quick bill editor opened from the Dashboard's Subscriptions
 * view ran up under the top of the screen and its close button was partly covered. A tall sheet
 * stopped 16 px from the top whatever the inset was, so on a notched screen its header slid under
 * the status bar's strip, which is drawn above everything.
 *
 * Each dialog is opened the way a person opens it, and checked three ways: at the centre of its
 * close button the page hit-tests the close button (nothing lies over it, a message that is up at
 * the time included), the close button and the dialog both start below the inset, and the dialog is
 * on screen. Run at the iPhone 13 Pro's full 390 x 844 and at 390 x 664, about what Safari leaves
 * with its toolbars showing, where a tall sheet reaches its max height. The inset is simulated
 * through --safe-top, the one custom property every top layer reads it from, because
 * env(safe-area-inset-top) cannot be set in a desktop browser. Local-first, on the demo data the
 * app seeds on first run.
 */
import { expect, test } from '@playwright/test'
import {
  gotoServerless,
  openFullTransactionForm,
  openPageAdd,
  openQuickEntry,
} from './test-helpers'
import { sheetAtRest } from './line-form'
import type { Locator, Page } from '@playwright/test'

/** The status bar of a notched iPhone in portrait, in CSS px. */
const NOTCH = 47

test.use({ storageState: { cookies: [], origins: [] }, hasTouch: true, isMobile: true })

/** Pretend the page runs under a notch `inset` px tall. */
async function simulateInset(page: Page, inset: number) {
  if (inset === 0) return
  await page.addInitScript((px) => {
    const apply = () => {
      const style = document.createElement('style')
      style.textContent = `:root { --safe-top: ${px}px !important; }`
      document.head.append(style)
    }
    if (document.head) apply()
    else document.addEventListener('DOMContentLoaded', apply, { once: true })
  }, inset)
}

/**
 * Puts a message up, or takes it away again. A phone shows messages across its top while a dialog is
 * open, and under the title of one that reaches up there (ToastContainer.tsx): they lay over the
 * cross. Only up while a dialog is measured, so that it lies over nothing the test presses next.
 */
async function message(page: Page, up: boolean) {
  await page.evaluate(
    async ({ path, up }) => {
      type Store = {
        addToast: (message: string, type: string, opts: object) => void
        removeToastsByChannel: (channel: string) => void
      }
      const store = (await import(/* @vite-ignore */ path)) as Store
      if (up) store.addToast('Budget saved', 'success', { channel: 'spec', durationMs: 60_000 })
      else store.removeToastsByChannel('spec')
    },
    { path: '/src/core/toastStore.ts', up }
  )
  await expect(page.getByText('Budget saved')).toHaveCount(up ? 1 : 0)
}

/** The control that shuts `dialog`: a labelled close button, else its Cancel or Close. */
function closeOf(dialog: Locator): Locator {
  return dialog
    .locator('button[aria-label^="Close" i]')
    .or(dialog.getByRole('button', { name: /^(Cancel|Close)$/ }))
    .first()
}

/** The three checks, with the numbers in the message when one fails. */
async function expectClearOfTheTop(dialog: Locator, inset: number, what: string) {
  const close = closeOf(dialog)
  await expect(close, `${what}: has a close control`).toBeVisible()
  // Let an opening animation finish: a sheet that slides up, and a form's sheet that grows to the
  // height of its questions (420 ms), is measured where it comes to rest.
  await sheetAtRest(dialog)
  await message(dialog.page(), true)
  const measured = await close.evaluate((button) => {
    const box = button.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    // The panel: the outermost box between the button and its dialog that is not the full-screen
    // scrim. Some dialogs put role="dialog" on the scrim itself (GoalsRedesign).
    const dialogEl = button.closest('[role="dialog"], [role="alertdialog"]') ?? button
    const coversScreen = (r: DOMRect) =>
      r.top <= 0 && r.left <= 0 && r.bottom >= window.innerHeight && r.right >= window.innerWidth
    let panel: Element = button
    for (let el: Element | null = button; el; el = el.parentElement) {
      if (!coversScreen(el.getBoundingClientRect())) panel = el
      if (el === dialogEl) break
    }
    const dialogBox = panel.getBoundingClientRect()
    return {
      hitsClose: hit !== null && button.contains(hit),
      hit: hit ? `${hit.tagName.toLowerCase()}.${hit.getAttribute('class') ?? ''}` : 'nothing',
      closeTop: Math.round(box.top),
      dialogTop: Math.round(dialogBox.top),
      dialogBottom: Math.round(dialogBox.bottom),
      viewport: window.innerHeight,
    }
  })
  await message(dialog.page(), false)
  const detail = `${what} at inset ${inset}: ${JSON.stringify(measured)}`
  expect(measured.hitsClose, detail).toBe(true)
  expect(measured.dialogTop, detail).toBeGreaterThanOrEqual(inset)
  expect(measured.closeTop, detail).toBeGreaterThanOrEqual(inset)
  expect(measured.dialogBottom, detail).toBeLessThanOrEqual(measured.viewport + 1)
}

/** Each page's add dialog: [page, the add action's test id]. */
const PAGE_ADDS: [string, string][] = [
  ['accounts', 'add-account-btn'],
  ['bills', 'add-bill-btn'],
  ['goals', 'add-goal-btn'],
  ['categories', 'add-category-btn'],
  ['budgets', 'add-allocation-btn'],
  ['loans', 'add-loan-btn'],
  ['housing', 'add-housing-btn'],
  ['portfolio', 'add-holding-btn'],
  ['retirement', 'add-retirement-goal-btn'],
]

/** The modal dialog on top. */
const topDialog = (page: Page) =>
  page.locator('[role="dialog"][aria-modal="true"]:visible, [role="alertdialog"]:visible').last()

for (const height of [844, 664]) {
  for (const inset of [0, NOTCH]) {
    test.describe(`on a 390 x ${height} phone, top inset ${inset}px`, () => {
      test.use({ viewport: { width: 390, height } })

      test.beforeEach(async ({ page }) => {
        test.setTimeout(90_000)
        await simulateInset(page, inset)
      })

      test('the quick bill editor from the Subscriptions view', async ({ page }) => {
        await gotoServerless(page, 'dashboard?focus=subscriptions', 'dashboard-subscriptions-view')
        const item = page.locator('[data-test-id^="subs-phone-item-"]').first()
        await item.scrollIntoViewIfNeeded()
        await item.click()
        const editor = page.getByTestId('bill-modal')
        await expect(editor).toBeVisible()
        await expectClearOfTheTop(editor, inset, 'bill editor')
      })

      test('the quick entry sheet and the full transaction form', async ({ page }) => {
        await gotoServerless(page, 'transactions', 'page-transactions')
        const quick = await openQuickEntry(page)
        await expectClearOfTheTop(quick, inset, 'quick entry')
        await page.keyboard.press('Escape')
        await expect(quick).toBeHidden()
        const form = await openFullTransactionForm(page)
        await expectClearOfTheTop(form, inset, 'transaction form')
      })

      test("every page's add dialog", async ({ page }) => {
        test.setTimeout(180_000)
        await gotoServerless(page, 'dashboard', 'app-shell')
        for (const [route, add] of PAGE_ADDS) {
          await page.evaluate((hash) => (window.location.hash = hash), route)
          await openPageAdd(page, add)
          const dialog = topDialog(page)
          await expect(dialog).toBeVisible()
          await expectClearOfTheTop(dialog, inset, `${route} add dialog`)
          // A form that opens at a question (Set a budget, at its categories) shuts that first.
          const open = page.locator('[role="dialog"][aria-modal="true"]:visible')
          await expect
            .poll(async () => {
              if ((await open.count()) > 0) await page.keyboard.press('Escape')
              return open.count()
            })
            .toBe(0)
        }
      })
    })
  }
}
