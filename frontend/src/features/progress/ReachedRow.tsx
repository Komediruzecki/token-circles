/** How far along the seven are, as a chain, opening on what each reached one took. */
import { For, Show } from 'solid-js'
import { GUIDANCE } from '../../core/guidance.messages'
import Chain from './Chain'
import { ROW } from './chainShape'
import Icon from './icons'
import styles from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { LedgerRow } from '../../../../shared/guidance/ledger'
import type { PathCircle } from '../../../../shared/guidance/path'

export default function ReachedRow(props: {
  circles: readonly PathCircle[]
  rows: readonly LedgerRow[]
}): JSX.Element {
  const reached = () => props.rows.filter((row) => row.state === 'reached')
  return (
    <Show when={reached().length > 0}>
      <details class={styles.reached} data-test-id="circles-reached">
        <summary>
          <Chain circles={props.circles} size={ROW} />
          <b>{GUIDANCE.reached(reached().length)}</b>
          <Icon name="down" size={20} />
        </summary>
        <ol class={styles.took}>
          <For each={reached()}>
            {(row) => (
              <li>
                <b>{row.name}</b>
                <span>{row.key}</span>
                <Show when={row.detail}>
                  <span>{row.detail}</span>
                </Show>
              </li>
            )}
          </For>
        </ol>
      </details>
    </Show>
  )
}
