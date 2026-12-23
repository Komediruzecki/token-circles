/**
 * Rows a person changed in their sheet after an import brought them in (shared/editedRows.ts):
 * which row stands for which earlier line, and when a missing line only belongs to another sheet.
 * Every payment is invented.
 */
import { describe, expect, it } from 'vitest'
import {
  changedColumns,
  changedPart,
  EDIT_DAYS,
  editedRows,
  readEditsRequest,
} from '../../../../shared/editedRows'
import type { SettledRow, SheetLine, StoredLine, UnknownRow } from '../../../../shared/editedRows'

const LINE: SheetLine = {
  date: '2026-03-10',
  description: 'bakery',
  currency: 'EUR',
  amount: 3.4,
  account: 'checking',
  type: 'expense',
  category: 'groceries',
  move: false,
}

let ids = 0
const stored = (over: Partial<StoredLine> = {}): StoredLine => ({
  ...LINE,
  id: ++ids,
  group: 'import-1',
  read: 'import-1',
  place: null,
  seen: false,
  ...over,
})
/** Lines the sheet still has, from the first of the month, in the account given. */
const company = (count: number, over: Partial<StoredLine> = {}): StoredLine[] =>
  Array.from({ length: count }, (_, i) =>
    stored({ seen: true, date: '2026-03-01', description: `kept ${i}`, place: i + 1, ...over })
  )
const row = (over: Partial<UnknownRow> = {}): UnknownRow => ({
  ...LINE,
  index: 90,
  place: 91,
  ...over,
})
const pairs = (lines: StoredLine[], rows: UnknownRow[], settled: SettledRow[] = []) =>
  editedRows(lines, rows, settled).map(({ id, index, changed }) => [id, index, changed])

describe('changedPart', () => {
  it('names the one thing that differs', () => {
    expect(changedPart(LINE, { ...LINE, date: '2026-03-09' })).toBe('date')
    expect(changedPart(LINE, { ...LINE, amount: 4.3 })).toBe('amount')
    expect(changedPart(LINE, { ...LINE, description: 'pekara' })).toBe('description')
    expect(changedPart(LINE, { ...LINE, account: 'cash' })).toBe('account')
  })

  it('says nothing of a row that differs in none, or in more than one', () => {
    expect(changedPart(LINE, { ...LINE })).toBeNull()
    expect(changedPart(LINE, { ...LINE, date: '2026-03-09', amount: 4.3 })).toBeNull()
    expect(changedPart(LINE, { ...LINE, account: 'cash', description: 'pekara' })).toBeNull()
  })

  it('says nothing when the Type, the Category, the currency or the sign differ', () => {
    const moved = { ...LINE, date: '2026-03-09' }
    expect(changedPart(LINE, { ...moved, type: 'income' })).toBeNull()
    expect(changedPart(LINE, { ...moved, category: 'eating out' })).toBeNull()
    expect(changedPart(LINE, { ...moved, currency: 'USD' })).toBeNull()
    expect(changedPart(LINE, { ...moved, amount: -3.4 })).toBeNull()
  })

  it(`reads a date as moved up to ${EDIT_DAYS} days, over a month's end too`, () => {
    expect(changedPart(LINE, { ...LINE, date: '2026-03-15' })).toBe('date')
    expect(changedPart(LINE, { ...LINE, date: '2026-03-16' })).toBeNull()
    expect(changedPart({ ...LINE, date: '2026-02-27' }, { ...LINE, date: '2026-03-01' })).toBe(
      'date'
    )
    expect(changedPart({ ...LINE, date: 'soon' }, LINE)).toBeNull()
  })

  it("leaves a move's accounts alone, but not its date", () => {
    const move = { ...LINE, move: true, category: 'savings' }
    expect(changedPart(move, { ...move, account: 'cash' })).toBeNull()
    expect(changedPart(move, { ...move, date: '2026-03-11' })).toBe('date')
  })
})

describe('editedRows', () => {
  it('pairs a row with the line it replaced', () => {
    const gone = stored()
    expect(pairs([...company(3), gone], [row({ date: '2026-03-09' })])).toEqual([
      [gone.id, 90, 'date'],
    ])
    expect(pairs([...company(3), gone], [row({ amount: 4.3 })])).toEqual([[gone.id, 90, 'amount']])
    expect(pairs([...company(3), gone], [row({ description: 'pekara' })])).toEqual([
      [gone.id, 90, 'description'],
    ])
    expect(pairs([...company(3), gone], [row({ account: 'cash' })])).toEqual([
      [gone.id, 90, 'account'],
    ])
  })

  it('leaves a new payment new: the line it is like is still in the sheet', () => {
    expect(pairs(company(3, LINE), [row({ date: '2026-03-12' })])).toEqual([])
  })

  it('takes the line that stood in the row’s place, then the nearest one', () => {
    const near = stored({ date: '2026-03-10', place: 40 })
    const there = stored({ date: '2026-03-06', place: 91 })
    const moved = row({ date: '2026-03-09' })
    expect(pairs([...company(3), near, there], [moved])).toEqual([[there.id, 90, 'date']])
    expect(pairs([...company(3), near, { ...there, place: 12 }], [moved])).toEqual([
      [near.id, 90, 'date'],
    ])
  })

  it('pairs equal lines one for one, and brings a further row in', () => {
    const rides = [stored(), stored()]
    const next = [90, 91, 92].map((index) => row({ index, place: index + 1, date: '2026-03-11' }))
    expect(pairs([...company(3), ...rides], next)).toEqual([
      [rides[0]!.id, 90, 'date'],
      [rides[1]!.id, 91, 'date'],
    ])
  })

  it('pairs most of a sheet whose words were all written anew', () => {
    const before = Array.from({ length: 30 }, (_, i) =>
      stored({ description: `shop ${i} d.d.`, amount: 10 + i })
    )
    const after = before.map((line, i) =>
      row({ index: 10 + i, place: 11 + i, description: `Shop ${i}`, amount: line.amount })
    )
    expect(pairs([...company(2), ...before], after)).toHaveLength(30)
  })

  it('leaves another sheet’s lines out: this read has none of theirs', () => {
    const holiday = Array.from({ length: 5 }, (_, i) =>
      stored({ group: 'import-2', description: i === 0 ? 'bakery' : `gelato ${i}`, place: 50 + i })
    )
    expect(pairs([...company(3), ...holiday], [row({ date: '2026-03-12' })])).toEqual([])
    // One line of both sheets is not enough to say so either.
    const shared = stored({ group: 'import-2', seen: true, date: '2026-03-01' })
    expect(pairs([...company(3), shared, ...holiday], [row({ date: '2026-03-12' })])).toEqual([])
  })

  it('gives the row another sheet’s line had taken to the line of its own', () => {
    const holiday = Array.from({ length: 5 }, (_, i) =>
      stored({ group: 'import-2', description: i === 0 ? 'bakery' : `gelato ${i}` })
    )
    const own = stored({ date: '2026-03-07' })
    expect(pairs([...company(3), ...holiday, own], [row({ date: '2026-03-11' })])).toEqual([
      [own.id, 90, 'date'],
    ])
  })

  it('leaves last month out of a sheet that starts over', () => {
    const lastMonth = Array.from({ length: 20 }, (_, i) =>
      stored({ date: '2026-02-27', description: i === 0 ? 'bakery' : `old ${i}`, place: i + 1 })
    )
    expect(pairs([...company(4), ...lastMonth], [row({ date: '2026-03-02' })])).toEqual([])
  })

  it('leaves out an account the sheet no longer lists', () => {
    const cash = Array.from({ length: 8 }, (_, i) =>
      stored({ account: 'cash', description: i === 0 ? 'bakery' : `market ${i}` })
    )
    const own = stored()
    expect(
      pairs(
        [...company(12), ...cash, own],
        [row({ account: 'cash', date: '2026-03-12' }), row({ index: 95, date: '2026-03-09' })]
      )
    ).toEqual([[own.id, 95, 'date']])
  })

  it('leaves a renamed account to the person: every line of the old name is missing', () => {
    const old = Array.from({ length: 3 }, (_, i) =>
      stored({ account: 'giro', description: `shop ${i}` })
    )
    const renamed = old.map((line, i) =>
      row({ index: 20 + i, place: 21 + i, account: 'main giro', description: line.description })
    )
    expect(pairs([...company(9), ...old], renamed)).toEqual([])
  })

  it('leaves a line alone whose new row was skipped or deleted here', () => {
    const gone = stored({ place: 91 })
    // The sheet moved it to the 9th, and the person skipped that row: its transaction is there.
    const skipped = (over: Partial<SettledRow> = {}): SettledRow => ({
      ...row({ date: '2026-03-09', index: 40, place: 41 }),
      id: gone.id + 100,
      read: 'import-2',
      ...over,
    })
    const next = row({ date: '2026-03-12' })
    expect(pairs([...company(3), gone], [next], [skipped()])).toEqual([])
    // One that was in the sheet beside the line took nobody's place.
    expect(pairs([...company(3), gone], [next], [skipped({ read: gone.read })])).toEqual([
      [gone.id, 90, 'date'],
    ])
    expect(pairs([...company(3), gone], [next], [skipped({ id: gone.id - 1 })])).toEqual([
      [gone.id, 90, 'date'],
    ])
    // It speaks for one line, not for two.
    const other = stored({ place: 12 })
    expect(pairs([...company(3), gone, other], [next], [skipped()])).toHaveLength(1)
  })

  it('knows the only row of an import by its place', () => {
    const only = stored({ group: 'import-9', place: 91 })
    expect(pairs([...company(3), only], [row({ date: '2026-03-09' })])).toEqual([
      [only.id, 90, 'date'],
    ])
    expect(pairs([...company(3), { ...only, place: 90 }], [row({ date: '2026-03-09' })])).toEqual(
      []
    )
  })

  it('knows the first row of a sheet by its place', () => {
    const first = stored({ date: '2026-02-27', place: 1 })
    const kept = company(3).map((line, i) => ({ ...line, place: i + 2 }))
    expect(pairs([...kept, first], [row({ index: 0, place: 1, date: '2026-02-28' })])).toEqual([
      [first.id, 0, 'date'],
    ])
  })

  it('pairs nothing when the read has no line the app knows', () => {
    expect(pairs([stored({ place: 91 })], [row({ date: '2026-03-09' })])).toEqual([])
  })

  it('reads an amount in cents, and leaves an unreadable one out', () => {
    const gone = stored({ amount: 0.1 + 0.2 })
    expect(pairs([...company(3), gone], [row({ amount: 0.3 })])).toEqual([])
    expect(pairs([...company(3), stored({ amount: NaN })], [row({ amount: 1 })])).toEqual([])
  })
})

describe('the request', () => {
  it('reads sure, pairs, or nothing', () => {
    expect(readEditsRequest('sure')).toBe('sure')
    expect(readEditsRequest(' Sure ')).toBe('sure')
    expect(readEditsRequest('all')).toBeNull()
    expect(readEditsRequest(undefined)).toBeNull()
    expect(readEditsRequest([])).toEqual([])
    expect(
      readEditsRequest([
        { row: 0, source_id: 7 },
        { row: -1, source_id: 7 },
        { row: 1, source_id: 0 },
        { row: 1.5, source_id: 7 },
        'x',
        null,
      ])
    ).toEqual([{ index: 0, sourceId: 7 }])
  })

  it('names the columns a change sets, and no other', () => {
    expect(changedColumns({ date: '2026-03-09' })).toEqual([
      { column: 'date', value: '2026-03-09' },
    ])
    expect(changedColumns({ account_id: 4, means_of_payment: null })).toEqual([
      { column: 'account_id', value: 4 },
      { column: 'means_of_payment', value: null },
    ])
  })
})
