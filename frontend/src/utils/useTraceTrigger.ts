/**
 * useTraceTrigger — unified desktop + touch gesture props for opening the TraceDrawer.
 *
 * - Desktop: click (when enabled) and right-click (`contextmenu`).
 * - Touch / pen: 450ms long-press (cancelled if pointer moves more than 10px).
 * - Keyboard: Enter or Space when focused on the host element.
 *
 * Ignores events originating from nested interactive controls (buttons, links,
 * form inputs, `<InfoTip />` triggers) so clicking a tooltip or action inside a
 * metric card never accidentally opens the trace drawer.
 */

export const TRACE_LONG_PRESS_MS = 450
export const TRACE_MOVE_TOLERANCE_PX = 10

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [data-trace-ignore="true"]'

function isNestedInteractive(
  target: EventTarget | null,
  currentTarget: EventTarget | null
): boolean {
  if (!(target instanceof Element)) return false
  const hit = target.closest(INTERACTIVE_SELECTOR)
  return hit !== null && hit !== currentTarget
}

export interface TraceTriggerOptions {
  /** Invoked when the user triggers trace on the element. */
  onTrace: () => void
  /** Allow primary click (default true). */
  allowClick?: boolean
  /** Allow right-click context menu interception (default true). */
  allowContextMenu?: boolean
  /** Allow 450ms touch/pen long-press (default true). */
  allowLongPress?: boolean
  /** Make the element keyboard-focusable with Enter/Space activation (default true). */
  focusable?: boolean
  /** Tooltip title hint. */
  title?: string
}

export interface TraceTriggerProps {
  onClick?: (e: MouseEvent) => void
  onContextMenu?: (e: MouseEvent) => void
  onPointerDown?: (e: PointerEvent) => void
  onPointerMove?: (e: PointerEvent) => void
  onPointerUp?: (e: PointerEvent) => void
  onPointerCancel?: (e: PointerEvent) => void
  onKeyDown?: (e: KeyboardEvent) => void
  tabIndex?: number
  title: string
  style: { cursor: string }
  'data-traceable': 'true'
}

/**
 * Returns JSX event-handler props that attach click, right-click, 450ms touch
 * long-press, and keyboard trace activation to any metric card or chart row.
 */
export function useTraceTrigger(options: TraceTriggerOptions): TraceTriggerProps {
  const allowClick = options.allowClick ?? true
  const allowContextMenu = options.allowContextMenu ?? true
  const allowLongPress = options.allowLongPress ?? true
  const focusable = options.focusable ?? true

  const longPress = createLongPressController<undefined>(() => {
    options.onTrace()
  })

  return {
    'data-traceable': 'true',
    tabIndex: focusable ? 0 : undefined,
    style: { cursor: 'pointer' },
    title: options.title ?? 'Click, right-click, or press and hold to trace this calculation',
    onClick: allowClick
      ? (e: MouseEvent) => {
          if (longPress.consumeFired()) return
          if (isNestedInteractive(e.target, e.currentTarget)) return
          options.onTrace()
        }
      : undefined,
    onContextMenu: allowContextMenu
      ? (e: MouseEvent) => {
          if (isNestedInteractive(e.target, e.currentTarget)) return
          e.preventDefault()
          longPress.cancel()
          options.onTrace()
        }
      : undefined,
    onPointerDown: allowLongPress
      ? (e: PointerEvent) => {
          if (isNestedInteractive(e.target, e.currentTarget)) return
          longPress.start(e, undefined)
        }
      : undefined,
    onPointerMove: allowLongPress
      ? (e: PointerEvent) => {
          longPress.move(e)
        }
      : undefined,
    onPointerUp: allowLongPress
      ? () => {
          longPress.end()
        }
      : undefined,
    onPointerCancel: allowLongPress
      ? () => {
          longPress.cancel()
        }
      : undefined,
    onKeyDown: focusable
      ? (e: KeyboardEvent) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            options.onTrace()
          }
        }
      : undefined,
  }
}

/**
 * Imperative long-press controller for D3 / canvas elements that don't use Solid JSX
 * event handlers directly.
 */
export function createLongPressController<T>(onTrigger: (payload: T) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let startX = 0
  let startY = 0
  let fired = false

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  return {
    start(event: PointerEvent, payload: T) {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
      cancel()
      fired = false
      startX = event.clientX
      startY = event.clientY
      timer = setTimeout(() => {
        timer = null
        fired = true
        onTrigger(payload)
      }, TRACE_LONG_PRESS_MS)
    },
    move(event: PointerEvent) {
      if (timer === null) return
      if (Math.hypot(event.clientX - startX, event.clientY - startY) > TRACE_MOVE_TOLERANCE_PX) {
        cancel()
      }
    },
    end() {
      cancel()
    },
    consumeFired(): boolean {
      if (!fired) return false
      fired = false
      return true
    },
    cancel,
  }
}
