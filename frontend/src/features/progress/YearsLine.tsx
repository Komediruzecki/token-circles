/** The line of what every year kept (yearsShape.ts): verdigris over zero, copper where it is under. */
import { createUniqueId, For, Show } from 'solid-js'
import styles from './Years.module.css'
import type { JSX } from 'solid-js'
import type { YearsDrawing } from './yearsShape'

export default function YearsLine(props: { line: YearsDrawing }): JSX.Element {
  const id = `years-${createUniqueId()}`
  const Strokes = (): JSX.Element => (
    <For each={props.line.strokes}>{(s) => <path d={s.d} stroke-width={s.width} />}</For>
  )
  return (
    <svg
      viewBox={`0 0 ${props.line.width} ${props.line.height}`}
      width={props.line.width}
      height={props.line.height}
      aria-hidden="true"
    >
      <clipPath id={id}>
        <rect x="-2" y="-2" width={props.line.width + 4} height={props.line.zero + 2} />
      </clipPath>
      <g clip-path={`url(#${id})`}>
        <Strokes />
      </g>
      <Show when={props.line.below}>
        <clipPath id={`${id}-under`}>
          <rect
            x="-2"
            y={props.line.zero}
            width={props.line.width + 4}
            height={props.line.height}
          />
        </clipPath>
        <g clip-path={`url(#${id}-under)`} class={styles.under}>
          <Strokes />
        </g>
      </Show>
      <path d={`M0 ${props.line.zero}H${props.line.width}`} class={styles.zero} />
    </svg>
  )
}
