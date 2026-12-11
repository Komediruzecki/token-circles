import { createEffect, createRoot } from 'solid-js'
import { afterEach, describe, expect, it } from 'vitest'
import { setCurrentProfile, setIsAuthenticated } from '../appStore'
import {
  leaveTransactionDraft,
  takeTransactionDraft,
  transactionDraftWaiting,
} from '../transactionDraft'
import type { Profile } from '../../types/models'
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

const profile = (id: number) => ({ id, name: `Profile ${id}`, created_at: '2026-01-01' }) as Profile

afterEach(() => {
  takeTransactionDraft()
  setIsAuthenticated(false)
  setCurrentProfile(null)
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

describe('a draft that is never taken does not outlive its owner', () => {
  it("goes at sign-out, so it never fills the next account's form", () => {
    setIsAuthenticated(true)
    setCurrentProfile(profile(1))
    leaveTransactionDraft(DRAFT)
    setIsAuthenticated(false)
    setCurrentProfile(null)
    expect(transactionDraftWaiting()).toBe(false)
    // Another account signs in on the same tab.
    setIsAuthenticated(true)
    setCurrentProfile(profile(7))
    expect(takeTransactionDraft()).toBeNull()
  })

  it('goes when the profile changes, signed in or local-first', () => {
    for (const signedIn of [true, false]) {
      setIsAuthenticated(signedIn)
      setCurrentProfile(profile(1))
      leaveTransactionDraft(DRAFT)
      setCurrentProfile(profile(2))
      expect(transactionDraftWaiting(), `signed in: ${signedIn}`).toBe(false)
      expect(takeTransactionDraft()).toBeNull()
    }
  })

  it('stays while the same profile is set again, as a reload of the list does', () => {
    setIsAuthenticated(true)
    setCurrentProfile(profile(1))
    leaveTransactionDraft(DRAFT)
    setCurrentProfile(profile(1))
    expect(takeTransactionDraft()).toEqual(DRAFT)
  })

  it('stops watching once taken: a later change touches the next draft only', () => {
    setIsAuthenticated(true)
    setCurrentProfile(profile(1))
    leaveTransactionDraft(DRAFT)
    expect(takeTransactionDraft()).toEqual(DRAFT)
    setCurrentProfile(profile(2))
    leaveTransactionDraft({ ...DRAFT, amount: '7' })
    setCurrentProfile(profile(2))
    expect(takeTransactionDraft()).toMatchObject({ amount: '7' })
  })
})
