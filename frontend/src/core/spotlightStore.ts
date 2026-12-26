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
import { PAGES } from './pages.messages'
import type { Accessor, Signal } from 'solid-js'
import type { MoneyGuideId } from '../components/tours/tourPathData'
import type { TourAnchor } from '../components/tourSteps.messages'
import type { PagesMessages } from './pages.messages'

export interface SpotlightStep {
  /** Whose words it says, in components/tourSteps.messages.ts. */
  anchor?: TourAnchor
  /** Words of its own, in place of those: what to press while the add button is drawn. */
  title?: string
  description?: string
  /** Shown instead of `description` when the highlighted target carries `data-tour-empty="true"`. */
  emptyDescription?: string
  targetSelector: string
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
  'skipWhenEmpty' | 'skipIfUnavailable' | 'writeOnly'
>

export interface SpotlightTour {
  id: string
  /** What the menu of tours calls it, in the language of the moment. */
  readonly label: string
  page: string
  steps: SpotlightStep[]
}

const TOURS_KEY = 'finance_spotlight_tours'

/** Build a step whose target is the `data-tour="<anchor>"` anchor on `page`, and says its words. */
function step(
  anchor: TourAnchor,
  page: string,
  placement: SpotlightStep['placement'] = 'bottom',
  options?: SpotlightStepOptions
): SpotlightStep {
  return {
    anchor,
    placement,
    requiredPage: page,
    targetSelector: `[data-tour="${anchor}"]`,
    ...options,
  }
}

/** Build a tour by the name of its page or pages. It starts on the page of its id, or on `page`. */
function tour(
  id: string,
  name: keyof PagesMessages,
  steps: SpotlightStep[],
  page = id
): SpotlightTour {
  return {
    id,
    get label() {
      return PAGES[name]
    },
    page,
    steps,
  }
}

// ── Tour definitions ─────────────────────────────────────────────────────────

export const SPOTLIGHT_TOURS: SpotlightTour[] = [
  tour('dashboard', 'dashboard', [
    step('dashboard-header', 'dashboard'),
    step('dashboard-period', 'dashboard'),
    step('dashboard-metrics', 'dashboard'),
    step('dashboard-charts', 'dashboard', 'top'),
  ]),
  // The page, Your next step, the seven circles and the prints: each anchor is there in every state.
  tour('progress', 'progress', [
    step('progress-header', 'progress'),
    step('progress-next-step', 'progress'),
    step('progress-circles', 'progress', 'top'),
    step('progress-prints', 'progress'),
  ]),
  tour('transactions', 'transactions', [
    step('transactions-header', 'transactions'),
    step('transactions-add', 'transactions', 'bottom', { writeOnly: true }),
    step('transactions-filters', 'transactions'),
    step('transactions-table', 'transactions', 'top'),
  ]),
  tour('accounts', 'accounts', [
    step('accounts-header', 'accounts'),
    step('accounts-summary', 'accounts'),
    step('accounts-list', 'accounts', 'top'),
    step('accounts-add', 'accounts', 'bottom', { writeOnly: true }),
  ]),
  tour('portfolio', 'portfolio', [
    step('portfolio-header', 'portfolio'),
    step('portfolio-holdings', 'portfolio', 'top'),
    step('portfolio-refresh', 'portfolio', 'bottom', { skipIfUnavailable: true }),
  ]),
  tour('budgets', 'budgets', [
    step('budgets-header', 'budgets'),
    step('budgets-month', 'budgets'),
    step('budgets-summary', 'budgets', 'bottom', { skipIfUnavailable: true }),
    step('budgets-allocations', 'budgets', 'top'),
  ]),
  tour('goals', 'goals', [
    step('goals-header', 'goals'),
    step('goals-add', 'goals', 'bottom', { writeOnly: true }),
    step('goals-list', 'goals', 'top'),
  ]),
  tour('loans', 'loans', [
    step('loans-header', 'loans'),
    step('loans-add', 'loans', 'bottom', { writeOnly: true }),
    step('loans-list', 'loans', 'top'),
    step('loans-what-if', 'loans', 'top', { skipWhenEmpty: true }),
  ]),
  tour('bills', 'bills', [
    step('bills-header', 'bills'),
    step('bills-add', 'bills', 'bottom', { writeOnly: true }),
    step('bills-tabs', 'bills'),
  ]),
  tour('categories', 'categories', [
    step('categories-header', 'categories'),
    step('categories-add', 'categories', 'bottom', { writeOnly: true }),
    step('categories-list', 'categories', 'top'),
  ]),
  tour('import', 'importData', [
    step('import-header', 'import', 'bottom', { writeOnly: true }),
    step('import-methods', 'import', 'bottom', { writeOnly: true }),
  ]),
  tour('counterparties', 'counterparties', [
    step('counterparties-header', 'counterparties'),
    step('counterparties-content', 'counterparties', 'top'),
  ]),
  tour('analytics', 'analytics', [
    step('analytics-header', 'analytics'),
    step('analytics-trends', 'analytics', 'top'),
    step('analytics-heatmap', 'analytics', 'top', { skipIfUnavailable: true }),
    step('analytics-sankey', 'analytics', 'top', { skipIfUnavailable: true }),
  ]),
  tour('retirement', 'retirement', [
    step('retirement-header', 'retirement'),
    step('retirement-add', 'retirement', 'bottom', { writeOnly: true }),
    step('retirement-planner', 'retirement', 'top'),
    step('retirement-goals', 'retirement', 'top'),
  ]),
  // One step for each calculator's page.
  tour(
    'calculators',
    'calculators',
    [
      step('calc-compound', 'compound'),
      step('calc-emergency', 'emergency'),
      step('calc-rentbuy', 'rentBuy'),
      step('calc-grossnet', 'grossNet'),
      step('calc-car', 'carCosts'),
      step('calc-housing', 'housing'),
    ],
    'compound'
  ),
  tour('settings', 'settings', [
    step('settings-header', 'settings'),
    step('settings-tabs', 'settings'),
    step('settings-currency', 'settings'),
    step('settings-theme', 'settings'),
    step('settings-storage', 'settings'),
  ]),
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
  // claims — so claiming Enter here stopped the tour's OWN "End tour" and "Back" buttons from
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
