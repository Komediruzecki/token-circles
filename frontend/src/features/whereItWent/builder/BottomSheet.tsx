import { Show } from 'solid-js'
import { DeckGlyph, onEscape } from '../../../components/deck/DeckParts'
import { dialogFocusWhile } from '../../../utils/dialogFocus'
import { pressBeside } from '../../../utils/pressBeside'
import styles from '../WhereItWent.module.css'
import type { JSX } from 'solid-js'

/**
 * Mobile bottom sheet kept as a sibling of the main column (never inside a transformed ancestor).
 * Supports scrim-less edit mode (dimmed coins act as the scrim) and optional keep-mounted mode
 * so iOS Safari can receive synchronous `focus()` inside the opening tap handler.
 */
export function BottomSheet(props: {
  open: boolean
  title: string
  subtitle?: string
  testId?: string
  scrim?: boolean
  keepMounted?: boolean
  compact?: boolean
  returnTo?: () => HTMLElement | null | undefined
  panelRef?: (el: HTMLDivElement) => void
  onClose: () => void
  footer?: JSX.Element
  children: JSX.Element
}) {
  let sheetEl: HTMLDivElement | undefined
  const isOpen = () => props.open
  const useScrim = () => props.scrim !== false

  dialogFocusWhile(isOpen, () => sheetEl, {
    onEscape: props.onClose,
    returnTo: props.returnTo,
    preventScroll: true,
  })

  return (
    <Show when={props.keepMounted || props.open}>
      <div
        class={styles.sheetBackdrop}
        classList={{
          [styles.sheetBackdropClear]: !useScrim(),
          [styles.sheetOpen]: props.open,
          [styles.sheetClosed]: !props.open,
        }}
        {...pressBeside(() => {
          if (useScrim()) props.onClose()
        })}
      >
        <div
          ref={(el) => {
            sheetEl = el
            props.panelRef?.(el)
          }}
          role={props.open ? 'dialog' : undefined}
          aria-modal={props.open ? 'true' : undefined}
          aria-label={props.open ? props.title : undefined}
          data-test-id={props.testId}
          class={styles.sheetPanel}
          classList={{
            [styles.sheetPanelEdit]: props.compact,
          }}
          onKeyDown={props.open ? onEscape(props.onClose) : undefined}
        >
          <div class={styles.sheetHeader}>
            <div class={styles.sheetTitleGroup}>
              <h2 class={styles.sheetTitle}>{props.title}</h2>
              <Show when={props.subtitle}>
                <span class={styles.sheetSubtitle}>{props.subtitle}</span>
              </Show>
            </div>
            <button
              type="button"
              class={styles.sheetClose}
              aria-label={`Close ${props.title}`}
              data-test-id={props.testId ? `${props.testId}-close` : undefined}
              onClick={props.onClose}
            >
              <DeckGlyph name="close" size={18} />
            </button>
          </div>

          <div class={styles.sheetBody}>{props.children}</div>
          <Show when={props.footer}>{props.footer}</Show>
        </div>
      </div>
    </Show>
  )
}
