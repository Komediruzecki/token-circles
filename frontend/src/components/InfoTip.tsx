/**
 * InfoTip — a circled-i that reveals a short explanation.
 *
 * The first version leaned on the native `title` attribute. That is hover-only: on a
 * phone there is no hover, so every explanation in the app was simply unreachable, and
 * on desktop it arrived after a second's delay in the browser's own styling. This one
 * opens on hover or keyboard focus for a mouse, on tap for touch, and can be pinned
 * open with a click so the text stays put while you read it.
 *
 * The panel is `position: fixed`, placed from the trigger's measured box. Anchoring it
 * absolutely inside the field would have been simpler, but these sit in a narrow form
 * column and would be clipped by the first `overflow` ancestor.
 *
 * It renders at the end of the page (a portal), not beside its icon. An ancestor with a
 * backdrop-filter, a transform or a filter makes "fixed" mean fixed to that ancestor: on
 * Dashboard's metric cards, which blur what is behind them, the panel opened about 430 px
 * below its icon, off the bottom of the window, and was clipped by the card. At the end of
 * the page no ancestor can move or clip it. It carries the theme scope its icon sits in
 * (THEME_SCOPES), so a tip in the Analytics deck still paints the deck's colours.
 *
 * Out there it also outlives its page unless it is told. Every visited page stays mounted and is
 * hidden with display: none, so a tip pinned open and then left without a press (Back, a link, a
 * hash change) kept its panel on the next page, placed from its hidden icon's empty box at the
 * top left of the window. The panel closes as soon as its icon is no longer drawn.
 *
 * The panel occupies no layout: an explanation never pushes the control it explains out of line
 * with its neighbour. The trigger does, on purpose. Its glyph is a 16 px footnote mark with no ring
 * and no fill, and the button around it is a 44 x 44 px box (Apple's minimum hit region, WCAG
 * 2.5.5's size) taken in the layout rather than drawn past it with a pseudo-element or a negative
 * margin. So the target can never reach over the row above or below, a separator or a card's edge:
 * a line that holds one is 44 px tall. The glyph sits at the start of the box, 4 px after its
 * label, and the box runs on into the free space after it; `leading` turns that round for a tip
 * that comes before its text, such as a figure in a right-aligned column. On a 1280 px window the
 * box stays 44 px: that window can be an iPad's.
 */
import { createEffect, createSignal, createUniqueId, onCleanup, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { THEME_SCOPES } from '../core/theme'
import styles from './InfoTip.module.css'
import type { JSX } from 'solid-js'

interface InfoTipProps {
  /** The explanation. Plain text — keep it to a sentence or two. */
  text: string
  testId?: string
  /**
   * Screen-reader name for the trigger. Defaults to the explanation itself: the tip is
   * the only place some copy lives — the Budgets page states its whole model in one —
   * and a generic name would leave that reachable by sighted pointer alone.
   */
  label?: string
  /** Marks the glyph with a small azure dot when a scope filter or exclusion is active. */
  active?: boolean
  /**
   * Allows interacting with buttons or links inside the panel. Keeps the panel open while the
   * pointer moves from the icon into the panel and exposes it as a region instead of a tooltip.
   */
  interactive?: boolean
  /** Optional rich content rendered below `text` inside the panel. */
  children?: JSX.Element
  /** A class for the icon's button, beside its own. */
  class?: string
  /**
   * The tip comes before the text it explains, as beside a figure in a right-aligned column, which
   * keeps the figure on the column's edge: the glyph sits at the end of its box, next to the text.
   */
  leading?: boolean
  /**
   * The line it sits on keeps its own height: the 44 px box reaches 10 px above and below the line
   * instead of making it 44 px tall. Only where those 10 px are free on both sides (a heading's gap,
   * a row's padding), so the box still meets no neighbour.
   */
  overhang?: boolean
  /**
   * It sits beside a form field's label. The 44 px box takes 12 px of the gap above the field and
   * ends with the line, so the line is 32 px tall, not 44 px, and the box reaches over neither the
   * control above nor the one below. `Field`'s `info` sets it.
   */
  onLabel?: boolean
}

/**
 * A title, or a sentence, and its "i" on one line: the heading holds only its words (a button
 * inside an h2 would be read as part of the title) and the tip follows it, 4 px after the last
 * letter. Every page uses this one row instead of writing its own.
 */
export function InfoTipRow(props: { children: JSX.Element; as?: 'div' | 'span'; class?: string }) {
  const cls = () => [styles.row, props.class ?? ''].filter(Boolean).join(' ')
  return (
    <Show when={props.as === 'span'} fallback={<div class={cls()}>{props.children}</div>}>
      <span class={cls()}>{props.children}</span>
    </Show>
  )
}

/** Keeps the panel inside the viewport with a margin, whichever edge it runs at. */
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusablesIn(container: HTMLElement | undefined): HTMLElement[] {
  if (!container) return []
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
}

export default function InfoTip(props: InfoTipProps) {
  const panelId = createUniqueId()
  const [open, setOpen] = createSignal(false)
  const [pos, setPos] = createSignal({ top: 0, left: 0 })
  // The theme scopes the icon sits in, worn by the panel at the end of the page.
  const [scope, setScope] = createSignal('')
  // A click pins the panel; hovering away then leaves it alone. Without this, reading a
  // tip on a touch-and-mouse laptop means keeping the pointer perfectly still. Pinned, the panel
  // also takes presses itself: one that went through it pressed whatever lay under the text.
  const [pinned, setPinned] = createSignal(false)
  // Escape has to hand focus back to the trigger, and focus is also what opens the panel.
  // Without this the panel closed and reopened in the same tick, so Escape did nothing.
  let suppressFocusOpen = false
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let trigger!: HTMLButtonElement
  let panel: HTMLDivElement | undefined

  const cancelCloseTimer = () => {
    if (closeTimer !== undefined) {
      clearTimeout(closeTimer)
      closeTimer = undefined
    }
  }
  onCleanup(cancelCloseTimer)

  // Whether the icon is drawn at all: still in the page, and not inside a hidden one.
  // checkVisibility() answers that in a browser; the walk is for environments without it.
  const rendered = () => {
    if (!trigger.isConnected) return false
    if (typeof trigger.checkVisibility === 'function') return trigger.checkVisibility()
    for (let el: Element | null = trigger; el; el = el.parentElement) {
      if (window.getComputedStyle(el).display === 'none') return false
    }
    return true
  }

  const place = () => {
    if (!rendered()) {
      hide()
      return
    }
    const own = trigger.getBoundingClientRect()
    // Never from an empty box: that is the top left of the window, not the icon.
    if (own.width === 0 && own.height === 0) return
    // Beside the glyph, not the 44 px box around it, which runs on past the glyph: centred on
    // the box, the panel sat 10 px off its icon, and 20 px under it. The box stands in where the
    // glyph has no size of its own to give (a test's document).
    const mark = trigger.querySelector('svg')?.getBoundingClientRect()
    const box = mark && (mark.width > 0 || mark.height > 0) ? mark : own
    const margin = 8
    const width = panel?.offsetWidth ?? 280
    const height = panel?.offsetHeight ?? 0
    // Centred under the icon, then pulled back inside whichever edge it overhangs.
    const left = clamp(
      box.left + box.width / 2 - width / 2,
      margin,
      Math.max(margin, window.innerWidth - width - margin)
    )
    // Below by default; above when there is no room below but there is above.
    const below = box.bottom + 6
    const fitsBelow = below + height + margin <= window.innerHeight
    const top = fitsBelow || box.top - height - 6 < margin ? below : box.top - height - 6
    setPos({ top, left })
  }

  const show = () => {
    cancelCloseTimer()
    setScope(THEME_SCOPES.filter((name) => trigger.closest(`.${name}`)).join(' '))
    setOpen(true)
    // Place once from the fallback size so the panel never paints at the origin, then
    // again next frame once it exists and can be measured for real.
    place()
    requestAnimationFrame(place)
  }

  const hide = () => {
    cancelCloseTimer()
    setPinned(false)
    setOpen(false)
  }

  const scheduleHoverClose = () => {
    if (pinned()) return
    if (!props.interactive) {
      setOpen(false)
      return
    }
    cancelCloseTimer()
    closeTimer = setTimeout(() => {
      if (!pinned()) setOpen(false)
      closeTimer = undefined
    }, 120)
  }

  const onDocumentPointerDown = (e: Event) => {
    if (!open()) return
    const target = e.target as Node | null
    if (target && (trigger.contains(target) || panel?.contains(target))) return
    hide()
  }

  const focusFirstInPanel = () => {
    const targets = focusablesIn(panel)
    if (targets.length > 0) targets[0]!.focus()
  }

  const returnFocusToTrigger = () => {
    hide()
    suppressFocusOpen = true
    trigger.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open()) {
      e.preventDefault()
      returnFocusToTrigger()
    }
  }

  // The icon's box going to nothing is the page around it being hidden: close with it. Watched
  // only while the panel is open.
  let watcher: ResizeObserver | undefined
  createEffect(() => {
    if (!open()) {
      watcher?.disconnect()
      watcher = undefined
    } else if (!watcher && typeof ResizeObserver !== 'undefined') {
      watcher = new ResizeObserver(() => {
        if (open() && !rendered()) hide()
      })
      watcher.observe(trigger)
    }
  })
  onCleanup(() => watcher?.disconnect())

  // Reposition rather than close: a tip read while the page scrolls should follow its
  // icon, not vanish. Capture phase so scrolling containers count, not just the window.
  const onReflow = () => {
    if (open()) place()
  }

  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('scroll', onReflow, true)
  window.addEventListener('resize', onReflow)
  onCleanup(() => {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
    document.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('scroll', onReflow, true)
    window.removeEventListener('resize', onReflow)
  })

  return (
    <>
      <button
        ref={trigger}
        type="button"
        class={[
          styles.trigger,
          props.leading ? styles.leading : '',
          props.overhang ? styles.overhang : '',
          props.onLabel ? styles.onLabel : '',
          props.class ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-info-tip=""
        data-test-id={props.testId}
        data-active={props.active ? 'true' : undefined}
        aria-label={props.label ?? props.text}
        aria-expanded={open()}
        aria-describedby={!props.interactive && open() ? panelId : undefined}
        aria-controls={props.interactive && open() ? panelId : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') show()
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !pinned()) scheduleHoverClose()
        }}
        onFocus={() => {
          if (suppressFocusOpen) {
            suppressFocusOpen = false
            return
          }
          show()
        }}
        onBlur={(e) => {
          suppressFocusOpen = false
          if (pinned()) return
          const next = e.relatedTarget as Node | null
          if (props.interactive && next && panel?.contains(next)) return
          setOpen(false)
        }}
        onKeyDown={(e) => {
          if (!props.interactive || !open()) return
          if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
            const targets = focusablesIn(panel)
            if (targets.length > 0) {
              e.preventDefault()
              setPinned(true)
              targets[0]!.focus()
            }
          }
        }}
        onClick={(e) => {
          e.stopPropagation()
          if (open() && pinned()) {
            hide()
            return
          }
          setPinned(true)
          show()
          // Keyboard activation (Enter / Space yields detail === 0): move focus into the
          // portalled interactive panel so keyboard users can reach controls inside it.
          if (props.interactive && e.detail === 0) {
            queueMicrotask(focusFirstInPanel)
          }
        }}
      >
        <svg
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path stroke-linecap="round" d="M12 16v-4m0-4h.01" />
          {/* Something narrows the figure (a profile, a tag, excluded categories): a small dot
              in the accent, cut out of the ring by the card's own colour. Never the warm accent,
              which means "time-sensitive" and appears once per view (DESIGN.md). */}
          <Show when={props.active}>
            <circle
              cx="20"
              cy="4"
              r="3.5"
              fill="var(--primary)"
              stroke="var(--card-bg, var(--bg))"
              stroke-width="1.5"
              data-info-tip-dot=""
            />
          </Show>
        </svg>
      </button>
      <Show when={open()}>
        <Portal>
          {/* Carries the scope's tokens only: `display: contents` draws no box of its own. */}
          <div class={scope() || undefined} style={{ display: 'contents' }}>
            <div
              ref={panel}
              id={panelId}
              role={props.interactive ? 'region' : 'tooltip'}
              aria-label={props.interactive ? (props.label ?? props.text) : undefined}
              class={styles.panel}
              classList={{ [styles.panelInteractive]: Boolean(props.interactive) }}
              data-pinned={pinned() ? 'true' : undefined}
              data-test-id={props.testId ? `${props.testId}-panel` : undefined}
              style={{ top: `${pos().top}px`, left: `${pos().left}px` }}
              onPointerEnter={() => {
                if (props.interactive) cancelCloseTimer()
              }}
              onPointerLeave={(e) => {
                if (props.interactive && e.pointerType === 'mouse' && !pinned())
                  scheduleHoverClose()
              }}
              onKeyDown={(e) => {
                if (!props.interactive || e.key !== 'Tab') return
                const targets = focusablesIn(panel)
                if (targets.length === 0) return
                const active = document.activeElement
                if (e.shiftKey && active === targets[0]) {
                  e.preventDefault()
                  returnFocusToTrigger()
                } else if (!e.shiftKey && active === targets[targets.length - 1]) {
                  e.preventDefault()
                  returnFocusToTrigger()
                }
              }}
              onFocusOut={(e) => {
                if (!props.interactive) return
                const next = e.relatedTarget as Node | null
                if (next && (panel?.contains(next) || trigger.contains(next))) return
                hide()
              }}
              onClick={(e) => {
                if (props.interactive) e.stopPropagation()
              }}
            >
              <div>{props.text}</div>
              {props.children}
            </div>
          </div>
        </Portal>
      </Show>
    </>
  )
}
