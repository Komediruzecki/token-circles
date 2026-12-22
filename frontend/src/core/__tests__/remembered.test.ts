/**
 * The words and payees the person had the app remember (shared/filing/remembered.ts): what they
 * file, in which order against the history, and what stops a word. Every name and amount is
 * invented. The imports and the Remembered list themselves are in shared/contract/scenarios.
 */
import { describe, expect, it } from 'vitest'
import { answerRows } from '../../../../shared/filing/fileRows'
import { rowReader } from '../../../../shared/filing/history'
import { planFiling } from '../../../../shared/filing/planFiling'
import {
  chosenRow,
  readRemembered,
  rememberedPattern,
  stopsOf,
} from '../../../../shared/filing/remembered'
import type { FiledRow, RowAnswer } from '../../../../shared/filing/fileRows'
import type { FilingRow } from '../../../../shared/filing/history'
import type { Remembered, StoredRemembered } from '../../../../shared/filing/remembered'

const EATING = '#1'
const SHOPPING = '#2'
const CATEGORIES = [
  { id: 1, name: 'Eating out', type: 'expense' },
  { id: 2, name: 'Shopping', type: 'expense' },
  { id: 3, name: 'Salary', type: 'income' },
  { id: 4, name: 'Other', type: 'expense' },
  { id: 5, name: 'Fun', type: 'expense' },
]

const row = (description: string, more: Partial<FilingRow> = {}): FilingRow => ({
  date: '2026-11-05',
  direction: 'expense',
  description,
  counterparty: '',
  amount: 10,
  ...more,
})

let day = 0
const filed = (description: string, category = EATING, more: Partial<FilingRow> = {}): FiledRow => {
  const date = new Date(Date.UTC(2026, 0, 1 + day++)).toISOString().slice(0, 10)
  return { row: row(description, { date, amount: 5 + day, ...more }), category, press: null }
}

let id = 0
const word = (pattern: string, category: string | null = EATING, more: Partial<Remembered> = {}) =>
  ({
    id: ++id,
    match: 'word',
    pattern,
    direction: 'expense',
    action: 'file',
    category,
    stopped: false,
    ...more,
  }) as Remembered
const payee = (pattern: string, category: string | null = EATING, more: Partial<Remembered> = {}) =>
  word(pattern, category, { match: 'payee', ...more })
const askMe = (pattern: string) => payee(pattern, null, { action: 'ask' })

function answer(one: FilingRow, history: FiledRow[], remembered: Remembered[]): RowAnswer {
  return answerRows([{ index: 0, row: one }], history, [], CATEGORIES, remembered).answers.get(0)!
}
const fileOf = (one: RowAnswer) => one.file?.category ?? null

describe('a remembered word', () => {
  it('files a row whose text holds it as a whole word', () => {
    const one = answer(row('KONOBA ZORBLATT 0042 ZAGREB'), [], [word('konoba')])
    expect(fileOf(one)).toBe(EATING)
    expect(one.file?.reason).toEqual({ by: 'remembered', match: 'word', text: 'konoba' })
    expect(one.offers[0]?.category).toBe(EATING)
  })

  it('never matches part of a word', () => {
    expect(fileOf(answer(row('KONOBAR SHOP'), [], [word('konoba')]))).toBeNull()
    expect(fileOf(answer(row('MINIKONOBA'), [], [word('konoba')]))).toBeNull()
  })

  it('of several words matches them in a row, in order', () => {
    expect(fileOf(answer(row('BAR PLUMBUS KIOSK'), [], [word('plumbus kiosk')]))).toBe(EATING)
    expect(fileOf(answer(row('KIOSK PLUMBUS'), [], [word('plumbus kiosk')]))).toBeNull()
    expect(fileOf(answer(row('PLUMBUS KIOSKS'), [], [word('plumbus kiosk')]))).toBeNull()
  })

  it('matches the payee column too', () => {
    const one = row('Kupnja karticom', { counterparty: 'Konoba Zorblatt' })
    expect(fileOf(answer(one, [], [word('konoba')]))).toBe(EATING)
  })

  it('only in its own direction: money in never matches a word for money out', () => {
    const refund = row('KONOBA ZORBLATT', { direction: 'income' })
    expect(fileOf(answer(refund, [], [word('konoba')]))).toBeNull()
    const income = word('konoba', '#3', { direction: 'income' })
    expect(fileOf(answer(refund, [], [income]))).toBe('#3')
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [], [income]))).toBeNull()
  })

  it('comes before the history', () => {
    const history = [filed('KONOBA ZORBLATT', SHOPPING), filed('KONOBA ZORBLATT', SHOPPING)]
    expect(fileOf(answer(row('KONOBA ZORBLATT'), history, []))).toBe(SHOPPING)
    const one = answer(row('KONOBA ZORBLATT'), history, [word('konoba')])
    expect(fileOf(one)).toBe(EATING)
    // The history's answer is still offered, for changing it.
    expect(one.offers.map((offer) => offer.category)).toEqual([EATING, SHOPPING])
  })

  it('files nothing once stopped', () => {
    const history = [filed('KONOBA ZORBLATT', SHOPPING)]
    const one = answer(row('KONOBA ZORBLATT'), history, [word('konoba', EATING, { stopped: true })])
    expect(fileOf(one)).toBe(SHOPPING)
    expect(one.file?.reason.by).toBe('history')
  })

  it('the longest the row holds wins; two of one length that disagree file nothing', () => {
    const long = [word('konoba'), word('konoba zorblatt', '#5')]
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [], long))).toBe('#5')
    const tied = [word('konoba'), word('zorblatt', SHOPPING)]
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [], tied))).toBeNull()
    const agreeing = [word('konoba'), word('zorblatt')]
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [], agreeing))).toBe(EATING)
  })
})

describe('a remembered payee', () => {
  it('files a row whose cleaned text is the same, over the history and a word', () => {
    const history = [filed('KONOBA ZORBLATT', SHOPPING), filed('KONOBA ZORBLATT', SHOPPING)]
    const one = answer(row('KONOBA ZORBLATT 0042 ZAGREB'), history, [
      word('konoba', SHOPPING),
      payee('konoba zorblatt', '#5'),
    ])
    expect(fileOf(one)).toBe('#5')
    expect(one.file?.reason).toEqual({ by: 'remembered', match: 'payee', text: 'konoba zorblatt' })
  })

  it('is the whole text, not a part of it', () => {
    expect(fileOf(answer(row('KONOBA ZORBLATT DVA'), [], [payee('konoba zorblatt')]))).toBeNull()
  })

  it('with Ask me leaves the row open, whatever else is sure', () => {
    const history = [filed('BAZAR PLUMBUS'), filed('BAZAR PLUMBUS'), filed('BAZAR PLUMBUS')]
    expect(fileOf(answer(row('BAZAR PLUMBUS'), history, []))).toBe(EATING)
    const one = answer(row('BAZAR PLUMBUS'), history, [
      word('bazar', SHOPPING),
      askMe('bazar plumbus'),
    ])
    expect(fileOf(one)).toBeNull()
    expect(one.agreed).toBe(0)
    expect(one.offers.map((offer) => offer.category)).toEqual([EATING])
  })
})

describe('in an import', () => {
  const plan = (remembered: StoredRemembered[], description = 'KONOBA ZORBLATT') =>
    planFiling({
      rows: [
        {
          index: 0,
          type: 'expense',
          date: '2026-11-05',
          description,
          beneficiary: '',
          payor: '',
          amount: 12,
          currency: 'EUR',
          account: 'Everyday',
          categoryName: '',
        },
      ],
      stored: [],
      categories: CATEGORIES,
      rules: [],
      guesses: null,
      choices: null,
      givenCategory: () => '=x',
      isAppCategory: () => false,
      remembered,
    }).byIndex.get(0)

  const stored = (more: Partial<Record<string, unknown>>): StoredRemembered => ({
    id: 7,
    match: 'word',
    pattern: 'konoba',
    direction: 'expense',
    action: 'file',
    category_id: 1,
    stopped_at: null,
    ...more,
  })

  it('a word files as `word` and a payee as `payee`', () => {
    expect(plan([stored({})])).toMatchObject({ name: 'Eating out', id: 1, by: 'word' })
    expect(plan([stored({ match: 'payee', pattern: 'konoba zorblatt' })])).toMatchObject({
      id: 1,
      by: 'payee',
    })
  })

  it('a word whose category is gone, or a joined mapping, files nothing', () => {
    expect(plan([stored({ category_id: 99 })])).toMatchObject({ name: '', by: null })
    expect(plan([stored({ match: 'joined' })])).toMatchObject({ name: '', by: null })
    expect(plan([stored({ stopped_at: '2026-11-04T10:00:00.000Z' })])).toMatchObject({ by: null })
  })
})

describe('two categories of one name', () => {
  it('a word names its category by id, so the other type is never the one filed', () => {
    const gifts = [
      { id: 6, name: 'Gifts', type: 'expense' },
      { id: 7, name: 'Gifts', type: 'income' },
    ]
    const given = row('KONOBA ZORBLATT', { direction: 'income' })
    const one = answerRows([{ index: 0, row: given }], [], [], gifts, [
      word('konoba', '#7', { direction: 'income' }),
    ]).answers.get(0)!
    expect(fileOf(one)).toBe('#7')
  })
})

describe('what is stored', () => {
  it('a word reads only as a word that names someone', () => {
    expect(rememberedPattern('word', '  Konoba ')).toBe('konoba')
    expect(rememberedPattern('word', 'ČAJNA KUĆA')).toBe('cajna kuca')
    expect(rememberedPattern('word', 'card payment')).toBeNull()
    expect(rememberedPattern('word', '1234')).toBeNull()
    expect(rememberedPattern('payee', 'KONOBA ZORBLATT 0042 ZAGREB')).toBe('konoba zorblatt')
  })

  it('Ask me belongs to a payee and carries no category', () => {
    const ask = { id: 1, match: 'payee', pattern: 'x y', direction: 'expense', action: 'ask' }
    expect(readRemembered({ ...ask, category_id: 3 })).toMatchObject({
      action: 'ask',
      category: null,
    })
    expect(readRemembered({ ...ask, match: 'word', category_id: null })).toBeNull()
    expect(readRemembered({ ...ask, action: 'file', category_id: null })).toBeNull()
  })
})

describe('what stops a word', () => {
  const live: StoredRemembered = {
    id: 7,
    match: 'word',
    pattern: 'konoba',
    direction: 'expense',
    action: 'file',
    category_id: 1,
    stopped_at: null,
  }
  const tx = (description: string, type = 'expense') => ({
    type,
    date: '2026-11-05',
    description,
    beneficiary: '',
    payor: '',
    amount: 12,
  })
  const chose = (
    description: string,
    category: { id: number | null; name: string },
    type?: string
  ) => chosenRow(tx(description, type), category)!
  const stops = (stored: StoredRemembered[], rows: ReturnType<typeof chose>[]) =>
    stopsOf(stored, rows, rowReader())
  const FUN = { id: 5, name: 'Fun' }

  it('a row that holds it, put under another category, with that row’s payee', () => {
    expect(stops([live], [chose('KONOBA VINO 0042 ZAGREB', FUN)])).toEqual([
      { id: 7, payee: 'Konoba Vino', categoryId: 5 },
    ])
  })

  it('only the first such row', () => {
    const rows = [chose('KONOBA VINO', FUN), chose('KONOBA MORE', { id: 2, name: 'Shopping' })]
    expect(stops([live], rows)).toEqual([{ id: 7, payee: 'Konoba Vino', categoryId: 5 }])
  })

  it('not its own category, Other, no category, the other direction or another word', () => {
    expect(stops([live], [chose('KONOBA VINO', { id: 1, name: 'Eating out' })])).toEqual([])
    expect(stops([live], [chose('KONOBA VINO', { id: 4, name: 'Other' })])).toEqual([])
    expect(stops([live], [chose('KONOBA VINO', { id: null, name: '' })])).toEqual([])
    expect(stops([live], [chose('KONOBA VINO', { id: 3, name: 'Salary' }, 'income')])).toEqual([])
    expect(stops([live], [chose('KONOBAR SHOP', FUN)])).toEqual([])
    expect(chosenRow(tx('KONOBA VINO', 'transfer'), FUN)).toBeNull()
  })

  it('not a stopped word again, nor one whose payee the person remembered', () => {
    expect(
      stops([{ ...live, stopped_at: '2026-11-01T00:00:00.000Z' }], [chose('KONOBA VINO', FUN)])
    ).toEqual([])
    const stopped = { ...live, stopped_at: '2026-11-01T00:00:00.000Z' }
    const zorblatt = { ...live, id: 9, pattern: 'zorblatt' }
    expect(stops([stopped, zorblatt], [chose('KONOBA ZORBLATT', FUN)])).toEqual([
      { id: 9, payee: 'Konoba Zorblatt', categoryId: 5 },
    ])
    const vino: StoredRemembered = {
      ...live,
      id: 8,
      match: 'payee',
      pattern: 'konoba vino',
      category_id: 5,
    }
    expect(stops([live, vino], [chose('KONOBA VINO', FUN)])).toEqual([])
  })

  it('a category the import makes is another one', () => {
    expect(stops([live], [chose('KONOBA VINO', { id: null, name: 'Wine' })])).toEqual([
      { id: 7, payee: 'Konoba Vino', categoryId: null },
    ])
  })
})
