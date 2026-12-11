import { describe, expect, it } from 'vitest'
import {
  computeInterProfileBalances,
  excludeInternalTransferPairs,
  internalTransferGroupIds,
  validateCrossProfileTransferInput,
} from '../../../../shared/crossProfileTransfer'
import type { CrossProfileLeg } from '../../../../shared/crossProfileTransfer'

describe('shared/crossProfileTransfer', () => {
  it('validates cross-profile transfer inputs strictly', () => {
    expect(
      validateCrossProfileTransferInput(
        {
          from_profile_id: 1,
          from_account_id: 10,
          to_profile_id: 1,
          to_account_id: 11,
          amount: 100,
          date: '2026-03-10',
        },
        '2026-03-10'
      )
    ).toEqual({
      ok: false,
      error: 'Cross-profile transfers must move between two different profiles',
    })

    expect(
      validateCrossProfileTransferInput(
        {
          from_profile_id: 1,
          from_account_id: 10,
          to_profile_id: 2,
          to_account_id: 20,
          amount: -5,
          date: '2026-03-10',
        },
        '2026-03-10'
      )
    ).toEqual({
      ok: false,
      error: 'Amount must be a positive number',
    })

    const valid = validateCrossProfileTransferInput(
      {
        from_profile_id: 1,
        from_account_id: 10,
        to_profile_id: 2,
        to_account_id: 20,
        amount: 250.5,
        role: 'borrowed',
        description: 'Holiday deposit',
      },
      '2026-03-10'
    )
    expect(valid).toEqual({
      ok: true,
      value: {
        fromProfileId: 1,
        fromAccountId: 10,
        toProfileId: 2,
        toAccountId: 20,
        amount: 250.5,
        date: '2026-03-10',
        description: 'Holiday deposit',
        role: 'borrowed',
        currency: undefined,
        notes: '',
      },
    })
  })

  it('nets internal transfer pairs only when both legs are inside selectedProfileIds', () => {
    const rows = [
      { id: 1, profile_id: 1, transfer_group_id: 'g1', amount: 500 },
      { id: 2, profile_id: 2, transfer_group_id: 'g1', amount: 500 },
      { id: 3, profile_id: 1, transfer_group_id: 'g2', amount: 200 },
      { id: 4, profile_id: 3, transfer_group_id: 'g2', amount: 200 },
      { id: 5, profile_id: 1, transfer_group_id: null, amount: 75 },
    ]

    // Single profile: nothing netted.
    expect(internalTransferGroupIds(rows, [1]).size).toBe(0)
    expect(excludeInternalTransferPairs(rows, [1]).length).toBe(5)

    // Combined [1, 2]: g1 is internal and excluded, g2 only has one leg inside [1, 2] so it remains!
    expect([...internalTransferGroupIds(rows, [1, 2])]).toEqual(['g1'])
    expect(excludeInternalTransferPairs(rows, [1, 2]).map((r) => r.id)).toEqual([3, 4, 5])
  })

  it('computes Who owes whom across borrowed, reimbursement, settlement, and standard transfers', () => {
    const names = new Map([
      [1, 'Personal A'],
      [2, 'Joint'],
      [3, 'Personal B'],
    ])
    const legs: CrossProfileLeg[] = [
      // A lends 500 to Joint
      {
        id: 1,
        profile_id: 1,
        account_id: 10,
        type: 'expense',
        amount: 500,
        date: '2026-03-01',
        description: 'Rent float',
        transfer_group_id: 'g1',
        transfer_role: 'borrowed',
      },
      {
        id: 2,
        profile_id: 2,
        account_id: 20,
        type: 'income',
        amount: 500,
        date: '2026-03-01',
        description: 'Rent float',
        transfer_group_id: 'g1',
        transfer_role: 'borrowed',
      },
      // Joint reimburses 200 back to A
      {
        id: 3,
        profile_id: 2,
        account_id: 20,
        type: 'expense',
        amount: 200,
        date: '2026-03-10',
        description: 'Repay rent',
        transfer_group_id: 'g2',
        transfer_role: 'reimbursement',
      },
      {
        id: 4,
        profile_id: 1,
        account_id: 10,
        type: 'income',
        amount: 200,
        date: '2026-03-10',
        description: 'Repay rent',
        transfer_group_id: 'g2',
        transfer_role: 'reimbursement',
      },
      // Standard transfer 100 A -> B (does NOT create IOU)
      {
        id: 5,
        profile_id: 1,
        account_id: 10,
        type: 'expense',
        amount: 100,
        date: '2026-03-12',
        description: 'Neutral move',
        transfer_group_id: 'g3',
        transfer_role: 'standard',
      },
      {
        id: 6,
        profile_id: 3,
        account_id: 30,
        type: 'income',
        amount: 100,
        date: '2026-03-12',
        description: 'Neutral move',
        transfer_group_id: 'g3',
        transfer_role: 'standard',
      },
    ]

    const { balances, groups } = computeInterProfileBalances(legs, names)
    expect(groups.length).toBe(3)
    expect(balances).toEqual([
      {
        debtorProfileId: 2,
        debtorProfileName: 'Joint',
        creditorProfileId: 1,
        creditorProfileName: 'Personal A',
        amount: 300,
      },
    ])
  })
})
