/**
 * Spotlight Store — Per-page guided tours, and which ones the person has finished
 *
 * Signed in, the tours finished belong to the account (`tours` in `/api/account/state`,
 * accountState.ts), so the tour menu shows them as done on every device. Local-first keeps them
 * in this browser's localStorage, and so does an account whose list another build wrote in a shape
 * this one cannot read: nothing is sent over that list.
 *
 * Targeting contract: every step points at a dedicated `data-tour="<key>"` attribute
 * (NOT a CSS class, tag, placeholder, or `data-test-id`). The anchor element must be
 * ALWAYS rendered on its `requiredPage` — including empty states — so the highlight
 * never lands on a missing element. `frontend/src/core/spotlightStore.test.ts` enforces
 * both rules (valid `requiredPage`, `[data-tour="..."]` selector, and that every key
 * actually exists in the component source).
 */
import { createSignal } from 'solid-js'
import { UNREADABLE } from '../../../shared/accountState'
import {
  accountState,
  accountStateOwner,
  isServerAccount,
  readAccountState,
  writeAccountState,
} from './accountState'
import type { Accessor, Signal } from 'solid-js'
import type { MoneyGuideId } from '../components/tours/tourPathData'

export interface SpotlightStep {
  title: string
  targetSelector: string
  description: string
  /** Shown instead of `description` when the highlighted target carries `data-tour-empty="true"`. */
  emptyDescription?: string
  /** Skip this step automatically when the highlighted target carries `data-tour-empty="true"`. */
  skipWhenEmpty?: boolean
  /** Skip this step automatically when its target does not exist once the page settles. */
  skipIfUnavailable?: boolean
  /** Skip this step automatically on read-only (view-only or totals-only) profiles. */
  writeOnly?: boolean
  placement?: 'top' | 'bottom' | 'left' | 'right'
  requiredPage?: string
}

export type SpotlightStepOptions = Pick<
  SpotlightStep,
  'emptyDescription' | 'skipWhenEmpty' | 'skipIfUnavailable' | 'writeOnly'
>

export interface SpotlightTour {
  id: string
  label: string
  page: string
  steps: SpotlightStep[]
}

const TOURS_KEY = 'finance_spotlight_tours'

/** Build a step whose target is the `data-tour="<key>"` anchor on `page`. */
function step(
  key: string,
  page: string,
  title: string,
  description: string,
  placement: SpotlightStep['placement'] = 'bottom',
  options?: SpotlightStepOptions
): SpotlightStep {
  return {
    title,
    description,
    placement,
    requiredPage: page,
    targetSelector: `[data-tour="${key}"]`,
    ...options,
  }
}

// ── Tour definitions ─────────────────────────────────────────────────────────

export const SPOTLIGHT_TOURS: SpotlightTour[] = [
  // ── Dashboard ──
  {
    id: 'dashboard',
    label: 'Dashboard',
    page: 'dashboard',
    steps: [
      step(
        'dashboard-header',
        'dashboard',
        'Dashboard',
        'Your financial command center: income, expenses, and net balance at a glance.'
      ),
      step(
        'dashboard-period',
        'dashboard',
        'Time period',
        'Switch timeframe with the period arrows or open the period picker. Charts update instantly.'
      ),
      step(
        'dashboard-metrics',
        'dashboard',
        'Summary metrics',
        'Net worth, income, expenses, and kept balance for the selected period. Pick a row to update the chart.',
        'bottom',
        {
          emptyDescription:
            'Your net worth, income, expenses, and savings appear here as soon as you add an account or transaction.',
        }
      ),
      step(
        'dashboard-charts',
        'dashboard',
        'Charts',
        'Your net worth over time and 12 months of income, expenses, and savings. Pick a metric in Summary to switch views, and hover for details.',
        'top',
        {
          emptyDescription:
            'Your 12-month history and net worth trend plot here once you record transactions or account balances.',
        }
      ),
    ],
  },

  // ── Progress: the page, Your next step, the seven circles and the prints, each anchor shown in
  // every state ──
  {
    id: 'progress',
    label: 'Progress',
    page: 'progress',
    steps: [
      step(
        'progress-header',
        'progress',
        'Progress',
        'Your seven circles, your years and your badges, all worked out from your own entries.'
      ),
      step(
        'progress-next-step',
        'progress',
        'Your next step',
        'The one step your circles point to now, with the reason in your own figures.'
      ),
      step(
        'progress-circles',
        'progress',
        'Your seven circles',
        'From Clear picture out to More than enough, each with your own figure. Open one to see what it checks.',
        'top'
      ),
      step(
        'progress-prints',
        'progress',
        'Prints',
        'Twelve tracked months in a row make a print: your year drawn as a seal, petal by petal.'
      ),
    ],
  },

  // ── Transactions ──
  {
    id: 'transactions',
    label: 'Transactions',
    page: 'transactions',
    steps: [
      step(
        'transactions-header',
        'transactions',
        'Transactions',
        'View, add, edit, and delete every transaction in one place.'
      ),
      step(
        'transactions-add',
        'transactions',
        'Add a transaction',
        'Open the quick-add form here, or press Ctrl+Shift+T from anywhere.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'transactions-filters',
        'transactions',
        'Smart filters',
        'Filter by category, account, tags, type, or reconciled status, or search descriptions and counterparties.'
      ),
      step(
        'transactions-table',
        'transactions',
        'Transaction table',
        'Entries grouped by date with category icons, account flow, and amounts. Select entries to reveal bulk actions.',
        'top',
        {
          emptyDescription:
            'Your transactions appear here grouped by date once you add an entry or import a bank statement.',
        }
      ),
    ],
  },

  // ── Accounts ──
  {
    id: 'accounts',
    label: 'Accounts',
    page: 'accounts',
    steps: [
      step(
        'accounts-header',
        'accounts',
        'Accounts',
        'Manage your bank, savings, investment, and cash accounts in one view.'
      ),
      step(
        'accounts-summary',
        'accounts',
        'Balances',
        'Total balance across all accounts, split into cash, savings and investments, and credit.'
      ),
      step(
        'accounts-list',
        'accounts',
        'Your accounts',
        'Accounts grouped by role with current balances and latest activity. Select any account to inspect its history.',
        'top',
        {
          emptyDescription:
            'Add your first checking, savings, investment, cash, or credit account here to track balances and history.',
        }
      ),
      step(
        'accounts-add',
        'accounts',
        'Add an account',
        'Create giro, savings, investment, or cash accounts with a starting balance and date.',
        'bottom',
        { writeOnly: true }
      ),
    ],
  },

  // ── Portfolio ──
  {
    id: 'portfolio',
    label: 'Portfolio',
    page: 'portfolio',
    steps: [
      step(
        'portfolio-header',
        'portfolio',
        'Portfolio',
        'Track your stock and ETF holdings with live prices from Yahoo Finance.'
      ),
      step(
        'portfolio-holdings',
        'portfolio',
        'Holdings',
        'Ticker, shares, cost basis, current price, market value, and gain/loss for each holding.',
        'top',
        {
          emptyDescription:
            'Add your first stock, ETF, bond, or commodity holding here to track shares, cost basis, and live market value.',
        }
      ),
      step(
        'portfolio-refresh',
        'portfolio',
        'Refresh prices',
        'Pull the latest prices from Yahoo Finance; gain/loss recalculates live.',
        'bottom',
        { skipIfUnavailable: true }
      ),
    ],
  },

  // ── Budgets ──
  {
    id: 'budgets',
    label: 'Budgets',
    page: 'budgets',
    steps: [
      step(
        'budgets-header',
        'budgets',
        'Budgets',
        'Zero-based budgeting: plan monthly category limits and track budgeted vs. actual spending.'
      ),
      step(
        'budgets-month',
        'budgets',
        'Month',
        'Move between months, or copy last month to start with your previous limits.'
      ),
      step(
        'budgets-summary',
        'budgets',
        'Summary',
        'Income, allocated, spent, remaining, and unallocated totals across all categories.',
        'bottom',
        { skipIfUnavailable: true }
      ),
      step(
        'budgets-allocations',
        'budgets',
        'Category allocations',
        'Per-category monthly limits and spending pace bars. Edit any limit inline to recalculate your pace live.',
        'top',
        {
          emptyDescription:
            'Add expense categories or build a starter plan from recent spending to set monthly category limits here.',
        }
      ),
    ],
  },

  // ── Savings Goals ──
  {
    id: 'goals',
    label: 'Savings Goals',
    page: 'goals',
    steps: [
      step(
        'goals-header',
        'goals',
        'Savings goals',
        'Set financial targets with deadlines and track progress toward each one.'
      ),
      step(
        'goals-add',
        'goals',
        'Add a goal',
        'Create a savings goal with a target amount, an optional deadline, and a starting balance.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'goals-list',
        'goals',
        'Your goals',
        'Each card shows the name, target, progress ring, and projected completion date.',
        'top',
        {
          emptyDescription:
            'Add your first savings goal here to track progress rings, monthly contributions, and projected completion dates.',
        }
      ),
    ],
  },

  // ── Loans ──
  {
    id: 'loans',
    label: 'Loans',
    page: 'loans',
    steps: [
      step(
        'loans-header',
        'loans',
        'Loans',
        'Every loan you are paying off: what is still owed, what goes out each month and which one ends next.'
      ),
      step(
        'loans-add',
        'loans',
        'Add a loan',
        'Enter the amount borrowed, the rate, the term in months and when the first payment is due.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'loans-list',
        'loans',
        'Your loans',
        'Each card shows how much is repaid, what is still owed and when the loan is done. Open one to see it in full. The arrow on its edge shows its payments with today marked, and its three-dot menu adds an extra payment or lists every payment.',
        'top',
        {
          emptyDescription:
            'Add your first loan here to track payoff dates, remaining balance, and test extra payments with What if.',
        }
      ),
      step(
        'loans-what-if',
        'loans',
        'What if',
        'Try a bit more each month or a one-off payment, and see how much sooner the loan is done and how much interest that saves.',
        'top',
        { skipWhenEmpty: true }
      ),
    ],
  },

  // ── Bills ──
  {
    id: 'bills',
    label: 'Bills',
    page: 'bills',
    steps: [
      step(
        'bills-header',
        'bills',
        'Bills',
        'Track recurring bills and subscriptions with due dates and payment status.'
      ),
      step(
        'bills-add',
        'bills',
        'Add a bill',
        'Create a recurring bill or subscription with an amount, frequency, due date, and category.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'bills-tabs',
        'bills',
        'Bills, subscriptions & calendar',
        'Switch between regular bills, a subscriptions overview with monthly totals, and a due-date calendar.'
      ),
    ],
  },

  // ── Categories ──
  {
    id: 'categories',
    label: 'Categories',
    page: 'categories',
    steps: [
      step(
        'categories-header',
        'categories',
        'Categories',
        'Manage income and expense categories with colors, icons, and tax-deductible flags.'
      ),
      step(
        'categories-add',
        'categories',
        'Add a category',
        'Create a category with a name, color, icon, and type (income or expense).',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'categories-list',
        'categories',
        'Your categories',
        'Each row shows the color, icon, name, type, spending, and linked monthly budget limit.',
        'top',
        {
          emptyDescription:
            'Add your first income or expense category here to organize transactions and link monthly budget limits.',
        }
      ),
    ],
  },

  // ── Import ──
  {
    id: 'import',
    label: 'Import Data',
    page: 'import',
    steps: [
      step(
        'import-header',
        'import',
        'Import data',
        'Bring in transactions from a bank statement, CSV/XLSX file, pasted CSV, or Google Sheets.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'import-methods',
        'import',
        'Import methods',
        'Pick a source (bank statement, file upload, pasted CSV, or Google Sheets URL), then map columns and preview before importing.',
        'bottom',
        { writeOnly: true }
      ),
    ],
  },

  // ── Counterparties ──
  {
    id: 'counterparties',
    label: 'Counterparties',
    page: 'counterparties',
    steps: [
      step(
        'counterparties-header',
        'counterparties',
        'Counterparties',
        'See who owes who, aggregated from the beneficiary and payor fields across your transactions.'
      ),
      step(
        'counterparties-content',
        'counterparties',
        'Balances & table',
        'Review net balances and activity across people, organizations, and shops, with a sortable directory below.',
        'top',
        {
          emptyDescription:
            'Transactions with a beneficiary or payor appear here once recorded, grouped into people, organizations, and shops.',
        }
      ),
    ],
  },

  // ── Analytics ──
  {
    id: 'analytics',
    label: 'Analytics',
    page: 'analytics',
    steps: [
      step(
        'analytics-header',
        'analytics',
        'Analytics',
        'Deep-dive your spending with annual charts, a calendar heatmap, and a cash-flow diagram.'
      ),
      step(
        'analytics-trends',
        'analytics',
        'Category trends',
        'Compare monthly income and expenses across the selected year and inspect category totals.',
        'top',
        {
          emptyDescription:
            'Record or import transactions for this year to populate monthly trends, the daily spending heatmap, and the cash-flow diagram.',
        }
      ),
      step(
        'analytics-heatmap',
        'analytics',
        'Spending heatmap',
        'Daily spending intensity across the year. Darker cells mean higher spending, and clicking a day lists its entries.',
        'top',
        { skipIfUnavailable: true }
      ),
      step(
        'analytics-sankey',
        'analytics',
        'Cash flow',
        'Where the money of the period you picked came from and where it went. Press a row for its entries.',
        'top',
        { skipIfUnavailable: true }
      ),
    ],
  },

  // ── Retirement ──
  {
    id: 'retirement',
    label: 'Retirement',
    page: 'retirement',
    steps: [
      step(
        'retirement-header',
        'retirement',
        'Retirement',
        'Project your retirement savings and track progress toward your target.'
      ),
      step(
        'retirement-add',
        'retirement',
        'Add a goal',
        'Set your current age, target age, monthly contribution, and expected return.',
        'bottom',
        { writeOnly: true }
      ),
      step(
        'retirement-planner',
        'retirement',
        'Your assumptions',
        'Every figure here is editable, and the chart redraws as you change it. What we could work out from your accounts and transactions is filled in already.',
        'top'
      ),
      step(
        'retirement-goals',
        'retirement',
        'Your retirement goals',
        'Each card shows the target, current savings, and progress toward dedicated retirement pots.',
        'top',
        {
          emptyDescription:
            'Add dedicated retirement goals such as an early retirement fund or pension bridge to track them alongside your projection.',
        }
      ),
    ],
  },

  // ── Calculators (combined, one step per calculator page) ──
  {
    id: 'calculators',
    label: 'Calculators',
    page: 'compound',
    steps: [
      step(
        'calc-compound',
        'compound',
        'Compound interest',
        'Model investment growth by adjusting principal, monthly contribution, rate, and years.'
      ),
      step(
        'calc-emergency',
        'emergency',
        'Emergency fund',
        'Size an emergency fund based on your monthly expenses.'
      ),
      step(
        'calc-rentbuy',
        'rentBuy',
        'Rent vs buy',
        'Compare renting against buying a home with detailed financial projections.'
      ),
      step(
        'calc-grossnet',
        'grossNet',
        'Gross to Net',
        'What reaches your account from a Croatian gross pay, or the gross a net takes.'
      ),
      step(
        'calc-car',
        'carCosts',
        'Car Costs',
        'What your car costs you by the month, the kilometre and the year, with the value it loses.'
      ),
      step(
        'calc-housing',
        'housing',
        'Housing',
        'Find affordable housing costs from your income, expenses, and savings goals.'
      ),
    ],
  },

  // ── Settings ──
  {
    id: 'settings',
    label: 'Settings',
    page: 'settings',
    steps: [
      step(
        'settings-header',
        'settings',
        'Settings',
        'Your preferences, your account, your profiles and your data.'
      ),
      step(
        'settings-tabs',
        'settings',
        'Settings tabs',
        'General: appearance, currency and reminders. Account: email, security and your plan. Household: profiles and sharing. Data: backups, exports, storage and API access. About: version and tours.'
      ),
      step(
        'settings-currency',
        'settings',
        'Currency',
        'Set the display currency used throughout the app.'
      ),
      step(
        'settings-theme',
        'settings',
        'Theme',
        'Choose one of four, or let this device decide between dark and light.'
      ),
      step(
        'settings-storage',
        'settings',
        'Storage mode',
        'In Data: switch between your account (cloud) and this browser only.'
      ),
    ],
  },
]

// ── State ──

export const [spotlightActive, setSpotlightActive] = createSignal(false)
export const [spotlightStep, setSpotlightStep] = createSignal(0)
export type SpotlightDirection = 'forward' | 'backward'
export const [spotlightDirection, setSpotlightDirection] =
  createSignal<SpotlightDirection>('forward')
export const [skippedSpotlightSteps, setSkippedSpotlightSteps] = createSignal<ReadonlySet<number>>(
  new Set()
)
/** A step as the page on screen needs it: where it points and what it says. */
export type Restep = (step: SpotlightStep) => SpotlightStep

/*
 * Where the page differs from the one the steps were written for, a component that draws the
 * difference says how each step reads. The add button at the bottom right (components/OrbitAdd)
 * provides one while it is drawn: no page header has an add button then, so the steps that pointed
 * at one point at the button. Nothing provides one while the button is not drawn, and the steps
 * read as written.
 */
const restepState = /* @__PURE__ */ createSignal<Restep | null>(null)

/** The running tour's steps as the page on screen reads them, through the restep if one is given. */
function resteppedSteps(): Signal<SpotlightStep[]> {
  const [started, setStarted] = createSignal<SpotlightStep[]>([])
  const read: Accessor<SpotlightStep[]> = () => {
    const steps = started()
    const restep = restepState[0]()
    return restep ? steps.map(restep) : steps
  }
  return [read, setStarted]
}

/** The running tour's steps, as the page on screen reads them. Reactive. */
const [tourStepsSignal, setTourStepsRaw] = resteppedSteps()

export const tourSteps = tourStepsSignal

export function setTourSteps<U extends SpotlightStep[]>(steps: U): U {
  setSkippedSpotlightSteps(new Set<number>())
  setSpotlightDirection('forward')
  return setTourStepsRaw(() => steps)
}

/** Have tours read their steps through `read`. Returns what takes it back; a newer one stays. */
export function provideRestep(read: Restep): () => void {
  restepState[1](() => read)
  return () => {
    if (restepState[0]() === read) restepState[1](null)
  }
}
export const [activeTourId, setActiveTourId] = createSignal<string | null>(null)
export const [showTourSelection, setShowTourSelection] = createSignal(false)

export interface TourModalRequest {
  readonly tab: 'app' | 'basics'
  readonly guideId?: MoneyGuideId
  readonly openDetail?: boolean
}

export const [tourModalRequest, setTourModalRequest] = createSignal<TourModalRequest | null>(null)

export function openMoneyBasicsGuide(guideId: MoneyGuideId, opts?: { openDetail?: boolean }): void {
  setTourModalRequest({ tab: 'basics', guideId, openDetail: opts?.openDetail })
  setShowTourSelection(true)
}

// ── Persistence ──

/** Bumped whenever this browser's list changes: localStorage itself is not reactive. */
const [browserToursChanged, bumpBrowserTours] = createSignal(0)

/**
 * The tours ended in this tab, by owner, so a page's tour button goes the moment its tour ends.
 * Signed in, the account only hears of it after a round trip, and the button would linger.
 */
const [endedHere, setEndedHere] = createSignal<ReadonlySet<string>>(new Set())
const endedKey = (id: string) => `${accountStateOwner() ?? ''}:${id}`

/** Signed in: the account keeps the list. Local-first, or nobody: this browser does. */
const onTheAccount = (): boolean => isServerAccount(accountStateOwner())

/**
 * This browser's list: local-first's, the one an account takes when it has none yet, and the one
 * an account uses while its own cannot be read.
 */
function loadBrowserTours(): Record<string, boolean> {
  browserToursChanged() // localStorage tells nobody, so a reader re-runs on this instead
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TOURS_KEY) || '{}')
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, boolean>)
      : {}
  } catch {
    return {}
  }
}

/** Keep `ids` as finished in this browser's list. */
function markBrowserToursFinished(ids: string[]): void {
  const tours = loadBrowserTours()
  for (const id of ids) tours[id] = true
  localStorage.setItem(TOURS_KEY, JSON.stringify(tours))
  bumpBrowserTours((n) => n + 1)
}

/**
 * The tours finished, by id. Signed in, the account's list as last read (none until it is read,
 * or when the read fails), and it updates as the list arrives; this browser's while that list
 * cannot be read. Local-first, or nobody: this browser's.
 */
export function loadCompletedTours(): Record<string, boolean> {
  if (!onTheAccount()) return loadBrowserTours()
  const tours = accountState()?.tours ?? null
  if (tours === UNREADABLE) return loadBrowserTours()
  return Object.fromEntries((tours?.seen ?? []).map((id) => [id, true]))
}

/** The tour writes in order, so a tour ended while another's write is out is not lost. */
let toursWrite: Promise<void> = Promise.resolve()

/** Resolves once every tour write sent so far has settled (tests await this). */
export function toursWriteSettled(): Promise<void> {
  return toursWrite
}

/**
 * Signed in: the account's list, read once. An account with no list yet takes this browser's,
 * once: the badges a person earned here before the list moved to the account. Null while the
 * list cannot be fetched; UNREADABLE when it was, and another build wrote it in a shape this one
 * cannot read.
 */
async function accountTours(): Promise<string[] | null | typeof UNREADABLE> {
  const of = accountStateOwner()
  const state = await readAccountState()
  if (state === null || accountStateOwner() !== of) return null
  if (state.tours === UNREADABLE) return UNREADABLE
  if (state.tours !== null) return state.tours.seen
  // Only the tours there are: a key left by an older version would be refused, and with it the rest.
  const browser = loadBrowserTours()
  const here = SPOTLIGHT_TOURS.map((tour) => tour.id).filter((id) => browser[id])
  if (here.length === 0) return []
  const kept = await writeAccountState('tours', { seen: here }).catch(() => null)
  return kept?.seen ?? null
}

/** Signed in, read the account's list, so the tour menu shows its tours as done. */
export function loadAccountTours(): Promise<void> {
  if (!onTheAccount()) return Promise.resolve()
  const read = toursWrite.then(async () => {
    await accountTours()
  })
  toursWrite = read
  return read
}

/**
 * Keep `ids` as finished: on the account signed in, in this browser otherwise and while the
 * account's list cannot be read.
 */
function markToursFinished(ids: string[]): void {
  if (!onTheAccount()) {
    markBrowserToursFinished(ids)
    return
  }
  toursWrite = toursWrite.then(async () => {
    // Nothing is sent on a list that could not be read: the state behind it is unknown. One that
    // another build wrote is there but unreadable here, so this browser keeps the tour instead.
    const seen = await accountTours()
    if (seen === UNREADABLE) {
      markBrowserToursFinished(ids)
      return
    }
    if (seen === null) return
    const added = ids.filter((id) => !seen.includes(id))
    if (added.length === 0) return
    // The Worker adds them to the list it holds, which may have more than this copy: a tour
    // finished on another device since this one read it stays.
    await writeAccountState('tours', { seen: added }).catch(() => {
      // Not kept: the tour shows as not done, and can be taken again.
    })
  })
}

export function isTourCompleted(tourId: string): boolean {
  const tours = loadCompletedTours()
  return tours[tourId] || false
}

/** The tour made for `page` (a route like 'accounts'), if it has one. */
export function pageTourFor(page: string): SpotlightTour | undefined {
  return SPOTLIGHT_TOURS.find((tour) => tour.page === page)
}

/**
 * Whether `page`'s header offers its tour: it has one, and it has not been taken, finished or
 * ended early, here or (signed in) on any device. Reactive. Signed in, nothing is offered until
 * the account's list has been read, so a tour taken elsewhere never flashes up first.
 */
export function pageTourOffered(page: string): boolean {
  const tour = pageTourFor(page)
  if (!tour) return false
  if (endedHere().has(endedKey(tour.id))) return false
  if (onTheAccount() && accountState() === null) return false
  return !isTourCompleted(tour.id)
}

export function getCompletedCount(): number {
  return Object.values(loadCompletedTours()).filter(Boolean).length
}

export function getTotalTourCount(): number {
  return SPOTLIGHT_TOURS.length
}

// ── Actions ──

export function startTour(tourId: string) {
  const tour = SPOTLIGHT_TOURS.find((t) => t.id === tourId)
  if (!tour) return

  setTourSteps(tour.steps)
  setActiveTourId(tourId)
  setSpotlightStep(0)
  setSpotlightActive(true)
  setTourModalRequest(null)
  setShowTourSelection(false)
}

export function startFullTour() {
  // Combine all tour steps into one mega-tour
  const allSteps: SpotlightStep[] = []
  for (const tour of SPOTLIGHT_TOURS) {
    allSteps.push(...tour.steps)
  }
  setTourSteps(allSteps)
  setActiveTourId('full')
  setSpotlightStep(0)
  setSpotlightActive(true)
  setTourModalRequest(null)
  setShowTourSelection(false)
}

/** What an active tour should do about a keystroke, or null to leave it alone. */
export type TourKeyAction = 'next' | 'prev' | 'end' | null

/**
 * The tour's keyboard contract, pure so the guard has a test.
 *
 * The overlay is `pointer-events: none`, so the page underneath stays live during a tour and
 * the user can be typing in a field or resting on a control that owns arrows. Without a guard
 * one ArrowRight both moved the caret and advanced the tour, and Enter both activated the
 * focused button and skipped a step.
 *
 * Escape is deliberately exempt: someone who wants out of a tour must be able to leave from
 * wherever they are, including mid-typing.
 */
export function tourKeyAction(
  key: string,
  opts: { modifier: boolean; editableFocus: boolean; activatableFocus?: boolean }
): TourKeyAction {
  if (key === 'Escape') return 'end'
  if (opts.modifier || opts.editableFocus) return null
  // Enter belongs to a focused button or link, and the handler preventDefaults whatever it
  // claims — so claiming Enter here stopped the tour's OWN "End Tour" and "Back" buttons from
  // activating and advanced the tour instead. Arrows are still ours: a button does not use them.
  if (key === 'Enter') return opts.activatableFocus === true ? null : 'next'
  if (key === 'ArrowRight') return 'next'
  if (key === 'ArrowLeft') return 'prev'
  return null
}

export interface StepProgress {
  current: number
  total: number
  hasPrev: boolean
  hasNext: boolean
}

/**
 * Compute an honest 1-based step counter and Back/Next availability once skipped step indices
 * are excluded. Ensures the counter advances sequentially without gaps when steps are auto-skipped.
 */
export function visibleStepProgress(
  stepIdx: number,
  totalSteps: number,
  skipped: ReadonlySet<number>
): StepProgress {
  let skippedBefore = 0
  let visibleCount = 0
  let hasPrev = false
  let hasNext = false
  for (let i = 0; i < totalSteps; i++) {
    if (skipped.has(i)) {
      if (i < stepIdx) skippedBefore++
      continue
    }
    visibleCount++
    if (i < stepIdx) hasPrev = true
    if (i > stepIdx) hasNext = true
  }
  const total = Math.max(1, visibleCount)
  const current = Math.min(total, Math.max(1, stepIdx - skippedBefore + 1))
  return { current, total, hasPrev, hasNext }
}

function isSkippedIndex(index: number, extraSkipped?: ReadonlySet<number>): boolean {
  return skippedSpotlightSteps().has(index) || (extraSkipped?.has(index) ?? false)
}

function findNextUnskipped(
  from: number,
  total: number,
  extraSkipped?: ReadonlySet<number>
): number {
  for (let i = from; i < total; i++) {
    if (!isSkippedIndex(i, extraSkipped)) return i
  }
  return -1
}

function findPrevUnskipped(from: number, extraSkipped?: ReadonlySet<number>): number {
  for (let i = from; i >= 0; i--) {
    if (!isSkippedIndex(i, extraSkipped)) return i
  }
  return -1
}

export function nextSpotlightStep(extraSkipped?: ReadonlySet<number>) {
  const steps = tourSteps()
  const current = spotlightStep()
  setSpotlightDirection('forward')
  const next = findNextUnskipped(current + 1, steps.length, extraSkipped)
  if (next !== -1) {
    setSpotlightStep(next)
  } else {
    endSpotlight()
  }
}

export function prevSpotlightStep(extraSkipped?: ReadonlySet<number>) {
  const current = spotlightStep()
  setSpotlightDirection('backward')
  const prev = findPrevUnskipped(current - 1, extraSkipped)
  if (prev !== -1) {
    setSpotlightStep(prev)
  }
}

/**
 * Mark the current step as skipped and continue smoothly in the current direction of travel.
 * Finishes the tour cleanly if no applicable steps remain.
 */
export function skipCurrentSpotlightStep(extraSkipped?: ReadonlySet<number>) {
  const steps = tourSteps()
  const current = spotlightStep()
  setSkippedSpotlightSteps((prev) => {
    if (prev.has(current)) return prev
    const next = new Set(prev)
    next.add(current)
    return next
  })

  if (spotlightDirection() === 'backward') {
    const prev = findPrevUnskipped(current - 1, extraSkipped)
    if (prev !== -1) {
      setSpotlightStep(prev)
      return
    }
    setSpotlightDirection('forward')
  }

  const next = findNextUnskipped(current + 1, steps.length, extraSkipped)
  if (next !== -1) {
    setSpotlightStep(next)
  } else {
    endSpotlight()
  }
}

export function endSpotlight() {
  const tourId = activeTourId()
  // The full tour finishes every individual tour.
  const ended = tourId === 'full' ? SPOTLIGHT_TOURS.map((tour) => tour.id) : tourId ? [tourId] : []
  if (ended.length > 0) {
    markToursFinished(ended)
    setEndedHere((set) => new Set([...set, ...ended.map(endedKey)]))
  }

  setSpotlightActive(false)
  setSpotlightStep(0)
  setSpotlightDirection('forward')
  setSkippedSpotlightSteps(new Set<number>())
  setTourStepsRaw([])
  setActiveTourId(null)
}

export function resetAllTours() {
  setEndedHere(new Set<string>())
  if (!onTheAccount()) {
    localStorage.removeItem(TOURS_KEY)
    bumpBrowserTours((n) => n + 1)
    return
  }
  toursWrite = toursWrite.then(async () => {
    // A list this build cannot read is not replaced: the tours shown are this browser's, so these
    // are the ones that start over.
    const state = await readAccountState()
    if (state?.tours === UNREADABLE) {
      localStorage.removeItem(TOURS_KEY)
      bumpBrowserTours((n) => n + 1)
      return
    }
    // A plain write only adds, so the reset says so. The empty list is stored, not deleted: an
    // account with no list takes this browser's again at the next load (accountTours).
    await writeAccountState('tours', { seen: [], reset: true }).catch(() => {
      // Not kept: the tours stay done, and Reset can be pressed again.
    })
  })
}
