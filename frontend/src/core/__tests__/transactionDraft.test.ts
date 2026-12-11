import { createEffect, createRoot } from 'solid-js'
import { afterEach, describe, expect, it } from 'vitest'
import {
  leaveTransactionDraft,
  takeTransactionDraft,
  transactionDraftWaiting,
} from '../transactionDraft'
import type { TransactionDraft } from '../transactionDraft'

const DRAFT: TransactionDraft = {
  type: 'expense',
  amount: '42.5',
  categoryId: 11,
  accountId: 2,
  date: '2026-10-03',
  note: 'Weekly groceries',
  profileId: 1,
}

afterEach(() => {
  takeTransactionDraft()
})

describe('the draft the quick entry leaves for the full form', () => {
  it('is there until it is taken, and is taken once', () => {
    expect(transactionDraftWaiting()).toBe(false)
    leaveTransactionDraft(DRAFT)
    expect(transactionDraftWaiting()).toBe(true)
    expect(takeTransactionDraft()).toEqual(DRAFT)
    expect(transactionDraftWaiting()).toBe(false)
    expect(takeTransactionDraft()).toBeNull()
  })

  it('gives way to a newer one that comes before it is taken', () => {
    leaveTransactionDraft(DRAFT)
    leaveTransactionDraft({ ...DRAFT, amount: '7' })
    expect(takeTransactionDraft()).toMatchObject({ amount: '7' })
    expect(takeTransactionDraft()).toBeNull()
  })

  it('tells a watcher when one arrives and when it has gone', () => {
    const seen: boolean[] = []
    const dispose = createRoot((done) => {
      createEffect(() => {
        seen.push(transactionDraftWaiting())
      })
      return done
    })
    leaveTransactionDraft(DRAFT)
    takeTransactionDraft()
    dispose()
    expect(seen).toEqual([false, true, false])
  })
})
