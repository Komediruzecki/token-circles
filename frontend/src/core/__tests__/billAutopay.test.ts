/**
 * Autopay records the payment (shared/billAutopay.ts), the rule both runtimes run after the
 * payments matcher: which bill dates get an expense and an `autopay` row on a given day, and which
 * are left alone. Invented bills and amounts throughout.
 */
import { describe, expect, it } from 'vitest'
import {
  autopayAnswer,
  autopayAsks,
  autopayOn,
  autopayPlan,
  autopayStart,
  autopayToRecord,
} from '../../../../shared/billAutopay'
import type { AutopayBill, AutopayPayment, ImportedDays } from '../../../../shared/billAutopay'

function bill(fields: Partial<AutopayBill> = {}): AutopayBill {
  return {
    id: 1,
    amount: 9.99,
    frequency: 'monthly',
    due_date: '2026-01-15',
    last_paid_date: null,
    is_active: 1,
    autopay: 1,
    autopay_through: '2026-01-01',
    ...fields,
  }
}

const record = (today: string, bills: AutopayBill[], payments: AutopayPayment[] = []) =>
  autopayToRecord({ bills, payments, today })

describe('the date autopay records', () => {
  it('is the open date, on the day it is due and after, with the bill amount', () => {
    expect(record('2026-11-14', [bill()])).toEqual([])
    const due = {
      bill_id: 1,
      occurrence: '2026-11-15',
      amount: 9.99,
      paid_date: '2026-11-15',
    }
    expect(record('2026-11-15', [bill()])).toEqual([due])
    expect(record('2026-11-20', [bill({ amount: -9.99 })])).toEqual([due])
  })

  it('is no older than the charge window: 10 days for a monthly bill, 3 for a weekly one', () => {
    expect(record('2026-11-25', [bill()])).toHaveLength(1)
    expect(record('2026-11-26', [bill()])).toEqual([])
    const weekly = bill({ frequency: 'weekly', due_date: '2026-11-02' })
    expect(record('2026-11-19', [weekly])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-16' }),
    ])
    expect(record('2026-11-20', [weekly])).toEqual([])
    // A daily bill takes the day itself.
    expect(record('2026-11-20', [bill({ frequency: 'daily', due_date: '2026-11-01' })])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-20' }),
    ])
  })

  it('with none recorded yet, is no date before today: autopay starts from the day before', () => {
    // A bill that had autopay on before migration 0056, or restored from a file made before it.
    expect(record('2026-11-16', [bill({ autopay_through: null })])).toEqual([])
    expect(record('2026-11-15', [bill({ autopay_through: null })])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-15' }),
    ])
  })

  it('is later than the last date autopay recorded', () => {
    expect(record('2026-11-16', [bill({ autopay_through: '2026-11-15' })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay_through: '2026-10-15' })])).toHaveLength(1)
  })

  it('is none for a bill paid up, or with a payment filed under the date', () => {
    expect(record('2026-11-16', [bill({ last_paid_date: '2026-11-03' })])).toEqual([])
    // Filed under the date but counted as paid before its period began: the bill's paid date is
    // behind it, and the date is paid all the same.
    const early = bill({ last_paid_date: '2026-10-30' })
    expect(record('2026-11-16', [early], [{ bill_id: 1, occurrence: '2026-11-15' }])).toEqual([])
    // Another bill's payment does not count.
    expect(record('2026-11-16', [early], [{ bill_id: 2, occurrence: '2026-11-15' }])).toHaveLength(
      1
    )
  })

  it('is none for a bill with autopay off, a paused one, or one not due yet', () => {
    expect(record('2026-11-16', [bill({ autopay: 0 })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay: false })])).toEqual([])
    expect(record('2026-11-16', [bill({ is_active: 0 })])).toEqual([])
    expect(record('2026-11-16', [bill({ due_date: '2026-12-15' })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay: true, is_active: true })])).toHaveLength(1)
  })

  it("is last month's date after the month turns, while the charge window lasts", () => {
    // Due on the 31st: 30 November in November. Nobody read the bills that day.
    const late = bill({ due_date: '2026-01-31' })
    const november = expect.objectContaining({ occurrence: '2026-11-30', paid_date: '2026-11-30' })
    expect(record('2026-12-01', [late])).toEqual([november])
    expect(record('2026-12-10', [late])).toEqual([november])
    expect(record('2026-12-11', [late])).toEqual([])
    // Paid in its month, or filed under a later date (Mark paid on 2 December files under 31
    // December), it is paid.
    expect(
      record('2026-12-01', [bill({ due_date: '2026-01-31', last_paid_date: '2026-11-29' })])
    ).toEqual([])
    expect(record('2026-12-02', [late], [{ bill_id: 1, occurrence: '2026-12-31' }])).toEqual([])
    // A first due date still ahead: nothing.
    expect(record('2026-12-01', [bill({ due_date: '2026-12-31' })])).toEqual([])
  })

  it("files a yearly bill's payment under its anniversary", () => {
    const yearly = bill({ frequency: 'yearly', due_date: '2025-11-10' })
    expect(record('2026-11-12', [yearly])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-10', paid_date: '2026-11-10' }),
    ])
    expect(record('2026-12-11', [yearly])).toEqual([])
  })
})

describe('autopay where the person imports', () => {
  const imports = (byAccount: [number, string][], profile: string | null = null): ImportedDays => ({
    byAccount: new Map(byAccount),
    profile:
      profile ??
      byAccount
        .map(([, day]) => day)
        .sort()
        .at(-1) ??
      null,
  })
  const plan = (today: string, b: AutopayBill, imported: ImportedDays) =>
    autopayPlan({ bills: [b], payments: [], today, imported })
  const onEveryday = bill({ account_id: 7 })

  it("records nothing on an account that imports: the bank's line is the payment", () => {
    // Imports reach the date: settled.
    expect(plan('2026-11-16', onEveryday, imports([[7, '2026-11-15']]))).toEqual({
      records: [],
      asks: [],
    })
    // Imports stop short of it, and its month is not over: wait.
    expect(plan('2026-11-16', onEveryday, imports([[7, '2026-11-10']]))).toEqual({
      records: [],
      asks: [],
    })
  })

  it("asks once the date's month has ended and its charge window has passed", () => {
    const ask = { bill_id: 1, occurrence: '2026-11-15', amount: 9.99 }
    // The month's last day: not over yet.
    expect(plan('2026-11-30', onEveryday, imports([[7, '2026-11-10']])).asks).toEqual([])
    expect(plan('2026-12-01', onEveryday, imports([[7, '2026-11-10']]))).toEqual({
      records: [],
      asks: [ask],
    })
    // Due on the 28th: the month is over on 1 December, its window (10 days) on 9 December.
    const late = bill({ account_id: 7, due_date: '2026-01-28' })
    expect(plan('2026-12-08', late, imports([[7, '2026-11-10']])).asks).toEqual([])
    expect(plan('2026-12-09', late, imports([[7, '2026-11-10']])).asks).toEqual([
      expect.objectContaining({ occurrence: '2026-11-28' }),
    ])
    // Once an import covers the date, it stops.
    expect(plan('2026-12-03', onEveryday, imports([[7, '2026-11-20']])).asks).toEqual([])
    // A payment on the date answers it.
    expect(
      autopayPlan({
        bills: [onEveryday],
        payments: [{ bill_id: 1, occurrence: '2026-11-15' }],
        today: '2026-12-01',
        imported: imports([[7, '2026-11-10']]),
      }).asks
    ).toEqual([])
  })

  it('asks about every unpaid date after the last one autopay recorded, up to three months back', () => {
    // A bill that names no account, on a profile that imports: nothing covers its dates. On 20
    // December, 15 October and November are asked about; 15 December's month is not over, and 15
    // September is more than three months back.
    const asks = plan('2026-12-20', bill(), imports([[8, '2026-12-19']])).asks
    expect(asks.map((a) => a.occurrence)).toEqual(['2026-11-15', '2026-10-15'])
    // Still asked after the bill's next date has come.
    expect(
      plan('2027-01-16', bill(), imports([[8, '2027-01-15']])).asks.map((a) => a.occurrence)
    ).toEqual(['2026-12-15', '2026-11-15'])
    // Not before the last date autopay recorded, and not a date with a payment.
    expect(
      autopayPlan({
        bills: [bill({ autopay_through: '2026-10-15' })],
        payments: [{ bill_id: 1, occurrence: '2026-11-15' }],
        today: '2026-12-20',
        imported: imports([[8, '2026-12-19']]),
      }).asks
    ).toEqual([])
  })

  it("records on an account kept by hand, though another of the profile's imports", () => {
    expect(plan('2026-11-16', onEveryday, imports([[8, '2026-11-15']])).records).toEqual([
      expect.objectContaining({ occurrence: '2026-11-15' }),
    ])
  })

  it('asks about at most the latest three open dates, and the newest says how many more', () => {
    // A daily bill that names no account, recorded up to 20 November, on a profile that imports.
    // On 5 December, 21 to 30 November are open: ten dates. December's month is not over.
    const daily = bill({
      frequency: 'daily',
      due_date: '2026-11-01',
      autopay_through: '2026-11-20',
    })
    expect(plan('2026-12-05', daily, imports([[8, '2026-12-04']])).asks).toEqual([
      { bill_id: 1, occurrence: '2026-11-30', amount: 9.99, more: 7 },
      { bill_id: 1, occurrence: '2026-11-29', amount: 9.99 },
      { bill_id: 1, occurrence: '2026-11-28', amount: 9.99 },
    ])
    // Three or fewer: no count.
    expect(
      plan('2026-12-05', { ...daily, autopay_through: '2026-11-27' }, imports([[8, '2026-12-04']]))
        .asks
    ).toEqual([
      { bill_id: 1, occurrence: '2026-11-30', amount: 9.99 },
      { bill_id: 1, occurrence: '2026-11-29', amount: 9.99 },
      { bill_id: 1, occurrence: '2026-11-28', amount: 9.99 },
    ])
  })

  it('counts an import older than a period and its grace as none: the account is kept by hand', () => {
    // Everyday's last import, 30 September, is more than 36 days before 16 November.
    expect(plan('2026-11-16', onEveryday, imports([[7, '2026-09-30']])).records).toEqual([
      expect.objectContaining({ occurrence: '2026-11-15' }),
    ])
    // 36 days back still counts.
    expect(plan('2026-11-16', onEveryday, imports([[7, '2026-10-11']])).records).toEqual([])
    // So for a bill that names no account, on a profile whose imports stopped long ago.
    expect(plan('2026-11-16', bill(), imports([[8, '2026-09-30']])).records).toHaveLength(1)
  })

  it("asks about no date older than the bill's latest payment", () => {
    // 1 December is paid outside the app: 15 October and November are history.
    expect(
      autopayPlan({
        bills: [bill({ due_date: '2026-01-01' })],
        payments: [{ bill_id: 1, occurrence: '2026-12-01' }],
        today: '2026-12-20',
        imported: imports([[8, '2026-12-19']]),
      }).asks
    ).toEqual([])
  })

  it('takes an answer for the oldest date asked only', () => {
    const input = { payments: [], today: '2026-12-20', imported: imports([[8, '2026-12-19']]) }
    expect(autopayAsks(bill(), '2026-10-15', input)).toBe(true)
    expect(autopayAsks(bill(), '2026-11-15', input)).toBe(false)
    expect(autopayAsks(bill(), '2026-09-15', input)).toBe(false)
  })

  it('on a profile that imports, a bill that names no account is never recorded, and asks', () => {
    expect(plan('2026-11-16', bill(), imports([[8, '2026-11-15']])).records).toEqual([])
    expect(plan('2026-11-16', bill(), imports([])).records).toHaveLength(1)
    // Imports reach past its date on another account: which line pays it is not known, so once
    // its month is over and its window has passed, it asks.
    const since = bill({ autopay_through: '2026-10-31' })
    expect(plan('2026-12-01', since, imports([[8, '2026-11-30']])).asks).toEqual([
      { bill_id: 1, occurrence: '2026-11-15', amount: 9.99 },
    ])
    // A payment on the date answers it.
    expect(
      autopayPlan({
        bills: [since],
        payments: [{ bill_id: 1, occurrence: '2026-11-15' }],
        today: '2026-12-01',
        imported: imports([[8, '2026-11-30']]),
      }).asks
    ).toEqual([])
  })
})

describe('an answer to autopay', () => {
  it('names a date, and adds the payment unless it says not to', () => {
    expect(autopayAnswer({ occurrence: '2026-11-15' })).toEqual({
      occurrence: '2026-11-15',
      add: true,
    })
    expect(autopayAnswer({ occurrence: '2026-11-15', add: false })).toEqual({
      occurrence: '2026-11-15',
      add: false,
    })
    expect(autopayAnswer({ occurrence: '15 Nov' })).toBeNull()
    expect(autopayAnswer({ occurrence: '2026-11-15', add: 'yes' })).toBeNull()
    expect(autopayAnswer(null)).toBeNull()
  })
})

describe('autopay switches', () => {
  it('reads 1 and true as on, and a paused bill as off', () => {
    expect(autopayOn({ autopay: 1, is_active: 1 })).toBe(true)
    expect(autopayOn({ autopay: true })).toBe(true)
    expect(autopayOn({ autopay: 1, is_active: false })).toBe(false)
    expect(autopayOn({ autopay: null, is_active: 1 })).toBe(false)
  })

  it("starts a bill from before autopay recorded on the day before today's", () => {
    expect(autopayStart('2026-03-01')).toBe('2026-02-28')
  })
})
