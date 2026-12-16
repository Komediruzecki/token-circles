/**
 * A forgive row in the PDF reports. It is spending on no account: the PDFs, drawn in the browser
 * in both modes, count it as spending in its category, and do not stumble on the missing account.
 *
 * jsdom has no Worker and loads no images, so drawing the charts stops the report once the
 * figures are built (see annualPdfSpan.test.ts). The figures are what these tests read: the category rows the monthly
 * report hands to its spending chart. Invented names and amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateMonthlyPdf } from '../clientPdfReports'
import { getDB, PEOPLE_STORE } from '../idb'
import type * as ReportCharts from '../reportCharts'

const FORGIVE_ROW = {
  id: 104,
  profile_id: 1,
  type: 'expense',
  description: "Forgave the rest of Ana's loan",
  amount: 40,
  amount_local: 40,
  currency: 'EUR',
  date: '2026-05-20',
  category_id: 30,
  account_id: null,
  transfer_account_id: null,
  person_id: null,
  loan_role: null,
  forgives_person_id: 7,
}
const MARKET_ROW = {
  ...FORGIVE_ROW,
  id: 105,
  description: 'Market',
  amount: 25,
  amount_local: 25,
  date: '2026-05-03',
  category_id: 31,
  account_id: 10,
  forgives_person_id: null,
}
const CATEGORIES = [
  { id: 30, profile_id: 1, name: 'Gifts', type: 'expense', color: '#aa5500' },
  { id: 31, profile_id: 1, name: 'Groceries', type: 'expense', color: '#22aa55' },
]

/** The category rows handed to the spending and income charts, one list per chart. */
const orbitRows = vi.hoisted(() => [] as Array<Array<{ name: string; total: number }>>)

vi.mock('../reportCharts', async (importOriginal) => {
  const actual = await importOriginal<typeof ReportCharts>()
  return {
    ...actual,
    // No SVG, so the report falls back to the chart worker, which jsdom does not have: the
    // report stops there instead of waiting on an image that never loads.
    buildCategoryOrbitsSvg: vi.fn((rows: Array<{ name: string; total: number }>) => {
      orbitRows.push(rows.map((r) => ({ name: r.name, total: r.total })))
      return ''
    }),
  }
})

vi.mock('../../apiFetch', () => ({
  apiFetch: vi.fn(async (url: string) => {
    if (url.startsWith('/api/categories')) return Response.json(CATEGORIES)
    return Response.json({ rows: [FORGIVE_ROW, MARKET_ROW], total: 2 })
  }),
}))

beforeEach(() => {
  orbitRows.length = 0
  localStorage.setItem('currentProfileId', '1')
})

afterEach(() => {
  localStorage.clear()
})

const spending = () => orbitRows.find((rows) => rows.some((r) => r.name === 'Gifts'))

describe('a forgive row in the monthly PDF', () => {
  it('counts as spending in its category when the rows come from the server', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    await generateMonthlyPdf('2026-05', false).catch(() => {})
    expect(spending()).toEqual([
      { name: 'Gifts', total: 40 },
      { name: 'Groceries', total: 25 },
    ])
  })

  it('counts as spending in its category when the rows are on this device', async () => {
    const db = await getDB()
    for (const store of ['transactions', 'categories', PEOPLE_STORE] as const) await db.clear(store)
    for (const c of CATEGORIES) await db.add('categories', c as never)
    await db.add('transactions', FORGIVE_ROW as never)
    await db.add('transactions', MARKET_ROW as never)

    await generateMonthlyPdf('2026-05', false).catch(() => {})
    expect(spending()).toEqual([
      { name: 'Gifts', total: 40 },
      { name: 'Groceries', total: 25 },
    ])
  })
})
