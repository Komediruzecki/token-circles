/**
 * The state of a category review (review.ts): which payees it asks about, what a tap files, and
 * what an import is sent. Every name and amount is invented.
 */
import { createRoot, createSignal } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { reasonText } from '../reasonText'
import { createCategoryReview, payeesOf, PER_PRESS, totalsOf } from '../review'
import type { CategoryOffer, RowFiling } from '../../../../../shared/filing/planFiling'
import type { ReviewPayee } from '../review'

const EATING = { id: 1, name: 'Eating out' }
const SHOPPING = { id: 2, name: 'Shopping' }
const offer = (category: CategoryOffer['category']): CategoryOffer => ({
  category,
  reason: { by: 'keyword', keyword: 'zorblatt', own: false, rows: 0, right: 0 },
})

let index = 0
const row = (payee: string, more: Partial<RowFiling> = {}): RowFiling => ({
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
  ...more,
})

const reviewOf = (rows: RowFiling[]) =>
  createRoot((dispose) => {
    const [given, setGiven] = createSignal(rows)
    return { review: createCategoryReview(given), setGiven, dispose }
  })

describe('the payees', () => {
  it('are one each, with what one tap can file first and what has no offer last', () => {
    const { open, filed } = payeesOf([
      row('Gazorp', { amount: 900 }),
      row('Quimby', { offers: [offer(EATING)] }),
      row('Zorblatt', { offers: [offer(EATING)], ready: true }),
      row('Zorblatt', { offers: [offer(EATING), offer(SHOPPING)], ready: true, amount: 5 }),
      row('Plumbus', { filed: offer(SHOPPING), offers: [offer(SHOPPING)] }),
    ])
    expect(open.map((payee) => [payee.payee, payee.rows.length, payee.ready])).toEqual([
      ['Zorblatt', 2, true],
      ['Quimby', 1, false],
      ['Gazorp', 1, false],
    ])
    expect(open[0]!.offers.map(({ category }) => category.name)).toEqual(['Eating out', 'Shopping'])
    expect(filed.map((payee) => payee.payee)).toEqual(['Plumbus'])
  })

  // The preview is read again a moment after it shows, and with every tick. The list is keyed by
  // these objects: a new one would replace the card under a finger, and drop the focus in it.
  it('keep their object when read again, all but the one that changed', () => {
    const rows = [
      row('Zorblatt', { offers: [offer(EATING)], ready: true }),
      row('Plumbus', { offers: [offer(SHOPPING)], ready: true }),
      row('Gazorp'),
      row('Gazorp', { amount: 7 }),
      row('Known', { filed: offer(SHOPPING), offers: [offer(SHOPPING)] }),
    ]
    const { review, setGiven, dispose } = reviewOf(rows)
    const all = () => [...review.open(), ...review.filed()]
    const before = all()
    setGiven(structuredClone(rows))
    expect(all().length).toBe(4)
    all().forEach((payee, i) => {
      expect(payee, payee.payee).toBe(before[i])
    })

    // One row of Gazorp's is unticked: its card is new, the others stay.
    setGiven(structuredClone(rows.filter(({ amount }) => amount !== 7)))
    for (const payee of all()) {
      const was = before.find(({ key }) => key === payee.key)
      if (payee.payee === 'Gazorp') {
        expect(payee).not.toBe(was)
        expect(payee.rows).toHaveLength(1)
      } else expect(payee, payee.payee).toBe(was)
    }
    dispose()
  })

  it('are ready only where each row leads with the same offer', () => {
    const { open } = payeesOf([
      row('Zorblatt', { offers: [offer(EATING)], ready: true }),
      row('Zorblatt', { offers: [offer(SHOPPING)], ready: true }),
    ])
    expect(open[0]!.ready).toBe(false)
  })

  it('keep the rows the app files from the ones it leaves open', () => {
    const { open, filed } = payeesOf([
      row('Zorblatt', { filed: offer(EATING) }),
      row('Zorblatt', { offers: [offer(EATING)] }),
    ])
    expect([open[0]!.rows.length, filed[0]!.rows.length]).toEqual([1, 1])
  })

  it('offer to keep the sheet’s word only where every row has it, and add up by currency', () => {
    const { open } = payeesOf([
      row('Zorblatt', { given: 'Other' }),
      row('Zorblatt', { currency: 'USD', amount: 3 }),
      row('Quimby', { given: 'Other' }),
      row('Quimby', { given: 'Other' }),
    ])
    const named = Object.fromEntries(open.map((payee) => [payee.payee, payee]))
    expect([named.Zorblatt!.given, named.Quimby!.given]).toEqual([null, 'Other'])
    expect(totalsOf(named.Zorblatt!)).toEqual([
      { currency: 'EUR', amount: 10 },
      { currency: 'USD', amount: 3 },
    ])
  })
})

describe('the picks', () => {
  it('go to every row of the payee, and an undo takes them back', () => {
    const one = [row('Zorblatt'), row('Quimby'), row('Zorblatt')]
    const { review, dispose } = reviewOf(one)
    const zorblatt = review.open().find((payee) => payee.payee === 'Zorblatt')!
    review.pick(zorblatt, { id: 1 })
    expect([...review.byRow()]).toEqual([
      [one[0]!.index, { id: 1 }],
      [one[2]!.index, { id: 1 }],
    ])
    expect(review.left().map((payee) => payee.payee)).toEqual(['Quimby'])
    review.unpick(zorblatt)
    expect(review.byRow().size).toBe(0)
    dispose()
  })

  it('are gone, with the presses, once the import starts over', () => {
    const rows = [
      row('Zorblatt', { offers: [offer(EATING)], ready: true }),
      row('Quimby', { offers: [offer(EATING)], ready: true }),
    ]
    const { review, dispose } = reviewOf(rows)
    review.pickGroup()
    review.unpick(review.open()[0]!)
    review.reset()
    expect([review.byRow().size, review.group().length]).toEqual([0, 2])
    expect(review.open().map((payee) => review.pressAt(payee))).toEqual([null, null])
    dispose()
  })

  it('stand when a tick changes the rows, or a changed rule files the payee', () => {
    const first = row('Zorblatt')
    const { review, setGiven, dispose } = reviewOf([first])
    review.pick(review.open()[0]!, { id: 2 })
    const second = row('Zorblatt')
    setGiven([first, second])
    expect([...review.byRow().keys()]).toEqual([first.index, second.index])
    setGiven([{ ...first, filed: offer(EATING) }])
    expect([...review.byRow()]).toEqual([[first.index, { id: 2 }]])
    review.unpick(review.filed()[0]!)
    expect(review.byRow().size).toBe(0)
    // Undone for good: it isn't back once the rule goes and the payee is open again.
    setGiven([first])
    expect(review.byRow().size).toBe(0)
    dispose()
  })
})

describe('a pick for a payee the app filed in part', () => {
  // One company, two prices: the subscription is known by its amount, the other row is not.
  const parts = () => [
    row('Zorblatt', { amount: 3, filed: offer(EATING), offers: [offer(EATING)] }),
    row('Zorblatt', { amount: 49 }),
  ]

  it('stays on the open part, also once that part is ticked off', () => {
    const [known, unknown] = parts() as [RowFiling, RowFiling]
    const { review, setGiven, dispose } = reviewOf([known, unknown])
    review.pick(review.open()[0]!, { id: 7 })
    expect([...review.byRow()]).toEqual([[unknown.index, { id: 7 }]])
    expect(review.pickOf(review.filed()[0]!)).toBeNull()
    setGiven([known])
    expect(review.pickOf(review.filed()[0]!)).toBeNull()
    expect(review.byRow().size).toBe(0)
    setGiven([known, unknown])
    expect([...review.byRow()]).toEqual([[unknown.index, { id: 7 }]])
    dispose()
  })

  it('stays on the filed part, and its undo leaves the open part’s pick', () => {
    const [known, unknown] = parts() as [RowFiling, RowFiling]
    const { review, dispose } = reviewOf([known, unknown])
    review.pick(review.filed()[0]!, { id: 9 })
    expect([...review.byRow()]).toEqual([[known.index, { id: 9 }]])
    expect(review.pickOf(review.open()[0]!)).toBeNull()
    review.pick(review.open()[0]!, { id: 7 })
    review.unpick(review.filed()[0]!)
    expect([...review.byRow()]).toEqual([[unknown.index, { id: 7 }]])
    dispose()
  })

  it('goes along with the rows it was made for when a rule files them, each undone apart', () => {
    const first = row('Zorblatt', { amount: 5 })
    const second = row('Zorblatt', { amount: 6 })
    const { review, setGiven, dispose } = reviewOf([first])
    review.pick(review.open()[0]!, { id: 7 })
    setGiven([first, second])
    // In any place: another file of the same import moves the rows.
    setGiven([
      { ...second, index: 90, filed: offer(EATING) },
      { ...first, index: 91, filed: offer(EATING) },
    ])
    expect([...review.byRow().keys()].sort()).toEqual([90, 91])
    setGiven([first, { ...second, filed: offer(EATING) }])
    review.unpick(review.filed()[0]!)
    expect([...review.byRow()]).toEqual([[first.index, { id: 7 }]])
    dispose()
  })
})

describe('the button for several payees', () => {
  /** `count` payees with a likely category, and one without. */
  const likely = (count: number) => [
    ...Array.from({ length: count }, (_, i) =>
      row(`Shop ${String.fromCharCode(97 + i)}`, {
        offers: [offer(EATING)],
        ready: true,
        amount: 100 - i,
      })
    ),
    row('Gazorp'),
  ]
  const names = (payees: { payee: string }[]) => payees.map(({ payee }) => payee.slice(-1)).join('')

  it('files only the few that stand above it, and the next few after that', () => {
    const { review, dispose } = reviewOf(likely(PER_PRESS + 2))
    expect(PER_PRESS).toBe(5)
    expect([names(review.shown()), names(review.group()), review.hidden()]).toEqual([
      'abcde',
      'abcde',
      2,
    ])
    expect(review.others().map(({ payee }) => payee)).toEqual(['Gazorp'])
    review.pickGroup()
    expect([...review.byRow().values()]).toEqual(Array(5).fill({ id: 1, accepted: true }))
    expect([names(review.shown()), names(review.group()), review.hidden()]).toEqual([
      'abcdefg',
      'fg',
      0,
    ])
    dispose()
  })

  it('never takes in one more because one above it was filed by hand', () => {
    const { review, dispose } = reviewOf(likely(PER_PRESS + 2))
    review.pick(review.group()[1]!, { id: 2 })
    expect([names(review.shown()), names(review.group())]).toEqual(['abcde', 'acde'])
    review.pickGroup()
    expect(review.byRow().get(review.shown()[1]!.rows[0]!.index)).toEqual({ id: 2 })
    dispose()
  })

  it('takes a whole press back with one undo, but for one picked again since', () => {
    const { review, dispose } = reviewOf(likely(3))
    const [a, b, c] = review.group() as [ReviewPayee, ReviewPayee, ReviewPayee]
    review.pickGroup()
    expect([review.pressAt(a), review.pressAt(c)?.count]).toEqual([null, 3])
    review.pick(b, { id: 2 })
    expect(review.pressAt(c)!.count).toBe(2)
    review.pressAt(c)!.undo()
    expect([...review.byRow()]).toEqual([[b.rows[0]!.index, { id: 2 }]])
    // The two are the button's again, as before the press.
    expect([names(review.group()), review.pressAt(c)]).toEqual(['ac', null])
    dispose()
  })

  it('leaves alone a payee the person took back by itself', () => {
    const { review, dispose } = reviewOf(likely(3))
    const [a] = review.group()
    review.pickGroup()
    review.unpick(a!)
    expect([review.group(), names(review.shown())]).toEqual([[], 'abc'])
    expect(review.left().map(({ payee }) => payee)).toEqual(['Shop a', 'Gazorp'])
    dispose()
  })

  it('is not there for one payee alone', () => {
    const { review, dispose } = reviewOf(likely(1))
    expect([review.shown(), review.group(), review.others()].map((list) => list.length)).toEqual([
      0, 0, 2,
    ])
    dispose()
  })
})

describe('the reason of an offer', () => {
  const history = (agreeing: number, of: number, words: string | null = null) =>
    reasonText(
      { by: 'history', level: 'start3', agreeing, of, rows: of, words },
      'ČAJNA KUĆA ĐUMBIR 12'
    )

  it('counts the earlier rows, and spells their words as the row does', () => {
    expect(history(1, 1)).toBe('1 earlier row')
    expect(history(4, 4)).toBe('4 earlier rows')
    expect(history(3, 4)).toBe('3 of 4 earlier rows')
    expect(history(2, 2, 'cajna kuca')).toBe('“čajna kuća”: 2 earlier rows')
  })

  it('names the keyword without its brackets, and whose it is', () => {
    const keyword = (more: object) =>
      reasonText({ by: 'keyword', keyword: '[hep]', own: false, rows: 0, right: 0, ...more })
    expect(keyword({})).toBe('“hep” in the text')
    expect(keyword({ rows: 4, right: 2 })).toBe('“hep”: 2 of 4 earlier rows')
    expect(keyword({ keyword: 'zorblatt', own: true })).toBe('Your word “zorblatt”')
    expect(reasonText({ by: 'refund', rows: 1 })).toBe('Refund: 1 purchase there')
  })
})
