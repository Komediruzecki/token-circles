import styles from './charts.module.css'
import type { JSX } from 'solid-js'

export interface ChartFrameProps {
  /** One-sentence description used as the chart's accessible name (DESIGN.md section 9). */
  sentence: string
  testId?: string
  ref?: (el: HTMLDivElement) => void
  /** Extra class, such as chartBoxFrameClass for a chart that fills its card (chartBox.ts). */
  class?: string
  style?: JSX.CSSProperties
  children: JSX.Element
}

export default function ChartFrame(props: ChartFrameProps) {
  return (
    <div
      ref={props.ref}
      class={props.class ? `${styles.frame} ${props.class}` : styles.frame}
      style={props.style}
      role="group"
      aria-label={props.sentence}
      data-test-id={props.testId}
    >
      {props.children}
    </div>
  )
}
