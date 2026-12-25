/**
 * Lazy-loaded app-wide host for the lifted Search and Activity (notifications) panels.
 *
 * Mounted once inside App.tsx. Owns:
 * - Global `/` keyboard shortcut to open Search from any page
 * - Live Activity unread-dot synchronization across profiles
 * - Auto-closing panels on page switch or phone drawer open
 * - Single fixed panel surface anchored cleanly clear of the Orbit add button
 */
import { createEffect, on, onCleanup, onMount, Show } from 'solid-js'
import { getSidebarCollapsed, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import {
  activeDashboardFocus,
  closeGlobalUtilityPanel,
  globalUtilityPanel,
  openGlobalUtilityPanel,
  selectDashboardFocusGlobal,
  setGlobalUnreadActivity,
  setGlobalUtilityHostMounted,
} from '../../core/globalUtilityStore'
import { EASE } from '../../core/motion'
import { createBillEditorLauncher } from '../../features/billsRedesign/billEditorLauncher'
import ActivityPanel from '../../features/dashboardRedesign/ActivityPanel'
import {
  getUnreadActivityCount,
  refreshActivityFeeds,
  resetActivityStore,
} from '../../features/dashboardRedesign/activityStore'
import { dashboardBills } from '../../features/dashboardRedesign/dashboardBills'
import SearchPanel from '../../features/dashboardRedesign/SearchPanel'
import { openOver } from '../../utils/openSheet'
import { railMode } from '../OrbitRail/railState'
import { UTILITY } from './globalUtility.messages'
import styles from './GlobalUtilityHost.module.css'
import ProfilePanel from './ProfilePanel'
import type { GlobalUtilityPanelKind } from '../../core/globalUtilityStore'
import type { BillEditorLauncher } from '../../features/billsRedesign/billEditorLauncher'
import type { GlobalHouseholdActions } from './ProfilePanel'

export interface GlobalUtilityHostProps {
  readonly household?: GlobalHouseholdActions
}

function GlobalPanelFrame(props: {
  readonly kind: GlobalUtilityPanelKind
  readonly activePage: string
  readonly household?: GlobalHouseholdActions
  readonly billEditor: BillEditorLauncher
  readonly onClose: (returnFocus: boolean) => void
}) {
  let panelRef: HTMLDivElement | undefined
  let closing = false

  const closeWithFade = (returnFocus: boolean) => {
    if (closing) return
    closing = true
    const el = panelRef
    if (el && typeof el.animate === 'function') {
      const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 120,
        easing: EASE.exit,
        fill: 'forwards',
      })
      void anim.finished.finally(() => {
        props.onClose(returnFocus)
      })
      return
    }
    props.onClose(returnFocus)
  }

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (panelRef && openOver(panelRef)) return
        if (props.kind === 'search') {
          const active = document.activeElement
          if (
            active instanceof HTMLInputElement &&
            active.getAttribute('data-test-id') === 'dashboard-search-input' &&
            active.value.trim().length > 0
          ) {
            return
          }
        }
        e.preventDefault()
        e.stopPropagation()
        closeWithFade(true)
      }
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target || !panelRef) return
      if (panelRef.contains(target)) return
      const button = (target as HTMLElement).closest?.('[data-header-panel-trigger]')
      if (button) return
      closeWithFade(false)
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown)
    onCleanup(() => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown)
    })
  })

  return (
    <div
      ref={panelRef}
      class={styles.dialog}
      role="dialog"
      aria-label={UTILITY.panel(props.kind)}
      data-holds-news=""
      data-test-id={`dashboard-panel-${props.kind}`}
    >
      <div class={styles.panelHeader}>
        <h2 class={styles.panelTitle}>{UTILITY.panel(props.kind)}</h2>
        <button
          type="button"
          class={styles.closeBtn}
          aria-label={UTILITY.closePanel(props.kind)}
          onClick={() => {
            props.onClose(true)
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <Show when={props.kind === 'search'}>
        <SearchPanel
          focus={activeDashboardFocus()}
          activePage={props.activePage}
          onSelectFocus={selectDashboardFocusGlobal}
          onClose={() => {
            props.onClose(false)
          }}
          billEditor={props.billEditor}
        />
      </Show>

      <Show when={props.kind === 'activity'}>
        <ActivityPanel
          onSelectFocus={selectDashboardFocusGlobal}
          onClose={() => {
            props.onClose(false)
          }}
          billEditor={props.billEditor}
        />
      </Show>

      <Show when={props.kind === 'profile' && Boolean(props.household)}>
        <ProfilePanel household={props.household!} onClose={props.onClose} />
      </Show>
    </div>
  )
}

export function GlobalUtilityHost(props: GlobalUtilityHostProps) {
  const state = useAppState()

  onMount(() => {
    setGlobalUtilityHostMounted(true)

    const onSlashKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      const trigger = document.querySelector<HTMLElement>('[data-global-utility="search"]')
      openGlobalUtilityPanel('search', trigger)
    }

    document.addEventListener('keydown', onSlashKey)
    onCleanup(() => {
      document.removeEventListener('keydown', onSlashKey)
      setGlobalUtilityHostMounted(false)
      resetActivityStore()
    })
  })

  // Keep global unread count synced reactively with activityStore.
  createEffect(() => {
    setGlobalUnreadActivity(getUnreadActivityCount())
  })

  // Hydrate activity feeds once and whenever the active profile or household state changes
  // (including background-tab resume via invalidateAllEntities) so the bell dot stays accurate
  // on every page without waiting for a Dashboard visit. A page that lists the bills reads them on
  // the same bump (Budgets): one request for both.
  createEffect(
    on([() => state.profileVersion, () => entityVersion('households')], () => {
      void refreshActivityFeeds({ bills: () => dashboardBills(0) })
    })
  )

  // Close an open Search/Activity panel when navigating to another page.
  createEffect(
    on(
      () => state.page,
      () => {
        if (globalUtilityPanel() !== null) closeGlobalUtilityPanel(false)
      },
      { defer: true }
    )
  )

  // Close an open Search/Activity/Profile panel if the phone Orbit drawer slides open.
  createEffect(() => {
    if (railMode() === 'drawer' && !getSidebarCollapsed() && globalUtilityPanel() !== null) {
      closeGlobalUtilityPanel(false)
    }
  })

  // Close the phone-only Profile panel if the viewport widens past a phone.
  createEffect(
    on(
      () => railMode() === 'drawer',
      (phone) => {
        if (!phone && globalUtilityPanel() === 'profile') {
          closeGlobalUtilityPanel(false)
        }
      },
      { defer: true }
    )
  )

  // A bill Search finds or Activity lists opens in the bill editor. The panel closes as it opens, so
  // the editor's dialog is drawn here, beside the panel rather than inside it.
  const billEditor = createBillEditorLauncher()

  return (
    <>
      <Show when={globalUtilityPanel()}>
        {(kind) => (
          <GlobalPanelFrame
            kind={kind()}
            activePage={state.page}
            household={props.household}
            billEditor={billEditor}
            onClose={(returnFocus) => {
              closeGlobalUtilityPanel(returnFocus)
            }}
          />
        )}
      </Show>
      <billEditor.Dialog />
    </>
  )
}
