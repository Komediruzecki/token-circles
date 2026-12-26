import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import { useAppState } from '../../core/appStore'
import {
  closeGlobalUtilityPanel,
  globalUtilityHostMounted,
  globalUtilityPanel,
} from '../../core/globalUtilityStore'
import { PAGES } from '../../core/pages.messages'
import { usePeriod } from '../../core/periodStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { stepLabel } from '../../utils/period'
import { getUnreadActivityCount } from './activityStore'
import { DASHBOARD } from './dashboard.messages'
import { DASHBOARD_FOCUSES, FOCUS_ITEMS } from './dashboardFocus'
import styles from './DashboardHeader.module.css'
import DashboardTagFilter from './DashboardTagFilter'
import HeaderPanel from './HeaderPanel'
import { VIEWS } from './views.messages'
import type * as Models from '../../types/models'
import type { BillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import type { DashboardFocus } from './dashboardFocus'
import type { HeaderPanelKind } from './HeaderPanel'

export interface DashboardHeaderProps {
  focus: DashboardFocus
  onSelectFocus: (focus: DashboardFocus) => void
  tags: Models.Tag[]
  selectedTagId: number | null
  onSelectTag: (tagId: number | null) => void
  onRefresh: () => void
  visibleWidgets: string[]
  onToggleWidget: (id: string) => void
  onResetWidgets: () => void
  /** Reset to defaults would change nothing. */
  widgetsAtDefaults: boolean
  /** Opens a bill found by Search in the bill editor: the Dashboard's own, drawn by the page. */
  billEditor?: BillEditorLauncher
}

export default function DashboardHeader(props: DashboardHeaderProps) {
  const state = useAppState()
  const { period, step, helpers } = usePeriod()
  const [orbitOpen, setOrbitOpen] = createSignal(false)
  const [openPanel, setOpenPanel] = createSignal<HeaderPanelKind | null>(null)
  const [stuck, setStuck] = createSignal(false)
  const unreadActivityCount = createMemo(() => getUnreadActivityCount())

  let headerRef: HTMLElement | undefined
  let searchBtn: HTMLButtonElement | undefined
  let activityBtn: HTMLButtonElement | undefined
  let viewsBtn: HTMLButtonElement | undefined
  const pillRefs: Partial<Record<DashboardFocus, HTMLButtonElement>> = {}

  createEffect(() => {
    if (globalUtilityPanel() !== null) {
      setOpenPanel(null)
    }
  })

  onMount(() => {
    const onSlashKey = (e: KeyboardEvent) => {
      if (globalUtilityHostMounted()) return
      if (state.page !== 'dashboard') return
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
      e.preventDefault()
      setOpenPanel('search')
    }
    document.addEventListener('keydown', onSlashKey)
    onCleanup(() => {
      document.removeEventListener('keydown', onSlashKey)
    })

    if (typeof IntersectionObserver === 'undefined' || !headerRef) return
    const top = parseFloat(window.getComputedStyle(headerRef).top)
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(entry !== undefined && entry.intersectionRatio < 1)
      },
      { threshold: [1], rootMargin: `-${Number.isFinite(top) ? top + 1 : 1}px 0px 0px 0px` }
    )
    observer.observe(headerRef)
    onCleanup(() => {
      observer.disconnect()
    })
  })

  const triggerFor = (kind: HeaderPanelKind | null): HTMLButtonElement | undefined => {
    if (kind === 'search') return searchBtn
    if (kind === 'activity') return activityBtn
    if (kind === 'views') return viewsBtn
    return undefined
  }

  const togglePanel = (kind: HeaderPanelKind) => {
    if (kind === 'views' && globalUtilityHostMounted()) {
      closeGlobalUtilityPanel(false)
    }
    setOpenPanel((cur) => (cur === kind ? null : kind))
  }

  const closePanel = (returnFocus: boolean) => {
    const closing = openPanel()
    setOpenPanel(null)
    if (returnFocus) triggerFor(closing)?.focus()
  }

  const handleFocusKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % DASHBOARD_FOCUSES.length
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + DASHBOARD_FOCUSES.length) % DASHBOARD_FOCUSES.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = DASHBOARD_FOCUSES.length - 1

    const nextFocus = DASHBOARD_FOCUSES[nextIndex]!
    props.onSelectFocus(nextFocus)
    pillRefs[nextFocus]?.focus()
  }

  return (
    <header
      ref={headerRef}
      class={styles.header}
      classList={{
        [styles.headerSticky]: stickyPeriodBar(),
        [styles.headerStuck]: stickyPeriodBar() && stuck(),
      }}
      data-test-id="dashboard-header"
      data-tour="dashboard-header"
      data-sticky={stickyPeriodBar() ? 'on' : 'off'}
      data-stuck={stickyPeriodBar() && stuck() ? 'true' : 'false'}
    >
      <div class={styles.titleWrap}>
        <PageTitle>{PAGES.dashboard}</PageTitle>
      </div>

      <div class={styles.periodWrap} data-test-id="dashboard-period" data-tour="dashboard-period">
        <button
          type="button"
          class={styles.stepBtn}
          aria-label={stepLabel(period(), -1)}
          data-test-id="period-prev"
          onClick={() => {
            step(-1)
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M15 6l-6 6 6 6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <button
          type="button"
          class={styles.periodLabelBtn}
          aria-haspopup="dialog"
          aria-expanded={orbitOpen()}
          data-test-id="period-label"
          onClick={() => setOrbitOpen(true)}
        >
          <span>{helpers.label(period())}</span>
        </button>

        <button
          type="button"
          class={styles.stepBtn}
          aria-label={stepLabel(period(), 1)}
          data-test-id="period-next"
          onClick={() => {
            step(1)
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M9 6l6 6-6 6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>

      <div class={styles.focusWrap}>
        <div class={styles.focusScroll}>
          <div
            class={styles.focusList}
            role="tablist"
            aria-label={DASHBOARD.views}
            data-test-id="dashboard-focus-list"
          >
            <For each={FOCUS_ITEMS}>
              {(item, index) => {
                const active = () => props.focus === item.id
                return (
                  <button
                    ref={(el) => {
                      pillRefs[item.id] = el
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active()}
                    tabIndex={active() ? 0 : -1}
                    class={styles.focusPill}
                    classList={{ [styles.focusPillActive]: active() }}
                    data-test-id={`dashboard-focus-${item.id}`}
                    onClick={() => {
                      props.onSelectFocus(item.id)
                    }}
                    on:keydown={(e) => {
                      handleFocusKeyDown(e, index())
                    }}
                  >
                    {item.label}
                  </button>
                )
              }}
            </For>
          </div>
        </div>
      </div>

      <div class={styles.actionsWrap}>
        <GlobalHeaderActions
          page="dashboard"
          activePanelOverride={() => {
            const p = openPanel()
            return p === 'search' || p === 'activity' ? p : null
          }}
          unreadOverride={unreadActivityCount}
          onToggleOverride={(kind) => {
            togglePanel(kind)
          }}
          searchRef={(el) => {
            searchBtn = el
          }}
          activityRef={(el) => {
            activityBtn = el
          }}
        />

        <DashboardTagFilter
          tags={props.tags}
          selectedTagId={props.selectedTagId}
          onSelectTag={props.onSelectTag}
        />

        <button
          ref={viewsBtn}
          type="button"
          class={styles.iconBtn}
          classList={{ [styles.iconBtnActive]: openPanel() === 'views' }}
          aria-label={VIEWS.title}
          aria-expanded={openPanel() === 'views'}
          aria-haspopup="dialog"
          data-header-panel-trigger=""
          data-test-id="dashboard-views"
          onClick={() => {
            togglePanel('views')
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M4 6h16M4 12h16M4 18h16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
            <circle
              cx="9"
              cy="6"
              r="2"
              fill="var(--card-bg)"
              stroke="currentColor"
              stroke-width="1.8"
            />
            <circle
              cx="15"
              cy="12"
              r="2"
              fill="var(--card-bg)"
              stroke="currentColor"
              stroke-width="1.8"
            />
            <circle
              cx="10"
              cy="18"
              r="2"
              fill="var(--card-bg)"
              stroke="currentColor"
              stroke-width="1.8"
            />
          </svg>
        </button>
      </div>

      <Show when={openPanel()}>
        {(kind) => (
          <HeaderPanel
            kind={kind()}
            focus={props.focus}
            onSelectFocus={props.onSelectFocus}
            onClose={() => {
              closePanel(true)
            }}
            onRefresh={props.onRefresh}
            visibleWidgets={props.visibleWidgets}
            onToggleWidget={props.onToggleWidget}
            onResetWidgets={props.onResetWidgets}
            atDefaults={props.widgetsAtDefaults}
            billEditor={props.billEditor}
          />
        )}
      </Show>

      <Show when={orbitOpen()}>
        <PeriodOrbit
          pillTestIds
          onClose={() => {
            setOrbitOpen(false)
          }}
        />
      </Show>
    </header>
  )
}
