/**
 * Which rows of a pair kept apart or dismissed wait again for the move that funded them
 * (shared/transferReviews.ts heldRowsOfDecidedPair): the ones filed under Sub-account moves as
 * income or spending. Both runtimes' decisions use it; the contract scenarios in
 * shared/contract/scenarios/importReadings.ts run it end to end. Every name and amount is invented.
 */
import { describe, expect, it } from 'vitest'
import { heldRowsOfDecidedPair } from '../../../../shared/transferReviews'
import type { ReviewTransaction, TransferReviewRow } from '../../../../shared/transferReviews'

const HELD = 7
const GROCERIES = 8
const names = new Map([
  [HELD, 'Sub-account moves'],
  [GROCERIES, 'Groceries'],
])
const categoryName = (id: number | null) => (id === null ? '' : (names.get(id) ?? ''))

function row(id: number, fields: Partial<ReviewTransaction>): ReviewTransaction {
  return {
    id,
    date: '2026-10-14',
    description: 'Move to Rainy day',
    amount: -80,
    currency: 'EUR',
    type: 'expense',
    account_id: 1,
    transfer_account_id: null,
    category_id: HELD,
    notes: null,
    ...fields,
  }
}

function review(fields: Partial<TransferReviewRow>): TransferReviewRow {
  return {
    id: 1,
    profile_id: 1,
    kind: 'pair',
    status: 'open',
    first_transaction_id: 11,
    first_source_id: 21,
    second_transaction_id: 12,
    second_source_id: 22,
    pair_key: 'pair:21:22',
    proposed_from_account_id: 1,
    proposed_to_account_id: 2,
    proposed_amount: 80,
    proposed_currency: 'EUR',
    proposed_date: '2026-10-14',
    proposed_transfer_date: '2026-10-18',
    proposed_description: 'Move to Rainy day',
    reason: '',
    detail: null,
    created_at: '2026-10-20 09:00:00',
    decided_at: null,
    ...fields,
  } as TransferReviewRow
}

describe('heldRowsOfDecidedPair', () => {
  it('gives back the held row of a pair, with its own source', () => {
    const rows = new Map([
      [11, row(11, {})],
      [12, row(12, { type: 'income', amount: 80, account_id: 2, category_id: null })],
    ])
    expect(heldRowsOfDecidedPair(review({}), rows, categoryName)).toEqual([
      {
        transactionId: 11,
        sourceId: 21,
        type: 'expense',
        accountId: 1,
        amount: 80,
        currency: 'EUR',
        date: '2026-10-14',
        description: 'Move to Rainy day',
      },
    ])
  })

  it('gives back no row filed under another category, and no transfer', () => {
    const rows = new Map([
      [11, row(11, { category_id: GROCERIES })],
      [12, row(12, { type: 'transfer', category_id: HELD })],
    ])
    expect(heldRowsOfDecidedPair(review({}), rows, categoryName)).toEqual([])
  })

  it('gives nothing back for a waiting item: deciding it is the answer about its row', () => {
    const rows = new Map([[11, row(11, {})]])
    const waiting = review({
      kind: 'waiting',
      second_transaction_id: null,
      second_source_id: null,
      pair_key: 'waiting:21',
    })
    expect(heldRowsOfDecidedPair(waiting, rows, categoryName)).toEqual([])
  })
})
