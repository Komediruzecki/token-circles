/**
 * The raw fingerprint (shared/transactionSources.ts): a row is matched first as the source gave
 * it, every cell, so a new mapping or an edit in the app does not make it new; identical lines are
 * told apart by their occurrence in the file. The key (date, description, currency, Means of
 * Payment, amount) stays the second matcher, for a source whose line is not the row's own: one
 * more identical line is a new row. Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { planImport } from '../../../../shared/importPlan'
import {
  normalizeRawCell,
  rawFingerprint,
  rawOccurrences,
  rawOccurrencesOf,
} from '../../../../shared/transactionSources'
import type {
  ExistingImportSource,
  ExistingImportTransaction,
  ImportPlan,
  ImportPlanOptions,
  ImportRowFields,
} from '../../../../shared/importPlan'

describe('a cell as the fingerprint reads it', () => {
  it('trims white space and makes each run of it one space', () => {
    expect(normalizeRawCell('  Bakery \t on  the\ncorner ')).toBe('Bakery on the corner')
  })

  it('writes a number one way, in either style', () => {
    for (const cell of ['1.234,56', '1,234.56', '1234.56', '1234,56', '1 234,56', "1'234.56"]) {
      expect(normalizeRawCell(cell), cell).toBe('1234.56')
    }
    expect(normalizeRawCell('-3,80')).toBe('-3.8')
    expect(normalizeRawCell('-3.80')).toBe('-3.8')
    expect(normalizeRawCell(-3.8)).toBe('-3.8')
    expect(normalizeRawCell('+15')).toBe('15')
    expect(normalizeRawCell('0,00')).toBe('0')
    expect(normalizeRawCell('-0.00')).toBe('0')
  })

  it('leaves text that only looks like a number as it is', () => {
    expect(normalizeRawCell('05.10.2026')).toBe('05.10.2026')
    expect(normalizeRawCell('2026-05-01')).toBe('2026-05-01')
    expect(normalizeRawCell('007')).toBe('007')
    expect(normalizeRawCell('12,3456,7')).toBe('12,3456,7')
    expect(normalizeRawCell('EUR')).toBe('EUR')
    expect(normalizeRawCell(null)).toBe('')
  })
})

describe('the fingerprint of a row', () => {
  it('is the same for a row written with other spacing or number style', () => {
    const one = rawFingerprint([' 2026-05-01 ', 'Bakery  Ltd', '-3,80', 'Everyday'])
    expect(one).toMatch(/^r1:[0-9a-f]{28}$/)
    expect(rawFingerprint(['2026-05-01', 'Bakery Ltd', '-3.80', 'Everyday'])).toBe(one)
    expect(rawFingerprint(['2026-05-01', 'Bakery Ltd', '-3.80', 'Everyday', '', ' '])).toBe(one)
  })

  it('changes with any cell, and with where a cell stands', () => {
    const one = rawFingerprint(['2026-05-01', 'Bakery Ltd', '-3.80', 'Everyday'])
    expect(rawFingerprint(['2026-05-01', 'Bakery Ltd', '-3.81', 'Everyday'])).not.toBe(one)
    expect(rawFingerprint(['2026-05-01', 'Everyday', '-3.80', 'Bakery Ltd'])).not.toBe(one)
    expect(rawFingerprint(['2026-05-01', 'Bakery Ltd', '-3.80', 'Everyday', 'x'])).not.toBe(one)
  })

  it('is none for a row with no cells', () => {
    expect(rawFingerprint(null)).toBeNull()
    expect(rawFingerprint([])).toBeNull()
    expect(rawFingerprint(['', '  '])).toBeNull()
  })

  it('numbers identical lines 1, 2, 3 in file order', () => {
    expect(rawOccurrences(['a', 'b', 'a', null, 'a', 'b'])).toEqual([1, 1, 2, null, 3, 2])
    const parking = ['2026-05-04', 'Parking', '-1.50']
    expect(rawOccurrencesOf([parking, ['2026-05-04', 'Bus', '-2'], [...parking]])).toEqual([
      1, 1, 2,
    ])
  })
})

describe('matching by the raw fingerprint', () => {
  const EVERYDAY = 1
  const CARD = 2
  /** Columns: date, payee, memo, amount, account. */
  const BY_PAYEE = { date: 0, description: 1, amount: 3, means_of_payment: 4 }
  const BY_MEMO = { ...BY_PAYEE, description: 2 }
  const FILE = [
    ['2026-05-01', 'Bakery Ltd', 'Morning bread', '-3.80', 'Everyday'],
    ['2026-05-02', 'City Transit', 'Bus ticket', '-2.10', 'Everyday'],
  ]
  const PARKING = ['2026-05-04', 'Garage One', 'Parking', '-1.50', 'Everyday']

  const read = (rows: string[][], mapping: Record<string, number>): ImportRowFields[] =>
    rows.map((cells) =>
      Object.fromEntries(Object.entries(mapping).map(([field, column]) => [field, cells[column]]))
    )

  const planOf = (
    rows: string[][],
    mapping: Record<string, number>,
    stored: { transactions: ExistingImportTransaction[]; sources: ExistingImportSource[] } = {
      transactions: [],
      sources: [],
    },
    options: Partial<ImportPlanOptions> = {}
  ) =>
    planImport(
      read(rows, mapping),
      {
        accounts: [
          { id: EVERYDAY, name: 'Everyday' },
          { id: CARD, name: 'Card' },
        ],
        categories: [],
        transactions: stored.transactions,
        sources: stored.sources,
      },
      {
        today: '2026-12-13',
        defaultCurrency: 'EUR',
        preview: true,
        noMeansOfPayment: 'credit-destination',
        rawRows: rows,
        ...options,
      }
    )

  /** What an import of `plan` stores: each row's transaction, and its source as planned. */
  const store = (
    plan: ImportPlan,
    over: Partial<ExistingImportSource> = {}
  ): { transactions: ExistingImportTransaction[]; sources: ExistingImportSource[] } => ({
    transactions: plan.rows.map((r, i) => ({
      id: 100 + i,
      date: r.date,
      description: r.description,
      amount: r.amount,
      type: r.type,
      currency: r.currency,
      account_id: r.account && 'id' in r.account ? r.account.id : null,
      imported: true,
      means_of_payment: r.meansOfPayment,
    })),
    sources: plan.rows.map((r, i) => ({
      id: 1 + i,
      transaction_id: 100 + i,
      kind: 'csv',
      source_ref: null,
      external_id: r.source.externalId,
      posted_date: r.source.postedDate,
      raw_amount: r.source.rawAmount,
      raw_currency: r.source.rawCurrency,
      raw_description: r.source.rawDescription,
      raw_account: r.source.rawAccount,
      raw_fingerprint: r.source.rawFingerprint,
      occurrence: r.source.occurrence,
      state: r.source.state,
      status: 'active',
      ...over,
    })),
  })

  it('gives each planned source the fingerprint and occurrence of its row', () => {
    const plan = planOf([...FILE, PARKING, PARKING], BY_PAYEE)
    expect(plan.rows.map((r) => r.source.rawFingerprint)).toEqual(
      [...FILE, PARKING, PARKING].map((cells) => rawFingerprint(cells))
    )
    expect(plan.rows.map((r) => r.source.occurrence)).toEqual([1, 1, 1, 2])
    expect(JSON.parse(plan.rows[2].source.rawRow)).toEqual(PARKING)
  })

  it('finds the rows of a file read again with a new mapping', () => {
    const first = planOf(FILE, BY_PAYEE)
    const again = planOf(FILE, BY_MEMO, store(first))
    expect(again.duplicates).toEqual([0, 1])
    expect(again.rows).toEqual([])
    // The key alone, which reads the description the new mapping gives, finds neither.
    const keyOnly = planOf(FILE, BY_MEMO, store(first, { raw_fingerprint: null, occurrence: null }))
    expect(keyOnly.duplicates).toEqual([])
    expect(keyOnly.rows).toHaveLength(2)
  })

  it('imports two identical lines twice, and finds each again under a new mapping', () => {
    const file = [...FILE, PARKING, PARKING]
    const first = planOf(file, BY_PAYEE)
    expect(first.rows).toHaveLength(4)
    const again = planOf(file, BY_MEMO, store(first))
    expect(again.duplicates).toEqual([0, 1, 2, 3])
    expect(again.rows).toEqual([])
  })

  it('matches by the raw row before the key, so a new line never takes the source of an old one', () => {
    // Two coffees on one day read alike by the key; the time column tells them apart. The noon one
    // was imported before; the morning one is new, and comes first in the file.
    const morning = ['2026-05-06 08:10', 'Coffee', 'Coffee', '-2.40', 'Everyday']
    const noon = ['2026-05-06 12:30', 'Coffee', 'Coffee', '-2.40', 'Everyday']
    const stored = store(planOf([noon], BY_PAYEE))

    const result = planOf([morning, noon], BY_PAYEE, stored)
    expect(result.duplicates).toEqual([1])
    expect(result.rows.map((r) => r.index)).toEqual([0])
    // By the key alone the morning line takes the noon line's source, and the noon line comes in.
    const keyOnly = planOf([morning, noon], BY_PAYEE, {
      ...stored,
      sources: stored.sources.map((s) => ({ ...s, raw_fingerprint: null, occurrence: null })),
    })
    expect(keyOnly.duplicates).toEqual([0])
    expect(keyOnly.rows.map((r) => r.index)).toEqual([1])
  })

  it('finds a row whose file gained a column by its key', () => {
    const first = planOf(FILE, BY_PAYEE)
    const wider = FILE.map((cells) => [...cells, 'Imported in May'])
    expect(rawFingerprint(wider[0])).not.toBe(first.rows[0].source.rawFingerprint)
    const again = planOf(wider, BY_PAYEE, store(first))
    expect(again.duplicates).toEqual([0, 1])
    expect(again.rows).toEqual([])
  })

  it('finds a row with a backfilled source, which has no fingerprint, by its key', () => {
    const first = planOf(FILE, BY_PAYEE)
    const backfilled = store(first, { kind: 'backfill', raw_fingerprint: null, occurrence: null })
    const again = planOf(FILE, BY_PAYEE, backfilled)
    expect(again.duplicates).toEqual([0, 1])
    expect(again.rows).toEqual([])
  })

  it('takes one more identical line as a new row, not a stored copy found by its key', () => {
    // Line 1 of three identical lines was imported; line 3 is then picked on its own.
    const first = planOf([PARKING], BY_PAYEE)
    const third = planOf([PARKING], BY_PAYEE, store(first), { occurrences: [3] })
    expect(third.duplicates).toEqual([])
    expect(third.rows.map((r) => r.source.occurrence)).toEqual([3])
    // A source with no fingerprint, as a backfilled one, is still found by its key.
    const backfilled = store(first, { kind: 'backfill', raw_fingerprint: null, occurrence: null })
    expect(planOf([PARKING], BY_PAYEE, backfilled, { occurrences: [3] }).duplicates).toEqual([0])
  })

  it("counts a line's occurrence over the whole file, so a line left out shifts nothing", () => {
    // The second of two identical lines was picked on its own, then deleted in the app.
    const picked = planOf([PARKING], BY_PAYEE, undefined, { occurrences: [2] })
    expect(picked.rows[0].source.occurrence).toBe(2)
    const deleted = store(picked, { transaction_id: null, status: 'deleted' })
    deleted.transactions = []

    const whole = planOf([PARKING, PARKING], BY_PAYEE, deleted)
    // The first line was never imported; the second stays deleted.
    expect(whole.rows.map((r) => r.index)).toEqual([0])
    expect(whole.issues.map((i) => [i.kind, i.rows])).toEqual([['deleted_before', [1]]])
  })

  it('counts over the rows sent when the occurrences sent do not fit them', () => {
    const plan = planOf([PARKING, PARKING], BY_PAYEE, undefined, { occurrences: [2] })
    expect(plan.rows.map((r) => r.source.occurrence)).toEqual([1, 2])
    const bad = planOf([PARKING, PARKING], BY_PAYEE, undefined, { occurrences: [0, 'x'] })
    expect(bad.rows.map((r) => r.source.occurrence)).toEqual([1, 2])
  })

  it('fingerprints the line a row was read from where the caller sends one', () => {
    const line = ['Card Payment', '2026-05-07 09:12:44', 'Corner shop', '-4.20', 'COMPLETED']
    const plan = planOf([FILE[0]], BY_PAYEE, undefined, { sourceRows: [line] })
    expect(plan.rows[0].source.rawFingerprint).toBe(rawFingerprint(line))
    expect(JSON.parse(plan.rows[0].source.rawRow)).toEqual(line)
  })

  it("matches a statement's line only to a source of the same account", () => {
    // Two accounts at one bank charge the same fee on the same day: their lines are the same.
    const fee = ['Fee', '2026-05-31', 'Monthly fee', '-2.00']
    const canonical = (account: string) => [['2026-05-31', 'Monthly fee', '', '-2.00', account]]
    const statement: Partial<ImportPlanOptions> = {
      source: { kind: 'csv', ref: null, statement: true },
    }
    const everyday = planOf(canonical('Everyday'), BY_PAYEE, undefined, {
      ...statement,
      sourceRows: [fee],
    })
    const stored = store(everyday)

    const card = planOf(canonical('Card'), BY_PAYEE, stored, { ...statement, sourceRows: [fee] })
    expect(card.duplicates).toEqual([])
    expect(card.rows).toHaveLength(1)
    const again = planOf(canonical('Everyday'), BY_PAYEE, stored, {
      ...statement,
      sourceRows: [fee],
    })
    expect(again.duplicates).toEqual([0])
  })

  it("gives a booked row's source the booked line's fingerprint", () => {
    const WITH_STATE = { ...BY_PAYEE, state: 5 }
    const pending = ['2026-05-10', 'Hotel', 'Deposit', '-80.00', 'Everyday', 'pending']
    const booked = ['2026-05-13', 'Hotel', 'Deposit', '-84.50', 'Everyday', 'booked']
    const first = planOf([pending], WITH_STATE)
    const result = planOf([booked], WITH_STATE, store(first))
    expect(result.booked).toEqual([0])
    expect(result.sourceUpdates).toHaveLength(1)
    expect(result.sourceUpdates[0]).toMatchObject({
      rawFingerprint: rawFingerprint(booked),
      occurrence: 1,
    })
  })

  it("books no pending source whose line is the booked row's own", () => {
    // A source keeps the state it was read with. This one was read as pending under an earlier
    // mapping; the same line now reads as booked, and comes as the second of two.
    const WITH_STATE = { ...BY_PAYEE, state: 5 }
    const line = ['2026-05-10', 'Hotel', 'Deposit', '-80.00', 'Everyday', 'booked']
    const stored = store(planOf([line], WITH_STATE), { state: 'pending' })
    const second = planOf([line], WITH_STATE, stored, { occurrences: [2] })
    expect(second.booked).toEqual([])
    expect(second.duplicates).toEqual([])
    expect(second.rows.map((r) => r.source.occurrence)).toEqual([2])
  })

  it('takes a line from a day cut in two for one that reads alike: a known limit', () => {
    // Two coffees on one day, at 09:00 and 15:00, come in two exports, the first cut inside the
    // day. Their lines differ by the time, so the raw match finds neither; the key reads only the
    // day, so the 15:00 line takes the 09:00 line's source, as it did before sources. Exports of
    // whole days avoid it, and the bank's own ids, where a source gives them, tell the two apart.
    const line = (time: string) => [
      'Card Payment',
      `2026-05-08 ${time}`,
      'Coffee Bar',
      '-3.00',
      'COMPLETED',
    ]
    const coffee = ['2026-05-08', 'Coffee Bar', '', '-3.00', 'Everyday']
    const morning = planOf([coffee], BY_PAYEE, undefined, { sourceRows: [line('09:00:00')] })
    const afternoon = planOf([coffee], BY_PAYEE, store(morning), {
      sourceRows: [line('15:00:00')],
    })
    expect(afternoon.duplicates).toEqual([0])
    expect(afternoon.rows).toEqual([])

    const BY_ID = { ...BY_PAYEE, external_id: 5 }
    const morningById = planOf([[...coffee, 'tx-0900']], BY_ID, undefined, {
      sourceRows: [line('09:00:00')],
    })
    const afternoonById = planOf([[...coffee, 'tx-1500']], BY_ID, store(morningById), {
      sourceRows: [line('15:00:00')],
    })
    expect(afternoonById.duplicates).toEqual([])
    expect(afternoonById.rows).toHaveLength(1)
  })
})
