import { createEffect, createSignal, onCleanup, Show } from 'solid-js'
import styles from './AnimatedFigure.module.css'

export const FIGURE_WAIT_HOLD_MS = 100
const FIGURE_FADE_MS = 120
const STANDARD_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

export interface AnimatedFigureProps {
  /** Formatted figure string; displayed verbatim with no rolling or interpolation. */
  value: string
  /** True while a new period or filter fetch is in flight for this figure. */
  waiting?: boolean
  class?: string
  testId?: string
}

/**
 * Displays a figure in place.
 * - Value unchanged: zero animations.
 * - Value changed: 120 ms opacity cross-fade in place (kept under reduced motion).
 * - Waiting > 100 ms: replaced by an inline block so an old figure never sits under a new period.
 */
export default function AnimatedFigure(props: AnimatedFigureProps) {
  let textRef: HTMLSpanElement | undefined
  let lastRendered: string | null = null
  const [showBlock, setShowBlock] = createSignal(false)

  createEffect(() => {
    if (props.waiting) {
      const timer = window.setTimeout(() => {
        setShowBlock(true)
      }, FIGURE_WAIT_HOLD_MS)
      onCleanup(() => {
        window.clearTimeout(timer)
      })
      return
    }
    setShowBlock(false)
  })

  createEffect(() => {
    const next = props.value
    const blocked = showBlock()
    if (blocked) return
    const prev = lastRendered
    lastRendered = next
    if (prev !== null && prev !== next && textRef && typeof textRef.animate === 'function') {
      textRef.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: FIGURE_FADE_MS,
        easing: STANDARD_EASING,
      })
    }
  })

  return (
    <span class={`${styles.figure} ${props.class ?? ''}`} data-test-id={props.testId}>
      <Show
        when={!showBlock()}
        fallback={<span class={styles.waitingBlock} aria-hidden="true" data-figure-waiting="" />}
      >
        <span ref={textRef}>{props.value}</span>
      </Show>
    </span>
  )
}
