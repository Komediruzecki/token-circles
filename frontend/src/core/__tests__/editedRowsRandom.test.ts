/**
 * A sheet read again after any mix of corrections, rows taken out and rows added
 * (shared/editedRows.ts, shared/importPlan.ts step 4a): every row of the sheet has a transaction
 * of its own that says what the row says, however the changes fell, and a second read of the same
 * sheet has nothing left to do. The rows are invented, and drawn from a fixed seed.
 */
import { describe, expect, it } from 'vitest'
import { planImport } from '../../../../shared/importPlan'
import type {
  ExistingImportSource,
  ExistingImportTransaction,
  ImportRowFields,
} from '../../../../shared/importPlan'

const ACCOUNTS = [
  { id: 1, name: 'Everyday' },
  { id: 2, name: 'Savings card' },
  { id: 3, name: 'Wallet' },
]
const SHOPS = ['Bakery', 'Corner shop', 'Cinema', 'Bus', 'Pharmacy', 'Kiosk']
const CATEGORIES = [
  { id: 1, name: 'Food', type: 'expense' },
  { id: 2, name: 'Fun', type: 'expense' },
]

interface Row {
  date: string
  description: string
  amount: number
  account: string
  category: string
}

/** Mulberry32: the same rows on every run. */
function drawing(seed: number) {
  let state = seed
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1))
  return { int, pick: <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T }
}

const later = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const says = (row: Row): string =>
  [row.date, row.description, row.amount.toFixed(2), row.account].join('|')

/** How often each is there. */
function counted(rows: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1)
  return counts
}
/** What `wanted` has more of than `there`. */
const missingFrom = (there: readonly string[], wanted: readonly string[]): string[] => {
  const counts = counted(there)
  return [...counted(wanted)].flatMap(([row, count]) => (count > (counts.get(row) ?? 0) ? row : []))
}

/** An app that only imports: it keeps what each plan writes, the way both runtimes do. */
function ledger() {
  const transactions: ExistingImportTransaction[] = []
  const sources: ExistingImportSource[] = []
  const read = (rows: readonly Row[], importId: string) => {
    const fields = rows.map((row): ImportRowFields => ({
      date: row.date,
      description: row.description,
      amount: String(-row.amount),
      currency: 'EUR',
      means_of_payment: row.account,
      type: 'Expense',
      category: row.category,
    }))
    const plan = planImport(
      fields,
      { accounts: ACCOUNTS, categories: CATEGORIES, transactions, sources, reviews: [] },
      {
        today: '2026-12-31',
        preview: false,
        noMeansOfPayment: 'book-into-account',
        defaultCurrency: 'EUR',
        source: { kind: 'sheet', ref: null },
        edits: 'sure',
      }
    )
    for (const edit of plan.edits) {
      const transaction = transactions.find(({ id }) => id === edit.transactionId)
      const source = sources.find(({ id }) => id === edit.sourceId)
      if (transaction && edit.change) Object.assign(transaction, edit.change)
      if (source) {
        Object.assign(source, {
          posted_date: edit.source.postedDate,
          raw_amount: edit.source.rawAmount,
          raw_description: edit.source.rawDescription,
          raw_account: edit.source.rawAccount,
        })
      }
    }
    for (const row of plan.rows) {
      const id = transactions.length + 1
      const from = rows[row.index] as Row
      transactions.push({
        id,
        date: from.date,
        description: from.description,
        amount: from.amount,
        amount_local: from.amount,
        type: 'expense',
        currency: 'EUR',
        account_id: ACCOUNTS.find(({ name }) => name === from.account)?.id ?? null,
        imported: true,
      })
      sources.push({
        id: sources.length + 1,
        transaction_id: id,
        kind: 'sheet',
        source_ref: null,
        external_id: null,
        posted_date: from.date,
        raw_amount: -from.amount,
        raw_currency: 'EUR',
        raw_description: from.description,
        raw_account: from.account,
        raw_type: 'Expense',
        raw_category: from.category,
        state: null,
        status: 'active',
        import_id: importId,
        row_number: row.index + 1,
      })
    }
    return plan
  }
  const nameOf = (id: number | null | undefined): string =>
    ACCOUNTS.find((account) => account.id === id)?.name ?? ''
  const said = (): string[] =>
    transactions.map((row) =>
      says({
        date: String(row.date),
        description: String(row.description),
        amount: Number(row.amount),
        account: nameOf(row.account_id),
        category: '',
      })
    )
  return { read, said }
}

describe('a sheet read again after any mix of changes', () => {
  it('gives every row its own transaction, and a further read nothing to do', () => {
    let paired = 0
    for (let round = 0; round < 120; round++) {
      const { int, pick } = drawing(round + 1)
      const shop = (): Row => ({
        date: later('2026-03-01', int(0, 60)),
        description: pick(SHOPS),
        // Few prices, so many rows look alike.
        amount: pick([1.8, 1.81, 3.4, 3.41, 9, 12.5]),
        account: pick(ACCOUNTS).name,
        category: pick(CATEGORIES).name,
      })
      const first = Array.from({ length: int(12, 90) }, shop).sort((a, b) =>
        a.date.localeCompare(b.date)
      )
      const app = ledger()
      expect(app.read(first, 'first').rows).toHaveLength(first.length)

      let sheet = first.map((row) => ({ ...row }))
      for (let change = int(1, 1 + Math.floor(sheet.length / 4)); change > 0; change--) {
        const row = pick(sheet)
        const part = int(1, 4)
        if (part === 1) row.date = later(row.date, pick([-5, -2, -1, 1, 3]))
        if (part === 2) row.amount = Math.round((row.amount + pick([0.01, 0.6, 5])) * 100) / 100
        if (part === 3) row.description = pick(['Market', 'Florist', ...SHOPS])
        if (part === 4) row.account = pick(ACCOUNTS).name
      }
      const taken = int(0, 3)
      sheet = sheet.filter((_, index) => index % 17 !== taken)
      for (let added = int(0, 5); added > 0; added--) sheet.splice(int(0, sheet.length), 0, shop())

      const before = app.said().length
      const plan = app.read(sheet, 'second')
      paired += plan.edits.length
      const place = `round ${round}`
      expect(missingFrom(app.said(), sheet.map(says)), place).toEqual([])
      expect(app.said(), place).toHaveLength(before + plan.rows.length)
      expect(
        plan.edits.every(({ change }) => change !== null),
        place
      ).toBe(true)

      const again = app.read(sheet, 'third')
      expect([again.rows.length, again.edits.length], place).toEqual([0, 0])
    }
    // Most corrections are taken as such, or the test says nothing.
    expect(paired).toBeGreaterThan(400)
  })
})
