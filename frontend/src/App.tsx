/**
 * Main App Component - Root component for the application
 */

import {
  createEffect,
  createMemo,
  createSignal,
  ErrorBoundary,
  For,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js'
import { Dynamic } from 'solid-js/web'
import AchievementsHost from './components/AchievementsHost'
import { ChunkBoundary } from './components/ChunkBoundary'
import CommandBar from './components/CommandBar'
import ConfirmDialog from './components/ConfirmDialog'
import ConfirmEmailScreen from './components/ConfirmEmailScreen'
import { ExampleDataBanner } from './components/ExampleDataBanner'
import { GlobalHeaderActions } from './components/GlobalUtility/GlobalHeaderActions'
import { LazyGlobalUtilityHost } from './components/GlobalUtility/lazyGlobalUtility'
import GuidedOrbit from './components/GuidedOrbit'
import KeyboardShortcutsModal from './components/KeyboardShortcutsModal'
import layoutStyles from './components/Layout.module.css'
import LoginModal from './components/LoginModal'
import LoginScreen from './components/LoginScreen'
import { LogoMark } from './components/Logo'
import { LazyOrbitAdd } from './components/OrbitAdd/lazyOrbitAdd'
import { LazyOrbitRail } from './components/OrbitRail/lazyOrbitRail'
import { drawerState, RailDrawer, RailHeld, RailStrip } from './components/OrbitRail/RailDrawer'
import { RailFailed } from './components/OrbitRail/RailFailed'
import { railMode } from './components/OrbitRail/railState'
import { OrbitBootScreen } from './components/OrbitSpinner'
import PageFailure from './components/PageFailure'
import PasskeyNudge from './components/PasskeyNudge'
import profileStyles from './components/Profile.module.css'
import ProfileModal from './components/ProfileModal'
import ResetPassword from './components/ResetPassword'
import Spotlight from './components/Spotlight'
import TotalsOnlyPage from './components/TotalsOnlyPage'
import TourSelectionModal from './components/TourSelectionModal'
import { VerifyEmailBanner } from './components/VerifyEmailBanner'
import { ReadOnlyPage, showReadOnlyNotice, ViewOnlyBanner } from './components/WriteGate'
import { api, toast, waitsForConfirmLink } from './core/api.js'
import { EMAIL_UNCONFIRMED_EVENT } from './core/apiFetch'
import {
  bumpProfileVersion,
  setCurrentProfile as setCurrentProfileStore,
  setIsAuthenticated as setIsAuthenticatedStore,
  setIsLoginModalOpen as setIsLoginModalOpenStore,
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
  isChunkLoadError,
  isChunkRecoveryInFlight,
  recoverFromChunkError,
} from './core/bootRecovery'
import { initDataRevalidation } from './core/dataRevalidation'
import { entityVersion } from './core/dataVersions'
import { DEMO_PROFILE_NAME, getDemoTier, isExampleProfileName } from './core/demoMode'
import { isEditableTarget, isInMainNav } from './core/domFocus'
import { globalUtilityPanel } from './core/globalUtilityStore'
import { resolvePageFromHash } from './core/hashRoute.js'
import { navigateWithTransition, preloadPageTransition } from './core/lazyPageTransition'
import { logger } from './core/logger.js'
import {
  maybeOfferOnboarding,
  onboardingOpen,
  onboardingOwnerFor,
  setOnboardingOwner,
} from './core/onboardingStore'
import {
  closeOrbitAdd,
  ORBIT_ADD_BUTTON_ID,
  orbitAddOpen,
  pressOrbitAdd,
  provideQuickEntry,
  setOrbitAddFailed,
} from './core/orbitAdd'
import { PAGE_ADDS } from './core/pageAdds'
import { initPeriodSync, orbitOpen, stepPeriod } from './core/periodStore'
import { clearPlanIntent, setHighlightedPlan, storedPlanIntent } from './core/planIntent'
import {
  activeIsReadOnly,
  activeIsTotalsOnly,
  activeIsViewOnly,
  isTotalsOnly,
  isViewOnly,
  PROFILE_SELECT_EVENT,
  readOnlyReason,
} from './core/profileAccess'
import { createQuickEntryList } from './core/quickEntryLists'
import { REDESIGN_CAN_OPEN, redesignShown } from './core/redesignGate'
import { applyScreenTheme } from './core/screenTheme'
import { lockDocumentScroll } from './core/scrollLock'
import { setSettingsTab } from './core/settingsStore'
import { setShowShortcuts, showShortcuts } from './core/shortcutsStore'
import { singleKey } from './core/singleKeys'
import { singleKeyShortcuts } from './core/singleKeySwitch'
import {
  setShowTourSelection,
  showTourSelection,
  spotlightActive,
  spotlightStep,
  tourSteps,
} from './core/spotlightStore'
import { getStorageMode, setStorageMode } from './core/storage/storageFactory'
import { pages as allPages } from './router.tsx'
import { dialogOpen } from './utils/dialogFocus'
import { handFocusOn } from './utils/returnFocus'
import type { SignedInAccount } from './core/api.js'
import type { Screen } from './core/screenTheme'
import type { PageName } from './router.tsx'
import type { Account, Category, Profile } from './types/models'

// Loaded on demand: only a new account whose setup is not finished, a pristine local-first
// workspace, or a relaunch from the tour menu ever opens the wizard, so it stays out of the
// main chunk (core/onboardingStore.ts says when).
const OnboardingWizard = lazy(() => import('./components/onboarding/OnboardingWizard'))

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
  'portfolio',
  'tags',
  'emergency',
])

export function App() {
  // Shared app store — replaces 12 inline signals
  const state = useAppState()
  // Server (self-hosted) mode requires a real session; client-only (serverless/demo) mode
  // never gates. Mode is fixed per load (a Settings change reloads the page).
  const serverMode = getStorageMode() === 'self-hosted'
  // Password-reset magic link (#reset-password?token=…). Rendered before the auth gate so it
  // works regardless of storage mode or session.
  const isResetRoute = window.location.hash.slice(1).split('?')[0] === 'reset-password'
  const activePage = () => state.page
  // The setup wizard covers the whole screen, and the document behind it would still scroll under
  // a wheel or a finger on the wizard. Held for as long as it is open, and let go when the App
  // closes with it open.
  createEffect(() => {
    if (onboardingOpen()) onCleanup(lockDocumentScroll())
  })
  if (REDESIGN_CAN_OPEN && redesignShown()) {
    preloadPageTransition(activePage())
  }
  const setActivePage = (p: PageName, opts?: { fromDrawer?: boolean }) => {
    if (p === activePage()) return
    if (REDESIGN_CAN_OPEN && redesignShown()) {
      navigateWithTransition(
        p,
        () => {
          setPage(p)
        },
        opts
      )
      return
    }
    setPage(p)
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
  const isAuthenticated = () => state.isAuthenticated
  const setIsAuthenticated = (v: boolean) => {
    setIsAuthenticatedStore(v)
  }
  // A signed-in password account that waits for its confirm link, which sees Confirm your email
  // (ConfirmEmailScreen) instead of the app, and is not signed in to it. Null for every other
  // account.
  const [confirmGate, setConfirmGate] = createSignal<SignedInAccount | null>(null)
  const showDropdown = () => state.showDropdown
  const setShowDropdown = (v: boolean) => {
    setShowDropdownStore(v)
  }
  const isLoginModalOpen = () => state.isLoginModalOpen
  const setIsLoginModalOpen = (v: boolean) => {
    setIsLoginModalOpenStore(v)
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
  // A page opens it too (core/orbitAdd.ts): the empty Transactions page, behind the redesign gate.
  if (REDESIGN_CAN_OPEN) onCleanup(provideQuickEntry(openGuided))

  // What both quick entries offer an entry: the ACTIVE profile's categories and accounts, read
  // while one is open and again whenever the profile or that entity changes, newest answer wins.
  // An entry is written to the active profile, so a household-wide list offered rows the save
  // refused, and a list kept from before a switch offered the previous profile's. See
  // core/quickEntryLists.ts. Cloud mode needs a session before it can read (avoids a 401).
  const quickEntryOpen = () => isQuickAddOpen() || isGuidedOpen()
  // Neither entry stays open on a profile the person may not change: a switch to one shuts an entry
  // left open on the profile before, and so would any way in that skipped the openers above.
  createEffect(() => {
    if (!activeIsReadOnly() || !quickEntryOpen()) return
    setIsQuickAddOpen(false)
    setIsGuidedOpen(false)
  })
  // The add fan and a quick entry are never open together: one opening shuts the fan, focus left
  // to the entry (core/orbitAdd.ts). The open fan keeps N and T to itself.
  if (REDESIGN_CAN_OPEN) {
    createEffect(() => {
      if (quickEntryOpen()) closeOrbitAdd()
    })
  }
  const quickEntryReadable = () => !serverMode || isAuthenticated()
  const quickCategories = createQuickEntryList<Category>({
    isOpen: quickEntryOpen,
    enabled: quickEntryReadable,
    track: () => [state.profileVersion, entityVersion('categories')],
    read: () => api.getCategories('active'),
  })
  const quickAccounts = createQuickEntryList<Account>({
    isOpen: quickEntryOpen,
    enabled: quickEntryReadable,
    track: () => [state.profileVersion, entityVersion('accounts')],
    read: () => api.getAccounts('active'),
  })

  // Keep-alive page mounting: pages stay mounted after first visit, hidden
  // via CSS instead of destroyed. Navigation becomes instant — no re-fetch,
  // no spinner, no lost scroll position.
  const [mountedPages, setMountedPages] = createSignal(new Set<string>([activePage()]))
  createEffect(() => {
    const current = activePage()
    setMountedPages((prev) => {
      if (prev.has(current)) return prev
      const next = new Set(prev)
      next.add(current)
      return next
    })
  })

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

  /**
   * Read the profile list. A failed read keeps the list and the selection as they are: it says
   * nothing about which profiles exist. It used to empty the list, which blanked the sidebar and
   * the header ("Not Logged In") until the next good read, and the repair below then dropped every
   * selected profile as gone. An App that closed while it waited leaves the list and the selection
   * to the App that is open.
   */
  const loadProfiles = async (autoSelect = false) => {
    let data: Profile[]
    try {
      data = await api.getProfiles()
    } catch {
      return
    }
    if (disposed) return
    // Deduplicate profiles by ID (can happen after clear + reseed with stale state)
    const seen = new Set<number>()
    const unique = data.filter((p) => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    setProfiles(unique)

    if (autoSelect && unique.length > 0) {
      const savedId = localStorage.getItem('currentProfileId')
      let activeProfile = null
      if (savedId) {
        activeProfile = unique.find((p) => p.id === parseInt(savedId))
      }
      if (!activeProfile) {
        activeProfile = unique[0]
        localStorage.setItem('currentProfileId', activeProfile.id.toString())
      }
      setCurrentProfile(activeProfile)
    }
    // Refresh selected IDs after profile list changes (e.g., after data reset).
    // Persist the repair, don't just hold it in the signal: the request headers are built from
    // localStorage, not from this signal, so a selection that getSelectedProfileIds() had to
    // correct (a deleted profile, a stale id) would otherwise keep being sent on every read.
    const repaired = getSelectedProfileIds()
    setSelectedProfileIds(repaired)
    if (repaired.length > 0) {
      localStorage.setItem('selectedProfileIds', JSON.stringify(repaired))
    }
  }

  // Picking one profile makes it the whole selection (clears multi-select).
  const selectProfile = (profileId: number) => {
    applyProfileSelection([profileId])
  }

  const getSelectedProfileIds = (): number[] => {
    const stored = localStorage.getItem('selectedProfileIds')
    if (stored) {
      try {
        const ids = JSON.parse(stored) as number[]
        if (Array.isArray(ids) && ids.length > 0) {
          // Dedup and filter to existing profiles only
          const existingIds = new Set(profiles().map((p) => p.id))
          const valid = [...new Set(ids)].filter((id) => existingIds.has(id))
          if (valid.length > 0) return valid
        }
      } catch {
        /* ignore */
      }
    }
    // If no profiles exist at all, return empty — don't invent a nonexistent ID
    if (profiles().length === 0) return []
    const currentId = parseInt(localStorage.getItem('currentProfileId') || '1', 10)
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
    setSelectedProfileIds(ids)
    localStorage.setItem('selectedProfileIds', JSON.stringify(ids))
    if (ids.length > 0) {
      // Shallow-copy from profiles() to avoid store-proxy cross-reference (setting a proxy from
      // one store path as value at another path can cause spurious reactivity that briefly
      // corrupts the profiles list).
      const active = profiles().find((p) => p.id === ids[0])
      localStorage.setItem('currentProfileId', ids[0].toString())
      setCurrentProfile(active ? { ...active } : null)
    }
    setShowDropdown(false)
    bumpProfileVersion()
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
  // Create Profile and Login can open from an item in this button's menu, gone by the time the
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

  const handleLogin = () => {
    // From demo (client-only) mode, "Sign in" means leaving the demo for a real account:
    // switch to server mode and reload into the full login gate (email/password + Google).
    if (!serverMode) {
      setStorageMode('self-hosted')
      window.location.reload()
      return
    }
    setIsLoginModalOpen(true)
  }

  const handleLoginSuccess = async () => {
    setIsLoginModalOpen(false)
    setIsAuthenticated(true)
    // Onboarding is decided per account: the one that just signed in. Every sign-in in
    // LoginModal (password, emailed code, Google, passkey) reloads the page, so the owner set at
    // start (onMount) is the one that counts; confirmEmailGate.test.tsx covers it and sign-out.
    // This keeps a sign-in that lands here without a reload on the right account too.
    const account = await api.signedInAccount()
    setOnboardingOwner(onboardingOwnerFor(serverMode, account?.id))
    void loadBillingPlan()
    await loadProfiles()
    if (profiles().length > 0) {
      const savedProfileId = localStorage.getItem('currentProfileId')
      const selectedProfile = profiles().find(
        (p) => p.id === (savedProfileId ? parseInt(savedProfileId) : null) || p.id === 1
      )
      if (selectedProfile) {
        setCurrentProfile({ ...selectedProfile })
      } else {
        setCurrentProfile({ ...profiles()[0] })
      }
    }
    setShowDropdown(false)
    // A new account whose setup is not finished meets the wizard, at the step it reached.
    void maybeOfferOnboarding()
  }

  const handleLogout = async () => {
    try {
      await api.logout()
    } catch (_error) {
      logger.error('Logout API call failed', {}, 'App')
    }
    localStorage.removeItem('currentProfileId')
    setConfirmGate(null)
    setIsAuthenticated(false)
    setOnboardingOwner(onboardingOwnerFor(serverMode, null))
    setCurrentProfile(null)
    // The list is the signed-out account's. A failed read no longer clears it (loadProfiles), so
    // sign-out does, before another account signs in on this tab.
    setProfiles([])
    // Client-only mode reloads its local/demo profiles; server mode falls back to the gate.
    if (!serverMode) {
      await loadProfiles(true)
    }
    setShowDropdown(false)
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
    // treats a local workspace as signed in (no Manage Account or Logout without an account).
    const account = serverMode ? await api.signedInAccount() : null
    if (disposed) return
    // A password account whose address is not confirmed gets Confirm your email and none of the
    // loads below, which the Worker would refuse (EMAIL_UNCONFIRMED). Local-first never waits.
    const waiting = serverMode && account !== null && waitsForConfirmLink(account)
    if (waiting) setConfirmGate(account)
    const loggedIn = serverMode && account !== null && !waiting
    setIsAuthenticated(loggedIn)
    // The theme follows the screen from here on: signed out (sign-in, Confirm your email) is dark
    // unless a theme was chosen, the app follows the system. theme-init.js stamped the same answer
    // before first paint from the screen recorded last time, so this changes nothing unless that
    // answer changed since (core/screenTheme.ts).
    screenKnown = true
    applyScreenTheme(screenNow())
    // Onboarding is decided per account: the signed-in one, or local-first's one local account.
    setOnboardingOwner(onboardingOwnerFor(serverMode, loggedIn ? account.id : null))
    // A `?plan=` link from the marketing site, parked in localStorage by planIntent because
    // both the mode switch and sign-in itself reload the page. Now that there is an account,
    // land on the tier the visitor picked. Not logged in yet: leave it stored — the gate is
    // rendering, and sign-in reloads back through here.
    if (loggedIn) {
      const wanted = storedPlanIntent()
      if (wanted) {
        clearPlanIntent()
        setHighlightedPlan(wanted)
        setSettingsTab('billing')
        setActivePage('settings')
        window.location.hash = 'settings'
      }
    }
    if (loggedIn) {
      await loadProfiles(true)
      if (disposed) return
      void loadBillingPlan(() => disposed)
    } else if (!serverMode) {
      // Client-only (serverless) mode: no login required; load local/demo profiles and preserve
      // the saved currentProfileId across reloads.
      await loadProfiles(true)
      if (disposed) return
    }
    // Server mode + no session: the gate renders <LoginScreen/>, so skip the profile and
    // category loads below that would otherwise 401 against the worker.

    // Shared demo link (?demo=high|mid|low): in client-only mode, open that sample
    // income profile. Runs after the branch above regardless of the (demo) "logged
    // in" state, which would otherwise pick a profile from a stale currentProfileId.
    if (!serverMode) {
      const demoTier = getDemoTier()
      const demoProfile = demoTier
        ? profiles().find((p) => p.name === DEMO_PROFILE_NAME[demoTier])
        : undefined
      if (demoProfile) {
        localStorage.setItem('currentProfileId', String(demoProfile.id))
        localStorage.setItem('selectedProfileIds', JSON.stringify([demoProfile.id]))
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
      if (REDESIGN_CAN_OPEN && redesignShown()) {
        preloadPageTransition(initialPage)
      }
    }

    // (The quick entries' categories and accounts load when one opens; see quickCategories above.)

    // Command Bar shortcut: Ctrl/Cmd+K (quick entry) or the legacy Ctrl/Cmd+Shift+T.
    const handleQuickAddKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const openK = mod && !e.shiftKey && (e.key === 'k' || e.key === 'K')
      const openT = mod && e.shiftKey && (e.key === 't' || e.key === 'T')
      if (openK || openT) {
        e.preventDefault()
        openQuickAdd()
      }
    }
    document.addEventListener('keydown', handleQuickAddKey)
    lateTeardowns.push(() => {
      document.removeEventListener('keydown', handleQuickAddKey)
    })

    // Where the redesign gate can open, the single-key shortcuts (core/singleKeys.ts): "?" opens
    // the keyboard-shortcuts guide, and with the gate open N presses the add button and T opens the
    // quick entry; Settings can turn all three off. None fires while typing in a field or over App's
    // own modals and menus. N and T also stand aside for any dialog, a running tour and the
    // period's orbit. The open add fan hears N and T first.
    const handleSingleKeys = (e: KeyboardEvent) => {
      const shortcut = singleKey(e, redesignShown(), singleKeyShortcuts())
      if (shortcut === null) return
      if (isEditableTarget(document.activeElement)) return
      // Don't stack on top of an already-open modal/menu.
      if (isQuickAddOpen() || isLoginModalOpen() || isProfileModalOpen() || showDropdown()) return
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
    // A production build with the gate closed has only "?", which opens the keyboard-shortcuts
    // guide (skipped while typing in a field), as it always has.
    const handleHelpKey = REDESIGN_CAN_OPEN
      ? handleSingleKeys
      : (e: KeyboardEvent) => {
          if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return
          if (isEditableTarget(document.activeElement)) return
          // Don't stack on top of an already-open modal/menu.
          if (isQuickAddOpen() || isLoginModalOpen() || isProfileModalOpen() || showDropdown()) {
            return
          }
          e.preventDefault()
          setShowShortcuts(true)
        }
    document.addEventListener('keydown', handleHelpKey)
    lateTeardowns.push(() => {
      document.removeEventListener('keydown', handleHelpKey)
    })

    // Global period stepping: ←/→ moves the focus period on every page. Guarded so
    // it never fires while typing, while a modal/dropdown is open, or while the
    // PeriodOrbit popup (which owns its own arrow keys) is up.
    const handlePeriodKeys = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (orbitOpen()) return
      // The open add fan owns the arrows: they walk its chips.
      if (REDESIGN_CAN_OPEN && orbitAddOpen()) return
      // A running tour owns ←/→ (Spotlight registers its own handler on window). Both used to
      // fire on one keypress, so the focus period drifted a month for every step walked and
      // the user came out of the tour on a different period than they went in.
      if (spotlightActive()) return
      if (isQuickAddOpen() || isLoginModalOpen() || isProfileModalOpen() || showDropdown()) return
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
    if (loggedIn || !serverMode) void maybeOfferOnboarding(() => disposed)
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
    if (orbitOpen() || isQuickAddOpen() || isLoginModalOpen() || isProfileModalOpen()) return
    if (REDESIGN_CAN_OPEN && orbitAddOpen()) return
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
      setActivePage(step.requiredPage as PageName)
      window.location.hash = step.requiredPage
    }
  })

  // Listen for unauthorized API calls
  const handleAuthRequired = () => {
    // Clear profile state and prompt login
    setIsAuthenticated(false)
    setCurrentProfile(null)
    localStorage.removeItem('currentProfileId')
    handleLogin()
  }
  window.addEventListener('auth:required', handleAuthRequired)
  onCleanup(() => {
    window.removeEventListener('auth:required', handleAuthRequired)
  })

  // The Worker refused a request because the account's address is not confirmed (apiFetch):
  // Confirm your email replaces the app, as it does at boot.
  const handleEmailUnconfirmed = () => {
    void api.signedInAccount().then((account) => {
      if (account === null || !waitsForConfirmLink(account)) return
      setConfirmGate(account)
      setIsAuthenticated(false)
    })
  }
  window.addEventListener(EMAIL_UNCONFIRMED_EVENT, handleEmailUnconfirmed)
  onCleanup(() => {
    window.removeEventListener(EMAIL_UNCONFIRMED_EVENT, handleEmailUnconfirmed)
  })

  // Navigation items with icons for sidebar
  const navItems = [
    {
      name: 'dashboard' as PageName,
      label: 'Dashboard',
      icon: (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </>
      ),
    },
    {
      name: 'transactions' as PageName,
      label: 'Transactions',
      icon: (
        <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      ),
    },
    {
      name: 'categories' as PageName,
      label: 'Categories',
      icon: <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />,
    },
    {
      name: 'budgets' as PageName,
      label: 'Budgets',
      icon: (
        <path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      ),
    },
    {
      name: 'loans' as PageName,
      label: 'Loans',
      icon: (
        <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      ),
    },
    {
      name: 'goals' as PageName,
      label: 'Savings Goals',
      icon: <path d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />,
    },
    {
      name: 'bills' as PageName,
      label: 'Bills',
      icon: (
        <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
      ),
    },
    {
      name: 'progress' as PageName,
      label: 'Progress',
      // A line climbing inside its axes. The old glyph drew a pie wedge and a bar chart on
      // top of each other in the same 24 units and read as neither. Distinct from Savings
      // Goals (the bare trending-up line) by the axes, and from Budgets (bars) by not
      // being bars.
      icon: <path d="M4 4v16h16M19 9h-4m4 0v4m0-4l-6 6-3-3-3.5 3.5" />,
    },
    {
      name: 'rentBuy' as PageName,
      label: 'Rent vs Buy',
      icon: (
        <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      ),
    },
    {
      name: 'compound' as PageName,
      label: 'Compound Interest',
      icon: (
        <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      ),
    },
    {
      name: 'emergency' as PageName,
      label: 'Emergency Fund',
      icon: <path d="M13 10V3L4 14h7v7l9-11h-7z" />,
    },
    {
      name: 'import' as PageName,
      label: 'Import',
      icon: <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />,
    },
    {
      name: 'accounts' as PageName,
      label: 'Accounts',
      icon: (
        <path d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
      ),
    },
    {
      name: 'counterparties' as PageName,
      label: 'Counterparties',
      icon: (
        <path d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
      ),
    },
    {
      name: 'portfolio' as PageName,
      label: 'Portfolio',
      icon: (
        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
      ),
    },
    {
      name: 'tags' as PageName,
      label: 'Tags',
      icon: (
        <>
          <path d="M7 7h.01M3 5v6.586a1 1 0 00.293.707l8.414 8.414a2 2 0 002.828 0l5.586-5.586a2 2 0 000-2.828l-8.414-8.414A1 1 0 0010.586 3H5a2 2 0 00-2 2z" />
        </>
      ),
    },
    {
      name: 'retirement' as PageName,
      label: 'Retirement',
      icon: <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />,
    },
    {
      name: 'housing' as PageName,
      label: 'Housing',
      icon: (
        <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      ),
    },
    {
      name: 'analytics' as PageName,
      label: 'Analytics',
      icon: (
        <path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      ),
    },
    {
      name: 'settings' as PageName,
      label: 'Settings',
      icon: (
        <>
          <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ),
    },
  ]

  // --- Sidebar grouping: collapsible, indented sub-groups with persisted open state ---
  const navByName: Record<string, (typeof navItems)[number]> = {}
  for (const item of navItems) navByName[item.name] = item
  const pick = (...names: string[]) =>
    names.map((n) => navByName[n]).filter((x): x is (typeof navItems)[number] => Boolean(x))
  const navSections: { group?: string; items: (typeof navItems)[number][] }[] = [
    { items: pick('dashboard', 'transactions', 'categories', 'accounts', 'bills', 'progress') },
    { group: 'Planning', items: pick('budgets', 'goals', 'loans', 'retirement') },
    { group: 'Calculators', items: pick('compound', 'emergency', 'rentBuy') },
    { group: 'Analytics', items: pick('analytics', 'portfolio', 'tags') },
    { items: pick('housing', 'counterparties', 'import', 'settings') },
  ]

  const loadOpenGroups = (): Record<string, boolean> => {
    try {
      const raw = localStorage.getItem('sidebarGroupsOpen')
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  }
  const [openGroups, setOpenGroups] = createSignal<Record<string, boolean>>(loadOpenGroups())
  const groupHasActive = (items: (typeof navItems)[number][]) =>
    items.some((it) => it.name === activePage())
  // A group renders expanded when the user hasn't collapsed it (default open) OR it
  // holds the current page (so the active item is always visible even if collapsed).
  const isGroupExpanded = (section: { group?: string; items: (typeof navItems)[number][] }) =>
    (openGroups()[section.group ?? ''] ?? true) || groupHasActive(section.items)
  const toggleGroup = (group: string) => {
    const next = { ...openGroups(), [group]: !(openGroups()[group] ?? true) }
    setOpenGroups(next)
    try {
      localStorage.setItem('sidebarGroupsOpen', JSON.stringify(next))
    } catch {
      /* ignore quota / disabled storage */
    }
  }

  const navLink = (item: (typeof navItems)[number]) => (
    <a
      href={`#${item.name}`}
      data-test-id={`nav-link-${item.name}`}
      class={
        activePage() === item.name ? layoutStyles.sidebarNavActive : layoutStyles.sidebarNavLink
      }
      onClick={(e) => {
        e.preventDefault()
        setActivePage(item.name)
        setSidebarCollapsed(true)
        window.location.hash = item.name
      }}
    >
      <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
        {item.icon}
      </svg>
      <span>{item.label}</span>
    </a>
  )

  // The Orbit rail (brand redesign, behind core/redesignGate.ts) takes the sidebar block's place
  // when the gate is open, at every width. The shell's data-rail moves main over by the rail's
  // width; on a phone it says 'drawer', and the rail is a drawer behind the toggle, which sits in a
  // strip of its own at the top (RailDrawer).
  //
  // The rail is a chunk of its own (OrbitRail/lazyOrbitRail.ts), asked for by index.tsx as the app
  // starts. Its own boundary keeps a late or failed chunk to the rail's column: the placeholder
  // holds the rail's width and ground until it arrives, RailFailed offers a reload there if it never
  // does, and the page beside it renders and works either way.
  //
  // REDESIGN_CAN_OPEN folds to false in a production build with the gate closed, and the column
  // goes from it with all it draws: the boundary, the drawer, RailFailed and its glyph.
  const railShown = REDESIGN_CAN_OPEN && redesignShown()

  // The floating quick-add button: the way in with the gate closed, and where it can open, what
  // holds the add button's place until its chunk is in, or for good if it never comes. On a profile
  // the person may not change it holds the add button's place too, dimmed, and a press says why.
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

  // With the gate open, the add button and its fan (OrbitAdd/lazyOrbitAdd.ts), a chunk of its own
  // that index.tsx asks for as the app starts. Its own boundary keeps a late or failed chunk to the
  // button: the quick-add button holds its place, the same size and place, and a press opens the
  // quick entry on every page. The root boundary would put a crash screen in place of the app.
  // `request` is the same request index.tsx made, so a chunk that stalls past CHUNK_WAIT_MS still
  // takes its place when it comes, and one that fails after that reloads nothing by itself. Focus on
  // the quick-add button moves to the add button as it arrives, never to a chip of the shut fan.
  //
  // REDESIGN_CAN_OPEN folds to false in a production build with the gate closed, which draws the
  // quick-add button alone and has none of the rest: the boundary, the fan's chunk and its keys.
  const orbitAddShown = REDESIGN_CAN_OPEN && redesignShown()
  const addButton = REDESIGN_CAN_OPEN
    ? () =>
        orbitAddShown ? (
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
        ) : (
          quickAddButton()
        )
    : quickAddButton
  const orbitRail = REDESIGN_CAN_OPEN
    ? () => [
        <RailStrip
          name={() => navByName[activePage()]?.label}
          page={activePage}
          trailingActive={() => railMode() === 'drawer'}
          trailing={(titleShown) => (
            <Show when={railMode() === 'drawer'}>
              <ExampleDataBanner
                variant="strip"
                compact={titleShown()}
                serverMode={serverMode}
                onCreateAccount={handleLogin}
              />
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
              signedIn: () => Boolean(serverMode && isAuthenticated() && currentProfile()),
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
              // Logout is a row in the popover: it closes first, without writing ticks that never
              // applied, so nothing refetches for a session that is ending.
              onLogout: () => {
                setShowDropdown(false)
                setSelectedProfileIds(getSelectedProfileIds())
                if (railMode() === 'drawer') setSidebarCollapsed(true)
                void handleLogout()
              },
              chipRef: (el) => (profileButton = el),
            }}
          />
        </ChunkBoundary>,
      ]
    : () => null

  return (
    <Show when={!isResetRoute} fallback={<ResetPassword />}>
      <Show when={!_isLoading()} fallback={<OrbitBootScreen />}>
        <Show
          when={!serverMode || isAuthenticated()}
          fallback={
            <Show when={confirmGate() !== null} fallback={<LoginScreen />}>
              <ConfirmEmailScreen
                email={confirmGate()?.email ?? ''}
                billingAccount={confirmGate()?.billingAccount ?? false}
                onSignOut={() => {
                  void handleLogout()
                }}
              />
            </Show>
          }
        >
          <Suspense fallback={<OrbitBootScreen label="Loading…" />}>
            {/* The shell. While the setup wizard covers the screen it is inert and unpainted
                (see .shell in Layout.module.css); the wizard and the confirm dialog it asks
                through sit outside it. */}
            <div
              class={layoutStyles.shell}
              inert={onboardingOpen()}
              data-test-id="app-shell"
              data-rail={railShown ? railMode() : undefined}
            >
              {/* prettier-ignore */}
              <Show when={!railShown} fallback={orbitRail()}>
              <div
                class={layoutStyles.sidebar}
                classList={{ [layoutStyles.collapsed]: sidebarCollapsed() }}
              >
                <div class={layoutStyles.sidebarLogo}>
                  <h1>
                    <LogoMark size={26} />
                    Token Circles
                  </h1>
                  <p>Your money, in clear orbit</p>
                </div>
                <div class={profileStyles.profileSelector}>
                  <div class={profileStyles.profileDropdown}>
                    <button
                      ref={profileButton}
                      class={profileStyles.profileDropdownBtn}
                      data-test-id="profile-dropdown-btn"
                      onClick={toggleDropdown}
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        width: '100%',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          gap: '8px',
                          'min-width': 0,
                        }}
                      >
                        <div
                          style={{
                            width: '24px',
                            height: '24px',
                            'border-radius': '50%',
                            background: 'var(--primary)',
                            color: 'var(--on-primary)',
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'center',
                            'font-size': '12px',
                            'font-weight': 'bold',
                            'flex-shrink': 0,
                          }}
                        >
                          {currentProfile()?.name.charAt(0).toUpperCase() || '?'}
                        </div>
                        <span
                          style={{
                            'font-weight': 600,
                            overflow: 'hidden',
                            'text-overflow': 'ellipsis',
                            'white-space': 'nowrap',
                          }}
                        >
                          {selectedProfileIds().length > 1
                            ? profiles()
                                .filter((p) => selectedProfileIds().includes(p.id))
                                .map((p) => p.name)
                                .join(' & ')
                            : currentProfile()?.name || 'Not Logged In'}
                        </span>
                      </div>
                      <svg
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                        style={{
                          width: '16px',
                          height: '16px',
                          transition: 'transform 0.2s',
                          transform: showDropdown() ? 'rotate(180deg)' : 'none',
                        }}
                      >
                        <path d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    <div
                      class={`${profileStyles.profileDropdownMenu} ${showDropdown() ? profileStyles.visible : ''}`}
                    >
                      <div class={profileStyles.profileDropdownHeader}>
                        {uniqueProfiles().length === 0
                          ? 'No profiles'
                          : `Profiles (${selectedProfileIds().length} of ${uniqueProfiles().length} selected)`}
                      </div>
                      <Show when={uniqueProfiles().length > 0}>
                        <For each={uniqueProfiles()}>
                          {(profile) => (
                            <div
                              data-profile-id={profile.id}
                              class={`${profileStyles.profileDropdownItem} ${currentProfile()?.id === profile.id ? profileStyles.active : ''}`}
                            >
                              <label class={profileStyles.profileCheckHit}>
                                <input
                                  type="checkbox"
                                  class={profileStyles.profileCheck}
                                  aria-label={`Include ${profile.name}`}
                                  checked={selectedProfileIds().includes(profile.id)}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                  }}
                                  onchange={() => {
                                    toggleProfileSelection(profile.id)
                                  }}
                                />
                              </label>
                              <span
                                style={{ flex: 1, cursor: 'pointer' }}
                                onClick={() => {
                                  selectProfile(profile.id)
                                }}
                                title="Set as primary profile"
                              >
                                {profile.name}
                              </span>
                              {currentProfile()?.id === profile.id && (
                                <span class={profileStyles.primaryTag}>primary</span>
                              )}
                              <Show when={isTotalsOnly(profile)}>
                                <span
                                  class={profileStyles.primaryTag}
                                  data-test-id="profile-totals-only-tag"
                                  title="Its owner shares totals and charts only"
                                >
                                  totals only
                                </span>
                              </Show>
                              <Show when={isViewOnly(profile)}>
                                <span
                                  class={profileStyles.primaryTag}
                                  data-test-id="profile-view-only-tag"
                                  title="Its owner shares every record to see, none to change"
                                >
                                  view only
                                </span>
                              </Show>
                            </div>
                          )}
                        </For>
                      </Show>

                      <div
                        class={profileStyles.profileDropdownItem}
                        data-test-id="profile-create-item"
                        onClick={() => {
                          setIsProfileModalOpen(true)
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          style={{ 'margin-right': '8px' }}
                        >
                          <path d="M12 4v16m8-8H4" />
                        </svg>
                        Create Profile
                      </div>

                      {serverMode && isAuthenticated() && currentProfile() ? (
                        <>
                          <div class={profileStyles.profileDropdownDivider}></div>
                          <div
                            class={profileStyles.profileDropdownItem}
                            onClick={handleLogin}
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              style={{ 'margin-right': '8px' }}
                            >
                              <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                              <circle cx="12" cy="7" r="4" />
                            </svg>
                            Manage Account
                          </div>
                        </>
                      ) : (
                        <>
                          <div class={profileStyles.profileDropdownDivider}></div>
                          <Show when={!serverMode && currentProfile()}>
                            <div
                              class={profileStyles.profileDropdownStatus}
                              data-test-id="household-auth-status"
                            >
                              {isExampleProfileName(currentProfile()?.name)
                                ? 'Example data'
                                : 'This browser only'}
                            </div>
                          </Show>
                          <button
                            type="button"
                            class={profileStyles.profileDropdownItem}
                            data-test-id="household-sign-in"
                            onClick={handleLogin}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              style={{ 'margin-right': '8px' }}
                            >
                              <path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M13.8 12H3" />
                            </svg>
                            Sign In
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <Show when={(serverMode && isAuthenticated() && currentProfile()) || !currentProfile()}>
                  <div style={{ padding: '0 16px', 'margin-bottom': '12px' }}>
                    {serverMode && isAuthenticated() && currentProfile() ? (
                      <div
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          gap: '8px',
                          padding: '6px 0',
                        }}
                      >
                        <svg
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          viewBox="0 0 24 24"
                          style={{ 'flex-shrink': 0 }}
                        >
                          <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                        <span
                          style={{
                            flex: 1,
                            'font-size': '13px',
                            'font-weight': 500,
                            overflow: 'hidden',
                            'text-overflow': 'ellipsis',
                            'white-space': 'nowrap',
                          }}
                        >
                          {currentProfile()?.name}
                        </span>
                        <button
                          type="button"
                          class={`${layoutStyles.btn} ${layoutStyles.btnGhost} ${layoutStyles.btnSm}`}
                          onClick={handleLogout}
                          title="Logout"
                          style={{ padding: '4px 6px', 'flex-shrink': 0 }}
                        >
                          <svg
                            width="16"
                            height="16"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                          >
                            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
                          </svg>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        class={`${layoutStyles.btn} ${layoutStyles.btnPrimary}`}
                        style={{ width: '100%' }}
                        onClick={handleLogin}
                      >
                        <svg
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          viewBox="0 0 24 24"
                        >
                          <path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M13.8 12H3" />
                        </svg>
                        Login
                      </button>
                    )}
                  </div>
                </Show>
                <nav class={layoutStyles.sidebarNav}>
                  <For each={navSections}>
                    {(section) => (
                      <Show
                        when={section.group}
                        fallback={<For each={section.items}>{(item) => navLink(item)}</For>}
                      >
                        <div class={layoutStyles.sidebarGroup}>
                          <button
                            type="button"
                            class={`${layoutStyles.sidebarGroupHeader}${
                              groupHasActive(section.items)
                                ? ` ${layoutStyles.sidebarGroupActive}`
                                : ''
                            }`}
                            aria-expanded={isGroupExpanded(section)}
                            onClick={() => {
                              toggleGroup(section.group!)
                            }}
                          >
                            <span>{section.group}</span>
                            <svg
                              class={`${layoutStyles.sidebarChevron}${
                                isGroupExpanded(section)
                                  ? ` ${layoutStyles.sidebarChevronOpen}`
                                  : ''
                              }`}
                              width="14"
                              height="14"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              viewBox="0 0 24 24"
                            >
                              <path d="M9 5l7 7-7 7" />
                            </svg>
                          </button>
                          <Show when={isGroupExpanded(section)}>
                            <div class={layoutStyles.sidebarGroupItems}>
                              <For each={section.items}>{(item) => navLink(item)}</For>
                            </div>
                          </Show>
                        </div>
                      </Show>
                    )}
                  </For>
                  <button
                    class={layoutStyles.sidebarNavLink}
                    data-test-id="whats-new-btn"
                    style={{
                      'margin-top': '8px',
                      'border-top': '1px solid rgba(255,255,255,0.08)',
                      'padding-top': '16px',
                    }}
                    onClick={() => {
                      setShowTourSelection(true)
                      setSidebarCollapsed(true)
                    }}
                  >
                    <svg
                      width="18"
                      height="18"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                    <span>Tours</span>
                  </button>
                </nav>
              </div>
              {/* The old drawer's overlay. The rail's drawer draws a scrim of its own. */}
              <Show when={!sidebarCollapsed()}>
                <div
                  class={layoutStyles['sidebar-overlay']}
                  onClick={() => {
                    setSidebarCollapsed(true)
                  }}
                />
              </Show>
              </Show>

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
                {/* Above the page host, not inside it: the address is an account matter, and the
                  pages here stay mounted and hidden, so a per-page home would render it once
                  per page. */}
                <VerifyEmailBanner />
                <Show when={!(railShown && railMode() === 'drawer')}>
                  <ExampleDataBanner serverMode={serverMode} onCreateAccount={handleLogin} />
                </Show>
                {REDESIGN_CAN_OPEN && railShown ? <GlobalHeaderActions variant="fallback" /> : null}
                <AchievementsHost />
                {Object.entries(allPages).map(([name, page]) => (
                  <Show when={mountedPages().has(name)}>
                    <div style={{ display: activePage() === name ? 'block' : 'none' }}>
                      <Suspense fallback={<div class={layoutStyles.pageLoader}>Loading...</div>}>
                        {/* The page's last resort, for whatever escaped its widgets' own
                            boundaries: plain words and a way on (PageFailure), never the raw
                            error. Stale-chunk rejections from Solid's lazy() routes escalate to
                            the root ErrorBoundary instead: Try again calls reset() against the
                            already-rejected lazy() promise and cannot recover, whereas root
                            handles the one-time reloadToLatest() or shows the update screen. */}
                        <ErrorBoundary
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
                              fallback={
                                <ReadOnlyPage what="An import adds records, so it needs a profile you can change." />
                              }
                            >
                              <Show when={RECORD_PAGES.has(name)}>
                                <ViewOnlyBanner />
                              </Show>
                              <Dynamic component={page} data-testid={`page-${name}`} />
                            </Show>
                          </Show>
                        </ErrorBoundary>
                      </Suspense>
                    </div>
                  </Show>
                ))}
              </main>

              <Show when={isLoginModalOpen()}>
                <LoginModal
                  returnFocusTo={() =>
                    railShown && railMode() === 'drawer' ? mobileToggle : profileButton
                  }
                  onClose={() => {
                    setIsLoginModalOpen(false)
                  }}
                  onSuccess={handleLoginSuccess}
                />
              </Show>

              <Show when={isProfileModalOpen()}>
                <ProfileModal
                  returnFocusTo={() =>
                    railShown && railMode() === 'drawer' ? mobileToggle : profileButton
                  }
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
              </Show>

              {REDESIGN_CAN_OPEN && railShown ? (
                <ErrorBoundary fallback={() => null}>
                  <Suspense fallback={null}>
                    <LazyGlobalUtilityHost
                      household={{
                        profiles: uniqueProfiles,
                        selectedIds: selectedProfileIds,
                        currentId: () => currentProfile()?.id,
                        signedIn: () =>
                          Boolean(serverMode && isAuthenticated() && currentProfile()),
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
                        onLogout: () => {
                          setShowDropdown(false)
                          setSelectedProfileIds(getSelectedProfileIds())
                          if (railMode() === 'drawer') setSidebarCollapsed(true)
                          void handleLogout()
                        },
                      }}
                    />
                  </Suspense>
                </ErrorBoundary>
              ) : null}

              <CommandBar
                isOpen={isQuickAddOpen}
                onClose={() => {
                  setIsQuickAddOpen(false)
                }}
                categories={quickCategories}
                accounts={quickAccounts}
                onSave={() => {
                  toast('Entry added', 'success')
                  bumpProfileVersion()
                }}
              />

              {/* Floating quick-add — the universal way in (works on touch, where
                the ⌘K command bar has no shortcut). Opens the Guided Orbit. Behind the redesign
                gate the add button and its fan take its place (addButton above). */}
              {addButton()}

              <GuidedOrbit
                isOpen={isGuidedOpen}
                onClose={() => setIsGuidedOpen(false)}
                categories={quickCategories}
                accounts={quickAccounts}
                onSave={() => {
                  toast('Entry added', 'success')
                  bumpProfileVersion()
                }}
              />

              <Show when={spotlightActive()}>
                <Spotlight />
              </Show>

              <Show when={showShortcuts()}>
                <KeyboardShortcutsModal onClose={() => setShowShortcuts(false)} />
              </Show>

              <Show when={showTourSelection()}>
                <TourSelectionModal />
              </Show>

              <PasskeyNudge />
            </div>

            <Show when={onboardingOpen()}>
              <OnboardingWizard selectProfiles={applyProfileSelection} />
            </Show>

            <ConfirmDialog />
          </Suspense>
        </Show>
      </Show>
    </Show>
  )
}
