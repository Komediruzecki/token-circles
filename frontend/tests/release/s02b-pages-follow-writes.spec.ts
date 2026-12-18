/**
 * Release scope 5.16.0, section 2, cases 2.10 to 2.17: pages follow writes (#578), continued.
 *
 * The same shape as s02-pages-follow-writes.spec.ts: mount the pages a case names, write, look
 * again without a reload. These cases add the writes that come from somewhere the page cannot
 * see (another tab, a resume, a reconnect) and the edits a reload must not throw away.
 */
import { openPageAdd } from '../test-helpers'
import {
  accountCard,
  accountsOf,
  arrangeAccountOf,
  arrangeCategory,
  backgroundOf,
  countFrom,
  dashboardNetWorth,
  emergencyTotal,
  expectGets,
  expectNoRepeats,
  getsDuring,
  goEmergency,
  localIso,
  money,
  reloadOn,
  rgb,
  settledValue,
  showFollower,
  shownPage,
  writeElsewhere,
  writeInTab,
} from './follow-helpers'
import {
  addExpenseUI,
  analyticsMonthExpense,
  calendarPopoverRow,
  categoryCard,
  closeCalendarPopover,
  commandBarExpense,
  counterparty,
  dotAbove,
  dotBeside,
  dueThisMonth,
  goalCard,
  openBillCalendar,
  recurringCard,
  recurringSection,
  renameCategory,
  reportYearOptions,
} from './page-handles'
import { both, cloudTest, expect } from './release-fixtures'
import { awayAndBack, dismissOnboardingIfOpen, goPage, switchProfile } from './release-helpers'
import type { Locator, Page } from '@playwright/test'
import type { Mode } from './release-fixtures'

const DASHBOARD_METRICS = /^\/api\/dashboard(\?|$)/
const STATS_MONTHLY = /^\/api\/stats\/monthly/
const CATEGORY_TRENDS = /^\/api\/analytics\/category-trends/
const EMERGENCY = /^\/api\/calculator\/emergency-fund/

function thisMonthStart(): string {
  const now = new Date()
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

/** The Retirement page: its planner's net worth field and save button, once the plan has loaded. */
async function openPlanner(page: Page): Promise<{ input: Locator; save: Locator }> {
  await goPage(page, 'retirement', 'retirement-planner')
  const input = page.getByTestId('retirement-input-networth')
  const save = page.getByTestId('retirement-save-settings')
  // Loaded and clean: the button reads "Saved" until something is typed.
  await expect(save).toHaveText('Saved', { timeout: 20_000 })
  await settledValue(page, () => input.inputValue())
  return { input, save }
}

/**
 * Save `changes` into the active profile's retirement plan, through the API. The planner shows its
 * net worth field only in Advanced mode, and a plan starts in Simple (shared/retirementSettings.ts),
 * so a case that types a net worth saves Advanced first: switching on the page would be an edit.
 */
async function arrangePlan(m: Mode, changes: Record<string, unknown>): Promise<void> {
  const current = await m.api<{ settings: Record<string, unknown> }>('/api/retirement/settings')
  await m.api('/api/retirement/settings', {
    method: 'PUT',
    body: { ...current.settings, ...changes },
  })
}

/** An amount in whole units, as goal cards and the Categories budget button write it: "€500". */
function wholeMoney(amount: number): string {
  return money(amount).replace(/[.,]00(?=\D*$)/, '')
}

function retirementGoal(page: Page, name: string): Locator {
  return page
    .getByTestId('retirement-goal-card')
    .filter({ has: page.getByTestId('retirement-goal-name').getByText(name, { exact: true }) })
}

for (const [pass, test] of both) {
  test.describe(`5.16.0 s2 pages follow writes [${pass}]`, () => {
    // Each case shows several pages and lets their requests settle before and after each; in
    // cloud that took 32 to 54 s a case on a busy machine, close to the 60 s default.
    test.describe.configure({ timeout: 120_000 })
    test('2.10 a transaction in a year with none reaches Reports, Counterparties and Emergency fund @release', async ({
      m,
    }) => {
      const { page } = m
      const account = `zz-save${m.suffix}`
      const payee = `zz-payee${m.suffix}`
      // Neither the case's own profile (data from three months ago) nor the demo (from 2000) has
      // a transaction in 1999. A savings account, so the Emergency fund total moves with it.
      const year = '1999'
      const category = `zz-cat${m.suffix}`
      await arrangeAccountOf(m, { name: account, type: 'savings', balance: 2000 })
      await arrangeCategory(m, category)
      await reloadOn(page, 'settings', 'settings-header')
      await page.getByTestId('settings-tab-exports').click()
      await expect.poll(() => reportYearOptions(page)).toContain(String(new Date().getFullYear()))
      expect(await reportYearOptions(page)).not.toContain(year)
      await goPage(page, 'counterparties')
      // The directory is drawn once its transactions are in, which can take seconds in cloud.
      await expect(page.locator('[data-tour="counterparties-header"]')).toBeVisible({
        timeout: 20_000,
      })
      await page.getByTestId('cp-period-select').selectOption('all')
      await expect(counterparty(page, payee)).toHaveCount(0)
      const fund0 = await goEmergency(page)

      await addExpenseUI(page, {
        description: 'zz old receipt',
        amount: 40,
        date: `${year}-06-15`,
        account: `${account} (Savings)`,
        category,
        beneficiary: payee,
      })

      await showFollower(m, 'settings', 'settings-header', [/^\/api\/analytics\/distinct-years/])
      await expect.poll(() => reportYearOptions(page)).toContain(year)
      // The redesigned page builds its directory from the transactions (f11d51cc), and reads no
      // /api/counterparties.
      await showFollower(m, 'counterparties', null, [/^\/api\/transactions(\?|$)/])
      await page.getByTestId('cp-search-input').fill(payee)
      await expect(counterparty(page, payee)).toHaveCount(1)
      await showFollower(m, 'emergency', null, [EMERGENCY])
      await expect.poll(() => emergencyTotal(page)).toBe(fund0 - 40)
    })

    test('2.11 the budget flow is filled the first time Analytics opens @release', async ({
      m,
    }) => {
      const { page } = m
      // First visit of the session, and nothing picked: the flow shows last month as it opens.
      await goPage(page, 'analytics', 'analytics-header')
      await page.getByTestId('analytics-tab-flow').click()
      const flow = page.locator('[data-tour="analytics-sankey"]')
      await expect(flow.locator('svg').first()).toBeVisible({ timeout: 20_000 })
      await expect(flow.getByText(/^No cash-flow activity/)).toHaveCount(0)
    })

    test('2.12 an unsaved planner edit survives a resume @release', async ({ m }) => {
      const { page } = m
      const goal = `zz-ret${m.suffix}`
      await arrangePlan(m, { mode: 'advanced' })
      const { input, save } = await openPlanner(page)
      const loaded = await input.inputValue()
      const typed = loaded === '123456' ? '654321' : '123456'
      await input.fill(typed)
      // Off the field: NumberField never rewrites the field that has focus, which would hide a
      // reload behind the caret.
      await input.blur()
      await expect(save).toBeEnabled()

      // Away for over a minute, while a retirement goal is added somewhere else.
      await awayAndBack(page, 61_000, async () => {
        await writeElsewhere(m, '/api/retirement-goals', {
          method: 'POST',
          body: {
            name: goal,
            target_amount: 500000,
            current_amount: 0,
            target_date: '2050-01-01',
            monthly_contribution: 500,
            expected_return_rate: 5,
            current_age: 40,
            retirement_age: 65,
          },
        })
      })

      // The resume reached this page (the goals list shows what was added while away) ...
      await expect(retirementGoal(page, goal)).toHaveCount(1, { timeout: 15_000 })
      // ... and did not reload the planner over the edit.
      await expect(input).toHaveValue(typed)
      await expect(save).toBeEnabled()
      await expect(save).toHaveText('Save assumptions')
    })

    test('2.13 an unsaved planner edit gives way to the next profile’s plan @release', async ({
      m,
    }) => {
      const { page } = m
      // Profile b's plan, saved with a net worth nobody would type by accident.
      await switchProfile(page, m.b.id)
      await arrangePlan(m, { mode: 'advanced', netWorth: 222222 })
      await switchProfile(page, m.a.id)
      await arrangePlan(m, { mode: 'advanced' })

      const { input, save } = await openPlanner(page)
      expect(await input.inputValue()).not.toBe('222222')
      await input.fill('123456')
      await input.blur()
      await expect(save).toBeEnabled()

      await switchProfile(page, m.b.id)
      await expect(input).toHaveValue('222222', { timeout: 15_000 })
      await expect(save).toHaveText('Saved')
      await expect(save).toBeDisabled()
    })

    test('2.15 offline then online: the page on screen refetches once, a hidden one on its next show @release', async ({
      m,
    }) => {
      const { page } = m
      const name = `zz-off${m.suffix}`
      const netWorth0 = await settledValue(page, () => dashboardNetWorth(page))
      await goPage(page, 'accounts', 'accounts-header')
      await settledValue(page, () => page.getByTestId('account-card').count())

      // Written from somewhere this tab is not told about.
      await writeElsewhere(m, '/api/accounts', {
        method: 'POST',
        body: {
          name,
          type: 'giro',
          currency: 'EUR',
          bank_name: '',
          balance: 300,
          starting_balance: 300,
        },
      })
      await expect(accountCard(page, name)).toHaveCount(0)

      const reconnect = await getsDuring(m, /^\/api\/accounts$/, async () => {
        await m.context.setOffline(true)
        await m.context.setOffline(false)
        await expect(accountCard(page, name)).toHaveCount(1, { timeout: 15_000 })
      })
      expectGets(m, reconnect, 1, 'Accounts, on screen, refetches once on reconnect')

      await showFollower(m, 'dashboard', 'dashboard-container', [DASHBOARD_METRICS])
      await expect.poll(() => dashboardNetWorth(page)).toBeCloseTo(netWorth0 + 300, 2)
    })

    test('2.16 a goal linked to a category moves with a command-bar expense @release', async ({
      m,
    }) => {
      const { page } = m
      const cat = `zz-goalcat${m.suffix}`
      const goal = `zz-linked${m.suffix}`
      await arrangeCategory(m, cat, '#c9a0ff')
      await reloadOn(page, 'goals', 'page-goals')

      // Link a goal to the category in the Goals form.
      await openPageAdd(page, 'add-goal-btn')
      const modal = page.getByTestId('goals-modal')
      await expect(modal).toBeVisible()
      await modal.getByTestId('goals-form-name').fill(goal)
      await modal.getByTestId('goals-form-target').fill('500')
      await modal.getByTestId('goals-form-category').selectOption({ label: cat })
      await modal.getByTestId('goals-modal-submit').click()
      await expect(modal).toBeHidden({ timeout: 15_000 })
      const progress = goalCard(page, goal).getByTestId('goal-progress-current')
      await expect(progress).toHaveText(wholeMoney(0))
      await expect(goalCard(page, goal).getByTestId('goal-progress-target')).toHaveText(
        wholeMoney(500)
      )

      // The command bar (Ctrl+K): an expense of 50 in that category.
      await commandBarExpense(page, 'zz lunch 50', cat)

      await expect(progress).toHaveText(wholeMoney(50), { timeout: 15_000 })
    })

    test('2.17 a renamed, recoloured category reaches the recurring lists and Housing @release', async ({
      m,
    }) => {
      const { page } = m
      const oldName = `zz-old${m.suffix}`
      const newName = `zz-new${m.suffix}`
      const sub = `zz-catsub${m.suffix}`
      const recur = `zz-catrec${m.suffix}`
      const [before, after] = ['#6e9bff', '#e0708a']
      const catId = await arrangeCategory(m, oldName, before)
      await m.api('/api/bills', {
        method: 'POST',
        body: {
          name: sub,
          amount: 12,
          dueDate: dueThisMonth(),
          frequency: 'monthly',
          type: 'subscription',
          category_id: catId,
        },
      })
      await m.api('/api/recurring', {
        method: 'POST',
        body: {
          description: recur,
          amount: 25,
          type: 'expense',
          frequency: 'monthly',
          day_of_month: null,
          next_date: localIso(),
          category_id: catId,
          notes: null,
        },
      })
      await reloadOn(page, 'dashboard', 'dashboard-container')
      await page.getByTestId('dashboard-focus-subscriptions').click()
      await expect(recurringCard(page)).toBeVisible({ timeout: 20_000 })

      // SubscriptionsView lists the category name in its table row; RecurringStrip and Housing
      // show the category as a coloured dot.
      const cardRow = recurringCard(page).getByTestId('subs-table-row').filter({ hasText: recur })
      const sectionDot = dotBeside(recurringSection(page).getByText(recur, { exact: true }))
      const housingDot = () => dotAbove(shownPage(page).getByText(sub, { exact: true }))

      // Each shows the category as it is now.
      await expect(cardRow).toContainText(oldName)
      await goPage(page, 'transactions', 'transactions-header')
      await recurringSection(page).getByRole('heading', { name: 'Recurring Transactions' }).click()
      await expect.poll(() => backgroundOf(sectionDot)).toBe(rgb(before))
      await goPage(page, 'housing', 'housing-header')
      await expect.poll(() => backgroundOf(housingDot())).toBe(rgb(before))

      await renameCategory(page, oldName, newName, after)

      // Each follows.
      await showFollower(m, 'transactions', 'transactions-header', [/^\/api\/recurring$/])
      await expect.poll(() => backgroundOf(sectionDot)).toBe(rgb(after))
      await showFollower(m, 'dashboard', 'dashboard-container', [/^\/api\/recurring$/])
      await expect(cardRow).toContainText(newName)
      await showFollower(m, 'housing', 'housing-header', [/^\/api\/bills\?type=subscription$/])
      await expect.poll(() => backgroundOf(housingDot())).toBe(rgb(after))
    })

    test('2.17b the bill calendar shows a renamed, recoloured category @release', async ({ m }) => {
      const { page } = m
      const oldName = `zz-old${m.suffix}`
      const newName = `zz-new${m.suffix}`
      const bill = `zz-catbill${m.suffix}`
      const [before, after] = ['#6e9bff', '#e0708a']
      const catId = await arrangeCategory(m, oldName, before)
      await m.api('/api/bills', {
        method: 'POST',
        body: {
          name: bill,
          amount: 30,
          dueDate: dueThisMonth(),
          frequency: 'monthly',
          type: 'bill',
          category_id: catId,
        },
      })
      await reloadOn(page, 'bills', 'bills-header')
      await openBillCalendar(page)
      // Both modes join a bill to its category: the Worker's calendar route, and local-first's
      // billsCalendar (core/storage/handlers/bills.ts:147) since #606.
      const row = await calendarPopoverRow(page, bill)
      await expect(row).toContainText(oldName)
      await closeCalendarPopover(row)

      await renameCategory(page, oldName, newName, after)

      // Back on Bills, the calendar still open: RecurringCalendar reactively updates its day drawer.
      await showFollower(m, 'bills', 'bills-header', [/^\/api\/bills\/calendar/])
      const renamed = await calendarPopoverRow(page, bill)
      await expect(renamed).toContainText(newName)
      await closeCalendarPopover(renamed)
    })
  })
}

// 2.14 is a cloud case: a second tab of the same signed-in browser.
cloudTest.describe('5.16.0 s2 pages follow writes [cloud]', () => {
  // 2.14 shows four pages twice and lets each settle; on a busy machine it ran past 60 s.
  cloudTest.describe.configure({ timeout: 120_000 })
  cloudTest(
    '2.14 tab A shows what tab B wrote, after B was in front for over a minute @release',
    async ({ m }) => {
      const { page, context } = m
      const cat = `zz-tab${m.suffix}`
      const acc = `zz-tabacc${m.suffix}`
      // A budget on the category, so Categories has a "spent" figure to move.
      const catId = await arrangeCategory(m, cat, '#59d2a2')
      await m.api('/api/budgets', {
        method: 'POST',
        body: { category_id: catId, amount: 200, period: 'monthly', start_date: thisMonthStart() },
      })
      const spendFrom = (await accountsOf(m))[0]?.id ?? null

      // Tab A: the four pages mounted, ending on the Dashboard.
      await reloadOn(page, 'analytics', 'analytics-header')
      const expense0 = await settledValue(page, () => analyticsMonthExpense(page))
      await goPage(page, 'accounts', 'accounts-header')
      await expect(accountCard(page, acc)).toHaveCount(0)
      await goPage(page, 'categories', 'categories-header')
      const card = categoryCard(page, cat)
      const spending = card.getByTestId('category-spending')
      // Nothing spent yet: no spending line, and the budget on its button.
      await expect(card.locator('[data-test-id^="category-budget-"]')).toHaveText(
        `${wholeMoney(200)}/mo`
      )
      await expect(spending).toHaveCount(0)
      await goPage(page, 'dashboard', 'dashboard-container')
      const netWorth0 = await settledValue(page, () => dashboardNetWorth(page))

      // Tab B, the same browser: the app, open on its Dashboard.
      const tabB = await context.newPage()
      await tabB.goto('/#dashboard', { waitUntil: 'domcontentloaded' })
      await expect(tabB.getByTestId('profile-dropdown-btn')).toBeVisible({ timeout: 30_000 })
      await dismissOnboardingIfOpen(tabB)

      // A is left for over a minute while B adds an account and a transaction.
      await awayAndBack(page, 61_000, async () => {
        await tabB.bringToFront()
        await writeInTab(tabB, '/api/accounts', {
          method: 'POST',
          body: {
            name: acc,
            type: 'giro',
            currency: 'EUR',
            bank_name: '',
            balance: 500,
            starting_balance: 500,
          },
        })
        await writeInTab(tabB, '/api/transactions', {
          method: 'POST',
          body: {
            description: 'zz tab b expense',
            amount: 75,
            date: localIso(),
            beneficiary: '',
            payor: '',
            category_id: catId,
            currency: 'EUR',
            amount_local: 75,
            exchange_rate: 1,
            type: 'expense',
            notes: '',
            account_id: spendFrom,
          },
        })
        await page.bringToFront()
      })

      // Back on A. The Dashboard, on screen, catches up; the other three on their next show.
      await expect
        .poll(() => dashboardNetWorth(page), { timeout: 15_000 })
        .toBeCloseTo(netWorth0 + 500 - 75, 2)
      // Analytics asks stats/monthly for the period and the one before, and category-trends for
      // expenses and for income: two of each by design, each a different question.
      await showFollower(
        m,
        'analytics',
        'analytics-header',
        [STATS_MONTHLY, CATEGORY_TRENDS],
        [STATS_MONTHLY, CATEGORY_TRENDS]
      )
      await expect.poll(() => analyticsMonthExpense(page)).toBeCloseTo(expense0 + 75, 2)
      await showFollower(m, 'accounts', 'accounts-header', [/^\/api\/accounts$/])
      await expect(accountCard(page, acc)).toHaveCount(1)
      await showFollower(m, 'categories', 'categories-header', [
        /^\/api\/categories$/,
        /^\/api\/budgets\/zero-based/,
      ])
      await expect(spending).toHaveText(`${wholeMoney(75)} spent`)
      await expect(card.locator('[data-test-id^="category-budget-"]')).toHaveText(
        `${wholeMoney(200)}/mo`
      )
      await tabB.close()
    }
  )

  cloudTest(
    '2.14b Analytics asks for each thing once when it follows a transaction @release',
    async ({ m }) => {
      const { page } = m
      const category = await arrangeCategory(m, `zz-an${m.suffix}`)
      await reloadOn(page, 'analytics', 'analytics-header')
      const expense0 = await settledValue(page, () => analyticsMonthExpense(page))
      await goPage(page, 'accounts', 'accounts-header')
      await writeInTab(page, '/api/transactions', {
        method: 'POST',
        body: {
          description: 'zz analytics expense',
          amount: 60,
          date: localIso(),
          beneficiary: '',
          payor: '',
          category_id: category,
          currency: 'EUR',
          amount_local: 60,
          exchange_rate: 1,
          type: 'expense',
          notes: '',
          account_id: (await accountsOf(m))[0]?.id ?? null,
        },
      })

      const since = await countFrom(page)
      await goPage(page, 'analytics', 'analytics-header')
      await expect.poll(() => analyticsMonthExpense(page)).toBeCloseTo(expense0 + 60, 2)
      // This used to be pinned as failing: three loaders of the legacy Analytics.tsx asked
      // stats/monthly and category-trends twice per refresh. The redesigned page (eff300e8; the
      // legacy one went in 0e73797a) asks each question once, and this case now passes.
      expectNoRepeats(m, await since(), 'showing Analytics after one expense')
    }
  )
})
