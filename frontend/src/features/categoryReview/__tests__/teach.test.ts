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

const FACTS: TeachFacts = {
  payees: {
    'expense|konoba plava': { words: ['konoba', 'plava'], mixed: false },
    'expense|konoba rent': { words: ['konoba', 'rent'], mixed: false },
    'expense|konoba vino': { words: ['konoba', 'vino'], mixed: false },
    'expense|bazar gazorp': { words: ['bazar', 'gazorp'], mixed: true },
  },
  words: {
    'expense|konoba': {
      word: 'konoba',
      direction: 'expense',
      under: { '#1': { rows: 6, texts: 3 } },
      catchAll: [{ id: 9, name: 'Other', rows: 2 }],
      remembered: false,
    },
    'expense|plava': {
      word: 'plava',
      direction: 'expense',
      under: {},
      catchAll: [],
      remembered: false,
    },
  },
}

function reviewOf() {
  return createRoot((dispose) => {
    const rows = [row('Konoba Plava'), row('Konoba Rent'), row('Konoba Vino'), row('Bazar Gazorp')]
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
      catchAll: [{ name: 'Other', rows: 2 }],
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
    expect(review.filedWith('konoba')).toBe(1)
    expect(review.byRow().get(rows[2]!.index)).toEqual({ id: 1, accepted: true })
    expect(review.byRow().get(rows[1]!.index)).toEqual({ id: 3 })
    expect(review.teachRequest()).toEqual({
      words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: false }],
      asks: [],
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

  it('lets a payee it filed go back to open, moves rows when switched on, and keeps Ask me apart', () => {
    const { review, at, dispose } = reviewOf()
    review.pick(at('Konoba Plava'), { id: 1 })
    review.teach(at('Konoba Plava'), 'konoba')
    review.unpick(at('Konoba Vino'))
    expect(review.pickOf(at('Konoba Vino'))).toBeNull()
    expect(review.taughtOn(at('Konoba Plava'))).not.toBeNull()
    review.setMove(at('Konoba Plava'), true)
    expect(review.teachRequest()!.words[0]!.move).toBe(true)
    expect(review.mixed(at('Bazar Gazorp'))).toBe(true)
    review.pick(at('Bazar Gazorp'), { id: 2 })
    review.setAsk(at('Bazar Gazorp'), true)
    expect(review.teachRequest()!.asks).toEqual(['expense|bazar gazorp'])
    review.reset()
    expect(review.teachRequest()).toBeNull()
    dispose()
  })
})
