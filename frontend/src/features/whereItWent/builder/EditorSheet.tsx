import { Show } from 'solid-js'
import { DeckGlyph, onEscape } from '../../../components/deck/DeckParts'
import { useSheetViewport } from '../../../core/visualViewport'
import { dialogFocusWhile } from '../../../utils/dialogFocus'
import styles from '../WhereItWent.module.css'
import type { JSX } from 'solid-js'

/**
 * On desktop (>= 1024px) renders inline inside the builder column.
 * On phone (< 1024px) stays mounted and presents as a bottom sheet sitting cleanly above the
 * software keyboard (`useSheetViewport` + `dialogFocusWhile`) while keeping the 56px summary strip
 * visible above.
 */
export function EditorSheet(props: {
  mobile: boolean
  open: boolean
  onClose: () => void
  cardRef?: (el: HTMLDivElement) => void
  children: JSX.Element
  footer: JSX.Element
}) {
  let sheetEl: HTMLDivElement | undefined
  const activeSheet = () => props.mobile && props.open
  useSheetViewport(activeSheet)
  dialogFocusWhile(activeSheet, () => sheetEl, {
    onEscape: props.onClose,
    preventScroll: true,
  })

  return (
    <div
      class={props.mobile ? styles.sheetBackdrop : styles.inlineEditorWrap}
      classList={{
        [styles.sheetOpen]: activeSheet(),
        [styles.sheetClosed]: props.mobile && !props.open,
      }}
      onClick={(e) => {
        if (props.mobile && e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          sheetEl = el
          props.cardRef?.(el)
        }}
        role={props.mobile ? 'dialog' : undefined}
        aria-modal={props.mobile ? 'true' : undefined}
        aria-label={props.mobile ? 'Edit spending group' : undefined}
        class={props.mobile ? styles.sheetPanel : styles.inlineEditorCard}
        onKeyDown={props.mobile ? onEscape(props.onClose) : undefined}
      >
        <Show when={props.mobile}>
          <div class={styles.sheetTopBar}>
            <span class={styles.sheetGrip} aria-hidden="true" />
            <button
              type="button"
              class={styles.sheetClose}
              aria-label="Close editor"
              onClick={props.onClose}
            >
              <DeckGlyph name="close" size={18} />
            </button>
          </div>
        </Show>

        <div class={styles.editorBody}>{props.children}</div>
        {props.footer}
      </div>
    </div>
  )
}
