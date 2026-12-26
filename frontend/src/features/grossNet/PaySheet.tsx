/** A sheet from the bottom on a phone, a dialog in the middle on a wide window. */
import { createUniqueId } from 'solid-js'
import { Portal } from 'solid-js/web'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import styles from './GrossNet.module.css'
import type { JSX } from 'solid-js'

interface Props {
  title: string
  testId: string
  onClose: () => void
  children: JSX.Element
}

export default function PaySheet(props: Props) {
  const titleId = createUniqueId()
  useSheetViewport(() => true, { overPages: true })
  return (
    <Portal>
      <div
        class={styles.veil}
        {...pressBeside(() => {
          props.onClose()
        })}
      >
        <div
          ref={(el) => {
            dialogFocus(el, {
              onEscape: () => {
                props.onClose()
              },
              preventScroll: true,
            })
          }}
          class={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-test-id={props.testId}
          onClick={(e) => {
            e.stopPropagation()
          }}
        >
          <div class={styles.sheetHead}>
            <h2 id={titleId}>{props.title}</h2>
            <button
              type="button"
              class={styles.close}
              aria-label={WORDS.close}
              onClick={() => {
                props.onClose()
              }}
            >
              <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {props.children}
        </div>
      </div>
    </Portal>
  )
}
