/**
 * A sheet's own content, and the free alternatives in its place while they are read. The content
 * stays on the page, hidden, so a form keeps what is typed in it and the way back is where it was.
 */
import { Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import styles from './FreeAlternatives.module.css'
import type { JSX } from 'solid-js'
import type { FreeAlternativesOfSheet } from './createFreeAlternatives'

export default function FreeAlternativesInSheet(props: {
  alternatives: FreeAlternativesOfSheet
  name: string
  onClose: () => void
  /** For a sheet that does not scroll itself: the class of the box the list scrolls in. */
  listClass?: string
  children: JSX.Element
}) {
  return (
    <>
      <div class={styles.own} hidden={props.alternatives.shown()}>
        {props.children}
      </div>
      <Show when={props.alternatives.shown() && props.alternatives.answers()}>
        {(answers) => (
          <div class={props.listClass ?? styles.own}>
            <Dynamic
              component={props.alternatives.List()}
              name={props.name}
              answers={answers()}
              yearly={props.alternatives.yearly()}
              onBack={props.alternatives.back}
              onClose={props.onClose}
            />
          </div>
        )}
      </Show>
    </>
  )
}
