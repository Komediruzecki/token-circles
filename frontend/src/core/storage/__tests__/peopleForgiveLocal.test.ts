/**
 * Local-first, one profile and no loan category: a forgive row still counts in Who owes whom.
 * The summary skips reading transactions for a profile with no loan category, and the Dashboard's
 * net-worth line returns early for one; a forgive row sits in an ordinary category and must be read
 * by both. The contract scenarios always run with a second profile, which takes another path, so
 * this single-profile path is checked here. Invented names and amounts.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { computeLocalPeopleLoansNetWorth } from '../handlers/people'
import { getDB, PEOPLE_STORE } from '../idb.js'
import { peopleDelete, peopleList } from '../localHandlers.js'

describe('local people ledger: a forgive row in a profile with no loan category', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    for (const store of ['profiles', 'transactions', 'categories', PEOPLE_STORE] as const) {
      await db.clear(store)
    }
    await db.add('profiles', { id: 1, name: 'Mine', created_at: '2026-01-01' })
    await db.add('categories', {
      id: 30,
      profile_id: 1,
      name: 'Gifts',
      type: 'expense',
      color: '#aa5500',
      holds_loans: false,
    })
    await db.add(PEOPLE_STORE, {
      id: 7,
      profile_id: 1,
      name: 'Ana',
      name_key: 'ana',
      note: '',
      linked_profile_id: null,
    } as never)
    // Ana's loan category was switched off, which took her name off the loan rows: only the row
    // that forgave the rest of her loan still names her.
    await db.add('transactions', {
      id: 104,
      profile_id: 1,
      type: 'expense',
      description: "Forgave the rest of Ana's loan",
      amount: 40,
      amount_local: 40,
      currency: 'EUR',
      date: '2026-05-20',
      category_id: 30,
      account_id: null,
      person_id: null,
      loan_role: null,
      forgives_person_id: 7,
    } as never)
  })

  it('counts it in the summary', async () => {
    const res = await peopleList()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.people).toEqual([
      expect.objectContaining({
        id: 7,
        is_open: true,
        row_count: 1,
        balances: [{ currency: 'EUR', open: -40, open_local: -40 }],
      }),
    ])
    expect(body.unnamed.count).toBe(0)
  })

  it('counts it in the net-worth line from the rows the Dashboard has already read', async () => {
    const db = await getDB()
    const loans = await computeLocalPeopleLoansNetWorth([1], {
      txns: await db.getAll('transactions'),
      cats: await db.getAll('categories'),
    })
    expect(loans).toMatchObject({ owedToYou: 0, youOwe: 40 })
  })

  it('keeps the person from being deleted', async () => {
    const res = await peopleDelete({ p1: '7' })
    expect(res.status).toBe(409)
  })
})
