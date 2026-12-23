import { describe, expect, it } from 'vitest'
import { buildJarSources } from '../data/jarSources'
import { keptByYear } from '../data/keptByYear'
import type { Category, TransactionEssential } from '../../../types/models'
import type { ProfileSnapshot } from '../../whereItWent/data/readProfile'
import type { MoneySnapshot } from '../data/readMoney'

function mkTx(
  partial: Partial<TransactionEssential> & {
    date: string
    type: TransactionEssential['type']
    amount: number
  }
): TransactionEssential {
  return {
    id: Math.floor(Math.random() * 100000),
    profile_id: 1,
    amount_local: null,
    currency: 'EUR',
    category_id: null,
    account_id: null,
    transfer_account_id: null,
    reconciled: false,
    description: null,
    beneficiary: null,
    payor: null,
    notes: null,
    ...partial,
  }
}

describe('In the Jar real Token Circles data readers', () => {
  const now = new Date('2026-06-15T12:00:00Z')

  it('deducts deficit years from newest layers beneath them and resets start year when wiped out', () => {
    const entries: TransactionEssential[] = [
      mkTx({ date: '2021-05-01', type: 'income', amount: 5000 }),
      mkTx({ date: '2021-05-10', type: 'expense', amount: 2000 }), // +3,000
      mkTx({ date: '2022-05-01', type: 'income', amount: 2000 }),
      mkTx({ date: '2022-05-10', type: 'expense', amount: 3000 }), // -1,000
      mkTx({ date: '2023-05-01', type: 'income', amount: 4000 }),
      mkTx({ date: '2023-05-10', type: 'expense', amount: 2000 }), // +2,000
    ]
    const res = keptByYear(entries, [], 'EUR', now)
    expect(res.layers.map((l) => [l.label, l.cents])).toEqual([
      ['2021', 200000],
      ['2023', 200000],
    ])
    expect(res.deficitNote).toContain('2022 spent')

    // Deficit wiping out prior year completely
    const wipeEntries: TransactionEssential[] = [
      mkTx({ date: '2021-04-01', type: 'income', amount: 1000 }), // +1,000
      mkTx({ date: '2022-04-01', type: 'expense', amount: 3000 }), // -3,000 -> wipes 2021
      mkTx({ date: '2023-04-01', type: 'income', amount: 500 }), // +500
    ]
    const wiped = keptByYear(wipeEntries, [], 'EUR', now)
    expect(wiped.layers.map((l) => [l.label, l.cents])).toEqual([['2023', 50000]])
    expect(wiped.sinceYear).toBe(2023)
  })

  it('excludes transfers, excluded categories, and the current open month', () => {
    const cats: Category[] = [
      {
        id: 10,
        name: 'Loans',
        color: '#888',
        icon: 'bank',
        type: 'expense',
        parent_id: null,
        tax_deductible: false,
        exclude_from_totals: true,
        created_at: '2025-01-01',
        profile_id: 1,
      },
    ]
    const entries: TransactionEssential[] = [
      mkTx({ date: '2025-03-01', type: 'income', amount: 3000 }),
      mkTx({ date: '2025-03-05', type: 'transfer', amount: 1500 }),
      mkTx({ date: '2025-03-10', type: 'expense', amount: 800, category_id: 10 }),
      mkTx({ date: '2026-06-05', type: 'income', amount: 9000 }), // open month ignored!
    ]
    const res = keptByYear(entries, cats, 'EUR', now)
    expect(res.layers.map((l) => [l.label, l.cents])).toEqual([['2025', 300000]])
  })

  it('computes Cash & savings at today (rewinding future entries, ignoring overdrafts/cards) and Invested as max(accounts, holdings)', () => {
    const entriesSnap: ProfileSnapshot = {
      profileId: 1,
      currency: 'EUR',
      categories: [],
      entries: [
        // 3 finished tracked months (>= 3 transactions each) -> 1,500/month average
        mkTx({ date: '2026-03-05', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-03-10', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-03-20', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-04-05', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-04-10', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-04-20', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-05-05', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-05-10', type: 'expense', amount: 500, account_id: 1 }),
        mkTx({ date: '2026-05-20', type: 'expense', amount: 500, account_id: 1 }),
        // Future entry after 2026-06-15 that already shifted stored balance of account 1 by +500
        mkTx({ date: '2026-06-25', type: 'income', amount: 500, account_id: 1 }),
      ],
    }

    const moneySnap: MoneySnapshot = {
      profileId: 1,
      accounts: [
        {
          id: 1,
          name: 'Main Savings',
          type: 'savings',
          currency: 'EUR',
          balance: 5500,
          profile_id: 1,
        },
        {
          id: 2,
          name: 'Overdraft Giro',
          type: 'giro',
          currency: 'EUR',
          balance: -400,
          profile_id: 1,
        },
        {
          id: 3,
          name: 'Credit Card',
          type: 'credit',
          currency: 'EUR',
          balance: -900,
          profile_id: 1,
        },
        { id: 4, name: 'Brokerage', type: 'ib', currency: 'EUR', balance: 8000, profile_id: 1 },
      ],
      goals: [
        {
          id: 99,
          name: 'House deposit',
          target_amount: 10000,
          current_amount: 4200,
          deadline: null,
          created_at: '2025-01-01',
          profile_id: 1,
        },
      ],
      holdingsTotal: 11500, // larger than 8,000 ib account -> Invested must pick 11,500 (never 19,500)
    }

    const sources = buildJarSources(entriesSnap, moneySnap, now)
    expect(sources.cash.layers).toEqual([{ id: 'cash-savings', label: 'Savings', cents: 500000 }])
    expect(sources.invested.layers).toEqual([{ id: 'invested', label: 'Invested', cents: 1150000 }])
    expect(sources.allSaved.layers).toEqual([
      { id: 'all-cash', label: 'Cash & savings', cents: 500000 },
      { id: 'all-invested', label: 'Invested', cents: 1150000 },
    ])
    expect(sources.goals).toHaveLength(1)
    expect(sources.goals[0]!.currentCents).toBe(420000)
    expect(sources.spendingPerMonthCents).toBe(150000)
  })
})
