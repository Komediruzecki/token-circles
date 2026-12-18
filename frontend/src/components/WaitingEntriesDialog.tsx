/**
 * WaitingEntriesDialog — the quick-entry adds that wait on this device (core/entryQueue.ts): what
 * each one is, whether it waits to go or Token Circles refused it and why, and a way to fix a
 * refused one on the Transactions form or to drop any of them. Opened from the connection
 * notice's Review, and from the toast a refusal brings (core/entrySender.ts).
 *
 * Nothing leaves this list without the person: a fix takes an entry out once the Transactions
 * form has saved it (with the same key), and a drop asks first.
 */
import { For, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatCurrency } from '../core/api'
import { showConfirm } from '../core/confirmStore'
import { connection } from '../core/connectivity'
import {
  closeWaitingEntries,
  forgetWaitingEntry,
  refusedCount,
  waitingEntries,
} from '../core/entryQueue'
import { leaveTransactionDraft } from '../core/transactionDraft'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './WaitingEntriesDialog.module.css'
import type { WaitingEntry } from '../core/entryQueue'

export const DROP_TITLE = 'Drop this entry?'
export const DROP_MESSAGE = 'It never reached your account, so dropping it deletes it for good.'

/** What the line under an entry says. */
export function entryStatus(entry: WaitingEntry, online: boolean): string {
  if (entry.refused !== undefined) return `Not saved: ${entry.refused}`
  return online ? 'Waiting to be sent' : 'Waiting for a connection'
}

/** Open the Transactions form with the entry, which takes it out of the list once saved. */
function fix(entry: WaitingEntry): void {
  leaveTransactionDraft({
    type: entry.body.type === 'income' ? 'income' : 'expense',
    amount: String(entry.body.amount),
    categoryId: entry.body.category_id ?? null,
    accountId: entry.body.account_id ?? null,
    date: entry.body.date,
    note: entry.body.description,
    profileId: entry.profileId,
    clientKey: entry.key,
  })
  closeWaitingEntries()
  window.location.hash = 'transactions'
}

async function drop(entry: WaitingEntry): Promise<void> {
  const sure = await showConfirm(DROP_MESSAGE, {
    title: DROP_TITLE,
    confirmText: 'Drop entry',
    cancelText: 'Keep it',
    danger: true,
  })
  if (sure) forgetWaitingEntry(entry.key)
}

export default function WaitingEntriesDialog() {
  useSheetViewport(() => true)
  const online = () => connection() === 'online'
  return (
    <div class={styles.overlay} onClick={closeWaitingEntries}>
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: closeWaitingEntries })
        }}
        class={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="waiting-entries-title"
        data-test-id="waiting-entries"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.header}>
          <h2 id="waiting-entries-title">Entries waiting</h2>
          <button
            type="button"
            class={styles.closeBtn}
            onClick={closeWaitingEntries}
            aria-label="Close"
          >
            <svg
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div class={styles.body}>
          <Show
            when={waitingEntries().length > 0}
            fallback={
              <p class={styles.lead}>Nothing is waiting. Every entry is in your account.</p>
            }
          >
            <p class={styles.lead}>
              {refusedCount() > 0
                ? "Fix or drop the ones Token Circles didn't take. The rest go to your account once it answers, oldest first."
                : 'They go to your account once Token Circles answers, oldest first.'}
            </p>
            <ul class={styles.list}>
              <For each={waitingEntries()}>
                {(entry) => (
                  <li
                    class={styles.item}
                    classList={{ [styles.refused]: entry.refused !== undefined }}
                    data-test-id="waiting-entry"
                  >
                    <div class={styles.what}>
                      <span class={styles.description}>{entry.body.description}</span>
                      <span class={styles.amount}>
                        {formatCurrency(entry.body.amount, entry.body.currency)}
                      </span>
                    </div>
                    <p class={styles.status} data-test-id="waiting-entry-status">
                      {formatDate(entry.body.date)} · {entryStatus(entry, online())}
                    </p>
                    <div class={styles.actions}>
                      <Show when={entry.refused !== undefined}>
                        <button
                          type="button"
                          class={styles.fix}
                          data-test-id="waiting-entry-fix"
                          onClick={() => {
                            fix(entry)
                          }}
                        >
                          Fix
                        </button>
                      </Show>
                      <button
                        type="button"
                        class={styles.drop}
                        data-test-id="waiting-entry-drop"
                        onClick={() => {
                          void drop(entry)
                        }}
                      >
                        Drop
                      </button>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </div>
    </div>
  )
}
