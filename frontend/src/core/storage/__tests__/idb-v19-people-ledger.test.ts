/**
 * IndexedDB version 19 (mirrors worker migration 0050_people_ledger.sql):
 * - adds the `people` store with `by_profile` and unique `by_name_key` indexes;
 * - migrates ONLY cross-profile borrowed/reimbursement transfer legs into a dedicated
 *   `holds_loans: true, exclude_from_totals: true` category per (profile_id, type),
 *   picking a non-clashing name and leaving ordinary Reimbursements / Borrowed categories
 *   and their regular rows completely untouched.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateBackupForLocalRestore } from '../backup'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

async function v18WithHouseholdReimbursement(): Promise<void> {
  await deleteDB(DB_NAME)
  const v18 = await openDB(DB_NAME, 18, {
    upgrade(upgrading) {
      createV12Schema(upgrading)
      upgrading
        .createObjectStore('retirement_goals', { keyPath: 'id', autoIncrement: true })
        .createIndex('by_profile', 'profile_id')
      const sources = upgrading.createObjectStore('transaction_sources', {
        keyPath: 'id',
        autoIncrement: true,
      })
      sources.createIndex('by_profile', 'profile_id')
      sources.createIndex('by_transaction', 'transaction_id')
      const reviews = upgrading.createObjectStore('transfer_reviews', {
        keyPath: 'id',
        autoIncrement: true,
      })
      reviews.createIndex('by_profile', 'profile_id')
      reviews.createIndex('by_pair', ['profile_id', 'pair_key'], { unique: true })
      reviews.createIndex('by_first', 'first_transaction_id')
      reviews.createIndex('by_second', 'second_transaction_id')
      const anchors = upgrading.createObjectStore('account_anchors', {
        keyPath: 'id',
        autoIncrement: true,
      })
      anchors.createIndex('by_profile', 'profile_id')
      anchors.createIndex('by_account', 'account_id')
      anchors.createIndex('by_account_day', ['account_id', 'as_of_date'], { unique: true })
      const choices = upgrading.createObjectStore('import_choices', {
        keyPath: 'id',
        autoIncrement: true,
      })
      choices.createIndex('by_profile', 'profile_id')
      choices.createIndex('by_sheet', ['profile_id', 'sheet_id', 'tab'], { unique: true })
    },
  })
  await v18.put('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01' })
  await v18.put('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01' })
  // Profile 1 has its own Reimbursements (income, NOT excluded) and Borrowed (expense, NOT excluded)
  await v18.put('categories', {
    id: 10,
    profile_id: 1,
    name: 'Reimbursements',
    type: 'income',
    color: '#10b981',
    icon: 'refresh-cw',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    created_at: '2026-01-01',
  })
  await v18.put('categories', {
    id: 11,
    profile_id: 1,
    name: 'Borrowed',
    type: 'expense',
    color: '#f59e0b',
    icon: 'arrow-left-right',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    created_at: '2026-01-01',
  })
  // Ordinary row in Reimbursements (must stay in id 10, untouched!)
  await v18.put('transactions', {
    id: 100,
    profile_id: 1,
    description: 'Work travel refund',
    amount: 45,
    type: 'income',
    category_id: 10,
    date: '2026-04-02',
    currency: 'EUR',
  })
  // Cross-profile reimbursement leg sitting in id 10 BEFORE migration (must move to new holds_loans category!)
  await v18.put('transactions', {
    id: 101,
    profile_id: 1,
    description: 'Partner paid back rent',
    amount: 200,
    type: 'income',
    category_id: 10,
    date: '2026-04-05',
    currency: 'EUR',
    transfer_group_id: 'grp-reimb-1',
    transfer_role: 'reimbursement',
  })
  // Cross-profile borrowed outflow leg sitting in id 11 BEFORE migration (must move to new holds_loans category!)
  await v18.put('transactions', {
    id: 102,
    profile_id: 1,
    description: 'Rent float to partner',
    amount: 500,
    type: 'expense',
    category_id: 11,
    date: '2026-04-01',
    currency: 'EUR',
    transfer_group_id: 'grp-borrow-1',
    transfer_role: 'borrowed',
  })
  // Standard cross-profile transfer (must NOT move)
  await v18.put('transactions', {
    id: 103,
    profile_id: 1,
    description: 'Joint funding',
    amount: 150,
    type: 'expense',
    category_id: null,
    date: '2026-04-03',
    currency: 'EUR',
    transfer_group_id: 'grp-std-1',
    transfer_role: 'standard',
  })
  v18.close()
}

describe('the v19 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it('creates people store with unique (profile_id, name_key) and migrates only cross-profile loan legs', async () => {
    await v18WithHouseholdReimbursement()
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)

    const store = upgraded.transaction('people').objectStore('people')
    expect(store.keyPath).toBe('id')
    expect(store.autoIncrement).toBe(true)
    expect(
      Array.from(store.indexNames)
        .sort()
        .map((name) => {
          const idx = store.index(name)
          return [name, idx.keyPath, idx.unique]
        })
    ).toEqual([
      ['by_name_key', ['profile_id', 'name_key'], true],
      ['by_profile', 'profile_id', false],
    ])

    // Uniqueness enforced per profile, case-insensitively via name_key.
    await upgraded.add('people', { profile_id: 1, name: 'Ana', name_key: 'ana', note: '' })
    await upgraded.add('people', { profile_id: 2, name: 'Ana', name_key: 'ana', note: '' })
    await expect(
      upgraded.add('people', { profile_id: 1, name: 'ANA', name_key: 'ana', note: '' })
    ).rejects.toThrow()

    // Ordinary Reimbursements and Borrowed categories kept exclude_from_totals: false and no holds_loans.
    const oldReimb = await upgraded.get('categories', 10)
    const oldBorrowed = await upgraded.get('categories', 11)
    expect(oldReimb.exclude_from_totals).toBe(false)
    expect(Boolean(oldReimb.holds_loans)).toBe(false)
    expect(oldBorrowed.exclude_from_totals).toBe(false)
    expect(Boolean(oldBorrowed.holds_loans)).toBe(false)

    // Ordinary work travel refund stayed in Reimbursements (10); standard transfer stayed null.
    const ordinary = await upgraded.get('transactions', 100)
    expect(ordinary.category_id).toBe(10)
    const standard = await upgraded.get('transactions', 103)
    expect(standard.category_id).toBeNull()

    // Cross-profile borrowed/reimbursement legs moved to new holds_loans categories with non-clashing names.
    const allCats = (await upgraded.getAllFromIndex('categories', 'by_profile', 1)) as Array<
      Record<string, unknown>
    >
    const loanCats = allCats.filter((c) => Boolean(c.holds_loans))
    expect(loanCats).toHaveLength(2)
    for (const c of loanCats) {
      expect(c.exclude_from_totals).toBe(true)
      expect(String(c.name).toLowerCase()).not.toBe('borrowed')
      expect(String(c.name).toLowerCase()).not.toBe('reimbursements')
    }
    const loanExpenseCat = loanCats.find((c) => c.type === 'expense')!
    const loanIncomeCat = loanCats.find((c) => c.type === 'income')!
    expect(loanExpenseCat.name).not.toBe(loanIncomeCat.name)

    const movedReimb = await upgraded.get('transactions', 101)
    const movedBorrow = await upgraded.get('transactions', 102)
    expect(movedReimb.category_id).toBe(loanIncomeCat.id)
    expect(movedBorrow.category_id).toBe(loanExpenseCat.id)
  })

  it('validates and sanitizes people/loans on local backup restore (C3) and clears linked_profile_id on profile delete (M2)', async () => {
    const upgraded = await openWithTodaysCode()
    const { IndexedDBAdapter } = await import('../idb.js')
    const adapter = new IndexedDBAdapter()

    const makeBackup = () => ({
      version: '3.0.0',
      export_date: '2026-05-10T00:00:00.000Z',
      storage_mode: 'serverless' as const,
      profiles: [
        { id: 1, name: 'Main' },
        { id: 2, name: 'Partner' },
      ],
      categories: [
        {
          id: 10,
          profile_id: 1,
          name: 'Loans',
          type: 'expense',
          color: '#f59e0b',
          icon: 'arrow-left-right',
          holds_loans: true,
          exclude_from_totals: false,
        },
      ],
      people: [
        { id: 100, profile_id: 1, name: 'Ana', note: '', linked_profile_id: 2 },
        { id: 101, profile_id: 1, name: 'Ben', note: '', linked_profile_id: 2 },
        { id: 102, profile_id: 1, name: 'Self', note: '', linked_profile_id: 1 },
        { id: 200, profile_id: 2, name: 'PartnerFriend', note: '', linked_profile_id: null },
      ],
      accounts: [
        {
          id: 20,
          profile_id: 1,
          name: 'Checking',
          type: 'giro',
          currency: 'EUR',
          balance: 500,
          starting_balance: 500,
        },
      ],
      transactions: [
        {
          id: 30,
          profile_id: 1,
          account_id: 20,
          category_id: 10,
          type: 'expense',
          amount: 50,
          amount_local: 50,
          currency: 'EUR',
          date: '2026-05-01',
          description: 'Loan to Ana',
          person_id: '100',
          loan_role: '',
        },
      ],
      budgets: [],
      goals: [],
      loans: [],
      settings: {},
    })

    // Cross-profile person_id is rejected.
    const cross = makeBackup()
    cross.transactions[0]!.person_id = '200'
    expect(() => {
      validateBackupForLocalRestore(cross)
    }).toThrow(/another profile/i)

    // Invalid loan_role is rejected.
    const badRole = makeBackup()
    badRole.transactions[0]!.loan_role = 'gifted'
    expect(() => {
      validateBackupForLocalRestore(badRole)
    }).toThrow(/loan_role/i)

    // Valid backup restores cleanly: string person_id remaps, blank loan_role -> null,
    // self/duplicate linked_profile_id cleared, holds_loans keeps exclude_from_totals = true.
    const valid = makeBackup()
    validateBackupForLocalRestore(valid)
    await adapter.importData(valid as unknown as Parameters<typeof adapter.importData>[0])

    const profiles = (await upgraded.getAll('profiles')) as Array<{ id: number; name: string }>
    const mainPid = profiles.find((p) => p.name === 'Main')!.id
    const partnerPid = profiles.find((p) => p.name === 'Partner')!.id

    const cats = (await upgraded.getAllFromIndex('categories', 'by_profile', mainPid)) as Array<
      Record<string, unknown>
    >
    expect(cats).toHaveLength(1)
    expect(cats[0]!.holds_loans).toBe(true)
    expect(cats[0]!.exclude_from_totals).toBe(true)

    const people = (await upgraded.getAllFromIndex('people', 'by_profile', mainPid)) as Array<
      Record<string, unknown>
    >
    const ana = people.find((p) => p.name === 'Ana')!
    const ben = people.find((p) => p.name === 'Ben')!
    const self = people.find((p) => p.name === 'Self')!
    expect(ana.linked_profile_id).toBe(partnerPid)
    expect(ben.linked_profile_id).toBeNull()
    expect(self.linked_profile_id).toBeNull()

    const txs = (await upgraded.getAllFromIndex('transactions', 'by_profile', mainPid)) as Array<
      Record<string, unknown>
    >
    expect(txs).toHaveLength(1)
    expect(txs[0]!.person_id).toBe(ana.id)
    expect(txs[0]!.loan_role).toBeNull()

    // M2: deleting Partner profile clears Ana's linked_profile_id to null (matching D1 ON DELETE SET NULL).
    await adapter.clearProfileData([partnerPid], { deleteProfiles: true })
    const anaAfterDelete = (await upgraded.get('people', ana.id as number)) as Record<
      string,
      unknown
    >
    expect(anaAfterDelete.linked_profile_id).toBeNull()
  })

  it('computeLocalPeopleLoansNetWorth scans cross-profile loan legs when preloaded.txns is omitted (M6)', async () => {
    const upgraded = await openWithTodaysCode()
    const { computeLocalPeopleLoansNetWorth } = await import('../handlers/people')

    await upgraded.put('profiles', { id: 1, name: 'Main' })
    await upgraded.put('profiles', { id: 2, name: 'Partner' })
    // Deliberately seed cross-profile borrowed transfer legs WITHOUT any holds_loans category.
    await upgraded.put('transactions', {
      id: 501,
      profile_id: 1,
      account_id: 1,
      category_id: null,
      type: 'expense',
      amount: 75,
      amount_local: 75,
      currency: 'EUR',
      date: '2026-05-05',
      description: 'Lent to Partner',
      transfer_group_id: 'grp-m6',
      transfer_role: 'borrowed',
    })
    await upgraded.put('transactions', {
      id: 502,
      profile_id: 2,
      account_id: 2,
      category_id: null,
      type: 'income',
      amount: 75,
      amount_local: 75,
      currency: 'EUR',
      date: '2026-05-05',
      description: 'Borrowed from Main',
      transfer_group_id: 'grp-m6',
      transfer_role: 'borrowed',
    })

    const result = await computeLocalPeopleLoansNetWorth([1])
    expect(result).toBeDefined()
    expect(result?.owedToYou).toBe(75)
    expect(result?.youOwe).toBe(0)
    expect(result?.net).toBe(75)
  })
})
