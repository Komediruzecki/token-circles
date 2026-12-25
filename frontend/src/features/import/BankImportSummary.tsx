/**
 * The summary a statement from a bank the app knows opens on, on the Import page (review M4): what
 * the import brings in, in setup's words (bankSummary.ts), and one button, the Import page's one
 * action with its label (importAction.ts). Check the columns opens
 * the columns step, from where the preview goes on as before; Cancel starts over, as it does on
 * the other steps.
 */
import { For, Show } from 'solid-js'
import { WORDS } from '../../core/words.messages'
import pageStyles from '../Import.module.css'
import styles from './BankImportSummary.module.css'
import { bankSummary } from './bankSummary'
import { BANK_SUMMARY } from './bankSummary.messages'
import { IMPORT_RESULT } from './importResult.messages'
import { JoinPairs } from './JoinPairs'
import { PreviewCategories } from './PreviewCategories'
import { StepMessage } from './StepMessage'
import type { ImportFlow } from './importFlow'

export function BankImportSummary(props: {
  flow: ImportFlow
  /** The import went in: the page says so above, and starts over a moment later. */
  imported: () => boolean
  /** Reads the statement again, into the account that has its rows already. */
  onOtherAccount: () => void
  onCheckColumns: () => void
  onCancel: () => void
}) {
  const flow = props.flow
  const summary = () =>
    bankSummary({
      files: flow.bankFiles(),
      rows: flow.currentRows(),
      dateColumn: flow.columnMapping().date,
      selected: flow.selectedRows(),
      alreadyHere: flow.existingDuplicateIndices(),
      invalid: flow.invalidRowSet().size,
      newCategories: [...flow.newCategories(), ...flow.pickedCategories().map(({ name }) => name)],
      // The New count the button shows (#829): null until it is in.
      newRows: flow.newRowCount() === null ? null : flow.newRowIndices(),
      rowsThatWait: flow.rowsThatWait(),
      otherAccount: flow.otherAccount(),
      joins: {
        joining: [...flow.joiningRows().values()].map((pair) => pair.transaction.description),
        asking: flow
          .joinPairs()
          .filter((pair) => flow.selectedRows().has(pair.row) && !flow.joinsAsOne(pair)).length,
      },
    })
  /** The file's name, or how many statements were read together. */
  const title = () => {
    const files = flow.bankFiles()
    return files.length === 1 ? files[0].file.name : IMPORT_RESULT.statementCount(files.length)
  }

  return (
    <>
      <section
        class={`${pageStyles.settingsCard} ${styles.summary}`}
        data-test-id="import-bank-summary"
        aria-label={BANK_SUMMARY.about}
      >
        <h2 class={`${pageStyles.settingsCardTitle} ${styles.title}`}>{title()}</h2>
        <p class={styles.line} data-test-id="import-summary-line">
          {summary().line}
        </p>
        <Show when={!props.imported() && summary().otherAccount}>
          {(text) => (
            <div
              class={`${pageStyles.finding} ${pageStyles.findingWarn} ${styles.otherAccount}`}
              data-test-id="import-summary-other-account"
            >
              <p class={pageStyles.findingText}>{text()}</p>
              <Show when={(flow.otherAccount()?.files.length ?? 0) > 0}>
                <button
                  type="button"
                  class={`${pageStyles.btn} ${pageStyles.btnSm} ${pageStyles.btnSecondary} ${styles.action} ${styles.named}`}
                  data-test-id="import-summary-switch-account"
                  disabled={flow.loading()}
                  onClick={() => {
                    props.onOtherAccount()
                  }}
                >
                  {BANK_SUMMARY.switchTo({ account: flow.otherAccount()?.name ?? '' })}
                </button>
              </Show>
            </div>
          )}
        </Show>
        <For each={summary().notes}>
          {(note) => (
            <p class={styles.note} data-test-id="import-summary-note">
              {note}
            </p>
          )}
        </For>
        <Show when={!props.imported() && summary().joins}>
          {(text) => (
            <p class={styles.note} data-test-id="import-summary-joins">
              {text()}
            </p>
          )}
        </Show>
        <Show when={!props.imported()}>
          <JoinPairs flow={flow} />
        </Show>
        <Show when={!props.imported()}>
          <div class={styles.actions}>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnPrimary} ${styles.action}`}
              data-test-id="import-summary-import"
              disabled={flow.importAction().disabled}
              onClick={() => void flow.handleImport('selected')}
            >
              {flow.importAction().label}
            </button>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action}`}
              data-test-id="import-summary-columns"
              disabled={flow.loading()}
              onClick={() => {
                props.onCheckColumns()
              }}
            >
              {BANK_SUMMARY.checkColumns}
            </button>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnGhost} ${styles.action}`}
              data-test-id="import-summary-cancel"
              disabled={flow.loading()}
              onClick={() => {
                props.onCancel()
              }}
            >
              {WORDS.cancel}
            </button>
          </div>
        </Show>
        <StepMessage flow={flow} />
      </section>
      <Show when={!props.imported()}>
        <PreviewCategories flow={flow} />
      </Show>
    </>
  )
}
