/**
 * Settings Component - EARS Specification
 *
 * GIVEN: A user is on the Settings page
 * WHEN: The page loads
 * THEN: The header displays "Settings" and shows current currency and theme settings
 *
 * GIVEN: A user wants to change the local currency
 * WHEN: They select a different currency option
 * THEN: The new currency is saved and displayed throughout the application
 *
 * GIVEN: A user wants to toggle dark mode
 * WHEN: They click the dark mode toggle
 * THEN: The theme switches between light and dark modes
 *
 * GIVEN: A user changes the storage mode
 * WHEN: They select between serverless and self-hosted storage
 * THEN: The storage preference is saved and affects data persistence
 *
 * GIVEN: A user wants to export data
 * WHEN: They access the export section
 * THEN: Options for CSV or JSON export are displayed
 */

/**
 * Settings Component
 * Application configuration and preferences with storage switching
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { formatMoment, MONTHS_LONG } from '../../../shared/dateFormat'
import AccountDeletion from '../components/AccountDeletion'
import BillingPlans from '../components/BillingPlans'
import ChangelogModal from '../components/ChangelogModal'
import DangerZone from '../components/DangerZone'
import { Field, FormNotice, SubmitButton } from '../components/form'
import { AboutThisSpace } from '../components/guidance/AboutThisSpace'
import HouseholdManager from '../components/HouseholdManager'
import InfoTip from '../components/InfoTip'
import { canOfferInstall, InstallAppButton } from '../components/InstallAppButton'
import LegalLinks from '../components/LegalLinks'
import { LogViewer } from '../components/LogViewer'
import OrbitalToggle from '../components/OrbitalToggle'
import PasskeySettings from '../components/PasskeySettings'
import { ResendVerification } from '../components/ResendVerification'
import SignedInDevices from '../components/SignedInDevices'
import SupportContact from '../components/SupportContact'
import Toggle from '../components/Toggle'
import TokenOrbitLink from '../components/TokenOrbitLink'
import { SwitchToOwnProfile } from '../components/TotalsOnlyPage'
import TwofaSettings from '../components/TwofaSettings'
import { WriteFieldset } from '../components/WriteGate'
import { apiGet, apiPut, getLocalCurrency, toast } from '../core/api.js'
import { ApiError, apiErrorFrom, plainMessage } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { activeProfileId, profileRequestHeaders } from '../core/apiProfileScope'
import {
  bumpProfileVersion,
  getProfileVersion,
  setCurrentProfile,
  setPage,
  setProfiles,
  useAppState,
} from '../core/appStore'
import { displayVersion, serverVersion, updateAvailable } from '../core/appVersion'
import { confirmBillingActivation, hasManageableSubscription } from '../core/billingActivation'
import { emailAlertsLocked, setCurrentPlan } from '../core/billingStore'
import { showConfirm } from '../core/confirmStore'
import { CURRENCY_OPTIONS } from '../core/currencies'
import { entityVersion } from '../core/dataVersions'
import { eraseEverything } from '../core/eraseEverything'
import { takeHashParam } from '../core/hashRoute'
import { isTotalsOnlyRefusal, TOTALS_ONLY_REASON } from '../core/loadFailure'
import { startOnboarding } from '../core/onboardingStore'
import { refetchOnActive } from '../core/pageVisibility'
import { period } from '../core/periodStore'
import { activeIsTotalsOnly, activeIsViewOnly, isOwn } from '../core/profileAccess'
import { keepRestoreNotice, takeRestoreNotice } from '../core/restoreNotice'
import { isTabVisible, setSettingsTab, settingsTab } from '../core/settingsStore'
import { setShowShortcuts } from '../core/shortcutsStore'
import { setSingleKeyShortcuts, singleKeyShortcuts } from '../core/singleKeySwitch'
import { resetAllTours, spotlightActive, spotlightStep, tourSteps } from '../core/spotlightStore'
import {
  getStorageAdapter,
  getStorageMode,
  migrateData,
  setStorageMode,
} from '../core/storage/storageFactory'
import { theme } from '../core/theme'
import { setStickyPeriodBar, stickyPeriodBar } from '../core/uiPrefs'
import { loadChartExportSettings, saveChartExportSettings } from '../utils/chartExportSettings'
import { dialogFocus } from '../utils/dialogFocus'
import { localToday, toYYYYMM } from '../utils/period'
import { annualSpan, spanMonths } from '../utils/reportSpan'
import ApiAccess from './ApiAccess'
import { createBaseCurrencyForm } from './baseCurrencyForm'
import { createNotificationsForm, notificationValues } from './notificationsForm'
import { createProfileRenameForm } from './profileForm'
import styles from './SettingsPage.module.css'
import WeekOneMails from './WeekOneMails'
import type { JSX } from 'solid-js'
import type { SettingsTab } from '../core/settingsStore'
import type { ExportData } from '../types/storage'
import type { ChartExportSettings } from '../utils/chartExportSettings'
import type { WeekOneSettings } from './WeekOneMails'

// Account self-deletion is dev-only for now: visible on the dev domain + local builds, hidden on the
// production build (the worker also 501s DELETE /api/account in production). On prod, users delete
// profiles/data in the Exports tab or contact support. Set VITE_ENABLE_ACCOUNT_DELETION=true to force-on.
const ACCOUNT_DELETION_ENABLED =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_ACCOUNT_DELETION === 'true'

function Reports() {
  // Seed from the global focus period so Reports opens on the period you were just
  // viewing; the report-type + full-year (month 0) selects stay report-specific.
  const [seedYear, seedMonth] = toYYYYMM(period()).split('-').map(Number)
  const [reportYear, setReportYear] = createSignal(seedYear)
  const [reportMonth, setReportMonth] = createSignal(seedMonth)
  const [reportType, setReportType] = createSignal<'monthly' | 'tax' | 'pl' | 'annual'>('monthly')
  const [reportLoading, setReportLoading] = createSignal<string | null>(null)
  const [availableYears, setAvailableYears] = createSignal<number[]>([new Date().getFullYear()])
  // The year the picker shows is the year a report is made for. A seeded year it does not offer
  // (one without transactions) left the select on its first option while the report used the
  // seed, so such a year gives way to this one, which is always offered.
  const year = () =>
    availableYears().includes(reportYear()) ? reportYear() : new Date().getFullYear()
  /** This year's annual report runs to the current month; the picker says how far. */
  const soFar = () => {
    const full = reportType() === 'annual' || (reportType() === 'monthly' && reportMonth() === 0)
    const span = annualSpan(year())
    return full && span.soFar ? `${year()} so far: ${spanMonths(span)}.` : null
  }

  // The years come from the transactions table, so any transaction write can add or remove one.
  refetchOnActive(
    'settings',
    () => [getProfileVersion(), entityVersion('transactions')],
    () => {
      const currentYear = new Date().getFullYear()
      // Use the shared builder rather than reading the two localStorage keys by hand: hand-rolled
      // copies passed `selectedProfileIds` straight through, so they reproduced the split-brain
      // (a read set that omits the profile being written to) even after it was fixed at the seam.
      const headers: Record<string, string> = profileRequestHeaders('household')
      apiFetch('/api/analytics/distinct-years', { credentials: 'include', headers })
        .then((r) => r.json())
        .then((data) => {
          const years: number[] = data.years || []
          if (!years.includes(currentYear)) years.unshift(currentYear)
          setAvailableYears(years.sort((a, b) => b - a))
        })
        .catch(() => {
          setAvailableYears([currentYear])
        })
    }
  )

  // Rich PDFs (charts) are always composed client-side with jsPDF + Chart.js —
  // the worker cannot render canvas, so its /api/reports/*-pdf endpoints are
  // text-only. In self-hosted mode the generators fetch their DATA from the API.
  const reportIsDark = (): boolean => {
    const exportSettings = loadChartExportSettings()
    if (exportSettings.background === 'dark') return true
    if (exportSettings.background === 'theme') {
      return document.documentElement.getAttribute('data-theme') === 'dark'
    }
    return false
  }

  const downloadReport = async (make: () => Promise<Blob>, filename: string) => {
    setReportLoading(filename)
    try {
      const blob = await make()
      const downloadUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = filename
      a.click()
      URL.revokeObjectURL(downloadUrl)
    } catch (err) {
      console.error('Report generation failed:', err)
      toast('Failed to generate report', 'error')
    } finally {
      setReportLoading(null)
    }
  }

  const handleGenerate = async () => {
    const y = year()
    const dark = reportIsDark()
    const pdf = await import('../core/storage/clientPdfReports')

    if (reportType() === 'monthly') {
      const m = reportMonth()
      if (m === 0) {
        // "All Months" selected — generate annual report instead
        void downloadReport(() => pdf.generateAnnualPdf(y, dark), `annual-report-${y}.pdf`)
        return
      }
      const mStr = String(m).padStart(2, '0')
      void downloadReport(
        () => pdf.generateMonthlyPdf(`${y}-${mStr}`, dark),
        `report-${y}-${mStr}.pdf`
      )
    } else if (reportType() === 'annual') {
      void downloadReport(() => pdf.generateAnnualPdf(y, dark), `annual-report-${y}.pdf`)
    } else if (reportType() === 'tax') {
      void downloadReport(() => pdf.generateTaxSummaryPdf(y, dark), `tax-summary-${y}.pdf`)
    } else {
      void downloadReport(() => pdf.generatePlSummaryPdf(y, dark), `pl-summary-${y}.pdf`)
    }
  }

  return (
    <>
      <div class={styles.formGroup}>
        <label class={styles.formLabel}>Report Type</label>
        <select
          class={styles.formControl}
          value={reportType()}
          onchange={(e) =>
            setReportType(e.currentTarget.value as 'monthly' | 'tax' | 'pl' | 'annual')
          }
          style="max-width: 250px;"
        >
          <option value="monthly">Monthly Financial Report</option>
          <option value="annual">Annual Financial Report</option>
          <option value="tax">Year-End Tax Summary</option>
          <option value="pl">Year-End Profit &amp; Loss</option>
        </select>
      </div>
      <div class={styles.formGroup}>
        <label class={styles.formLabel}>Year</label>
        <select
          class={styles.formControl}
          value={year()}
          onchange={(e) => setReportYear(Number(e.currentTarget.value))}
          style="max-width: 250px;"
        >
          <For each={availableYears()}>{(y) => <option value={y}>{y}</option>}</For>
        </select>
        {soFar() && (
          <small class={styles.rowHint} data-test-id="report-so-far">
            {soFar()}
          </small>
        )}
      </div>
      {reportType() === 'monthly' && (
        <div class={styles.formGroup}>
          <label class={styles.formLabel}>Month</label>
          <select
            class={styles.formControl}
            value={reportMonth()}
            onchange={(e) => setReportMonth(Number(e.currentTarget.value))}
            style="max-width: 250px;"
          >
            <option value="0">All Months (Full Year)</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={i + 1}>{MONTHS_LONG[i]}</option>
            ))}
          </select>
        </div>
      )}
      <button
        class={styles.btnPrimary}
        onclick={handleGenerate}
        disabled={reportLoading() !== null}
        style="margin-top: 8px;"
      >
        {reportLoading() ? 'Generating...' : 'Generate PDF Report'}
      </button>
    </>
  )
}

// ── Inline icon set (stroke-based, inherit currentColor; sized by container CSS) ──
function Svg(props: { children: JSX.Element }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {props.children}
    </svg>
  )
}

// Rail (navigation) icons — reuse the approved mockup's paths.
const IconGeneral = () => (
  <Svg>
    <path d="M4 6h16M4 12h16M4 18h16" />
    <circle cx="8" cy="6" r="2" fill="currentColor" stroke="none" />
    <circle cx="16" cy="12" r="2" fill="currentColor" stroke="none" />
    <circle cx="9" cy="18" r="2" fill="currentColor" stroke="none" />
  </Svg>
)
const IconExports = () => (
  <Svg>
    <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
const IconBilling = () => (
  <Svg>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M3 10h18" />
  </Svg>
)
const IconApi = () => (
  <Svg>
    <path d="M8 4l-4 8 4 8M16 4l4 8-4 8" />
  </Svg>
)
const IconAbout = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </Svg>
)

// Card-header (halo) + action icons — semantic, theme-agnostic.
const IconSun = () => (
  <Svg>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5.6 5.6l2 2M16.4 16.4l2 2M18.4 5.6l-2 2M7.6 16.4l-2 2" />
  </Svg>
)
const IconInstall = () => (
  <Svg>
    <path d="M12 3v12" />
    <path d="M7 10l5 5 5-5" />
    <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
const IconCoin = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 6.5v11" />
    <path d="M15 9.3a3.4 3 0 00-3-1.3c-1.7 0-3 .9-3 2s1.3 2 3 2 3 .9 3 2-1.3 2-3 2a3.4 3 0 01-3-1.3" />
  </Svg>
)
const IconPin = () => (
  <Svg>
    <path d="M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Svg>
)
const IconDatabase = () => (
  <Svg>
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
    <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
  </Svg>
)
const IconMail = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </Svg>
)
const IconFileText = () => (
  <Svg>
    <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V8z" />
    <path d="M14 3v5h5M8 13h8M8 17h5" />
  </Svg>
)
const IconImage = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15-5-5L5 21" />
  </Svg>
)
const IconDownload = () => (
  <Svg>
    <path d="M12 3v12" />
    <path d="m7 11 5 4 5-4" />
    <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
const IconUsers = () => (
  <Svg>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 20a5.5 5.5 0 0111 0" />
    <path d="M16 5.2a3.2 3.2 0 010 6M17.5 20a5.5 5.5 0 00-3-4.9" />
  </Svg>
)
const IconTerminal = () => (
  <Svg>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="m7 9 3 3-3 3M13 15h4" />
  </Svg>
)
const IconCheck = () => (
  <Svg>
    <path d="M5 12l5 5L20 7" />
  </Svg>
)
const IconSend = () => (
  <Svg>
    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
  </Svg>
)
const IconBell = () => (
  <Svg>
    <path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M10 21a2 2 0 004 0" />
  </Svg>
)
const IconX = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)

/**
 * Shared card header: halo icon + title, an optional info tip after the title and an optional move
 * tag. There is no description line: a card's title and its controls say what it is for, and an
 * explanation that still matters goes in `info`. The tip overhangs because the title line is
 * centred against the 36 px halo, with the card's padding above and the head's margin below.
 */
function CardHead(props: {
  icon: JSX.Element
  title: string
  info?: { text: string; testId: string }
  tag?: string
}) {
  return (
    <div class={styles.cardHead}>
      <span class={styles.halo}>{props.icon}</span>
      <div class={styles.cardHeadText}>
        <div class={styles.cardHeadTitleRow}>
          <h2 class={styles.cardHeadTitle}>{props.title}</h2>
          <Show when={props.info}>
            {(info) => (
              <InfoTip
                text={info().text}
                label={`About ${props.title}`}
                testId={info().testId}
                overhang
              />
            )}
          </Show>
        </div>
      </div>
      <Show when={props.tag}>
        <span class={styles.moveTag}>{props.tag}</span>
      </Show>
    </div>
  )
}

/** What a failed checkout or test email says when the answer brought no words of its own. */
const CHECKOUT_FAILED = "Couldn't start checkout. Try again."
const TEST_EMAIL_FAILED = "Couldn't send the test email. Try again."

/** Why the active profile's household checkbox cannot be cleared. Shown on hover and read by screen readers. */
const HOUSEHOLD_LOCKED_HINT =
  'This is your active profile, so it is always included: new transactions, categories and accounts are saved to it. To change it, switch profiles in the profile menu.'

/** Said when a backup was not restored and the runtime gave no words of its own. */
const RESTORE_FAILED =
  "Couldn't restore that backup. Check it's a backup file Token Circles saved. Your data is as it was."

export default function Settings() {
  // Initialize from the saved setting (default EUR) so the dropdown reflects reality,
  // not a hardcoded USD that mismatches how amounts actually render.
  const [localCurrency, setLocalCurrency] = createSignal(getLocalCurrency())
  const currencyForm = createBaseCurrencyForm({
    stored: localCurrency,
    onChanged: setLocalCurrency,
  })
  const [darkMode, setDarkMode] = createSignal(false)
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
  } | null>(null)
  // Settings tabs: General / Exports / Billing / About. Billing is server-mode only; About is
  // always available. The rail renders visibleTabs(); each card group is gated by activeTab().
  const [activeTab, setActiveTab] = createSignal<SettingsTab>('general')
  const tabs: Array<{ id: SettingsTab; label: string; icon: () => JSX.Element }> = [
    { id: 'general', label: 'General', icon: IconGeneral },
    { id: 'exports', label: 'Exports', icon: IconExports },
    { id: 'api', label: 'API access', icon: IconApi },
    { id: 'billing', label: 'Billing', icon: IconBilling },
    { id: 'about', label: 'About', icon: IconAbout },
  ]
  // getStorageMode(), not the local storageMode() signal: that one is the dropdown's DRAFT and
  // flips before Apply, while apiFetch keeps routing by the committed mode. Showing the tab on
  // the draft would offer token creation that still answers from IndexedDB. Applying reloads
  // the page, so reading this non-reactively is enough.
  const visibleTabs = (): typeof tabs => tabs.filter((t) => isTabVisible(t.id, getStorageMode()))

  // Honor a cross-component request to open a specific tab (e.g. ProfileModal → Billing),
  // then consume it so re-entering Settings later does not force the tab again.
  createEffect(() => {
    const requested = settingsTab()
    if (requested) {
      // Honor it only if the tab is actually available in this storage mode — otherwise the
      // user lands on a tab that is not in the rail, with no obvious way back.
      if (isTabVisible(requested, getStorageMode())) setActiveTab(requested)
      setSettingsTab(null)
    }
  })

  // Also honor `#settings?tab=<id>` deep-links (e.g. from household invite emails or Activity),
  // consuming `tab` once so switching tabs later and reloading does not snap back.
  const applyTabFromHash = () => {
    const tab = takeHashParam('settings', 'tab') as SettingsTab | null
    if (
      tab &&
      (tab === 'general' ||
        tab === 'exports' ||
        tab === 'api' ||
        tab === 'billing' ||
        tab === 'about') &&
      isTabVisible(tab, getStorageMode())
    ) {
      setActiveTab(tab)
    }
  }
  onMount(() => {
    applyTabFromHash()
    window.addEventListener('hashchange', applyTabFromHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', applyTabFromHash)
    })
  })

  // Keep the General tab visible when the guided tour highlights appearance, currency, or storage.
  createEffect(() => {
    if (!spotlightActive()) return
    const sel = tourSteps()[spotlightStep()]?.targetSelector
    if (
      (sel === '[data-tour="settings-theme"]' ||
        sel === '[data-tour="settings-currency"]' ||
        sel === '[data-tour="settings-storage"]') &&
      activeTab() !== 'general'
    ) {
      setActiveTab('general')
    }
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
  // Real tier name (the per-tier webhook stores 'basic'/'advanced'/'ultimate'; 'premium' is legacy).
  const planLabel = (p: string | undefined): string => {
    if (p === 'basic') return 'Basic'
    if (p === 'advanced' || p === 'premium') return 'Advanced'
    if (p === 'ultimate') return 'Ultimate'
    return 'Free'
  }
  const fmtBillingDate = (iso: string | null | undefined): string =>
    iso ? formatMoment(iso, { time: false }) : ''
  // One-line plan status for the billing card. Canceled-but-not-yet-expired and past-due get their
  // own colour/message; otherwise show the tier (and renewal date for an active paid plan).
  const billingStatusLine = (): { color: string; text: string } => {
    const b = billing()
    const confirming = billingConfirming()
    if (confirming) return { color: 'var(--text-secondary)', text: confirming }
    if (!b || b.plan === 'free')
      return { color: 'var(--text-secondary)', text: "You're on the Free plan." }
    const name = planLabel(b.plan)
    // A comped plan was granted directly (support, or testing on dev) and has no Stripe
    // subscription behind it. Say so plainly: nothing is being charged, and there is no card to
    // update, so the usual renewal wording would be a small lie.
    if (b.status === 'comped')
      return {
        color: 'var(--text-secondary)',
        text: `You're on the ${name} plan, granted — no payment method attached${
          b.renews_at ? `, until ${fmtBillingDate(b.renews_at)}` : ''
        }.`,
      }
    if (b.cancel_at_period_end)
      return {
        color: 'var(--warning-text)',
        text: `Your ${name} plan is canceled — you keep access until ${fmtBillingDate(b.renews_at)}, then move to Free.`,
      }
    if (b.status === 'past_due')
      return {
        color: 'var(--danger-text)',
        text: `Your ${name} plan payment is past due — update your card to keep access.`,
      }
    // Which interval, now that the status route returns it. Worth saying: monthly and annual are
    // the same tier at different prices, so "the Basic plan" alone left the one number a person
    // actually wants to check — what comes off the card, and how often — nowhere on the page.
    // Omitted rather than guessed for a row that predates migration 0025 and has no interval yet.
    const billed =
      b.interval === 'annual'
        ? ', billed annually'
        : b.interval === 'monthly'
          ? ', billed monthly'
          : ''
    return {
      color: 'var(--text-secondary)',
      text: `You're on the ${name} plan${billed}${b.renews_at ? ` — renews ${fmtBillingDate(b.renews_at)}` : ''}.`,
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
      setBilling(data)
      setCurrentPlan(data?.plan ?? null)
      return data
    } catch {
      setBilling(null)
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
      if (!res.ok) throw new ApiError(res.status, data?.error || CHECKOUT_FAILED)
      // Taken, with its answer broken on the way: no failure. A plan change shows once Stripe
      // confirms it; a first plan's payment page was in that answer, so the slow words say to
      // choose it again (that answers "already on" for a change that went through).
      if (data === null) {
        await awaitBillingActivation({
          expected: plan,
          expectedInterval: interval,
          pending: 'Updating your plan…',
          done: (name) => `Switched to the ${name} plan.`,
          slow: "Token Circles didn't send the next step back. If your plan doesn't show here in a minute, reload and choose it again.",
        })
        return
      }
      if (data.url) {
        // Leave the button reading "Redirecting…" — the page is on its way out, and flipping it
        // back to "Upgrade" mid-navigation looks like the click did nothing.
        leaving = true
        window.location.href = data.url
        return
      }
      if (data.changed === false) {
        toast(`You're already on the ${planLabel(plan)} plan.`, 'info')
        return
      }
      await awaitBillingActivation({
        expected: plan,
        expectedInterval: interval,
        pending: data.resumed ? 'Restarting your plan…' : 'Updating your plan…',
        // Choosing a plan after cancelling lifts the cancellation, and that is the part worth
        // saying out loud -- it is the thing they would otherwise reload the page to check.
        done: (name) =>
          data.resumed
            ? `Back on the ${name} plan — it will renew, not end.`
            : `Switched to the ${name} plan.`,
        slow: 'Plan changed. It will show here once Stripe confirms it — reload if it does not.',
      })
    } catch (e) {
      toast(plainMessage(e, CHECKOUT_FAILED), 'error')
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
      if (res.ok && data.url) window.location.href = data.url
      else throw new ApiError(res.status, data.error || failMsg)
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
      setAccountEmail(data?.email ?? '')
      setPendingTaken(false)
    } catch {
      setNotif(null)
    }
  }
  // The address and the switches, saved together on the form kit (notificationsForm.ts): a refused
  // address is marked under the field.
  const notifForm = createNotificationsForm({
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
      toast(`Link sent again to ${data.pendingEmail ?? notif()?.pendingEmail}.`, 'success')
    } catch (e) {
      toast(plainMessage(e, 'Could not send the link. Try again.'), 'error')
    } finally {
      setEmailChangeBusy(false)
    }
  }
  // "Send me reminders again": the one way to lift an unsubscribe by link. The Worker refuses it
  // while the saved switches would send nothing, and that refusal shows in the line.
  const [resubscribeBusy, setResubscribeBusy] = createSignal(false)
  const [resubscribeError, setResubscribeError] = createSignal<string | null>(null)
  const resubscribe = async () => {
    setResubscribeBusy(true)
    setResubscribeError(null)
    try {
      const res = await apiFetch('/api/notifications/resubscribe', {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) throw await apiErrorFrom(res)
      setNotif((n) => (n ? { ...n, unsubscribed: false } : n))
      toast('Reminder mails are back on.', 'success')
    } catch (e) {
      setResubscribeError(plainMessage(e, "Couldn't turn reminder mails back on. Try again."))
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
          ? `Email change canceled. Your account keeps ${accountEmail()}.`
          : 'Email change canceled.',
        'success'
      )
    } catch (e) {
      toast(plainMessage(e, 'Could not cancel the change. Try again.'), 'error')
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
      if (!res.ok) throw new ApiError(res.status, data.error || TEST_EMAIL_FAILED)
      toast(
        data.skipped
          ? 'Email is not configured on the server yet (no-op in dev).'
          : type === 'spending'
            ? 'Spending-report preview sent — check your inbox.'
            : type === 'budget'
              ? 'Budget-alert preview sent — check your inbox.'
              : type === 'bills'
                ? 'Bills-reminder preview sent — check your inbox.'
                : 'Test email sent — check your inbox.',
        data.skipped ? 'info' : 'success'
      )
    } catch (e) {
      toast(plainMessage(e, TEST_EMAIL_FAILED), 'error')
    } finally {
      setNotifBusy(false)
    }
  }

  // Load saved settings
  onMount(() => {
    const savedCurrency = getLocalCurrency()
    setLocalCurrency(savedCurrency)
    currencyForm.reset({ currency: savedCurrency })
    // localStorage was the historical source of truth. Establish that value in the
    // active storage engine once; if the profile already has a locked base currency,
    // use the persisted value instead of silently relabelling historical amounts.
    void apiPut('/api/settings', { currency: savedCurrency }).catch(async () => {
      try {
        const settings = await apiGet<{ currency?: string }>('/api/settings')
        if (settings.currency) {
          setLocalCurrency(settings.currency)
          currencyForm.reset({ currency: settings.currency })
        }
      } catch {
        // Keep the local value when settings are temporarily unavailable.
      }
    })

    const isDark = theme.isDark()
    setDarkMode(isDark)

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
    const billingParams = new URLSearchParams(window.location.search)
    const billingParam = billingParams.get('billing')
    if (billingParam === 'success' || billingParam === 'cancel') {
      setActiveTab('billing')
      // The success toast used to fire here, before anything had been read back — it announced an
      // activation we had not seen. confirmBillingActivation says it once it is true. `plan` is
      // the tier checkout was for (billing.ts puts it on success_url); absent on links made
      // before that shipped, which billingActivated handles.
      if (billingParam === 'success')
        void awaitBillingActivation({
          expected: billingParams.get('plan'),
          expectedInterval: billingParams.get('interval'),
          pending: 'Confirming your subscription with Stripe…',
          done: (name) => `${name} plan activated.`,
          slow: 'Payment received. Your plan will appear here once Stripe confirms it — reload if it does not.',
        })
      else toast('Checkout canceled.', 'info')
      window.history.replaceState({}, '', window.location.pathname + window.location.hash)
    }

    // Returning from Stripe (browser-back / bfcache restore) can leave a CTA stuck on "Redirecting…";
    // clear the redirect state whenever this page is shown again.
    const clearBillingBusy = () => setBillingBusyKey(null)
    window.addEventListener('pageshow', clearBillingBusy)
    onCleanup(() => {
      window.removeEventListener('pageshow', clearBillingBusy)
    })
  })

  // Sync local currency changes
  createEffect(() => {
    localStorage.setItem('localCurrency', localCurrency())
  })

  // Handle storage type change
  const handleStorageModeChange = (event: Event) => {
    const target = event.target as HTMLSelectElement
    const newMode = target.value as 'serverless' | 'self-hosted'

    setMigrateDataEnabled(false)
    setLocalStorageMode(newMode)
    setShowStorageWarning(true)
  }

  // Apply storage type with optional data migration
  const applyStorageMode = async () => {
    setMigrating(true)
    try {
      if (migrateDataEnabled()) {
        const result = await migrateData(storageMode())
        if (!result.success) {
          toast(`Migration failed: ${result.error || 'Unknown error'}`, 'error')
          setMigrating(false)
          return
        }
      } else {
        await apiFetch('/api/storage-mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ mode: storageMode() }),
        })
        setStorageMode(storageMode())
      }

      setShowStorageWarning(false)
      toast(
        `Database switched to ${storageMode() === 'serverless' ? 'browser storage' : 'cloud storage'} successfully.`,
        'success'
      )
      window.location.reload()
    } catch (error) {
      console.error('Failed to switch storage:', error)
      toast('Failed to switch storage mode.', 'error')
    } finally {
      setMigrating(false)
    }
  }

  const [csvExporting, setCsvExporting] = createSignal<string | null>(null)
  const [exportFormat, setExportFormat] = createSignal('csv')
  const [prettyPrintJson, setPrettyPrintJson] = createSignal(true)
  const [restoringBackup, setRestoringBackup] = createSignal(false)
  let restoreBackupInput: HTMLInputElement | undefined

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
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `finance-backup-all-profiles-${localToday()}.json`
      a.click()
      URL.revokeObjectURL(url)

      // A receipt whose stored file has gone missing no longer fails the whole export — but the
      // user has to be told, because the one thing a backup must never do is look complete when
      // it is not. Everything else in the file, including that receipt's transaction, is intact.
      const skipped = Number(response.headers.get('X-Backup-Skipped-Receipts') ?? 0)
      if (skipped > 0) {
        toast(
          `Backup saved, without ${skipped} receipt ${skipped === 1 ? 'file' : 'files'} whose stored image could not be read. Everything else is included.`,
          'warning'
        )
      }
    } catch {
      toast('Failed to export data', 'error')
    }
  }

  const handleCsvExport = async (type: string) => {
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
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${type}-${profileFileLabel()}-${localToday()}.${fmt}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      // A selection that takes in a profile shared as totals only: say why, not just that it failed.
      if (isTotalsOnlyRefusal(error)) toast(TOTALS_ONLY_REASON, 'info')
      else toast(`Failed to export ${type}`, 'error')
    } finally {
      setCsvExporting(null)
    }
  }

  const handleRestoreBackup = async (file: File) => {
    let data: ExportData
    try {
      data = JSON.parse(await file.text()) as ExportData
    } catch {
      toast('That file is not valid JSON.', 'error')
      return
    }

    const confirmed = await showConfirm(
      'Restore this backup? Every profile and all financial data in the current storage location will be replaced. Existing data remains unchanged if validation or restore fails.',
      { confirmText: 'Restore Backup', danger: true }
    )
    if (!confirmed) return

    setRestoringBackup(true)
    try {
      const adapter = await getStorageAdapter()
      const outcome = await adapter.importData(data)
      // A shared profile whose household is gone came back private, and a receipt can come back
      // without its file: say so once the page is back (restoreNotice.ts), since the reload clears
      // any toast shown now.
      keepRestoreNotice(outcome.profiles_made_private, outcome.receipts_without_file.length)
      toast('Backup restored successfully.', 'success')
      window.location.reload()
    } catch (error) {
      console.error('Backup restore failed:', error)
      // The runtime's own words when it refused the file (the Worker says what is wrong with it);
      // anything else, a reason the person can act on.
      toast(plainMessage(error, RESTORE_FAILED), 'error')
    } finally {
      setRestoringBackup(false)
    }
  }

  // What a restore just brought back private or without a file, said once after its reload.
  onMount(() => {
    const notice = takeRestoreNotice()
    if (notice) toast(notice, 'warning', { title: 'Backup restored' })
  })

  const handleReset = async () => {
    // This device's waiting entries go with it (core/eraseEverything.ts).
    await eraseEverything()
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
    const pid = profileId ? profileId.toString() : localStorage.getItem('currentProfileId') || '1'
    try {
      const res = await apiFetch(`/api/profiles/${pid}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) {
        const data = await res.json()
        toast(data.error || 'Failed to delete profile', 'error')
        return
      }

      // Deleted. What follows only picks the profile to open next: a read that fails here is no
      // failure of the delete, and the reload's start picks one itself.
      const currentProfileId = localStorage.getItem('currentProfileId') || '1'
      const profiles = (await apiFetch('/api/profiles', { credentials: 'include' })
        .then((answer) => (answer.ok ? answer.json() : []))
        .catch(() => [])) as Array<{ id: number }>

      if (currentProfileId === pid) {
        if (Array.isArray(profiles) && profiles.length > 0) {
          localStorage.setItem('currentProfileId', profiles[0].id.toString())
          localStorage.setItem('selectedProfileIds', JSON.stringify([profiles[0].id]))
        } else {
          localStorage.removeItem('currentProfileId')
          localStorage.removeItem('selectedProfileIds')
        }
      } else {
        const selected = localStorage.getItem('selectedProfileIds')
        if (selected) {
          try {
            const ids = JSON.parse(selected) as number[]
            const filtered = ids.filter((id) => id.toString() !== pid)
            localStorage.setItem('selectedProfileIds', JSON.stringify(filtered))
          } catch {
            // Ignore JSON parsing issues
          }
        }
      }
      window.location.reload()
    } catch {
      toast('Failed to delete profile', 'error')
    }
  }

  // Log viewer toggle state (reactive hash tracking)
  const [showLogs, setShowLogs] = createSignal(false)

  onMount(() => {
    const checkHash = () => setShowLogs(window.location.hash.includes('#logs'))
    checkHash()
    window.addEventListener('hashchange', checkHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', checkHash)
    })
  })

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
  const readStoredHouseholdIds = (): number[] => {
    const stored = localStorage.getItem('selectedProfileIds')
    return stored
      ? (JSON.parse(stored) as number[])
      : [parseInt(localStorage.getItem('currentProfileId') || '1', 10)]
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
    localStorage.setItem('selectedProfileIds', JSON.stringify(newIds))
    bumpProfileVersion()
  }

  const selectAllHousehold = () => {
    const all = allProfiles()
    setHouseholdIds(all.map((p) => p.id))
    localStorage.setItem('selectedProfileIds', JSON.stringify(all.map((p) => p.id)))
    bumpProfileVersion()
  }

  const clearHousehold = () => {
    const currentId = parseInt(localStorage.getItem('currentProfileId') || '1')
    setHouseholdIds([currentId])
    localStorage.setItem('selectedProfileIds', JSON.stringify([currentId]))
    bumpProfileVersion()
  }

  return (
    <div class={`page page-settings page-enter ${styles.settingsPage}`}>
      <div class={styles.pageHeader}>
        <h1 data-test-id="settings-header" data-tour="settings-header">
          Settings
        </h1>
      </div>
      <div class={styles.pageContent}>
        <div class={styles.layout}>
          <nav class={styles.rail} data-tour="settings-tabs" aria-label="Settings sections">
            <For each={visibleTabs()}>
              {(tab) => (
                <button
                  type="button"
                  class={styles.railBtn}
                  classList={{ [styles.railBtnActive]: activeTab() === tab.id }}
                  aria-current={activeTab() === tab.id ? 'page' : undefined}
                  title={tab.label}
                  data-test-id={`settings-tab-${tab.id}`}
                  onclick={() => setActiveTab(tab.id)}
                >
                  {tab.icon()}
                  <small class={styles.railCaption}>{tab.label}</small>
                </button>
              )}
            </For>
          </nav>

          <div class={styles.content}>
            {/* ─────────────── GENERAL ─────────────── */}
            <Show when={activeTab() === 'general'}>
              {/* Drawn only when this browser can actually install — see InstallAppButton, which
                  renders nothing rather than offering a button that could not work. */}
              <Show when={canOfferInstall()}>
                <div class={styles.card}>
                  <CardHead icon={<IconInstall />} title="Install as an app" />
                  <InstallAppButton />
                </div>
              </Show>
              <div class={styles.card} data-tour="settings-theme">
                <CardHead icon={<IconSun />} title="Appearance" />
                <div class={styles.row}>
                  <span class={styles.rowLabel}>Theme</span>
                  <span class={styles.segmented}>
                    <span>Light</span>
                    {/* The celestial brand switch — sun rides the orbit into a starry night. */}
                    <OrbitalToggle
                      id="setting-dark-mode"
                      checked={darkMode}
                      onChange={(v) => {
                        setDarkMode(v)
                        theme.setTheme(v ? 'dark' : 'light')
                      }}
                      aria-label="Dark mode"
                    />
                    <span>Dark</span>
                  </span>
                </div>
                <div class={styles.row}>
                  <span class={styles.rowLabelInfo}>
                    <span class={styles.rowLabel}>Keep the period bar in view</span>
                    <InfoTip
                      text="Pins the month control to the top while a page scrolls, so you can change period without scrolling back up."
                      label="About Keep the period bar in view"
                      testId="settings-sticky-period-info"
                      overhang
                    />
                  </span>
                  <OrbitalToggle
                    id="setting-sticky-period"
                    checked={stickyPeriodBar}
                    onChange={setStickyPeriodBar}
                    aria-label="Keep the period bar in view"
                  />
                </div>
                <div class={styles.row}>
                  <span class={styles.rowLabelInfo}>
                    <span class={styles.rowLabel}>Single-key shortcuts</span>
                    <InfoTip
                      text="N presses the add button, T adds a transaction and ? lists the shortcuts. Turn them off if you use speech input or keys get pressed by accident."
                      label="About Single-key shortcuts"
                      testId="settings-single-keys-info"
                      overhang
                    />
                  </span>
                  <OrbitalToggle
                    id="setting-single-keys"
                    checked={singleKeyShortcuts}
                    onChange={setSingleKeyShortcuts}
                    aria-label="Single-key shortcuts"
                  />
                </div>
              </div>

              <div class={styles.card} data-tour="settings-currency">
                <CardHead icon={<IconCoin />} title="Base Currency" />
                <form class={styles.currencyForm} {...currencyForm.attrs}>
                  <FormNotice form={currencyForm} />
                  <Field
                    form={currencyForm}
                    name="currency"
                    label="Base currency"
                    labelClass={styles.visuallyHidden}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={styles.formControl}
                        data-test-id="settings-currency-select"
                        onChange={(event) => {
                          currencyForm.choose(event.currentTarget.value)
                        }}
                        disabled={currencyForm.submitting()}
                      >
                        {/* Each option says whether it is the one chosen: the select's own value is
                            set before its options are there to take it. */}
                        <For each={CURRENCY_OPTIONS}>
                          {(currency) => (
                            <option
                              value={currency.code}
                              selected={currency.code === currencyForm.values.currency}
                            >
                              {currency.name}
                            </option>
                          )}
                        </For>
                      </select>
                    )}
                  </Field>
                </form>
              </div>

              <div class={styles.card} data-test-id="settings-about-space">
                <CardHead
                  icon={<IconPin />}
                  title="About this space"
                  info={{
                    text: 'Each space keeps its own answers.',
                    testId: 'settings-about-space-info',
                  }}
                />
                {/* The answers are the owner's, and their reads are refused on a profile shared
                    as totals only: the reason and the way back instead of a failed load. */}
                <Show
                  when={!activeIsTotalsOnly()}
                  fallback={
                    <div
                      style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;"
                      data-test-id="about-space-totals-only"
                    >
                      <span style="font-size: 13px; color: var(--text-secondary);">
                        The owner shares totals only for this profile, so its answers stay with
                        them.
                      </span>
                      <SwitchToOwnProfile
                        class={styles.btnSecondary}
                        testId="about-space-totals-only-switch"
                      />
                    </div>
                  }
                >
                  {/* As View only the answers show and stay the owner's to change. */}
                  <Show when={activeIsViewOnly()}>
                    <div
                      style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px;"
                      data-test-id="about-space-view-only"
                    >
                      <span style="font-size: 13px; color: var(--text-secondary);">
                        The owner shares this profile as View only, so its answers are theirs to
                        change.
                      </span>
                      <SwitchToOwnProfile
                        class={styles.btnSecondary}
                        testId="about-space-view-only-switch"
                      />
                    </div>
                  </Show>
                  <WriteFieldset>
                    <AboutThisSpace />
                  </WriteFieldset>
                </Show>
              </div>

              <div class={styles.card} data-tour="settings-storage">
                <CardHead
                  icon={<IconDatabase />}
                  title="Storage"
                  tag="PDF reports moved to Exports"
                />
                <select
                  class={styles.formControl}
                  value={storageMode()}
                  onchange={handleStorageModeChange}
                  style="max-width: 340px;"
                >
                  <option value="self-hosted">Server (Cloud Database)</option>
                  <option value="serverless">Local (Browser Storage)</option>
                </select>
                {showStorageWarning() && storageMode() === 'serverless' && (
                  <div class={styles.warningBox}>
                    <strong>Switch to Local Mode</strong>
                    <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
                      Your data will be completely offline and stored in your browser's IndexedDB.
                      You will not be able to sync across devices unless you export/import manually.
                    </p>
                    <div class={styles.row}>
                      <span
                        class={styles.rowLabel}
                        style="font-size: 13px; color: var(--text-secondary);"
                      >
                        Migrate all profiles from cloud storage to this browser
                      </span>
                      <Toggle
                        checked={migrateDataEnabled}
                        onChange={(v) => setMigrateDataEnabled(v)}
                        aria-label="Migrate existing data to browser storage"
                      />
                    </div>
                    <button
                      class={styles.btnPrimary}
                      onclick={applyStorageMode}
                      disabled={migrating()}
                      style="margin-top: 12px;"
                    >
                      {migrating()
                        ? 'Migrating...'
                        : migrateDataEnabled()
                          ? 'Migrate & Switch'
                          : 'Switch to Local Mode'}
                    </button>
                  </div>
                )}
                {showStorageWarning() && storageMode() === 'self-hosted' && (
                  <div class={styles.warningBox}>
                    <strong>Switch to Server Mode</strong>
                    <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
                      Your data will be stored in your signed-in cloud account and can sync across
                      devices.
                    </p>
                    <div class={styles.row}>
                      <span
                        class={styles.rowLabel}
                        style="font-size: 13px; color: var(--text-secondary);"
                      >
                        Migrate all browser profiles to your cloud account
                      </span>
                      <Toggle
                        checked={migrateDataEnabled}
                        onChange={(v) => setMigrateDataEnabled(v)}
                        aria-label="Migrate existing browser data to cloud storage"
                      />
                    </div>
                    <button
                      class={styles.btnPrimary}
                      onclick={applyStorageMode}
                      disabled={migrating()}
                      style="margin-top: 12px;"
                    >
                      {migrating()
                        ? 'Migrating...'
                        : migrateDataEnabled()
                          ? 'Migrate & Switch'
                          : 'Switch to Server Mode'}
                    </button>
                  </div>
                )}
                {!showStorageWarning() && storageMode() === 'serverless' && (
                  <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
                    Local mode: your data stays in this browser and works offline.
                  </p>
                )}
                {!showStorageWarning() && storageMode() === 'self-hosted' && (
                  <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
                    Currently connected to cloud storage.
                  </p>
                )}
              </div>

              <Show when={storageMode() === 'self-hosted' && notif()}>
                <div class={styles.card}>
                  <CardHead icon={<IconMail />} title="Email reminders" />
                  <Show
                    when={emailAlertsLocked()}
                    fallback={
                      <p style="margin: 0 0 12px; color: var(--text-secondary); font-size: 13px;">
                        Requires a paid plan.
                      </p>
                    }
                  >
                    <p style="margin: 0 0 12px; color: var(--text-secondary); font-size: 13px;">
                      Email alerts are a Premium feature.{' '}
                      <button
                        onclick={() => setActiveTab('billing')}
                        style="background:none; border:none; padding:0; color:var(--primary-text); cursor:pointer; text-decoration:underline; font:inherit;"
                      >
                        See plans
                      </button>{' '}
                      to enable budget alerts and spending reports.
                    </p>
                  </Show>
                  <form
                    {...notifForm.attrs}
                    onSubmit={(event) => {
                      // A plan without email alerts can't save here, as the dimmed buttons say, so
                      // Enter in the address does nothing either.
                      if (emailAlertsLocked()) event.preventDefault()
                      else void notifForm.submit(event)
                    }}
                    data-test-id="settings-notifications-form"
                  >
                    <FormNotice form={notifForm} />
                    <div class={styles.formGroup}>
                      <Field
                        form={notifForm}
                        name="email"
                        label="Email address"
                        labelClass={styles.formLabel}
                      >
                        {(control) => (
                          <input
                            {...control}
                            class={styles.formControl}
                            type="email"
                            autocomplete="email"
                            data-test-id="settings-email-input"
                            value={notifForm.values.email}
                            onInput={(e) => notifForm.set('email', e.currentTarget.value)}
                            placeholder="you@example.com"
                            style="max-width: 340px;"
                          />
                        )}
                      </Field>
                      {/* Outside the plan-locked actions below: a change already waiting can always
                        be sent again or canceled. */}
                      <Show when={notif()?.pendingEmail}>
                        {(pending) => (
                          <div class={styles.pendingEmail} data-test-id="settings-email-pending">
                            <Show
                              when={!pendingTaken()}
                              fallback={
                                <p>
                                  Another account uses <strong>{pending()}</strong> now, so this
                                  change can't finish. Cancel it, or save a different address.
                                </p>
                              }
                            >
                              <p>
                                We sent a link to <strong>{pending()}</strong>. Your sign-in address
                                changes when you open it.
                              </p>
                            </Show>
                            <div class={styles.pendingEmailActions}>
                              <Show when={!pendingTaken()}>
                                <button
                                  type="button"
                                  class={styles.iconAction}
                                  data-test-id="settings-email-resend"
                                  onclick={() => void resendEmailChange()}
                                  disabled={emailChangeBusy()}
                                  title={`Send the link to ${pending()} again`}
                                >
                                  <IconSend />
                                  Send again
                                </button>
                              </Show>
                              <button
                                type="button"
                                class={styles.iconAction}
                                data-test-id="settings-email-cancel"
                                onclick={() => void cancelEmailChange()}
                                disabled={emailChangeBusy()}
                                title="Keep your current address and stop the link from working"
                              >
                                <IconX />
                                Cancel change
                              </button>
                            </div>
                          </div>
                        )}
                      </Show>
                    </div>
                    <Show when={notif()?.unsubscribed && !emailAlertsLocked()}>
                      <div
                        class={styles.remindersUnsubscribed}
                        data-test-id="settings-reminders-unsubscribed"
                      >
                        <p>
                          You turned reminder mails off with the unsubscribe link in one of them.
                        </p>
                        <Show when={resubscribeError()}>
                          {(message) => <p role="alert">{message()}</p>}
                        </Show>
                        <div class={styles.pendingEmailActions}>
                          <button
                            type="button"
                            class={styles.iconAction}
                            data-test-id="settings-reminders-resubscribe"
                            onclick={() => void resubscribe()}
                            disabled={resubscribeBusy()}
                            title="Start budget alerts, spending reports and bill reminders again, as your switches are saved"
                          >
                            <IconMail />
                            Send me reminders again
                          </button>
                        </div>
                      </div>
                    </Show>
                    {/* Outside the plan lock: every account gets the week-one mails. */}
                    <WeekOneMails
                      loaded={notif()!}
                      onSaved={(on) => setNotif((n) => (n ? { ...n, weekOneMails: on } : n))}
                    />
                    <div class={styles.row}>
                      <span class={styles.rowLabel}>Enable email notifications</span>
                      <Toggle
                        checked={() => notifForm.values.emailNotifications}
                        disabled={emailAlertsLocked()}
                        onChange={(v) => notifForm.set('emailNotifications', v)}
                        aria-label="Enable email notifications"
                      />
                    </div>
                    <div
                      class={`${styles.row} ${styles.rowSub}`}
                      style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
                    >
                      <span class={styles.rowLabel}>Budget alerts (weekly)</span>
                      <Toggle
                        checked={() => notifForm.values.budgetAlerts}
                        disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                        onChange={(v) => notifForm.set('budgetAlerts', v)}
                        aria-label="Budget alerts (weekly)"
                      />
                    </div>
                    <div
                      class={`${styles.row} ${styles.rowSub}`}
                      style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
                    >
                      <span class={styles.rowLabel}>Spending report (biweekly)</span>
                      <Toggle
                        checked={() => notifForm.values.spendingReport}
                        disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                        onChange={(v) => notifForm.set('spendingReport', v)}
                        aria-label="Spending report (biweekly)"
                      />
                    </div>
                    <div
                      class={`${styles.row} ${styles.rowSub}`}
                      style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
                    >
                      <span class={styles.rowLabel}>Upcoming bills (daily)</span>
                      <Toggle
                        checked={() => notifForm.values.billsReminders}
                        disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                        onChange={(v) => notifForm.set('billsReminders', v)}
                        aria-label="Upcoming bills (daily)"
                      />
                    </div>
                    <div
                      class={`${styles.row} ${styles.rowSub}`}
                      style={`opacity:${notifForm.values.emailNotifications && notifForm.values.billsReminders ? 1 : 0.5};`}
                    >
                      <span class={styles.rowLabel}>
                        Subscriptions too, and ask when one stops charging
                      </span>
                      <Toggle
                        checked={() => notifForm.values.billsSubscriptions}
                        disabled={
                          !notifForm.values.emailNotifications ||
                          !notifForm.values.billsReminders ||
                          emailAlertsLocked()
                        }
                        onChange={(v) => notifForm.set('billsSubscriptions', v)}
                        aria-label="Subscriptions in the bills email"
                        data-test-id="settings-bills-subscriptions"
                      />
                    </div>
                    <div
                      class={styles.actions}
                      style={emailAlertsLocked() ? 'opacity:0.55; pointer-events:none;' : undefined}
                    >
                      <SubmitButton
                        class={`${styles.iconAction} ${styles.iconActionPrimary}`}
                        busy={notifForm.submitting()}
                        data-test-id="settings-notifications-save"
                        title="Save notification settings"
                      >
                        <IconCheck />
                        Save
                      </SubmitButton>
                      <button
                        type="button"
                        class={styles.iconAction}
                        onclick={() => void sendTestEmail()}
                        disabled={notifBusy() || notifForm.submitting()}
                        title="Send a test email to check delivery"
                        aria-label="Send a test email to check delivery"
                      >
                        <IconSend />
                        Test
                      </button>
                      <button
                        type="button"
                        class={styles.iconAction}
                        onclick={() => void sendTestEmail('spending')}
                        disabled={notifBusy() || notifForm.submitting()}
                        title="Emails you the real spending report, built from your data, right now"
                        aria-label="Emails you the real spending report, built from your data, right now"
                      >
                        <IconFileText />
                        Spending
                      </button>
                      <button
                        type="button"
                        class={styles.iconAction}
                        onclick={() => void sendTestEmail('budget')}
                        disabled={notifBusy() || notifForm.submitting()}
                        title="Emails you the real budget alert, built from your data, right now"
                        aria-label="Emails you the real budget alert, built from your data, right now"
                      >
                        <IconBell />
                        Budget
                      </button>
                      <button
                        type="button"
                        class={styles.iconAction}
                        onclick={() => void sendTestEmail('bills')}
                        disabled={notifBusy() || notifForm.submitting()}
                        title="Emails you the real upcoming-bills reminder, built from your data, right now"
                        aria-label="Emails you the real upcoming-bills reminder, built from your data, right now"
                      >
                        <IconFileText />
                        Bills
                      </button>
                    </div>
                  </form>
                </div>
              </Show>
            </Show>

            {/* ─────────────── API ACCESS (server mode only) ─────────────── */}
            <Show when={activeTab() === 'api' && isTabVisible('api', getStorageMode())}>
              <div class={styles.card}>
                <CardHead
                  icon={<IconApi />}
                  title="Personal access tokens"
                  info={{
                    text: 'Connect Claude or another MCP client to this account. A token carries only the scopes you grant, and you can revoke it at any time.',
                    testId: 'settings-api-tokens-info',
                  }}
                />
                <ApiAccess />
              </div>
            </Show>

            <Show when={activeTab() === 'exports'}>
              <div class={styles.card}>
                <CardHead icon={<IconFileText />} title="PDF reports" />
                <Reports />
              </div>

              <div class={styles.card}>
                <CardHead
                  icon={<IconImage />}
                  title="Chart export"
                  info={{
                    text: 'The background of charts exported as PNG. Transparent works best on light backgrounds; White or Dark look the same wherever the image goes.',
                    testId: 'settings-chart-export-info',
                  }}
                />
                <div class={styles.formGroup}>
                  <label class={styles.formLabel}>Background</label>
                  <select
                    class={styles.formControl}
                    value={chartExportSettings().background}
                    onchange={(e) => {
                      const updated: ChartExportSettings = {
                        ...chartExportSettings(),
                        background: e.currentTarget.value as ChartExportSettings['background'],
                      }
                      setChartExportSettings(updated)
                      saveChartExportSettings(updated)
                    }}
                    style="max-width: 340px;"
                  >
                    <option value="transparent">Transparent</option>
                    <option value="white">White</option>
                    <option value="dark">Dark</option>
                    <option value="theme">Match Theme</option>
                  </select>
                </div>
              </div>

              <div class={styles.card}>
                <CardHead
                  icon={<IconUsers />}
                  title="Household view"
                  info={{
                    text: 'Combines the data of the profiles you tick here into one view.',
                    testId: 'settings-household-view-info',
                  }}
                />
                <Show
                  when={allProfiles().length > 0}
                  fallback={
                    <button class={styles.btnSecondary} onclick={loadHouseholdProfiles}>
                      Load Profiles
                    </button>
                  }
                >
                  <div style="margin-bottom: 12px; display: flex; gap: 8px;">
                    <button
                      class={styles.btnSecondary}
                      style="padding: 4px 12px; font-size: 12px;"
                      onclick={selectAllHousehold}
                    >
                      Select All
                    </button>
                    <button
                      class={styles.btnSecondary}
                      style="padding: 4px 12px; font-size: 12px;"
                      onclick={clearHousehold}
                    >
                      Clear
                    </button>
                  </div>
                  <div style="max-height: 200px; overflow-y: auto;">
                    <span id="household-locked-hint" hidden>
                      {HOUSEHOLD_LOCKED_HINT}
                    </span>
                    <For each={allProfiles()}>
                      {(profile) => (
                        <div
                          data-test-id={`household-profile-${profile.id}`}
                          title={
                            profile.id === lockedProfileId() ? HOUSEHOLD_LOCKED_HINT : undefined
                          }
                          style={{
                            display: 'flex',
                            'flex-wrap': 'wrap',
                            'align-items': 'center',
                            gap: '10px',
                            padding: '8px 0',
                            'border-bottom': '1px solid var(--border)',
                          }}
                        >
                          <label
                            style={{
                              display: 'flex',
                              'align-items': 'center',
                              gap: '10px',
                              cursor: profile.id === lockedProfileId() ? 'default' : 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              class={styles.checkbox}
                              checked={
                                householdIds().includes(profile.id) ||
                                profile.id === lockedProfileId()
                              }
                              disabled={profile.id === lockedProfileId()}
                              aria-describedby={
                                profile.id === lockedProfileId()
                                  ? 'household-locked-hint'
                                  : undefined
                              }
                              onchange={() => {
                                toggleHouseholdProfile(profile.id)
                              }}
                            />
                            <span
                              class={renamingRow(profile.id) ? styles.visuallyHidden : undefined}
                              style="font-size: 14px; color: var(--text);"
                            >
                              {profile.name}
                            </span>
                          </label>
                          <Show
                            when={renamingRow(profile.id)}
                            fallback={
                              <>
                                <button
                                  ref={editButtonRef(profile.id)}
                                  class={styles.iconBtn}
                                  onclick={() => {
                                    renameForm.open(profile)
                                  }}
                                  title="Rename profile"
                                  style="margin-left: auto; padding: 2px 6px; font-size: 11px; opacity: 0.6;"
                                >
                                  Edit
                                </button>
                                <Show when={profile.id === lockedProfileId()}>
                                  <span
                                    data-test-id="household-active-badge"
                                    style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--text-secondary);"
                                  >
                                    <svg
                                      width="11"
                                      height="11"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="2"
                                      aria-hidden="true"
                                    >
                                      <rect x="5" y="11" width="14" height="10" rx="2" />
                                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                                    </svg>
                                    Active
                                  </span>
                                </Show>
                              </>
                            }
                          >
                            <form
                              ref={(el) => {
                                // Opens in place: Escape cancels it only from inside it.
                                dialogFocus(el, {
                                  inPlace: true,
                                  onEscape: () => {
                                    closeRename(profile.id)
                                  },
                                })
                              }}
                              {...renameForm.attrs}
                              class={styles.householdRename}
                            >
                              <FormNotice form={renameForm} />
                              <div class={styles.householdRenameRow}>
                                <Field
                                  form={renameForm}
                                  name="name"
                                  label={`New name for ${profile.name}`}
                                  labelClass={styles.visuallyHidden}
                                  class={styles.householdRenameField}
                                >
                                  {(control) => (
                                    <input
                                      {...control}
                                      data-test-id="household-rename-input"
                                      value={renameForm.values.name}
                                      onInput={(e) => renameForm.set('name', e.currentTarget.value)}
                                      required
                                    />
                                  )}
                                </Field>
                                <SubmitButton
                                  class={styles.iconBtn}
                                  busy={renameForm.submitting()}
                                  unchanged={renameForm.unchanged()}
                                  style="padding: 2px 6px; font-size: 11px; color: var(--primary-text);"
                                >
                                  Save
                                </SubmitButton>
                                <button
                                  type="button"
                                  class={styles.iconBtn}
                                  onclick={() => {
                                    closeRename(profile.id)
                                  }}
                                  style="padding: 2px 6px; font-size: 11px; opacity: 0.6;"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          </Show>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
                <Show when={allProfiles().length > 0}>
                  <div style="margin-top: 16px;">
                    <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 8px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">
                      Household Overview
                    </div>
                    <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
                      <thead>
                        <tr style="border-bottom: 2px solid var(--border);">
                          <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                            Profile
                          </th>
                          <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                            Txns
                          </th>
                          <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                            Accts
                          </th>
                          <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                            Budgets
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={allProfiles().filter((p) => householdIds().includes(p.id))}>
                          {(profile) => (
                            <tr style="border-bottom: 1px solid var(--border);">
                              <td style="padding: 6px 8px; color: var(--text);">{profile.name}</td>
                              <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                                {profile.transaction_count ?? 0}
                              </td>
                              <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                                {profile.account_count ?? 0}
                              </td>
                              <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                                {profile.budget_count ?? 0}
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                      <tfoot>
                        <tr style="border-top: 2px solid var(--border); font-weight: 600;">
                          <td style="padding: 6px 8px; color: var(--text);">Total</td>
                          <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                            {allProfiles()
                              .filter((p) => householdIds().includes(p.id))
                              .reduce((sum, p) => sum + (p.transaction_count ?? 0), 0)}
                          </td>
                          <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                            {allProfiles()
                              .filter((p) => householdIds().includes(p.id))
                              .reduce((sum, p) => sum + (p.account_count ?? 0), 0)}
                          </td>
                          <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                            {allProfiles()
                              .filter((p) => householdIds().includes(p.id))
                              .reduce((sum, p) => sum + (p.budget_count ?? 0), 0)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </Show>
                <div style="margin-top: 24px; padding-top: 20px; border-top: 1px dashed var(--border);">
                  {/* The tip overhangs: 20 px of padding above the line and 12 px of margin below. Restore's
                      own confirmation says again that it replaces every profile. */}
                  <div style="font-size: 14px; color: var(--text); font-weight: 600; margin-bottom: 12px; display: flex; align-items: center; gap: 6px;">
                    <div style="width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                      <IconDownload />
                    </div>
                    <span>Export Household Data</span>
                    <InfoTip
                      text="A full backup includes every profile. Resource exports use the selected household. Restore replaces every profile in the current storage location."
                      label="About Export Household Data"
                      testId="settings-household-export-info"
                      overhang
                    />
                  </div>
                  <div style="margin-bottom: 12px; display: flex; align-items: center; gap: 8px;">
                    <label style="font-size: 13px; color: var(--text-secondary);">
                      Export Format:
                    </label>
                    <select
                      class={styles.formControl}
                      value={exportFormat()}
                      onchange={(e) => setExportFormat(e.currentTarget.value)}
                      style="max-width: 120px;"
                    >
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </select>

                    <Show when={exportFormat() === 'json'}>
                      <div style="margin-left: 16px; display: flex; align-items: center; gap: 8px;">
                        <span style="font-size: 13px; color: var(--text-secondary);">
                          Format JSON
                        </span>
                        <Toggle
                          checked={prettyPrintJson}
                          onChange={setPrettyPrintJson}
                          aria-label="Format JSON"
                        />
                      </div>
                    </Show>
                  </div>
                  <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                    <button class={styles.btnSecondary} onclick={handleExport}>
                      Export Full Backup (JSON)
                    </button>
                    <input
                      ref={restoreBackupInput}
                      type="file"
                      accept=".json,application/json"
                      style="display: none;"
                      onchange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ''
                        if (file) void handleRestoreBackup(file)
                      }}
                    />
                    <button
                      class={styles.btnSecondary}
                      onclick={() => restoreBackupInput?.click()}
                      disabled={restoringBackup()}
                    >
                      {restoringBackup() ? 'Restoring...' : 'Restore Backup'}
                    </button>
                    <Show when={!activeIsTotalsOnly()}>
                      {[
                        { type: 'transactions', label: 'Transactions' },
                        { type: 'categories', label: 'Categories' },
                        { type: 'budgets', label: 'Budgets' },
                        { type: 'accounts', label: 'Accounts' },
                        { type: 'loans', label: 'Loans' },
                        { type: 'recurring', label: 'Recurring' },
                      ].map(({ type, label }) => (
                        <button
                          class={styles.btnSecondary}
                          onclick={() => handleCsvExport(type)}
                          disabled={csvExporting() === type}
                        >
                          {csvExporting() === type
                            ? 'Exporting...'
                            : `${label} (${exportFormat().toUpperCase()})`}
                        </button>
                      ))}
                    </Show>
                  </div>
                  {/* The resource exports are single records, which a profile shared as totals
                      only keeps with its owner: the reason and the way back instead. */}
                  <Show when={activeIsTotalsOnly()}>
                    <div
                      style="margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;"
                      data-test-id="export-totals-only"
                    >
                      <span style="font-size: 13px; color: var(--text-secondary);">
                        {TOTALS_ONLY_REASON}
                      </span>
                      <SwitchToOwnProfile
                        class={styles.btnSecondary}
                        testId="export-totals-only-switch"
                      />
                    </div>
                  </Show>
                </div>
              </div>
              <HouseholdManager
                profiles={allProfiles()}
                onProfilesChanged={() => void loadHouseholdProfiles()}
              />
              <DangerZone
                profiles={appState.profiles.filter(isOwn)}
                onReset={handleReset}
                onDeleteProfile={handleDeleteProfile}
              />
            </Show>

            {/* ─────────────── BILLING (server mode only) ─────────────── */}
            <Show when={activeTab() === 'billing' && storageMode() === 'self-hosted'}>
              <div class={styles.card}>
                <CardHead icon={<IconBilling />} title="Plan & billing" />
                <p
                  style={`margin: 0 0 ${canManageBilling() ? '10px' : '16px'}; font-size: 13px; color: ${billingStatusLine().color};`}
                >
                  {billingStatusLine().text}
                </p>
                {/* The portal is where cancelling, switching plan and replacing a card all live,
                    and until now the only way to it was a button on one card in the grid below —
                    which competes with the Upgrade buttons beside it and is easy to read as one
                    more of them. Someone looking for "how do I cancel" reads the status line
                    first, so the way out belongs directly under it. */}
                <Show when={canManageBilling()}>
                  <p style="margin: 0 0 16px; font-size: 13px;">
                    <TokenOrbitLink
                      onClick={() =>
                        redirectToStripe(
                          '/api/billing/portal',
                          "Couldn't open the billing portal. Try again.",
                          'manage'
                        )
                      }
                      disabled={billingBusyKey() !== null}
                      busy={billingBusyKey() === 'manage'}
                      data-testid="billing-manage-link"
                    >
                      {billingBusyKey() === 'manage'
                        ? 'Redirecting…'
                        : 'Manage or cancel your subscription'}
                    </TokenOrbitLink>
                  </p>
                </Show>
                {/* Said here rather than discovered at the Stripe redirect: the checkout route
                    refuses an unconfirmed address, and finding that out after leaving the app is
                    the worst place to learn it. */}
                <Show when={billing()?.email_verification_required}>
                  <p
                    style="margin: 0 0 16px; font-size: 13px; color: var(--text-secondary);"
                    data-testid="billing-verify-email-notice"
                  >
                    Confirm your email address before subscribing — receipts, renewal notices and
                    the way back into your account all go there.{' '}
                    <ResendVerification
                      variant="inline"
                      data-testid="billing-resend-verification"
                    />
                  </p>
                </Show>
                <BillingPlans
                  currentPlan={() => billing()?.plan ?? 'free'}
                  configured={() => billing()?.configured ?? false}
                  availablePlans={() => billing()?.availablePlans ?? []}
                  comped={() => billing()?.status === 'comped'}
                  currentInterval={() => billing()?.interval}
                  upgradeBlockedReason={() =>
                    billing()?.email_verification_required === true
                      ? 'Upgrading is available once your email address is confirmed.'
                      : null
                  }
                  busyKey={billingBusyKey}
                  onUpgrade={(plan, interval) => void choosePlan(plan, interval)}
                  onManage={() =>
                    redirectToStripe(
                      '/api/billing/portal',
                      "Couldn't open the billing portal. Try again.",
                      'manage'
                    )
                  }
                />
              </div>
              <Show when={ACCOUNT_DELETION_ENABLED}>
                <div class={styles.card}>
                  <AccountDeletion />
                </div>
              </Show>
            </Show>

            {/* ─────────────── ABOUT (always available) ─────────────── */}
            <Show when={activeTab() === 'about'}>
              <div class={styles.card}>
                <CardHead icon={<IconAbout />} title="About" />
                <p style="margin: 0 0 0; font-size: 13px; color: var(--text-secondary);">
                  {accountInfo()?.email || accountInfo()?.username ? (
                    <>
                      Signed in as{' '}
                      <span style="color: var(--text); font-weight: 600;">
                        {accountInfo()!.email || accountInfo()!.username}
                      </span>
                      {accountInfo()!.auth_provider === 'google' ? ' (Google account)' : ''}
                    </>
                  ) : storageMode() === 'serverless' ? (
                    'Local mode — no account; data is stored in this browser only.'
                  ) : (
                    'Not signed in.'
                  )}
                </p>
                <Show when={accountInfo()?.email || accountInfo()?.username}>
                  <TwofaSettings />
                  <PasskeySettings />
                  <SignedInDevices />
                </Show>
                <div class={styles.formGroup} style="margin-top: 16px;">
                  <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button
                      class={styles.btnSecondary}
                      onclick={() => {
                        setPage('progress')
                      }}
                    >
                      Progress and badges
                    </button>
                    <button class={styles.btnSecondary} onclick={() => setShowChangelog(true)}>
                      View Changelog
                    </button>
                    <button class={styles.btnSecondary} onclick={() => setShowShortcuts(true)}>
                      Keyboard shortcuts
                    </button>
                    <button
                      class={styles.btnSecondary}
                      data-test-id="settings-run-onboarding"
                      onclick={() => {
                        startOnboarding()
                      }}
                    >
                      <svg
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                        style="vertical-align: -2px; margin-right: 6px;"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <circle cx="12" cy="12" r="2.6" />
                        <circle cx="19" cy="6" r="1.3" fill="currentColor" stroke="none" />
                      </svg>
                      Run setup wizard
                    </button>
                    <button
                      class={styles.btnSecondary}
                      data-test-id="settings-show-page-tours"
                      style="min-height: 44px;"
                      title="Brings back the tour button on every page, and starts every tour over"
                      onclick={() => {
                        resetAllTours()
                        toast('Every page has its tour button again.', 'success')
                      }}
                    >
                      <svg
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linejoin="round"
                        viewBox="0 0 24 24"
                        style="vertical-align: -2px; margin-right: 6px;"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <path d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z" />
                      </svg>
                      Show page tours again
                    </button>
                  </div>
                  <p style="margin-top: 8px; color: var(--text-secondary); font-size: 11px; font-family: monospace;">
                    v{displayVersion()} {__GIT_SHA__ !== 'unknown' ? `(${__GIT_SHA__})` : ''}
                    <Show when={updateAvailable() && serverVersion()}>
                      {' '}
                      — v{serverVersion()} available, loads on your next navigation
                    </Show>
                  </p>
                  <div style="margin-top: 12px;">
                    <SupportContact />
                  </div>
                  <div style="margin-top: 10px;">
                    <LegalLinks />
                  </div>
                </div>
              </div>

              <div class={styles.card}>
                <CardHead icon={<IconTerminal />} title="Diagnostics" />
                <button
                  class={styles.btnSecondary}
                  onclick={() => {
                    window.location.hash = showLogs() ? '#settings' : '#logs'
                  }}
                >
                  {showLogs() ? 'Hide Logs' : 'View Logs'}
                </button>
                <Show when={showLogs()}>
                  <div style="display: flex; justify-content: space-between; align-items: center; margin: 16px 0;">
                    <div style="font-size: 14px; font-weight: 600;">Application Logs</div>
                    <button
                      class={styles.btnSecondary}
                      style="padding: 4px 10px; font-size: 12px;"
                      onclick={() => (window.location.hash = '#settings')}
                    >
                      Close
                    </button>
                  </div>
                  <div style="max-height: 500px; overflow-y: auto;">
                    <LogViewer />
                  </div>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </div>

      <Show when={showChangelog()}>
        <ChangelogModal onClose={() => setShowChangelog(false)} />
      </Show>
    </div>
  )
}
