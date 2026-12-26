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
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { pressBeside } from '../utils/pressBeside'
import { WAITING } from './waitingEntries.messages'
import styles from './WaitingEntriesDialog.module.css'
import { entryStatus } from './waitingEntryStatus'
import type { WaitingEntry } from '../core/entryQueue'

// What the line under an entry says: its own module, as the Transactions list's waiting rows say
// it too (features/transactionsRedesign/QueuedRows.tsx) and this dialog stays a chunk of its own.
export { entryStatus } from './waitingEntryStatus'

/** The profile an entry was made in, by name. */
export function entryProfileName(entry: WaitingEntry): string {
  return getProfiles().find((p) => p.id === entry.profileId)?.name ?? WAITING.profileGone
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
      toast(WAITING.openAnother, 'warning')
      return
    }
    const sure = await showConfirm(
      [
        made ? WAITING.cannotTake({ profile: made.name }) : WAITING.cannotTakeUnknown,
        WAITING.saveHere({ here: here.name }),
      ],
      {
        title: WAITING.saveElsewhere,
        confirmText: WAITING.fixIn({ here: here.name }),
        cancelText: WAITING.keepWaiting,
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
  const sure = await showConfirm(WAITING.dropQuestion, {
    title: WAITING.dropTitle,
    confirmText: WAITING.dropIt,
    cancelText: WAITING.keepIt,
    danger: true,
  })
  if (sure) dropWaitingEntry(entry.key)
}

export default function WaitingEntriesDialog() {
  useSheetViewport(() => true)
  const online = () => connection() === 'online'
  return (
    <div
      class={styles.overlay}
      {...pressBeside(() => {
        closeWaitingEntries()
      })}
    >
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
          <h2 id="waiting-entries-title">{WAITING.title}</h2>
          <button
            type="button"
            class={styles.closeBtn}
            onClick={closeWaitingEntries}
            aria-label={WORDS.close}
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
            fallback={<p class={styles.lead}>{WAITING.none}</p>}
          >
            <p class={styles.lead}>{refusedCount() > 0 ? WAITING.leadRefused : WAITING.lead}</p>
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
                          {WAITING.fix}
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
                        {WAITING.drop}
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
