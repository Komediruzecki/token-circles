/**
 * Toast notification container — renders signal-driven toasts at the foot of the screen, beside the
 * quick add button; on a phone, across the screen above it and under the drawer while it is open.
 * At the top while a dialog or the button's fan is open (Toast.module.css, read from aria-modal), and
 * under the dialog's title where it reaches up there (`standClear`). What may come while a dialog is
 * open, and what waits until it is shut, is said once, in core/toastStore.ts.
 *
 * Deliberately plain: the icon, the message, and a border tinted by severity are what carry
 * information. A `title` renders as a coloured prefix on the message (not a heading above it),
 * an `action` is one underlined word or two (`also` a second before it), and every toast can be
 * dismissed by hand.
 */
import { createEffect, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js'
import { getSidebarCollapsed } from '../core/appStore'
import { removeToast, toasts } from '../core/toastStore'
import { headOf, openSheets, restingEdges, watchSheets } from '../utils/openSheet'
import styles from './Toast.module.css'
import { TOASTS } from './toasts.messages'
import type { Component } from 'solid-js'
import type { ToastItem } from '../core/toastStore'

const ToastIcon: Component<{ type: ToastItem['type'] }> = (props) => (
  <Switch>
    <Match when={props.type === 'success'}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path pathLength="1" d="M8.5 12.5l2.5 2.5 4.5-5" />
      </svg>
    </Match>
    <Match when={props.type === 'warning'}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M10.3 4.2L2.8 17.5a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
        <line x1="12" y1="9" x2="12" y2="13.5" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    </Match>
    <Match when={props.type === 'error'}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M9 9l6 6M15 9l-6 6" />
      </svg>
    </Match>
    <Match when={props.type === 'info'}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <line x1="12" y1="11" x2="12" y2="16" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
    </Match>
  </Switch>
)

/** Between a focused control and the toasts over it. */
const GAP_PX = 8

/**
 * Tells the page how tall the toasts stand (--message-room), so a control that takes the focus is
 * scrolled clear of them (scroll-padding, Layout.module.css). Nothing while none is open.
 */
function keepRoom(el: HTMLDivElement): void {
  if (typeof ResizeObserver !== 'function') return
  const root = document.documentElement
  const observer = new ResizeObserver(() => {
    const height = el.offsetHeight
    if (height > 0) root.style.setProperty('--message-room', `${String(height + GAP_PX)}px`)
    else root.style.removeProperty('--message-room')
  })
  observer.observe(el)
  onCleanup(() => {
    observer.disconnect()
    root.style.removeProperty('--message-room')
  })
}

/** The sheet on top: focus is kept in it (utils/dialogFocus.ts), or it is the last in the page. */
function sheetOnTop(): HTMLElement | undefined {
  const sheets = openSheets()
  return sheets.find((sheet) => sheet.contains(document.activeElement)) ?? sheets.at(-1)
}

/**
 * Where the toasts would lie over an open sheet's title or cross, they stand just under them instead
 * (--message-top, Toast.module.css). At the foot they covered its buttons (4 Nov 2026).
 */
function standClear(el: HTMLDivElement): void {
  el.style.removeProperty('--message-top')
  const sheet = toasts().length > 0 ? sheetOnTop() : undefined
  if (!sheet) return
  const own = restingEdges(el)
  let top = own.top
  // Part by part, from the top: a title under a picture (a badge, a year) is not where the cross is.
  for (const part of headOf(sheet)) {
    const over =
      own.left < part.right &&
      own.right > part.left &&
      top < part.bottom &&
      top + el.offsetHeight + GAP_PX > part.top
    if (over) top = part.bottom + GAP_PX
  }
  if (top !== own.top) el.style.setProperty('--message-top', `${String(Math.round(top))}px`)
}

export default function ToastContainer() {
  let box!: HTMLDivElement
  const place = () => {
    standClear(box)
  }
  onMount(() => {
    window.addEventListener('resize', place)
    onCleanup(() => {
      window.removeEventListener('resize', place)
    })
  })
  createEffect(() => {
    if (toasts().length === 0) return
    place()
    onCleanup(watchSheets(place))
  })
  return (
    <div
      ref={(el) => {
        box = el
        keepRoom(el)
      }}
      data-toast-container=""
      class={styles.toastContainer}
      classList={{ [styles.underDrawer]: !getSidebarCollapsed() }}
      role="region"
      aria-label={TOASTS.region}
    >
      <For each={toasts()}>
        {(toast) => (
          <div
            class={`${styles.toast} ${styles[toast.type] || ''}`}
            role={toast.type === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
          >
            <span class={styles.icon} aria-hidden="true">
              <ToastIcon type={toast.type} />
            </span>
            <span class={styles.body}>
              <Show when={toast.title}>
                <strong class={styles.title}>{toast.title}</strong>
              </Show>
              <span class={styles.text}>{toast.message}</span>
            </span>
            <span class={styles.buttons}>
              <For each={[toast.also, toast.action].filter((action) => action !== undefined)}>
                {(action) => (
                  <button
                    type="button"
                    class={styles.actionBtn}
                    onClick={() => {
                      action.onClick()
                      removeToast(toast.id)
                    }}
                  >
                    {action.label}
                  </button>
                )}
              </For>
              <button
                type="button"
                class={styles.closeBtn}
                onClick={() => {
                  removeToast(toast.id)
                }}
                aria-label={TOASTS.dismiss}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    d="M6 6l12 12M18 6L6 18"
                  />
                </svg>
              </button>
            </span>
          </div>
        )}
      </For>
    </div>
  )
}
