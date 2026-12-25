import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { UTILITY } from '../../components/GlobalUtility/globalUtility.messages'
import { menuIcon } from '../../components/menuIcon'
import SheetMenu from '../../components/SheetMenu'
import Toggle from '../../components/Toggle'
import { ALL_WIDGET_IDS } from '../../core/dashboardWidgets'
import { EASE } from '../../core/motion'
import { openOver } from '../../utils/openSheet'
import ActivityPanel from './ActivityPanel'
import styles from './HeaderPanel.module.css'
import SearchPanel from './SearchPanel'
import { VIEWS } from './views.messages'
import type { BillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import type { DashboardFocus } from './dashboardFocus'

export type HeaderPanelKind = 'search' | 'activity' | 'views'

export interface HeaderPanelProps {
  kind: HeaderPanelKind
  focus: DashboardFocus
  onSelectFocus: (focus: DashboardFocus) => void
  onClose: () => void
  /** Reads the page's figures again. In Views' three dots: what is changed here is read again by itself. */
  onRefresh: () => void
  visibleWidgets: string[]
  onToggleWidget: (id: string) => void
  onResetWidgets: () => void
  /** The view is as Reset to defaults would leave it, so Reset has nothing to do. */
  atDefaults: boolean
  /** Opens a bill found by Search or listed by Activity in the bill editor. */
  billEditor?: BillEditorLauncher
}

type CardId = Parameters<typeof VIEWS.card>[0]

const REFRESH_ICON = menuIcon(<path d="M20 12a8 8 0 1 1-2.4-5.7M20 3.5V8h-4.5" />)

export default function HeaderPanel(props: HeaderPanelProps) {
  let panelRef: HTMLDivElement | undefined
  let resetNote: HTMLParagraphElement | undefined
  let closing = false
  const title = () => (props.kind === 'views' ? VIEWS.title : UTILITY.panel(props.kind))
  // Set by a press that put the view back; any later change to the view clears it.
  const [justReset, setJustReset] = createSignal(false)
  createEffect(
    on(
      () => props.atDefaults,
      (at) => {
        if (!at) setJustReset(false)
      }
    )
  )

  const tools = [
    {
      get label() {
        return VIEWS.refresh
      },
      icon: REFRESH_ICON,
      testId: 'dashboard-refresh',
      onSelect: () => {
        props.onRefresh()
      },
    },
  ]

  const closeWithFade = () => {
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
        props.onClose()
      })
      return
    }
    props.onClose()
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
        closeWithFade()
      }
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target || !panelRef) return
      if (panelRef.contains(target)) return
      const button = (target as HTMLElement).closest?.('[data-header-panel-trigger]')
      if (button) return
      closeWithFade()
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
      classList={{ [styles.views]: props.kind === 'views' }}
      role="dialog"
      aria-label={title()}
      data-holds-news=""
      data-test-id={`dashboard-panel-${props.kind}`}
    >
      <div class={styles.panelHeader}>
        <h2 class={styles.panelTitle}>{title()}</h2>
        <Show when={props.kind === 'views'}>
          <span class={styles.count}>
            {VIEWS.on({ n: props.visibleWidgets.length, all: ALL_WIDGET_IDS.length })}
          </span>
          <SheetMenu label={VIEWS.more} testId="dashboard-views-more" items={tools} />
        </Show>
        <button
          type="button"
          class={styles.closeBtn}
          aria-label={props.kind === 'views' ? VIEWS.close : UTILITY.closePanel(props.kind)}
          onClick={() => {
            props.onClose()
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
          focus={props.focus}
          onSelectFocus={props.onSelectFocus}
          onClose={props.onClose}
          billEditor={props.billEditor}
        />
      </Show>

      <Show when={props.kind === 'activity'}>
        <ActivityPanel
          onSelectFocus={props.onSelectFocus}
          onClose={props.onClose}
          billEditor={props.billEditor}
        />
      </Show>

      <Show when={props.kind === 'views'}>
        <div class={styles.cards}>
          <For each={ALL_WIDGET_IDS}>
            {(id) => {
              const switchId = `views-${createUniqueId()}`
              return (
                <label
                  class={styles.card}
                  for={switchId}
                  data-test-id={`dashboard-views-row-${id}`}
                >
                  <span id={`${switchId}-name`} class={styles.cardName}>
                    {VIEWS.card(id as CardId)}
                  </span>
                  <Toggle
                    id={switchId}
                    checked={() => props.visibleWidgets.includes(id)}
                    onChange={() => {
                      props.onToggleWidget(id)
                    }}
                    aria-labelledby={`${switchId}-name`}
                  />
                </label>
              )
            }}
          </For>
        </div>
        <div
          class={styles.foot}
          classList={{ [styles.footShown]: !props.atDefaults || justReset() }}
        >
          <Show when={!props.atDefaults}>
            <button
              type="button"
              class={styles.reset}
              data-test-id="dashboard-views-reset"
              onClick={() => {
                setJustReset(true)
                props.onResetWidgets()
                // The word goes with the press, so whoever stood on it stands on its answer.
                resetNote?.focus({ preventScroll: true })
              }}
            >
              {VIEWS.reset}
            </button>
          </Show>
          <p
            ref={resetNote}
            class={styles.resetNote}
            role="status"
            tabIndex={-1}
            data-test-id="dashboard-views-reset-note"
          >
            {props.atDefaults && justReset() ? VIEWS.wasReset : ''}
          </p>
        </div>
      </Show>
    </div>
  )
}
