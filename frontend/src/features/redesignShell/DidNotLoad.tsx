/**
 * DidNotLoad: a list that could not be read, said in the list's place, with Try again.
 *
 * A failed read that leaves a list empty reads as having nothing in it: "No tags created yet.",
 * "No transactions recorded on this account yet." This line stands there instead.
 *
 * The retry takes the line away. When its button held focus (a keyboard press), focus goes to
 * `focusTarget` rather than falling to the page (core/domFocus.ts).
 */
import { onCleanup } from 'solid-js'
import { handFocusTo } from '../../core/domFocus'
import { WORDS } from '../../core/words.messages'
import styles from './RedesignShell.module.css'
import type { JSX } from 'solid-js'

export function DidNotLoad(props: {
  /** What didn't load: "Your tags didn't load." */
  children: JSX.Element
  onRetry: () => void
  focusTarget?: () => HTMLElement | null | undefined
  /** The line is `<testId>-failed`, its button `<testId>-retry`. */
  testId: string
}): JSX.Element {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget?.(), retry)
  })
  return (
    <div class={styles.didNotLoad} role="alert" data-test-id={`${props.testId}-failed`}>
      <span>{props.children}</span>
      <button
        ref={retry}
        type="button"
        class={styles.btnSecondary}
        data-test-id={`${props.testId}-retry`}
        onClick={() => {
          props.onRetry()
        }}
      >
        {WORDS.tryAgain}
      </button>
    </div>
  )
}
