/**
 * The rows changed in the sheet since an import brought them in (shared/editedRows.ts): each
 * payment, with what the app has and what the sheet says now. The import changes their
 * transactions and adds none; a row unticked in the table keeps its transaction as it is.
 */
import { createSignal, For, Show } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import { dayText } from '../../utils/dayText'
import pageStyles from '../Import.module.css'
import { changeText } from './changeText'
import joinStyles from './JoinPairs.module.css'
import styles from './RowEdits.module.css'
import type { ImportFlow } from './importFlow'

/** Rows shown before "Show all". */
export const EDITS_SHOWN = 5

export function RowEdits(props: { flow: ImportFlow }) {
  const [everyRow, setEveryRow] = createSignal(false)
  const edits = () => [...props.flow.changedRows().values()]
  const shown = () => (everyRow() ? edits() : edits().slice(0, EDITS_SHOWN))
  return (
    <div class={joinStyles.joins} data-test-id="import-row-edits">
      <strong class={pageStyles.findingText}>Changed in your sheet</strong>
      <ul class={`${joinStyles.pairs} ${styles.edits}`}>
        <For each={shown()}>
          {(edit) => {
            const { was, now } = changeText(edit)
            return (
              <li class={joinStyles.pair} data-test-id="import-row-edit">
                <p class={joinStyles.side}>
                  <Show when={edit.changed !== 'date'}>
                    <span class={joinStyles.when}>{dayText(edit.line.date)}</span>
                  </Show>
                  <Show when={edit.changed !== 'description'}>
                    <span class={joinStyles.what}>{edit.line.description}</span>
                  </Show>
                  <span class={styles.change}>
                    <span class={styles.was}>{was}</span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-label="becomes"
                      role="img"
                    >
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                    <span>{now}</span>
                  </span>
                </p>
              </li>
            )
          }}
        </For>
      </ul>
      <Show when={edits().length > EDITS_SHOWN && !everyRow()}>
        <div class={joinStyles.actions}>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSm} ${pageStyles.btnGhost} ${joinStyles.action}`}
            data-test-id="import-row-edits-show-all"
            onClick={() => setEveryRow(true)}
          >
            Show all {formatNumber(edits().length)}
          </button>
        </div>
      </Show>
    </div>
  )
}
