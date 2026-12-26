/**
 * What opens over Progress: a circle, a print, a year, the badges. One sheet, from the bottom of a
 * phone and in the middle of a wider window, whose contents change while it stays (a badge out of
 * the album, the circle beside this one).
 *
 * It opens on itself, not on a field in it, so a screen reader starts at its name and a phone's
 * keyboard stays shut. Shut, focus goes back to what opened it (utils/dialogFocus.ts); opened by
 * its address, to the link that would have (`returnTo`).
 */
import { createSignal, onCleanup, onMount } from 'solid-js'
import { Portal } from 'solid-js/web'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import Icon from './icons'
import styles from './Sheet.module.css'
import type { JSX } from 'solid-js'
import type { SheetView } from '../../core/progressRoute'

export default function ProgressSheet(props: {
  kind: SheetView['kind']
  /** What the sheet is called: its heading, said. */
  label: string
  onClose: () => void
  returnTo: () => HTMLElement | null
  ref: (el: HTMLElement) => void
  children: JSX.Element
}): JSX.Element {
  useSheetViewport(() => true, { overPages: true })
  // The drawings in it are made as it opens. What is paged to after that is simply there.
  const [opening, setOpening] = createSignal(true)
  onMount(() => {
    const done = setTimeout(() => setOpening(false), 1100)
    onCleanup(() => {
      clearTimeout(done)
    })
  })
  return (
    <Portal>
      <div
        class={styles.overlay}
        data-opening={opening() ? '' : undefined}
        {...pressBeside(() => {
          props.onClose()
        })}
      >
        <div
          ref={(el) => {
            props.ref(el)
            dialogFocus(el, {
              onEscape: () => {
                // In a field Escape is the field's: an amount half typed is not thrown away.
                if (!document.activeElement?.matches('input, select, textarea')) props.onClose()
              },
              first: () => el,
              returnTo: props.returnTo,
              preventScroll: true,
            })
          }}
          class={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-label={props.label}
          tabIndex={-1}
          data-kind={props.kind}
          data-test-id="progress-sheet"
        >
          <button
            type="button"
            class={styles.shut}
            aria-label={WORDS.close}
            data-read-only-ok=""
            data-test-id="progress-sheet-close"
            onClick={() => {
              props.onClose()
            }}
          >
            <Icon name="close" />
          </button>
          {props.children}
        </div>
      </div>
    </Portal>
  )
}

/** "‹ Print 3 of 27 ›": the sheet beside this one. */
export function Stepper(props: {
  label: string
  /** By -1 or 1; null where there is none on that side. */
  onStep: { back: (() => void) | null; on: (() => void) | null }
}): JSX.Element {
  let back!: HTMLButtonElement
  let on!: HTMLButtonElement
  /** At the last one its button can take no focus, so focus goes to the other. */
  const step = (
    go: (() => void) | null,
    own: () => HTMLButtonElement,
    other: () => HTMLButtonElement
  ) => {
    go?.()
    queueMicrotask(() => {
      if (own().disabled) other().focus({ preventScroll: true })
    })
  }
  return (
    <div class={styles.stepper}>
      <button
        type="button"
        ref={back}
        aria-label={WORDS.previous}
        disabled={props.onStep.back === null}
        data-read-only-ok=""
        data-test-id="sheet-previous"
        onClick={() => {
          step(
            props.onStep.back,
            () => back,
            () => on
          )
        }}
      >
        <Icon name="left" />
      </button>
      <span aria-live="polite">{props.label}</span>
      <button
        type="button"
        ref={on}
        aria-label={WORDS.next}
        disabled={props.onStep.on === null}
        data-read-only-ok=""
        data-test-id="sheet-next"
        onClick={() => {
          step(
            props.onStep.on,
            () => on,
            () => back
          )
        }}
      >
        <Icon name="right" />
      </button>
    </div>
  )
}
