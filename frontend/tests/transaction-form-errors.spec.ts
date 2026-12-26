/**
 * The Transactions form, in both storage modes: a refused entry is said in the form, under the
 * field it is about, and a good one is added, edited and deleted as before.
 *
 * It used to be one of seven warning toasts ("Please enter a positive amount"), or an error toast
 * in the server's words, with nothing in the form marked. Now the form checks the entry with the
 * rules both runtimes run and its own, marks each field (`aria-invalid`, the message as its
 * accessible description), moves focus to the first, and sends nothing. A refusal only the server
 * can make lands under its field the same way. A Cash account that could not be created says why
 * under the account field.
 *
 * Every case runs signed in (the Worker) and local-first (the IndexedDB router): the two answered
 * differently before, and the point is that they now answer the same. Pull requests run the
 * `@smoke` ones; main runs them all.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import {
  gotoServerless,
  isNetworkNoise,
  login,
  navigateToRoute,
  openFullTransactionForm,
  openOnProfile,
} from './test-helpers'
import { tabInAnotherCurrency } from './form-errors-helpers'
import {
  amountSays,
  choicesOf,
  choose,
  newTag,
  openChoices,
  pickKind,
  setAmount,
  showTags,
  tagsOn,
} from './line-form'
import type { Locator, Page } from '@playwright/test'

interface Mode {
  name: 'cloud' | 'local-first'
  goto: (page: Page) => Promise<void>
}

/**
 * The setup wizard opens over a profile with nothing in it (a new one, or local-first's demo) a
 * moment after the page looks ready, and takes every click until it is left: leave it each time
 * it shows up.
 */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

const MODES: Mode[] = [
  {
    name: 'cloud',
    goto: async (page) => {
      await leaveOnboarding(page)
      await login(page)
      await navigateToRoute(page, 'transactions')
      await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 20_000 })
    },
  },
  {
    name: 'local-first',
    goto: async (page) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'transactions', 'transactions-header')
    },
  },
]

const modal = (page: Page): Locator => page.getByTestId('tx-modal')
const control = (page: Page, testId: string): Locator => modal(page).getByTestId(testId)
const save = (page: Page) => control(page, 'tx-save-btn').click()
const formIsOpen = (page: Page) =>
  modal(page)
    .isVisible()
    .catch(() => false)
const toasts = (page: Page): Locator => page.getByRole('region', { name: 'Notifications' })
const errorToasts = (page: Page): Locator => toasts(page).getByRole('alert')

/** The values a question of choices offers, "None" left out. */
async function options(page: Page, testId: string): Promise<string[]> {
  return (await choicesOf(modal(page), testId))
    .map((choice) => choice.value)
    .filter((value) => value !== '')
}

/** Opens the add form, once its lists are in. */
async function openAddForm(page: Page): Promise<void> {
  await openFullTransactionForm(page)
  await expect.poll(() => formIsOpen(page)).toBe(true)
  await expect.poll(async () => (await options(page, 'tx-category')).length).toBeGreaterThan(0)
  await expect.poll(async () => (await options(page, 'tx-account')).length).toBeGreaterThan(1)
}

/** Chooses the first choice a question offers, and answers its value. */
async function pickFirst(page: Page, testId: string): Promise<string> {
  const [first] = await options(page, testId)
  return choose(modal(page), testId, { value: first! })
}

/** List rows whose description cell carries this text. */
function rowsOf(page: Page, description: string): Locator {
  return page.getByTestId('transactions-row').filter({
    has: page.getByTestId('transactions-cell-description').filter({ hasText: description }),
  })
}

/** Narrows the list to rows matching `text`, so a new row is on its first page. */
async function search(page: Page, text: string): Promise<void> {
  await page.getByTestId('transactions-search-input').fill(text)
}

/** Deletes a row through its detail drawer, as a person does. */
async function deleteRow(page: Page, description: string): Promise<void> {
  await rowsOf(page, description).first().click()
  const modal = page.getByTestId('tx-modal')
  await expect(modal).toBeVisible()
  await page.getByTestId('tx-drawer-more').click()
  await page.getByTestId('tx-delete-btn').click()
  await page.getByTestId('confirm-accept').click()
  await expect(modal).toBeHidden()
  await expect(rowsOf(page, description)).toHaveCount(0)
}

/** Every transaction POST or PUT the page sends over the network (local-first sends none). */
function watchTransactionWrites(page: Page): string[] {
  const writes: string[] = []
  page.on('request', (request) => {
    if (['POST', 'PUT'].includes(request.method()) && /\/api\/transactions\b/.test(request.url())) {
      writes.push(`${request.method()} ${request.url()}`)
    }
  })
  return writes
}

/** Uncaught exceptions, and console errors that are not the network's own noise. */
function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (msg) => {
    const text = msg.text()
    if (msg.type() === 'error' && text.includes('Error') && !isNetworkNoise(text)) {
      errors.push(text)
    }
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

/**
 * A request through the app's own API client, so it goes where the page's storage mode sends it:
 * the Worker signed in, the IndexedDB router local-first. It is addressed to the active profile.
 */
async function viaApp<T = unknown>(
  page: Page,
  method: Method,
  url: string,
  body?: unknown
): Promise<T> {
  const answer = await page.evaluate(
    async (req) => {
      const spec = '/src/core/api.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        apiGet: (url: string) => Promise<unknown>
        apiPost: (url: string, body: unknown) => Promise<unknown>
        apiPut: (url: string, body: unknown) => Promise<unknown>
        apiDelete: (url: string) => Promise<unknown>
      }
      if (req.method === 'GET') return mod.apiGet(req.url)
      if (req.method === 'POST') return mod.apiPost(req.url, req.body)
      if (req.method === 'PUT') return mod.apiPut(req.url, req.body)
      return mod.apiDelete(req.url)
    },
    { method, url, body }
  )
  return answer as T
}

/**
 * Takes out of the Worker's database what a case made, whether or not the case got as far as
 * removing it: the fixture account is shared by every spec and outlives a local run. Local-first
 * keeps everything in the test's own browser, which goes with it.
 */
async function sweep(page: Page, mode: Mode, stamp: string): Promise<void> {
  if (mode.name !== 'cloud' || !stamp) return
  const listed = await viaApp<{ id: number }[] | { rows?: { id: number }[] }>(
    page,
    'GET',
    `/api/transactions?search=${stamp}`
  )
  const rows = Array.isArray(listed) ? listed : (listed.rows ?? [])
  for (const row of rows) await viaApp(page, 'DELETE', `/api/transactions/${row.id}`)
  for (const kind of ['tags', 'categories']) {
    const named = await viaApp<{ id: number; name: string }[]>(page, 'GET', `/api/${kind}`)
    for (const item of named.filter((n) => n.name.includes(stamp))) {
      await viaApp(page, 'DELETE', `/api/${kind}/${item.id}`)
    }
  }
}

for (const mode of MODES) {
  test.describe(`the transaction form, ${mode.name} @smoke`, () => {
    /** In the name of everything a case makes, so `sweep` can find it. */
    let stamp = ''

    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000)
      stamp = Date.now().toString(36)
      await mode.goto(page)
      await openAddForm(page)
    })

    test.afterEach(async ({ page }) => {
      await sweep(page, mode, stamp)
    })

    test('an empty entry is marked under each field, focused, and nothing is sent', async ({
      page,
    }) => {
      const writes = watchTransactionWrites(page)
      // The account is filled in from the start, and a form on a line offers no empty one.

      await save(page)

      const description = control(page, 'tx-description')
      await expect(description).toHaveAttribute('aria-invalid', 'true')
      await expect(description).toHaveAccessibleDescription(
        'Describe it in a few words, like Weekly groceries.'
      )
      await expect(control(page, 'tx-amount')).toHaveAccessibleDescription(
        amountSays('Enter the amount.')
      )
      await expect(control(page, 'tx-category')).toHaveAccessibleDescription(
        'Choose a category from the list.'
      )
      await expect(control(page, 'tx-account')).not.toHaveAttribute('aria-invalid', 'true')
      await expect(description).toBeFocused()
      expect(writes).toEqual([])
      await expect(errorToasts(page)).toHaveCount(0)
      expect(await formIsOpen(page)).toBe(true)

      // The message goes as soon as the field is fixed, without another save.
      await description.fill('M')
      await expect(description).not.toHaveAttribute('aria-invalid', 'true')
      // And the label names the field alone, without its InfoTip's explanation.
      await expect(modal(page).getByLabel('Description', { exact: true })).toHaveValue('M')
    })

    test('a category deleted after the form opened is refused by the server, under the category', async ({
      page,
    }) => {
      const category = await viaApp<{ id: number }>(page, 'POST', '/api/categories', {
        name: `zz-gone-${stamp}`,
        type: 'expense',
      })
      // Reopen, so the form offers the new category.
      await control(page, 'tx-cancel-btn').click()
      await openAddForm(page)
      await expect.poll(() => options(page, 'tx-category')).toContain(String(category.id))
      await control(page, 'tx-description').fill(`zz-refused-${stamp}`)
      await setAmount(control(page, 'tx-amount'), '4')
      await choose(modal(page), 'tx-category', { value: String(category.id) })
      await pickFirst(page, 'tx-account')
      // Deleted elsewhere, after this form was filled in.
      await viaApp(page, 'DELETE', `/api/categories/${category.id}`)

      await save(page)

      const field = control(page, 'tx-category')
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription(
        'Choose a category from the list, or leave it uncategorized.'
      )
      await expect(field).toBeFocused()
      expect(await formIsOpen(page)).toBe(true)
      await expect(errorToasts(page)).toHaveCount(0)
    })

    test('an expense with a new tag is added, edited and deleted', async ({ page }) => {
      const errors = watchErrors(page)
      const name = `zz-tx-${stamp}`
      const tag = `zz-tag-${stamp}`
      await control(page, 'tx-description').fill(name)
      await setAmount(control(page, 'tx-amount'), '12.34')
      await choose(modal(page), 'tx-category', 'Groceries')
      await pickFirst(page, 'tx-account')
      await showTags(modal(page))
      await newTag(modal(page), tag)
      expect(await tagsOn(modal(page))).toEqual([tag])

      await save(page)

      await expect.poll(() => formIsOpen(page), { timeout: 15_000 }).toBe(false)
      await expect(toasts(page).getByText(`Added "${name}" to your transactions.`)).toBeVisible()
      await search(page, name)
      await expect(rowsOf(page, name)).toHaveCount(1)
      await expect(rowsOf(page, name)).toContainText(tag)

      await rowsOf(page, name).first().click()
      await expect(control(page, 'tx-description')).toHaveValue(name)
      expect(await tagsOn(modal(page))).toEqual([tag])
      await control(page, 'tx-description').fill(`${name}-edited`)
      await save(page)

      await expect.poll(() => formIsOpen(page), { timeout: 15_000 }).toBe(false)
      await expect(toasts(page).getByText(`Saved your changes to "${name}-edited".`)).toBeVisible()
      await expect(rowsOf(page, `${name}-edited`)).toHaveCount(1)
      await expect(rowsOf(page, `${name}-edited`)).toContainText(tag)

      await deleteRow(page, `${name}-edited`)
      await expect(errorToasts(page)).toHaveCount(0)
      expect(errors).toEqual([])
    })
  })

  test.describe(`the transaction form's other refusals and entries, ${mode.name}`, () => {
    /** In the name of everything a case makes, so `sweep` can find it. */
    let stamp = ''

    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000)
      stamp = Date.now().toString(36)
      await mode.goto(page)
      await openAddForm(page)
    })

    test.afterEach(async ({ page }) => {
      await sweep(page, mode, stamp)
    })

    test('an amount it cannot take is marked under the amount', async ({ page }) => {
      const writes = watchTransactionWrites(page)
      await control(page, 'tx-description').fill('zz-amount')
      await choose(modal(page), 'tx-category', 'Groceries')
      await pickFirst(page, 'tx-account')

      for (const [amount, message] of [
        ['0', 'Enter an amount more than zero.'],
        ['1234.567', 'Use at most two decimal places, like 12.50.'],
      ]) {
        await setAmount(control(page, 'tx-amount'), amount!)
        await save(page)
        await expect(control(page, 'tx-amount')).toHaveAccessibleDescription(amountSays(message))
        await expect(control(page, 'tx-amount')).toBeFocused()
      }
      expect(writes).toEqual([])
      await expect(errorToasts(page)).toHaveCount(0)
    })

    test('a transfer is asked for both accounts, then for two different ones', async ({ page }) => {
      const writes = watchTransactionWrites(page)
      await pickKind(control(page, 'tx-type-selector'), 'transfer')
      await control(page, 'tx-description').fill('zz-transfer')
      await setAmount(control(page, 'tx-amount'), '5')
      // The account it comes from is filled in from the start; the one it goes to is not.

      await save(page)

      await expect(control(page, 'tx-transfer-account')).toHaveAccessibleDescription(
        'Choose the account the money goes to.'
      )
      await expect(control(page, 'tx-account')).not.toHaveAttribute('aria-invalid', 'true')
      await expect(control(page, 'tx-transfer-account')).toBeFocused()

      // The account it goes to is chosen first, and then the same one for where it comes from:
      // the list of where it goes leaves out the one it comes from, the other way round it can't.
      const to = await pickFirst(page, 'tx-transfer-account')
      await choose(modal(page), 'tx-account', { value: to })
      await save(page)

      await expect(control(page, 'tx-transfer-account')).toHaveAccessibleDescription(
        'Choose a different account from the one the money comes from.'
      )
      await expect(control(page, 'tx-account')).not.toHaveAttribute('aria-invalid', 'true')
      expect(writes).toEqual([])
      await expect(errorToasts(page)).toHaveCount(0)
    })

    test('an income and a transfer are added', async ({ page }) => {
      const [from, to] = await options(page, 'tx-account')

      await pickKind(control(page, 'tx-type-selector'), 'income')
      await control(page, 'tx-description').fill(`zz-income-${stamp}`)
      await setAmount(control(page, 'tx-amount'), '250')
      await expect.poll(async () => (await options(page, 'tx-category')).length).toBeGreaterThan(0)
      await choose(modal(page), 'tx-category', 'Salary')
      await choose(modal(page), 'tx-account', { value: from! })
      await save(page)
      await expect.poll(() => formIsOpen(page), { timeout: 15_000 }).toBe(false)
      await expect(
        toasts(page).getByText(`Added "zz-income-${stamp}" to your transactions.`)
      ).toBeVisible()

      await openAddForm(page)
      await pickKind(control(page, 'tx-type-selector'), 'transfer')
      await control(page, 'tx-description').fill(`zz-transfer-${stamp}`)
      await setAmount(control(page, 'tx-amount'), '20')
      await choose(modal(page), 'tx-account', { value: from! })
      await choose(modal(page), 'tx-transfer-account', { value: to! })
      await save(page)
      await expect.poll(() => formIsOpen(page), { timeout: 15_000 }).toBe(false)
      await expect(
        toasts(page).getByText(`Added "zz-transfer-${stamp}" to your transactions.`)
      ).toBeVisible()
      await expect(errorToasts(page)).toHaveCount(0)

      await search(page, stamp)
      await expect(rowsOf(page, `zz-income-${stamp}`)).toHaveCount(1)
      await expect(rowsOf(page, `zz-transfer-${stamp}`)).toHaveCount(1)
    })

    test('Enter in a field saves the entry, as Save does', async ({ page }) => {
      const name = `zz-enter-${stamp}`
      await control(page, 'tx-description').fill(name)
      await choose(modal(page), 'tx-category', 'Groceries')
      await pickFirst(page, 'tx-account')
      await setAmount(control(page, 'tx-amount'), '7')

      await control(page, 'tx-amount').press('Enter')

      await expect.poll(() => formIsOpen(page), { timeout: 15_000 }).toBe(false)
      await expect(toasts(page).getByText(`Added "${name}" to your transactions.`)).toBeVisible()
      await search(page, name)
      await expect(rowsOf(page, name)).toHaveCount(1)
    })
  })

  /**
   * The Cash account the form offers when the profile has none, in a profile of its own: the
   * shared fixture profile has accounts.
   */
  test.describe(`the inline Cash account, ${mode.name} @smoke`, () => {
    let fixture: number | undefined
    let profile: number | undefined

    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000)
      await mode.goto(page)
      fixture = Number(await page.evaluate(() => localStorage.getItem('currentProfileId')))
      profile = (
        await viaApp<{ id: number }>(page, 'POST', '/api/profiles', {
          name: `zz-cash-${Date.now().toString(36)}`,
        })
      ).id
      await openOnProfile(page, `${E2E_BASE}/#transactions`, profile)
      await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 30_000 })
      await openFullTransactionForm(page)
      // It stands in the place of the accounts, under the account's question.
      await openChoices(modal(page), 'tx-account')
      await expect(control(page, 'tx-create-cash-account')).toBeVisible({ timeout: 20_000 })
    })

    test.afterEach(async ({ page }) => {
      // Local-first lives in this test's own browser; the Worker's database outlives the run.
      if (mode.name !== 'cloud' || profile === undefined || fixture === undefined) return
      await page.request.delete(`${E2E_BASE}/api/profiles/${profile}`, {
        headers: { 'X-Profile-Id': String(fixture) },
      })
    })

    test('is created from the account field and chosen for the entry', async ({ page }) => {
      await control(page, 'tx-create-cash-account').click()

      await expect(control(page, 'tx-account')).not.toHaveAttribute('data-value', '')
      await expect(control(page, 'tx-account')).toContainText('Cash')
      await expect(errorToasts(page)).toHaveCount(0)
    })

    test('says why it could not be created, under the account field', async ({ page }) => {
      // The profile's base currency is set, and this tab asks for another one: a 409.
      const { configured } = await tabInAnotherCurrency(page, mode)

      await control(page, 'tx-create-cash-account').click()

      const field = control(page, 'tx-account')
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription(
        `Account balances use ${configured}. Change the base currency in Settings before adding financial data.`
      )
      await openChoices(modal(page), 'tx-account')
      await expect(control(page, 'tx-create-cash-account')).toBeVisible()
      await expect(errorToasts(page)).toHaveCount(0)
    })
  })
}
