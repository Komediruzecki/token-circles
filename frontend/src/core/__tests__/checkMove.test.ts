/**
 * Moving a check with the rows it was missing (shared/balanceAnchors.ts planCheckMove): the rows
 * come in and every check on or after their day moves by them, so no difference changes. Invented
 * accounts, dates and amounts only.
 */
import { describe, expect, it } from 'vitest'
import {
  anchorPeriods,
  CHECK_NOT_YOURS,
  checkLedgers,
  computedBalance,
  movedAnchor,
  planCheckMove,
  rowEffects,
  sumChanges,
  sumMoves,
} from '../../../../shared/balanceAnchors'
import type { AnchorLike, LedgerRow, RowEffect } from '../../../../shared/balanceAnchors'

const EVERYDAY = 1
const JAR = 2

function anchor(
  id: number,
  account: number,
  day: string,
  balance: number,
  extra: Partial<AnchorLike> = {}
): AnchorLike {
  return { id, account_id: account, as_of_date: day, balance, source: 'you', ...extra }
}

function row(extra: Partial<LedgerRow>): LedgerRow {
  return {
    type: 'expense',
    amount: 10,
    account_id: EVERYDAY,
    transfer_account_id: null,
    date: '2026-10-07',
    ...extra,
  }
}

// An opening on 23 Aug, a check on 12 Oct that its rows matched, and a later one on 21 Oct.
const OPENING = anchor(1, EVERYDAY, '2026-08-23', 300, { source: 'migrated' })
const OCT12 = anchor(2, EVERYDAY, '2026-10-12', 240, {
  drift_at_save: 0,
  rows_at_save: 4,
  rows_from: '2026-08-23',
})
const OCT21 = anchor(3, EVERYDAY, '2026-10-21', 222, {
  drift_at_save: 0.5,
  accepted_at: '2026-10-21T10:00:00Z',
  rows_at_save: 2,
  rows_from: '2026-10-12',
})

const market = rowEffects(row({ amount: 12.4, date: '2026-10-07' }))
const bakery = rowEffects(row({ amount: 31.5, date: '2026-10-09' }))

describe('moving a check with the rows', () => {
  it('moves the one check by the rows, and counts them in its rows', () => {
    const plan = planCheckMove(checkLedgers([OPENING, OCT12]), [], [...market, ...bakery])
    expect(plan).toEqual({
      ok: true,
      moves: [
        {
          anchor_id: 2,
          account_id: EVERYDAY,
          as_of_date: '2026-10-12',
          from: 240,
          to: 196.1,
          change: -43.9,
          rows: 2,
        },
      ],
    })
  })

  it('moves every check on or after the day, and the later one keeps its rows', () => {
    const plan = planCheckMove(checkLedgers([OPENING, OCT12, OCT21]), [], market)
    expect(plan.ok && plan.moves).toEqual([
      expect.objectContaining({ anchor_id: 2, from: 240, to: 227.6, rows: 1 }),
      expect.objectContaining({ anchor_id: 3, from: 222, to: 209.6, rows: 0 }),
    ])
  })

  it('changes no difference, and the balance moves by the rows', () => {
    const anchors = [OPENING, OCT12, OCT21]
    const stored: RowEffect[] = rowEffects(row({ amount: 60, date: '2026-09-11' }))
    const added = [...market, ...bakery]
    const plan = planCheckMove(checkLedgers(anchors), [], added)
    if (!plan.ok) throw new Error('refused')
    const after = anchors.map((a) => {
      const move = plan.moves.find((m) => m.anchor_id === a.id)
      return move ? movedAnchor(a, move, '2026-10-22') : a
    })
    const driftsBefore = anchorPeriods(anchors, stored).map((p) => p.drift)
    const driftsAfter = anchorPeriods(after, [...stored, ...added]).map((p) => p.drift)
    expect(driftsAfter).toEqual(driftsBefore)
    expect(computedBalance(after, [...stored, ...added], 0)).toBe(
      Math.round((computedBalance(anchors, stored, 0) - 43.9) * 100) / 100
    )
    // What the person agreed to stays: the difference, the acceptance.
    const later = after.find((a) => a.id === 3)!
    expect(later).toMatchObject({ drift_at_save: 0.5, accepted_at: '2026-10-21T10:00:00Z' })
    expect(after.find((a) => a.id === 2)).toMatchObject({ drift_at_save: 0, rows_at_save: 6 })
  })

  it('takes out what a write takes away, as an income adds', () => {
    const income = rowEffects(row({ type: 'income', amount: 40, date: '2026-10-01' }))
    const plan = planCheckMove(checkLedgers([OPENING, OCT12]), market, income)
    expect(plan.ok && plan.moves).toEqual([
      expect.objectContaining({ anchor_id: 2, change: 52.4, to: 292.4, rows: 0 }),
    ])
  })

  it('never moves the opening, and moves nothing for a row on or before it', () => {
    const early = rowEffects(row({ date: '2026-08-11' }))
    expect(planCheckMove(checkLedgers([OPENING, OCT12]), [], early)).toEqual({
      ok: true,
      moves: [],
    })
  })

  it('moves nothing after the latest check: the balance takes the row', () => {
    const late = rowEffects(row({ date: '2026-10-13' }))
    expect(planCheckMove(checkLedgers([OPENING, OCT12]), [], late)).toEqual({
      ok: true,
      moves: [],
    })
  })

  it("refuses when a check that would move is a statement's or the bank's", () => {
    for (const source of ['statement', 'bank_api']) {
      const plan = planCheckMove(checkLedgers([OPENING, OCT12, { ...OCT21, source }]), [], market)
      expect(plan).toMatchObject({ ok: false, code: CHECK_NOT_YOURS, anchor: { id: 3 } })
      expect(!plan.ok && plan.error).toBe(
        `Your 21 Oct 2026 check came from ${source === 'statement' ? 'a statement' : 'your bank'}, so it can't move with the rows. Import them with the check kept as it is.`
      )
    }
  })

  it('moves only the side of a transfer that lands in a checked period', () => {
    const transfer = rowEffects(
      row({ type: 'transfer', amount: 25, transfer_account_id: JAR, date: '2026-10-07' })
    )
    const plan = planCheckMove(
      checkLedgers([OPENING, OCT12, anchor(9, JAR, '2026-08-23', 0, { source: 'migrated' })]),
      [],
      transfer
    )
    expect(plan.ok && plan.moves.map((m) => [m.account_id, m.change])).toEqual([[EVERYDAY, -25]])
  })

  it('moves nothing on an account with drift checks off', () => {
    const ledgers = checkLedgers([OPENING, OCT12], new Map([[EVERYDAY, { drift_check: 0 }]]))
    expect(planCheckMove(ledgers, [], market)).toEqual({ ok: true, moves: [] })
  })
})

describe('several writes as one', () => {
  it('sums the change of each check, and leaves out one that cancels itself out', () => {
    const change = (id: number, day: string, by: number) => ({
      anchor_id: id,
      account_id: EVERYDAY,
      as_of_date: day,
      accepted: false,
      checked: true,
      change: by,
    })
    const sums = sumChanges([
      change(3, '2026-10-21', 0.1),
      change(2, '2026-10-12', 4),
      change(3, '2026-10-21', 0.2),
      change(2, '2026-10-12', -4),
    ])
    expect(sums).toEqual([change(3, '2026-10-21', 0.3)])
  })

  it('runs the moves of each check from its first balance', () => {
    const plan = (effects: RowEffect[]) => {
      const moved = planCheckMove(checkLedgers([OPENING, OCT12]), [], effects)
      return moved.ok ? moved.moves : []
    }
    expect(sumMoves([...plan(market), ...plan(bakery)])).toEqual(plan([...market, ...bakery]))
  })
})
