/** What a kind of string stands for, in the key under a calculator's chart (charts/stringLayout.ts). */
import styles from './CalculatorsRedesign.module.css'
import type { JSX } from 'solid-js'
import type { ChartString, StringKind } from '../../components/charts/stringLayout'

/** Whether a chart draws any string of this kind: the key names only what can be seen. */
export const drawn = (strings: readonly ChartString[], kind: StringKind): boolean =>
  strings.some((s) => s.kind === kind)

export default function StringKey(props: { kind: StringKind; children: JSX.Element }) {
  return (
    <span class={styles.legendItem}>
      <svg
        class={styles.legendStrings}
        classList={{
          [styles.legendStringsDashed]: props.kind === 'below' || props.kind === 'short',
          [styles.legendStringsShort]: props.kind === 'short',
        }}
        viewBox="0 0 14 10"
        aria-hidden="true"
      >
        <path d="M1.5 0V10M5.2 0V10M8.8 0V10M12.5 0V10" />
      </svg>
      {props.children}
    </span>
  )
}
