/**
 * Dashboard Settings Component - Configure widget visibility and order
 */

import { createSignal, For, onMount, Show } from 'solid-js'
import {
  ALL_WIDGET_IDS,
  DEFAULT_WIDGET_ORDER,
  hasFixedSpot,
  loadWidgetPrefs,
  WIDGET_STORAGE_KEY,
} from '../core/dashboardWidgets'
import styles from './DashboardSettings.module.css'
import type { Component } from 'solid-js'

export interface DashboardSettingsProps {
  onSave?: () => void
  // Lets the host modal render the "Reset Default" button in its header instead
  // of this component duplicating the title row.
  registerReset?: (reset: () => void) => void
  // Same again for Save, so the header can offer it too. The footer button stays: the list
  // is long enough to scroll, and whichever end you finish at should have a way out.
  registerSave?: (save: () => void) => void
}

export const DashboardSettings: Component<DashboardSettingsProps> = (props) => {
  const [selectedWidget, setSelectedWidget] = createSignal<string>(ALL_WIDGET_IDS.join(','))
  const [widgetOrder, setWidgetOrder] = createSignal<string[]>([...DEFAULT_WIDGET_ORDER])
  const [draggedId, setDraggedId] = createSignal<string | null>(null)

  const widgets = [
    {
      id: 'badges',
      name: 'Streak and Badges',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="9" r="5" />
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M8.6 13.2 7 21l5-2.7 5 2.7-1.6-7.8"
          />
        </svg>
      ),
    },
    {
      id: 'metrics',
      name: 'Metrics Cards',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
    },
    {
      id: 'deck-sankey',
      name: 'Overview · Cash Flow',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M4 6c6 0 10-2 16-2M4 12h16M4 18c6 0 10 2 16 2" stroke-linecap="round" />
        </svg>
      ),
    },
    {
      id: 'deck-heatmap',
      name: 'Overview · Spending Heatmap',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4z" />
        </svg>
      ),
    },
    {
      id: 'deck-radar',
      name: 'Overview · Budget Radar',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <path d="M12 12V3" stroke-linecap="round" />
        </svg>
      ),
    },
    {
      id: 'deck-trends',
      name: 'Overview · Trends',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M3 15l5-5 4 3 6-7M18 6h3v3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      ),
    },
    {
      id: 'deck-portfolio',
      name: 'Overview · Portfolio',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M4 6h16M4 12h10M4 18h13" stroke-linecap="round" />
          <circle cx="19" cy="17.5" r="2.5" />
        </svg>
      ),
    },
    {
      id: 'deck-transactions',
      name: 'Overview · Transactions Strip',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path
            d="M3 9h12M11 5l4 4-4 4M21 15H9M13 19l-4-4 4-4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      ),
    },
    {
      id: 'category-chart',
      name: 'Spending by Category',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M13 17V9m-4 8v-4m8 4v-2M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
    {
      id: 'recent-transactions',
      name: 'Recent Transactions',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      id: 'upcoming-bills',
      name: 'Upcoming Bills',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      id: 'savings-gauge',
      name: 'Savings Rate',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
    {
      id: 'budget-alerts',
      name: 'Budget Alerts',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
        </svg>
      ),
    },
    {
      id: 'recurring-insights',
      name: 'Recurring Insights',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      ),
    },
    {
      id: 'income-vs-expenses',
      name: 'Income vs Expenses',
      icon: (
        <svg
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
    },
  ]

  // Load saved preferences
  onMount(() => {
    // Expose reset to the host modal header (see registerReset prop). In onMount so
    // resetSettings (declared below) is initialized before we hand it up.
    props.registerReset?.(resetSettings)
    props.registerSave?.(saveSettings)
    // Through the shared loader, so a widget added since the user last saved arrives here in
    // the same state the dashboard is already rendering it in — otherwise its row is missing
    // from this list and the next Save silently switches it off.
    if (localStorage.getItem(WIDGET_STORAGE_KEY) !== null) {
      const prefs = loadWidgetPrefs()
      setSelectedWidget(prefs.visible.join(','))
      setWidgetOrder(prefs.order)
    }
  })

  const toggleWidget = (widgetId: string) => {
    const current = selectedWidget()
    const ids = current ? current.split(',').filter(Boolean) : []
    if (ids.includes(widgetId)) {
      setSelectedWidget(ids.filter((id) => id !== widgetId).join(','))
    } else {
      setSelectedWidget([...ids, widgetId].join(','))
    }
  }

  const isVisible = (widgetId: string) => {
    const current = selectedWidget()
    return current ? current.split(',').includes(widgetId) : false
  }

  // Fixed for the order as it stands: the savings gauge moves with the Show more widgets in a
  // layout that keeps it among them (hasFixedSpot).
  const fixed = (id: string) => hasFixedSpot(id, widgetOrder())

  // Drag-and-drop handlers. Only the widgets under Show more follow the saved order, so only
  // they drag or take a drop: a widget with a fixed spot (hasFixedSpot) stays where the page
  // puts it, and an order that moved one would be saved and change nothing.
  const handleDragStart = (e: DragEvent, id: string) => {
    setDraggedId(id)
    const el = e.currentTarget as HTMLElement
    el.classList.add(styles.dragging)
    e.dataTransfer!.effectAllowed = 'move'
    e.dataTransfer!.setData('text/plain', id)
  }

  const handleDragEnd = (e: DragEvent) => {
    setDraggedId(null)
    const el = e.currentTarget as HTMLElement
    el.classList.remove(styles.dragging)
  }

  // Cancelling dragover is how a row accepts a drop, so a fixed row leaves it alone.
  const handleDragOver = (e: DragEvent, id: string) => {
    if (fixed(id)) return
    e.preventDefault()
    e.dataTransfer!.dropEffect = 'move'
  }

  const handleDrop = (e: DragEvent, toId: string) => {
    e.preventDefault()
    const fromId = draggedId() ?? e.dataTransfer!.getData('text/plain')
    if (!fromId || fromId === toId || fixed(fromId) || fixed(toId)) return

    const order = [...widgetOrder()]
    const fromIdx = order.indexOf(fromId)
    const toIdx = order.indexOf(toId)
    if (fromIdx < 0 || toIdx < 0) return
    order.splice(fromIdx, 1)
    order.splice(toIdx, 0, fromId)
    setWidgetOrder(order)
  }

  // The list reads as the page does: the widgets with a fixed spot first, in page order, then
  // the ones under Show more in the saved order. A layout saved before this rule may have a
  // Show more widget above them; it is listed where the page shows it.
  const orderedWidgets = () => {
    const order = widgetOrder()
    if (!order || order.length === 0) {
      return widgets
    }
    const widgetMap = new Map(widgets.map((w) => [w.id, w]))
    const ids = [...DEFAULT_WIDGET_ORDER.filter(fixed), ...order.filter((id) => !fixed(id))]
    const result = ids.map((id) => widgetMap.get(id)).filter(Boolean) as typeof widgets
    return result.length > 0 ? result : widgets
  }

  // Move up and Move down: reordering from the keyboard, or with a tap instead of a drag. A
  // widget swaps places with its neighbour among the ones under Show more, as listed; the fixed
  // ones keep their places in the order.
  const movableIds = () =>
    orderedWidgets()
      .filter((w) => !fixed(w.id))
      .map((w) => w.id)

  let listRef: HTMLDivElement | undefined

  const moveWidget = (id: string, step: -1 | 1) => {
    const shown = movableIds()
    const at = shown.indexOf(id)
    const neighbour = at < 0 ? undefined : shown[at + step]
    if (neighbour === undefined) return
    const order = [...widgetOrder()]
    const i = order.indexOf(id)
    const j = order.indexOf(neighbour)
    if (i < 0 || j < 0) return
    order[i] = neighbour
    order[j] = id
    setWidgetOrder(order)
    // The row's element moves, which can drop focus: put it back on the button pressed, or on
    // the row's other one when this move took the row to an end and turned the pressed one off.
    const pick = (dir: 'up' | 'down') =>
      listRef?.querySelector<HTMLButtonElement>(`[data-move="${id}:${dir}"]`)
    const pressed = pick(step < 0 ? 'up' : 'down')
    ;(pressed && !pressed.disabled ? pressed : pick(step < 0 ? 'down' : 'up'))?.focus()
  }

  const saveSettings = () => {
    const current = selectedWidget()
    const ids = current ? current.split(',').filter(Boolean) : []
    localStorage.setItem(
      WIDGET_STORAGE_KEY,
      JSON.stringify({
        visibleWidgets: ids,
        widgetOrder: widgetOrder(),
      })
    )
    props.onSave?.()
  }

  const resetSettings = () => {
    setSelectedWidget(ALL_WIDGET_IDS.join(','))
    setWidgetOrder([...DEFAULT_WIDGET_ORDER])
  }

  return (
    <div class={styles.dashboardSettings}>
      <p class={styles.dragHint}>
        Drag a handle or use the arrows to reorder the widgets under Show more. The others have a
        fixed spot.
      </p>
      <div class={styles.settingsList} ref={listRef}>
        <For each={orderedWidgets()}>
          {(widget) => (
            <div
              class={styles.settingItem}
              classList={{
                [styles.draggable]: !fixed(widget.id),
                [styles.dragOver]:
                  !fixed(widget.id) && draggedId() !== null && draggedId() !== widget.id,
              }}
              data-test-id={`dashboard-views-row-${widget.id}`}
              draggable={fixed(widget.id) ? undefined : 'true'}
              onDragStart={(e) => {
                handleDragStart(e, widget.id)
              }}
              onDragEnd={handleDragEnd}
              onDragOver={(e) => {
                handleDragOver(e, widget.id)
              }}
              onDrop={(e) => {
                handleDrop(e, widget.id)
              }}
            >
              <Show
                when={!fixed(widget.id)}
                fallback={<span class={styles.handleSpace} aria-hidden="true" />}
              >
                <span class={styles.dragHandle} title="Drag to reorder">
                  <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 6h2v2H8V6zm6 0h2v2h-2V6zM8 11h2v2H8v-2zm6 0h2v2h-2v-2zm-6 5h2v2H8v-2zm6 0h2v2h-2v-2z" />
                  </svg>
                </span>
              </Show>
              <button
                class={styles.widgetToggle}
                classList={{ [styles.active]: isVisible(widget.id) }}
                onClick={() => {
                  toggleWidget(widget.id)
                }}
              >
                <span class={styles.widgetIcon}>{widget.icon}</span>
                <span class={styles.widgetName}>{widget.name}</span>
                <span class={styles.widgetStatus}>
                  {isVisible(widget.id) ? 'Visible' : 'Hidden'}
                </span>
              </button>
              <Show
                when={!fixed(widget.id)}
                fallback={<span class={styles.moveSpace} aria-hidden="true" />}
              >
                <span class={styles.moveButtons}>
                  <button
                    type="button"
                    class={styles.moveBtn}
                    data-move={`${widget.id}:up`}
                    aria-label={`Move ${widget.name} up`}
                    title="Move up"
                    disabled={movableIds()[0] === widget.id}
                    onClick={() => {
                      moveWidget(widget.id, -1)
                    }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 15l6-6 6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class={styles.moveBtn}
                    data-move={`${widget.id}:down`}
                    aria-label={`Move ${widget.name} down`}
                    title="Move down"
                    disabled={movableIds().at(-1) === widget.id}
                    onClick={() => {
                      moveWidget(widget.id, 1)
                    }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                </span>
              </Show>
            </div>
          )}
        </For>
      </div>
      <div class={styles.settingsFooter}>
        <button class={`${styles.btnSm} ${styles.btnPrimary}`} onClick={saveSettings}>
          Save & Close
        </button>
      </div>
    </div>
  )
}
