/**
 * Main App Component - Root component for the application
 */

import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  ErrorBoundary,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
  untrack,
} from 'solid-js'
import { Dynamic } from 'solid-js/web'
import AchievementsHost from './components/AchievementsHost'
import { BOOT } from './components/boot.messages'
import { ChunkBoundary } from './components/ChunkBoundary'
import ConfirmDialog from './components/ConfirmDialog'
import { CaughtBoundary } from './components/ErrorBoundary'
import { GlobalHeaderActions } from './components/GlobalUtility/GlobalHeaderActions'
import { LazyGlobalUtilityHost } from './components/GlobalUtility/lazyGlobalUtility'
import layoutStyles from './components/Layout.module.css'
import LinePaint from './components/LinePaint'
import LoadingOrbit from './components/LoadingOrbit'
import { OnDemand } from './components/OnDemand'
import { LazyOrbitAdd } from './components/OrbitAdd/lazyOrbitAdd'
import { LazyOrbitRail } from './components/OrbitRail/lazyOrbitRail'
import { drawerState, RailDrawer, RailHeld, RailStrip } from './components/OrbitRail/RailDrawer'
import { RailFailed } from './components/OrbitRail/RailFailed'
import { railMode } from './components/OrbitRail/railState'
import { BootFailure, OrbitBootScreen, stillLoading } from './components/OrbitSpinner'
import PageFailure from './components/PageFailure'
import profileStyles from './components/Profile.module.css'
import TotalsOnlyPage from './components/TotalsOnlyPage'
import { ReadOnlyPage, showReadOnlyNotice, ViewOnlyBanner } from './components/WriteGate'
import { api, toast, waitsForConfirmLink } from './core/api.js'
import {
  STORAGE_NEW_EVENT,
  STORAGE_OPENED_EVENT,
  STORAGE_UPGRADE_FAILED_EVENT,
  STORAGE_UPGRADING_EVENT,
} from './core/apiError'
import { EMAIL_UNCONFIRMED_EVENT } from './core/apiFetch'
import {
  activeProfileId,
  forgetProfile,
  keepProfilesIn,
  openProfile,
  profileOpenedHere,
  profileReadScope,
  setProfileSelection,
  storedProfileId,
  storedProfileSelection,
} from './core/apiProfileScope'
import {
  bumpProfileVersion,
  setCurrentProfile as setCurrentProfileStore,
  setIsAuthenticated as setIsAuthenticatedStore,
  setIsProfileModalOpen as setIsProfileModalOpenStore,
  setIsQuickAddOpen as setIsQuickAddOpenStore,
  setLoading,
  setPage,
  setProfiles as setProfilesStore,
  setShowDropdown as setShowDropdownStore,
  setSidebarCollapsed as setSidebarCollapsedStore,
  useAppState,
} from './core/appStore'
import { initVersionWatch } from './core/appVersion'
import { loadBillingPlan } from './core/billingStore'
import {
  holdPrefetchReload,
  isChunkLoadError,
  isChunkRecoveryInFlight,
  recoverFromChunkError,
} from './core/bootRecovery'
import { takeCardReturn } from './core/cardReturn'
import { pageHeld } from './core/confirmStore'
import { noteServerTrouble } from './core/connectivity'
import { initDataRevalidation } from './core/dataRevalidation'
import { entityVersion, invalidateEntity } from './core/dataVersions'
import {
  DEMO_PROFILE_NAME,
  getDemoTier,
  isExampleProfileName,
  leaveExamplesForAccount,
} from './core/demoMode'
import { isEditableTarget, isInMainNav } from './core/domFocus'
import {
  entryQueueOwner,
  entryQueueWrites,
  forgetEntryQueueOwner,
  keptEntryCount,
  lastEntryQueueOwner,
  prepareEntryQueue,
  setEntryQueueOwner,
  waitingEntriesOpen,
} from './core/entryQueue'
import { firstMonth, firstMonthComing, greetFirstVisit } from './core/firstMonth'
import { globalUtilityPanel } from './core/globalUtilityStore'
import { loadGround } from './core/ground'
import { dropRowsFromAddress, resolvePageFromHash } from './core/hashRoute.js'
import { navigateWithTransition, preloadPageTransition } from './core/lazyPageTransition'
import { describeFailure, withinTime } from './core/loadFailure'
import { logger } from './core/logger.js'
import { moneyAccounts } from './core/moneyAccounts'
import {
  maybeOfferOnboarding,
  onboardingOpen,
  onboardingOwnerFor,
  setOnboardingOwner,
} from './core/onboardingStore'
import { createOpenPages } from './core/openPages'
import {
  closeOrbitAdd,
  ORBIT_ADD_BUTTON_ID,
  orbitAddOpen,
  pressOrbitAdd,
  provideQuickEntry,
  setOrbitAddFailed,
} from './core/orbitAdd'
import { homeScreenNoticeWanted, watchOwnEntries } from './core/ownEntries'
import { PAGE_ADDS } from './core/pageAdds'
import { PageShown } from './core/pageShown'
import { offersPasskey } from './core/passkeyNudge'
import { SESSION_ITEM, signOut } from './core/pendingSignOut'
import { initPeriodSync, orbitOpen, stepPeriod } from './core/periodStore'
import { clearPlanIntent, setHighlightedPlan, storedPlanIntent } from './core/planIntent'
import { afterFirstPaintWhenIdle, prefetchParts, whenLoaded } from './core/prefetchOnIdle'
import {
  activeIsReadOnly,
  activeIsTotalsOnly,
  activeIsViewOnly,
  PROFILE_SELECT_EVENT,
  readOnlyReason,
} from './core/profileAccess'
import { freshProfileList, sharedProfileList } from './core/profileList'
import { createQuickEntryList } from './core/quickEntryLists'
import { reauthQuestion } from './core/reauth'
import { applyScreenTheme, screenOnRecord } from './core/screenTheme'
import { lockDocumentScroll } from './core/scrollLock'
import { SHARED_PROFILE } from './core/sharedProfile.messages'
import { setShowShortcuts, showShortcuts } from './core/shortcutsStore'
import { getLocalCurrency, openProfileCurrency, showCurrency } from './core/shownCurrency'
import { SIGN_OUT_REQUEST_EVENT } from './core/signOutRequest'
import { takeSignUpFirst } from './core/signUpFirst'
import { singleKey } from './core/singleKeys'
import { singleKeyShortcuts } from './core/singleKeySwitch'
import {
  setShowTourSelection,
  showTourSelection,
  spotlightActive,
  spotlightStep,
  tourSteps,
} from './core/spotlightStore'
import { getStorageMode } from './core/storage/storageFactory'
import { startAgainWhenStorageMoved } from './core/storageMovedElsewhere'
import { startTabSync, stopTabSync } from './core/tabSync'
import { pages as allPages } from './router.tsx'
import { dialogOpen } from './utils/dialogFocus'
import { handFocusOn } from './utils/returnFocus'
import type { SignedInAccount } from './core/api.js'
import type { FailureKind } from './core/loadFailure'
import type { QuickAccount, QuickCategory } from './core/quickEntryLists'
import type { Screen } from './core/screenTheme'
import type { PageName } from './router.tsx'
import type { Profile } from './types/models'

/**
 * How long the code of a screen that takes the app's place (sign-in, the setup wizard) may take to
 * arrive before it fails with LoadTimeoutError, which the crash screen says, instead of the boot
 * screen waiting for it for good. As long as a page's code gets (PAGE_CODE_DEADLINE_MS).
 */
const SCREEN_CODE_DEADLINE_MS = 30_000

/** What start-up waits for, as the boot screen says once it has waited a while (BOOT.waiting). */
type BootStep = 'session' | 'profiles' | 'device' | 'new' | 'upgrading'

/**
 * The failures of the profile read that hold start-up on the boot screen, saying why (BootFailure).
 * The rest open the app as before: offline does what an offline start does (#878), and a fault
 * that trying again cannot help shows where the profiles would be.
 */
const HOLDS_ACCOUNT_START: readonly FailureKind[] = [
  'unreachable',
  'timeout',
  'rate-limited',
  'server',
]
const HOLDS_LOCAL_START: readonly FailureKind[] = ['timeout', 'storage']

/** A page still loading: the loading mark, and once it has waited a while, words that say so. */
function PageLoading() {
  const slow = stillLoading()
  return (
    <div class={layoutStyles.pageLoader} data-page-loader="true" role="status">
      <Show when={!slow()} fallback={BOOT.pageStill}>
        <LoadingOrbit size={36} label={BOOT.loading} late />
      </Show>
    </div>
  )
}

// Loaded on demand: only a new account whose setup is not finished, a pristine local-first
// workspace, or a relaunch from the tour menu ever opens the wizard, so it stays out of the
// main chunk (core/onboardingStore.ts says when).
const OnboardingWizard = lazy(() =>
  withinTime(import('./components/onboarding/OnboardingWizard'), SCREEN_CODE_DEADLINE_MS)
)
// Dialogs drawn only once they open, and screens that take the app's place: none is on the first
// screen of a signed-in or local session, so each is a chunk of its own, drawn inside <OnDemand>.
// The dialogs a click opens are fetched once the first screen is painted (prefetchOnIdle.ts).
const ConfirmEmailScreen = lazy(() =>
  withinTime(import('./components/ConfirmEmailScreen'), SCREEN_CODE_DEADLINE_MS)
)
const KeyboardShortcutsModal = lazy(() => import('./components/KeyboardShortcutsModal'))
const LoginScreen = lazy(() =>
  withinTime(import('./components/LoginScreen'), SCREEN_CODE_DEADLINE_MS)
)
const ProfileModal = lazy(() => import('./components/ProfileModal'))
const ResetPassword = lazy(() =>
  withinTime(import('./components/ResetPassword'), SCREEN_CODE_DEADLINE_MS)
)
const Spotlight = lazy(() => import('./components/Spotlight'))
const TourSelectionModal = lazy(() => import('./components/TourSelectionModal'))
// The app's one offline indicator, which shows nothing while the connection holds: a chunk of its
// own, drawn inside <OnDemand> beside the first screen. The worker's install brings it in, so an
// offline start still says why nothing loads (src/shellChunks.ts).
const ConnectionNotice = lazy(() => import('./components/ConnectionNotice'))
// "Is it you?", asked before the account changes (core/reauth.ts, which loads its code first).
const ReauthDialog = lazy(() => import('./components/ReauthDialog'))
// The quick-entry adds waiting on this device, opened from the notice's Review (core/entryQueue.ts).
const WaitingEntriesDialog = lazy(() => import('./components/WaitingEntriesDialog'))
// The two quick-entry sheets: the Guided Orbit the add button opens, and the command bar ⌘K opens.
// Each is a chunk of its own, fetched once the first screen is painted and mounted as soon as it
// is in, so it is there, shut, before the first open and still slides in (mountedOnceIn below).
const GuidedOrbit = lazy(() => import('./components/GuidedOrbit'))
const CommandBar = lazy(() => import('./components/CommandBar'))
// Notices most starts never show, each a chunk of its own drawn inside <OnDemand>: the example
// data strip, only on a built-in example profile, and the address notices (a confirm link's answer, what a
// sign-in removed, a link that waits for its account). Those are drawn in either mode: a confirm
// link opened on a local-first device leaves it local-first, and the banner says what it did.
const ExampleDataBanner = lazy(() =>
  import('./components/ExampleDataBanner').then((m) => ({ default: m.ExampleDataBanner }))
)
// The offer of a passkey, on the start after a sign-in only (core/passkeyNudge.ts).
const PasskeyNudge = lazy(() => import('./components/PasskeyNudge'))
// The Home Screen notice, in a Safari tab on an iPhone or iPad only (core/ownEntries.ts).
const HomeScreenNotice = lazy(() => import('./components/HomeScreenNotice'))
const VerifyEmailBanner = lazy(() =>
  import('./components/VerifyEmailBanner').then((m) => ({ default: m.VerifyEmailBanner }))
)

/**
 * The pages made of single records. On a profile its owner shares with this person as totals only,
 * each shows TotalsOnlyPage in its place: the Worker refuses their reads there. Progress counts as
 * one: its badges, circles and advice are worked out from the profile's records. The Dashboard and
 * Analytics show the profile's totals. Settings keeps its two parts that belong to the profile
 * (About this space and the record exports) to the owner itself; the calculators read nothing.
 *
 * On a profile shared as View only each shows its records under ViewOnlyBanner, with every way to
 * change one taken off the page (components/WriteGate.tsx). Import is made only of changes, so
 * ReadOnlyPage stands in for it.
 */
const RECORD_PAGES: ReadonlySet<string> = new Set([
  'progress',
  'transactions',
  'budgets',
  'loans',
  'goals',
  'bills',
  'import',
  'accounts',
  'categories',
  'retirement',
  'housing',
  'counterparties',
  'people',
  'portfolio',
  'tags',
  'emergency',
  'transferReviews',
])

/** The offer of a passkey: asked once, as the shell is drawn, and only then does its code load. */
function PasskeyOffer() {
  const offered = offersPasskey()
  return (
    <Show when={offered}>
      <OnDemand optional>
        <PasskeyNudge />
      </OnDemand>
    </Show>
  )
}

export function App() {
  // Shared app store — replaces 12 inline signals
  const state = useAppState()
  // Server (self-hosted) mode requires a real session; client-only (serverless/demo) mode
  // never gates. Mode is fixed per load (a Settings change reloads the page).
  const serverMode = getStorageMode() === 'self-hosted'
  // A built-in example profile on a local-first device: the one place the example data strip
  // shows (ExampleDataBanner.tsx), so its chunk is fetched for nobody else.
  const onExampleData = () =>
    !serverMode && Boolean(state.currentProfile && isExampleProfileName(state.currentProfile.name))
  // Password-reset magic link (#reset-password?token=…). Rendered before the auth gate so it
  // works regardless of storage mode or session.
  const isResetRoute = window.location.hash.slice(1).split('?')[0] === 'reset-password'
  const activePage = () => state.page
  // The setup wizard covers the whole screen, as the example month does, and the document behind it
  // would still scroll under a wheel or a finger on it. Held for as long as one is open, and let go
  // when the App closes with it open.
  createEffect(() => {
    if (onboardingOpen() || firstMonth()) onCleanup(lockDocumentScroll())
  })
  // The person's first entry of their own in local-first: the browser is asked to keep the data,
  // and an iPhone's Safari tab hears about the Home Screen (core/ownEntries.ts).
  onCleanup(
    watchOwnEntries({
      localFirst: !serverMode,
      ownProfileOpen: () =>
        Boolean(state.currentProfile && !isExampleProfileName(state.currentProfile.name)),
      page: activePage,
    })
  )
  preloadPageTransition(activePage())
  // The quick-entry sheets mount once their chunk is in, or on their first open, whichever comes
  // first, and stay: mounted shut, a sheet fades in on its first open as on every other.
  const [orbitMounted, mountOrbit] = createSignal(false)
  const [commandBarMounted, mountCommandBar] = createSignal(false)
  // Once the first screen is painted: the drawn ground behind it (core/ground.ts), then the dialogs a
  // click opens, fetched before the click (core/prefetchOnIdle.ts), the add button's sheet first.
  let removeGround = () => {}
  onCleanup(() => {
    removeGround()
  })
  onCleanup(
    afterFirstPaintWhenIdle(() => {
      removeGround = loadGround()
      void prefetchParts([
        whenLoaded(GuidedOrbit, () => mountOrbit(true)),
        whenLoaded(CommandBar, () => mountCommandBar(true)),
        ProfileModal,
        TourSelectionModal,
        Spotlight,
        KeyboardShortcutsModal,
      ])
    })
  )
  const setActivePage = (
    p: PageName,
    opts?: { fromDrawer?: boolean; skipTransition?: boolean }
  ) => {
    if (p === activePage()) return
    navigateWithTransition(
      p,
      () => {
        setPage(p)
      },
      opts
    )
  }
  const _isLoading = () => state.loading
  const _setIsLoading = (v: boolean) => {
    setLoading(v)
  }
  const profiles = () => state.profiles as Profile[]
  const setProfiles = (p: Profile[]) => {
    setProfilesStore(p)
  }
  const currentProfile = () => state.currentProfile
  const setCurrentProfile = (p: Profile | null) => {
    setCurrentProfileStore(p)
  }
  // Every device shows a profile's amounts in the profile's own base currency. A profile with none
  // chosen yet keeps the one this tab shows, its own from then on (core/shownCurrency.ts).
  createEffect(() => {
    const currency = openProfileCurrency()
    if (currency) showCurrency(currency)
    else if (currency === null) showCurrency(untrack(getLocalCurrency))
  })
  const isAuthenticated = () => state.isAuthenticated
  const setIsAuthenticated = (v: boolean) => {
    setIsAuthenticatedStore(v)
  }
  // "Is it you?" is asked of the person signed in: with their session over, the question and the
  // request that waits for it are over too, before anyone signs in here again (core/reauth.ts).
  createEffect(() => {
    if (!isAuthenticated()) reauthQuestion()?.settle(false)
  })
  // What the boot screen waits for, and the start-up step that failed with its Try again
  // (startProfiles in onMount).
  const [bootStep, setBootStep] = createSignal<BootStep>(serverMode ? 'session' : 'device')
  // This tab upgrading its local data (core/storage/idb.ts): the boot screen says so at once, and
  // waits for it with no deadline. A reload would start the upgrade over.
  /** Start-up's step again once the database opens, after an upgrade that was held up. */
  let retryOnceOpen: (() => void) | undefined
  /** The failure that upgrade cleared, with its Try again, for if the upgrade stops partway. */
  let clearedForUpgrade: ReturnType<typeof bootFailure> = null
  const stopWaitingForOpen = () => {
    if (retryOnceOpen) window.removeEventListener(STORAGE_OPENED_EVENT, retryOnceOpen)
    retryOnceOpen = undefined
  }
  const onUpgrading = () => {
    setBootStep('upgrading')
    const failed = untrack(bootFailure)
    if (failed === null) return
    // An upgrade another tab held up (a storage failure on screen) has started now: its words go,
    // and so does its Reload, which would start the upgrade over. Start-up carries on once the
    // database is open, as that screen would have (STORAGE_OPENED_EVENT).
    setBootFailure(null)
    clearedForUpgrade = failed
    stopWaitingForOpen()
    retryOnceOpen = () => {
      stopWaitingForOpen()
      clearedForUpgrade = null
      failed.retry()
    }
    window.addEventListener(STORAGE_OPENED_EVENT, retryOnceOpen)
  }
  // That upgrade stopped partway (idb.ts): no open comes, and no request waits to say why, so the
  // failure screen comes back with why and its Try again. A request waiting says so itself.
  const onUpgradeFailed = (event: Event) => {
    const held = clearedForUpgrade
    if (held === null) return
    clearedForUpgrade = null
    stopWaitingForOpen()
    setBootStep(serverMode ? 'profiles' : 'device')
    setBootFailure({ ...held, error: (event as CustomEvent<unknown>).detail })
  }
  const onNew = () => {
    setBootStep('new')
  }
  window.addEventListener(STORAGE_NEW_EVENT, onNew)
  window.addEventListener(STORAGE_UPGRADING_EVENT, onUpgrading)
  window.addEventListener(STORAGE_UPGRADE_FAILED_EVENT, onUpgradeFailed)
  onCleanup(() => {
    window.removeEventListener(STORAGE_NEW_EVENT, onNew)
    window.removeEventListener(STORAGE_UPGRADING_EVENT, onUpgrading)
    window.removeEventListener(STORAGE_UPGRADE_FAILED_EVENT, onUpgradeFailed)
    stopWaitingForOpen()
  })
  const [bootFailure, setBootFailure] = createSignal<{
    error: unknown
    retry: () => void
    /** Signed in: sign out, for a way past a profile read that keeps failing. */
    signOut?: () => void
    /** After a Try again that failed too: open on the profile this device remembers. */
    openAnyway?: () => void
  } | null>(null)
  // A signed-in password account that waits for its confirm link, which sees Confirm your email
  // (ConfirmEmailScreen) instead of the app, and is not signed in to it. Null for every other
  // account.
  const [confirmGate, setConfirmGate] = createSignal<SignedInAccount | null>(null)
  const showDropdown = () => state.showDropdown
  const setShowDropdown = (v: boolean) => {
    setShowDropdownStore(v)
  }
  const isProfileModalOpen = () => state.isProfileModalOpen
  const setIsProfileModalOpen = (v: boolean) => {
    setIsProfileModalOpenStore(v)
  }
  const isQuickAddOpen = () => state.isQuickAddOpen
  const setIsQuickAddOpen = (v: boolean) => {
    setIsQuickAddOpenStore(v)
  }
  const sidebarCollapsed = () => state.sidebarCollapsed
  const setSidebarCollapsed = (v: boolean) => {
    setSidebarCollapsedStore(v)
  }
  // Touch-friendly quick entry (Guided Orbit), opened by the floating + button.
  const [isGuidedOpen, setIsGuidedOpen] = createSignal(false)
  // Both quick entries write to the active profile. On a profile shared with this person as View
  // only or Totals only, every way in (the add button, Ctrl/Cmd+K, N and T, a page's own button)
  // says why instead, with a press back to their own profile (components/WriteGate.tsx). The
  // Worker would refuse the save; this saves them filling in an entry first.
  const openQuickAdd = () => {
    if (activeIsReadOnly()) showReadOnlyNotice()
    else setIsQuickAddOpen(true)
  }
  const openGuided = () => {
    if (activeIsReadOnly()) showReadOnlyNotice()
    else setIsGuidedOpen(true)
  }
  // A page opens it too (core/orbitAdd.ts): e.g. the empty Transactions page.
  onCleanup(provideQuickEntry(openGuided))

  // What both quick entries offer an entry: the ACTIVE profile's categories and accounts, read
  // while one is open and again whenever the profile or that entity changes, newest answer wins.
  // An entry is written to the active profile, so a household-wide list offered rows the save
  // refused, and a list kept from before a switch offered the previous profile's. See
  // core/quickEntryLists.ts. Cloud mode needs a session before it can read (avoids a 401).
  const quickEntryOpen = () => isQuickAddOpen() || isGuidedOpen()
  createEffect(() => {
    if (isGuidedOpen()) mountOrbit(true)
  })
  createEffect(() => {
    if (isQuickAddOpen()) mountCommandBar(true)
  })
  // An entry that gets no answer waits on this device; what keeps it is brought in as one opens.
  createEffect(() => {
    if (quickEntryOpen()) prepareEntryQueue()
  })
  // Neither entry stays open on a profile the person may not change: a switch to one shuts an entry
  // left open on the profile before, and so would any way in that skipped the openers above.
  createEffect(() => {
    if (!activeIsReadOnly() || !quickEntryOpen()) return
    setIsQuickAddOpen(false)
    setIsGuidedOpen(false)
  })
  // The add fan and a quick entry are never open together: one opening shuts the fan, focus left
  // to the entry (core/orbitAdd.ts). The open fan keeps N and T to itself.
  createEffect(() => {
    if (quickEntryOpen()) closeOrbitAdd()
  })
  // A quick entry's save: said, with Undo, which deletes the row it made (core/entryQueueWrites.ts).
  const quickEntrySaved = (transaction: unknown) => {
    const id = (transaction as { id?: unknown } | null)?.id
    toast('Entry added', 'success', {
      ...(typeof id === 'number'
        ? {
            action: {
              label: 'Undo',
              onClick: () => {
                void entryQueueWrites().then((writes) => writes.removeSavedEntry(id))
              },
            },
          }
        : {}),
    })
    bumpProfileVersion()
  }
  const quickEntryReadable = () => !serverMode || isAuthenticated()
  // Each good read is kept on this device for the account the entry queue is for, so an offline
  // start still offers both lists and an entry can wait (core/quickEntryLists.ts).
  const quickCategories = createQuickEntryList<QuickCategory>({
    isOpen: quickEntryOpen,
    enabled: quickEntryReadable,
    track: () => [state.profileVersion, entityVersion('categories')],
    read: () => api.getCategories('active'),
    keep: { list: 'categories', owner: entryQueueOwner },
  })
  const quickAccounts = createQuickEntryList<QuickAccount>({
    isOpen: quickEntryOpen,
    enabled: quickEntryReadable,
    track: () => [state.profileVersion, entityVersion('accounts')],
    // A quick entry goes into an account money moves through, never a home or a car.
    read: async () => moneyAccounts(await api.getAccounts('active')),
    keep: { list: 'accounts', owner: entryQueueOwner },
  })

  // Keep-alive page mounting: pages stay mounted after first visit, hidden via CSS instead of
  // destroyed, until another profile opens (core/openPages.ts).
  const pageOpenFor = createOpenPages()

  // An App closed before its start-up answers (a test that ends, a remount) must leave the shared
  // stores to the App that is open: past each await, a closed one stops. That holds in the start-up
  // (onMount), in loadProfiles, and in the plan and setup reads the start-up sets off. Its late
  // answer once signed the next App's user back in after they had signed out. Its late profile list
  // wrote over the open App's list and chosen profile, and threw when it came after a test's page
  // was gone.
  let disposed = false
  onCleanup(() => {
    disposed = true
  })
  /** The account this tab started signed in to, or null (an offline start names none). */
  let signedInAccountId: number | null = null

  /**
   * Read the profile list. A failed read keeps the list and the selection as they are: it says
   * nothing about which profiles exist. It used to empty the list, which blanked the sidebar and
   * the header ("Not Logged In") until the next good read, and the repair below then dropped every
   * selected profile as gone. An App that closed while it waited leaves the list and the selection
   * to the App that is open. Resolves with the failure, for start-up to say why (startProfiles).
   */
  const loadProfiles = async (autoSelect = false): Promise<unknown> => {
    let data: Profile[]
    try {
      // Shared with every other reader of the list between the same two changes, Accounts for
      // one, so a reconnect reads it once (core/profileList.ts). Read afresh at the start of a
      // session (`autoSelect`: start-up, a local-first sign-out), and shared from there.
      data = await (autoSelect ? freshProfileList() : sharedProfileList())
    } catch (error) {
      return error ?? new Error('The profile list did not load')
    }
    if (disposed) return
    // Deduplicate profiles by ID (can happen after clear + reseed with stale state)
    const seen = new Set<number>()
    const unique = data.filter((p) => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    // One change, whatever of it the list brings: the pages are made anew once.
    batch(() => {
      takeProfiles(unique, autoSelect)
    })
  }

  const takeProfiles = (unique: Profile[], autoSelect: boolean) => {
    const readFor = profileReadScope()
    setProfiles(unique)

    // The profile this tab opens: at the start of a session the one it had before a reload, or the
    // last choice made in any tab, and from then on its own (core/apiProfileScope.ts). One that is not
    // in the list, deleted or given a new id in another tab, or no longer shared, gives way to the
    // first, and the header names it: the tab heard of the change when this list came in, and its
    // writes were refused until then. After a restore here it gives way to the one the restore
    // opened, which this list can bring in before the page reloads (storage/restoredProfile.ts).
    let moved = false
    if (unique.length > 0) {
      const shown = currentProfile()
      const wanted = autoSelect
        ? profileOpenedHere()
          ? activeProfileId()
          : storedProfileId()
        : (shown?.id ?? null)
      if (autoSelect || wanted !== null) {
        const open = unique.find((p) => p.id === wanted)
        const activeProfile = open ?? unique.find((p) => p.id === activeProfileId()) ?? unique[0]
        if (autoSelect || !open) {
          moved = !autoSelect
          if (moved) dropRowsFromAddress()
          // A start or a move, no choice: the last choice in localStorage stays another tab's if it
          // still names a profile that exists (core/apiProfileScope.ts keepProfilesIn).
          keepProfilesIn(
            unique.map((p) => p.id),
            { open: activeProfile.id }
          )
          setCurrentProfile(activeProfile)
        }
      }
    }
    // Refresh selected IDs after profile list changes (e.g., after data reset).
    // Kept, not only held in the signal: the request headers are built from this tab's own
    // selection (core/apiProfileScope.ts), not from this signal, so a selection that
    // getSelectedProfileIds() had to correct (a deleted profile, a stale id) would otherwise keep
    // being sent on every read. A repair, no choice: the last choice another tab made keeps its
    // pair whole, less the profiles that went (keepProfilesIn).
    const repaired = getSelectedProfileIds()
    setSelectedProfileIds(repaired)
    if (unique.length > 0)
      keepProfilesIn(
        unique.map((p) => p.id),
        { selection: repaired }
      )
    // The pages read again: for the profile this tab moved to, or without a ticked one that went.
    if (moved || (!autoSelect && profileReadScope() !== readFor)) bumpProfileVersion()
  }

  // Picking one profile makes it the whole selection (clears multi-select).
  const selectProfile = (profileId: number) => {
    applyProfileSelection([profileId])
  }

  const getSelectedProfileIds = (): number[] => {
    // This tab's selection, deduplicated (core/apiProfileScope.ts), kept to existing profiles.
    const ids = storedProfileSelection()
    if (ids.length > 0) {
      const existingIds = new Set(profiles().map((p) => p.id))
      const valid = ids.filter((id) => existingIds.has(id))
      if (valid.length > 0) return valid
    }
    // If no profiles exist at all, return empty — don't invent a nonexistent ID
    if (profiles().length === 0) return []
    const currentId = activeProfileId()
    const exists = profiles().some((p) => p.id === currentId)
    return exists ? [currentId] : [profiles()[0].id]
  }

  const [selectedProfileIds, setSelectedProfileIds] =
    createSignal<number[]>(getSelectedProfileIds())

  // Defensive dedup of profiles array before rendering.
  // The store may accumulate duplicates due to proxy/reconciliation edge cases.
  const uniqueProfiles = createMemo(() => {
    const seen = new Set<number>()
    return profiles().filter((p) => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
  })

  const toggleProfileSelection = (profileId: number) => {
    setSelectedProfileIds((prev) => {
      // Dedup in case of stale/corrupted localStorage
      const unique = [...new Set(prev)]
      const idx = unique.indexOf(profileId)
      if (idx !== -1) {
        // Deselect — but keep at least one
        if (unique.length <= 1) return unique
        return unique.filter((id) => id !== profileId)
      }
      return [...unique, profileId]
    })
  }

  /**
   * Apply a profile selection from the sidebar: the first id becomes the active profile, and the
   * whole list is the household. Every way of choosing — picking one profile, closing the dropdown,
   * clicking outside it, creating a profile — goes through here, so they cannot drift apart again.
   *
   * This moves where WRITES land (X-Profile-Id), so the displayed profile has to move with it.
   * Without the setCurrentProfile below, the header kept showing the old profile while new rows
   * were filed under ids[0] — the same class of split-brain that made a created category vanish.
   * The toggle got this in #575; the click-outside path kept its own copy and still had not.
   */
  const applyProfileSelection = (ids: number[]) => {
    // One change: the pages are made anew for the profile and its household at once
    // (core/openPages.ts), and none starts to read for a page that is about to go.
    batch(() => {
      setSelectedProfileIds(ids)
      if (ids.length > 0) {
        // Shallow-copy from profiles() to avoid store-proxy cross-reference (setting a proxy from
        // one store path as value at another path can cause spurious reactivity that briefly
        // corrupts the profiles list).
        const active = profiles().find((p) => p.id === ids[0])
        if (ids[0] !== activeProfileId()) dropRowsFromAddress()
        // This tab's, also after a reload, and the last choice, for a new tab (core/apiProfileScope.ts).
        openProfile(ids[0], ids)
        setCurrentProfile(active ? { ...active } : null)
      } else {
        setProfileSelection(ids)
      }
      setShowDropdown(false)
      bumpProfileVersion()
    })
  }

  // "Switch to <your profile>" on a page shown as totals only (TotalsOnlyPage) asks for a profile
  // through this event, and gets exactly what picking it in the profile menu does.
  const onProfileSelectRequest = (event: Event) => {
    const id = (event as CustomEvent<{ profileId?: unknown }>).detail?.profileId
    if (typeof id === 'number' && profiles().some((p) => p.id === id)) applyProfileSelection([id])
  }
  window.addEventListener(PROFILE_SELECT_EVENT, onProfileSelectRequest)
  onCleanup(() => {
    window.removeEventListener(PROFILE_SELECT_EVENT, onProfileSelectRequest)
  })

  const toggleDropdown = () => {
    if (state.showDropdown) applyProfileSelection(selectedProfileIds())
    else setShowDropdown(true)
  }
  // Create profile and Login can open from an item in this button's menu, gone by the time the
  // dialog shuts: focus goes back to the button, or to the phone drawer toggle when the drawer
  // closed first.
  let profileButton: HTMLButtonElement | undefined
  let mobileToggle: HTMLButtonElement | undefined

  // Settings > Household edits the household without choosing a profile: it writes the stored
  // selection and bumps profileVersion. Follow it. Otherwise the sidebar kept the old household,
  // and the next close of the dropdown wrote it back over the one the pages were reading. Not
  // while the dropdown is open, whose ticks wait here until it closes.
  createEffect(
    on(
      () => state.profileVersion,
      () => {
        if (!state.showDropdown && globalUtilityPanel() !== 'profile') {
          setSelectedProfileIds(getSelectedProfileIds())
        }
      },
      { defer: true }
    )
  )

  // Joining or leaving a household can add or remove shared profiles (e.g. accepting an invite
  // from the Activity bell while Settings is not open), and a profile can be added, renamed,
  // deleted or given a new base currency, here or in another tab (core/tabSync.ts hears those
  // from every tab of the owner). Reload profiles so the switcher updates without a full page
  // reload, and a tab whose open profile went opens one that exists (loadProfiles).
  createEffect(
    on(
      () => [entityVersion('households'), entityVersion('profiles')],
      () => {
        // Not before start-up opened a profile, nor once sign-out let it go: those read it afresh.
        if ((!serverMode || isAuthenticated()) && untrack(currentProfile) !== null) {
          void loadProfiles()
        }
      },
      { defer: true }
    )
  )

  const handleLogin = () => {
    // From demo (client-only) mode, "Sign in" means leaving the demo for a real account:
    // switch to server mode and reload into the full login gate (email/password + Google).
    if (!serverMode) {
      leaveExamplesForAccount()
      return
    }
    // Account mode shows the app only to a signed-in account (the sign-in screen otherwise), so
    // nobody here is asked to sign in: the account's own settings open instead.
    openAccountSettings()
  }

  /** Manage account, from the rail and the phone panel: Settings, Account. */
  const openAccountSettings = () => {
    window.location.hash = '#settings?tab=account'
  }

  /**
   * Sign out: the Worker forgets the session, and this tab forgets the account. `waitForServer`
   * false signs out here at once and lets the Worker's part finish on its own, for start-up's
   * failure screen, where the Worker is the thing not answering.
   */
  const handleLogout = async (waitForServer = true) => {
    // Written down before it is sent: the session cookie is cleared only by the Worker's answer, so
    // until one lands the next session check ends the session by its id and never shows it
    // (core/pendingSignOut.ts).
    const leaving = signOut().then((landed) => {
      if (!landed) logger.error('Sign-out not heard yet: the next session check ends it', {}, 'App')
    })
    if (waitForServer) await leaving
    // Signed out on purpose: entries still waiting stay for this account's next sign-in here, and
    // no account stands in for an offline start any more (core/entryQueue.ts).
    forgetEntryQueueOwner()
    // This tab and the last choice keep no profile of the account (core/apiProfileScope.ts).
    forgetProfile()
    setConfirmGate(null)
    setIsAuthenticated(false)
    setOnboardingOwner(onboardingOwnerFor(serverMode, null))
    startTabSync(onboardingOwnerFor(serverMode, null))
    setCurrentProfile(null)
    // The profile list was the signed-out account's: no reader may be handed it again. Bumped with
    // no profile open, so App's own reload of the list waits for the next start (above).
    invalidateEntity('profiles')
    // The list is the signed-out account's. A failed read no longer clears it (loadProfiles), so
    // sign-out does, before another account signs in on this tab.
    setProfiles([])
    // Client-only mode reloads its local/demo profiles; server mode falls back to the gate.
    if (!serverMode) {
      await loadProfiles(true)
    }
    setShowDropdown(false)
  }

  /**
   * Sign out from the app's own buttons. With quick entries still waiting on this device it asks
   * first (core/entryQueue.ts): kept for the next sign-in here, dropped, or not signed out.
   */
  const signOutAsked = async () => {
    // Every entry kept here, one on its first send included (core/entryQueueWrites.ts).
    if (keptEntryCount() > 0) {
      // The question is in the chunk that keeps the entries, loaded when the first one waited
      // (core/entryQueueWrites.ts). Should it not load, nothing is signed out unasked.
      const writes = await entryQueueWrites().catch(() => null)
      if (writes === null) {
        toast("Couldn't check the entries waiting on this device. Try signing out again.", 'error')
        return
      }
      if (!(await writes.confirmSignOutWithEntriesWaiting())) return
    }
    await handleLogout()
  }

  // Which screen is showing, for its theme; known once start-up has asked who is signed in.
  let screenKnown = false
  const screenNow = (): Screen => (serverMode && !isAuthenticated() ? 'signed-out' : 'app')
  createEffect(
    on(
      isAuthenticated,
      () => {
        if (screenKnown) applyScreenTheme(screenNow())
      },
      { defer: true }
    )
  )

  onMount(async () => {
    // Initialize logging system
    logger.init()

    // Password-reset link: <ResetPassword/> takes over the view; skip the profile/category
    // bootstrap below (irrelevant here and would 401 in server mode without a session).
    if (isResetRoute) {
      applyScreenTheme('signed-out')
      _setIsLoading(false)
      return
    }

    // Click-outside handler for profile dropdown
    const handleClickOutside = (e: MouseEvent) => {
      if (showDropdown()) {
        const target = e.target as HTMLElement
        if (!target.closest(`.${profileStyles.profileDropdown}`)) {
          applyProfileSelection(selectedProfileIds())
        }
      }
    }
    document.addEventListener('click', handleClickOutside)
    onCleanup(() => {
      document.removeEventListener('click', handleClickOutside)
    })

    // Everything below the first `await` in this async onMount runs OUTSIDE Solid's owner, so an
    // `onCleanup` down there is silently dropped and its listener is never removed. Three document
    // keydown handlers and two disposers were being registered that way — a leak per App mount,
    // and duplicated global key handlers whenever a mount happened without a page load (HMR, and
    // any test that mounts the shell more than once).
    //
    // This one `onCleanup` is registered synchronously, so the owner does track it; the post-await
    // code pushes its teardowns onto the list instead of calling `onCleanup` itself. Deliberately
    // NOT fixed by moving the async block below the listeners: that also moves `initPeriodSync`
    // ahead of the initial hash parse, which is a behaviour change this does not need.
    const lateTeardowns: Array<() => void> = []
    onCleanup(() => {
      for (const teardown of lateTeardowns.splice(0)) teardown()
    })

    // Past each await below, a closed App stops (`disposed`, above loadProfiles).
    // Local-first (serverless) mode has no account session: skip /api/auth/me so the app never
    // treats a local workspace as signed in (no Manage account or Logout without an account).
    const session = serverMode ? await api.sessionCheck() : null
    if (disposed) return
    const account = session?.kind === 'signed-in' ? session.account : null
    // Offline, with nothing answering, or with the Worker failing its own question (a 500, a 503),
    // nobody can say whether the session still holds: only a 401 or a 403 is signed out. A
    // browser that was on the app last time opens the app: the connection notice says why, every
    // page says so where its data would be, and start-up runs again once `/auth/me` answers
    // (startAgainOnceAnswered). One that was on the sign-in screen gets that screen, whose notice
    // says signing in needs a connection. Read before applyScreenTheme records this boot.
    const noAnswer = session?.kind === 'unanswered'
    const offlineSignedIn = noAnswer && screenOnRecord() === 'app'
    // The Worker answered with an error of its own: the connection notice says it is failing.
    if (session?.kind === 'unanswered') noteServerTrouble(session.why === 'server')
    // A password account whose address is not confirmed gets Confirm your email and none of the
    // loads below, which the Worker would refuse (EMAIL_UNCONFIRMED). Local-first never waits.
    const waiting = serverMode && account !== null && waitsForConfirmLink(account)
    if (waiting) setConfirmGate(account)
    const cardReturn = account !== null && !waiting ? takeCardReturn() : null
    if (cardReturn) {
      window.location.replace(`/${cardReturn}`)
      return
    }
    const loggedIn = serverMode && ((account !== null && !waiting) || offlineSignedIn)
    setIsAuthenticated(loggedIn)
    // Asks again until `/auth/me` answers, then starts again (core/startAgain.ts): a chunk of its
    // own, as it runs only after this start, and the worker's install brings it in for an offline
    // one (src/shellChunks.ts). Should it not load, the connection notice still says why.
    if (noAnswer) {
      void import('./core/startAgain').then(
        ({ startAgainOnceAnswered }) => startAgainOnceAnswered(offlineSignedIn, () => disposed),
        () => undefined
      )
    }
    // The theme follows the screen from here on: signed out (sign-in, Confirm your email) is dark
    // unless a theme was chosen, the app follows the system. theme-init.js stamped the same answer
    // before first paint from the screen recorded last time, so this changes nothing unless that
    // answer changed since (core/screenTheme.ts).
    screenKnown = true
    applyScreenTheme(screenNow())
    // Onboarding is decided per account: the signed-in one, or local-first's one local account.
    const accountId = account?.id ?? null
    signedInAccountId = loggedIn ? accountId : null
    setOnboardingOwner(onboardingOwnerFor(serverMode, loggedIn ? accountId : null))
    // The theme and the view of the badges chosen in Settings on another device, or chosen here and
    // not sent yet. In chunks of their own, and without them this device keeps its own until the
    // next start.
    if (loggedIn && !noAnswer) {
      const themes = import('./core/themeChoice')
      holdPrefetchReload(themes)
      void themes.then(
        ({ followAccountTheme }) => followAccountTheme(),
        () => undefined
      )
      const badges = import('./core/badgeChoice')
      holdPrefetchReload(badges)
      void badges.then(
        ({ followAccountBadges }) => followAccountBadges(),
        () => undefined
      )
    }
    startTabSync(onboardingOwnerFor(serverMode, loggedIn ? accountId : null))
    lateTeardowns.push(stopTabSync)
    // Whose quick entries wait on this device: the signed-in account, or, for the app opened on
    // trust with nothing answering, the account last signed in here (core/entryQueue.ts).
    setEntryQueueOwner(
      offlineSignedIn
        ? lastEntryQueueOwner()
        : onboardingOwnerFor(serverMode, loggedIn ? accountId : null)
    )
    // A `?plan=` link from the marketing site, parked in localStorage by planIntent because
    // both the mode switch and sign-in itself reload the page. Now that there is an account,
    // land on the tier the visitor picked. Not logged in yet: leave it stored — the gate is
    // rendering, and sign-in reloads back through here.
    if (loggedIn && !noAnswer) {
      // Signed in without the sign-in screen: nobody is left who asked for the form for a new account.
      takeSignUpFirst()
      const wanted = storedPlanIntent()
      if (wanted) {
        clearPlanIntent()
        setHighlightedPlan(wanted)
        setActivePage('settings')
        // Settings, Plan & billing: the address names it, so Back returns from it.
        window.location.hash = '#settings?tab=billing'
      }
    }
    // The rest of start-up, once the profile list is in or nothing waits on it: run once, from the
    // first start or from the boot screen's Try again.
    let started = false

    function finishStart() {
      if (started || disposed) return
      started = true
      // Shared demo link (?demo=high|mid|low): in client-only mode, open that sample
      // income profile. Runs after the branch above regardless of the (demo) "logged
      // in" state, which would otherwise pick a profile from a stale currentProfileId.
      if (!serverMode) {
        const demoTier = getDemoTier()
        const demoProfile = demoTier
          ? profiles().find((p) => p.name === DEMO_PROFILE_NAME[demoTier])
          : undefined
        if (demoProfile) {
          openProfile(demoProfile.id, [demoProfile.id])
          setSelectedProfileIds([demoProfile.id])
          setCurrentProfile({ ...demoProfile })
        }
      }

      // Parse initial hash from URL (supports #pagename?param=value).
      // Set the initial page directly without running a page wipe on boot: a View Transition
      // during initial hydration hijacks hit-testing on <html> for 320 ms.
      const initialPage = resolvePageFromHash(window.location.hash, (name) => name in allPages)
      if (initialPage) {
        setPage(initialPage)
        preloadPageTransition(initialPage)
      }

      // (The quick entries' categories and accounts load when one opens; see quickCategories above.)

      // Skip app-wide keyboard shortcuts whenever the app shell is hidden behind boot, reset, sign-in
      // or the example month.
      const appShellHidden = () =>
        isResetRoute || _isLoading() || firstMonth() !== null || (serverMode && !isAuthenticated())

      // Command Bar shortcut: Ctrl/Cmd+K (quick entry) or the legacy Ctrl/Cmd+Shift+T.
      const handleQuickAddKey = (e: KeyboardEvent) => {
        if (appShellHidden()) return
        const mod = e.ctrlKey || e.metaKey
        const openK = mod && !e.shiftKey && (e.key === 'k' || e.key === 'K')
        const openT = mod && e.shiftKey && (e.key === 't' || e.key === 'T')
        if (openK || openT) {
          e.preventDefault()
          // Not behind the question that holds the page while everything on it is replaced.
          if (!pageHeld()) openQuickAdd()
        }
      }
      document.addEventListener('keydown', handleQuickAddKey)
      lateTeardowns.push(() => {
        document.removeEventListener('keydown', handleQuickAddKey)
      })

      // Single-key shortcuts (core/singleKeys.ts): "?" opens the keyboard-shortcuts guide, N presses
      // the add button and T opens the quick entry; Settings can turn all three off. None fires while
      // typing in a field or over App's own modals and menus. N and T also stand aside for any
      // dialog, a running tour and the period's orbit. The open add fan hears N and T first.
      const handleSingleKeys = (e: KeyboardEvent) => {
        if (appShellHidden()) return
        const shortcut = singleKey(e, singleKeyShortcuts())
        if (shortcut === null) return
        if (isEditableTarget(document.activeElement)) return
        // Don't stack on top of an already-open modal/menu.
        if (isQuickAddOpen() || isProfileModalOpen() || showDropdown()) return
        if (
          shortcut !== 'help' &&
          (dialogOpen() || spotlightActive() || orbitOpen() || drawerState() === 'open')
        ) {
          return
        }
        e.preventDefault()
        if (shortcut === 'help') setShowShortcuts(true)
        else if (shortcut === 'add') pressOrbitAdd()
        else openGuided()
      }
      document.addEventListener('keydown', handleSingleKeys)
      lateTeardowns.push(() => {
        document.removeEventListener('keydown', handleSingleKeys)
      })

      // Global period stepping: ←/→ moves the focus period on every page. Guarded so
      // it never fires while typing, while a modal/dropdown is open, or while the
      // PeriodOrbit popup (which owns its own arrow keys) is up.
      const handlePeriodKeys = (e: KeyboardEvent) => {
        if (appShellHidden()) return
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        if (orbitOpen()) return
        // The open add fan owns the arrows: they walk its chips.
        if (orbitAddOpen()) return
        // A running tour owns ←/→ (Spotlight registers its own handler on window). Both used to
        // fire on one keypress, so the focus period drifted a month for every step walked and
        // the user came out of the tour on a different period than they went in.
        if (spotlightActive()) return
        if (isQuickAddOpen() || isProfileModalOpen() || showDropdown()) return
        // A sheet shows one figure or one entry of the period it was opened from.
        if (dialogOpen()) return
        // `includeResting` because arrows belong to a focused slider or radio group, which
        // would otherwise move AND step the period on one keypress.
        if (isEditableTarget(document.activeElement, { includeResting: true })) return
        // On the Orbit rail the arrows open, walk and close a group.
        if (isInMainNav(document.activeElement)) return
        e.preventDefault()
        stepPeriod(e.key === 'ArrowRight' ? 1 : -1)
      }
      document.addEventListener('keydown', handlePeriodKeys)
      lateTeardowns.push(() => {
        document.removeEventListener('keydown', handlePeriodKeys)
      })

      // Mirror the focus period into the URL hash + keep it across page navigation.
      const disposePeriodSync = initPeriodSync()
      lateTeardowns.push(disposePeriodSync)

      // Watch for new deployments and reload at a safe moment (next navigation) so a mid-session
      // deploy never strands the user on a deleted chunk.
      const disposeVersionWatch = initVersionWatch()
      lateTeardowns.push(disposeVersionWatch)

      // Refresh the data when the app comes back from the background. Pages stay mounted for the
      // whole session, so without this a tab left open overnight keeps showing yesterday's numbers
      // and an edit made on another device never arrives.
      const disposeRevalidation = initDataRevalidation()
      lateTeardowns.push(disposeRevalidation)

      _setIsLoading(false)

      // First-run setup: offer the wizard where it applies (core/onboardingStore.ts): signed in,
      // an account whose record is not finished, from one GET of /api/account/state; local-first,
      // a workspace with no accounts, transactions or bills and no decision. Runs after the loading
      // gate clears so it never delays app start.
      if ((isAuthenticated() && !noAnswer) || !serverMode) void maybeOfferOnboarding(() => disposed)
    }

    // The profile list, read before the app is drawn. A failure that is not the connection going
    // holds the boot screen with the reason, Try again and Reload (BootFailure), and Try again runs
    // this step again and the rest of start-up after it, with no reload. Offline, the app opens
    // with its offline notice, as an offline start does (#878), and the list loads once the
    // connection is back (the households bump). A 401 goes to sign-in.
    async function startProfiles(attempt = 1): Promise<boolean> {
      setBootFailure(null)
      // An upgrade on its way keeps saying so: Try again only waits for it.
      if (bootStep() !== 'upgrading') setBootStep(serverMode ? 'profiles' : 'device')
      const failed = await loadProfiles(true)
      if (disposed) return false
      if (failed === undefined) return true
      const kind = describeFailure(failed).kind
      if (serverMode && kind === 'signed-out') {
        window.dispatchEvent(new Event('auth:required'))
        return true
      }
      if (!(serverMode ? HOLDS_ACCOUNT_START : HOLDS_LOCAL_START).includes(kind)) return true
      setBootFailure({
        error: failed,
        retry: () => {
          void startProfiles(attempt + 1).then((ok) => {
            if (ok && !disposed) afterProfiles()
          })
        },
        // Start-up must never be a dead end: a way out, and once trying again has failed too, a
        // way in on the profile this device remembers, as start-up opened before it held here.
        signOut: serverMode
          ? () => {
              setBootFailure(null)
              void handleLogout(false).then(() => {
                if (!disposed) finishStart()
              })
            }
          : undefined,
        openAnyway:
          serverMode && attempt > 1
            ? () => {
                setBootFailure(null)
                noteServerTrouble(true)
                void loadProfilesOnceAnswered()
                afterProfiles()
              }
            : undefined,
      })
      return false
    }

    /**
     * After Open anyway: the profile list again, a while apart (5 s doubling to a minute), until one
     * read answers. The connection notice says Token Circles isn't answering until then.
     */
    async function loadProfilesOnceAnswered(): Promise<void> {
      let wait = 5_000
      while (!disposed) {
        await new Promise((done) => setTimeout(done, wait))
        // Signed out meanwhile: nothing is left to read for.
        if (disposed || !isAuthenticated()) return
        const failed = await loadProfiles(true)
        if (disposed) return
        if (failed === undefined) {
          noteServerTrouble(false)
          return
        }
        // The session ended meanwhile (it expired, or Sign out everywhere ran elsewhere): to
        // sign-in, as start-up's own read goes, rather than reading again for good.
        if (describeFailure(failed).kind === 'signed-out') {
          noteServerTrouble(false)
          window.dispatchEvent(new Event('auth:required'))
          return
        }
        wait = Math.min(wait * 2, 60_000)
      }
    }

    function afterProfiles() {
      if (loggedIn && isAuthenticated()) void loadBillingPlan(() => disposed)
      finishStart()
    }
    if (loggedIn && noAnswer) {
      // Opened on trust with nothing answering: the profile list is out of reach too, and start-up
      // does not wait out its deadline for it. It loads once the connection is back.
      void loadProfiles(true)
      finishStart()
    } else if (loggedIn || !serverMode) {
      // Client-only (serverless) mode needs no login either: it loads the local/demo profiles and
      // keeps the saved currentProfileId across reloads. A first visit opens on the example month,
      // and the app starts under it.
      if (!serverMode) await greetFirstVisit()
      if (disposed) return
      if (await startProfiles()) afterProfiles()
    } else {
      // Server mode + no session: the gate renders <LoginScreen/>, so skip the profile and
      // category loads that would otherwise 401 against the worker.
      finishStart()
    }
  })

  // Swipe left/right (mobile/tablet) steps the focus period — like 1Money, but the
  // period label sweeps an orbit-arc as it advances. Guarded against vertical scroll
  // intent and against swipes that begin inside a horizontally-scrollable element.
  let swipeX = 0
  let swipeY = 0
  let swipeT = 0
  let swipeGuarded = false
  const startedInScrollable = (target: EventTarget | null): boolean => {
    let el = target as HTMLElement | null
    while (el && el !== document.body) {
      const style = window.getComputedStyle(el)
      const ox = style.overflowX
      if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 4) return true
      el = el.parentElement
    }
    return false
  }
  const onSwipeStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      swipeGuarded = true
      return
    }
    swipeX = e.touches[0].clientX
    swipeY = e.touches[0].clientY
    swipeT = e.timeStamp
    swipeGuarded = startedInScrollable(e.target)
  }
  const onSwipeEnd = (e: TouchEvent) => {
    if (swipeGuarded) return
    if (orbitOpen() || isQuickAddOpen() || isProfileModalOpen()) return
    if (orbitAddOpen()) return
    const t = e.changedTouches[0]
    const dx = t.clientX - swipeX
    const dy = t.clientY - swipeY
    const dt = e.timeStamp - swipeT
    // Clear horizontal intent: long enough, fast enough, and mostly sideways.
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 700) return
    stepPeriod(dx < 0 ? 1 : -1) // swipe left → forward in time, right → back
  }

  // Listen for hash changes (back/forward buttons, manual URL edits)
  const handleHashChange = () => {
    const next = resolvePageFromHash(window.location.hash, (name) => name in allPages)
    if (next) setActivePage(next)
  }
  window.addEventListener('hashchange', handleHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', handleHashChange)
  })

  // Auto-navigate to page required by current spotlight step
  createEffect(() => {
    if (!spotlightActive()) return
    const step = tourSteps()[spotlightStep()]
    if (step?.requiredPage && activePage() !== step.requiredPage) {
      setActivePage(step.requiredPage as PageName, { skipTransition: true })
      window.location.hash = step.requiredPage
      // Start each cross-page tour jump cleanly at the top instead of keeping the prior page's
      // scroll offset.
      if (typeof window.scrollTo === 'function') {
        try {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
        } catch {
          try {
            window.scrollTo(0, 0)
          } catch {
            /* jsdom unimplemented scrollTo */
          }
        }
      }
    }
  })

  // Listen for unauthorized API calls
  const handleAuthRequired = () => {
    // Clear profile state and prompt login
    setIsAuthenticated(false)
    setCurrentProfile(null)
    // No tab keeps an id of an account that is not signed in here (core/apiProfileScope.ts).
    forgetProfile()
    startTabSync(onboardingOwnerFor(serverMode, null))
    // The session ended: waiting entries keep, for the sign-in this asks for (core/entryQueue.ts).
    setEntryQueueOwner(null)
  }
  window.addEventListener('auth:required', handleAuthRequired)
  onCleanup(() => {
    window.removeEventListener('auth:required', handleAuthRequired)
  })
  // Another tab signed out, or signed another account in: every tab of the browser shares the one
  // session cookie, so this tab's next request would go as whoever that is now, naming a profile
  // of the account before. It asks who is signed in, and anyone but the account it opened with
  // ends its session here, as a 401 does, profile and all.
  const handleSessionNamedElsewhere = (event: StorageEvent) => {
    if (event.key !== SESSION_ITEM || !serverMode || !isAuthenticated()) return
    const mine = signedInAccountId
    void api.sessionCheck().then(
      (check) => {
        if (disposed || !isAuthenticated()) return
        const someoneElse = check.kind === 'signed-in' && mine !== null && check.account.id !== mine
        if (check.kind === 'signed-out' || someoneElse) {
          window.dispatchEvent(new Event('auth:required'))
        }
      },
      () => undefined
    )
  }
  window.addEventListener('storage', handleSessionNamedElsewhere)
  onCleanup(() => {
    window.removeEventListener('storage', handleSessionNamedElsewhere)
  })
  // Another tab moved the app's data to the other storage: this one starts again there when the
  // person comes back to it.
  onCleanup(startAgainWhenStorageMoved())
  // Settings > Account > Sign out asks the same as the rail's Log out (core/signOutRequest.ts).
  const handleSignOutRequest = () => {
    void signOutAsked()
  }
  window.addEventListener(SIGN_OUT_REQUEST_EVENT, handleSignOutRequest)
  onCleanup(() => {
    window.removeEventListener(SIGN_OUT_REQUEST_EVENT, handleSignOutRequest)
  })

  // The Worker refused a request because the account's address is not confirmed (apiFetch):
  // Confirm your email replaces the app, as it does at boot.
  const handleEmailUnconfirmed = () => {
    void api.signedInAccount().then((account) => {
      if (account === null || !waitsForConfirmLink(account)) return
      setConfirmGate(account)
      setIsAuthenticated(false)
      startTabSync(null)
      setEntryQueueOwner(null)
    })
  }
  window.addEventListener(EMAIL_UNCONFIRMED_EVENT, handleEmailUnconfirmed)
  onCleanup(() => {
    window.removeEventListener(EMAIL_UNCONFIRMED_EVENT, handleEmailUnconfirmed)
  })

  // Navigation items for the Orbit rail (icons live in components/OrbitRail/icons.tsx).
  const navItems = [
    { name: 'dashboard' as PageName, label: 'Dashboard' },
    { name: 'transactions' as PageName, label: 'Transactions' },
    { name: 'categories' as PageName, label: 'Categories' },
    { name: 'budgets' as PageName, label: 'Budgets' },
    { name: 'loans' as PageName, label: 'Loans' },
    { name: 'goals' as PageName, label: 'Savings goals' },
    { name: 'bills' as PageName, label: 'Bills' },
    { name: 'progress' as PageName, label: 'Progress' },
    { name: 'grossNet' as PageName, label: 'Gross to net (Croatia)' },
    { name: 'rentBuy' as PageName, label: 'Rent vs buy' },
    { name: 'compound' as PageName, label: 'Compound interest' },
    { name: 'emergency' as PageName, label: 'Emergency fund' },
    { name: 'carCosts' as PageName, label: 'Car costs' },
    { name: 'import' as PageName, label: 'Import' },
    { name: 'accounts' as PageName, label: 'Accounts' },
    { name: 'counterparties' as PageName, label: 'Counterparties' },
    { name: 'people' as PageName, label: 'Who owes whom' },
    { name: 'portfolio' as PageName, label: 'Portfolio' },
    { name: 'tags' as PageName, label: 'Tags' },
    { name: 'retirement' as PageName, label: 'Retirement' },
    { name: 'housing' as PageName, label: 'Housing' },
    { name: 'analytics' as PageName, label: 'Analytics' },
    { name: 'settings' as PageName, label: 'Settings' },
  ]

  const navByName: Record<string, (typeof navItems)[number]> = {}
  for (const item of navItems) navByName[item.name] = item
  const nonRailTitles: Partial<Record<PageName, string>> = {
    transferReviews: 'Transfers to check',
  }

  // The floating quick-add button: holds the add button's place until its chunk arrives (or if it
  // fails to load), and stands in on read-only profiles where every fan chip is disabled.
  const quickAddButton = () => (
    <button
      class={layoutStyles.fab}
      classList={{ [layoutStyles.fabReadOnly]: activeIsReadOnly() }}
      onClick={openGuided}
      aria-label="Quick add entry"
      aria-disabled={activeIsReadOnly() ? 'true' : undefined}
      title={readOnlyReason() ?? 'Quick add (or ⌘K for the command bar)'}
    >
      <svg
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        viewBox="0 0 24 24"
      >
        <path stroke-linecap="round" d="M12 5v14M5 12h14" />
      </svg>
    </button>
  )

  // The quick-add button for good: the add button's chunk did not arrive (a failed request, or
  // offline after an update). While it stands, the pages draw their own add buttons again and the
  // tours point at those (core/orbitAdd.ts, headerAddsShown).
  function AddFailed() {
    onMount(() => {
      setOrbitAddFailed(true)
    })
    onCleanup(() => {
      // The add button has come after all, and the pages' own adds go. Focus on one of them, or a
      // dialog one opened, goes to the add button rather than to the page.
      const addButton = () => document.getElementById(ORBIT_ADD_BUTTON_ID)
      const ids = new Set([
        ...Object.values(PAGE_ADDS).flatMap((adds) => adds.map((add) => add.testId)),
        'add-transaction-btn',
      ])
      const own = Array.from(document.querySelectorAll('main [data-test-id]')).filter((el) =>
        ids.has(el.getAttribute('data-test-id') ?? '')
      )
      const hadFocus = own.some((el) => el.contains(document.activeElement))
      for (const el of own) handFocusOn(el, addButton)
      setOrbitAddFailed(false)
      if (hadFocus) {
        queueMicrotask(() => {
          const at = document.activeElement
          if (!at || at === document.body) addButton()?.focus()
        })
      }
    })
    return quickAddButton()
  }

  // The add button and its fan (OrbitAdd/lazyOrbitAdd.ts), loaded in a chunk of its own that
  // index.tsx preloads at start. Its own boundary keeps a late or failed chunk to the button: the
  // quick-add button holds its place, and if it fails, each page falls back to its header adds.
  const addButton = () => (
    // No fan on a profile the person may not change: every chip in it starts a change.
    <Show when={!activeIsReadOnly()} fallback={quickAddButton()}>
      <ChunkBoundary
        part="add"
        held={quickAddButton()}
        failed={<AddFailed />}
        request={LazyOrbitAdd.preload}
        focusOnArrival={`#${ORBIT_ADD_BUTTON_ID}`}
      >
        <LazyOrbitAdd page={activePage} onAddTransaction={openGuided} />
      </ChunkBoundary>
    </Show>
  )
  const orbitRail = () => [
    <RailStrip
      name={() => navByName[activePage()]?.label ?? nonRailTitles[activePage()]}
      page={activePage}
      trailingActive={() => railMode() === 'drawer'}
      trailing={(titleShown) => (
        <Show when={railMode() === 'drawer'}>
          <Show when={onExampleData()}>
            <OnDemand optional>
              <ExampleDataBanner
                variant="strip"
                compact={titleShown()}
                serverMode={serverMode}
                onSignIn={handleLogin}
                selectProfiles={applyProfileSelection}
              />
            </OnDemand>
          </Show>
          <GlobalHeaderActions variant="strip" />
        </Show>
      )}
    />,
    <RailDrawer />,
    <ChunkBoundary
      part="rail"
      held={<RailHeld />}
      failed={<RailFailed />}
      request={LazyOrbitRail.preload}
      focusOnArrival="nav a[href]"
    >
      <LazyOrbitRail
        drawerOpen={() => !sidebarCollapsed()}
        items={navItems}
        activePage={activePage}
        onPreload={(page) => {
          const target = allPages[page] as { preload?: () => Promise<unknown> } | undefined
          void target?.preload?.()
        }}
        onNavigate={(page) => {
          const fromDrawer = railMode() === 'drawer' && !sidebarCollapsed()
          setActivePage(page, { fromDrawer })
          setSidebarCollapsed(true)
          window.location.hash = page
        }}
        onTours={() => {
          setShowTourSelection(true)
          setSidebarCollapsed(true)
        }}
        household={{
          open: showDropdown,
          onToggle: toggleDropdown,
          onDismiss: () => {
            applyProfileSelection(selectedProfileIds())
          },
          profiles: uniqueProfiles,
          selectedIds: selectedProfileIds,
          currentId: () => currentProfile()?.id,
          signedIn: () => serverMode && isAuthenticated(),
          onToggleProfile: toggleProfileSelection,
          onSelectProfile: selectProfile,
          onCreateProfile: () => {
            if (railMode() === 'drawer') setSidebarCollapsed(true)
            setIsProfileModalOpen(true)
          },
          onLogin: () => {
            if (railMode() === 'drawer') setSidebarCollapsed(true)
            handleLogin()
          },
          onManageAccount: () => {
            if (railMode() === 'drawer') setSidebarCollapsed(true)
            openAccountSettings()
          },
          // Logout is a row in the popover: it closes first, without writing ticks that never
          // applied, so nothing refetches for a session that is ending.
          onLogout: () => {
            setShowDropdown(false)
            setSelectedProfileIds(getSelectedProfileIds())
            if (railMode() === 'drawer') setSidebarCollapsed(true)
            void signOutAsked()
          },
          chipRef: (el) => (profileButton = el),
        }}
      />
    </ChunkBoundary>,
  ]

  const app = () => (
    <Show
      when={!isResetRoute}
      fallback={
        <OnDemand fallback={<OrbitBootScreen />}>
          <ResetPassword />
        </OnDemand>
      }
    >
      <Show
        when={!_isLoading() && !firstMonthComing()}
        fallback={
          <Show
            when={bootFailure()}
            keyed
            fallback={
              <Show when={!firstMonth()}>
                <OrbitBootScreen
                  waiting={BOOT.waiting(bootStep())}
                  now={bootStep() === 'upgrading'}
                  settingUp={bootStep() === 'new'}
                />
              </Show>
            }
          >
            {(failed) => (
              <BootFailure
                error={failed.error}
                onRetry={failed.retry}
                onSignOut={failed.signOut}
                onOpenAnyway={failed.openAnyway}
              />
            )}
          </Show>
        }
      >
        <Show
          when={!serverMode || isAuthenticated()}
          fallback={
            <OnDemand fallback={<OrbitBootScreen />}>
              <Show when={confirmGate() !== null} fallback={<LoginScreen />}>
                <ConfirmEmailScreen
                  email={confirmGate()?.email ?? ''}
                  billingAccount={confirmGate()?.billingAccount ?? false}
                  onSignOut={() => {
                    void handleLogout()
                  }}
                />
              </Show>
            </OnDemand>
          }
        >
          <Suspense
            fallback={
              <Show when={!firstMonth()}>
                <OrbitBootScreen label={BOOT.part} waiting={BOOT.waiting('part')} />
              </Show>
            }
          >
            {/* The shell. While the setup wizard or the example month covers the screen it is inert
                and unpainted (see .shell in Layout.module.css); both, and the confirm dialog the
                wizard asks through, sit outside it. */}
            <div
              class={layoutStyles.shell}
              inert={onboardingOpen() || firstMonth() !== null}
              data-test-id="app-shell"
              data-rail={railMode()}
            >
              {orbitRail()}

              <button
                ref={mobileToggle}
                data-rail-toggle=""
                class={layoutStyles['mobile-toggle']}
                classList={{ [layoutStyles['mobile-toggle-open']]: !sidebarCollapsed() }}
                onClick={() => {
                  setSidebarCollapsedStore(!state.sidebarCollapsed)
                }}
                aria-label="Toggle sidebar"
              >
                {/* Closed: hamburger at top-left. Open: back-chevron parked at the sidebar's
                  top-right so it never covers the logo. */}
                <svg
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path d={sidebarCollapsed() ? 'M4 6h16M4 12h16M4 18h16' : 'M15 19l-7-7 7-7'} />
                </svg>
              </button>

              <main class={layoutStyles.main} onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
                {/* The app's one offline indicator (ConnectionNotice.tsx): what the connection
                    is for, an account or nothing at all on a device whose data is local. */}
                <OnDemand>
                  <ConnectionNotice where={serverMode ? 'account' : 'device'} />
                </OnDemand>
                {/* Above the page host, not inside it: the address is an account matter, and the
                  pages here stay mounted and hidden, so a per-page home would render it once
                  per page. */}
                <OnDemand optional>
                  <VerifyEmailBanner />
                </OnDemand>
                <Show when={railMode() !== 'drawer' && onExampleData()}>
                  <OnDemand optional>
                    <ExampleDataBanner
                      serverMode={serverMode}
                      onSignIn={handleLogin}
                      selectProfiles={applyProfileSelection}
                    />
                  </OnDemand>
                </Show>
                <GlobalHeaderActions variant="fallback" />
                <AchievementsHost />
                {Object.entries(allPages).map(([name, page]) => (
                  <Show when={pageOpenFor(name)} keyed>
                    <div
                      data-page-container={name}
                      data-page-active={activePage() === name ? 'true' : 'false'}
                      style={{ display: activePage() === name ? 'block' : 'none' }}
                    >
                      <Suspense fallback={<PageLoading />}>
                        {/* The page's last resort, for whatever escaped its widgets' own
                            boundaries: plain words and a way on (PageFailure), never the raw
                            error. Stale-chunk rejections from Solid's lazy() routes escalate to
                            the root ErrorBoundary instead: Try again calls reset() against the
                            already-rejected lazy() promise and cannot recover, whereas root
                            handles the one-time reloadToLatest() or shows the update screen.
                            CaughtBoundary keeps the first error it takes, for the crash report. */}
                        <CaughtBoundary
                          fallback={(err: unknown, reset) => {
                            if (isChunkLoadError(err)) {
                              recoverFromChunkError(err)
                              throw err
                            }
                            if (isChunkRecoveryInFlight()) {
                              throw err
                            }
                            return <PageFailure error={err} onRetry={reset} />
                          }}
                        >
                          {/* A page made of single records, on a profile shared with this person
                              as totals only, says why it is empty instead of asking for records
                              the Worker refuses. As View only it shows them, read only, under the
                              reason; Import, made only of changes, says why it is closed. */}
                          <Show
                            when={!(RECORD_PAGES.has(name) && activeIsTotalsOnly())}
                            fallback={<TotalsOnlyPage />}
                          >
                            <Show
                              when={!(name === 'import' && activeIsViewOnly())}
                              fallback={<ReadOnlyPage what={SHARED_PROFILE.importAdds} />}
                            >
                              <Show when={RECORD_PAGES.has(name)}>
                                <ViewOnlyBanner />
                              </Show>
                              <PageShown.Provider value={() => activePage() === name}>
                                <Dynamic component={page} data-testid={`page-${name}`} />
                              </PageShown.Provider>
                            </Show>
                          </Show>
                        </CaughtBoundary>
                      </Suspense>
                    </div>
                  </Show>
                ))}
              </main>

              <Show when={isProfileModalOpen()}>
                <OnDemand>
                  <ProfileModal
                    returnFocusTo={() => (railMode() === 'drawer' ? mobileToggle : profileButton)}
                    onClose={() => {
                      setIsProfileModalOpen(false)
                    }}
                    onSuccess={async (created) => {
                      setIsProfileModalOpen(false)
                      // The list has to hold the new profile before it can be shown as active. When it
                      // cannot be read just now, the created row is enough to show it by.
                      await loadProfiles()
                      if (!profiles().some((p) => p.id === created.id)) {
                        setProfiles([...profiles(), { ...created }])
                      }
                      applyProfileSelection([created.id])
                    }}
                  />
                </OnDemand>
              </Show>

              <ErrorBoundary fallback={() => null}>
                <Suspense fallback={null}>
                  <LazyGlobalUtilityHost
                    household={{
                      profiles: uniqueProfiles,
                      selectedIds: selectedProfileIds,
                      currentId: () => currentProfile()?.id,
                      signedIn: () => serverMode && isAuthenticated(),
                      onToggleProfile: toggleProfileSelection,
                      onSelectProfile: selectProfile,
                      onApplySelection: () => {
                        applyProfileSelection(selectedProfileIds())
                      },
                      onCreateProfile: () => {
                        if (railMode() === 'drawer') setSidebarCollapsed(true)
                        setIsProfileModalOpen(true)
                      },
                      onLogin: () => {
                        if (railMode() === 'drawer') setSidebarCollapsed(true)
                        handleLogin()
                      },
                      onManageAccount: () => {
                        if (railMode() === 'drawer') setSidebarCollapsed(true)
                        openAccountSettings()
                      },
                      onLogout: () => {
                        setShowDropdown(false)
                        setSelectedProfileIds(getSelectedProfileIds())
                        if (railMode() === 'drawer') setSidebarCollapsed(true)
                        void signOutAsked()
                      },
                    }}
                  />
                </Suspense>
              </ErrorBoundary>

              <Show when={commandBarMounted()}>
                <OnDemand>
                  <CommandBar
                    isOpen={isQuickAddOpen}
                    onClose={() => {
                      setIsQuickAddOpen(false)
                    }}
                    categories={quickCategories}
                    accounts={quickAccounts}
                    onSave={quickEntrySaved}
                  />
                </OnDemand>
              </Show>

              {/* Floating quick-add — the universal way in (works on touch, where
                the ⌘K command bar has no shortcut). Opens the Guided Orbit. The add button and its
                fan take its place once their chunk loads, on a profile the person may change
                (addButton above). */}
              {addButton()}

              <Show when={orbitMounted()}>
                <OnDemand>
                  <GuidedOrbit
                    isOpen={isGuidedOpen}
                    onClose={() => setIsGuidedOpen(false)}
                    categories={quickCategories}
                    accounts={quickAccounts}
                    onSave={quickEntrySaved}
                  />
                </OnDemand>
              </Show>

              <Show when={spotlightActive()}>
                <OnDemand>
                  <Spotlight />
                </OnDemand>
              </Show>

              <Show when={showShortcuts()}>
                <OnDemand>
                  <KeyboardShortcutsModal onClose={() => setShowShortcuts(false)} />
                </OnDemand>
              </Show>

              <Show when={waitingEntriesOpen()}>
                <OnDemand>
                  <WaitingEntriesDialog />
                </OnDemand>
              </Show>

              <Show when={showTourSelection()}>
                <OnDemand>
                  <TourSelectionModal />
                </OnDemand>
              </Show>

              <PasskeyOffer />

              <Show when={homeScreenNoticeWanted()}>
                <OnDemand optional>
                  <HomeScreenNotice />
                </OnDemand>
              </Show>
            </div>

            <Show when={onboardingOpen()}>
              <OnboardingWizard selectProfiles={applyProfileSelection} />
            </Show>

            <ConfirmDialog />
            <LinePaint />

            {/* After the confirm dialog, so it is over one that is still open while its work runs. */}
            <Show when={reauthQuestion()}>
              <OnDemand>
                <ReauthDialog />
              </OnDemand>
            </Show>
          </Suspense>
        </Show>
      </Show>
    </Show>
  )

  return (
    <>
      {/* The example month, outside what the app waits for: on a first visit it is there while the app
          still starts. An app that can't start says why instead. */}
      <Show when={!bootFailure() && firstMonth()} keyed>
        {(FirstMonth) => <FirstMonth selectProfiles={applyProfileSelection} />}
      </Show>
      {app()}
    </>
  )
}
