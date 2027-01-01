/**
 * Settings, its state: every signal, form and action the tabs share: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount } from 'solid-js'
import { formatMoment } from '../../../../shared/dateFormat'
import { apiPut, getLocalCurrency, toast } from '../../core/api.js'
import { ApiError, apiErrorFrom, plainMessage } from '../../core/apiError'
import { apiFetch } from '../../core/apiFetch'
import {
  activeProfileId,
  forgetProfile,
  householdProfileIds,
  openProfile,
  setProfileSelection,
  storedProfileSelection,
} from '../../core/apiProfileScope'
import {
  bumpProfileVersion,
  getProfileVersion,
  setCurrentProfile,
  setProfiles,
  useAppState,
} from '../../core/appStore'
import { confirmBillingActivation, hasManageableSubscription } from '../../core/billingActivation'
import { setCurrentPlan } from '../../core/billingStore'
import { showConfirm } from '../../core/confirmStore'
import { deliverWrite, entityVersion } from '../../core/dataVersions'
import { isExampleProfileName } from '../../core/demoMode'
import { entryQueueWrites } from '../../core/entryQueue'
import { eraseEverything } from '../../core/eraseEverything'
import { takeHashParam } from '../../core/hashRoute'
import { askAfterOwnEntry } from '../../core/keptInBrowser'
import { backupDateIn, forgetLastBackup, recordBackup } from '../../core/lastBackup'
import { isTotalsOnlyRefusal } from '../../core/loadFailure'
import { onboardingOpen } from '../../core/onboardingStore'
import { takePaidReturn } from '../../core/paidReturn'
import { keepPeriodForReturn } from '../../core/periodStore'
import { reloadPage } from '../../core/reloadPage'
import { keepRestoreNotice, takeRestoreNotice } from '../../core/restoreNotice'
import {
  isTabVisible,
  isViewVisible,
  resolveSettingsRequest,
  setSettingsTab,
  settingsTab,
} from '../../core/settingsStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { noteBaseCurrency, openProfileCurrency } from '../../core/shownCurrency'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { forgetProfileLocalKeys } from '../../core/storage/exampleProfiles'
import { migrateData } from '../../core/storage/moveData'
import { mayHaveLanded, restoreFailure } from '../../core/storage/restoreFailure'
import {
  getStorageAdapter,
  getStorageMode,
  setStorageMode,
} from '../../core/storage/storageFactory'
import { loadChartExportSettings } from '../../utils/chartExportSettings'
import { localToday } from '../../utils/period'
import { saveFile } from '../../utils/saveFile'
import { createBaseCurrencyForm } from '../baseCurrencyForm'
import {
  createAccountEmailForm,
  createNotificationsForm,
  notificationValues,
} from '../notificationsForm'
import { createProfileRenameForm } from '../profileForm'
import { ACCOUNT } from './account.messages'
import { BILLING } from './billing.messages'
import { DATA } from './data.messages'
import { startAboutFollow } from './followAboutAnchor'
import { GENERAL } from './general.messages'
import { HOUSEHOLD } from './household.messages'
import { SETTINGS } from './settings.messages'
import { IconAccount, IconBilling, IconExports, IconGeneral, IconUsers } from './settingsUi'
import type { JSX } from 'solid-js'
import type { ReadState } from '../../components/Figure'
import type { SettingsTab, SettingsView } from '../../core/settingsStore'
import type { StorageMode } from '../../core/storage/storageFactory'
import type { ExportData } from '../../types/storage'
import type { ChartExportSettings } from '../../utils/chartExportSettings'
import type { WeekOneSettings } from '../WeekOneMails'

/** What Settings, Data exports on its own. */
export type ExportKind =
  'transactions' | 'categories' | 'budgets' | 'accounts' | 'loans' | 'recurring'

/** How long the reload after a restore waits for the browser's answer to "keep this data". */
const RESTORE_ASK_WAIT_MS = 2_000

export function createSettingsState() {
  const currencyForm = createBaseCurrencyForm({
    stored: getLocalCurrency,
    onChanged: noteBaseCurrency,
  })
  // The select says what amounts are shown in, after a switch to another profile too.
  createEffect(() => {
    currencyForm.reset({ currency: getLocalCurrency() })
  })
  const [chartExportSettings, setChartExportSettings] =
    createSignal<ChartExportSettings>(loadChartExportSettings())
  const defaultStorage: 'serverless' | 'self-hosted' =
    import.meta.env.VITE_DEFAULT_STORAGE === 'dexie' ? 'serverless' : 'self-hosted'
  const [storageMode, setLocalStorageMode] = createSignal<'serverless' | 'self-hosted'>(
    defaultStorage
  )
  const [showStorageWarning, setShowStorageWarning] = createSignal(false)
  const [migrateDataEnabled, setMigrateDataEnabled] = createSignal(false)
  const [migrating, setMigrating] = createSignal(false)
  const [showChangelog, setShowChangelog] = createSignal(false)
  // Signed-in account (server mode): shown in the About card so users can see which
  // email they are logged in with. Null = local mode or signed out.
  const [accountInfo, setAccountInfo] = createSignal<{
    email?: string
    username?: string
    auth_provider?: string
    has_password?: number | boolean
  } | null>(null)
  // Settings sections, in the rail's order (core/settingsStore.ts). Account and Billing are a
  // cloud account's only; About sits at the end of General. API access (Data) is a subview: a row
  // in its section that opens in place, kept in the address as `view`, so Back returns to Data.
  const [activeTab, setActiveTab] = createSignal<SettingsTab>('general')
  const [view, setView] = createSignal<SettingsView | null>(null)
  const [showLogs, setShowLogs] = createSignal(false)
  const tabs: Array<{ id: SettingsTab; icon: () => JSX.Element }> = [
    { id: 'general', icon: IconGeneral },
    { id: 'account', icon: IconAccount },
    { id: 'billing', icon: IconBilling },
    { id: 'household', icon: IconUsers },
    { id: 'data', icon: IconExports },
  ]
  // getStorageMode(), not the local storageMode() signal: that one is the dropdown's DRAFT and
  // flips before Apply, while apiFetch keeps routing by the committed mode. Showing the tab on
  // the draft would offer token creation that still answers from IndexedDB. Applying reloads
  // the page, so reading this non-reactively is enough.
  const visibleTabs = (): typeof tabs => tabs.filter((t) => isTabVisible(t.id, getStorageMode()))

  type ReturnDestination = SettingsView | 'billing' | 'about'
  interface ReturnPlace {
    tab: SettingsTab
    to: ReturnDestination
    from?: HTMLElement | null
    fromTestId?: string
    pushed?: boolean
  }
  /** Remembered places to return to on Back (e.g. Data -> About -> See plans -> Billing). */
  const returnStack: ReturnPlace[] = []
  /** Stops any active scroll-follow watching async cards loading above About. */
  let stopAboutFollow: (() => void) | null = null

  const cancelAboutFollow = () => {
    stopAboutFollow?.()
    stopAboutFollow = null
  }

  /** Scroll to About and keep it in view while cards above it load; stop on user scroll or overlay. */
  const followAboutAnchor = () => {
    cancelAboutFollow()
    stopAboutFollow = startAboutFollow()
  }

  createEffect(() => {
    if (onboardingOpen()) cancelAboutFollow()
  })

  /** Focus the control that opened a view/Billing, else the view's row or the section's rail item. */
  const focusReturn = (
    origin: ReturnPlace | undefined,
    fallbackTab: SettingsTab,
    closingView: SettingsView | null
  ) => {
    const from = origin?.from
    const fromTestId = origin?.fromTestId
    queueMicrotask(() => {
      const target =
        from?.isConnected === true
          ? from
          : fromTestId
            ? document.querySelector<HTMLElement>(`[data-test-id="${fromTestId}"]`)
            : closingView !== null
              ? document.querySelector<HTMLElement>(`[data-test-id="settings-row-${closingView}"]`)
              : document.querySelector<HTMLElement>(`[data-test-id="settings-tab-${fallbackTab}"]`)
      target?.focus()
    })
  }

  const hashRoute = (): string => window.location.hash.replace(/^#/, '').split('?')[0] ?? ''
  const syncLogsFromHash = () => setShowLogs(hashRoute() === 'logs')

  const stateRecord = (): Record<string, unknown> =>
    typeof history.state === 'object' && history.state !== null && !Array.isArray(history.state)
      ? (history.state as Record<string, unknown>)
      : {}

  const readStoredTab = (): SettingsTab | null => {
    const raw = stateRecord().tcSettingsTab
    const resolved = typeof raw === 'string' ? resolveSettingsRequest(raw) : null
    if (!resolved || resolved.tab !== raw || resolved.tab === 'billing' || resolved.view !== null) {
      return null
    }
    return isTabVisible(resolved.tab, getStorageMode()) ? resolved.tab : null
  }

  const writeStoredTab = (tab: SettingsTab, url?: string): void => {
    const next = { ...stateRecord(), tcSettingsTab: tab }
    try {
      if (url !== undefined) history.replaceState(next, '', url)
      else history.replaceState(next, '')
    } catch {
      /* ignore restricted history */
    }
  }

  /** Query params of `#settings?...`, or null when the address is elsewhere or has none. */
  const hashParams = (): URLSearchParams | null => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    if (q < 0 || raw.slice(0, q) !== 'settings') return null
    return new URLSearchParams(raw.slice(q + 1))
  }

  /** Build `#settings` updating only `tab`/`view` so sibling params (`period`, `household`, ...) stay. */
  const settingsHashWith = (changes: { tab?: string | null; view?: string | null }): string => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
    if ('tab' in changes) {
      if (changes.tab === null || changes.tab === undefined) params.delete('tab')
      else params.set('tab', changes.tab)
    }
    if ('view' in changes) {
      if (changes.view === null || changes.view === undefined) params.delete('view')
      else params.set('view', changes.view)
    }
    const query = params.toString()
    return query ? `#settings?${query}` : '#settings'
  }

  /** Read `tab` from `#settings?tab=...` without consuming it. */
  const tabInAddress = (): string | null => hashParams()?.get('tab') ?? null

  /** The view the address names, if any (`#settings?view=api` or `#settings?view=billing`). */
  const viewInAddress = (): SettingsView | 'billing' | null => {
    const named = hashParams()?.get('view')
    return named === 'billing' || named === 'api' ? named : null
  }

  type EntryPlace = SettingsTab | SettingsView | 'about' | 'logs'
  /** What this history entry shows, by its address and state alone; null when neither says. */
  const entryPlace = (): EntryPlace | null =>
    hashRoute() === 'logs'
      ? 'logs'
      : (viewInAddress() ?? (tabInAddress() === 'about' ? 'about' : readStoredTab()))

  /** The history entry on screen, what it shows, and the Settings entry right under it. */
  let here: { id: string; under: string | null; place: EntryPlace | null } | null = null
  let entriesMade = 0

  /**
   * Give this entry a name of its own in `history.state`, and note the entry it was opened on top
   * of. The rail replaces the entry it is pressed on, so the two can come to show the same place:
   * Back then goes past the lower one (onPopState).
   */
  const markEntry = (): void => {
    const route = hashRoute()
    if (route !== 'settings' && route !== 'logs') {
      here = null
      return
    }
    const state = stateRecord()
    let id = typeof state.tcSettingsEntry === 'string' ? state.tcSettingsEntry : null
    let under = typeof state.tcSettingsUnder === 'string' ? state.tcSettingsUnder : null
    if (id === null) {
      id = `${Date.now()}.${entriesMade++}`
      under = here?.id ?? null
      try {
        history.replaceState({ ...state, tcSettingsEntry: id, tcSettingsUnder: under }, '')
      } catch {
        /* ignore restricted history */
      }
    }
    here = { id, under, place: entryPlace() }
  }

  /** Open a section and the subview asked for, if this mode has them. */
  const openRequest = (request: ReturnType<typeof resolveSettingsRequest>): void => {
    if (request === null || !isTabVisible(request.tab, getStorageMode())) return
    cancelAboutFollow()
    const onSettings = hashRoute() === 'settings' || hashRoute() === 'logs'
    const wasAbout = tabInAddress() === 'about'
    setActiveTab(request.tab)
    if (request.view !== null && isViewVisible(request.view, getStorageMode())) {
      // Kept in the address, so Back closes it and a reload opens it again.
      if (onSettings) {
        writeStoredTab(request.tab, settingsHashWith({ tab: null, view: request.view }))
      }
      setView(request.view)
    } else {
      setView(null)
      if (request.tab === 'billing') {
        // Billing keeps its `view=billing` param so links, reloads and Back match.
        if (onSettings) {
          writeStoredTab('billing', settingsHashWith({ tab: null, view: 'billing' }))
        }
      } else if (request.anchor === 'about') {
        // Keep `tab=about` in the address so reloads land back on About too.
        if (onSettings) {
          writeStoredTab('general', settingsHashWith({ tab: 'about', view: null }))
        }
        followAboutAnchor()
      } else {
        returnStack.length = 0
        if (onSettings) {
          writeStoredTab(
            request.tab,
            wasAbout || hashRoute() === 'logs'
              ? settingsHashWith({ tab: null, view: null })
              : undefined
          )
        }
        if (wasAbout) {
          window.scrollTo?.({ top: 0, behavior: 'instant' })
        }
      }
    }
    syncLogsFromHash()
  }

  // Honour a cross-component request to open a section, then consume it so re-entering Settings
  // later does not force it again.
  createEffect(() => {
    const requested = settingsTab()
    if (requested) {
      openRequest(resolveSettingsRequest(requested))
      markEntry()
      setSettingsTab(null)
    }
  })

  // `#settings?tab=<name>` deep-links (household invite mails, Activity), old names included:
  // `tab` is consumed once (except `tab=about`, which stays so reloads return to About). `view`
  // stays too.
  const applyTabFromHash = () => {
    const rawTab = tabInAddress()
    const tab = rawTab === 'about' ? 'about' : takeHashParam('settings', 'tab')
    const named = viewInAddress()
    const closingView = view()
    const leavingBilling = activeTab() === 'billing' && named !== 'billing' && tab !== 'billing'

    // Back from Billing into `#settings?tab=about` when Billing was opened from General (e.g.
    // Email reminders' "See plans"): return to that opener instead of re-scrolling to About.
    if (
      leavingBilling &&
      tab === 'about' &&
      returnStack.at(-1)?.to === 'billing' &&
      returnStack.at(-1)?.tab === 'general'
    ) {
      cancelAboutFollow()
      const origin = returnStack.pop()!
      setView(null)
      setActiveTab(origin.tab)
      focusReturn(origin, origin.tab, null)
      return
    }

    const request = resolveSettingsRequest(tab, named)
    // A section this mode doesn't have is a place Settings doesn't know, like a name it never had.
    if (request !== null && isTabVisible(request.tab, getStorageMode())) {
      openRequest(request)
      return
    }

    // Address names no place Settings knows: follow remembered return place, else stored tab, else
    // General.
    const leavingAbout = returnStack.at(-1)?.to === 'about'
    const storedTab = readStoredTab()
    if (closingView !== null || leavingBilling || leavingAbout) {
      cancelAboutFollow()
      const origin = returnStack.pop()
      const targetTab =
        origin?.tab ?? (closingView !== null ? activeTab() : (storedTab ?? 'general'))
      setView(null)
      setActiveTab(targetTab)
      if (storedTab === null) writeStoredTab(targetTab)
      if (leavingAbout) window.scrollTo?.({ top: 0, behavior: 'instant' })
      if (closingView !== null || leavingBilling) {
        focusReturn(origin, targetTab, closingView)
      }
    } else if (storedTab !== null && storedTab !== activeTab()) {
      cancelAboutFollow()
      setView(null)
      setActiveTab(storedTab)
    } else if (storedTab === null && hashRoute() === 'settings') {
      writeStoredTab(activeTab())
    }
  }

  /** Open a subview from its row: a history entry of its own, so Back returns to the section. */
  const openView = (next: SettingsView, from?: HTMLElement | null) => {
    cancelAboutFollow()
    writeStoredTab(activeTab())
    const opener = from ?? (document.activeElement as HTMLElement | null)
    returnStack.push({
      tab: activeTab(),
      to: next,
      from: opener,
      fromTestId: opener?.dataset.testId,
      pushed: true,
    })
    window.location.hash = settingsHashWith({ tab: null, view: next })
  }

  /** Open Billing from an in-page link: a history entry so Back returns to the caller. */
  const openBilling = (from?: HTMLElement | null) => {
    if (!isTabVisible('billing', getStorageMode())) return
    cancelAboutFollow()
    writeStoredTab(activeTab())
    const opener = from ?? (document.activeElement as HTMLElement | null)
    returnStack.push({
      tab: activeTab(),
      to: 'billing',
      from: opener,
      fromTestId: opener?.dataset.testId,
      pushed: true,
    })
    window.location.hash = settingsHashWith({ tab: null, view: 'billing' })
  }

  /** The subview's back control: Back when we opened it, else straight to its section. */
  const closeView = () => {
    if (returnStack.at(-1)?.pushed) {
      history.back()
      return
    }
    history.replaceState(history.state, '', settingsHashWith({ view: null }))
    applyTabFromHash()
    markEntry()
  }

  // A section picked in the rail closes any open subview. Pressing the active section again is a
  // no-op (no history entry added). Billing keeps `view=billing`; switching elsewhere clears
  // `view` and `tab=about` while preserving sibling params.
  const pickTab = (tab: SettingsTab) => {
    const wasAbout = tabInAddress() === 'about'
    const wasLogs = hashRoute() === 'logs'
    if (tab === activeTab() && view() === null && !wasAbout && !wasLogs) return
    cancelAboutFollow()
    const nextUrl =
      tab === 'billing'
        ? settingsHashWith({ tab: null, view: 'billing' })
        : view() !== null || viewInAddress() !== null || wasAbout || wasLogs
          ? settingsHashWith({ tab: null, view: null })
          : undefined
    writeStoredTab(tab, nextUrl)
    returnStack.length = 0
    setView(null)
    setActiveTab(tab)
    syncLogsFromHash()
    markEntry()
    if (wasAbout) {
      window.scrollTo?.({ top: 0, behavior: 'instant' })
    }
  }

  onMount(() => {
    syncLogsFromHash()
    applyTabFromHash()
    markEntry()
    // Back and Forward between two entries of one address fire no hashchange. A new entry has no
    // name yet: its hashchange opens it.
    const onPopState = () => {
      const state = stateRecord()
      if (typeof state.tcSettingsEntry !== 'string') {
        // An entry the version before made, reached by Back or Forward: what was on screen isn't under it.
        if ('tcSettingsTab' in state) here = null
        return
      }
      const left = here
      markEntry()
      if (here === null) return
      const same = left !== null && left.place !== null && left.place === here.place
      if (same && left.under === here.id) {
        // The same place once more: this Back was meant for what is under it.
        history.back()
        return
      }
      const plain = viewInAddress() === null && tabInAddress() === null
      const tab = readStoredTab()
      if (!plain || tab === null || view() !== null || activeTab() === 'billing') return
      if (hashRoute() !== 'settings' || tab === activeTab()) return
      cancelAboutFollow()
      setActiveTab(tab)
    }
    const followHash = () => {
      syncLogsFromHash()
      const route = hashRoute()
      if (route === 'logs') {
        cancelAboutFollow()
        const leavingBilling = activeTab() === 'billing'
        const closingView = view()
        const origin = leavingBilling || closingView !== null ? returnStack.pop() : undefined
        setView(null)
        setActiveTab('general')
        if (leavingBilling || closingView !== null) {
          focusReturn(origin, 'general', closingView)
        }
        return
      }
      if (route !== 'settings') {
        cancelAboutFollow()
        return
      }
      // Remember the current section when navigating into Billing or `#settings?tab=about` via
      // hash (e.g. Forward, ProfileModal Upgrade, or an in-app link) so Back returns there.
      const params = hashParams()
      const targetTab = params?.get('tab') ?? null
      const targetView = params?.get('view') ?? null
      const leavingBilling =
        activeTab() === 'billing' && targetView !== 'billing' && targetTab !== 'billing'
      const leavingView = view() !== null && targetView !== view()
      if (!leavingBilling && !leavingView) {
        if (
          (targetTab === 'billing' || targetView === 'billing') &&
          activeTab() !== 'billing' &&
          returnStack.at(-1)?.to !== 'billing'
        ) {
          returnStack.push({ tab: activeTab(), to: 'billing' })
        } else if (targetTab === 'about' && returnStack.at(-1)?.to !== 'about') {
          returnStack.push({ tab: activeTab(), to: 'about' })
        }
      }
      applyTabFromHash()
    }
    const onHashChange = () => {
      followHash()
      markEntry()
    }
    window.addEventListener('popstate', onPopState)
    window.addEventListener('hashchange', onHashChange)
    onCleanup(() => {
      cancelAboutFollow()
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('hashchange', onHashChange)
    })
  })

  // API access's row says how many tokens there are; read when Data opens.
  const [apiTokenCount, setApiTokenCount] = createSignal<number | null>(null)
  createEffect(() => {
    if (activeTab() !== 'data' || view() !== null || !isViewVisible('api', getStorageMode())) return
    void apiFetch('/api/account/api-tokens', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return
        const body = (await res.json()) as { tokens?: unknown[] }
        setApiTokenCount(Array.isArray(body.tokens) ? body.tokens.length : null)
      })
      .catch(() => undefined)
  })
  const apiTokenCountWords = (): string | null => {
    const n = apiTokenCount()
    if (n === null) return null
    return n === 0 ? SETTINGS.noTokens : SETTINGS.tokens(n)
  }

  // Keep the right section open when the guided tour highlights appearance, currency or storage.
  createEffect(() => {
    if (!spotlightActive()) return
    const sel = tourSteps()[spotlightStep()]?.targetSelector
    const home =
      sel === '[data-tour="settings-theme"]' || sel === '[data-tour="settings-currency"]'
        ? 'general'
        : sel === '[data-tour="settings-storage"]'
          ? 'data'
          : null
    if (home !== null && (activeTab() !== home || view() !== null)) pickTab(home)
  })

  // ── Billing (server mode only; the worker exposes /api/billing/*) ──
  const [billing, setBilling] = createSignal<{
    plan: string
    status: string | null
    renews_at: string | null
    cancel_at_period_end?: boolean
    interval?: string | null
    configured: boolean
    availablePlans?: string[]
    email_verification_required?: boolean
  } | null>(null)
  // The line to show while awaitBillingActivation is polling, or null when it is not. A string
  // rather than a boolean because the two things it waits for want different words: a checkout
  // return is waiting on Stripe, a tier switch is waiting on our own webhook.
  const [billingConfirming, setBillingConfirming] = createSignal<string | null>(null)
  /**
   * The status read: "You're on the Free plan" and the plan cards wait for its answer. A read that
   * fails keeps the answer from before; without one the line is a dash.
   */
  const [billingRead, setBillingRead] = createSignal<ReadState>('waiting')
  // Real tier name (the per-tier webhook stores 'basic'/'advanced'/'ultimate'; 'premium' is legacy).
  const planLabel = (p: string | undefined): string => {
    if (p === 'basic') return BILLING.basic
    if (p === 'advanced' || p === 'premium') return BILLING.advanced
    if (p === 'ultimate') return BILLING.ultimate
    return BILLING.free
  }
  const fmtBillingDate = (iso: string | null | undefined): string =>
    iso ? formatMoment(iso, { time: false }) : ''
  // One-line plan status for the billing card. Canceled-but-not-yet-expired and past-due get their
  // own colour/message; otherwise show the tier (and renewal date for an active paid plan).
  const billingStatusLine = (): { color: string; text: string } => {
    const b = billing()
    const confirming = billingConfirming()
    if (confirming) return { color: 'var(--text-secondary)', text: confirming }
    if (!b || b.plan === 'free') return { color: 'var(--text-secondary)', text: BILLING.onFree }
    const name = planLabel(b.plan)
    // A comped plan was granted directly (support, or testing on dev) and has no Stripe
    // subscription behind it. Say so plainly: nothing is being charged, and there is no card to
    // update, so the usual renewal wording would be a small lie.
    if (b.status === 'comped')
      return {
        color: 'var(--text-secondary)',
        text: b.renews_at
          ? BILLING.grantedUntil({ plan: name, date: fmtBillingDate(b.renews_at) })
          : BILLING.granted({ plan: name }),
      }
    if (b.cancel_at_period_end)
      return {
        color: 'var(--warning-text)',
        text: BILLING.canceled({ plan: name, date: fmtBillingDate(b.renews_at) }),
      }
    if (b.status === 'past_due')
      return {
        color: 'var(--danger-text)',
        text: BILLING.pastDue({ plan: name }),
      }
    // Which interval, now that the status route returns it. Worth saying: monthly and annual are
    // the same tier at different prices, so "the Basic plan" alone left the one number a person
    // actually wants to check — what comes off the card, and how often — nowhere on the page.
    // Omitted rather than guessed for a row that predates migration 0025 and has no interval yet.
    const billed = b.interval === 'annual' || b.interval === 'monthly' ? b.interval : 'other'
    const onPlan = BILLING.onPlan(billed, { plan: name })
    return {
      color: 'var(--text-secondary)',
      text: b.renews_at
        ? `${onPlan} ${BILLING.renews({ date: fmtBillingDate(b.renews_at) })}`
        : onPlan,
    }
  }
  /** See hasManageableSubscription — a comped plan has no Stripe subscription to manage. */
  const canManageBilling = (): boolean => hasManageableSubscription(billing())
  // Which billing CTA is mid-redirect ('manage' or a plan id) — so only that button shows
  // "Redirecting…", not all of them. Reset on pageshow (onMount) when returning from Stripe.
  const [billingBusyKey, setBillingBusyKey] = createSignal<string | null>(null)
  const loadBilling = async () => {
    try {
      const res = await apiFetch('/api/billing/status', { credentials: 'include' })
      const data = res.ok ? await res.json() : null
      if (data === null) {
        if (billingRead() !== 'ready') setBillingRead('failed')
        return null
      }
      setBilling(data)
      setCurrentPlan(data?.plan ?? null)
      setBillingRead('ready')
      return data
    } catch {
      if (billingRead() !== 'ready') setBillingRead('failed')
      return null
    }
  }

  /**
   * Wait for the plan to land, whoever we are waiting on.
   *
   * The plan is only ever written by the webhook, which arrives out of band and takes a few
   * seconds — so both the return from Stripe Checkout and an in-place tier switch have to read
   * back rather than draw what they asked for. The polling decision lives in
   * core/billingActivation.ts; this is the wiring and the wording.
   */
  const awaitBillingActivation = async (opts: {
    expected: string | null
    /** Monthly or annual, when known — without it a same-tier interval switch looks instant. */
    expectedInterval?: string | null
    /** Shown on the billing card for as long as this is waiting. */
    pending: string
    done: (planName: string) => string
    /** Said when the wait runs out. Never an error: the change happened at Stripe either way. */
    slow: string
  }) => {
    setBillingConfirming(opts.pending)
    // Freeze every plan CTA while this runs, using a key no card can match so none of them shows
    // a busy label -- they just go inert.
    //
    // This is the duplicate-subscription bug arriving through the front door. Until
    // checkout.session.completed lands, `users.stripe_customer_id` is still NULL, so
    // /api/billing/checkout can see nothing to move and would open a SECOND Checkout Session. The
    // window is the few seconds between Stripe sending the browser back and the webhook arriving
    // -- exactly when the page is showing Free with live Upgrade buttons on it.
    setBillingBusyKey('confirming')
    try {
      const outcome = await confirmBillingActivation({
        expected: opts.expected,
        expectedInterval: opts.expectedInterval,
        read: loadBilling,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        onChanged: (after) => {
          toast(opts.done(planLabel(after.plan)), 'success')
        },
      })
      // Stripe took the money, so a timeout is "not seen yet", never "failed". Announcing
      // success unconditionally is what this whole change is fixing, and overshooting into
      // "something went wrong" would be the same mistake pointed the other way.
      if (outcome === 'timeout') toast(opts.slow, 'info')
    } finally {
      setBillingConfirming(null)
      setBillingBusyKey(null)
    }
  }

  /** To a page of Stripe's, and back to the chosen month: the address it returns to names none. */
  const goToStripe = (url: string) => {
    keepPeriodForReturn()
    window.location.href = url
  }

  /**
   * Buy a tier, or move to a different one.
   *
   * Two operations behind one button, and the SERVER decides which. A first subscription needs
   * Stripe Checkout, because there is a card to collect. A CHANGE must not: `mode: subscription`
   * creates a new subscription every time and Stripe lets one customer hold several, so
   * checkout-on-every-click billed people two and three times over. The route answers with a
   * `url` for the first case and `changed` for the second — deciding it here instead would put
   * the rule in two places, and this is the one where being wrong costs money.
   */
  const choosePlan = async (plan: string, interval: 'monthly' | 'annual') => {
    setBillingBusyKey(plan)
    let leaving = false
    try {
      const res = await apiFetch('/api/billing/checkout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, interval }),
      })
      const data = (await res.json().catch(() => null)) as {
        url?: string | null
        changed?: boolean
        resumed?: boolean
        error?: string
      } | null
      if (!res.ok) throw new ApiError(res.status, data?.error || BILLING.checkoutFailed)
      // Taken, with its answer broken on the way: no failure. A plan change shows once Stripe
      // confirms it; a first plan's payment page was in that answer, so the slow words say to
      // choose it again (that answers "already on" for a change that went through).
      if (data === null) {
        await awaitBillingActivation({
          expected: plan,
          expectedInterval: interval,
          pending: BILLING.updating,
          done: (name) => BILLING.switchedTo({ plan: name }),
          slow: BILLING.nextStepLost,
        })
        return
      }
      if (data.url) {
        // Leave the button reading "Redirecting…" — the page is on its way out, and flipping it
        // back to "Upgrade" mid-navigation looks like the click did nothing.
        leaving = true
        goToStripe(data.url)
        return
      }
      if (data.changed === false) {
        toast(BILLING.alreadyOn({ plan: planLabel(plan) }), 'info')
        return
      }
      await awaitBillingActivation({
        expected: plan,
        expectedInterval: interval,
        pending: data.resumed ? BILLING.restarting : BILLING.updating,
        // Choosing a plan after cancelling lifts the cancellation, and that is the part worth
        // saying out loud -- it is the thing they would otherwise reload the page to check.
        done: (name) =>
          data.resumed ? BILLING.resumed({ plan: name }) : BILLING.switchedTo({ plan: name }),
        slow: BILLING.changedSoon,
      })
    } catch (e) {
      toast(plainMessage(e, BILLING.checkoutFailed), 'error')
    } finally {
      if (!leaving) setBillingBusyKey(null)
    }
  }
  /** Open a Stripe-hosted page. Only the portal now — choosing a plan may not redirect at all. */
  const redirectToStripe = async (path: string, failMsg: string, key: string) => {
    setBillingBusyKey(key)
    try {
      const res = await apiFetch(path, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      if (res.ok && data.url) {
        goToStripe(data.url)
      } else throw new ApiError(res.status, data.error || failMsg)
    } catch (e) {
      toast(plainMessage(e, failMsg), 'error')
      setBillingBusyKey(null)
    }
  }

  // ── Email reminders (server mode only; the worker exposes /api/notifications/*) ──
  const [notif, setNotif] = createSignal<
    | ({
        email: string
        // A new address waiting for the link mailed to it to be opened. Until then the account keeps
        // `email`, and saving a different address only starts this wait.
        pendingEmail?: string | null
        emailNotifications: boolean
        budgetAlerts: boolean
        spendingReport: boolean
        billsReminders: boolean
        billsSubscriptions?: boolean
        // The account pressed Unsubscribe on the link in a reminder mail. No reminder is sent until
        // "Send me reminders again" lifts it (POST /api/notifications/resubscribe); a save does not.
        unsubscribed?: boolean
      } & WeekOneSettings)
    | null
  >(null)
  // The account's address as last loaded; the field can hold an edit that is not saved yet.
  const [accountEmail, setAccountEmail] = createSignal('')
  const [notifBusy, setNotifBusy] = createSignal(false)
  const [emailChangeBusy, setEmailChangeBusy] = createSignal(false)
  // Send again found that another account has the waiting address now: the change cannot finish.
  const [pendingTaken, setPendingTaken] = createSignal(false)
  const loadNotifications = async () => {
    try {
      const res = await apiFetch('/api/notifications/settings', { credentials: 'include' })
      const data = res.ok ? await res.json() : null
      setNotif(data)
      notifForm.reset(notificationValues(data))
      emailForm.reset({ email: data?.email ?? '' })
      setAccountEmail(data?.email ?? '')
      setPendingTaken(false)
    } catch {
      setNotif(null)
    }
  }
  // Email reminders' switches (notificationsForm.ts).
  const notifForm = createNotificationsForm({
    onSaved: (answer) => {
      if (answer.lost) void loadNotifications()
    },
  })
  // Account's address, on its own form: a refused address is marked under the field.
  const emailForm = createAccountEmailForm({
    current: accountEmail,
    onSaved: (answer) => {
      // The account keeps its address until the new one opens the link, so the field goes back to
      // it and the new address shows as waiting.
      if (answer.pendingEmail || answer.lost) void loadNotifications()
    },
  })
  const resendEmailChange = async () => {
    setEmailChangeBusy(true)
    try {
      const res = await apiFetch('/api/auth/email-change/resend', {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) {
        // Nothing waits any more: the link expired, or was opened or canceled somewhere else.
        if (res.status === 404) setNotif((n) => (n ? { ...n, pendingEmail: null } : n))
        // Another account has the address now. The waiting block says so and offers Cancel.
        if (res.status === 409) {
          setPendingTaken(true)
          return
        }
        throw await apiErrorFrom(res)
      }
      const data = (await res.json().catch(() => ({}))) as { pendingEmail?: string | null }
      toast(
        ACCOUNT.linkSentAgain({ email: data.pendingEmail ?? notif()?.pendingEmail ?? '' }),
        'success'
      )
    } catch (e) {
      toast(plainMessage(e, ACCOUNT.linkNotSentAgain), 'error')
    } finally {
      setEmailChangeBusy(false)
    }
  }
  // "Send me reminders again": the one way to lift an unsubscribe by link. The Worker refuses it
  // while the saved switches would send nothing, and that refusal shows in the line.
  const [resubscribeBusy, setResubscribeBusy] = createSignal(false)
  const [resubscribeProblem, setResubscribeProblem] = createSignal<(() => string) | null>(null)
  const resubscribeError = () => resubscribeProblem()?.() ?? null
  const resubscribe = async () => {
    setResubscribeBusy(true)
    setResubscribeProblem(null)
    try {
      const res = await apiFetch('/api/notifications/resubscribe', {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) throw await apiErrorFrom(res)
      setNotif((n) => (n ? { ...n, unsubscribed: false } : n))
      toast(GENERAL.remindersBack, 'success')
    } catch (e) {
      setResubscribeProblem(() => () => plainMessage(e, GENERAL.remindersNotBack))
    } finally {
      setResubscribeBusy(false)
    }
  }
  const cancelEmailChange = async () => {
    setEmailChangeBusy(true)
    try {
      const res = await apiFetch('/api/auth/email-change', {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) throw await apiErrorFrom(res)
      setNotif((n) => (n ? { ...n, pendingEmail: null } : n))
      setPendingTaken(false)
      toast(
        accountEmail()
          ? ACCOUNT.changeCanceledKeeps({ email: accountEmail() })
          : ACCOUNT.changeCanceled,
        'success'
      )
    } catch (e) {
      toast(plainMessage(e, ACCOUNT.changeNotCanceled), 'error')
    } finally {
      setEmailChangeBusy(false)
    }
  }
  const sendTestEmail = async (type: 'basic' | 'spending' | 'budget' | 'bills' = 'basic') => {
    setNotifBusy(true)
    try {
      const res = await apiFetch('/api/notifications/test-email', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new ApiError(res.status, data.error || GENERAL.testMailFailed)
      toast(
        data.skipped
          ? GENERAL.mailNotSetUp
          : type === 'spending'
            ? GENERAL.spendingSent
            : type === 'budget'
              ? GENERAL.budgetSent
              : type === 'bills'
                ? GENERAL.billsSent
                : GENERAL.testSent,
        data.skipped ? 'info' : 'success'
      )
    } catch (e) {
      toast(plainMessage(e, GENERAL.testMailFailed), 'error')
    } finally {
      setNotifBusy(false)
    }
  }

  // Load saved settings
  onMount(() => {
    // A profile with no base currency stored takes the one this browser shows it in. One that has
    // its own keeps it: this used to write a new device's euros over an empty profile's dollars.
    if (openProfileCurrency() === null) {
      const shown = getLocalCurrency()
      apiPut('/api/settings', { currency: shown })
        .then(() => {
          noteBaseCurrency(shown)
        })
        .catch(() => {
          // Tried again the next time Settings opens; until then it is shown as it was.
        })
    }

    const savedStorage = localStorage.getItem('finance_storage_mode')
    if (savedStorage === 'serverless') {
      setLocalStorageMode('serverless')
    } else if (savedStorage === 'self-hosted') {
      setLocalStorageMode('self-hosted')
    } else {
      // No stored preference — use env default
      setLocalStorageMode(defaultStorage)
    }

    void loadHouseholdProfiles()

    if (storageMode() === 'self-hosted') {
      void loadBilling()
      void loadNotifications()
      // Who am I signed in as (shown in the About card).
      void apiFetch('/api/auth/me', { credentials: 'include' })
        .then(async (res) => {
          if (res.ok) setAccountInfo(await res.json())
        })
        .catch(() => {
          /* signed out — leave null */
        })
    }
    // Back from Stripe: what was paid for is noted before render (core/paidReturn.ts), and a payment
    // that was cancelled is still in the address.
    const paid = takePaidReturn()
    if (paid || new URLSearchParams(window.location.search).get('billing') === 'cancel') {
      openRequest(resolveSettingsRequest('billing'))
      // The success toast used to fire here, before anything had been read back — it announced an
      // activation we had not seen. confirmBillingActivation says it once it is true. `plan` is
      // the tier checkout was for (billing.ts puts it on success_url); absent on links made
      // before that shipped, which billingActivated handles.
      if (paid)
        void awaitBillingActivation({
          expected: paid.plan,
          expectedInterval: paid.interval,
          pending: BILLING.confirming,
          done: (name) => BILLING.activated({ plan: name }),
          slow: BILLING.paymentReceived,
        })
      else toast(BILLING.checkoutCanceled, 'info')
      window.history.replaceState(
        history.state,
        '',
        window.location.pathname + window.location.hash
      )
    }

    // Returning from Stripe (browser-back / bfcache restore) can leave a CTA stuck on "Redirecting…";
    // clear the redirect state whenever this page is shown again.
    const clearBillingBusy = () => setBillingBusyKey(null)
    window.addEventListener('pageshow', clearBillingBusy)
    onCleanup(() => {
      window.removeEventListener('pageshow', clearBillingBusy)
    })
  })

  // Handle storage type change
  const handleStorageModeChange = (event: Event) => {
    const target = event.target as HTMLSelectElement
    const newMode = target.value as 'serverless' | 'self-hosted'

    setMigrateDataEnabled(false)
    setLocalStorageMode(newMode)
    // Back on the side in use, there is nothing to switch and nothing to take along.
    setShowStorageWarning(newMode !== getStorageMode())
  }

  /**
   * With a profile of the person's own in what was just put into this browser, the browser is asked
   * to keep it now, before the reload: in a fresh Home Screen app this is the moment that matters
   * most (core/keptInBrowser.ts). The reload waits for the answer a short while at most.
   */
  const askToKeepIt = async (profiles: readonly { name: string }[]) => {
    if (profiles.every((profile) => isExampleProfileName(profile.name))) return
    await Promise.race([
      askAfterOwnEntry(undefined, { soon: true }).catch(() => false),
      new Promise((resolve) => setTimeout(resolve, RESTORE_ASK_WAIT_MS)),
    ])
  }

  /** Takes everything along to `target`, while the question that asked for it holds the page. */
  const moveEverything = async (target: StorageMode, say: (doing: string) => void) => {
    setMigrating(true)
    try {
      const moved = await migrateData(target, say)
      if (!moved.success) throw new Error(moved.error)
      keepRestoreNotice(
        moved.outcome.profiles_made_private,
        moved.outcome.receipts_without_file.length,
        moved.outcome.accounts_relabelled
      )
      if (target === 'serverless') {
        // The last backup's date spoke of the data that was here before.
        forgetLastBackup()
        await askToKeepIt(moved.profiles)
      }
      setShowStorageWarning(false)
      say(DATA.opening)
      await reloadPage()
    } finally {
      setMigrating(false)
    }
  }

  // Apply storage type with optional data migration
  let asking = false
  const applyStorageMode = async () => {
    const target = storageMode()
    // Data taken along is restored at the other end, which replaces all that is there: ask first,
    // as Restore backup does, and once, however often the button is pressed.
    if (migrateDataEnabled()) {
      if (asking) return
      asking = true
      const toAccount = target === 'self-hosted'
      await showConfirm(toAccount ? DATA.replaceAccountInfo : DATA.replaceBrowserInfo, {
        title: toAccount ? DATA.replaceAccount : DATA.replaceBrowser,
        confirmText: DATA.replaceAndSwitch,
        danger: true,
        holds: true,
        onConfirm: (report) =>
          moveEverything(target, (label) => {
            report({ label })
          }),
      })
      asking = false
      return
    }
    setMigrating(true)
    try {
      await apiFetch('/api/storage-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode: target }),
      })
      setStorageMode(target)

      setShowStorageWarning(false)
      toast(DATA.switched(target), 'success')
      window.location.reload()
    } catch (error) {
      console.error('Failed to switch storage:', error)
      toast(DATA.switchFailed, 'error')
    } finally {
      setMigrating(false)
    }
  }

  const [csvExporting, setCsvExporting] = createSignal<string | null>(null)
  const [exportFormat, setExportFormat] = createSignal('csv')
  const [prettyPrintJson, setPrettyPrintJson] = createSignal(true)
  const [restoringBackup, setRestoringBackup] = createSignal(false)

  // Turn the exported profile selection into a filename-safe label so a download makes
  // clear which profile it is for: a single profile -> its slugified name, a multi-profile
  // household -> "household", nothing resolvable -> "profile".
  const profileFileLabel = (): string => {
    const names = householdIds()
      .map((id) => allProfiles().find((p) => p.id === id)?.name)
      .filter((n): n is string => !!n)
    const raw = names.length === 1 ? names[0] : names.length > 1 ? 'household' : 'profile'
    return (
      raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'profile'
    )
  }

  // Header(s) telling the server which profile(s) to export. A household sends the
  // X-Profile-Ids JSON array (the shape backend/worker read) plus a single X-Profile-Id
  // fallback; a single profile just sends X-Profile-Id. (Previously a comma-joined
  // X-Profile-Id made the server export only the first profile of a household.)
  const exportProfileHeaders = (ids = householdIds()): Record<string, string> => {
    const headers: Record<string, string> = { 'X-Profile-Id': String(ids[0] ?? '') }
    if (ids.length > 1) headers['X-Profile-Ids'] = JSON.stringify(ids)
    return headers
  }

  // Data Management
  const handleExport = async () => {
    try {
      // No profile headers. The full backup is the whole account by definition now — restoring one
      // replaces every profile you own, so a file that covered a selection was a file that quietly
      // deleted the profiles it left out. The server decides the scope; passing a selection here
      // would only suggest it could be something else.
      const response = await apiFetch(`/api/export?pretty=${prettyPrintJson()}`, {
        method: 'GET',
        credentials: 'include',
      })

      if (!response.ok) throw new Error('Export failed')

      const blob = await response.blob()
      saveFile(blob, `token-circles-backup-all-profiles-${localToday()}.json`)
      // Settings, Data says when the data here was last backed up: the file's own date, which a
      // restore of it sets again (core/lastBackup.ts). An account's data is on the server.
      if (getStorageMode() === 'serverless') {
        const head = await blob
          .slice(0, 512)
          .text()
          .catch(() => '')
        recordBackup(backupDateIn(head) ?? new Date().toISOString())
      }

      // A receipt whose stored file has gone missing no longer fails the whole export — but the
      // user has to be told, because the one thing a backup must never do is look complete when
      // it is not. Everything else in the file, including that receipt's transaction, is intact.
      const skipped = Number(response.headers.get('X-Backup-Skipped-Receipts') ?? 0)
      if (skipped > 0) {
        toast(DATA.backupWithout(skipped), 'warning')
      }
    } catch {
      toast(DATA.exportFailed, 'error')
    }
  }

  const handleCsvExport = async (type: ExportKind) => {
    const fmt = exportFormat()
    setCsvExporting(type)
    try {
      const prettyParam = fmt === 'json' && prettyPrintJson() ? '&pretty=true' : ''
      const response = await apiFetch(`/api/export/${type}?format=${fmt}${prettyParam}`, {
        method: 'GET',
        credentials: 'include',
        headers: exportProfileHeaders(),
      })
      if (!response.ok) throw await apiErrorFrom(response)
      const blob = await response.blob()
      saveFile(blob, `${type}-${profileFileLabel()}-${localToday()}.${fmt}`)
    } catch (error) {
      // A selection that takes in a profile shared as totals only: say why, not just that it failed.
      if (isTotalsOnlyRefusal(error)) toast(SHARED_PROFILE.totalsOnly, 'info')
      else toast(DATA.notExported(type), 'error')
    } finally {
      setCsvExporting(null)
    }
  }

  const handleRestoreBackup = async (file: File) => {
    let data: ExportData
    try {
      data = JSON.parse(await file.text()) as ExportData
    } catch {
      toast(DATA.notJson, 'error')
      return
    }

    // Whether the account may hold the backup although it did not say so.
    let mayBeDone = false
    const restored = await showConfirm(DATA.restoreInfo, {
      title: DATA.restoreThis,
      confirmText: DATA.restoreBackup,
      danger: true,
      holds: true,
      onConfirm: async (report) => {
        report({ label: DATA.restoringBackup })
        setRestoringBackup(true)
        try {
          await restoreBackup(data)
          report({ label: DATA.opening })
          await reloadPage()
        } catch (error) {
          console.error('Backup restore failed:', error)
          // The runtime's own words when it refused the file (the Worker says what is wrong with
          // it); anything else, a reason the person can act on.
          const notRestored = DATA.restoreFailed
          const why = restoreFailure(error, notRestored)
          const unsure = mayHaveLanded(error)
          const said = unsure
            ? why
            : mayBeDone
              ? `${DATA.mayBeRestored} ${why === notRestored ? '' : why}`
              : why === notRestored
                ? why
                : DATA.nothingReplaced({ why })
          mayBeDone ||= unsure
          throw new Error(said.trim(), { cause: error })
        } finally {
          setRestoringBackup(false)
        }
      },
    })
    // What the page shows may be gone: it starts again on what the account holds.
    if (!restored && mayBeDone) void reloadPage()
  }

  /** Puts a backup in place of all there is where the data is now. */
  const restoreBackup = async (data: ExportData) => {
    const adapter = await getStorageAdapter()
    const outcome = await adapter.importData(data, appState.currentProfile?.name)
    // Every profile has a new id now: the app's other tabs hear of it, and move off the one they
    // had open (core/tabSync.ts, App.tsx loadProfiles).
    deliverWrite(['profiles'])
    // A shared profile whose household is gone came back private, a receipt can come back without
    // its file, and an account in another currency: say so once the page is back
    // (restoreNotice.ts), since the reload clears any toast shown now.
    keepRestoreNotice(
      outcome.profiles_made_private,
      outcome.receipts_without_file.length,
      outcome.accounts_relabelled
    )
    if (getStorageMode() === 'serverless') {
      // The data here is now that backup's: its date is the last backup's.
      recordBackup(data.export_date)
      await askToKeepIt(data.profiles ?? [])
    }
  }

  // What a restore or a move just brought back private, without a file or in another currency, said
  // once after its reload.
  onMount(() => {
    const notice = takeRestoreNotice()
    // Names and figures to go and look at: longer than a line that only says it is done.
    if (notice) toast(notice, 'warning', { title: DATA.restored, durationMs: 20_000 })
  })

  const handleReset = async () => {
    // This device's waiting entries go with it (core/eraseEverything.ts).
    await eraseEverything()
    // No backup holds what comes next.
    forgetLastBackup()
    window.location.reload()
  }

  // The household view's rename (features/profileForm.ts). A save renames the profile where the
  // page, the sidebar and the Danger Zone show it; it used to reload the whole page.
  const appState = useAppState()
  // The row's Edit button takes the focus back when its rename closes, saved or not: the editor
  // that had it is gone, and a save builds the row again under the new name.
  let returnFocusTo: number | null = null
  const editButtonRef = (id: number) => (button: HTMLButtonElement) => {
    if (returnFocusTo !== id) return
    returnFocusTo = null
    queueMicrotask(() => {
      button.focus()
    })
  }
  const closeRename = (id: number) => {
    returnFocusTo = id
    renameForm.close()
  }
  const renameForm = createProfileRenameForm({
    onRenamed: (renamed) => {
      returnFocusTo = renamed.id
      const rename = <T extends { id: number; name: string }>(list: readonly T[]): T[] =>
        list.map((p) => (p.id === renamed.id ? { ...p, name: renamed.name } : p))
      setAllProfiles((list) => rename(list))
      setProfiles(rename(appState.profiles))
      const current = appState.currentProfile
      if (current?.id === renamed.id) setCurrentProfile({ ...current, name: renamed.name })
    },
  })
  const renamingRow = (id: number) => renameForm.renaming()?.id === id

  const handleDeleteProfile = async (profileId?: string | number) => {
    const pid = profileId ? profileId.toString() : String(activeProfileId())
    // The profile this tab had open before the delete: local-first's delete forgets it here.
    const wasOpen = String(activeProfileId())
    try {
      const res = await apiFetch(`/api/profiles/${pid}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) {
        const data = await res.json()
        toast(data.error || HOUSEHOLD.profileNotDeleted, 'error')
        return
      }

      // Deleted, and what this device remembered of it goes too: its recent searches, read and
      // dismissed activity, last account, the import's memory and the lists kept for an offline
      // start. Entries still waiting to be sent stay: the person typed them, and may save them in
      // another profile (WaitingEntriesDialog).
      forgetProfileLocalKeys([Number(pid)])
      await entryQueueWrites()
        .then((writes) => {
          writes.dropQuickListsOfProfile(Number(pid))
        })
        .catch(() => undefined)

      // What follows only picks the profile to open next: a read that fails here is no failure of
      // the delete, and the reload's start picks one itself.
      const profiles = (await apiFetch('/api/profiles', { credentials: 'include' })
        .then((answer) => (answer.ok ? answer.json() : []))
        .catch(() => [])) as Array<{ id: number }>

      if (wasOpen === pid) {
        if (Array.isArray(profiles) && profiles.length > 0) {
          openProfile(profiles[0].id, [profiles[0].id])
        } else {
          forgetProfile()
        }
      } else {
        setProfileSelection(storedProfileSelection().filter((id) => id.toString() !== pid))
      }
      window.location.reload()
    } catch {
      toast(HOUSEHOLD.profileNotDeleted, 'error')
    }
  }

  // Household View state
  const [allProfiles, setAllProfiles] = createSignal<
    Array<{
      id: number
      name: string
      transaction_count?: number
      account_count?: number
      budget_count?: number
    }>
  >([])
  // This tab's household (core/apiProfileScope.ts): the selection, or the open profile alone.
  const readStoredHouseholdIds = (): number[] => {
    const selected = storedProfileSelection()
    return selected.length > 0 ? selected : householdProfileIds()
  }
  const [householdIds, setHouseholdIds] = createSignal<number[]>(readStoredHouseholdIds())

  // The sidebar's profile dropdown writes the same stored selection. This page stays mounted, so
  // re-read it whenever the profile version moves, or the two lists disagree about the household.
  createEffect(
    on(getProfileVersion, () => setHouseholdIds(readStoredHouseholdIds()), { defer: true })
  )

  // The active profile is where new transactions, categories and accounts are saved, so it is
  // always part of the household: toggleHouseholdProfile and householdProfileIds() both enforce
  // that. Its checkbox is therefore locked, with the reason on hover, rather than accepting a click
  // and silently re-checking itself. Read through the profile version so that switching profiles
  // in the sidebar moves the lock with it.
  const lockedProfileId = createMemo(() => {
    getProfileVersion()
    return activeProfileId()
  })

  const loadHouseholdProfiles = async () => {
    try {
      const res = await apiFetch('/api/profiles', { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setAllProfiles(data)
        setProfiles(data)
      }
    } catch {
      /* non-critical */
    }
  }

  // Keep Settings' profile list in sync when household membership changes from ActivityPanel.
  createEffect(
    on(
      () => entityVersion('households'),
      () => {
        void loadHouseholdProfiles()
      },
      { defer: true }
    )
  )

  const toggleHouseholdProfile = (id: number) => {
    const current = householdIds()
    const idx = current.indexOf(id)
    let newIds: number[]
    if (idx !== -1) {
      newIds = current.filter((pid) => pid !== id)
    } else {
      newIds = [...current, id]
    }
    // Guard the active profile, not just emptiness. Unchecking the profile you are writing to
    // used to leave every new category, account and transaction filed where no read would look
    // for it — the row existed (a duplicate name was still refused) but appeared nowhere, and a
    // reload could not help because this value is persisted. householdProfileIds() now enforces
    // the same invariant at read time; keeping the stored value honest as well means the
    // checkbox state and the requests agree about what is being shown.
    const activeId = activeProfileId()
    if (!newIds.includes(activeId)) {
      newIds = [activeId, ...newIds]
    }
    setHouseholdIds(newIds)
    setProfileSelection(newIds)
    bumpProfileVersion()
  }

  const selectAllHousehold = () => {
    const all = allProfiles()
    setHouseholdIds(all.map((p) => p.id))
    setProfileSelection(all.map((p) => p.id))
    bumpProfileVersion()
  }

  const clearHousehold = () => {
    const currentId = activeProfileId()
    setHouseholdIds([currentId])
    setProfileSelection([currentId])
    bumpProfileVersion()
  }

  return {
    view,
    openView,
    openBilling,
    closeView,
    pickTab,
    apiTokenCountWords,
    currencyForm,
    chartExportSettings,
    setChartExportSettings,
    defaultStorage,
    storageMode,
    setLocalStorageMode,
    showStorageWarning,
    setShowStorageWarning,
    migrateDataEnabled,
    setMigrateDataEnabled,
    migrating,
    setMigrating,
    showChangelog,
    setShowChangelog,
    accountInfo,
    setAccountInfo,
    activeTab,
    setActiveTab,
    tabs,
    visibleTabs,
    applyTabFromHash,
    billing,
    setBilling,
    billingConfirming,
    setBillingConfirming,
    billingRead,
    planLabel,
    fmtBillingDate,
    billingStatusLine,
    canManageBilling,
    billingBusyKey,
    setBillingBusyKey,
    loadBilling,
    awaitBillingActivation,
    choosePlan,
    redirectToStripe,
    notif,
    setNotif,
    accountEmail,
    setAccountEmail,
    notifBusy,
    setNotifBusy,
    emailChangeBusy,
    setEmailChangeBusy,
    pendingTaken,
    setPendingTaken,
    loadNotifications,
    notifForm,
    emailForm,
    resendEmailChange,
    resubscribeBusy,
    setResubscribeBusy,
    resubscribeError,
    resubscribe,
    cancelEmailChange,
    sendTestEmail,
    handleStorageModeChange,
    applyStorageMode,
    csvExporting,
    setCsvExporting,
    exportFormat,
    setExportFormat,
    prettyPrintJson,
    setPrettyPrintJson,
    restoringBackup,
    setRestoringBackup,
    profileFileLabel,
    exportProfileHeaders,
    handleExport,
    handleCsvExport,
    handleRestoreBackup,
    handleReset,
    appState,
    editButtonRef,
    closeRename,
    renameForm,
    renamingRow,
    handleDeleteProfile,
    showLogs,
    setShowLogs,
    allProfiles,
    setAllProfiles,
    readStoredHouseholdIds,
    householdIds,
    setHouseholdIds,
    lockedProfileId,
    loadHouseholdProfiles,
    toggleHouseholdProfile,
    selectAllHousehold,
    clearHousehold,
  }
}

export type SettingsState = ReturnType<typeof createSettingsState>
