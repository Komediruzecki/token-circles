/**
 * The rows that look like a payment the person added, each beside that payment, and whether the
 * two are one (shared/joinedLines.ts): Same payment joins the line to the person's row, Two
 * payments imports it as its own. On the bank summary and in the preview's findings, where the
 * look-alike note and its Leave out button were. One button turns every pair.
 */
import { createSignal, For, Show } from 'solid-js'
import { formatList } from '../../../../shared/i18n/format'
import { dayText } from '../../utils/dayText'
import { reasonText } from '../categoryReview/reasonText'
import pageStyles from '../Import.module.css'
import { IMPORT_PREVIEW } from './importPreview.messages'
import styles from './JoinPairs.module.css'
import type { ImportFlow } from './importFlow'

/** Pairs shown before "Show all". */
export const PAIRS_SHOWN = 5

export function JoinPairs(props: { flow: ImportFlow; class?: string }) {
  const flow = props.flow
  const [everyPair, setEveryPair] = createSignal(false)
  const pairs = () => flow.joinPairs()
  const shown = () => (everyPair() ? pairs() : pairs().slice(0, PAIRS_SHOWN))
  // Where the row comes from, in a word: a bank's statement, a Google Sheet, or a file.
  const from = () => {
    const tab = flow.activeImportTab()
    return IMPORT_PREVIEW.lineFrom(
      tab === 'bank-imports' ? 'statement' : tab === 'google-sheets' ? 'sheet' : 'file'
    )
  }
  const allSame = () => pairs().length > 0 && pairs().every((pair) => flow.joinsAsOne(pair))
  return (
    <Show when={pairs().length > 0}>
      <div class={`${styles.joins} ${props.class ?? ''}`} data-test-id="import-join-pairs">
        <ul class={styles.pairs}>
          <For each={shown()}>
            {(pair) => {
              const same = () => flow.joinsAsOne(pair)
              return (
                <li class={styles.pair} data-test-id="import-join-pair">
                  <div class={styles.sides}>
                    <p class={styles.side}>
                      <span class={styles.source}>{from()}</span>
                      <span class={styles.when}>{dayText(pair.line.date)}</span>
                      <span class={styles.what}>{pair.line.description}</span>
                    </p>
                    <p class={styles.side}>
                      <span class={styles.source}>{IMPORT_PREVIEW.youAdded}</span>
                      <span class={styles.when}>{dayText(pair.transaction.date)}</span>
                      <span class={styles.what}>{pair.transaction.description}</span>
                      {/* The category it takes from the line, when its own says nothing, with
                          what files it, as a filed row says it in the review. */}
                      <Show
                        when={pair.transaction.filled}
                        fallback={
                          <Show when={pair.transaction.category}>
                            {(name) => <span class={styles.category}>{name()}</span>}
                          </Show>
                        }
                      >
                        {(filled) => (
                          <span class={styles.filled} data-test-id="import-join-filled">
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-label={IMPORT_PREVIEW.becomes}
                              role="img"
                            >
                              <path d="M5 12h14M13 6l6 6-6 6" />
                            </svg>
                            {filled().category}
                            <Show when={pair.reason}>
                              {(reason) => (
                                <span class={styles.category}>
                                  {reasonText(reason(), pair.line.description)}
                                </span>
                              )}
                            </Show>
                          </span>
                        )}
                      </Show>
                    </p>
                  </div>
                  <div
                    class={styles.choice}
                    role="group"
                    aria-label={formatList([pair.line.description, pair.transaction.description])}
                  >
                    <button
                      type="button"
                      class={styles.option}
                      aria-pressed={same() ? 'true' : 'false'}
                      disabled={flow.loading()}
                      onClick={() => {
                        flow.joinAsOne(pair, true)
                      }}
                    >
                      {IMPORT_PREVIEW.samePayment}
                    </button>
                    <button
                      type="button"
                      class={styles.option}
                      aria-pressed={same() ? 'false' : 'true'}
                      disabled={flow.loading()}
                      onClick={() => {
                        flow.joinAsOne(pair, false)
                      }}
                    >
                      {IMPORT_PREVIEW.twoPayments}
                    </button>
                  </div>
                </li>
              )
            }}
          </For>
        </ul>
        <div class={styles.actions}>
          <Show when={pairs().length > PAIRS_SHOWN && !everyPair()}>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnSm} ${pageStyles.btnGhost} ${styles.action}`}
              data-test-id="import-join-show-all"
              onClick={() => setEveryPair(true)}
            >
              {IMPORT_PREVIEW.showAll({ n: pairs().length })}
            </button>
          </Show>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSm} ${pageStyles.btnSecondary} ${styles.action}`}
            data-test-id="import-join-all"
            disabled={flow.loading()}
            onClick={() => {
              flow.joinAllAsOne(!allSame())
            }}
          >
            {allSame() ? IMPORT_PREVIEW.joinNone : IMPORT_PREVIEW.joinAll}
          </button>
        </div>
      </div>
    </Show>
  )
}
