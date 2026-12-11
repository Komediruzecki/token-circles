/**
 * What the quick entry hands the full transaction form when the person wants more than it offers
 * ("Transfer or more fields", components/GuidedOrbit.tsx): the values entered so far. They wait
 * here for the Transactions page, which opens its form with them as a new entry
 * (features/transactionForm.ts, draftValues). One draft at a time, and taken once.
 */
import { createSignal, untrack } from 'solid-js'

export interface TransactionDraft {
  readonly type: 'expense' | 'income'
  /** As typed on the keypad: '' when nothing was. */
  readonly amount: string
  readonly categoryId: number | null
  /** The account the entry would have gone to. */
  readonly accountId: number | null
  /** yyyy-mm-dd. */
  readonly date: string
  /** The quick entry's note, which it saves as the description. */
  readonly note: string
  /** The profile whose categories and accounts the ids are: null when none was read yet. */
  readonly profileId: number | null
}

// Made with a pure call: a production build with the gate closed uses none of this file, and drops it.
const waiting = /* @__PURE__ */ createSignal<TransactionDraft | null>(null)

/** Leave a draft for the form. One that was never taken gives way to it. */
export function leaveTransactionDraft(draft: TransactionDraft): void {
  waiting[1](draft)
}

/** Whether a draft waits for the form. Reactive. */
export function transactionDraftWaiting(): boolean {
  return waiting[0]() !== null
}

/** The waiting draft, once: the next call answers null. */
export function takeTransactionDraft(): TransactionDraft | null {
  const draft = untrack(waiting[0])
  waiting[1](null)
  return draft
}
