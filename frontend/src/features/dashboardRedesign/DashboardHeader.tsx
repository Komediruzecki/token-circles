import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import { useAppState } from '../../core/appStore'
import { usePeriod } from '../../core/periodStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { getUnreadActivityCount } from './activityStore'
import { DASHBOARD_FOCUSES, FOCUS_ITEMS } from './dashboardFocus'
import styles from './DashboardHeader.module.css'
import HeaderPanel from './HeaderPanel'
import type * as Models from '../../types/models'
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
}

export default function DashboardHeader(props: DashboardHeaderProps) {
  const state = useAppState()
  const { period, step, helpers } = usePeriod()
  const [orbitOpen, setOrbitOpen] = createSignal(false)
  const [openPanel, setOpenPanel] = createSignal<HeaderPanelKind | null>(null)
  const [stuck, setStuck] = createSignal(false)
  const unreadActivityCount = createMemo(() => getUnreadActivityCount())
  const [clipInset, setClipInset] = createSignal<string | null>(null)
  const [litTrackWidth, setLitTrackWidth] = createSignal<number | null>(null)
  const [pillBoxes, setPillBoxes] = createSignal<
    Partial<Record<DashboardFocus, { left: number; top: number; width: number; height: number }>>
  >({})

  let headerRef: HTMLElement | undefined
  let focusListRef: HTMLDivElement | undefined
  let searchBtn: HTMLButtonElement | undefined
  let activityBtn: HTMLButtonElement | undefined
  let viewsBtn: HTMLButtonElement | undefined
  const pillRefs: Partial<Record<DashboardFocus, HTMLButtonElement>> = {}

  const measureFocusClip = (activeFocus: DashboardFocus = props.focus) => {
    const list = focusListRef
    const activeEl = pillRefs[activeFocus]
    if (!list || !activeEl) return
    const totalW = list.scrollWidth
    if (totalW <= 0 || activeEl.offsetWidth <= 0) {
      setClipInset(null)
      return
    }
    const listRect = list.getBoundingClientRect()
    const useRect = listRect.width > 0
    const borderLeft = list.clientLeft
    const borderTop = list.clientTop
    const boxes: Partial<
      Record<DashboardFocus, { left: number; top: number; width: number; height: number }>
    > = {}
    for (const key of DASHBOARD_FOCUSES) {
      const btn = pillRefs[key]
      if (!btn || btn.offsetWidth <= 0) continue
      if (useRect) {
        const r = btn.getBoundingClientRect()
        boxes[key] = {
          left: r.left - listRect.left - borderLeft + list.scrollLeft,
          top: r.top - listRect.top - borderTop + list.scrollTop,
          width: r.width,
          height: r.height,
        }
      } else {
        boxes[key] = {
          left: btn.offsetLeft,
          top: btn.offsetTop,
          width: btn.offsetWidth,
          height: btn.offsetHeight,
        }
      }
    }
    const activeBox = boxes[activeFocus]
    if (!activeBox) {
      setClipInset(null)
      return
    }
    setPillBoxes(boxes)
    setLitTrackWidth(totalW)
    const left = Math.max(0, activeBox.left)
    const right = Math.max(0, totalW - (activeBox.left + activeBox.width))
    const top = Math.max(0, activeBox.top)
    const bottom = Math.max(0, list.clientHeight - (activeBox.top + activeBox.height))
    setClipInset(
      `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round 999px)`
    )
  }

  createEffect(() => {
    measureFocusClip(props.focus)
  })

  onMount(() => {
    measureFocusClip()
    const fontsReady = document.fonts?.ready
    if (fontsReady) {
      let alive = true
      onCleanup(() => {
        alive = false
      })
      void fontsReady.then(() => {
        if (alive) measureFocusClip()
      })
    }
    if (typeof ResizeObserver !== 'undefined' && focusListRef) {
      const ro = new ResizeObserver(() => {
        measureFocusClip()
      })
      ro.observe(focusListRef)
      onCleanup(() => {
        ro.disconnect()
      })
    }
    const onSlashKey = (e: KeyboardEvent) => {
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
    >
      <div class={styles.titleWrap}>
        <PageTitle>Dashboard</PageTitle>
      </div>

      <div class={styles.periodWrap} data-test-id="dashboard-period" data-tour="dashboard-period">
        <button
          type="button"
          class={styles.stepBtn}
          aria-label="Previous period"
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
          aria-label="Next period"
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
        <div
          ref={focusListRef}
          class={styles.focusList}
          role="tablist"
          aria-label="Dashboard focus"
          data-test-id="dashboard-focus-list"
          data-clip-ready={clipInset() !== null ? 'true' : undefined}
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
          <Show when={clipInset()}>
            {(clip) => (
              <div
                class={styles.focusLitLayer}
                aria-hidden="true"
                data-test-id="dashboard-focus-lit"
                style={{
                  'clip-path': clip(),
                  width: litTrackWidth() ? `${litTrackWidth()}px` : undefined,
                }}
              >
                <For each={FOCUS_ITEMS}>
                  {(item) => {
                    const box = () => pillBoxes()[item.id]
                    return (
                      <span
                        class={styles.focusLitItem}
                        style={
                          box()
                            ? {
                                left: `${box()!.left.toFixed(2)}px`,
                                top: `${box()!.top.toFixed(2)}px`,
                                width: `${box()!.width.toFixed(2)}px`,
                                height: `${box()!.height.toFixed(2)}px`,
                              }
                            : undefined
                        }
                      >
                        {item.label}
                      </span>
                    )
                  }}
                </For>
              </div>
            )}
          </Show>
        </div>
      </div>

      <div class={styles.actionsWrap}>
        <button
          ref={searchBtn}
          type="button"
          class={styles.iconBtn}
          classList={{ [styles.iconBtnActive]: openPanel() === 'search' }}
          aria-label="Search"
          aria-expanded={openPanel() === 'search'}
          aria-haspopup="dialog"
          data-header-panel-trigger=""
          data-test-id="dashboard-search"
          onClick={() => {
            togglePanel('search')
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8" />
            <path
              d="M20 20l-3.8-3.8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <button
          ref={activityBtn}
          type="button"
          class={styles.iconBtn}
          classList={{ [styles.iconBtnActive]: openPanel() === 'activity' }}
          aria-label={
            unreadActivityCount() > 0 ? `Activity (${unreadActivityCount()} unread)` : 'Activity'
          }
          aria-expanded={openPanel() === 'activity'}
          aria-haspopup="dialog"
          data-header-panel-trigger=""
          data-test-id="dashboard-activity"
          onClick={() => {
            togglePanel('activity')
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <Show when={unreadActivityCount() > 0}>
              <circle
                cx="18.5"
                cy="5.5"
                r="3"
                fill="var(--primary)"
                data-test-id="dashboard-activity-dot"
              />
            </Show>
          </svg>
        </button>

        <button
          ref={viewsBtn}
          type="button"
          class={styles.iconBtn}
          classList={{ [styles.iconBtnActive]: openPanel() === 'views' }}
          aria-label="Views"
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
            tags={props.tags}
            selectedTagId={props.selectedTagId}
            onSelectTag={props.onSelectTag}
            onRefresh={props.onRefresh}
            visibleWidgets={props.visibleWidgets}
            onToggleWidget={props.onToggleWidget}
            onResetWidgets={props.onResetWidgets}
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
