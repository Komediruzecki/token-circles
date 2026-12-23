/**
 * WaitingEntriesDialog — the quick-entry adds that wait on this device (core/entryQueue.ts): what
 * each one is, whether it waits to go or Token Circles refused it and why, and a way to fix a
 * refused one on the Transactions form or to drop any of them. Opened from the connection
 * notice's Review, and from the toast a refusal brings (core/entrySender.ts).
 *
 * Nothing leaves this list without the person: a fix takes an entry out once the Transactions
 * form has saved it (with the same key), and a drop asks first.
 *
 * A fix is made in the profile the entry was made in: the form files under the profile on screen,
 * so it switches to that one first, as the profile menu would. When that profile can't take it
 * any more (deleted, no longer shared, View only, Totals only), saving it in the one on screen is
 * the person's choice, asked for, and its category and account are picked again there.
 */
import { For, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatCurrency, toast } from '../core/api'
import { getCurrentProfile, getProfiles } from '../core/appStore'
import { showConfirm } from '../core/confirmStore'
import { connection } from '../core/connectivity'
import { closeWaitingEntries, refusedCount, waitingEntries } from '../core/entryQueue'
import { dropWaitingEntry } from '../core/entryQueueWrites'
import { isReadOnly, PROFILE_SELECT_EVENT } from '../core/profileAccess'
import { leaveTransactionDraft } from '../core/transactionDraft'
import { writeAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './WaitingEntriesDialog.module.css'
import type { WaitingEntry } from '../core/entryQueue'

export const DROP_TITLE = 'Drop this entry?'
export const DROP_MESSAGE = 'It never reached your account, so dropping it deletes it for good.'

/** What the line under an entry says. */
export function entryStatus(entry: WaitingEntry, online: boolean): string {
  if (entry.refused !== undefined) {
    return entry.profileBlocked
      ? `Can't save it there: ${entry.refused}`
      : `Not saved: ${entry.refused}`
  }
  return online ? 'Waiting to be sent' : 'Waiting for a connection'
}

/** The profile an entry was made in, by name. */
export function entryProfileName(entry: WaitingEntry): string {
  return getProfiles().find((p) => p.id === entry.profileId)?.name ?? 'A profile you no longer have'
}

/**
 * Open the Transactions form with the entry, in the profile it was made in, or in the one on
 * screen once the person says so. The form takes it out of the list once saved.
 */
async function fix(entry: WaitingEntry): Promise<void> {
  const made = getProfiles().find((p) => p.id === entry.profileId)
  const here = getCurrentProfile()
  if (made !== undefined && !isReadOnly(made) && entry.profileBlocked !== true) {
    if (here?.id !== made.id) {
      window.dispatchEvent(
        new CustomEvent(PROFILE_SELECT_EVENT, { detail: { profileId: made.id } })
      )
    }
  } else {
    if (here === null || isReadOnly(here)) {
      toast('Open a profile you can add entries to, then fix this one there.', 'warning')
      return
    }
    const sure = await showConfirm(
      [
        `${made?.name ?? 'The profile it was made in'} can't take this entry any more.`,
        `Save it in ${here.name} instead? You pick its category and account there.`,
      ],
      {
        title: 'Save it in another profile?',
        confirmText: `Fix it in ${here.name}`,
        cancelText: 'Keep it waiting',
      }
    )
    if (!sure) return
  }
  // The draft names the profile its ids belong to: in another profile, the form offers its own.
  leaveTransactionDraft({
    type: entry.body.type === 'income' ? 'income' : 'expense',
    // To the cent: an entry an older version queued with 123.456, which the server refuses, would
    // otherwise open as a text the form reads as 123456.
    amount:
      typeof entry.body.amount === 'number'
        ? writeAmount(entry.body.amount)
        : String(entry.body.amount),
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
  if (sure) dropWaitingEntry(entry.key)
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
                      {entryProfileName(entry)} · {formatDate(entry.body.date)} ·{' '}
                      {entryStatus(entry, online())}
                    </p>
                    <div class={styles.actions}>
                      <Show when={entry.refused !== undefined}>
                        <button
                          type="button"
                          class={styles.fix}
                          data-test-id="waiting-entry-fix"
                          onClick={() => {
                            void fix(entry)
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
