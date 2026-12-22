/**
 * What a review can teach (shared/filing/teach.ts): when "Every “konoba”" is offered, what the
 * dry run counts, and what an import's request plans. Every name and amount is invented.
 */
import { describe, expect, it } from 'vitest'
import { rowReader } from '../../../../shared/filing/history'
import { offeredWord, planTeaching, teachFacts, WORD_ROWS } from '../../../../shared/filing/teach'
import type { FilingRow } from '../../../../shared/filing/history'
import type { TaughtRow, TeachFacts } from '../../../../shared/filing/teach'

const read = rowReader()
const spent = (description: string, date = '2026-11-02'): FilingRow => ({
  date,
  direction: 'expense',
  description,
  counterparty: '',
  amount: -9,
})
const EATING = '#1'
const SHOPS = '#2'

/** Facts for one open payee, from earlier rows given as [text, category] pairs. */
function factsOf(earlier: [string, string][], catchAll: string[] = []): TeachFacts {
  return teachFacts({
    open: [{ payeeKey: 'expense|konoba plava', row: read(spent('KONOBA PLAVA 0042')) }],
    evidence: earlier.map(([text, category]) => ({ row: read(spent(text)), category })),
    catchAll: catchAll.map((text, i) => ({
      id: 100 + i,
      row: read(spent(text)),
      categoryId: 9,
      categoryName: 'Other',
    })),
    remembered: [],
  })
}

const FIVE_IN_THREE: [string, string][] = [
  ['KONOBA ZORBLATT', EATING],
  ['KONOBA ZORBLATT', EATING],
  ['KONOBA VINO', EATING],
  ['KONOBA VINO', EATING],
  ['KONOBA MORE', EATING],
]

describe('Every “konoba”', () => {
  it('is offered with five earlier rows in three texts, all under the category', () => {
    const facts = factsOf(FIVE_IN_THREE, ['KONOBA QUIMBY'])
    expect(facts.words['expense|konoba']!.under).toEqual({ [EATING]: { rows: 5, texts: 3 } })
    expect(facts.words['expense|konoba']!.catchAll).toEqual([{ id: 9, name: 'Other', rows: 1 }])
    expect(offeredWord(facts, 'expense|konoba plava', EATING)).toBe('konoba')
  })

  it('is not offered with one row fewer, one text fewer, or one row elsewhere', () => {
    expect(WORD_ROWS).toBe(5)
    expect(offeredWord(factsOf(FIVE_IN_THREE.slice(1)), 'expense|konoba plava', EATING)).toBeNull()
    const twoTexts = FIVE_IN_THREE.map(([text, c]): [string, string] => [
      text === 'KONOBA MORE' ? 'KONOBA VINO' : text,
      c,
    ])
    expect(offeredWord(factsOf(twoTexts), 'expense|konoba plava', EATING)).toBeNull()
    const elsewhere: [string, string][] = [...FIVE_IN_THREE, ['KONOBA SHOP', SHOPS]]
    expect(offeredWord(factsOf(elsewhere), 'expense|konoba plava', EATING)).toBeNull()
    // Rows under a catch-all count for nothing, either way.
    expect(
      offeredWord(factsOf(FIVE_IN_THREE, ['KONOBA X', 'KONOBA Y']), 'expense|konoba plava', EATING)
    ).toBe('konoba')
  })

  it('is not offered for a word already remembered, nor for money in', () => {
    const facts = teachFacts({
      open: [{ payeeKey: 'expense|konoba plava', row: read(spent('KONOBA PLAVA')) }],
      evidence: FIVE_IN_THREE.map(([text, category]) => ({ row: read(spent(text)), category })),
      catchAll: [],
      remembered: [
        {
          id: 1,
          match: 'word',
          pattern: 'konoba',
          direction: 'expense',
          action: 'file',
          category: SHOPS,
          stopped: true,
        },
      ],
    })
    expect(offeredWord(facts, 'expense|konoba plava', EATING)).toBeNull()
    const income = teachFacts({
      open: [{ payeeKey: 'expense|konoba plava', row: read(spent('KONOBA PLAVA')) }],
      evidence: FIVE_IN_THREE.map(([text, category]) => ({
        row: read({ ...spent(text), direction: 'income' }),
        category,
      })),
      catchAll: [],
      remembered: [],
    })
    expect(offeredWord(income, 'expense|konoba plava', EATING)).toBeNull()
  })

  it('takes the word with the most rows, one per payee', () => {
    const facts = teachFacts({
      open: [{ payeeKey: 'expense|pekara konoba', row: read(spent('PEKARA KONOBA')) }],
      evidence: [
        ...FIVE_IN_THREE,
        ...[
          'PEKARA ZLATO',
          'PEKARA SUNCE',
          'PEKARA KRUH',
          'PEKARA ZLATO',
          'PEKARA SUNCE',
          'PEKARA KRUH',
        ].map((text): [string, string] => [text, EATING]),
      ].map(([text, category]) => ({ row: read(spent(text)), category })),
      catchAll: [],
      remembered: [],
    })
    expect(offeredWord(facts, 'expense|pekara konoba', EATING)).toBe('pekara')
  })

  it('marks a payee whose earlier rows are under two categories', () => {
    const facts = teachFacts({
      open: [{ payeeKey: 'expense|bazar gazorp', row: read(spent('BAZAR GAZORP')) }],
      evidence: [
        { row: read(spent('BAZAR GAZORP')), category: EATING },
        { row: read(spent('BAZAR GAZORP')), category: SHOPS },
      ],
      catchAll: [],
      remembered: [],
    })
    expect(facts.payees['expense|bazar gazorp']).toEqual({
      words: ['bazar', 'gazorp'],
      mixed: true,
    })
  })
})

describe('planTeaching', () => {
  const row = (index: number, text: string, more: Partial<TaughtRow> = {}): TaughtRow => ({
    index,
    row: spent(text),
    payeeKey: `expense|${read(spent(text)).lead.join(' ')}`,
    category: EATING,
    teaches: true,
    picked: true,
    accepted: false,
    ...more,
  })
  const plan = (
    rows: TaughtRow[],
    request: Parameters<typeof planTeaching>[0]['request'],
    next: string | null = 'own'
  ) =>
    planTeaching({
      request,
      rows,
      read,
      stored: [],
      catchAll: [
        { id: 7, row: read(spent('KONOBA QUIMBY')), categoryId: 9, categoryName: 'Other' },
        { id: 8, row: read(spent('PLUMBUS')), categoryId: 9, categoryName: 'Other' },
      ],
      learn: () => {},
      // What the next import files each row under: its own category, unless a test says another.
      nextTime: (index) =>
        next === 'own' ? rows.find((one) => one.index === index)!.category : next,
    })

  it('teaches a word by the category of the payee it was taught on, and moves only when asked', () => {
    const rows = [row(0, 'KONOBA PLAVA'), row(1, 'KONOBA RENT', { category: SHOPS })]
    const word = { word: 'konoba', payeeKey: 'expense|konoba plava', move: false }
    expect(plan(rows, { words: [word], asks: [] })).toEqual({
      entries: [
        {
          match: 'word',
          pattern: 'konoba',
          direction: 'expense',
          action: 'file',
          categoryOf: 0,
          text: 'konoba',
        },
      ],
      moves: [],
    })
    expect(plan(rows, { words: [{ ...word, move: true }], asks: [] }).moves).toEqual([
      { word: 'konoba', categoryOf: 0, rows: [{ id: 7, from: 9 }] },
    ])
  })

  it('leaves out a word that its payee does not hold, or whose payee has no category', () => {
    const rows = [row(0, 'KONOBA PLAVA'), row(1, 'PLUMBUS', { category: null, teaches: false })]
    expect(
      plan(rows, {
        words: [
          { word: 'pekara', payeeKey: 'expense|konoba plava', move: false },
          { word: 'plumbus', payeeKey: 'expense|plumbus', move: false },
        ],
        asks: ['expense|not in this import'],
      }).entries
    ).toEqual([])
  })

  it('stores a payee’s pick only where the next import would say another category', () => {
    const rows = [row(0, 'GARDEN SQUANCH')]
    expect(plan(rows, null, EATING).entries).toEqual([])
    expect(plan(rows, null, SHOPS).entries).toMatchObject([
      { match: 'payee', pattern: 'garden squanch', action: 'file', categoryOf: 0 },
    ])
    expect(plan(rows, null, null).entries).toHaveLength(1)
    // A pick made with others by the button is the app's offer accepted: never stored.
    expect(
      plan([row(0, 'GARDEN SQUANCH', { picked: false, accepted: true })], null, SHOPS).entries
    ).toEqual([])
    // Beside a word taught, too.
    const word = { word: 'konoba', payeeKey: 'expense|konoba plava', move: false }
    expect(
      plan(
        [row(0, 'GARDEN SQUANCH', { picked: false, accepted: true }), row(1, 'KONOBA PLAVA')],
        { words: [word], asks: [] },
        SHOPS
      ).entries.map(({ match, pattern }) => [match, pattern])
    ).toEqual([
      ['word', 'konoba'],
      ['payee', 'konoba plava'],
    ])
    // Ask me is the payee's choice; no pick is stored beside it.
    expect(
      plan(rows, { words: [], asks: ['expense|garden squanch'] }, SHOPS).entries
    ).toMatchObject([{ match: 'payee', action: 'ask', categoryOf: null }])
  })
})
