/**
 * A form for something new begins at its first question on a phone, with the keyboard for it: nobody has to tap
 * it first. An iPhone brings its keyboard up only for a field that takes the focus within the tap itself, so
 * the keyboard here is as strict (on-screen-keys.ts). It never stands over the question or over the form's
 * button: upright, on the narrowest phone, with the phone on its side, or on a tablet.
 *
 * Local-first, with the example data.
 */
import { expect, test } from '@playwright/test'
import { viaApp } from './form-errors-helpers'
import { choose, sheetAtRest } from './line-form'
import { keysUp, room, withKeys } from './on-screen-keys'
import { gotoServerless, openPageAdd } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true })

/** The page, its add, the dialog and its first question. */
const NEW: [route: string, add: string, dialog: string, first: string][] = [
  ['bills', 'add-bill-btn', 'bill-modal', 'name'],
  ['accounts', 'add-account-btn', 'account-dialog', 'name'],
  ['categories', 'add-category-btn', 'category-modal', 'name'],
  ['goals', 'add-goal-btn', 'goals-modal', 'name'],
  ['loans', 'add-loan-btn', 'loans-modal', 'name'],
  ['housing', 'add-housing-btn', 'housing-modal', 'property_name'],
  ['portfolio', 'add-holding-btn', 'portfolio-modal', 'ticker'],
  ['retirement', 'add-retirement-goal-btn', 'retirement-modal', 'name'],
  ['tags', 'add-tag-btn', 'tag-modal', 'name'],
]

const goTo = (page: Page, route: string) =>
  page.evaluate((to) => {
    window.location.hash = to
  }, route)

/** The question the focus is at. */
const at = (dialog: Locator) =>
  dialog.evaluate((el) =>
    el.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line
      : 'outside the form'
  )

/** What the keyboard, or the form's own head and foot, stand over: nothing, when all is right. */
async function hidden(page: Page, dialog: Locator): Promise<string[]> {
  await expect.poll(() => keysUp(page)).toBe(true)
  await expect.poll(() => room(page)).toBeLessThan(page.viewportSize()!.height)
  await sheetAtRest(dialog)
  const left = await room(page)
  return dialog.evaluate((el, left) => {
    const line = document.activeElement?.closest('[data-line]')
    const button = el.querySelector('button[type="submit"]')
    const scroller = line?.closest('form')?.children[1]
    if (!line || !button || !scroller) return ['no question has the focus']
    const over: string[] = []
    const [asked, sends, between] = [line, button, scroller].map((one) =>
      one.getBoundingClientRect()
    )
    if (asked!.top < between!.top - 1 || asked!.bottom > Math.min(between!.bottom, left) + 1)
      over.push(`the question: ${asked!.top} to ${asked!.bottom} of ${left}`)
    if (sends!.top < 0 || sends!.bottom > left) over.push(`the button: ${sends!.bottom} of ${left}`)
    return over
  }, left)
}

for (const [name, size, taken] of [
  ['a phone held upright', { width: 390, height: 844 }, 440],
  ['a phone 320 px wide', { width: 320, height: 568 }, 340],
  ['a phone on its side', { width: 844, height: 390 }, 240],
  ['a tablet', { width: 1180, height: 820 }, 420],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: size })

    test('a new form begins at its first question, and the keyboard covers neither it nor the button', async ({
      page,
    }) => {
      test.setTimeout(150_000)
      await withKeys(page, taken)
      await gotoServerless(page, 'dashboard', 'dashboard-header')
      for (const [route, add, id, first] of NEW) {
        await goTo(page, route)
        await openPageAdd(page, add)
        const dialog = page.getByTestId(id)
        await expect(dialog).toBeVisible()
        expect(await at(dialog), id).toBe(first)
        expect(await hidden(page, dialog), id).toEqual([])
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()
      }
    })
  })
}

test.describe('a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('a choice hands the keyboard on to the field after it', async ({ page }) => {
    await withKeys(page, 440)
    await gotoServerless(page, 'budgets', 'budgets-header')
    await viaApp(page, 'POST', '/api/categories', { name: 'Example hobby', type: 'expense' })
    await openPageAdd(page, 'add-allocation-btn')
    const dialog = page.getByTestId('budgets-allocate-modal')
    // Nothing can be typed before there is a category: its choices are open, and no keys stand over them.
    await expect(dialog.getByTestId('budget-form-category-list')).toBeVisible()
    expect(await keysUp(page)).toBe(false)
    await choose(dialog, 'budget-form-category', 'Example hobby')
    expect(await at(dialog)).toBe('amount')
    expect(await hidden(page, dialog)).toEqual([])
  })
})

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  test('what is there already opens without the keyboard, and a field far down stays in sight over it', async ({
    page,
  }) => {
    await withKeys(page, 240)
    await gotoServerless(page, 'loans', 'loans-header')
    await page.getByTestId('loans-item-name').first().click()
    await page.getByTestId('loans-detail-edit').click()
    const dialog = page.getByTestId('loans-modal')
    await sheetAtRest(dialog)
    expect(await keysUp(page)).toBe(false)
    await expect(dialog).toBeFocused()
    await dialog.getByTestId('loans-form-term').click()
    expect(await hidden(page, dialog)).toEqual([])
  })
})
