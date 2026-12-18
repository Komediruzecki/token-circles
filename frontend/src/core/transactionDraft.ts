/**
 * What the quick entry hands the full transaction form when the person wants more than it offers
 * ("Transfer or more fields", components/GuidedOrbit.tsx): the values entered so far. They wait
 * here for the Transactions page, which opens its form with them as a new entry
 * (features/transactionForm.ts, draftValues). One draft at a time, and taken once.
 *
 * A draft belongs to whoever left it. If Transactions never opens to take it (its chunk refused
 * offline, say), it goes at sign-out and when the profile on screen changes, so it never fills
 * another account's or another profile's form later in the same tab.
 */
import { createEffect, createRoot, createSignal, untrack } from 'solid-js'
import { getCurrentProfile, getIsAuthenticated } from './appStore'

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
  /**
   * A waiting quick entry the Worker refused, opened to be fixed (WaitingEntriesDialog): the form
   * saves it with this key, and the entry leaves the list once saved (core/entryQueue.ts).
   */
  readonly clientKey?: string
}

const waiting = /* @__PURE__ */ createSignal<TransactionDraft | null>(null)

/** Stops the watch on the waiting draft's owner; set while one waits. */
let stopWatching: (() => void) | undefined

function drop(): void {
  stopWatching?.()
  stopWatching = undefined
  waiting[1](null)
}

/**
 * Leave a draft for the form. One that was never taken gives way to it. It waits for as long as
 * the person who left it is signed in (if they were) and the profile on screen is the one it was
 * left on. A profile set again, or none for a moment as a profile is replaced, changes nothing.
 */
export function leaveTransactionDraft(draft: TransactionDraft): void {
  stopWatching?.()
  waiting[1](draft)
  const signedIn = untrack(getIsAuthenticated)
  const profileId = untrack(getCurrentProfile)?.id ?? null
  stopWatching = createRoot((dispose) => {
    createEffect(() => {
      const signedOut = signedIn && !getIsAuthenticated()
      const now = getCurrentProfile()?.id ?? null
      if (signedOut || (now !== null && now !== profileId)) untrack(drop)
    })
    return dispose
  })
}

/** Whether a draft waits for the form. Reactive. */
export function transactionDraftWaiting(): boolean {
  return waiting[0]() !== null
}

/** The waiting draft, once: the next call answers null. */
export function takeTransactionDraft(): TransactionDraft | null {
  const draft = untrack(waiting[0])
  drop()
  return draft
}
