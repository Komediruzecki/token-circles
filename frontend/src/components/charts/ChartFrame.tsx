import styles from './charts.module.css'
import type { JSX } from 'solid-js'

export interface ChartFrameProps {
  /** One-sentence description used as the chart's accessible name (DESIGN.md section 9). */
  sentence: string
  testId?: string
  ref?: (el: HTMLDivElement) => void
  children: JSX.Element
}

export default function ChartFrame(props: ChartFrameProps) {
  return (
    <div
      ref={props.ref}
      class={styles.frame}
      role="group"
      aria-label={props.sentence}
      data-test-id={props.testId}
    >
      {props.children}
    </div>
  )
}
