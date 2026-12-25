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
import { ALL_WIDGET_IDS, DEFAULT_VISIBLE } from '../../core/dashboardWidgets'
import { EASE } from '../../core/motion'
import { openOver } from '../../utils/openSheet'
import { widgetTitle } from '../dashboardWidgetTitles'
import ActivityPanel from './ActivityPanel'
import styles from './HeaderPanel.module.css'
import SearchPanel from './SearchPanel'
import type * as Models from '../../types/models'
import type { BillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import type { DashboardFocus } from './dashboardFocus'

export type HeaderPanelKind = 'search' | 'activity' | 'views'

export interface HeaderPanelProps {
  kind: HeaderPanelKind
  focus: DashboardFocus
  onSelectFocus: (focus: DashboardFocus) => void
  onClose: () => void
  tags: Models.Tag[]
  selectedTagId: number | null
  onSelectTag: (tagId: number | null) => void
  onRefresh: () => void
  visibleWidgets: string[]
  onToggleWidget: (id: string) => void
  onResetWidgets: () => void
  /** The view is as Reset to defaults would leave it, so Reset has nothing to do. */
  atDefaults: boolean
  /** Opens a bill found by Search or listed by Activity in the bill editor. */
  billEditor?: BillEditorLauncher
}

const PANEL_TITLE: Record<HeaderPanelKind, string> = {
  search: 'Search',
  activity: 'Activity',
  views: 'Views',
}

export default function HeaderPanel(props: HeaderPanelProps) {
  let panelRef: HTMLDivElement | undefined
  let closing = false
  const resetNoteId = `views-reset-${createUniqueId()}`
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
      role="dialog"
      aria-label={PANEL_TITLE[props.kind]}
      data-holds-news=""
      data-test-id={`dashboard-panel-${props.kind}`}
    >
      <div class={styles.panelHeader}>
        <h2 class={styles.panelTitle}>{PANEL_TITLE[props.kind]}</h2>
        <button
          type="button"
          class={styles.closeBtn}
          aria-label={`Close ${PANEL_TITLE[props.kind]}`}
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
        <div class={`${styles.section} ${styles.sectionFirst}`}>
          <label class={styles.fieldLabel} for="dashboard-redesign-tag-filter">
            Tag filter
          </label>
          <select
            id="dashboard-redesign-tag-filter"
            class={styles.select}
            data-test-id="dashboard-tag-filter"
            aria-label="Filter dashboard by tag"
            value={props.selectedTagId === null ? '' : String(props.selectedTagId)}
            onChange={(e) => {
              const raw = e.currentTarget.value
              props.onSelectTag(raw ? Number(raw) : null)
            }}
          >
            <option value="">All tags</option>
            <For each={props.tags}>
              {(tag) => (
                <option value={String(tag.id)} selected={props.selectedTagId === tag.id}>
                  {tag.name}
                </option>
              )}
            </For>
          </select>

          <div class={styles.actionRow}>
            <button
              type="button"
              class={styles.secondaryBtn}
              data-test-id="dashboard-refresh"
              onClick={() => {
                props.onRefresh()
              }}
            >
              Refresh data
            </button>
            <button
              type="button"
              class={styles.secondaryBtn}
              data-test-id="dashboard-views-reset"
              aria-disabled={props.atDefaults ? 'true' : undefined}
              aria-describedby={props.atDefaults ? resetNoteId : undefined}
              onClick={() => {
                if (props.atDefaults) return
                props.onResetWidgets()
                setJustReset(true)
              }}
            >
              Reset to defaults
            </button>
          </div>
          <Show when={props.atDefaults}>
            <p
              id={resetNoteId}
              class={styles.resetNote}
              role="status"
              data-test-id="dashboard-views-reset-note"
            >
              {justReset() ? 'Back to defaults.' : 'Already at defaults.'}
            </p>
          </Show>
        </div>

        <div class={styles.section}>
          <span class={styles.fieldLabel}>
            Widgets ({props.visibleWidgets.length} of {ALL_WIDGET_IDS.length} on)
          </span>
          <div class={styles.widgetList}>
            <For each={ALL_WIDGET_IDS}>
              {(id) => {
                const checked = () => props.visibleWidgets.includes(id)
                const isDefault = DEFAULT_VISIBLE.includes(id)
                return (
                  <label class={styles.widgetRow} data-test-id={`dashboard-views-row-${id}`}>
                    <span class={styles.widgetLabel}>
                      <input
                        type="checkbox"
                        class={styles.checkbox}
                        checked={checked()}
                        onChange={() => {
                          props.onToggleWidget(id)
                        }}
                      />
                      <span>{widgetTitle(id)}</span>
                    </span>
                    <Show when={!isDefault}>
                      <span class={styles.fieldLabel}>Off by default</span>
                    </Show>
                  </label>
                )
              }}
            </For>
          </div>
        </div>
      </Show>
    </div>
  )
}
