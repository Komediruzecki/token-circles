/**
 * What a review can teach (shared/filing/teach.ts): when "Every “konoba”" is offered, what the
 * dry run counts, and what an import's request plans. Every name and amount is invented.
 */
import { describe, expect, it } from 'vitest'
import { rowReader } from '../../../../shared/filing/history'
import { RememberedIndex, wordThatFiles } from '../../../../shared/filing/remembered'
import {
  changedFrom,
  earlierElsewhere,
  listedWords,
  offeredWord,
  PAYEE_KEY_MAX,
  planTeaching,
  readTeachRequest,
  teachFacts,
  WORD_ROWS,
} from '../../../../shared/filing/teach'
import type { FilingRow } from '../../../../shared/filing/history'
import type { Remembered } from '../../../../shared/filing/remembered'
import type { TaughtRow, TeachFacts, TeachRequest } from '../../../../shared/filing/teach'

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
    silent: [],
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
    expect(facts.words['expense|konoba']!.catchAll).toEqual([
      { id: 9, name: 'Other', rows: 1, payees: {} },
    ])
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
      silent: [],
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
      silent: [],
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
      silent: [],
    })
    expect(offeredWord(facts, 'expense|pekara konoba', EATING)).toBe('pekara')
  })

  it('counts a payee’s earlier rows by category, and marks one remembered itself', () => {
    const asked: Remembered = {
      id: 4,
      match: 'payee',
      pattern: 'bazar gazorp',
      direction: 'expense',
      action: 'ask',
      category: null,
      stopped: false,
    }
    const facts = teachFacts({
      open: [
        { payeeKey: 'expense|bazar gazorp', row: read(spent('BAZAR GAZORP')) },
        { payeeKey: 'expense|garden squanch', row: read(spent('GARDEN SQUANCH')) },
      ],
      evidence: [
        { row: read(spent('BAZAR GAZORP')), category: EATING },
        { row: read(spent('BAZAR GAZORP')), category: SHOPS },
        { row: read(spent('BAZAR GAZORP')), category: SHOPS },
      ],
      catchAll: [],
      remembered: [asked],
      silent: ['#9'],
    })
    expect(facts.payees['expense|bazar gazorp']).toEqual({
      words: ['bazar', 'gazorp'],
      holds: ['bazar', 'gazorp'],
      under: { [EATING]: 1, [SHOPS]: 2 },
      own: 'ask',
    })
    expect(facts.payees['expense|garden squanch']!.own).toBeNull()
    expect(facts.silent).toEqual(['#9'])
  })

  it('reads what a payee holds as the engine does: on the description or the payee column', () => {
    const party = (description: string, counterparty: string): FilingRow => ({
      ...spent(description),
      counterparty,
    })
    const facts = teachFacts({
      open: [
        { payeeKey: 'expense|konoba plava', row: read(spent('KONOBA PLAVA')) },
        // Named by its text; the word stands only in the payee column, on both of its rows.
        {
          payeeKey: 'expense|zorblatt mart',
          row: read(party('ZORBLATT MART 01', 'KONOBA D.O.O.')),
        },
        {
          payeeKey: 'expense|zorblatt mart',
          row: read(party('ZORBLATT MART 02', 'KONOBA D.O.O.')),
        },
        // One row of two holds it: the word files neither.
        { payeeKey: 'expense|gazorp hall', row: read(party('GAZORP HALL', 'KONOBA')) },
        { payeeKey: 'expense|gazorp hall', row: read(spent('GAZORP HALL')) },
      ],
      evidence: [],
      catchAll: [],
      remembered: [],
      silent: [],
    })
    expect(facts.payees['expense|zorblatt mart']!.words).toEqual(['zorblatt', 'mart'])
    expect(facts.payees['expense|zorblatt mart']!.holds).toContain('konoba')
    expect(facts.payees['expense|gazorp hall']!.holds).not.toContain('konoba')
  })

  it('leaves a payee remembered itself out of what Move counts, and counts this preview’s payees', () => {
    const goesTo: Remembered = {
      id: 5,
      match: 'payee',
      pattern: 'konoba quimby',
      direction: 'expense',
      action: 'file',
      category: SHOPS,
      stopped: false,
    }
    const facts = teachFacts({
      open: [
        { payeeKey: 'expense|konoba plava', row: read(spent('KONOBA PLAVA')) },
        { payeeKey: 'expense|konoba gazorp', row: read(spent('KONOBA GAZORP')) },
      ],
      evidence: [],
      catchAll: ['KONOBA QUIMBY', 'KONOBA GAZORP', 'KONOBA SQUANCH'].map((text, i) => ({
        id: 100 + i,
        row: read(spent(text)),
        categoryId: 9,
        categoryName: 'Other',
      })),
      remembered: [goesTo],
      silent: [],
    })
    expect(facts.words['expense|konoba']!.catchAll).toEqual([
      { id: 9, name: 'Other', rows: 2, payees: { 'expense|konoba gazorp': 1 } },
    ])
  })
})

describe('the panel’s words and the filed line’s chip', () => {
  const facts: TeachFacts = {
    payees: {
      'expense|zagreb fresh konoba market x1 x2': {
        words: ['zagreb', 'fresh', 'konoba', 'market', 'x1', 'x2'],
        holds: [],
        under: { '#7': 20 },
        own: null,
      },
      'expense|bazar gazorp': {
        words: ['bazar', 'gazorp'],
        holds: [],
        under: { [EATING]: 2, [SHOPS]: 3 },
        own: null,
      },
    },
    words: {
      'expense|zagreb': {
        word: 'zagreb',
        direction: 'expense',
        under: { [EATING]: { rows: 3, texts: 3 }, [SHOPS]: { rows: 400, texts: 90 } },
        catchAll: [],
        remembered: false,
      },
      'expense|fresh': {
        word: 'fresh',
        direction: 'expense',
        under: { [EATING]: { rows: 4, texts: 2 } },
        catchAll: [],
        remembered: false,
      },
      'expense|konoba': {
        word: 'konoba',
        direction: 'expense',
        under: { [EATING]: { rows: 9, texts: 4 }, [SHOPS]: { rows: 1, texts: 1 } },
        catchAll: [],
        remembered: false,
      },
      'expense|market': {
        word: 'market',
        direction: 'expense',
        under: { [EATING]: { rows: 9, texts: 4 } },
        catchAll: [],
        remembered: true,
      },
    },
    silent: [],
  }
  const key = 'expense|zagreb fresh konoba market x1 x2'

  it('lists at most five, the most rows under the category first, none with more elsewhere', () => {
    // "zagreb": 3 here and 400 elsewhere is a trap; "market" is remembered already.
    expect(listedWords(facts, key, EATING)).toEqual(['konoba', 'fresh', 'x1', 'x2'])
    expect(listedWords(facts, key, SHOPS)).toEqual(['zagreb', 'x1', 'x2'])
    const six = { ...facts.payees[key]!, words: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] }
    expect(listedWords({ ...facts, payees: { [key]: six } }, key, EATING)).toHaveLength(5)
  })

  it('offers Always and Ask me only when some earlier row is under another category', () => {
    expect(earlierElsewhere(facts, key, '#7')).toBe(false)
    expect(earlierElsewhere(facts, key, EATING)).toBe(true)
    expect(earlierElsewhere(facts, 'expense|bazar gazorp', SHOPS)).toBe(true)
    expect(earlierElsewhere(facts, 'expense|nobody seen', EATING)).toBe(false)
  })

  it('puts the chip on a payee whose earlier rows are all under one other category', () => {
    expect(changedFrom(facts, key, EATING)).toEqual({ category: '#7', rows: 20 })
    expect(changedFrom(facts, key, '#7')).toBeNull()
    expect(changedFrom(facts, key, null)).toBeNull()
    // Several categories: the panel alone.
    expect(changedFrom(facts, 'expense|bazar gazorp', '#9')).toBeNull()
  })
})

describe('which word files a row', () => {
  const entry = (pattern: string, category: string | null): Remembered => ({
    id: pattern.length,
    match: 'word',
    pattern,
    direction: 'expense',
    action: 'file',
    category,
    stopped: false,
  })

  it('is the longest; two of one length naming different categories file nothing', () => {
    expect(wordThatFiles([entry('konoba', EATING), entry('konoba more', SHOPS)])).toMatchObject({
      pattern: 'konoba more',
    })
    expect(wordThatFiles([entry('konoba', EATING), entry('vino', SHOPS)])).toBeNull()
    expect(wordThatFiles([entry('konoba', EATING), entry('vino', EATING)])).toMatchObject({
      pattern: 'konoba',
    })
    expect(wordThatFiles([])).toBeNull()
    // The engine's index answers by the same rule.
    const index = new RememberedIndex([
      { ...entry('konoba', EATING), id: 1 },
      { ...entry('vino', SHOPS), id: 2 },
    ])
    expect(index.wordOf(read(spent('KONOBA VINO')))).toBeNull()
  })
})

describe('planTeaching', () => {
  const request = (more: Partial<TeachRequest>): TeachRequest => ({
    words: [],
    always: [],
    asks: [],
    takenBack: [],
    ...more,
  })
  const row = (index: number, text: string, more: Partial<TaughtRow> = {}): TaughtRow => ({
    index,
    row: spent(text),
    payeeKey: `expense|${read(spent(text)).lead.join(' ')}`,
    category: EATING,
    teaches: true,
    ...more,
  })
  const OPEN = { category: null, teaches: false }
  const word = (payeeKey = 'expense|konoba plava', move = false) => ({
    word: 'konoba',
    payeeKey,
    move,
  })
  const plan = (rows: TaughtRow[], asked: TeachRequest | null, remembered: Remembered[] = []) =>
    planTeaching({
      request: asked,
      rows,
      read,
      remembered,
      catchAll: [
        { id: 7, row: read(spent('KONOBA QUIMBY')), categoryId: 9, categoryName: 'Other' },
        { id: 8, row: read(spent('PLUMBUS')), categoryId: 9, categoryName: 'Other' },
        { id: 6, row: read(spent('KONOBA RENT')), categoryId: 9, categoryName: 'Other' },
      ],
    })
  const payees = (planned: ReturnType<typeof plan>) =>
    planned.entries
      .filter(({ match }) => match === 'payee')
      .map(({ pattern, action, categoryOf }) => [pattern, action, categoryOf])

  it('stores nothing for a pick alone, whatever the next import would say', () => {
    const rows = [row(0, 'GARDEN SQUANCH', { category: SHOPS }), row(1, 'BAZAR GAZORP')]
    expect(plan(rows, null)).toEqual({ entries: [], moves: [] })
    expect(readTeachRequest({ words: [], always: [], asks: [], takenBack: [] })).toBeNull()
  })

  it('teaches a word by the category of the payee it was taught on, and moves only when asked', () => {
    const rows = [row(0, 'KONOBA PLAVA')]
    expect(plan(rows, request({ words: [word()] }))).toEqual({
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
    expect(plan(rows, request({ words: [word(undefined, true)] })).moves).toEqual([
      {
        word: 'konoba',
        categoryOf: 0,
        rows: [
          { id: 7, from: 9 },
          { id: 6, from: 9 },
        ],
      },
    ])
  })

  it('leaves out a word that its payee does not hold, or whose payee has no category', () => {
    const rows = [row(0, 'KONOBA PLAVA'), row(1, 'PLUMBUS', OPEN)]
    expect(
      plan(
        rows,
        request({
          words: [
            { word: 'pekara', payeeKey: 'expense|konoba plava', move: false },
            { word: 'plumbus', payeeKey: 'expense|plumbus', move: false },
          ],
          asks: ['expense|not in this import'],
          always: ['expense|plumbus'],
        })
      ).entries
    ).toEqual([])
  })

  it('teaches nothing by a payee whose rows are under two categories, but Ask me', () => {
    const rows = [
      row(0, 'KONOBA PLAVA', { category: SHOPS }),
      row(1, 'KONOBA PLAVA'),
      row(2, 'KONOBA VINO'),
    ]
    const key = 'expense|konoba plava'
    // Which of the two the word would go to is anyone's guess, so it goes nowhere.
    expect(plan(rows, request({ words: [word()], always: [key] })).entries).toEqual([])
    expect(payees(plan(rows, request({ asks: [key] })))).toEqual([['konoba plava', 'ask', null]])
  })

  it('stores Always under the category its rows have now, and Ask me', () => {
    const rows = [
      row(0, 'GARDEN SQUANCH', { category: SHOPS }),
      row(1, 'BAZAR GAZORP'),
      row(2, 'BAZAR GAZORP'),
      row(3, 'PLUMBUS', OPEN),
    ]
    expect(
      payees(
        plan(
          rows,
          request({
            always: ['expense|garden squanch', 'expense|plumbus'],
            asks: ['expense|bazar gazorp'],
          })
        )
      )
    ).toEqual([
      ['garden squanch', 'file', 0],
      ['bazar gazorp', 'ask', null],
    ])
  })

  it('stores each exception of a word under the category it is written with', () => {
    const rows = [
      row(0, 'KONOBA PLAVA'),
      // The person's pick, and the app's own filing left alone: both exceptions.
      row(1, 'KONOBA RENT', { category: SHOPS }),
      row(2, 'KONOBA ZORB', { category: '#3' }),
      // Under the word's own category: the word takes it anyway.
      row(3, 'KONOBA VINO'),
      // Under two categories, or one row left open: nothing.
      row(4, 'KONOBA MIX', { category: SHOPS }),
      row(5, 'KONOBA MIX', { category: '#3' }),
      row(6, 'KONOBA HALF', { category: SHOPS }),
      row(7, 'KONOBA HALF', OPEN),
      // Left open, nobody took it back: nothing. Taken back and left open: Ask me.
      row(8, 'KONOBA OPEN', OPEN),
      row(9, 'KONOBA BACK', OPEN),
      // Remembered itself already: nothing.
      row(10, 'KONOBA OWN', { category: SHOPS }),
      // Always wins over an exception, Ask me too.
      row(11, 'KONOBA ALWAYS', { category: SHOPS }),
      row(12, 'KONOBA ASK', { category: SHOPS }),
    ]
    const own: Remembered = {
      id: 9,
      match: 'payee',
      pattern: 'konoba own',
      direction: 'expense',
      action: 'file',
      category: '#4',
      stopped: false,
    }
    const planned = plan(
      rows,
      request({
        words: [word()],
        takenBack: ['expense|konoba back', 'expense|konoba rent'],
        always: ['expense|konoba always'],
        asks: ['expense|konoba ask'],
      }),
      [own]
    )
    expect(payees(planned)).toEqual([
      ['konoba rent', 'file', 1],
      ['konoba zorb', 'file', 2],
      ['konoba back', 'ask', null],
      ['konoba always', 'file', 11],
      ['konoba ask', 'ask', null],
    ])
  })

  it('never moves the rows of a payee with an entry of its own, old or from this import', () => {
    const rows = [row(0, 'KONOBA PLAVA'), row(1, 'KONOBA RENT', { category: SHOPS })]
    // Konoba Rent is an exception here: its row under Other stays.
    expect(plan(rows, request({ words: [word(undefined, true)] })).moves[0]!.rows).toEqual([
      { id: 7, from: 9 },
    ])
    const quimby: Remembered = {
      id: 3,
      match: 'payee',
      pattern: 'konoba quimby',
      direction: 'expense',
      action: 'ask',
      category: null,
      stopped: false,
    }
    expect(
      plan([rows[0]!], request({ words: [word(undefined, true)] }), [quimby]).moves[0]!.rows
    ).toEqual([{ id: 6, from: 9 }])
  })

  it('reads a payee key of 600 characters', () => {
    const long = `expense|${'zorblatt '.repeat(67).trim()}`
    expect(long.length).toBeGreaterThan(600)
    expect(PAYEE_KEY_MAX).toBeGreaterThan(long.length)
    expect(readTeachRequest({ always: [long] })).toEqual(request({ always: [long] }))
    expect(readTeachRequest({ words: [{ word: 'zorblatt', payeeKey: long }] })!.words).toHaveLength(
      1
    )
  })
})
