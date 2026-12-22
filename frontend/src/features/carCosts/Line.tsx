/**
 * A line that opens: what a figure is worked out from, in soft type with an arrow at its right end,
 * and under it, once it is open, the fields that change it.
 */
import { createSignal, createUniqueId, Show } from 'solid-js'
import styles from './CarCosts.module.css'
import { Chevron } from './icons'
import own from './WhatIf.module.css'
import type { JSX } from 'solid-js'

export default function Line(props: {
  words: string
  /** A second line of them. */
  more?: string
  /** What it belongs to, for a screen reader. */
  about: string
  children: JSX.Element
  testId: string
}) {
  const [open, setOpen] = createSignal(false)
  const id = createUniqueId()
  return (
    <>
      <button
        type="button"
        class={`${styles.fold} ${own.line}`}
        aria-expanded={open()}
        aria-controls={id}
        data-read-only-ok=""
        data-test-id={props.testId}
        onClick={() => setOpen(!open())}
      >
        <span>
          <span class={styles.unseen}>{props.about}: </span>
          {props.words}
          <Show when={props.more}>
            {(more) => (
              <>
                <span class={styles.unseen}>, </span>
                <span class={own.lineMore}>{more()}</span>
              </>
            )}
          </Show>
        </span>
        <Chevron />
      </button>
      <div id={id} class={styles.within} hidden={!open()} role="group" aria-label={props.about}>
        <Show when={open()}>{props.children}</Show>
      </div>
    </>
  )
}
