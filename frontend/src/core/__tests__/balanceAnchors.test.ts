/**
 * The balance and drift rules both runtimes run (shared/balanceAnchors.ts). Invented accounts,
 * dates and amounts only.
 */
import { describe, expect, it } from 'vitest'
import {
  acceptedAgreement,
  agreesWithRows,
  anchorChanges,
  anchorPeriods,
  anchorsByAccount,
  anchorsInOrder,
  availableOf,
  balanceAsOf,
  checkAnchorEdit,
  checkAnchorInput,
  checkAnchorList,
  checkChangeMessage,
  checkDriftSettings,
  checkLedgers,
  checkOfEffect,
  computedBalance,
  countsAsCheck,
  dayBefore,
  defaultDriftCheck,
  driftToleranceOf,
  insideCheckedPeriod,
  isFlagged,
  landingOf,
  lastCheckedAnchor,
  lastHoldingAnchor,
  needsCheckConfirmation,
  openingAnchorDay,
  openingAnchorFor,
  periodBalanceChange,
  periodBalanceLowerBound,
  planAnchorEdit,
  planAnchorSave,
  rowEffects,
  rowsNow,
  withRowsNow,
} from '../../../../shared/balanceAnchors'
import { computeBalanceDeltas } from '../storage/idb'
import type {
  AnchorLike,
  LedgerRow,
  RowEffect,
  StoredAnchor,
} from '../../../../shared/balanceAnchors'

const EVERYDAY = 1
const SAVINGS = 2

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
    date: '2026-10-14',
    ...extra,
  }
}

const effectsOf = (rows: LedgerRow[], account: number): RowEffect[] =>
  rows.flatMap((r) => rowEffects(r)).filter((e) => e.accountId === account)

describe('how a row moves each account', () => {
  it('takes an expense from its account and adds an income, on the row date', () => {
    expect(rowEffects(row({ amount: 12.4 }))).toEqual([
      { accountId: EVERYDAY, date: '2026-10-14', delta: -12.4 },
    ])
    expect(rowEffects(row({ type: 'income', amount: 1250 }))).toEqual([
      { accountId: EVERYDAY, date: '2026-10-14', delta: 1250 },
    ])
  })

  it('counts a transfer for the sender on its date and for the receiver on transfer_date', () => {
    expect(
      rowEffects(
        row({
          type: 'transfer',
          amount: 100,
          transfer_account_id: SAVINGS,
          date: '2026-11-30',
          transfer_date: '2026-12-01',
        })
      )
    ).toEqual([
      { accountId: EVERYDAY, date: '2026-11-30', delta: -100 },
      { accountId: SAVINGS, date: '2026-12-01', delta: 100 },
    ])
    // No transfer_date: both sides on the date.
    expect(
      rowEffects(row({ type: 'transfer', amount: 100, transfer_account_id: SAVINGS }))
    ).toEqual([
      { accountId: EVERYDAY, date: '2026-10-14', delta: -100 },
      { accountId: SAVINGS, date: '2026-10-14', delta: 100 },
    ])
  })

  it('reads the base-currency value first', () => {
    expect(rowEffects(row({ amount: 100, amount_local: 92.5 }))[0].delta).toBe(-92.5)
  })

  it("keeps each runtime's rule for a transfer stored without a destination", () => {
    const legacy = row({ type: 'transfer', amount: 40 })
    expect(rowEffects(legacy)).toEqual([{ accountId: EVERYDAY, date: '2026-10-14', delta: -40 }])
    expect(rowEffects(legacy, { transferWithoutDestination: 'skip' })).toEqual([])
  })

  it("moves the same accounts by the same amounts as local-first's computeBalanceDeltas", () => {
    const rows: LedgerRow[] = [
      row({}),
      row({ type: 'income', amount: 30 }),
      row({ type: 'transfer', amount: 50, transfer_account_id: SAVINGS }),
      row({ type: 'transfer', amount: 50 }),
      row({ type: 'income', amount: 70, account_id: null, transfer_account_id: SAVINGS }),
      row({ type: 'transfer', amount: 80, account_id: null, transfer_account_id: SAVINGS }),
      row({ type: 'expense', amount: 90, account_id: null, transfer_account_id: SAVINGS }),
      row({ type: 'deduction', amount: 5 }),
      row({ amount: 100, amount_local: 91.2 }),
    ]
    for (const r of rows) {
      const shared = rowEffects(r, { transferWithoutDestination: 'skip' }).map(
        ({ accountId, delta }) => ({ accountId, delta })
      )
      expect(shared, JSON.stringify(r)).toEqual(
        computeBalanceDeltas({ ...r, type: String(r.type) })
      )
    }
  })
})

describe('where a day falls among the anchors', () => {
  const anchors = anchorsInOrder([
    anchor(2, EVERYDAY, '2026-11-30', 900),
    anchor(1, EVERYDAY, '2026-10-31', 1000),
  ])
  it('is history on or before the first anchor, in a period up to each later one, then after', () => {
    expect(landingOf(anchors, '2026-10-01')).toEqual({ at: 'before' })
    expect(landingOf(anchors, '2026-10-31')).toEqual({ at: 'before' })
    expect(landingOf(anchors, '2026-11-01')).toEqual({ at: 'period', index: 1 })
    expect(landingOf(anchors, '2026-11-30')).toEqual({ at: 'period', index: 1 })
    expect(landingOf(anchors, '2026-12-01')).toEqual({ at: 'after' })
  })
  it('is always after when the account has no anchor', () => {
    expect(landingOf([], '1999-01-01')).toEqual({ at: 'after' })
  })
})

describe('the balance', () => {
  const rows = [
    row({ amount: 25, date: '2026-10-20' }),
    row({ type: 'income', amount: 300, date: '2026-11-05' }),
    row({ amount: 40, date: '2026-12-02' }),
  ]

  it('is the latest anchor plus the rows after it', () => {
    const anchors = anchorsInOrder([
      anchor(1, EVERYDAY, '2026-10-14', 1250),
      anchor(2, EVERYDAY, '2026-11-30', 1500),
    ])
    expect(computedBalance(anchors, effectsOf(rows, EVERYDAY), 0)).toBe(1460)
  })

  it('is the starting balance plus every row while the account has no anchor', () => {
    expect(computedBalance([], effectsOf(rows, EVERYDAY), 1000)).toBe(1235)
  })

  it('ignores a row dated before the first anchor, which changes nothing after it', () => {
    const anchors = [anchor(1, EVERYDAY, '2026-10-14', 1250)]
    const before = computedBalance(anchors, effectsOf(rows, EVERYDAY), 0)
    const older = [...rows, row({ amount: 999, date: '2026-09-01' })]
    expect(computedBalance(anchors, effectsOf(older, EVERYDAY), 0)).toBe(before)
    const periods = anchorPeriods(anchors, effectsOf(older, EVERYDAY))
    expect(periods[0]).toMatchObject({ drift: null, computed: null, rows: 0 })
  })

  it('counts a transfer across an anchor for the sender on its date, the receiver on transfer_date', () => {
    const transfer = row({
      type: 'transfer',
      amount: 100,
      transfer_account_id: SAVINGS,
      date: '2026-11-30',
      transfer_date: '2026-12-01',
    })
    const anchors = anchorsByAccount([
      anchor(1, EVERYDAY, '2026-11-01', 1000),
      anchor(2, EVERYDAY, '2026-11-30', 900),
      anchor(3, SAVINGS, '2026-11-01', 50),
      anchor(4, SAVINGS, '2026-11-30', 50),
    ])
    // The sender's 30 Nov check counts it: no drift.
    const sender = anchorPeriods(anchors.get(EVERYDAY)!, effectsOf([transfer], EVERYDAY))
    expect(sender[1]).toMatchObject({ computed: 900, drift: 0, rows: 1 })
    expect(computedBalance(anchors.get(EVERYDAY)!, effectsOf([transfer], EVERYDAY), 0)).toBe(900)
    // The receiver's does not: it arrived on 1 Dec, after the check, and moves today's balance.
    const receiver = anchorPeriods(anchors.get(SAVINGS)!, effectsOf([transfer], SAVINGS))
    expect(receiver[1]).toMatchObject({ computed: 50, drift: 0, rows: 0 })
    expect(computedBalance(anchors.get(SAVINGS)!, effectsOf([transfer], SAVINGS), 0)).toBe(150)
  })
})

describe('balanceAsOf and periodBalanceChange', () => {
  it('keeps exact starting-balance + row behavior for an account with no anchors', () => {
    const rows = [
      row({ amount: 100, date: '2025-02-10' }),
      row({ amount: 0.1, date: '2025-03-04' }),
      row({ amount: 0.2, date: '2025-03-05' }),
      row({ type: 'income', amount: 50, date: '2025-04-01' }),
    ]
    const effects = effectsOf(rows, EVERYDAY)
    expect(balanceAsOf([], effects, 1000, '2025-01-31')).toBe(1000)
    expect(balanceAsOf([], effects, 1000, '2025-02-28')).toBe(900)
    expect(String(balanceAsOf([], effects, 1000, '2025-03-31'))).toBe('899.7')
    expect(periodBalanceChange([], effects, 1000, '2025-01-31', '2025-02-28')).toBe(-100)
    expect(String(periodBalanceChange([], effects, 1000, '2025-02-28', '2025-03-31'))).toBe('-0.3')
    expect(periodBalanceChange([], effects, 1000, '2025-03-31', '2025-04-30')).toBe(50)
  })

  it('includes balance-check drift inside a month without double-counting rows on or before the check', () => {
    const anchors = anchorsInOrder([
      anchor(1, EVERYDAY, '2025-03-01', 1000, { source: 'migrated' }),
      anchor(2, EVERYDAY, '2025-03-20', 850, { source: 'you' }),
    ])
    const baseRows = [row({ amount: 100, date: '2025-03-05' })]
    // Before first anchor returns opening balance -> Feb delta is 0 (no opening-balance spike).
    expect(balanceAsOf(anchors, effectsOf(baseRows, EVERYDAY), 1000, '2025-02-28')).toBe(1000)
    expect(balanceAsOf(anchors, effectsOf(baseRows, EVERYDAY), 1000, '2025-03-31')).toBe(850)
    expect(
      periodBalanceChange(anchors, effectsOf(baseRows, EVERYDAY), 1000, '2025-01-31', '2025-02-28')
    ).toBe(0)
    expect(
      periodBalanceChange(anchors, effectsOf(baseRows, EVERYDAY), 1000, '2025-02-28', '2025-03-31')
    ).toBe(-150)

    // Adding rows on or before the Mar 20 check explains drift without changing end-of-month balance or delta.
    const withEarlierRows = [
      ...baseRows,
      row({ amount: 20, date: '2025-03-10' }),
      row({ amount: 10, date: '2025-03-20' }),
    ]
    expect(balanceAsOf(anchors, effectsOf(withEarlierRows, EVERYDAY), 1000, '2025-03-31')).toBe(850)
    expect(
      periodBalanceChange(
        anchors,
        effectsOf(withEarlierRows, EVERYDAY),
        1000,
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe(-150)

    // Adding a row after the Mar 20 check moves both end-of-month balance and March delta.
    const withLaterRow = [...withEarlierRows, row({ amount: 40, date: '2025-03-25' })]
    expect(balanceAsOf(anchors, effectsOf(withLaterRow, EVERYDAY), 1000, '2025-03-31')).toBe(810)
    expect(
      periodBalanceChange(
        anchors,
        effectsOf(withLaterRow, EVERYDAY),
        1000,
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe(-190)
  })

  it('does not spike when a migrated opening anchor absorbs pre-migration balance drift', () => {
    // Account had starting_balance 1000 but drifted to 1003 before migration; opening anchor is 1003.
    const anchors = [anchor(1, EVERYDAY, '2025-03-01', 1003, { source: 'migrated' })]
    const effects = effectsOf([row({ amount: 25, date: '2025-03-15' })], EVERYDAY)
    expect(balanceAsOf(anchors, effects, 1000, '2025-02-28')).toBe(1003)
    expect(periodBalanceChange(anchors, effects, 1000, '2025-02-28', '2025-03-31')).toBe(-25)
  })

  it('counts a cross-month transfer in the sender month on date and the receiver month on transfer_date', () => {
    const transfer = row({
      type: 'transfer',
      amount: 200,
      transfer_account_id: SAVINGS,
      date: '2025-02-28',
      transfer_date: '2025-03-02',
    })
    const senderEffects = effectsOf([transfer], EVERYDAY)
    const receiverEffects = effectsOf([transfer], SAVINGS)

    expect(periodBalanceChange([], senderEffects, 1000, '2025-01-31', '2025-02-28')).toBe(-200)
    expect(periodBalanceChange([], receiverEffects, 500, '2025-01-31', '2025-02-28')).toBe(0)
    expect(periodBalanceChange([], senderEffects, 1000, '2025-02-28', '2025-03-31')).toBe(0)
    expect(periodBalanceChange([], receiverEffects, 500, '2025-02-28', '2025-03-31')).toBe(200)
  })

  it('telescopes cleanly across consecutive months with multiple checks', () => {
    const anchors = anchorsInOrder([
      anchor(1, EVERYDAY, '2025-02-15', 1000),
      anchor(2, EVERYDAY, '2025-03-15', 1200),
    ])
    const effects = effectsOf(
      [row({ amount: 50, date: '2025-02-20' }), row({ amount: 30, date: '2025-03-25' })],
      EVERYDAY
    )
    const feb = periodBalanceChange(anchors, effects, 0, '2025-01-31', '2025-02-28')
    const mar = periodBalanceChange(anchors, effects, 0, '2025-02-28', '2025-03-31')
    expect(feb).toBe(-50)
    expect(mar).toBe(220)
    expect(feb + mar).toBe(computedBalance(anchors, effects, 0) - 1000)
  })

  it('reflects the move from a nonzero starting_balance on the first non-migrated check with no opening anchor', () => {
    // Account has starting_balance 10000, no starting_date, 0 transactions, and first manual check 10500.
    const anchors = [anchor(1, EVERYDAY, '2025-03-20', 10500, { source: 'you' })]
    expect(balanceAsOf(anchors, [], 10000, '2025-02-28')).toBe(10000)
    expect(balanceAsOf(anchors, [], 10000, '2025-03-31')).toBe(10500)
    expect(periodBalanceChange(anchors, [], 10000, '2025-01-31', '2025-02-28')).toBe(0)
    expect(periodBalanceChange(anchors, [], 10000, '2025-02-28', '2025-03-31')).toBe(500)

    // With a prior expense before prevEndDate and no migrated anchor, balances still telescope cleanly.
    const effects = effectsOf([row({ amount: 200, date: '2025-02-10' })], EVERYDAY)
    expect(balanceAsOf(anchors, effects, 10000, '2025-02-28')).toBe(9800)
    const feb = periodBalanceChange(anchors, effects, 10000, '2025-01-31', '2025-02-28')
    const mar = periodBalanceChange(anchors, effects, 10000, '2025-02-28', '2025-03-31')
    expect(feb).toBe(-200)
    expect(mar).toBe(700)
    expect(feb + mar).toBe(500)
  })

  it('computes an exact safe lower bound for SQL scans and matches full history to the cent', () => {
    const THIRD = 3
    // 1. All unanchored -> bounded at prevEndDate.
    expect(
      periodBalanceLowerBound(
        [{ id: EVERYDAY, starting_balance: 1000 }],
        new Map(),
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe('2025-02-28')

    // 2. Anchored before prevEndDate -> earliest latest-anchor <= prevEndDate.
    const anchoredMap = anchorsByAccount([
      anchor(1, EVERYDAY, '2025-01-10', 1000),
      anchor(2, EVERYDAY, '2025-02-15', 950),
      anchor(3, SAVINGS, '2025-02-05', 500),
      anchor(4, SAVINGS, '2025-03-20', 600),
    ])
    expect(
      periodBalanceLowerBound(
        [
          { id: EVERYDAY, starting_balance: 1000 },
          { id: SAVINGS, starting_balance: 500 },
          { id: THIRD, starting_balance: 200 },
        ],
        anchoredMap,
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe('2025-02-05')

    // 3. First anchor inside month: migrated or zero starting_balance stays bounded; nonzero non-migrated returns null.
    expect(
      periodBalanceLowerBound(
        [{ id: EVERYDAY, starting_balance: 1000 }],
        anchorsByAccount([anchor(1, EVERYDAY, '2025-03-01', 1000, { source: 'migrated' })]),
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe('2025-02-28')
    expect(
      periodBalanceLowerBound(
        [{ id: EVERYDAY, starting_balance: 0 }],
        anchorsByAccount([anchor(1, EVERYDAY, '2025-03-20', 1000, { source: 'you' })]),
        '2025-02-28',
        '2025-03-31'
      )
    ).toBe('2025-02-28')
    expect(
      periodBalanceLowerBound(
        [{ id: EVERYDAY, starting_balance: 10000 }],
        anchorsByAccount([anchor(1, EVERYDAY, '2025-03-20', 10500, { source: 'you' })]),
        '2025-02-28',
        '2025-03-31'
      )
    ).toBeNull()

    // 4. Parity check across old rows, mid-month anchor, forward and reverse cross-month transfers.
    const accounts = [
      { id: EVERYDAY, starting_balance: 1000 },
      { id: SAVINGS, starting_balance: 500 },
      { id: THIRD, starting_balance: 200 },
    ]
    const allRows: LedgerRow[] = [
      row({ account_id: EVERYDAY, amount: 500, date: '2022-05-01' }),
      row({ account_id: THIRD, amount: 75, date: '2024-11-15' }),
      row({ account_id: EVERYDAY, amount: 20, date: '2025-02-18' }),
      row({
        type: 'transfer',
        amount: 200,
        account_id: THIRD,
        transfer_account_id: EVERYDAY,
        date: '2025-02-28',
        transfer_date: '2025-03-02',
      }),
      row({
        type: 'transfer',
        amount: 40,
        account_id: EVERYDAY,
        transfer_account_id: THIRD,
        date: '2025-03-03',
        transfer_date: '2025-02-27',
      }),
      row({ account_id: SAVINGS, amount: 15, date: '2025-03-10' }),
      row({ account_id: SAVINGS, amount: 30, date: '2025-03-25' }),
    ]
    const bound = periodBalanceLowerBound(accounts, anchoredMap, '2025-02-28', '2025-03-31')!
    expect(bound).toBe('2025-02-05')
    const boundedRows = allRows.filter(
      (r) =>
        (r.date > bound && r.date <= '2025-03-31') ||
        (Boolean(r.transfer_date) && r.transfer_date! > bound && r.transfer_date! <= '2025-03-31')
    )
    expect(boundedRows.length).toBeLessThan(allRows.length)

    for (const acct of accounts) {
      const fullDelta = periodBalanceChange(
        anchoredMap.get(acct.id) ?? [],
        effectsOf(allRows, acct.id),
        acct.starting_balance,
        '2025-02-28',
        '2025-03-31'
      )
      const boundedDelta = periodBalanceChange(
        anchoredMap.get(acct.id) ?? [],
        effectsOf(boundedRows, acct.id),
        acct.starting_balance,
        '2025-02-28',
        '2025-03-31'
      )
      expect(boundedDelta).toBe(fullDelta)
    }
  })
})

describe('drift per period', () => {
  it('is each anchor minus the balance computed from the one before it; the first has none', () => {
    const anchors = anchorsInOrder([
      anchor(1, EVERYDAY, '2026-10-14', 1250),
      anchor(2, EVERYDAY, '2026-10-31', 1200),
      anchor(3, EVERYDAY, '2026-11-30', 1462.6),
    ])
    const rows = [
      row({ amount: 37.6, date: '2026-10-20' }),
      row({ type: 'income', amount: 300, date: '2026-11-05' }),
      row({ amount: 25, date: '2026-11-30' }),
    ]
    const periods = anchorPeriods(anchors, effectsOf(rows, EVERYDAY))
    expect(periods.map((p) => [p.from, p.to, p.computed, p.drift, p.rows])).toEqual([
      [null, '2026-10-14', null, null, 0],
      ['2026-10-14', '2026-10-31', 1212.4, -12.4, 1],
      ['2026-10-31', '2026-11-30', 1475, -12.4, 2],
    ])
  })

  it('shrinks at once when a missing row is added to the period', () => {
    const anchors = [
      anchor(1, EVERYDAY, '2026-10-14', 1250),
      anchor(2, EVERYDAY, '2026-10-31', 1200),
    ]
    const rows = [row({ amount: 37.6, date: '2026-10-20' })]
    expect(anchorPeriods(anchors, effectsOf(rows, EVERYDAY))[1].drift).toBeCloseTo(-12.4, 2)
    const explained = [...rows, row({ amount: 12.4, date: '2026-10-25' })]
    expect(anchorPeriods(anchors, effectsOf(explained, EVERYDAY))[1].drift).toBe(0)
  })
})

describe('the opening anchor', () => {
  it('sits on the starting date, or the day before the first row when that is earlier', () => {
    const effects = effectsOf([row({ date: '2026-10-14' })], EVERYDAY)
    expect(openingAnchorDay('2026-09-01', effects)).toBe('2026-09-01')
    expect(openingAnchorDay('2026-10-14', effects)).toBe('2026-10-13')
    expect(openingAnchorDay('2026-12-01', effects)).toBe('2026-10-13')
    expect(openingAnchorDay(null, effects)).toBe('2026-10-13')
    expect(openingAnchorDay('2026-09-01', [])).toBe('2026-09-01')
    expect(openingAnchorDay(null, [])).toBeNull()
  })

  it('is the stored balance less every row, so no balance changes', () => {
    const rows = [
      row({ amount: 25, date: '2026-10-20' }),
      row({ type: 'income', amount: 300, date: '2026-11-05' }),
    ]
    const effects = effectsOf(rows, EVERYDAY)
    // A running total that drifted 3.00 from its own rows (starting 1000 + 275 = 1275).
    const opening = openingAnchorFor({ balance: 1278, starting_date: '2026-10-01' }, effects)
    expect(opening).toEqual({ as_of_date: '2026-10-01', balance: 1003 })
    const anchors = [
      anchor(1, EVERYDAY, opening!.as_of_date, opening!.balance, { source: 'migrated' }),
    ]
    expect(computedBalance(anchors, effects, 1000)).toBe(1278)
  })

  it('is left out for a row whose date cannot be read', () => {
    expect(openingAnchorDay(null, [{ accountId: 1, date: '14/10/2026', delta: -1 }])).toBeNull()
  })
})

describe('flags, tolerance and holds', () => {
  const flagged = (drift: number, account = {}, extra: Partial<AnchorLike> = {}) =>
    isFlagged(anchor(1, EVERYDAY, '2026-11-30', 1000, { drift_at_save: drift, ...extra }), account)

  it('flags a saved drift past the tolerance, 0.01 by default', () => {
    expect(flagged(0.01)).toBe(false)
    expect(flagged(-0.02)).toBe(true)
    expect(flagged(12.4, { drift_tolerance: 20 })).toBe(false)
    expect(flagged(20.01, { drift_tolerance: 20 })).toBe(true)
    expect(driftToleranceOf({})).toBeCloseTo(0.01, 4)
    expect(driftToleranceOf({ drift_tolerance: 0 })).toBe(0)
  })

  it('never flags a brokerage with the check off, an accepted anchor, or a migrated one', () => {
    expect(flagged(500, { drift_check: 0 })).toBe(false)
    expect(flagged(500, {}, { accepted_at: '2026-12-01T10:00:00Z' })).toBe(false)
    expect(flagged(500, {}, { source: 'migrated' })).toBe(false)
    expect(flagged(500, {}, { drift_at_save: null })).toBe(false)
    expect(defaultDriftCheck('ib')).toBe(0)
    expect(defaultDriftCheck('investment')).toBe(0)
    expect(defaultDriftCheck('giro')).toBe(1)
    expect(defaultDriftCheck('cash')).toBe(1)
  })

  it('shows available as booked minus holds, and holds are never drift', () => {
    const held = anchor(2, EVERYDAY, '2026-11-30', 1250, { holds: 46.25 })
    expect(availableOf(held)).toBe(1203.75)
    expect(availableOf(anchor(2, EVERYDAY, '2026-11-30', 1250))).toBeNull()
    const anchors = [anchor(1, EVERYDAY, '2026-10-31', 1250), held]
    expect(anchorPeriods(anchors, [])[1].drift).toBe(0)
  })
})

describe('which anchors count as checks', () => {
  const at = (extra: Partial<AnchorLike>) => anchor(2, EVERYDAY, '2026-11-30', 950, extra)

  it('counts a check that matched within its tolerance when it was saved', () => {
    expect(countsAsCheck(at({ drift_at_save: 0 }), {})).toBe(true)
    expect(countsAsCheck(at({ drift_at_save: 0.01 }), {})).toBe(true)
    expect(countsAsCheck(at({ drift_at_save: 12.5 }), { drift_tolerance: 20 })).toBe(true)
    // The first check of an account has nothing to compare with: it matched.
    expect(countsAsCheck(at({ drift_at_save: null }), {})).toBe(true)
  })

  it('counts a check off by more than its tolerance only once it is accepted', () => {
    expect(countsAsCheck(at({ drift_at_save: -0.5 }), {})).toBe(false)
    expect(
      countsAsCheck(at({ drift_at_save: -0.5, accepted_at: '2026-12-01T09:00:00Z' }), {})
    ).toBe(true)
  })

  it('never counts the opening, nor any check of an account with drift checks off', () => {
    expect(countsAsCheck(at({ source: 'migrated', drift_at_save: 0 }), {})).toBe(false)
    expect(countsAsCheck(at({ source: 'migrated', accepted_at: '2026-12-01T09:00:00Z' }), {})).toBe(
      false
    )
    expect(countsAsCheck(at({ drift_at_save: 0 }), { drift_check: 0 })).toBe(false)
    expect(
      countsAsCheck(at({ drift_at_save: 0, accepted_at: '2026-12-01T09:00:00Z' }), {
        drift_check: 0,
      })
    ).toBe(false)
  })

  it('finds the latest check of an account, past the flagged ones', () => {
    const ledgers = checkLedgers([
      anchor(1, EVERYDAY, '2026-10-31', 1000, { source: 'migrated' }),
      anchor(2, EVERYDAY, '2026-11-30', 950, { drift_at_save: 0 }),
      anchor(3, EVERYDAY, '2026-12-10', 900, { drift_at_save: -25.75 }),
    ])
    expect(lastCheckedAnchor(ledgers.get(EVERYDAY))?.id).toBe(2)
    expect(lastCheckedAnchor(ledgers.get(SAVINGS))).toBeNull()
  })
})

describe('the soft lock', () => {
  // A matched check on 30 Nov, then one on 10 Dec off by more than the account allows.
  const anchors = checkLedgers([
    anchor(1, EVERYDAY, '2026-10-31', 1000, { source: 'migrated' }),
    anchor(2, EVERYDAY, '2026-11-30', 950, { drift_at_save: 0 }),
    anchor(3, EVERYDAY, '2026-12-10', 900, { drift_at_save: -25.75 }),
  ])

  it('names the check a change moves and by how much the drift moves', () => {
    const before = rowEffects(row({ amount: 12.5, date: '2026-11-20' }))
    expect(anchorChanges(anchors, before, [])).toEqual([
      {
        anchor_id: 2,
        account_id: EVERYDAY,
        as_of_date: '2026-11-30',
        accepted: false,
        checked: true,
        change: -12.5,
      },
    ])
    expect(needsCheckConfirmation(anchors, anchorChanges(anchors, before, []))).toBe(true)
    expect(checkChangeMessage(anchorChanges(anchors, before, []))).toBe(
      'This changes your 30 Nov 2026 check by 12.50. Change it anyway?'
    )
  })

  it('counts each side of a transfer on its own date', () => {
    const accounts = checkLedgers([
      anchor(1, EVERYDAY, '2026-10-31', 1000),
      anchor(2, EVERYDAY, '2026-11-30', 950, { accepted_at: '2026-12-01T09:00:00Z' }),
      anchor(3, SAVINGS, '2026-10-31', 10),
      anchor(4, SAVINGS, '2026-11-30', 10, { accepted_at: '2026-12-01T09:00:00Z' }),
    ])
    const transfer = rowEffects(
      row({
        type: 'transfer',
        amount: 100,
        transfer_account_id: SAVINGS,
        date: '2026-11-30',
        transfer_date: '2026-12-01',
      })
    )
    // Only the sender's 30 Nov check holds it; the receiver got it after its check.
    expect(anchorChanges(accounts, transfer, [])).toEqual([
      {
        anchor_id: 2,
        account_id: EVERYDAY,
        as_of_date: '2026-11-30',
        accepted: true,
        checked: true,
        change: -100,
      },
    ])
  })

  it('asks nothing for a change after the latest check, before the first, or worth nothing', () => {
    const after = rowEffects(row({ date: '2026-12-11' }))
    expect(anchorChanges(anchors, after, [])).toEqual([])
    const history = rowEffects(row({ date: '2026-10-01' }))
    expect(anchorChanges(anchors, history, [])).toEqual([])
    const same = rowEffects(row({ date: '2026-11-20' }))
    expect(anchorChanges(anchors, same, same)).toEqual([])
  })

  it('asks for a change under a flagged check only once it is accepted', () => {
    const late = rowEffects(row({ amount: 5, date: '2026-12-05' }))
    const changes = anchorChanges(anchors, late, [])
    expect(changes).toEqual([
      {
        anchor_id: 3,
        account_id: EVERYDAY,
        as_of_date: '2026-12-10',
        accepted: false,
        checked: false,
        change: -5,
      },
    ])
    expect(needsCheckConfirmation(anchors, changes)).toBe(false)
    const accepted = checkLedgers([
      anchor(2, EVERYDAY, '2026-11-30', 950, { drift_at_save: 0 }),
      anchor(3, EVERYDAY, '2026-12-10', 900, {
        drift_at_save: -25.75,
        accepted_at: '2026-12-11T09:00:00Z',
      }),
    ])
    expect(needsCheckConfirmation(accepted, anchorChanges(accepted, late, []))).toBe(true)
  })

  it('never asks under the opening or on an account with drift checks off', () => {
    // A check entered for a day before the opening: the opening's own period is never a check's.
    const opening = checkLedgers([
      anchor(1, EVERYDAY, '2026-09-15', 1100, { drift_at_save: null }),
      anchor(2, EVERYDAY, '2026-10-31', 1000, { source: 'migrated' }),
    ])
    const early = rowEffects(row({ date: '2026-10-20' }))
    expect(anchorChanges(opening, early, [])).toEqual([
      expect.objectContaining({ anchor_id: 2, checked: false }),
    ])
    expect(needsCheckConfirmation(opening, anchorChanges(opening, early, []))).toBe(false)
    expect(
      insideCheckedPeriod(opening, { accountId: EVERYDAY, date: '2026-10-20', delta: -1 })
    ).toBe(false)
    const off = checkLedgers(
      [
        anchor(1, EVERYDAY, '2026-10-31', 1000, { source: 'migrated' }),
        anchor(2, EVERYDAY, '2026-11-30', 950, {
          drift_at_save: 0,
          accepted_at: '2026-12-01T09:00:00Z',
        }),
      ],
      new Map([[EVERYDAY, { drift_check: 0 }]])
    )
    const inside = rowEffects(row({ date: '2026-11-20' }))
    expect(needsCheckConfirmation(off, anchorChanges(off, inside, []))).toBe(false)
    expect(insideCheckedPeriod(off, { accountId: EVERYDAY, date: '2026-11-20', delta: -1 })).toBe(
      false
    )
  })

  it('finds an import row on or before the last check, past a flagged one', () => {
    expect(
      insideCheckedPeriod(anchors, { accountId: EVERYDAY, date: '2026-11-30', delta: -1 })
    ).toBe(true)
    expect(
      insideCheckedPeriod(anchors, { accountId: EVERYDAY, date: '2026-12-01', delta: -1 })
    ).toBe(false)
    expect(
      insideCheckedPeriod(anchors, { accountId: SAVINGS, date: '2026-01-01', delta: -1 })
    ).toBe(false)
    // On or before the first anchor a row is history: it changes no check.
    expect(
      insideCheckedPeriod(anchors, { accountId: EVERYDAY, date: '2026-10-20', delta: -1 })
    ).toBe(false)
    expect(checkOfEffect(anchors, { accountId: EVERYDAY, date: '2026-11-12', delta: -1 })?.id).toBe(
      2
    )
  })
})

// B1: an import holds rows at a check only while the check still has the rows it was saved or
// accepted with. Delete all transactions and undoing an import take them; adding rows, changing
// them, or adding a check before it does not.
describe('a check holds import rows while it has the rows it agreed with', () => {
  // Opened 1 Oct; a check on 30 Nov that counted two rows; one on 31 Dec that counted one.
  const opening = anchor(1, EVERYDAY, '2026-10-01', 1000, { source: 'migrated' })
  const november = anchor(2, EVERYDAY, '2026-11-30', 987.25, {
    drift_at_save: 0,
    rows_at_save: 2,
    rows_from: '2026-10-01',
  })
  const december = anchor(3, EVERYDAY, '2026-12-31', 982.5, {
    drift_at_save: 0,
    rows_at_save: 1,
    rows_from: '2026-11-30',
  })
  const ROWS = [
    row({ date: '2026-11-10', amount: 10.25 }),
    row({ date: '2026-11-12', amount: 2.5 }),
    row({ date: '2026-12-03', amount: 4.75 }),
  ]
  const ledgers = (rows: LedgerRow[], anchors: AnchorLike[] = [opening, november, december]) =>
    withRowsNow(
      checkLedgers(anchors),
      rows.flatMap((r) => rowEffects(r))
    )
  const at = (date: string) => ({ accountId: EVERYDAY, date, delta: -1 })

  it('counts each check over the period it recorded, whatever anchors came since', () => {
    const effects = effectsOf(ROWS, EVERYDAY)
    expect(rowsNow([opening, november, december], effects)).toEqual(
      new Map([
        [2, 2],
        [3, 1],
      ])
    )
    // A check added on 11 Nov does not change what 30 Nov counted.
    const between = anchor(4, EVERYDAY, '2026-11-11', 984.75, { accepted_at: '2026-12-01' })
    expect(rowsNow(anchorsInOrder([opening, between, november, december]), effects).get(2)).toBe(2)
    // An anchor that recorded no rows is not counted.
    expect(rowsNow([opening], effects)).toEqual(new Map())
  })

  it('holds rows while every row is there, and none once they are gone', () => {
    const full = ledgers(ROWS)
    expect(agreesWithRows(november, full.get(EVERYDAY)!)).toBe(true)
    expect(lastHoldingAnchor(full.get(EVERYDAY))?.id).toBe(3)
    expect(insideCheckedPeriod(full, at('2026-11-20'))).toBe(true)
    expect(checkOfEffect(full, at('2026-12-15'))?.id).toBe(3)

    // Delete all transactions: nothing it counted is left, so nothing waits.
    const wiped = ledgers([])
    expect(agreesWithRows(november, wiped.get(EVERYDAY)!)).toBe(false)
    expect(lastHoldingAnchor(wiped.get(EVERYDAY))).toBeNull()
    expect(insideCheckedPeriod(wiped, at('2026-11-20'))).toBe(false)
    expect(insideCheckedPeriod(wiped, at('2026-12-15'))).toBe(false)

    // One row back of two: 30 Nov still lacks a row, 31 Dec has its one.
    const partly = ledgers([ROWS[0], ROWS[2]])
    expect(insideCheckedPeriod(partly, at('2026-11-20'))).toBe(false)
    expect(insideCheckedPeriod(partly, at('2026-12-15'))).toBe(true)
  })

  it('keeps holding with more rows than it counted, and on a quiet period', () => {
    const more = ledgers([...ROWS, row({ date: '2026-11-20', amount: 3.25 })])
    expect(insideCheckedPeriod(more, at('2026-11-21'))).toBe(true)
    // A check typed on a period with no rows counted none, so it holds with none.
    const quiet = anchor(2, EVERYDAY, '2026-11-30', 1000, {
      drift_at_save: 0,
      rows_at_save: 0,
      rows_from: '2026-10-01',
    })
    expect(insideCheckedPeriod(ledgers([], [opening, quiet]), at('2026-11-20'))).toBe(true)
  })

  it('lets a flagged check before a holding one stop holding once its rows are gone', () => {
    const flagged = anchor(2, EVERYDAY, '2026-11-30', 950, {
      drift_at_save: -37.25,
      rows_at_save: 2,
      rows_from: '2026-10-01',
    })
    const quietLater = anchor(3, EVERYDAY, '2026-12-31', 950, {
      drift_at_save: 0,
      rows_at_save: 0,
      rows_from: '2026-11-30',
    })
    // With its rows, a row in its period waits, as before: it is on or before the last check.
    expect(
      insideCheckedPeriod(
        ledgers(ROWS.slice(0, 2), [opening, flagged, quietLater]),
        at('2026-11-20')
      )
    ).toBe(true)
    // Without them, it does not.
    expect(insideCheckedPeriod(ledgers([], [opening, flagged, quietLater]), at('2026-11-20'))).toBe(
      false
    )
  })

  it('holds as before for an anchor that recorded no rows, and for the soft lock', () => {
    const legacy = anchor(2, EVERYDAY, '2026-11-30', 987.25, { drift_at_save: 0 })
    expect(insideCheckedPeriod(ledgers([], [opening, legacy]), at('2026-11-20'))).toBe(true)
    // The soft lock reads the ledgers without rowsNow: every counting check holds.
    const plain = checkLedgers([opening, november])
    expect(agreesWithRows(november, plain.get(EVERYDAY)!)).toBe(true)
    expect(insideCheckedPeriod(plain, at('2026-11-20'))).toBe(true)
  })

  it('records the rows a check agrees with when it is saved, edited or accepted', () => {
    const account = { id: EVERYDAY, currency: 'EUR', starting_balance: 1000 }
    const effects = effectsOf(ROWS, EVERYDAY)
    const stored = [opening as StoredAnchor]
    const plan = planAnchorSave(
      account,
      stored,
      [
        {
          as_of_date: '2026-11-30',
          balance: 987.25,
          source: 'you',
          holds: null,
          note: '',
          currency: null,
        },
      ],
      effects,
      '2026-12-01T09:00:00Z'
    )
    expect(plan.saves[0]).toMatchObject({
      drift_at_save: 0,
      rows_at_save: 2,
      rows_from: '2026-10-01',
    })
    const saved = plan.anchors.find((a) => a.as_of_date === '2026-11-30')!
    expect(saved).toMatchObject({ rows_at_save: 2, rows_from: '2026-10-01' })

    // Saving a new balance for it agrees with the rows it has then.
    const edited = planAnchorEdit(
      plan.anchors,
      saved,
      { balance: 980 },
      effects.slice(0, 1),
      '2026-12-02T09:00:00Z'
    )
    expect(edited).toMatchObject({ rows_at_save: 1, rows_from: '2026-10-01', accepted_at: null })
    // A note alone keeps what it recorded.
    expect(
      planAnchorEdit(plan.anchors, saved, { note: 'Statement' }, [], '2026-12-02T09:00:00Z')
    ).toMatchObject({ rows_at_save: 2, rows_from: '2026-10-01' })

    // Accepting records the drift it has now and the rows it counts now.
    const sorted = anchorsInOrder([opening, anchor(2, EVERYDAY, '2026-11-30', 980.75)])
    expect(acceptedAgreement(sorted, 2, effects)).toEqual({
      drift_at_save: -6.5,
      rows_at_save: 2,
      rows_from: '2026-10-01',
    })
    // The opening has no period to agree with.
    expect(acceptedAgreement(sorted, 1, effects)).toEqual({
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
    })
  })
})

describe('the words a body is read with', () => {
  it('reads one anchor, with you as the source and blank holds as none', () => {
    expect(checkAnchorInput({ as_of_date: '2026-10-14', balance: '1250.00' })).toEqual({
      ok: true,
      value: {
        as_of_date: '2026-10-14',
        balance: 1250,
        holds: null,
        note: '',
        source: 'you',
        currency: null,
      },
    })
    expect(
      checkAnchorInput({ as_of_date: '2026-02-30', balance: 'lots', holds: -1, source: 'migrated' })
    ).toEqual({
      ok: false,
      fields: {
        as_of_date: 'Enter the day as a real date, written like 2026-10-14.',
        balance: 'Enter the balance as a number, like 1250.00.',
        holds: 'Enter the holds as an amount of 0 or more, like 25.00, or leave them blank.',
        source: 'Choose you, statement or bank_api as the source.',
      },
    })
  })

  it('reads a list and names a refused anchor by its place', () => {
    const list = checkAnchorList({
      anchors: [
        { as_of_date: '2026-10-31', balance: 1000, source: 'statement' },
        { as_of_date: 'nope', balance: 1 },
      ],
    })
    expect(list).toEqual({
      ok: false,
      fields: { 'anchors.1.as_of_date': 'Enter the day as a real date, written like 2026-10-14.' },
    })
    expect(checkAnchorList({ anchors: [] }).ok).toBe(false)
  })

  it('reads only what an edit sends', () => {
    expect(checkAnchorEdit({ note: 'From the paper statement' })).toEqual({
      ok: true,
      value: { note: 'From the paper statement' },
    })
  })

  it('reads the drift settings', () => {
    expect(checkDriftSettings({ drift_tolerance: '20', drift_check: false })).toEqual({
      ok: true,
      value: { drift_tolerance: 20, drift_check: 0 },
    })
    expect(checkDriftSettings({ drift_tolerance: '' })).toEqual({
      ok: true,
      value: { drift_tolerance: null },
    })
    expect(checkDriftSettings({ drift_tolerance: -1, drift_check: 'maybe' }).ok).toBe(false)
  })

  it('takes the day before a date', () => {
    expect(dayBefore('2026-03-01')).toBe('2026-02-28')
    expect(dayBefore('not a date')).toBeNull()
  })
})
