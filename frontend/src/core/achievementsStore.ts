/**
 * Runs the evaluator for the current profile and keeps the unlock records in sync with the
 * profile's settings. Refresh happens on profile change and, debounced, after any mutating
 * request (apiFetch dispatches DATA_CHANGED_EVENT for both client surfaces — see
 * core/dataChangedEvent.ts). Nothing here is server-side.
 *
 * Badges are per profile: they are earned from the active profile's own rows and stored where
 * only that profile reads them. They used to be judged on the household view, so ticking another
 * profile into it in Settings earned the active profile that profile's badges, permanently.
 */
import { batch, createEffect, createRoot, createSignal, on, untrack } from 'solid-js'
import { localToday } from '../utils/period'
import {
  diffUnlocks,
  parseDismissed,
  parseRecords,
  serializeRecords,
  SETTINGS_KEY,
} from './achievements/records'
import { api, errorStatus } from './api'
import { plainMessage } from './apiError'
import { activeProfileId } from './apiProfileScope'
import { followOpenProfile, getProfileVersion, setPage } from './appStore'
import { BADGE_NEWS } from './badgeNews.messages'
import { entityVersion } from './dataVersions'
import { onboardingOpen } from './onboardingStore'
import { shelfOf } from './prints/windows'
import { activeIsReadOnly, activeIsTotalsOnly } from './profileAccess'
import { openPrints } from './progressRoute'
import { getStorageMode } from './storage/storageFactory'
import { addToast, hasToastOnChannel, removeToastsByChannel, waitsForSheet } from './toastStore'
import type { PaidBy } from '../features/billLinks'
import type { Account, Bill, TransactionEssential } from '../types/models'
import type * as BadgeRules from './achievements/badgeRules'
import type { AchievementId } from './achievements/definitions'
import type { EvaluateInput, Evaluation } from './achievements/evaluate'
import type { UnlockRecord } from './achievements/records'

/**
 * Re-exported so existing importers keep their import path. The constant itself lives in a leaf
 * module because `apiFetch` dispatches it and this store imports the API client — importing it
 * from here would close a cycle.
 */
export { DATA_CHANGED_EVENT } from './dataChangedEvent'

const OUR_HOSTS = /(^|\.)tokencircles\.com$/i

/** Server mode against an API origin that is not ours: the user runs the stack. */
export function isSelfHosted(): boolean {
  if (getStorageMode() !== 'self-hosted') return false
  const base = (import.meta.env.VITE_API_URL as string | undefined) ?? ''
  try {
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.href
    return !OUR_HOSTS.test(new URL(base || '/', origin).hostname)
  } catch {
    return false
  }
}

/**
 * Everything the last evaluation ran on. The Progress page builds its advice and its year in
 * review from this instead of fetching the same five arrays a second time, and Getting started
 * reads its facts from it (core/orientation.ts). Transactions and bills are the whole rows: the
 * subscription count reads their text. The accounts are read beside them for Getting started's
 * cushion step; the badges do not use them.
 */
export interface AchievementsSnapshot {
  /** The profile the rows are of: every list is filtered to it (`ownRows`). */
  profileId: number
  /**
   * What the badges, the circles and Getting started read of each entry, its words included for
   * the subscription scan and the search (GET /api/transactions/essentials).
   */
  transactions: TransactionEssential[]
  budgets: EvaluateInput['budgets']
  goals: EvaluateInput['goals']
  importLogs: EvaluateInput['importLogs']
  /** With their ids and names, which the circles' debt check names. */
  loans: SnapshotLoan[]
  /** Whole rows: which are excluded from totals decides what the sums of money count. */
  categories: Array<{ id: number; name: string; exclude_from_totals?: unknown }>
  bills: Bill[]
  /**
   * The charges that pay a bill or a loan, each with what it pays: the scan reads a find with one as
   * tracked, and so does Getting started's count. Empty, or left out, when they could not be read.
   */
  billLinks?: ReadonlyMap<number, PaidBy>
  /** Null when they could not be read: the badges are worked out all the same. */
  accounts: Account[] | null
  evaluation: Evaluation
  /** YYYY-MM-DD the evaluation used, so the page and the badges agree on "today". */
  today: string
}

/** A loan as the badges read it, with the id and the name the circles' debt check names it by. */
export type SnapshotLoan = EvaluateInput['loans'][number] & { id: number; name: string }

const state = createRoot(() => {
  const [unlocks, setUnlocks] = createSignal<UnlockRecord[]>([])
  const [streak, setStreak] = createSignal(0)
  const [snapshot, setSnapshot] = createSignal<AchievementsSnapshot | null>(null)
  const [failure, setFailure] = createSignal<{ profileId: number; said: string } | null>(null)
  const [dismissedAdvice, setDismissedAdvice] = createSignal<string[]>([])
  return {
    unlocks,
    setUnlocks,
    streak,
    setStreak,
    snapshot,
    setSnapshot,
    failure,
    setFailure,
    dismissedAdvice,
    setDismissedAdvice,
  }
})

/**
 * Whether what was last worked out is the open profile's. After a switch it is the last one's until
 * the new one's evaluation is in, and for good when that fails: nobody's here, so whoever shows the
 * badges waits, as on a first visit.
 */
function isOpenProfiles(): boolean {
  followOpenProfile()
  return state.snapshot()?.profileId === activeProfileId()
}

const NO_UNLOCKS: UnlockRecord[] = []
const NO_ADVICE: string[] = []

/** The open profile's badges, streak, evaluation and waved-off advice: none until worked out. */
export const unlocks = (): UnlockRecord[] => (isOpenProfiles() ? state.unlocks() : NO_UNLOCKS)
export const streak = (): number => (isOpenProfiles() ? state.streak() : 0)
export const snapshot = (): AchievementsSnapshot | null =>
  isOpenProfiles() ? state.snapshot() : null
export const dismissedAdvice = (): string[] =>
  isOpenProfiles() ? state.dismissedAdvice() : NO_ADVICE

/**
 * Why nothing is worked out for the active profile, or null: every evaluation so far failed. One
 * that comes through clears it. A failure after that keeps what is on screen.
 */
export function evaluationFailure(): string | null {
  void getProfileVersion()
  const failed = state.failure()
  if (failed === null || failed.profileId !== activeProfileId()) return null
  return state.snapshot()?.profileId === failed.profileId ? null : failed.said
}

/**
 * Whether the open profile's streak and badges were worked out: `waiting` until its first
 * evaluation lands, `failed` when every one so far failed. A profile shared as totals only has none
 * to work out.
 */
export function badgesRead(): 'waiting' | 'failed' | 'ready' {
  if (isOpenProfiles() || activeIsTotalsOnly()) return 'ready'
  return evaluationFailure() === null ? 'waiting' : 'failed'
}

/**
 * Where a profile's badge record is stored.
 *
 * The Worker's settings table is keyed by (key, profile_id), so there the plain key is already per
 * profile. The browser store keeps one row per key for the whole device, so local-first mode puts
 * the profile in the key — the convention the retirement settings set
 * (storage/handlers/calculators.ts).
 */
export function recordKey(profileId: number): string {
  return getStorageMode() === 'serverless' ? `${SETTINGS_KEY}:${profileId}` : SETTINGS_KEY
}

/**
 * The profile whose badges `state` holds, once an evaluation has finished. Until the evaluation a
 * profile switch schedules has run, the unlocks on screen are still the previous profile's.
 */
let loadedFor: number | null = null

/**
 * Save the advice cards beside the unlocks. Skipped while the unlocks held are another profile's:
 * written now, they would be filed as the active profile's badges (in cloud mode the write goes to
 * whichever profile is active when it is sent).
 */
async function saveAdvice(dismissed: string[]): Promise<void> {
  if (activeIsReadOnly()) return
  const profileId = activeProfileId()
  if (loadedFor !== profileId) return
  await api.updateSettings({
    [recordKey(profileId)]: serializeRecords(state.unlocks(), dismissed),
  })
}

/** Wave a card away for good. Persisted next to the unlocks, so it survives a reload. */
export async function dismissAdvice(id: string): Promise<void> {
  if (activeIsReadOnly()) return
  if (state.dismissedAdvice().includes(id)) return
  const next = [...state.dismissedAdvice(), id]
  state.setDismissedAdvice(next)
  await saveAdvice(next)
}

/** Bring every dismissed card back. */
export async function restoreAdvice(): Promise<void> {
  if (activeIsReadOnly()) return
  if (state.dismissedAdvice().length === 0) return
  state.setDismissedAdvice([])
  await saveAdvice([])
}

/**
 * Keep the rows that belong to the active profile.
 *
 * The list reads cover the household view: the endpoints take the household scope, and in
 * local-first mode the handlers read the household from storage whatever a request asks for. So
 * the filter goes here, where it holds in both modes. The schemas require `profile_id` on every
 * row this is used on; a row that names no profile cannot belong to another one, so it is kept.
 */
function ownRows<T extends object>(rows: T[], profileId: number): T[] {
  return rows.filter((row) => {
    const owner = (row as { profile_id?: number | null }).profile_id
    return owner === null || owner === undefined || owner === profileId
  })
}

/** The evaluation running, and the one more asked for while it runs, if any. */
interface Running {
  profileId: number
  run: Promise<UnlockRecord[]>
  again: Promise<UnlockRecord[]> | null
}

let inFlight: Running | null = null

/** What an evaluation reads, by the counters that move when one of them is written. */
const READS = [
  'transactions',
  'accounts',
  'loans',
  'bills',
  'categories',
  'budgets',
  'savings-goals',
  'import-logs',
] as const

/** Where those counters stand (core/dataVersions.ts). Read in an effect, it follows them. */
const readsNow = (): string => READS.map((tag) => entityVersion(tag)).join(' ')

/** Where they stood when the last evaluation began: null before the first. */
let evaluatedOn: string | null = null

const SOON_MS = 1200
let soon: ReturnType<typeof setTimeout> | undefined

/** Evaluate a moment from now, once for however many writes ask in the meantime. */
export function evaluateSoon(): void {
  clearTimeout(soon)
  soon = setTimeout(() => {
    refreshAchievements().catch(() => undefined)
  }, SOON_MS)
}

/** Drop the evaluation `evaluateSoon` has waiting. */
export function forgetSoon(): void {
  clearTimeout(soon)
}

/**
 * Evaluate again once what the last evaluation read has changed: called in an effect while a page
 * that shows the answer is on screen. This tab's own writes ask by themselves (AchievementsHost).
 * Another tab's, and what a return to the app or to a connection reads anew, only move the
 * counters: the entries added on the phone showed on the Dashboard, while the savings rate and
 * the next step beside them stayed as they were before.
 */
export function followReads(): void {
  const now = readsNow()
  if (evaluatedOn !== null && now !== evaluatedOn) evaluateSoon()
}

/**
 * Evaluate, persist what is new, toast. A call after a profile switch starts its own run, so the
 * new profile is not handed the old one's.
 *
 * A call for the profile whose run is going gets one more run, started when that one ends. The
 * running one may have read its lists before the write that asked (a second account added while
 * it reads), so its answer can be out of date. Every call made while it runs shares that one
 * further run; a call made during the further run asks for one more after it, and nothing else
 * starts another. If the profile has changed by the time the running one ends, the further run is
 * dropped and answers no badges: the switch's own refresh evaluates the new profile.
 */
function clearState(): void {
  state.setStreak(0)
  state.setUnlocks([])
  state.setSnapshot(null)
  state.setFailure(null)
  state.setDismissedAdvice([])
  loadedFor = null
}

export function refreshAchievements(): Promise<UnlockRecord[]> {
  if (activeIsTotalsOnly()) {
    clearState()
    return Promise.resolve([])
  }
  const profileId = activeProfileId()
  const running = inFlight
  if (running?.profileId === profileId) {
    running.again ??= running.run.then(
      () => evaluateAgain(profileId),
      () => evaluateAgain(profileId)
    )
    return running.again
  }
  evaluatedOn = untrack(readsNow)
  const entry: Running = { profileId, run: run(profileId), again: null }
  entry.run = entry.run
    .catch((e: unknown) => {
      if (activeProfileId() === profileId) {
        state.setFailure({ profileId, said: plainMessage(e, "Couldn't load your numbers.") })
      }
      throw e
    })
    .finally(() => {
      if (inFlight === entry) inFlight = null
    })
  inFlight = entry
  return entry.run
}

/** The further run `refreshAchievements` promised, unless another profile is active by now. */
function evaluateAgain(profileId: number): Promise<UnlockRecord[]> {
  return activeProfileId() === profileId ? refreshAchievements() : Promise.resolve([])
}

/**
 * The loans, with the rate periods and prepayments the amortisation needs. The list route does
 * not carry either in server mode, so each loan is fetched once; a profile with no loans makes
 * no extra request at all, and one with a mortgage makes one.
 *
 * A loan deleted between the list and its own read (in another tab, say) answers 404. It is
 * simply not counted, and the 404 is not logged as an error: nothing went wrong. Any other failure
 * fails the evaluation, as a failed list does: without its loans a household owes nothing, and the
 * circles would call the debts it has settled.
 */
async function loadLoans(profileId: number): Promise<SnapshotLoan[]> {
  const list = ownRows(await api.getLoans(), profileId)
  if (list.length === 0) return []
  const details = await Promise.all(
    list.map((l) =>
      api.getLoan(l.id, { expectedStatuses: [404] }).catch((e: unknown) => {
        if (errorStatus(e) === 404) return null
        throw e
      })
    )
  )
  return details
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .map((d) => ({
      id: d.id,
      name: d.name,
      principal: d.principal,
      interest_rate: d.interest_rate,
      start_date: d.start_date,
      term_months: d.term_months,
      rate_periods: d.rate_periods ?? [],
      prepayments: d.prepayments ?? [],
    }))
}

/**
 * The charges that pay a bill or a loan (features/billLinksLoad.ts), loaded on demand: this store is in the
 * entry chunk, which the bill rules behind them are kept out of. A failed load is none: the count
 * goes on. The chunk is in the offline shell (shellChunks.ts), as the first screen loads it.
 */
function loadBillLinks(): Promise<Map<number, PaidBy>> {
  return import('../features/billLinksLoad')
    .then((links) => links.loadBillLinks())
    .catch(() => new Map<number, PaidBy>())
}

/** The badges' names, once the first evaluation has loaded them (badgeRules). */
let badgeName: ((id: AchievementId) => string) | null = null

/**
 * The badge rules, the evaluator and the badges' names, in a chunk of their own, asked for beside
 * the evaluation's reads. They run a moment after the first screen (AchievementsHost's debounce),
 * never for it, and with the loan schedule maths the evaluator brings they were the biggest part of
 * the entry chunk the first screen does not use. The chunk is in the offline shell (shellChunks.ts),
 * so badges still evaluate offline.
 */
async function badgeRules(): Promise<typeof BadgeRules> {
  const rules = await import('./achievements/badgeRules')
  badgeName = (id) => rules.achievementById(id).name
  return rules
}

async function run(profileId: number): Promise<UnlockRecord[]> {
  if (activeIsTotalsOnly()) {
    clearState()
    return []
  }
  const key = recordKey(profileId)
  const rules = badgeRules()
  // Offline on a first visit, with no service worker to hand the chunk over, the reads fail first
  // and this run stops before it awaits the rules. Their failure is handled all the same: the app
  // takes an unhandled rejection of an import for a page that could not load, and covers itself.
  rules.catch(() => undefined)
  const [settings, ...lists] = await Promise.all([
    api.getSettings(),
    // What the badges and the rest read of each entry, not every field of it (7.7 MB at 10,000).
    api.getTransactionEssentials(),
    api.getBudgets(),
    api.getGoals(),
    api.getImportLogs(),
    api.getCategories(),
    api.getBills(),
    loadLoans(profileId),
    api.getAccounts().catch(() => null),
    loadBillLinks(),
  ])
  const transactions = ownRows(lists[0], profileId)
  const budgets = ownRows(lists[1], profileId)
  const goals = ownRows(lists[2], profileId)
  const importLogs = ownRows(lists[3], profileId)
  const categories = ownRows(lists[4], profileId)
  const bills = ownRows(lists[5], profileId)
  const loans = lists[6]
  const accounts = lists[7] === null ? null : ownRows(lists[7], profileId)
  const billLinks = lists[8]

  // The profile changed while the lists loaded. What came back is the old profile's, and so would
  // the write be: in cloud mode it would land in the new profile's settings, because X-Profile-Id
  // is read when a request is made. The refresh the switch schedules evaluates the new profile.
  if (activeProfileId() !== profileId) return []
  if (activeIsTotalsOnly()) {
    clearState()
    return []
  }

  // A record saved before badges were per profile sits under the plain key in local-first mode.
  // The first profile to evaluate adopts it and the old key is emptied: left in place, it would be
  // handed to every other profile too, which is the behaviour being fixed.
  const adopting =
    key !== SETTINGS_KEY && settings[key] === undefined && Boolean(settings[SETTINGS_KEY])
  const raw = adopting ? settings[SETTINGS_KEY] : settings[key]
  const stored = parseRecords(raw)
  const dismissed = parseDismissed(raw)
  const now = new Date()
  const today = localToday(now)
  const { evaluateAchievements } = await rules
  if (activeProfileId() !== profileId) return []
  const evaluation = evaluateAchievements({
    transactions,
    budgets,
    goals,
    importLogs,
    loans,
    categories,
    selfHosted: isSelfHosted(),
    today,
  })
  const { newly, merged } = diffUnlocks(stored, evaluation.earned, now.toISOString())
  // One update: whoever waits for the snapshot finds the badges it earned beside it.
  batch(() => {
    state.setStreak(evaluation.streak)
    state.setDismissedAdvice(dismissed)
    state.setSnapshot({
      profileId,
      transactions,
      budgets,
      goals,
      importLogs,
      loans,
      categories,
      bills,
      billLinks,
      accounts,
      evaluation,
      today,
    })
    state.setUnlocks(merged)
    state.setFailure(null)
  })
  loadedFor = profileId
  // On a shared profile the person cannot write settings, so never persist or announce unlocks.
  if (activeIsReadOnly()) return []
  if (newly.length === 0 && !adopting) return []
  await api.updateSettings({
    [key]: serializeRecords(merged, dismissed),
    ...(adopting ? { [SETTINGS_KEY]: '' } : {}),
  })
  // Saved for the profile that earned them either way; not announced on one that did not.
  if (newly.length > 0 && activeProfileId() === profileId) {
    announce(profileId, newly, stored.length === 0)
  }
  return newly
}

/**
 * Badges earned while the setup wizard is open, announced when it closes. Setup's own writes earn
 * them (a first account, a first import), and their toasts stacked over the wizard's header, Back
 * and Close; their "See badges" changed the page behind it.
 */
let held: { profileId: number; newly: UnlockRecord[]; firstRun: boolean }[] = []

/**
 * The announcement last made, while its toast may still be on screen. Setup opening over it takes
 * it back and holds it with the rest: the demo's "26 badges and 2 prints from your history so far."
 * sat beside the wizard at 1280 (3 Nov test run).
 */
let shown: { profileId: number; newly: UnlockRecord[]; firstRun: boolean } | null = null

const CHANNEL = 'achievements'

createRoot(() => {
  createEffect(
    on(onboardingOpen, (open) => {
      if (open) {
        if (shown && hasToastOnChannel(CHANNEL)) {
          removeToastsByChannel(CHANNEL)
          held.push(shown)
        }
        shown = null
        return
      }
      if (held.length === 0) return
      // Only the profile still in use hears about its badges, as when they are announced at once.
      const waiting = held.filter((batch) => batch.profileId === activeProfileId())
      held = []
      if (waiting.length === 0) return
      const newly = waiting.flatMap((batch) => batch.newly)
      const firstRun = waiting.some((batch) => batch.firstRun)
      shown = { profileId: activeProfileId(), newly, firstRun }
      announceNow(shown, waiting.length > 1)
    })
  )
})

function announce(profileId: number, newly: UnlockRecord[], firstRun: boolean): void {
  if (onboardingOpen()) {
    held.push({ profileId, newly, firstRun })
    return
  }
  // The one before still waits for a sheet to be shut: said together, as one channel shows one.
  const before =
    shown?.profileId === profileId && waitsForSheet(CHANNEL)
      ? shown
      : { newly: [], firstRun: false }
  shown = {
    profileId,
    newly: [...before.newly, ...newly],
    firstRun: before.firstRun || firstRun,
  }
  announceNow(shown, before.newly.length > 0)
}

/**
 * The badges a print comes with: a run of tracked months reaching 12, 24, 36, 60 or 120 completes
 * its first, second, third, fifth or tenth print that month (core/prints/windows.ts).
 */
const PRINT_BADGES = new Set<string>([
  'a-year',
  'two-years',
  'three-years',
  'five-years',
  'ten-years',
])

/** `together`: earned at several moments behind a sheet or setup, and said in one message. */
function announceNow(
  { profileId, newly, firstRun }: { profileId: number; newly: UnlockRecord[]; firstRun: boolean },
  together: boolean
): void {
  const toast = (text: string, label: string, onClick: () => void) => {
    addToast(text, 'success', {
      channel: CHANNEL,
      durationMs: 9000,
      action: { label, onClick },
      // News: it waits for an open sheet, and is not said on another profile.
      waits: () => activeProfileId() === profileId,
    })
  }
  const toBadges = () => {
    setPage('progress')
  }
  if (firstRun && newly.length > 1) {
    const prints = shelfOf(state.snapshot()?.evaluation.trackedMonths ?? []).prints.length
    if (prints === 0) {
      toast(`${newly.length} badges earned from your history so far.`, 'See badges', toBadges)
    } else if (prints === 1) {
      toast(
        `${newly.length} badges and your first print from your history so far.`,
        'See my print',
        openPrints
      )
    } else {
      toast(
        `${newly.length} badges and ${prints} prints from your history so far.`,
        'See my prints',
        openPrints
      )
    }
    return
  }
  if (together) {
    const n = newly.length
    if (newly.some((rec) => rec.id === 'a-year')) {
      toast(BADGE_NEWS.severalFirstPrint(n), 'See my print', openPrints)
    } else if (newly.some((rec) => PRINT_BADGES.has(rec.id))) {
      toast(BADGE_NEWS.severalNewPrint(n), 'See my print', openPrints)
    } else {
      toast(BADGE_NEWS.several(n), 'See badges', toBadges)
    }
    return
  }
  // Each toast replaces the one before it on the channel, so a print's badge goes last: its toast
  // is the one with somewhere to go. A year and A perfect year are often earned the same month.
  const printsLast = [
    ...newly.filter((rec) => !PRINT_BADGES.has(rec.id)),
    ...newly.filter((rec) => PRINT_BADGES.has(rec.id)),
  ]
  for (const rec of printsLast) {
    const name = badgeName?.(rec.id) ?? 'a new badge'
    if (rec.id === 'a-year') {
      toast(`Badge unlocked: ${name}. Your first print is on Progress.`, 'See my print', openPrints)
    } else if (PRINT_BADGES.has(rec.id)) {
      toast(`Badge unlocked: ${name}. A new print is on Progress.`, 'See my print', openPrints)
    } else {
      toast(`Badge unlocked: ${name}.`, 'See badges', toBadges)
    }
  }
}
