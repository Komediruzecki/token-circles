import styles from './charts.module.css'
import type { JSX } from 'solid-js'

export interface ChartFrameProps {
  /** One-sentence description used as the chart's accessible name (DESIGN.md section 9). */
  sentence: string
  testId?: string
  children: JSX.Element
}

export default function ChartFrame(props: ChartFrameProps) {
  return (
    <div class={styles.frame} role="group" aria-label={props.sentence} data-test-id={props.testId}>
      {props.children}
    </div>
  )
}
