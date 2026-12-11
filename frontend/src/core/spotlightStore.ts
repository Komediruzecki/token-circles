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
import { REDESIGN_CAN_OPEN } from './redesignGate'
import type { Accessor, Signal } from 'solid-js'

export interface SpotlightStep {
  title: string
  targetSelector: string
  description: string
  placement?: 'top' | 'bottom' | 'left' | 'right'
  requiredPage?: string
}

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
  placement: SpotlightStep['placement'] = 'bottom'
): SpotlightStep {
  return {
    title,
    description,
    placement,
    requiredPage: page,
    targetSelector: `[data-tour="${key}"]`,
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
        'Your financial command center — income, expenses, and net balance at a glance.'
      ),
      step(
        'dashboard-period',
        'dashboard',
        'Time period',
        'Switch timeframe with the period pills (1M/3M/6M/1Y/ALL) and arrows. Charts update instantly.'
      ),
      step(
        'dashboard-metrics',
        'dashboard',
        'Summary metrics',
        'Net worth, income, expenses, and the month-over-month change in the metric cards.'
      ),
      step(
        'dashboard-charts',
        'dashboard',
        'Charts',
        'Your net worth over time and 12 months of income against expenses, kept under Show more. Hover for details.',
        'top'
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
        'Your seven circles, your record and your badges, all worked out from your own entries.'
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
        'From Clear picture to More than enough, each row shows your own figure. Open a circle to see what it checks.',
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
        'Open the quick-add form here — or press Ctrl+Shift+T from anywhere.'
      ),
      step(
        'transactions-filters',
        'transactions',
        'Smart filters',
        'Filter by category, tags, type, and date range, or search descriptions, beneficiaries, and payors.'
      ),
      step(
        'transactions-table',
        'transactions',
        'Transaction table',
        'FROM → TO flow, sortable columns, inline category badges and tags. Tick the checkboxes to reveal bulk actions.',
        'top'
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
        "Total balance across all accounts, plus this month's income and expenses."
      ),
      step(
        'accounts-list',
        'accounts',
        'Your accounts',
        'Each card shows the type, current balance, and recent activity. This is where accounts appear once you add them.',
        'top'
      ),
      step(
        'accounts-add',
        'accounts',
        'Add an account',
        'Create giro, savings, investment, or cash accounts with a starting balance and date.'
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
        'top'
      ),
      step(
        'portfolio-refresh',
        'portfolio',
        'Refresh prices',
        'Pull the latest prices from Yahoo Finance; gain/loss recalculates live.'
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
        'Zero-based budgeting — plan monthly category budgets and track budgeted vs actual spending.'
      ),
      step(
        'budgets-month',
        'budgets',
        'Month',
        "Move between months; use Duplicate Last to copy the previous month's budgets."
      ),
      step(
        'budgets-summary',
        'budgets',
        'Summary',
        'Income, allocated, spent, and remaining across all categories.'
      ),
      step(
        'budgets-allocations',
        'budgets',
        'Category allocations',
        'Per-category progress bars — green on track, amber warning, red over budget.',
        'top'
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
        'Create a savings goal with a target amount, an optional deadline, and a starting balance.'
      ),
      step(
        'goals-list',
        'goals',
        'Your goals',
        'Each card shows the name, target, progress bar, and deadline. This is where goals appear once you add them.',
        'top'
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
        'Enter the amount borrowed, the rate, the term in months and when the first payment is due.'
      ),
      step(
        'loans-list',
        'loans',
        'Your loans',
        'Each card shows how much is repaid, what is still owed and when the loan is done. Open one for a chart of its payments with today marked on it; its three-dot menu adds an extra payment or lists every payment.',
        'top'
      ),
      step(
        'loans-what-if',
        'loans',
        'What if',
        'Try a bit more each month or a one-off payment, and see how much sooner the loan is done and how much interest that saves.',
        'top'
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
        'Create a recurring bill or subscription with an amount, frequency, due date, and category.'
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
        'Create a category with a name, color, icon, and type (income or expense).'
      ),
      step(
        'categories-list',
        'categories',
        'Your categories',
        'Each entry shows the color, icon, name, type, and tax status. This is where categories appear once you add them.',
        'top'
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
        'Bring in transactions from Google Sheets, a CSV/XLSX file, or pasted CSV.'
      ),
      step(
        'import-methods',
        'import',
        'Import methods',
        'Pick a source — a Google Sheets URL, a file upload, or pasted CSV — then map columns and preview before importing.'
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
        'See who owes who — aggregated from the beneficiary and payor fields across your transactions.'
      ),
      step(
        'counterparties-content',
        'counterparties',
        'Balances & table',
        'We Owe, Owed to Us, and Net Position, with a sortable per-counterparty table below. Populates as you record beneficiaries and payors.',
        'top'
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
        'Deep-dive your spending with charts, a calendar heatmap, and a flow diagram.'
      ),
      step(
        'analytics-trends',
        'analytics',
        'Category trends',
        'Income and expense trends by category over time. Switch between income and expense views.',
        'top'
      ),
      step(
        'analytics-heatmap',
        'analytics',
        'Spending heatmap',
        'Daily spending intensity on a calendar — darker cells mean higher spending.',
        'top'
      ),
      step(
        'analytics-sankey',
        'analytics',
        'Budget flow diagram',
        'A Sankey diagram of how money flows from income into categories. Set budgets to populate it.',
        'top'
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
        'Set your current age, target age, monthly contribution, and expected return.'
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
        'Each card shows the target, current savings, and progress. This is where goals appear once you add them.',
        'top'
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
        'Model investment growth — adjust principal, monthly contribution, rate, and years.'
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
        'Preferences, theme, currency, storage mode, exports, API access, and billing.'
      ),
      step(
        'settings-tabs',
        'settings',
        'Settings tabs',
        'General is shown here; Exports holds CSV and PDF reports; API access mints tokens for Claude and other MCP clients; API access and Billing appear when you run against a backend.'
      ),
      step(
        'settings-currency',
        'settings',
        'Currency',
        'Set the display currency used throughout the app.'
      ),
      step('settings-theme', 'settings', 'Theme', 'Toggle between light and dark mode.'),
      step(
        'settings-storage',
        'settings',
        'Storage mode',
        'Switch between self-hosted (SQLite) and serverless (browser) storage.'
      ),
    ],
  },
]

// ── State ──

export const [spotlightActive, setSpotlightActive] = createSignal(false)
export const [spotlightStep, setSpotlightStep] = createSignal(0)
/** A step as the page on screen needs it: where it points and what it says. */
export type Restep = (step: SpotlightStep) => SpotlightStep

/*
 * Where the page differs from the one the steps were written for, a component that draws the
 * difference says how each step reads. The add button at the bottom right (components/OrbitAdd,
 * behind the redesign gate) provides one while it is drawn: no page header has an add button then,
 * so the steps that pointed at one point at the button. Nothing provides one with the gate closed,
 * and the steps read as written. Made with a pure call: a production build with the gate closed
 * drops it, and its tours read their steps straight from the signal.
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
export const [tourSteps, setTourSteps] = REDESIGN_CAN_OPEN
  ? resteppedSteps()
  : createSignal<SpotlightStep[]>([])

/** Have tours read their steps through `read`. Returns what takes it back; a newer one stays. */
export function provideRestep(read: Restep): () => void {
  restepState[1](() => read)
  return () => {
    if (restepState[0]() === read) restepState[1](null)
  }
}
export const [activeTourId, setActiveTourId] = createSignal<string | null>(null)
export const [showTourSelection, setShowTourSelection] = createSignal(false)

// ── Persistence ──

/** Signed in: the account keeps the list. Local-first, or nobody: this browser does. */
const onTheAccount = (): boolean => isServerAccount(accountStateOwner())

/**
 * This browser's list: local-first's, the one an account takes when it has none yet, and the one
 * an account uses while its own cannot be read.
 */
function loadBrowserTours(): Record<string, boolean> {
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

export function nextSpotlightStep() {
  const steps = tourSteps()
  const current = spotlightStep()
  if (current < steps.length - 1) {
    setSpotlightStep(current + 1)
  } else {
    endSpotlight()
  }
}

export function prevSpotlightStep() {
  const current = spotlightStep()
  if (current > 0) {
    setSpotlightStep(current - 1)
  }
}

export function endSpotlight() {
  const tourId = activeTourId()
  // The full tour finishes every individual tour.
  if (tourId === 'full') markToursFinished(SPOTLIGHT_TOURS.map((tour) => tour.id))
  else if (tourId) markToursFinished([tourId])

  setSpotlightActive(false)
  setSpotlightStep(0)
  setTourSteps([])
  setActiveTourId(null)
}

export function resetAllTours() {
  if (!onTheAccount()) {
    localStorage.removeItem(TOURS_KEY)
    return
  }
  toursWrite = toursWrite.then(async () => {
    // A list this build cannot read is not replaced: the tours shown are this browser's, so these
    // are the ones that start over.
    const state = await readAccountState()
    if (state?.tours === UNREADABLE) {
      localStorage.removeItem(TOURS_KEY)
      return
    }
    // A plain write only adds, so the reset says so. The empty list is stored, not deleted: an
    // account with no list takes this browser's again at the next load (accountTours).
    await writeAccountState('tours', { seen: [], reset: true }).catch(() => {
      // Not kept: the tours stay done, and Reset can be pressed again.
    })
  })
}
