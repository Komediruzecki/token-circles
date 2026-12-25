/**
 * Release scope 5.16.0, section 2, cases 2.1 to 2.9: pages follow writes (#578).
 *
 * Every page a case names is visited first, so it is mounted (pages stay mounted after their first
 * visit), then the write is made, then each page is looked at again without a reload. The scope
 * also asks for one request per endpoint on a page that follows a write, not two: in cloud,
 * `showFollower` checks that showing each page refetched its endpoints once, and `getsDuring`
 * counts the requests a write makes on the page it was made on. Local-first reads never touch the
 * network, so there the visible outcome is the whole check.
 */
import { choose, pickKind, setAmount, setDay } from '../line-form'
import { openPageAdd, pressInMenu } from '../test-helpers'
import {
  acceptConfirm,
  accountCard,
  addAccountUI,
  arrangeCategory,
  arrangeExpense,
  countFrom,
  dashboardNetWorth,
  emergencyTotal,
  expectGets,
  expectNoRepeats,
  getsDuring,
  goEmergency,
  localIso,
  money,
  parseMoney,
  reloadOn,
  settledValue,
  showFollower,
  shownPage,
  writeInTab,
} from './follow-helpers'
import { addBankStatement, importAccountOptions, revolutStatement } from './import-helpers'
import {
  calendarDot,
  calendarPopoverRow,
  categoryCard,
  closeCalendarPopover,
  dueThisMonth,
  goalCard,
  openBillCalendar,
  recurringCard,
  recurringSection,
} from './page-handles'
import { both, cloudTest, expect } from './release-fixtures'
import { goPage } from './release-helpers'
import type { Locator, Page } from '@playwright/test'
import type { Readers } from './follow-helpers'
import type { Mode } from './release-fixtures'

/** A one-row statement, so the Import page has an account picker on screen. */
const STATEMENT = revolutStatement([
  { date: localIso(-3), description: 'Zz Corner Bakery', amount: -12 },
])

const DASHBOARD_METRICS = /^\/api\/dashboard(\?|$)/
const ACCOUNTS = /^\/api\/accounts$/
/**
 * Import reads the accounts twice by design: the page and Connected Sources each run an import
 * flow of their own (importFollowsWrites.test.tsx), and each refetches once after a write.
 */
const IMPORT_ACCOUNTS: Readers = { path: ACCOUNTS, readers: 2 }
const EMERGENCY = /^\/api\/calculator\/emergency-fund/
/** A category's monthly limit on Categories, drawn over budget: the `budgetOver` class, scoped. */
const OVER_BUDGET = /(^|[\s_])budgetOver([\s_]|$)/
/** A bill's icon on the calendar, drawn paid: RecurringIconTile's `paid` class, module-scoped. */
const PAID_TILE = /(^|[\s_])paid([\s_]|$)/

// ---------------------------------------------------------------------------------------------
// Page handles
// ---------------------------------------------------------------------------------------------

/** The Dashboard on its Spending focus, which it keeps on the next visit (dashboardFocus.ts). */
async function showSpendingFocus(page: Page): Promise<void> {
  await reloadOn(page, 'dashboard', 'dashboard-container')
  await page.getByTestId('dashboard-focus-spending').click()
  await expect(page.getByTestId('spending-budget-orbit')).toBeVisible({ timeout: 20_000 })
}

/**
 * Dashboard > Spending > Budget orbit: the month's budget, as a number, from the orbit's text
 * ("Spent €x of €y budget ...", or "... with no monthly budget set"). Undefined while it loads.
 */
async function orbitBudget(page: Page): Promise<number | undefined> {
  const summary = page.getByTestId('dashboard-container').getByTestId('budget-orbit-summary')
  if ((await summary.count()) === 0) return undefined
  const text = ((await summary.textContent()) ?? '').trim()
  if (/with no monthly budget set/.test(text)) return 0
  const match = /^Spent .+? of (.+?) budget/.exec(text)
  return match ? parseMoney(match[1]) : undefined
}

/** Dashboard > Spending > By category: one category's bar, "€spent of €budget (€x over)". */
function categoryBar(page: Page, category: string): Locator {
  return page
    .getByTestId('dashboard-container')
    .getByTestId('spending-category-bars')
    .locator('[data-test-id^="ranked-bar-"]')
    .filter({ has: page.getByText(category, { exact: true }) })
}

/** Budgets: a category's row takes its monthly limit in place, and saves it on Enter. */
async function setBudgetUI(page: Page, category: string, amount: number): Promise<void> {
  await goPage(page, 'budgets', 'budgets-header')
  const row = page.getByTestId('budgets-allocation-row').filter({
    has: page.getByTestId('budgets-allocation-category').getByText(category, { exact: true }),
  })
  const limit = row.getByTestId('budgets-allocation-amount').locator('input')
  await expect(limit).toBeVisible()
  await limit.fill(String(amount))
  await limit.press('Enter')
  await expect(
    page.getByRole('region', { name: 'Notifications' }).getByText(`Set ${category} budget for`)
  ).toBeVisible()
}

function loanItem(page: Page, name: string): Locator {
  return page
    .getByTestId('loans-item')
    .filter({ has: page.getByTestId('loans-item-name').getByText(name, { exact: true }) })
}

function holdingRow(page: Page, ticker: string): Locator {
  return page
    .getByTestId('portfolio-holding-row')
    .filter({ has: page.getByTestId('portfolio-ticker').getByText(ticker, { exact: true }) })
}

/** Dashboard > Wealth focus > Holdings: the top eight positions, by what they cost. */
function dashboardHoldings(page: Page): Locator {
  return page.getByTestId('dashboard-container').getByTestId('wealth-holdings-card')
}

/** Dashboard > Holdings: the bar of one ticker, which reads its shares times its price. */
function dashboardHolding(page: Page, ticker: string): Locator {
  return dashboardHoldings(page)
    .locator('[data-test-id^="ranked-bar-"]')
    .filter({ has: page.getByText(ticker, { exact: true }) })
}

/** Portfolio: a row opens its holding's drawer, whose Edit opens the form and whose menu deletes it. */
async function openHoldingDrawer(page: Page, row: Locator): Promise<Locator> {
  await row.getByTestId('portfolio-ticker').click()
  const drawer = page.getByTestId('holding-detail-drawer')
  await expect(drawer).toBeVisible()
  return drawer
}

/** The Dashboard on its Wealth focus, which it keeps on the next visit (dashboardFocus.ts). */
async function showWealthFocus(page: Page): Promise<void> {
  await reloadOn(page, 'dashboard', 'dashboard-container')
  await page.getByTestId('dashboard-focus-wealth').click()
  await expect(dashboardHoldings(page)).toBeVisible({ timeout: 20_000 })
}

async function holdingForm(
  page: Page,
  fields: { ticker?: string; shares?: number; price?: number; date?: string; held?: 'merge' }
): Promise<void> {
  const modal = page.getByTestId('portfolio-modal')
  await expect(modal).toBeVisible()
  if (fields.ticker !== undefined)
    await modal.getByTestId('portfolio-form-ticker').fill(fields.ticker)
  if (fields.shares !== undefined)
    await setAmount(modal.getByTestId('portfolio-form-shares'), fields.shares)
  if (fields.price !== undefined)
    await setAmount(modal.getByTestId('portfolio-form-price'), fields.price)
  if (fields.date !== undefined) await setDay(modal.getByTestId('portfolio-form-date'), fields.date)
  if (fields.held !== undefined) await choose(modal, 'portfolio-form-held', { value: fields.held })
  await modal.getByTestId('portfolio-modal-submit').click()
}

function housingCard(page: Page, name: string): Locator {
  return page
    .getByTestId('housing-card')
    .filter({ has: page.getByTestId('housing-card-name').getByText(name, { exact: true }) })
}

function recurringRow(page: Page, name: string): Locator {
  return page
    .getByTestId('recurring-row')
    .filter({ has: page.getByTestId('recurring-row-name').getByText(name, { exact: true }) })
}

function subCard(page: Page, name: string): Locator {
  return recurringRow(page, name)
}

/** Bills: a row opens its drawer, which holds Pause, Resume and Delete. */
async function openRecurringDrawer(page: Page, name: string): Promise<Locator> {
  await recurringRow(page, name).getByTestId('recurring-row-name').click()
  const drawer = page.getByTestId('recurring-detail-drawer')
  await expect(drawer).toBeVisible()
  return drawer
}

/** Bills: delete a bill or subscription from its drawer. */
async function deleteRecurring(page: Page, name: string): Promise<void> {
  const drawer = await openRecurringDrawer(page, name)
  await pressInMenu(drawer.getByTestId('recurring-drawer-more'), 'drawer-delete-btn')
  await acceptConfirm(page)
  await expect(drawer).toBeHidden()
}

/**
 * Mark paid, on a row or as the calendar's Pay, first asks how the bill was paid
 * (MarkPaidSheet.tsx). This answers "Paid outside the app" and keeps the sheet's own default of
 * adding the expense.
 */
async function payOutsideTheApp(page: Page, trigger: Locator): Promise<void> {
  await trigger.click()
  const sheet = page.getByTestId('mark-paid-sheet')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('mark-paid-loading')).toHaveCount(0)
  // Beside charges that name the bill it is one of the answers; with none it is the button itself.
  const choice = sheet.getByTestId('mark-paid-outside-choice')
  if (await choice.isVisible()) await choice.click()
  await sheet.getByTestId('mark-paid-outside').click()
  await expect(sheet).toBeHidden()
}

/** A row the list shows paid: Mark paid is gone from it, and it says Paid (its pill, its due line). */
async function expectListedPaid(row: Locator): Promise<void> {
  await expect(row.locator('[data-test-id^="row-mark-paid-"]')).toHaveCount(0)
  await expect(row).toContainText('Paid')
}

/** Accounts: a row opens its drawer, which holds Edit and Delete. */
async function openAccountDrawer(page: Page, card: Locator): Promise<Locator> {
  await card.getByTestId('account-name').click()
  const drawer = page.getByTestId('account-detail-drawer')
  await expect(drawer).toBeVisible()
  return drawer
}

/** An amount in whole units, as the account rows and goal cards write it: "€1,500". */
function wholeMoney(amount: number): string {
  return money(amount).replace(/[.,]00(?=\D*$)/, '')
}

/** Bills > Add bill. */
async function addBillUI(
  page: Page,
  fields: { name: string; amount: number; date: string; type: 'bill' | 'subscription' }
): Promise<void> {
  await goPage(page, 'bills', 'bills-header')
  await openPageAdd(page, 'add-bill-btn')
  const modal = page.getByTestId('bill-modal')
  await expect(modal).toBeVisible()
  await modal.getByTestId('bill-form-name').fill(fields.name)
  await setAmount(modal.getByTestId('bill-form-amount'), fields.amount)
  await setDay(modal.getByTestId('bill-form-date'), fields.date)
  await pickKind(modal.getByTestId('bill-form-type'), fields.type)
  await modal.getByTestId('bill-form-submit').click()
  await expect(modal).toBeHidden({ timeout: 15_000 })
}

/** Dashboard's Recurring items table lives on the Subscriptions focus view. */
async function enableRecurringCard(page: Page): Promise<void> {
  await reloadOn(page, 'dashboard', 'dashboard-container')
  await page.getByTestId('dashboard-focus-subscriptions').click()
  await expect(recurringCard(page)).toBeVisible({ timeout: 20_000 })
}

async function arrangeAccount(m: Mode, name: string, balance: number): Promise<void> {
  await m.api('/api/accounts', {
    method: 'POST',
    body: { name, type: 'savings', bank_name: '', balance, starting_balance: balance },
  })
}

for (const [pass, test] of both) {
  test.describe(`5.16.0 s2 pages follow writes [${pass}]`, () => {
    // Each case shows four to eight pages and lets their requests settle before and after each
    // (settleFetches waits for 1.5 s of quiet). In cloud that comes to 45 to 65 s a case on a
    // busy machine, over the 60 s default, so the cases get twice it.
    test.describe.configure({ timeout: 120_000 })
    test('2.1 a new account reaches the Dashboard, Emergency fund and Import @release', async ({
      m,
    }) => {
      const { page } = m
      const name = `zz-acc${m.suffix}`
      const netWorth0 = await settledValue(page, () => dashboardNetWorth(page))
      const fund0 = await goEmergency(page)
      await addBankStatement(page, 'zz-statement.csv', STATEMENT)
      expect(await importAccountOptions(page)).not.toContain(name)

      await addAccountUI(page, name, 'savings', 1000)
      await expect(accountCard(page, name)).toHaveCount(1)

      await showFollower(m, 'dashboard', 'dashboard-container', [DASHBOARD_METRICS])
      await expect.poll(() => dashboardNetWorth(page)).toBeCloseTo(netWorth0 + 1000, 2)
      await showFollower(m, 'emergency', null, [EMERGENCY])
      await expect.poll(() => emergencyTotal(page)).toBe(fund0 + 1000)
      await showFollower(m, 'import', 'import-header', [IMPORT_ACCOUNTS])
      await expect.poll(() => importAccountOptions(page)).toContain(name)
    })

    test('2.2 an edited then deleted account reaches the same pages, one GET each @release', async ({
      m,
    }) => {
      const { page } = m
      const name = `zz-acc${m.suffix}`
      await arrangeAccount(m, name, 1000)
      await reloadOn(page, 'dashboard', 'dashboard-container')
      const netWorth0 = await settledValue(page, () => dashboardNetWorth(page))
      const fund0 = await goEmergency(page)
      await addBankStatement(page, 'zz-statement.csv', STATEMENT)
      await expect.poll(() => importAccountOptions(page)).toContain(name)
      await goPage(page, 'accounts', 'accounts-header')
      const card = accountCard(page, name)
      await expect(card).toHaveCount(1)

      const editGets = await getsDuring(m, ACCOUNTS, async () => {
        const drawer = await openAccountDrawer(page, card)
        await drawer.getByTestId('account-edit-btn').click()
        const modal = page.getByTestId('edit-account-modal')
        await expect(modal).toBeVisible()
        await setAmount(modal.getByTestId('account-form-balance'), '1500')
        await modal.getByTestId('account-form-submit').click()
        await expect(modal).toBeHidden({ timeout: 15_000 })
        await expect(card.getByTestId('account-balance')).toHaveText(wholeMoney(1500))
      })
      expectGets(m, editGets, 1, 'Accounts fetches its list once for the edit')

      await showFollower(m, 'dashboard', 'dashboard-container', [DASHBOARD_METRICS])
      await expect.poll(() => dashboardNetWorth(page)).toBeCloseTo(netWorth0 + 500, 2)
      await showFollower(m, 'emergency', null, [EMERGENCY])
      await expect.poll(() => emergencyTotal(page)).toBe(fund0 + 500)
      await showFollower(m, 'import', 'import-header', [IMPORT_ACCOUNTS])
      await expect.poll(() => importAccountOptions(page)).toContain(name)

      await goPage(page, 'accounts', 'accounts-header')
      const deleteGets = await getsDuring(m, ACCOUNTS, async () => {
        const drawer = await openAccountDrawer(page, card)
        await pressInMenu(drawer.getByTestId('account-drawer-more'), 'account-delete-btn')
        await acceptConfirm(page)
        await expect(card).toHaveCount(0)
      })
      expectGets(m, deleteGets, 1, 'Accounts fetches its list once for the delete')

      await showFollower(m, 'dashboard', 'dashboard-container', [DASHBOARD_METRICS])
      await expect.poll(() => dashboardNetWorth(page)).toBeCloseTo(netWorth0 - 1000, 2)
      await showFollower(m, 'emergency', null, [EMERGENCY])
      await expect.poll(() => emergencyTotal(page)).toBe(fund0 - 1000)
      await showFollower(m, 'import', 'import-header', [IMPORT_ACCOUNTS])
      await expect.poll(() => importAccountOptions(page)).not.toContain(name)
    })

    // Analytics had a budget flow (Total Budget to each category) that this case followed too. The
    // Cash flow that replaced it runs from income into spending and reads no budget, so a budget
    // has nothing to reach there.
    test('2.3 a budget reaches Categories and the Dashboard spending cards @release', async ({
      m,
    }) => {
      const { page } = m
      const cat = `zz-bud${m.suffix}`
      const catId = await arrangeCategory(m, cat, '#f97316')
      // Spent well past the budget about to be set, so its bar on the Dashboard is an over-budget
      // one: those come first, and the local-first demo has budgets of its own near 100%.
      await arrangeExpense(m, { description: 'zz-budget-spend', amount: 450, categoryId: catId })
      await showSpendingFocus(page)
      const budget0 = await settledValue(page, () => orbitBudget(page))
      await goPage(page, 'categories', 'categories-header')
      const card = categoryCard(page, cat)
      await expect(card).toHaveCount(1)
      // No budget yet: the card offers Set budget, and names no monthly limit.
      await expect(card.getByTestId('category-spending')).toHaveText(`${wholeMoney(450)} spent`)
      await expect(card.locator('[data-test-id^="category-set-budget-"]')).toBeVisible()
      await expect(card.locator('[data-test-id^="category-budget-"]')).toHaveCount(0)

      await setBudgetUI(page, cat, 100)

      await showFollower(m, 'categories', 'categories-header', [
        /^\/api\/categories$/,
        /^\/api\/budgets\/zero-based/,
      ])
      // 100 a month against 450 spent: the card names the limit, drawn over budget.
      const limit = card.locator('[data-test-id^="category-budget-"]')
      await expect(limit).toHaveText(`${wholeMoney(100)}/mo`)
      await expect(limit).toHaveClass(OVER_BUDGET)
      await expect(card.locator('[data-test-id^="category-set-budget-"]')).toHaveCount(0)
      // The Dashboard's Spending focus: the orbit's month budget grows by the 100, and the
      // category's bar reads its spending against it (over-budget bars come first).
      await showFollower(m, 'dashboard', 'dashboard-container', [/^\/api\/budgets\/summary/])
      await expect
        .poll(async () => Math.round(((await orbitBudget(page)) ?? Number.NaN) - budget0))
        .toBe(100)
      const bar = categoryBar(page, cat)
      await expect(bar).toContainText(money(450))
      await expect(bar).toContainText(`of ${money(100)}`)
      await expect(bar).toContainText(`(${money(350)} over)`)
    })

    test('2.4 the loan list updates once per write @release', async ({ m }) => {
      const { page } = m
      const name = `zz-loan${m.suffix}`
      const loan = loanItem(page, name)
      const modal = page.getByTestId('loans-modal')
      const LOANS = /^\/api\/loans$/
      await goPage(page, 'loans', 'loans-header')

      const addGets = await getsDuring(m, LOANS, async () => {
        await openPageAdd(page, 'add-loan-btn')
        await expect(modal).toBeVisible()
        await modal.getByPlaceholder('e.g., Auto Loan, Student Loan').fill(name)
        await modal.getByPlaceholder('15000.00').fill('12000')
        await modal.getByPlaceholder('5.5').fill('4')
        await modal.getByTestId('loans-form-term').fill('48')
        await modal.getByTestId('loans-form-start-date').fill(localIso(-30))
        await modal.locator('button[type="submit"]').click()
        await expect(modal).toBeHidden({ timeout: 15_000 })
        await expect(loan).toHaveCount(1)
      })
      expectGets(m, addGets, 1, 'Loans fetches its list once for the add')

      const editGets = await getsDuring(m, LOANS, async () => {
        await loan.getByTestId('loans-item-menu').click()
        await page.getByTestId('loans-item-edit').click()
        await expect(modal).toBeVisible()
        await modal.getByPlaceholder('15000.00').fill('15000')
        await modal.locator('button[type="submit"]').click()
        await expect(modal).toBeHidden({ timeout: 15_000 })
        await expect(loan.getByTestId('loans-item-principal')).toHaveText(money(15000))
      })
      expectGets(m, editGets, 1, 'Loans fetches its list once for the edit')

      const deleteGets = await getsDuring(m, LOANS, async () => {
        await loan.getByTestId('loans-item-menu').click()
        await page.getByTestId('loans-item-delete').click()
        await acceptConfirm(page)
        await expect(loan).toHaveCount(0)
      })
      expectGets(m, deleteGets, 1, 'Loans fetches its list once for the delete')
    })

    test('2.5 holdings: the list and the Dashboard card follow each write @release', async ({
      m,
    }) => {
      const { page } = m
      // Worth more than anything in the demo, so the Dashboard's top eight always shows it.
      const ticker = 'ZZQX'
      const row = holdingRow(page, ticker)
      const onDashboard = dashboardHolding(page, ticker)
      const HOLDINGS = [/^\/api\/portfolio\/holdings$/]
      await showWealthFocus(page)
      await expect(onDashboard).toHaveCount(0)
      await goPage(page, 'portfolio', 'portfolio-header')

      // Add.
      await openPageAdd(page, 'add-holding-btn')
      await holdingForm(page, { ticker, shares: 100, price: 5000, date: localIso(-10) })
      await expect(row).toHaveCount(1)
      await expect(row.locator('td').nth(1)).toHaveText('100')
      await showFollower(m, 'dashboard', 'dashboard-container', HOLDINGS)
      await expect(onDashboard).toContainText(money(100 * 5000))

      // Edit, from the holding's drawer: the form opens in its place.
      await goPage(page, 'portfolio', 'portfolio-header')
      const drawer = await openHoldingDrawer(page, row)
      await drawer.getByTestId('holding-edit-btn').click()
      await expect(drawer).toBeHidden()
      await holdingForm(page, { shares: 120 })
      await expect(row.locator('td').nth(1)).toHaveText('120')
      await showFollower(m, 'dashboard', 'dashboard-container', HOLDINGS)
      await expect(onDashboard).toContainText(money(120 * 5000))

      // Merge: a second buy of the same ticker, which the form asks about.
      await goPage(page, 'portfolio', 'portfolio-header')
      await openPageAdd(page, 'add-holding-btn')
      await holdingForm(page, {
        ticker,
        shares: 30,
        price: 5000,
        date: localIso(-5),
        held: 'merge',
      })
      await expect(row).toHaveCount(1)
      await expect(row.locator('td').nth(1)).toHaveText('150')
      await showFollower(m, 'dashboard', 'dashboard-container', HOLDINGS)
      await expect(onDashboard).toContainText(money(150 * 5000))

      // Delete, from the drawer's menu.
      await goPage(page, 'portfolio', 'portfolio-header')
      const deleting = await openHoldingDrawer(page, row)
      await deleting.getByTestId('holding-drawer-more').click()
      await deleting.getByTestId('holding-delete-btn').click()
      await acceptConfirm(page)
      await expect(row).toHaveCount(0)
      await showFollower(m, 'dashboard', 'dashboard-container', HOLDINGS)
      await expect(onDashboard).toHaveCount(0)
    })

    // Housing has no subscription form of its own: its Subscription tracker lists the bills of
    // type subscription. So the subscription half is saved and deleted on Bills, and Housing's
    // list has to follow it.
    test('2.6 Housing follows a home and a subscription; the subscription is on Bills @release', async ({
      m,
    }) => {
      const { page } = m
      const home = `zz-home${m.suffix}`
      const sub = `zz-sub${m.suffix}`
      const HOUSING = /^\/api\/housing$/
      const SUBS = /^\/api\/bills\?type=subscription$/
      await goPage(page, 'bills', 'bills-header')
      await goPage(page, 'housing', 'housing-header')

      // A home: its list follows each write.
      const homeCard = housingCard(page, home)
      const saveHome = await getsDuring(m, HOUSING, async () => {
        await openPageAdd(page, 'add-housing-btn')
        const modal = page.getByTestId('housing-modal')
        await expect(modal).toBeVisible()
        await choose(modal, 'housing-form-type', { value: 'rent' })
        await modal.getByTestId('housing-form-name').fill(home)
        await setAmount(modal.getByTestId('housing-form-amount'), 900)
        await setDay(modal.getByTestId('housing-form-due'), '5')
        await modal.getByTestId('housing-form-submit').click()
        await expect(modal).toBeHidden({ timeout: 15_000 })
        await expect(homeCard).toHaveCount(1)
      })
      expectGets(m, saveHome, 1, 'Housing fetches its list once for the save')
      const deleteHome = await getsDuring(m, HOUSING, async () => {
        await homeCard.getByTestId('housing-card-delete').getByRole('button').click()
        await acceptConfirm(page)
        await expect(homeCard).toHaveCount(0)
      })
      expectGets(m, deleteHome, 1, 'Housing fetches its list once for the delete')

      // A subscription: listed on Bills, and Housing's tracker follows it in and out.
      await addBillUI(page, { name: sub, amount: 15, date: localIso(5), type: 'subscription' })
      await page.getByTestId('bills-tab-subscriptions').click()
      await expect(subCard(page, sub)).toHaveCount(1)
      await showFollower(m, 'housing', 'housing-header', [SUBS])
      await expect(shownPage(page).getByText(sub, { exact: true }).first()).toBeVisible()

      await goPage(page, 'bills', 'bills-header')
      await deleteRecurring(page, sub)
      await expect(subCard(page, sub)).toHaveCount(0)
      await showFollower(m, 'housing', 'housing-header', [SUBS])
      await expect(shownPage(page).getByText(sub, { exact: true })).toHaveCount(0)
    })

    test('2.7 the bill list and the calendar follow pause, paid, pay and delete @release', async ({
      m,
    }) => {
      const { page } = m
      const due = dueThisMonth()
      const toPause = `zz-pause${m.suffix}`
      const toMark = `zz-mark${m.suffix}`
      const toPay = `zz-pay${m.suffix}`
      for (const [name, type] of [
        [toPause, 'subscription'],
        [toMark, 'bill'],
        [toPay, 'bill'],
      ] as const) {
        await m.api('/api/bills', {
          method: 'POST',
          body: { name, amount: 20, dueDate: due, frequency: 'monthly', type },
        })
      }
      await reloadOn(page, 'bills', 'bills-header')
      await openBillCalendar(page)
      // The calendar draws its month once /api/bills/calendar answers, which can take seconds.
      for (const name of [toPause, toMark, toPay])
        await expect(calendarDot(page, name)).toHaveCount(1, { timeout: 15_000 })

      // Pause the subscription from its drawer: the list's All filter shows active ones only, so it
      // moves to the Paused filter, and it leaves the calendar.
      await page.getByTestId('bills-tab-subscriptions').click()
      const drawer = await openRecurringDrawer(page, toPause)
      await pressInMenu(drawer.getByTestId('recurring-drawer-more'), 'drawer-pause-btn')
      await expect(drawer.getByTestId('drawer-resume-btn')).toHaveText('Resume')
      await drawer.getByTestId('recurring-drawer-close').click()
      await expect(drawer).toBeHidden()
      await expect(subCard(page, toPause)).toHaveCount(0)
      await page.getByTestId('list-filter-paused').click()
      await expect(subCard(page, toPause)).toContainText('Paused')
      await openBillCalendar(page)
      await expect(calendarDot(page, toPause)).toHaveCount(0)

      // Mark one paid on the list: the calendar shows it paid.
      await page.getByTestId('bills-tab-overview').click()
      await payOutsideTheApp(
        page,
        recurringRow(page, toMark).locator('[data-test-id^="row-mark-paid-"]')
      )
      await expectListedPaid(recurringRow(page, toMark))
      await openBillCalendar(page)
      const marked = await calendarPopoverRow(page, toMark)
      await expect(marked).toContainText('Paid')
      await closeCalendarPopover(marked)

      // Pay one from the calendar: the list shows it paid, after one refetch.
      await openBillCalendar(page)
      const paying = await calendarPopoverRow(page, toPay)
      const listGets = await getsDuring(m, /^\/api\/bills$/, async () => {
        await payOutsideTheApp(page, paying.getByRole('button', { name: 'Pay', exact: true }))
        await expect(paying).toContainText('Paid')
      })
      expectGets(m, listGets, 1, 'the bill list refetches once for a payment made on the calendar')
      // The calendar's data follows too (whether its grid redraws is 2.7b).
      if (listGets) {
        expect(
          listGets.gets.filter((p) => /^\/api\/bills\/calendar/.test(p)),
          `the calendar refetches once for the payment:\n    ${listGets.seen.join('\n    ')}`
        ).toHaveLength(1)
      }
      await closeCalendarPopover(paying)
      await page.getByTestId('bills-tab-overview').click()
      await expectListedPaid(recurringRow(page, toPay))

      // Delete one: it leaves the list and the calendar.
      await deleteRecurring(page, toMark)
      await expect(recurringRow(page, toMark)).toHaveCount(0)
      await openBillCalendar(page)
      await expect(calendarDot(page, toMark)).toHaveCount(0)
      await expect(calendarDot(page, toPay)).toHaveCount(1)
    })

    test('2.7b a bill paid on the calendar shows paid on it without reopening it @release', async ({
      m,
    }) => {
      const { page } = m
      const toPay = `zz-pay${m.suffix}`
      await m.api('/api/bills', {
        method: 'POST',
        body: {
          name: toPay,
          amount: 20,
          dueDate: dueThisMonth(),
          frequency: 'monthly',
          type: 'bill',
        },
      })
      await reloadOn(page, 'bills', 'bills-header')
      await openBillCalendar(page)
      const dot = calendarDot(page, toPay)
      await expect(dot).toHaveCount(1, { timeout: 15_000 })
      await expect(dot).not.toHaveClass(PAID_TILE)

      const row = await calendarPopoverRow(page, toPay)
      await payOutsideTheApp(page, row.getByRole('button', { name: 'Pay', exact: true }))
      await expect(row).toContainText('Paid')
      await closeCalendarPopover(row)

      // Still on the calendar: its icon shows the bill paid. RecurringCalendar.tsx draws a day's
      // bills through dayItems(), which takes each one's paid flag from the live bill list, so the
      // open grid follows the payment. (The BillCalendar before it read a day's bills once, when
      // the cell was made, and showed a payment only after a reopen.)
      await expect(dot).toHaveClass(PAID_TILE, { timeout: 10_000 })
    })

    test('2.8 goals: one refetch per add, contribution and delete @release', async ({ m }) => {
      const { page } = m
      const name = `zz-goal${m.suffix}`
      const card = goalCard(page, name)
      const GOALS = /^\/api\/savings-goals$/
      await goPage(page, 'goals', 'page-goals')

      const addGets = await getsDuring(m, GOALS, async () => {
        await openPageAdd(page, 'add-goal-btn')
        const modal = page.getByTestId('goals-modal')
        await expect(modal).toBeVisible()
        await modal.getByTestId('goals-form-name').fill(name)
        await setAmount(modal.getByTestId('goals-form-target'), '500')
        await modal.getByTestId('goals-modal-submit').click()
        await expect(modal).toBeHidden({ timeout: 15_000 })
        await expect(card).toHaveCount(1)
      })
      expectGets(m, addGets, 1, 'Goals fetches its list once for the add')

      const contributeGets = await getsDuring(m, GOALS, async () => {
        await card.getByTestId('goal-contribute-btn').click()
        const funds = page.getByTestId('goal-contribute-form')
        await setAmount(funds.getByTestId('goal-contribute-amount'), '50')
        await funds.getByTestId('goal-contribute-submit').click()
        await expect(funds).toHaveCount(0)
        await expect(card.getByTestId('goal-progress-current')).toHaveText(wholeMoney(50))
        await expect(card.getByTestId('goal-progress-target')).toHaveText(wholeMoney(500))
      })
      expectGets(m, contributeGets, 1, 'Goals fetches its list once for the contribution')

      const deleteGets = await getsDuring(m, GOALS, async () => {
        await card.getByTestId('goal-delete-btn').click()
        await acceptConfirm(page)
        await expect(card).toHaveCount(0)
      })
      expectGets(m, deleteGets, 1, 'Goals fetches its list once for the delete')
    })

    test('2.9 the Recurring section and the Dashboard card follow a save and a delete @release', async ({
      m,
    }) => {
      const { page } = m
      const name = `zz-recur${m.suffix}`
      await enableRecurringCard(page)
      await expect(recurringCard(page).getByText(name, { exact: true })).toHaveCount(0)
      await goPage(page, 'transactions', 'transactions-header')
      const section = recurringSection(page)
      await section.getByRole('heading', { name: 'Recurring transactions' }).click()
      // Neither the case's own profile nor the demo has a recurring item yet.
      await expect(
        section.getByText('No recurring transactions yet.', { exact: true })
      ).toBeVisible()

      await section.getByTestId('recurring-add-row').click()
      const modal = page.getByTestId('recurring-modal')
      await expect(modal).toBeVisible()
      await modal.getByTestId('recurring-form-description').fill(name)
      await setAmount(modal.getByTestId('recurring-form-amount'), '25')
      await setDay(modal.getByTestId('recurring-form-next-date'), localIso())
      await modal.getByTestId('recurring-form-submit').click()
      await expect(modal).toBeHidden({ timeout: 15_000 })
      await expect(section.getByText(name, { exact: true })).toBeVisible()

      await showFollower(m, 'dashboard', 'dashboard-container', [/^\/api\/recurring$/])
      await expect(recurringCard(page).getByText(name, { exact: true })).toBeVisible()

      await goPage(page, 'transactions', 'transactions-header')
      // name > info > row
      const row = section.getByText(name, { exact: true }).locator('xpath=../..')
      await row.locator('button[title="Delete"]').click()
      await acceptConfirm(page)
      await expect(section.getByText(name, { exact: true })).toHaveCount(0)

      await showFollower(m, 'dashboard', 'dashboard-container', [/^\/api\/recurring$/])
      await expect(recurringCard(page).getByText(name, { exact: true })).toHaveCount(0)
    })
  })
}

cloudTest.describe('5.16.0 s2 pages follow writes [cloud]', () => {
  cloudTest(
    '2.9b the Subscriptions focus asks for the bills once after a write @release',
    async ({ m }) => {
      const { page } = m
      const name = `zz-recur${m.suffix}`
      const catId = await arrangeCategory(m, `zz-cat${m.suffix}`)
      await enableRecurringCard(page)
      await goPage(page, 'transactions', 'transactions-header')
      // Through the app, as a save on Transactions would be, so the pages it changes follow it.
      await writeInTab(page, '/api/recurring', {
        method: 'POST',
        body: {
          description: name,
          amount: 25,
          type: 'expense',
          frequency: 'monthly',
          day_of_month: null,
          next_date: localIso(),
          category_id: catId,
          notes: null,
        },
      })
      const since = await countFrom(page)
      await goPage(page, 'dashboard', 'dashboard-container')
      await expect(recurringCard(page).getByText(name, { exact: true })).toBeVisible()
      // SubscriptionsView.tsx lists the bills, and once the Dashboard's figures are in it refreshes
      // the Activity feeds, which list them too: one read of /api/bills between them
      // (dashboardBills.ts).
      expectNoRepeats(m, await since(), 'showing the Subscriptions focus after a write')
    }
  )
})
