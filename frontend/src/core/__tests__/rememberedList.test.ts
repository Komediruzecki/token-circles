/**
 * What the Remembered tab lists (shared/filing/rememberedList.ts): the person's own choices, the
 * bank rules that hold on their rows, and the payees the app reads from the rows they filed. And
 * what Add a word shows before it saves. Invented names and amounts only; the requests themselves
 * are in shared/contract/scenarios/remembered.ts.
 */
import { describe, expect, it } from 'vitest'
import {
  breakerChoice,
  rememberedList,
  wordPreview,
} from '../../../../shared/filing/rememberedList'
import type { CategoryRuleSet } from '../../../../shared/bankImport/types'
import type { ListedTransaction } from '../../../../shared/filing/rememberedList'

const CATEGORIES = [
  { id: 1, name: 'Eating out', type: 'expense' },
  { id: 2, name: 'Groceries', type: 'expense' },
  { id: 3, name: 'Other', type: 'expense' },
]

let day = 0
const tx = (
  description: string,
  category_id: number | null,
  more: Partial<ListedTransaction> = {}
) => {
  day++
  return {
    type: 'expense',
    date: `2026-11-${String(day).padStart(2, '0')}`,
    description,
    amount: 10,
    category_id,
    ...more,
  }
}
/** A row the app filed and nobody touched. */
const appFiled = (description: string, category_id: number) =>
  tx(description, category_id, {
    filed_by: 'history',
    filed_category_id: category_id,
    filed_at: 'x',
  })

const list = (transactions: ListedTransaction[], rules: CategoryRuleSet = [], mappings = []) =>
  rememberedList({ profileId: 9, mappings, transactions, categories: CATEGORIES, rules })

describe('from your rows', () => {
  it('a payee whose newest rows agree, from the rows the person filed', () => {
    const rows = list([
      tx('MARKET LIPA', 2),
      tx('MARKET LIPA', 2),
      tx('MARKET LIPA 0042 ZAGREB', 2),
    ]).filter((line) => line.section === 'rows')
    expect(rows).toEqual([
      expect.objectContaining({
        id: null,
        match: 'payee',
        text: 'Market Lipa',
        pattern: 'market lipa',
        category_id: 2,
        rows: 3,
        last_date: expect.stringMatching(/^2026-11-/),
      }),
    ])
  })

  it('not one the app filed by itself, one under Other, or a payee that changed its mind', () => {
    const rows = list([
      appFiled('KONOBA ZORBLATT', 1),
      tx('BAZAR PLUMBUS', 3),
      ...Array.from({ length: 8 }, () => tx('MESNICA DVA', 2)),
      tx('MESNICA DVA', 1),
      tx('MESNICA DVA', 1),
    ]).filter((line) => line.section === 'rows')
    expect(rows).toEqual([])
  })

  it('from three rows on; Find brings up fewer, at most forty, and only what it names', () => {
    const few = [tx('MARKET LIPA', 2), tx('MARKET LIPA', 2), tx('PEKARA DVA', 1)]
    expect(list(few).filter((line) => line.section === 'rows')).toEqual([])
    const found = rememberedList({
      profileId: 9,
      mappings: [],
      transactions: few,
      categories: CATEGORIES,
      rules: [],
      find: 'lipa',
    })
    expect(found.map((line) => [line.section, line.text])).toEqual([['rows', 'Market Lipa']])
    const many = Array.from({ length: 45 }, (_, i) =>
      tx(`MARKET ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26]}${'XY'[Math.floor(i / 26)]}OLA`, 2)
    )
    const byFind = rememberedList({
      profileId: 9,
      mappings: [],
      transactions: many,
      categories: CATEGORIES,
      rules: [],
      find: 'market',
    })
    expect(byFind).toHaveLength(40)
  })

  it('nine in ten of its newest rows are enough', () => {
    const rows = list([
      ...Array.from({ length: 9 }, () => tx('MESNICA TRIO', 2)),
      tx('MESNICA TRIO', 1),
    ]).filter((line) => line.section === 'rows')
    expect(rows.map((line) => [line.text, line.category_id, line.rows])).toEqual([
      ['Mesnica Trio', 2, 9],
    ])
  })
})

describe('bank rules', () => {
  const rules: CategoryRuleSet = [{ category: 'Eating out', keywords: ['pekara', 'zorblattica'] }]

  it('a built-in keyword the rows hold, and every keyword the person added', () => {
    const lines = list([tx('PEKARA DVA', 1), tx('PEKARA TRI', 2)], rules).filter(
      (line) => line.section === 'rules'
    )
    expect(lines.map((line) => [line.text, line.own, line.category_id, line.rows])).toEqual([
      ['pekara', false, 1, 1],
      ['zorblattica', true, 1, 0],
    ])
  })

  it('not a built-in keyword no row holds, or whose rows the person put elsewhere', () => {
    const lines = list([tx('KONOBA', 1), tx('PEKARA DVA', 2)], rules).filter(
      (line) => line.section === 'rules'
    )
    expect(lines.map((line) => line.text)).toEqual(['zorblattica'])
  })
})

describe('your choices', () => {
  const word = { id: 4, match: 'word', pattern: 'konoba', direction: 'expense', action: 'file' }

  it('counts the rows under its category, and leaves out one whose category is gone', () => {
    const lines = list([tx('KONOBA DVA', 1), tx('KONOBA TRIO', 2), tx('KONOBAR', 1)], [], [
      { ...word, category_id: 1 },
      { ...word, id: 5, pattern: 'pekara', category_id: 99 },
    ] as never).filter((line) => line.section === 'choices')
    expect(lines).toEqual([
      expect.objectContaining({ id: 4, text: 'konoba', category_name: 'Eating out', rows: 1 }),
    ])
  })

  it('a payee takes its own line out of what the rows say', () => {
    const lines = list([tx('MARKET LIPA', 2), tx('MARKET LIPA', 2)], [], [
      { id: 6, match: 'payee', pattern: 'market lipa', direction: 'expense', action: 'ask' },
    ] as never)
    expect(lines.map((line) => [line.section, line.text, line.rows])).toEqual([
      ['choices', 'Market Lipa', 2],
    ])
  })
})

describe('Add a word', () => {
  it('counts the rows that hold it under the category, elsewhere and without one', () => {
    const preview = wordPreview({
      pattern: 'konoba',
      direction: 'expense',
      categoryId: 1,
      mappings: [],
      transactions: [
        tx('KONOBA DVA', 1),
        tx('KONOBA TRIO', 2),
        tx('KONOBA CETIRI', null),
        tx('KONOBA PET', 1, { type: 'income' }),
      ],
      categories: CATEGORIES,
    })
    expect(preview).toMatchObject({
      under: 1,
      elsewhere: [{ category_id: 2, category_name: 'Groceries', rows: 1 }],
      without: 1,
      examples: [{ payee: 'Konoba Trio', category_id: 2 }],
      taken: null,
    })
  })
})

describe('the payee that broke a word, once its stop is cleared', () => {
  const choice = (transactions: ListedTransaction[], more: Record<string, unknown> = {}) =>
    breakerChoice({
      direction: 'expense',
      categoryId: 1,
      stoppedBy: 'Konoba Rent',
      mappings: [],
      transactions,
      categories: CATEGORIES,
      ...more,
    })

  it('goes where the newest of its rows the person filed went', () => {
    expect(choice([tx('KONOBA RENT 0042', 1), tx('KONOBA RENT 0043', 2)])).toEqual({
      pattern: 'konoba rent',
      direction: 'expense',
      category_id: 2,
      text: 'Konoba Rent',
    })
  })

  it('reads past a row under Other, and past one the app filed by itself', () => {
    const rows = [tx('KONOBA RENT', 2), tx('KONOBA RENT', 3), appFiled('KONOBA RENT', 1)]
    expect(choice(rows)?.category_id).toBe(2)
  })

  it('keeps nothing when its rows are under the word’s category by now, or gone', () => {
    expect(choice([tx('KONOBA RENT', 2), tx('KONOBA RENT', 1)])).toBeNull()
    expect(choice([])).toBeNull()
    expect(choice([tx('KONOBA RENT', 2, { type: 'income' })])).toBeNull()
  })

  it('keeps nothing for a payee the person remembered already, or a stop with no payee', () => {
    const taken = [
      { id: 3, match: 'payee', pattern: 'konoba rent', direction: 'expense', action: 'ask' },
    ]
    expect(choice([tx('KONOBA RENT', 2)], { mappings: taken })).toBeNull()
    expect(choice([tx('KONOBA RENT', 2)], { stoppedBy: null })).toBeNull()
  })
})
