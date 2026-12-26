/**
 * Who owes whom on a 360 px phone. A person is added from the empty page's shortcut and from the
 * add button's Add person, their row opens to Record money, the balance over time and the history, and
 * Counterparties' "Who owes whom" link opens their row. A long name takes one line until its row is
 * open, and the open row's two buttons stand beside each other. Nothing scrolls sideways, every button
 * is at least 44 px tall and no text is under 12 px.
 *
 * Local-first (the IndexedDB router): the case makes its own people in its own browser, so the
 * Worker's shared fixture is left alone. The example profiles come with people of their own, so the
 * case starts on a new profile of its own, with one account and nobody in it. Invented people and
 * amounts.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, openPageAdd } from './test-helpers'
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

const row = (page: Page, name: string): Locator =>
  page.getByTestId('person-row').filter({
    has: page.getByTestId('person-row-toggle').getByText(name, { exact: true }),
  })

/** Fill in the person dialog that is open and save it. */
async function savePerson(page: Page, name: string): Promise<void> {
  const modal = page.getByTestId('person-modal')
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('heading')).toHaveText('Add person')
  await page.getByTestId('person-name-input').fill(name)
  await page.getByTestId('person-save-btn').click()
  await expect(modal).toBeHidden()
  await expect(row(page, name)).toHaveCount(1, { timeout: 15_000 })
}

/** Fill in the record dialog that is open with an amount and save it. */
async function saveRecord(page: Page, amount: string): Promise<void> {
  const modal = page.getByTestId('record-loan-modal')
  await expect(modal).toBeVisible()
  await page.getByTestId('record-amount-input').fill(amount)
  await page.getByTestId('record-save-btn').click()
  await expect(modal).toBeHidden()
}

/**
 * What iOS WebKit's theme does to a date box still drawn with appearance: auto (RenderThemeIOS.mm,
 * adjustInputElementButtonStyle). No engine Playwright runs on Linux has that theme.
 */
async function drawDatesAsIos(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="date"]')) {
      if (getComputedStyle(input).appearance === 'none') continue
      input.style.setProperty('box-sizing', 'content-box', 'important')
      input.style.setProperty('padding-inline', '0.5em', 'important')
    }
  })
}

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
      name: 'Flat on Rose Lane',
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
 * Two everyday rows with someone, not loans: Counterparties leaves loan rows out (their categories
 * are kept out of totals), and lists a person two-way, with their "Who owes whom" link, from these.
 * Saved through the app's own client, so every page reads its list again as after any write.
 */
async function addEverydayRows(page: Page, name: string): Promise<void> {
  await page.evaluate(async (name) => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiGet: (url: string) => Promise<unknown>
      apiPost: (url: string, body: unknown) => Promise<unknown>
    }
    type Category = {
      id: number
      type: string
      holds_loans?: boolean
      exclude_from_totals?: boolean
    }
    const accounts = (await mod.apiGet('/api/accounts')) as { id: number }[]
    const categories = (await mod.apiGet('/api/categories')) as Category[]
    const everyday = (type: string) =>
      categories.find((c) => c.type === type && !c.holds_loans && !c.exclude_from_totals)!.id
    const now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    await mod.apiPost('/api/transactions', {
      type: 'expense',
      description: 'Concert ticket',
      amount: 35,
      date,
      account_id: accounts[0]!.id,
      category_id: everyday('expense'),
      beneficiary: name,
    })
    await mod.apiPost('/api/transactions', {
      type: 'income',
      description: 'Her share of the taxi',
      amount: 12,
      date,
      account_id: accounts[0]!.id,
      category_id: everyday('income'),
      payor: name,
    })
  }, name)
}

/**
 * What would break the page on a phone: how far it scrolls sideways, the buttons under 44 px tall
 * (a row's name is its whole row, measured as the row), and the text under 12 px, the chart's
 * drawn at the size it is shown.
 */
function phoneFit(page: Page) {
  return page.getByTestId('page-people').evaluate((root) => {
    const shown = (el: Element) => el.getClientRects().length > 0
    const label = (el: Element) =>
      `${el.getAttribute('data-test-id') ?? el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 24)}"`
    const short: string[] = []
    for (const el of root.querySelectorAll(
      '[data-test-id="people-open-list"] button, [data-test-id="people-settled-section"] button'
    )) {
      if (!shown(el)) continue
      const target = el.matches('[data-test-id="person-row-toggle"]')
        ? el.closest('[data-test-id="person-row"]')!.firstElementChild!
        : el
      const h = target.getBoundingClientRect().height
      if (h < 44) short.push(`${label(el)} ${Math.round(h)}px`)
    }
    const small: string[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      if (!el || !(node.textContent ?? '').trim() || !shown(el)) continue
      let px = parseFloat(window.getComputedStyle(el).fontSize)
      const svg = el.closest('svg')
      if (svg?.viewBox.baseVal?.width) {
        px *= svg.getBoundingClientRect().width / svg.viewBox.baseVal.width
      }
      if (px < 11.95) small.push(`${label(el)} ${px.toFixed(1)}px`)
    }
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      short,
      small,
    }
  })
}

test.describe('Who owes whom on a phone', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000)
    await leaveOnboarding(page)
    await gotoServerless(page, 'people', 'page-people')
    await startOnOwnProfile(page)
  })

  test('adds, lends, borrows and opens a row in place, and a link from Counterparties opens it', async ({
    page,
  }) => {
    // Nobody yet: the empty page's own Add person opens the dialog.
    await expect(page.getByTestId('people-empty')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('people-empty-add-btn').click()
    await savePerson(page, 'Nika Horvat')

    // The next one from the add button: Add person sits in its fan, beside Add transaction.
    await openPageAdd(page, 'add-person-btn')
    await savePerson(page, 'Pavle Ries')

    // Record money is in the open row, and starts on "You lent" with somebody new.
    await row(page, 'Nika Horvat').getByTestId('person-row-toggle').tap()
    await row(page, 'Nika Horvat').getByTestId('record-money-btn').tap()
    await expect(page.getByTestId('record-kind-lent')).toHaveAttribute('aria-pressed', 'true')
    // The day's box ends where its row ends, on an iPhone as well (styles/controls.css).
    await drawDatesAsIos(page)
    expect(
      await page
        .getByTestId('record-date-input')
        .evaluate(
          (day) =>
            day.getBoundingClientRect().right - day.parentElement!.getBoundingClientRect().right
        )
    ).toBeLessThanOrEqual(0.5)
    await saveRecord(page, '120')
    await expect(row(page, 'Nika Horvat').getByTestId('person-row-balance')).toHaveText(
      /^Owes you \D*120\.00$/
    )
    await row(page, 'Pavle Ries').getByTestId('person-row-toggle').tap()
    await row(page, 'Pavle Ries').getByTestId('record-money-btn').tap()
    await page.getByTestId('record-kind-borrowed').tap()
    await saveRecord(page, '40')
    await expect(row(page, 'Pavle Ries').getByTestId('person-row-balance')).toHaveText(
      /^You owe \D*40\.00$/
    )

    // A name too long for the row takes one line and is cut off, and its open row says all of it.
    const longest = 'Maximiliana Konstantinopoulou-Featherstonehaugh'
    await openPageAdd(page, 'add-person-btn')
    await savePerson(page, longest)
    const longName = row(page, longest).getByTestId('person-row-toggle')
    const drawn = () =>
      longName.evaluate((el) => ({
        oneLine:
          el.getBoundingClientRect().height <
          parseFloat(window.getComputedStyle(el).lineHeight) * 1.5,
        cutOff: el.scrollWidth > el.clientWidth,
      }))
    expect(await drawn()).toEqual({ oneLine: true, cutOff: true })
    await longName.tap()
    await expect(longName).toHaveAttribute('aria-expanded', 'true')
    expect(await drawn()).toEqual({ oneLine: false, cutOff: false })
    await longName.tap()
    await expect(longName).toHaveAttribute('aria-expanded', 'false')

    // A tap on the row opens it downwards: a repayment from there, then the line and the rows.
    const nika = row(page, 'Nika Horvat')
    const toggle = nika.getByTestId('person-row-toggle')
    // A tap on the row away from the name (on "Last ...") lands on the name's button all the same.
    const meta = await nika.getByTestId('person-row-meta').boundingBox()
    expect(meta).not.toBeNull()
    await page.touchscreen.tap(meta!.x + meta!.width / 2, meta!.y + meta!.height / 2)
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const panel = nika.getByTestId('person-panel')
    await expect(panel).toBeVisible()
    const record = panel.getByTestId('record-money-btn')
    const dots = panel.getByTestId('person-panel-menu')
    // On one line. Both are measured at once, as the row may still be opening.
    const apart = await panel.evaluate((el) => {
      const middle = (id: string) => {
        const box = el.querySelector(`[data-test-id="${id}"]`)!.getBoundingClientRect()
        return box.y + box.height / 2
      }
      return Math.abs(middle('record-money-btn') - middle('person-panel-menu'))
    })
    expect(apart).toBeLessThan(1)
    await record.click()
    await expect(page.getByTestId('record-kind-they-repaid')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await saveRecord(page, '50')
    await expect(nika.getByTestId('person-row-balance')).toHaveText(/^Owes you \D*70\.00$/)
    await expect(panel.getByTestId('person-ledger-row')).toHaveCount(2)
    await expect(panel.getByTestId('person-balance-chart')).toBeVisible()
    await expect(panel.getByTestId('person-balance-line').locator('svg')).toBeVisible()

    const fit = await phoneFit(page)
    expect(fit.sideways, 'sideways scroll').toBe(0)
    expect(fit.short, 'buttons under 44 px tall').toEqual([])
    expect(fit.small, 'text under 12 px').toEqual([])

    // Edit, in the menu, opens the person, filled in, and its Escape leaves the row open.
    await dots.click()
    await page.getByTestId('person-edit-btn').click()
    const edit = page.getByTestId('person-modal')
    await expect(edit.getByRole('heading')).toHaveText('Edit person')
    await expect(page.getByTestId('person-name-input')).toHaveValue('Nika Horvat')
    await page.keyboard.press('Escape')
    await expect(edit).toBeHidden()
    await expect(panel).toBeVisible()

    // Escape on the row closes it.
    await toggle.focus()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')

    // Counterparties lists Nika from everyday rows with her: its link opens her row on People.
    const nikaId = await nika.getAttribute('data-person-id')
    expect(nikaId).toBeTruthy()
    await addEverydayRows(page, 'Nika Horvat')
    await page.evaluate(() => {
      window.location.hash = '#counterparties'
    })
    await expect(page.getByTestId('page-counterparties')).toBeVisible({ timeout: 15_000 })
    const link = page.getByTestId(`cp-person-link-${nikaId}`)
    await expect(link).toHaveAttribute('href', `#people?person=${nikaId}`)
    await link.click()
    await expect(page.getByTestId('page-people')).toBeVisible()
    await expect(row(page, 'Nika Horvat').getByTestId('person-row-toggle')).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    await expect(row(page, 'Nika Horvat').getByTestId('person-panel')).toBeInViewport()
    // Read once: the address names nobody any more, so a reload opens no row.
    await expect(page).not.toHaveURL(/person=/)
  })
})
