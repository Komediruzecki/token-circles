/**
 * "Not named yet" on a 360 px phone: the loan rows an import brought in with "borrowed" and no
 * name beside them. They show as the first row of Who owes whom, which opens in place to those
 * rows. One is assigned to someone on the list, one to a new person added on the way, and the row
 * goes once the last has a person. The old page's address opens the row on the list. Nothing
 * scrolls sideways, every button and checkbox is at least 44 px tall and no text is under 12 px.
 *
 * Local-first (the IndexedDB router): the case makes its own rows in its own browser, so the
 * Worker's shared fixture is left alone. The example profiles come with people of their own, so the
 * case starts on a new profile of its own, with one account and nobody in it. Invented people and
 * amounts.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

const personRow = (page: Page, name: string): Locator =>
  page.getByTestId('person-row').filter({
    has: page.getByTestId('person-row-toggle').getByText(name, { exact: true }),
  })

const loanRow = (panel: Locator, description: string): Locator =>
  panel.getByTestId('unnamed-row').filter({ hasText: description })

/**
 * A new profile with one account and nobody in it, made the active one and the only one shown, and
 * People opened again on it. The example profiles stay as they are.
 */
async function startOnOwnProfile(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiPost: <T>(url: string, body: unknown) => Promise<T>
    }
    const profile = await mod.apiPost<{ id: number }>('/api/profiles', {
      name: 'Flat on Elm Row',
    })
    // Writes land on the active profile and reads cover the selection, both read per request.
    localStorage.setItem('currentProfileId', String(profile.id))
    sessionStorage.removeItem('tc:tab-profile')
    localStorage.setItem('selectedProfileIds', JSON.stringify([profile.id]))
    await mod.apiPost('/api/accounts', {
      name: 'Everyday',
      type: 'checking',
      starting_balance: 400,
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('page-people')).toBeVisible({ timeout: 30_000 })
}

/**
 * Three rows of a bank file under Borrowed, typed as money lent or borrowed, with nobody in the
 * payer or payee column: what an import files under "Not named yet". Imported through the app's
 * own client into the profile's account, so People reads its list again as after any import.
 */
async function importBorrowedRows(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiGet: (url: string) => Promise<unknown>
      apiPost: (url: string, body: unknown) => Promise<{ imported?: number }>
    }
    const accounts = (await mod.apiGet('/api/accounts')) as { name: string }[]
    const account = accounts[0]!.name
    const day = (back: number) => {
      const d = new Date()
      d.setDate(d.getDate() - back)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const answer = await mod.apiPost('/api/import/execute', {
      rows: [
        [day(2), 'Cash for the market', '-30.00', 'Borrowed', account, 'Expense', '', ''],
        [day(1), 'Bus fare cover', '12.00', 'Borrowed', account, 'Income', '', ''],
        [day(0), 'Concert tickets', '-45.00', 'Borrowed', account, 'Expense', '', ''],
      ],
      mapping: {
        date: 0,
        description: 1,
        amount: 2,
        category: 3,
        means_of_payment: 4,
        type: 5,
        beneficiary: 6,
        payor: 7,
      },
      categoryTypes: { [account]: 'account', Borrowed: 'loan' },
      pickedCategoryTypes: ['Borrowed'],
      defaultCurrency: 'EUR',
      importId: 'borrowed-without-names',
    })
    if (answer.imported !== 3) throw new Error(`imported ${String(answer.imported)} rows, not 3`)
  })
}

/**
 * What would break the list on a phone: how far it scrolls sideways, the buttons and checkboxes
 * under 44 px tall (a row's name is its whole row, measured as the row; a checkbox is measured as
 * the label it sits in; Assign is a word, measured by where a press still lands on it), and the text
 * under 12 px.
 */
function phoneFit(page: Page) {
  return page.getByTestId('page-people').evaluate((root) => {
    const shown = (el: Element) => el.getClientRects().length > 0
    const label = (el: Element) =>
      `${el.getAttribute('data-test-id') ?? el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 24)}"`
    const pressedAround = (el: Element) => {
      el.scrollIntoView({ block: 'center' })
      const { x, y, width, height } = el.getBoundingClientRect()
      const at = (right: number, down: number) =>
        document.elementFromPoint(x + width / 2 + right, y + height / 2 + down) === el
      return at(0, -21.9) && at(0, 21.9) && at(-21.9, 0) && at(21.9, 0)
    }
    const short: string[] = []
    for (const el of root.querySelectorAll(
      '[data-test-id="people-open-list"] button, [data-test-id="people-open-list"] input[type="checkbox"]'
    )) {
      if (!shown(el) || pressedAround(el)) continue
      const target = el.matches('[data-person-toggle]')
        ? el.closest('li')!.firstElementChild!
        : el.matches('input')
          ? (el.closest('label') ?? el)
          : el
      // A box mapped through a transform can come out a hair under its size in floating point.
      const box = target.getBoundingClientRect()
      if (box.height < 43.95 || box.width < 43.95) {
        short.push(`${label(el)} ${box.width.toFixed(2)}x${box.height.toFixed(2)}px`)
      }
    }
    const small: string[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      if (!el || !(node.textContent ?? '').trim() || !shown(el)) continue
      const px = parseFloat(window.getComputedStyle(el).fontSize)
      if (px < 11.95) small.push(`${label(el)} ${px.toFixed(1)}px`)
    }
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      short,
      small,
    }
  })
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.describe('"Not named yet" on a phone', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'people', 'page-people')
    await startOnOwnProfile(page)
  })

  test('assigns loan rows without a name to someone on the list and to a new person, and goes with the last', async ({
    page,
  }) => {
    // Nobody yet, and nothing to name: no "Not named yet" either.
    await expect(page.getByTestId('people-empty')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('unnamed-row-item')).toHaveCount(0)
    await page.getByTestId('people-empty-add-btn').click()
    await page.getByTestId('person-name-input').fill('Nika Horvat')
    await page.getByTestId('person-save-btn').click()
    await expect(personRow(page, 'Nika Horvat')).toHaveCount(1, { timeout: 15_000 })

    // The import leaves three rows without a name: they lead the Open list as one row.
    await importBorrowedRows(page)
    const item = page.getByTestId('unnamed-row-item')
    await expect(item).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByTestId('people-open-rows').locator(':scope > li').first()
    ).toHaveAttribute('data-test-id', 'unnamed-row-item')
    await expect(item.getByTestId('unnamed-row-meta')).toHaveText(/^3 loan rows · Last /)
    await expect(item.getByTestId('unnamed-row-balance')).toHaveText(/^Owed to you \D*63\.00$/)

    // A tap on the row away from its name opens it in place, on those rows.
    const toggle = item.getByTestId('unnamed-row-toggle')
    const meta = await item.getByTestId('unnamed-row-meta').boundingBox()
    expect(meta).not.toBeNull()
    await page.touchscreen.tap(meta!.x + meta!.width / 2, meta!.y + meta!.height / 2)
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const panel = item.getByTestId('unnamed-panel')
    await expect(panel.getByTestId('unnamed-row')).toHaveCount(3)
    await expect(panel.getByTestId('unnamed-assign-btn')).toHaveCount(3)
    // Measured once it has opened: it slides in. An animation the list cancels (it reads its rows
    // again after the import) rejects its `finished`, so this waits until none is still running.
    await expect
      .poll(() =>
        panel.evaluate(
          (el) =>
            el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
        )
      )
      .toBe(0)

    const fit = await phoneFit(page)
    expect(fit.sideways, 'sideways scroll').toBe(0)
    expect(fit.short, 'buttons and checkboxes under 44 px').toEqual([])
    expect(fit.small, 'text under 12 px').toEqual([])

    // Assign a person: the market cash goes to Nika.
    await loanRow(panel, 'Cash for the market').getByTestId('unnamed-assign-btn').click()
    const modal = page.getByTestId('name-person-modal')
    await expect(modal.getByRole('heading')).toHaveText('Assign a person')
    expect(await sideways(page), 'sideways scroll with the dialog open').toBe(0)
    await page.getByTestId('name-person-select').selectOption({ label: 'Nika Horvat' })
    await page.getByTestId('name-person-submit').click()
    await expect(modal).toBeHidden()
    await expect(panel.getByTestId('unnamed-row')).toHaveCount(2)
    await expect(personRow(page, 'Nika Horvat').getByTestId('person-row-balance')).toHaveText(
      /^Owes you \D*30\.00$/
    )

    // The bus fare goes to Pavle, who is not on the list yet: added on the way.
    await loanRow(panel, 'Bus fare cover').getByTestId('unnamed-assign-btn').click()
    await page.getByTestId('name-person-select').selectOption('__new__')
    await page.getByTestId('name-person-new-input').fill('Pavle Ries')
    await page.getByTestId('name-person-submit').click()
    await expect(modal).toBeHidden()
    await expect(personRow(page, 'Pavle Ries').getByTestId('person-row-balance')).toHaveText(
      /^You owe \D*12\.00$/
    )
    await expect(panel.getByTestId('unnamed-row')).toHaveCount(1)
    await expect(item.getByTestId('unnamed-row-meta')).toHaveText(/^1 loan row · Last /)

    // The page those rows had is gone: its address opens the row on the list.
    await toggle.click()
    await expect(panel).toBeHidden()
    await page.evaluate(() => {
      window.location.hash = '#counterparties'
    })
    await expect(page.getByTestId('page-counterparties')).toBeVisible({ timeout: 15_000 })
    await page.evaluate(() => {
      window.location.hash = '#people/unnamed'
    })
    await expect(page.getByTestId('page-people')).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // The address is People's own again (the month it shows may ride along).
    await expect(page).toHaveURL(/#people(\?|$)/)
    await expect(page).not.toHaveURL(/people\/unnamed|person=/)
    await expect(page.getByTestId('people-back-btn')).toHaveCount(0)
    await expect(panel).toBeInViewport()

    // The last one: the row goes, and focus lands on the person it went to.
    await loanRow(panel, 'Concert tickets').getByTestId('unnamed-assign-btn').click()
    await page.getByTestId('name-person-select').selectOption({ label: 'Pavle Ries' })
    await page.getByTestId('name-person-submit').click()
    await expect(item).toHaveCount(0)
    await expect(personRow(page, 'Pavle Ries').getByTestId('person-row-toggle')).toBeFocused()
    await expect(personRow(page, 'Pavle Ries').getByTestId('person-row-balance')).toHaveText(
      /^Owes you \D*33\.00$/
    )
  })
})
