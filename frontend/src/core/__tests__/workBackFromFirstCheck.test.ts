/**
 * An account with no starting balance and no starting date counts its balance back from its first
 * check until that check (shared/balanceAnchors.ts balanceAsOf, worksBackFromFirstCheck), and an
 * opening day with a balance makes it add up from that day on (checkOpening, planOpening).
 * Invented accounts, dates and amounts only.
 */
import { describe, expect, it } from 'vitest'
import {
  anchorReport,
  anchorsByAccount,
  balanceAsOf,
  checkOpening,
  periodBalanceChange,
  periodBalanceLowerBound,
  planOpening,
  rowEffects,
  worksBackFromFirstCheck,
} from '../../../../shared/balanceAnchors'
import type {
  AnchorLike,
  LedgerRow,
  RowEffect,
  StoredAnchor,
} from '../../../../shared/balanceAnchors'

const EVERYDAY = 1
const NOW = '2026-04-01T09:00:00.000Z'

function anchor(day: string, balance: number, extra: Partial<StoredAnchor> = {}): StoredAnchor {
  return {
    id: 1,
    account_id: EVERYDAY,
    as_of_date: day,
    balance,
    source: 'you',
    currency: 'EUR',
    holds: null,
    note: '',
    drift_at_save: null,
    rows_at_save: null,
    rows_from: null,
    accepted_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...extra,
  }
}

const spend = (rows: Array<[string, number]>): LedgerRow[] =>
  rows.map(([date, amount]) => ({
    type: 'expense',
    amount,
    account_id: EVERYDAY,
    transfer_account_id: null,
    date,
  }))

const effectsOf = (rows: LedgerRow[]): RowEffect[] => rows.flatMap((r) => rowEffects(r))

// Two rows in March: 200.00 on the 3rd, 50.00 on the 15th.
const MARCH = effectsOf(
  spend([
    ['2026-03-03', 200],
    ['2026-03-15', 50],
  ])
)
// A check typed on 10 Mar, before March was imported.
const TYPED: AnchorLike[] = [anchor('2026-03-10', 1000)]

const month = (
  sorted: readonly AnchorLike[],
  effects: readonly RowEffect[],
  start: number,
  m: 'feb' | 'mar',
  startingDate?: string | null
) =>
  m === 'feb'
    ? periodBalanceChange(sorted, effects, start, '2026-01-31', '2026-02-28', startingDate)
    : periodBalanceChange(sorted, effects, start, '2026-02-28', '2026-03-31', startingDate)

describe('an account with no starting balance or date works back from its first check', () => {
  it('counts the whole month, not only the rows after a check typed mid-month', () => {
    // Before: March read -50.00, the 15th alone, as the balance before the check was pinned to it.
    expect(balanceAsOf(TYPED, MARCH, 0, '2026-02-28')).toBe(1200)
    expect(balanceAsOf(TYPED, MARCH, 0, '2026-03-05')).toBe(1000)
    expect(balanceAsOf(TYPED, MARCH, 0, '2026-03-31')).toBe(950)
    expect(month(TYPED, MARCH, 0, 'feb')).toBe(0)
    expect(month(TYPED, MARCH, 0, 'mar')).toBe(-250)
  })

  it('counts a month whose rows all come before the check', () => {
    const late = [anchor('2026-03-31', 750)]
    expect(month(late, MARCH, 0, 'mar')).toBe(-250)
    expect(balanceAsOf(late, MARCH, 0, '2026-03-01')).toBe(1000)
  })

  it('reads a starting date given as null or blank as none', () => {
    expect(month(TYPED, MARCH, 0, 'mar', null)).toBe(-250)
    expect(month(TYPED, MARCH, 0, 'mar', '')).toBe(-250)
  })

  it('keeps the rules for a starting balance, a starting date and an opening', () => {
    // A starting balance and no date: that balance plus every row, so the gap to the check lands
    // in the check's month.
    expect(month(TYPED, MARCH, 500, 'mar')).toBe(450)
    // A starting date and no starting balance: the balance before the check is the check's.
    expect(month(TYPED, MARCH, 0, 'mar', '2026-01-01')).toBe(-50)
    // An opening: rows on or before it are history.
    const opened = [anchor('2026-03-01', 1000, { source: 'migrated' })]
    const withFebruary = effectsOf(
      spend([
        ['2026-02-20', 80],
        ['2026-03-15', 50],
      ])
    )
    expect(month(opened, withFebruary, 0, 'feb')).toBe(0)
    expect(month(opened, withFebruary, 0, 'mar')).toBe(-50)
  })

  it('needs no row from before the month to work the change out', () => {
    const rows = spend([
      ['2025-11-20', 30],
      ['2026-01-12', 40],
      ['2026-02-14', 60],
      ['2026-03-03', 200],
      ['2026-03-15', 50],
      ['2026-04-06', 20],
    ])
    for (const checkDay of ['2026-03-10', '2026-04-10']) {
      const sorted = [anchor(checkDay, 1000)]
      const bound = periodBalanceLowerBound(
        [{ id: EVERYDAY, starting_balance: 0, starting_date: null }],
        anchorsByAccount(sorted),
        '2026-02-28',
        '2026-03-31'
      )
      expect(bound).toBe('2026-02-28')
      // What the dashboards query: the rows after the bound, up to the month's end.
      const bounded = rows.filter((r) => r.date > bound! && r.date <= '2026-03-31')
      expect(month(sorted, effectsOf(bounded), 0, 'mar')).toBe(
        month(sorted, effectsOf(rows), 0, 'mar')
      )
      expect(month(sorted, effectsOf(rows), 0, 'mar')).toBe(-250)
    }
  })

  it('says which accounts work back', () => {
    const none = { starting_balance: 0, starting_date: null }
    expect(worksBackFromFirstCheck(none, TYPED)).toBe(true)
    expect(worksBackFromFirstCheck({ starting_balance: null, starting_date: '' }, TYPED)).toBe(true)
    expect(worksBackFromFirstCheck({ starting_balance: 500, starting_date: null }, TYPED)).toBe(
      false
    )
    expect(
      worksBackFromFirstCheck({ starting_balance: 0, starting_date: '2026-01-01' }, TYPED)
    ).toBe(false)
    expect(worksBackFromFirstCheck(none, [])).toBe(false)
    expect(
      worksBackFromFirstCheck(none, [
        anchor('2026-02-01', 1200, { source: 'migrated' }),
        anchor('2026-03-10', 1000, { id: 2 }),
      ])
    ).toBe(false)
    const account = { id: EVERYDAY, currency: 'EUR', starting_balance: 0, starting_date: null }
    expect(anchorReport(account, [anchor('2026-03-10', 1000)], MARCH).works_back_from).toBe(
      '2026-03-10'
    )
    expect(
      anchorReport({ ...account, starting_balance: 500 }, [anchor('2026-03-10', 1000)], MARCH)
    ).toMatchObject({ works_back_from: null })
  })
})

describe('an opening day and balance for an account that works back', () => {
  const account = { id: EVERYDAY, currency: 'EUR', starting_balance: 0, starting_date: null }
  // 30.00 in January, before the opening; 100.00 in February and 200.00 in March, after it.
  const ROWS = effectsOf(
    spend([
      ['2026-01-20', 30],
      ['2026-02-05', 100],
      ['2026-03-03', 200],
      ['2026-03-15', 50],
    ])
  )
  const checks = [anchor('2026-03-10', 1000)]

  it('reads the day, the balance and the day of the balance, which is the opening day unless given', () => {
    expect(checkOpening({ as_of_date: '2026-02-01', balance: '1290.00' })).toEqual({
      ok: true,
      value: { as_of_date: '2026-02-01', balance: 1290, balance_date: '2026-02-01' },
    })
    expect(
      checkOpening({ as_of_date: '2026-02-01', balance: 1000, balance_date: '2026-03-10' })
    ).toEqual({
      ok: true,
      value: { as_of_date: '2026-02-01', balance: 1000, balance_date: '2026-03-10' },
    })
    const refused = checkOpening({
      as_of_date: '2026-02-30',
      balance: 'lots',
      balance_date: 'soon',
    })
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(Object.keys(refused.fields).sort()).toEqual(['as_of_date', 'balance', 'balance_date'])
    }
    const early = checkOpening({ as_of_date: '2026-02-01', balance: 1, balance_date: '2026-01-31' })
    expect(early.ok).toBe(false)
    if (!early.ok) expect(early.fields.balance_date).toMatch(/opening day or a later one/)
  })

  it('opens on the day with its balance, and the first check gets its drift and rows', () => {
    const planned = planOpening(
      account,
      checks,
      { as_of_date: '2026-02-01', balance: 1290, balance_date: '2026-02-01' },
      ROWS,
      NOW
    )
    expect(planned.ok).toBe(true)
    if (!planned.ok) return
    expect(planned.plan.opening).toEqual({ as_of_date: '2026-02-01', balance: 1290 })
    // 1290.00 less 100.00 and 200.00 is 990.00; the check says 1000.00.
    expect(planned.plan.first).toMatchObject({
      id: 1,
      drift_at_save: 10,
      rows_at_save: 2,
      rows_from: '2026-02-01',
    })
    expect(planned.plan.starting).toEqual({ starting_balance: 1290, starting_date: '2026-02-01' })
    expect(planned.plan.anchors.map((a) => [a.as_of_date, a.source])).toEqual([
      ['2026-02-01', 'migrated'],
      ['2026-03-10', 'you'],
    ])
    expect(worksBackFromFirstCheck(planned.plan.starting, planned.plan.anchors)).toBe(false)
  })

  it('works the opening back from a balance on a later day', () => {
    const planned = planOpening(
      account,
      checks,
      { as_of_date: '2026-02-01', balance: 1000, balance_date: '2026-03-10' },
      ROWS,
      NOW
    )
    expect(planned.ok).toBe(true)
    if (!planned.ok) return
    expect(planned.plan.opening).toEqual({ as_of_date: '2026-02-01', balance: 1300 })
    expect(planned.plan.first).toMatchObject({ drift_at_save: 0, rows_at_save: 2 })
    // From the opening day on, the account adds up; the January row is history.
    const after = planned.plan.anchors
    expect(balanceAsOf(after, ROWS, 1300, '2026-01-31', '2026-02-01')).toBe(1300)
    expect(balanceAsOf(after, ROWS, 1300, '2026-02-28', '2026-02-01')).toBe(1200)
  })

  it('refuses a second opening, a day on or after the first check, and a balance after it', () => {
    const refused = (sorted: StoredAnchor[], input: Parameters<typeof planOpening>[2]) => {
      const planned = planOpening(account, sorted, input, ROWS, NOW)
      return planned.ok ? null : planned.fields
    }
    const input = { as_of_date: '2026-02-01', balance: 1290, balance_date: '2026-02-01' }
    expect(
      refused([anchor('2026-01-01', 0, { id: 2, source: 'migrated' }), ...checks], input)
    ).toEqual({ opening: expect.stringMatching(/already has an opening balance/) })
    expect(refused([], input)).toEqual({ opening: expect.stringMatching(/balance check first/) })
    expect(refused(checks, { ...input, as_of_date: '2026-03-10' })).toEqual({
      as_of_date: expect.stringMatching(/before its first balance check/),
    })
    expect(refused(checks, { ...input, balance_date: '2026-03-11' })).toEqual({
      balance_date: expect.stringMatching(/up to its first balance check/),
    })
  })
})
