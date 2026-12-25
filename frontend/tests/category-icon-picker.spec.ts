/**
 * A category's icon, chosen in its own form: the icons stand under the headings money goes by, as marks
 * without their names (components/lineForm/Choices.tsx, `marks`), and the first of them is "From its
 * name", which is what a category has until one is picked (components/categoryIcons.tsx).
 *
 * There used to be a gallery of its own, a dialog over the category's dialog. The unit tests cover what
 * the list offers. What they cannot cover is the wiring in the real dialog: that a mark pressed is the
 * icon the form saves, that Find and the arrow keys reach every one, that Escape shuts the marks and not
 * the form, and that an icon picked before these were offered is kept.
 */
import { expect, test } from '@playwright/test'
import { viaApp } from './form-errors-helpers'
import { choose, listOf, openChoices, optionOf, valueOf } from './line-form'
import { getByTestId, login, navigateToRoute, openPageAdd } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const QUESTION = 'category-form-icon'
const dialog = (page: Page): Locator => page.getByTestId('category-modal')
const nameField = (page: Page): Locator => page.getByTestId('category-form-name')
const findField = (list: Locator): Locator => list.getByRole('searchbox', { name: 'Find' })

interface Stored {
  id: number
  name: string
  icon: string | null
}

const storedNamed = async (page: Page, name: string): Promise<Stored | undefined> =>
  (await viaApp<Stored[]>(page, 'GET', '/api/categories')).find((c) => c.name === name)

/** Where an option stands, to the pixel: its row is its top. */
const topOf = async (option: Locator): Promise<number> => (await option.boundingBox())!.y

test.describe("A category's icon, in its form", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'categories')
  })

  test.describe('adding one', () => {
    test.beforeEach(async ({ page }) => {
      await openPageAdd(page, 'add-category-btn')
      await expect(getByTestId(page, 'category-modal-title')).toBeVisible()
    })

    test('the marks stand under their headings, "From its name" first, and the one pressed is saved', async ({
      page,
    }) => {
      const name = `zz-icon-${Date.now().toString(36)}`
      await nameField(page).fill(name)
      const icon = dialog(page).getByTestId(QUESTION)
      await expect(icon).toHaveAttribute('data-value', '')

      const list = await openChoices(dialog(page), QUESTION)
      for (const heading of ['Home', 'Food and shopping', 'Getting around', 'Money', 'Signs']) {
        await expect(list.getByText(heading, { exact: true })).toBeVisible()
      }
      const first = list.locator('[role="option"]').first()
      await expect(first).toHaveAttribute('data-value', '')
      await expect(first).toContainText('From its name')
      await expect(first).toHaveAttribute('aria-selected', 'true')
      // A mark under a heading goes without its name, and says it when pointed at.
      await expect(optionOf(list, 'utensils')).toHaveAttribute('title', 'Knife and fork')

      await choose(dialog(page), QUESTION, { value: 'utensils' })

      // The form is open, with what was typed.
      await expect(listOf(dialog(page), QUESTION)).toBeHidden()
      await expect(nameField(page)).toHaveValue(name)
      await page.getByTestId('category-form-submit').click()
      await expect(dialog(page)).toBeHidden()
      const stored = await storedNamed(page, name)
      try {
        expect(stored?.icon).toBe('utensils')
      } finally {
        if (stored) await viaApp(page, 'DELETE', `/api/categories/${String(stored.id)}`)
      }
    })

    test('Find narrows the marks by their names and headings, and Enter takes the first', async ({
      page,
    }) => {
      const list = await openChoices(dialog(page), QUESTION)
      const options = list.locator('[role="option"]')
      const total = await options.count()
      expect(total).toBeGreaterThan(40)
      const find = findField(list)
      await expect(find).toBeVisible()

      await find.fill('car')
      await expect(options).not.toHaveCount(total)
      await expect(optionOf(list, 'car')).toBeVisible()
      // "Shopping cart" has the word in it as well.
      await expect(optionOf(list, 'shopping-cart')).toBeVisible()

      // A heading's words find every mark under it.
      await find.fill('Getting around')
      await expect(optionOf(list, 'bus')).toBeVisible()
      await expect(optionOf(list, 'home')).toHaveCount(0)

      await find.fill('zzzz')
      await expect(options).toHaveCount(0)
      await expect(list).toContainText('Nothing by that name')

      await find.fill('coffee')
      await find.press('Enter')
      await expect(dialog(page).getByTestId(QUESTION)).toHaveAttribute('data-value', 'coffee')
      await expect(dialog(page)).toBeVisible()
    })

    test('the arrow keys go between the rows of marks, and Enter takes one', async ({ page }) => {
      const list = await openChoices(dialog(page), QUESTION)
      const home = optionOf(list, 'home')
      await home.focus()
      const homeTop = await topOf(home)

      await page.keyboard.press('ArrowRight')
      await expect(optionOf(list, 'building')).toBeFocused()
      await page.keyboard.press('ArrowLeft')
      await expect(home).toBeFocused()

      await page.keyboard.press('ArrowDown')
      const focused = list.locator('[role="option"]:focus')
      await expect(focused).toHaveCount(1)
      expect(await topOf(focused)).toBeGreaterThan(homeTop)
      const value = (await focused.getAttribute('data-value'))!

      await page.keyboard.press('ArrowUp')
      await expect(focused).toHaveCount(1)
      expect(await topOf(focused)).toBe(homeTop)
      await page.keyboard.press('ArrowDown')
      await expect(optionOf(list, value)).toBeFocused()

      await page.keyboard.press('Enter')
      await expect(dialog(page).getByTestId(QUESTION)).toHaveAttribute('data-value', value)
      await expect(listOf(dialog(page), QUESTION)).toBeHidden()
    })

    test('Escape shuts the marks and leaves the half-filled form alone', async ({ page }) => {
      await nameField(page).fill('Coffee')
      const list = await openChoices(dialog(page), QUESTION)
      await findField(list).focus()

      await page.keyboard.press('Escape')

      await expect(list).toBeHidden()
      await expect(dialog(page)).toBeVisible()
      await expect(nameField(page)).toHaveValue('Coffee')
    })
  })

  test('an icon picked before these were offered is kept, as "The one it has"', async ({
    page,
  }) => {
    // A word an icon was once typed as, which draws an icon none of the marks draws (a phone that
    // is not the smartphone offered).
    const older = 'phone'
    const premise = await page.evaluate(async (word) => {
      const spec = '/src/components/categoryIcons.tsx'
      const icons = (await import(/* @vite-ignore */ spec)) as {
        iconChosen: (stored: string) => string
        iconOffered: (icon: string) => boolean
      }
      return icons.iconChosen(word) === word && !icons.iconOffered(word)
    }, older)
    expect(premise, `"${older}" draws an icon the marks do not offer`).toBe(true)
    const name = `zz-older-${Date.now().toString(36)}`
    const made = await viaApp<Stored>(page, 'POST', '/api/categories', {
      name,
      type: 'expense',
      color: '#0ea5e9',
      icon: older,
    })
    try {
      const card = page
        .getByTestId('category-card')
        .filter({ has: page.getByTestId('category-name').getByText(name, { exact: true }) })
      await expect(card).toHaveCount(1, { timeout: 15_000 })
      await card.getByTestId('edit-category-btn').click()
      const icon = dialog(page).getByTestId(QUESTION)
      await expect(icon).toBeVisible()
      expect(await valueOf(icon)).toBe(older)

      const list = await openChoices(dialog(page), QUESTION)
      const kept = optionOf(list, older)
      await expect(kept).toHaveAttribute('aria-selected', 'true')
      await expect(kept).toContainText('The one it has')
      await page.keyboard.press('Escape')
      await expect(list).toBeHidden()

      // Saved with another change, it keeps its icon.
      await nameField(page).fill(`${name}-renamed`)
      await page.getByTestId('category-form-submit').click()
      await expect(dialog(page)).toBeHidden()
      expect((await storedNamed(page, `${name}-renamed`))?.icon).toBe(older)
    } finally {
      await viaApp(page, 'DELETE', `/api/categories/${String(made.id)}`)
    }
  })
})
