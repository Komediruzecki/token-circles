/**
 * Teaching on a review (review.ts): the chip a filed payee offers, the payees a taught word files
 * at once, how the word follows its payee, and what the import is sent. Every name is invented.
 */
import { createRoot, createSignal } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { createCategoryReview } from '../review'
import type { RowFiling } from '../../../../../shared/filing/planFiling'
import type { TeachFacts } from '../../../../../shared/filing/teach'

let index = 0
const row = (payee: string): RowFiling => ({
  index: index++,
  type: 'expense',
  date: '2026-11-05',
  description: payee.toUpperCase(),
  amount: 10,
  currency: 'EUR',
  account: 'Everyday',
  payeeKey: `expense|${payee.toLowerCase()}`,
  payee,
  given: null,
  filed: null,
  offers: [],
  ready: false,
})

const payee = (words: string[], more: Partial<TeachFacts['payees'][string]> = {}) => ({
  words,
  holds: words.filter((word) => ['konoba', 'plava', 'vino', 'zorb'].includes(word)),
  under: {},
  own: null,
  ...more,
})

const FACTS: TeachFacts = {
  payees: {
    'expense|konoba plava': payee(['konoba', 'plava']),
    'expense|konoba rent': payee(['konoba', 'rent']),
    'expense|konoba vino': payee(['konoba', 'vino']),
    'expense|bazar gazorp': payee(['bazar', 'gazorp'], { under: { '#1': 2, '#2': 3 } }),
    // Named by its text; "konoba" stands in its payee column.
    'expense|zorb mart': payee(['zorb', 'mart'], { holds: ['konoba', 'zorb'] }),
    // Remembered itself, as Ask me: no word files it.
    'expense|konoba ask': payee(['konoba', 'ask'], { own: 'ask' }),
    // Earlier rows all under Sport (#5).
    'expense|fresh market': payee(['fresh', 'market'], { under: { '#5': 20 } }),
  },
  words: {
    'expense|konoba': {
      word: 'konoba',
      direction: 'expense',
      under: { '#1': { rows: 6, texts: 3 } },
      catchAll: [
        {
          id: 9,
          name: 'Other',
          rows: 3,
          payees: { 'expense|konoba rent': 1 },
        },
      ],
      remembered: false,
    },
    'expense|plava': {
      word: 'plava',
      direction: 'expense',
      under: {},
      catchAll: [],
      remembered: false,
    },
    'expense|vino': {
      word: 'vino',
      direction: 'expense',
      under: { '#3': { rows: 5, texts: 3 } },
      catchAll: [],
      remembered: false,
    },
    'expense|fresh': {
      word: 'fresh',
      direction: 'expense',
      under: { '#5': { rows: 20, texts: 1 } },
      catchAll: [],
      remembered: false,
    },
  },
  silent: ['#9'],
}

function reviewOf() {
  return createRoot((dispose) => {
    const rows = [
      row('Konoba Plava'),
      row('Konoba Rent'),
      row('Konoba Vino'),
      row('Bazar Gazorp'),
      row('Zorb Mart'),
      row('Konoba Ask'),
      row('Fresh Market'),
    ]
    const [given] = createSignal(rows)
    const review = createCategoryReview(given, () => FACTS)
    const at = (name: string) => review.open().find((payee) => payee.payee === name)!
    return { review, at, rows, dispose }
  })
}

describe('teaching a word on the review', () => {
  it('offers the word only once the payee is filed, under a category its rows back', () => {
    const { review, at, dispose } = reviewOf()
    expect(review.offerOf(at('Konoba Plava'))).toBeNull()
    review.pick(at('Konoba Plava'), { id: 2 })
    expect(review.offerOf(at('Konoba Plava'))).toBeNull()
    review.pick(at('Konoba Plava'), { id: 1 })
    expect(review.offerOf(at('Konoba Plava'))).toBe('konoba')
    expect(review.countsOf(at('Konoba Plava'), 'konoba')).toMatchObject({
      under: 6,
      elsewhere: 0,
      catchAll: [{ name: 'Other', rows: 3 }],
    })
    dispose()
  })

  it('files the other open payees that hold it at once, and sends them as filed with others', () => {
    const { review, at, rows, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.pick(at('Konoba Rent'), { id: 3 })
    review.teach(at('Konoba Plava'), 'konoba')
    expect(review.filedByWord(at('Konoba Vino'))).toBe('konoba')
    // A payee the person picked keeps their pick.
    expect(review.filedByWord(at('Konoba Rent'))).toBeNull()
    // The engine's match: the word in the payee column files it too.
    expect(review.filedByWord(at('Zorb Mart'))).toBe('konoba')
    // A payee remembered itself is that payee's: the word leaves it open.
    expect(review.pickOf(at('Konoba Ask'))).toBeNull()
    expect(review.filedWith('konoba')).toBe(2)
    expect(review.byRow().get(rows[2]!.index)).toEqual({ id: 1, accepted: true })
    expect(review.byRow().get(rows[1]!.index)).toEqual({ id: 3 })
    expect(review.teachRequest()).toEqual({
      words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: false }],
      always: [],
      asks: [],
      takenBack: [],
    })
    dispose()
  })

  it('follows its payee to another category, and goes with its pick', () => {
    const { review, at, rows, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    review.pick(at('Konoba Plava'), { id: 4 })
    expect(review.byRow().get(rows[2]!.index)).toEqual({ id: 4, accepted: true })
    review.unpick(at('Konoba Plava'))
    expect(review.taughtOn(at('Konoba Plava'))).toBeNull()
    expect(review.pickOf(at('Konoba Vino'))).toBeNull()
    expect(review.teachRequest()).toBeNull()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    review.pick(at('Konoba Plava'), { none: true })
    expect(review.taughtOn(at('Konoba Plava'))).toBeNull()
    dispose()
  })

  it('takes the later of two payees for one word, and says so on the first', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.pick(at('Konoba Rent'), { id: 3 })
    review.teach(at('Konoba Plava'), 'konoba')
    review.teach(at('Konoba Rent'), 'konoba')
    expect(review.taughtOn(at('Konoba Plava'))).toBeNull()
    expect(review.replacedOn(at('Konoba Plava'))).toMatchObject({
      word: 'konoba',
      by: { payee: 'Konoba Rent' },
    })
    expect(review.pickOf(at('Konoba Vino'))).toEqual({ id: 3 })
    expect(review.teachRequest()!.words).toEqual([
      { word: 'konoba', payeeKey: 'expense|konoba rent', move: false },
    ])
    dispose()
  })

  it('lets a payee it filed go back to open, and sends it as taken back', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    review.unpick(at('Konoba Vino'))
    expect(review.pickOf(at('Konoba Vino'))).toBeNull()
    expect(review.taughtOn(at('Konoba Plava'))).not.toBeNull()
    expect(review.teachRequest()!.takenBack).toEqual(['expense|konoba vino'])
    // Picked after all: no longer left open.
    review.pick(at('Konoba Vino'), { id: 3 })
    expect(review.teachRequest()!.takenBack).toEqual([])
    // Under Other it is as good as open: the word must not take it next time.
    review.pick(at('Konoba Vino'), { id: 9 })
    expect(review.teachRequest()!.takenBack).toEqual(['expense|konoba vino'])
    expect(review.entries().get('expense|konoba vino')).toEqual({ action: 'ask' })
    review.reset()
    expect(review.teachRequest()).toBeNull()
    dispose()
  })

  it('files nothing by two taught words that name different categories', () => {
    createRoot((dispose) => {
      const [given] = createSignal([row('Konoba Plava'), row('Vino Zorb'), row('Konoba Vino')])
      const review = createCategoryReview(given, () => ({
        ...FACTS,
        payees: { ...FACTS.payees, 'expense|vino zorb': payee(['vino', 'zorb']) },
      }))
      const at = (name: string) => review.open().find((one) => one.payee === name)!
      review.pick(at('Konoba Plava'), { id: 1 })
      review.teach(at('Konoba Plava'), 'konoba')
      expect(review.filedByWord(at('Konoba Vino'))).toBe('konoba')
      review.pick(at('Vino Zorb'), { id: 3 })
      review.teach(at('Vino Zorb'), 'vino')
      expect(review.filedByWord(at('Konoba Vino'))).toBeNull()
      dispose()
    })
  })
})

describe('the panel’s Next time', () => {
  it('holds one choice at most, and pressing it again clears it', () => {
    const { review, at, dispose } = reviewOf()
    const bazar = () => at('Bazar Gazorp')
    review.pick(bazar(), { id: 2 })
    expect(review.offersAlways(bazar())).toBe(true)
    review.setAlways(bazar(), true)
    expect(review.choiceAt(bazar())).toEqual({ kind: 'always' })
    review.setAsk(bazar(), true)
    expect(review.choiceAt(bazar())).toEqual({ kind: 'ask' })
    review.teach(bazar(), 'bazar')
    expect(review.choiceAt(bazar())).toEqual({ kind: 'word', word: 'bazar' })
    expect(review.teachRequest()).toMatchObject({ always: [], asks: [] })
    review.setAlways(bazar(), true)
    expect(review.taughtOn(bazar())).toBeNull()
    expect(review.teachRequest()).toMatchObject({ words: [], always: ['expense|bazar gazorp'] })
    review.setAlways(bazar(), false)
    expect(review.choiceAt(bazar())).toBeNull()
    expect(review.teachRequest()).toBeNull()
    dispose()
  })

  it('has nothing to go to under Other or none: Always and the word go, Ask me stays', () => {
    const { review, at, dispose } = reviewOf()
    const fresh = () => at('Fresh Market')
    for (const nowhere of [{ id: 9 }, { none: true } as const]) {
      review.pick(fresh(), { id: 6 })
      review.setAlways(fresh(), true)
      review.pick(fresh(), nowhere)
      expect(review.choiceAt(fresh())).toBeNull()
      expect(review.alwaysOf(fresh())).toBeNull()
      expect(review.offersAlways(fresh())).toBe(false)
      expect(review.wordsOf(fresh())).toEqual([])
      expect(review.teachRequest()).toBeNull()
      // Its earlier rows would file it next time: it can still ask.
      expect(review.offersAsk(fresh())).toBe(true)
      review.setAsk(fresh(), true)
      expect(review.choiceAt(fresh())).toEqual({ kind: 'ask' })
      expect(review.teachRequest()).toMatchObject({ always: [], asks: ['expense|fresh market'] })
      // Another category: Always has not come back by itself.
      review.pick(fresh(), { id: 6 })
      expect(review.choiceAt(fresh())).toEqual({ kind: 'ask' })
      review.unpick(fresh())
      expect(review.choiceAt(fresh())).toBeNull()
      expect(review.offersAsk(fresh())).toBe(false)
    }
    dispose()
  })

  it('files nothing by a word whose payee goes to Other', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    expect(review.filedByWord(at('Konoba Vino'))).toBe('konoba')
    review.pick(at('Konoba Plava'), { id: 9 })
    expect(review.choiceAt(at('Konoba Plava'))).toBeNull()
    expect(review.pickOf(at('Konoba Vino'))).toBeNull()
    expect(review.teachRequest()).toBeNull()
    dispose()
  })

  it('offers only Ask me while the app files some of the payee’s rows elsewhere', () => {
    createRoot((dispose) => {
      const apart = {
        ...row('Konoba Plava'),
        amount: 3,
        filed: { category: { id: 5, name: 'Sport' }, reason: { by: 'words', word: 'plava' } },
      } as RowFiling
      const [given] = createSignal([apart, row('Konoba Plava'), row('Konoba Vino')])
      const review = createCategoryReview(given, () => ({
        ...FACTS,
        payees: {
          ...FACTS.payees,
          'expense|konoba plava': payee(['konoba', 'plava'], { under: { '#5': 4 } }),
        },
      }))
      const open = () => review.open().find((one) => one.payee === 'Konoba Plava')!
      const vino = () => review.open().find((one) => one.payee === 'Konoba Vino')!
      review.pick(open(), { id: 1 })
      expect(review.offerOf(open())).toBeNull()
      expect(review.alwaysOf(open())).toBeNull()
      expect(review.offersAlways(open())).toBe(false)
      expect(review.wordsOf(open())).toEqual([])
      expect(review.offersAsk(open())).toBe(true)
      // Under one category again, it teaches; apart again, its word waits and files nothing.
      review.pick(review.filed()[0]!, { id: 1 })
      expect(review.offersAlways(open())).toBe(true)
      review.teach(open(), 'konoba')
      expect(review.filedByWord(vino())).toBe('konoba')
      review.unpick(review.filed()[0]!)
      expect(review.choiceAt(open())).toBeNull()
      expect(review.pickOf(vino())).toBeNull()
      expect(review.teachRequest()).toBeNull()
      dispose()
    })
  })

  it('shows what is remembered already, until something else is chosen', () => {
    const { review, at, dispose } = reviewOf()
    const ask = () => at('Konoba Ask')
    expect(review.nextOf(at('Konoba Plava'))).toBeNull()
    review.pick(ask(), { id: 1 })
    expect(review.nextOf(ask())).toEqual({ kind: 'ask' })
    // Nothing was pressed here, so nothing is sent and the line says nothing.
    expect(review.choiceAt(ask())).toBeNull()
    expect(review.teachRequest()).toBeNull()
    // The way out of being asked, whatever its earlier rows say.
    expect(review.offersAlways(ask())).toBe(true)
    review.setAlways(ask(), true)
    expect(review.nextOf(ask())).toEqual({ kind: 'always' })
    dispose()
  })

  it('goes with the press it was made on: Undo all leaves nothing chosen', () => {
    createRoot((dispose) => {
      const likely = (name: string, id: number): RowFiling => ({
        ...row(name),
        offers: [{ category: { id, name: 'Any' }, reason: { by: 'words', word: 'any' } }],
        ready: true,
      })
      const [given] = createSignal([likely('Fresh Market', 6), likely('Konoba Plava', 1)])
      const review = createCategoryReview(given, () => FACTS)
      const at = (name: string) => review.open().find((one) => one.payee === name)!
      review.pickGroup()
      review.setAlways(at('Fresh Market'), true)
      review.teach(at('Konoba Plava'), 'konoba')
      const last = review.open().find((one) => review.pressAt(one) !== null)!
      review.pressAt(last)!.undo()
      expect(review.teachRequest()).toBeNull()
      review.pick(at('Fresh Market'), { id: 7 })
      review.pick(at('Konoba Plava'), { id: 7 })
      expect(review.choiceAt(at('Fresh Market'))).toBeNull()
      expect(review.choiceAt(at('Konoba Plava'))).toBeNull()
      dispose()
    })
  })

  it('offers Always and Ask me only where earlier rows are under another category', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Fresh Market'), { id: 5 })
    expect(review.offersAlways(at('Fresh Market'))).toBe(false)
    review.pick(at('Fresh Market'), { id: 6 })
    expect(review.offersAlways(at('Fresh Market'))).toBe(true)
    review.pick(at('Konoba Plava'), { id: 1 })
    expect(review.offersAlways(at('Konoba Plava'))).toBe(false)
    dispose()
  })

  it('lists the words for the category it has now, and keeps the one chosen', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Fresh Market'), { id: 5 })
    expect(review.wordsOf(at('Fresh Market'))).toEqual(['fresh', 'market'])
    // Under Groceries the 20 rows of "fresh" are elsewhere: it is not listed.
    review.pick(at('Fresh Market'), { id: 6 })
    expect(review.wordsOf(at('Fresh Market'))).toEqual(['market'])
    review.pick(at('Fresh Market'), { id: 5 })
    review.teach(at('Fresh Market'), 'fresh')
    review.pick(at('Fresh Market'), { id: 6 })
    expect(review.wordsOf(at('Fresh Market'))).toEqual(['market', 'fresh'])
    dispose()
  })

  it('counts Move without the rows of a payee this import stores an entry for', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    expect(review.moveOf(at('Konoba Plava'))).toEqual({
      rows: 3,
      from: [{ name: 'Other', rows: 3 }],
    })
    // Konoba Rent under another category is the word's exception: its row under Other stays.
    review.pick(at('Konoba Rent'), { id: 3 })
    expect(review.entries().get('expense|konoba rent')).toEqual({ action: 'file', category: '#3' })
    expect(review.moveOf(at('Konoba Plava')).rows).toBe(2)
    // Under Other itself, it says nothing, and its row moves.
    review.pick(at('Konoba Rent'), { id: 9 })
    expect(review.entries().has('expense|konoba rent')).toBe(false)
    expect(review.moveOf(at('Konoba Plava')).rows).toBe(3)
    dispose()
  })
})

describe('the chip on a filed payee', () => {
  it('is Always for a payee whose earlier rows are all under one other category, never two', () => {
    const { review, at, dispose } = reviewOf()
    const fresh = () => at('Fresh Market')
    expect(review.alwaysOf(fresh())).toBeNull()
    review.pick(fresh(), { id: 6 })
    expect(review.alwaysOf(fresh())).toEqual({ category: '#5', rows: 20 })
    expect(review.offerOf(fresh())).toBeNull()
    review.setAlways(fresh(), true)
    expect(review.alwaysOf(fresh())).toBeNull()
    expect(review.choiceAt(fresh())).toEqual({ kind: 'always' })
    // Back under the earlier rows' own category: no chip.
    review.setAlways(fresh(), false)
    review.pick(fresh(), { id: 5 })
    expect(review.alwaysOf(fresh())).toBeNull()
    // Several categories: the panel alone.
    review.pick(at('Bazar Gazorp'), { id: 2 })
    expect(review.alwaysOf(at('Bazar Gazorp'))).toBeNull()
    dispose()
  })
})
