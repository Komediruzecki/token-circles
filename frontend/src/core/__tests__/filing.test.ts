/**
 * How an import files a row that came without a category (shared/filing): what a bank's text says
 * about the payee, what the person's earlier rows say about a new one, and when that is enough.
 * Every name and amount is invented. The imports themselves are in shared/contract/scenarios.
 */
import { describe, expect, it } from 'vitest'
import { isOwnKeyword } from '../../../../shared/bankImport/ownKeywords'
import { isCatchAllName, saysNoCategory } from '../../../../shared/filing/catchAll'
import { answerRows } from '../../../../shared/filing/fileRows'
import { planFiling, readCategoryChoice } from '../../../../shared/filing/planFiling'
import { readName } from '../../../../shared/filing/words'
import { EARLIER_BUILT_IN_RULES } from '../bankImport/earlierBuiltInRules'
import type { CategoryRuleSet } from '../../../../shared/bankImport/types'
import type { FiledRow, RowAnswer } from '../../../../shared/filing/fileRows'
import type { FilingRow } from '../../../../shared/filing/history'

const EATING = '#1'
const SHOPPING = '#2'
const CATEGORIES = [
  { id: 1, name: 'Eating out', type: 'expense' },
  { id: 2, name: 'Shopping', type: 'expense' },
  { id: 3, name: 'Salary', type: 'income' },
  { id: 4, name: 'Groceries', type: 'expense' },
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
/** A row the person filed, each a day after the last. */
const filed = (
  description: string,
  category = EATING,
  more: Partial<FilingRow> & { press?: string } = {}
): FiledRow => {
  const { press = null, ...fields } = more
  const date = new Date(Date.UTC(2026, 0, 1 + day++)).toISOString().slice(0, 10)
  return { row: row(description, { date, amount: 5 + day, ...fields }), category, press }
}

function answer(
  one: FilingRow,
  history: FiledRow[],
  rules: CategoryRuleSet = [],
  guess?: string
): RowAnswer {
  const rows = [{ index: 0, row: one, ...(guess === undefined ? {} : { guess }) }]
  return answerRows(rows, history, rules, CATEGORIES).answers.get(0)!
}

const fileOf = (one: RowAnswer) => one.file?.category ?? null
const offersOf = (one: RowAnswer) => one.offers.map((offer) => offer.category)

describe('what a bank’s text says about the payee', () => {
  it.each([
    ['KONOBA ZORBLATT 0042 ZAGREB HR', 'konoba zorblatt'],
    ['Kupnja karticom - KONOBA ZORBLATT 02.11.2026 12:30', 'konoba zorblatt'],
    ['PAYPAL *PLUMBUS', 'plumbus'],
    ['SumUp  *Zorblatt Kiosk', 'zorblatt kiosk'],
    ['Apple Pay ZORBLATT', 'zorblatt'],
    ['ČAJNA KUĆA ĐUMBIR', 'cajna kuca dumbir'],
    ['H & M PLUMBUS', 'hm plumbus'],
    ['PLUMBUS d.o.o.', 'plumbus'],
    ['PLUMBUS J.D.O.O. SPLIT', 'plumbus'],
    ['PLUMBUS 462700XXXXXX0000', 'plumbus'],
    ['PLUMBUS HR0000000000000000000', 'plumbus'],
    ['PLUMBUS EUR 1.234,56 TEČAJ 7,53450', 'plumbus'],
    ['PLUMBUS A1B2C3D4 REF 88213', 'plumbus'],
    ['plumbus.com', 'plumbus'],
    // A place is dropped only behind a name.
    ['Zagreb', 'zagreb'],
    ['SPLIT ZORBLATT', 'split zorblatt'],
  ])('%s', (text, name) => {
    expect(readName(text)).toEqual({ words: name.split(' '), named: true })
  })

  it.each(['Kupnja karticom', 'UPLATA', 'SEPA Überweisung', 'Internet'])(
    '%s names no one, and keeps its words',
    (text) => {
      const read = readName(text)
      expect(read.named).toBe(false)
      expect(read.words.length).toBeGreaterThan(0)
    }
  )

  it('is read up to 300 characters', () => {
    expect(readName(`${'x '.repeat(150)}ZORBLATT`).words).toEqual([])
  })

  it('is written as a person would, with short capitals kept', () => {
    const payee = (text: string, counterparty = '') => answer(row(text, { counterparty }), []).payee
    expect(payee('KUPNJA KONOBA ČAROBNI PLUMBUS 0042 ZAGREB')).toBe('Konoba Čarobni Plumbus')
    expect(payee('DM PLUMBUS')).toBe('DM Plumbus')
    expect(payee('eZorblatt shop')).toBe('eZorblatt Shop')
    expect(payee('Kupnja karticom', 'QUIMBY D.O.O.')).toBe('Quimby')
    expect(payee('  UPLATA ')).toBe('Uplata')
  })
})

describe('earlier rows', () => {
  it('file the same text at once, and the same first three words from two rows on', () => {
    const one = [filed('KONOBA ZORBLATT')]
    expect(fileOf(answer(row('KONOBA ZORBLATT 12 PULA'), one))).toBe(EATING)
    const long = filed('CITY TRAM PLUMBUS TICKET')
    const next = row('CITY TRAM PLUMBUS PASS')
    expect(fileOf(answer(next, [long]))).toBeNull()
    expect(offersOf(answer(next, [long]))).toEqual([EATING])
    expect(fileOf(answer(next, [long, filed('CITY TRAM PLUMBUS NIGHT')]))).toBe(EATING)
  })

  it('file nothing on their payee, their first two words or a name inside the text alone', () => {
    const payee = [1, 2, 3].map((i) =>
      filed(`THING ${'abc'[i - 1]}x`, EATING, { counterparty: 'Quimby' })
    )
    const byPayee = answer(row('ELSEWHERE GAZORP', { counterparty: 'Quimby' }), payee)
    expect([fileOf(byPayee), offersOf(byPayee)]).toEqual([null, [EATING]])
    const two = ['ONE', 'TWO', 'THREE'].map((end) => filed(`KONOBA ZORBLATT ${end}`))
    const start = answer(row('KONOBA ZORBLATT FOUR'), two)
    expect([fileOf(start), offersOf(start)]).toEqual([null, [EATING]])
    const known = [filed('ZORBLATT'), filed('ZORBLATT'), filed('ZORBLATT')]
    const inside = answer(row('GREETINGS OF ZORBLATT INDEED'), known)
    expect([fileOf(inside), offersOf(inside)]).toEqual([null, [EATING]])
    expect(inside.offers[0]!.reason).toMatchObject({ by: 'history', level: 'inside' })
  })

  it('with the same text and another payee only offer', () => {
    const one = [filed('KONOBA ZORBLATT', EATING, { counterparty: 'Quimby' })]
    const other = answer(row('KONOBA ZORBLATT', { counterparty: 'Gazorp' }), one)
    expect([fileOf(other), offersOf(other)]).toEqual([null, [EATING]])
    expect(other.offers[0]!.reason).toMatchObject({ by: 'history', level: 'text' })
  })

  it('under more than three categories give the three likeliest offers', () => {
    const four = [EATING, SHOPPING, '#4', '=gadgets'].map((id) => filed('BAZAR ZORBLATT', id))
    const open = answer(row('BAZAR ZORBLATT'), [...four, filed('BAZAR ZORBLATT', '#4')])
    expect(offersOf(open)).toHaveLength(3)
    expect(offersOf(open)[0]).toBe('#4')
  })

  it('that disagree leave the row open, with each category offered', () => {
    const mixed = [filed('BAZAR ZORBLATT', SHOPPING), filed('BAZAR ZORBLATT', EATING)]
    const open = answer(row('BAZAR ZORBLATT'), mixed)
    expect(fileOf(open)).toBeNull()
    expect([...offersOf(open)].sort()).toEqual([EATING, SHOPPING])
    // One in ten may differ, of the newest ten. Older ones say nothing.
    const mostly = [
      ...Array.from({ length: 5 }, () => filed('BAZAR ZORBLATT', SHOPPING)),
      filed('BAZAR ZORBLATT', SHOPPING),
      ...Array.from({ length: 9 }, () => filed('BAZAR ZORBLATT', EATING)),
    ]
    expect(fileOf(answer(row('BAZAR ZORBLATT'), mostly))).toBe(EATING)
    expect(fileOf(answer(row('BAZAR ZORBLATT'), mostly.slice(4, -1)))).toBeNull()
  })

  it('a price that comes back says what a mixed payee sold', () => {
    const bazar = [
      filed('BAZAR ZORBLATT', SHOPPING, { amount: 7.99 }),
      filed('BAZAR ZORBLATT', EATING, { amount: 21 }),
      filed('BAZAR ZORBLATT', SHOPPING, { amount: 7.99 }),
      filed('BAZAR ZORBLATT', EATING, { amount: 14 }),
    ]
    expect(fileOf(answer(row('BAZAR ZORBLATT', { amount: 7.99 }), bazar))).toBe(SHOPPING)
    expect(fileOf(answer(row('BAZAR ZORBLATT', { amount: 21 }), bazar))).toBeNull()
  })

  it('a text that names no one is filed only with its amount', () => {
    const cash = [1, 2].map(() => filed('Kupnja karticom', EATING, { amount: 30 }))
    expect(fileOf(answer(row('Kupnja karticom', { amount: 31 }), cash))).toBeNull()
    expect(fileOf(answer(row('Kupnja karticom', { amount: 30 }), cash))).toBe(EATING)
  })

  it('never cross between money out and money in: a refund gets its purchases’ category last', () => {
    const bought = [filed('ZORBLATT BOUTIQUE', SHOPPING), filed('ZORBLATT BOUTIQUE', SHOPPING)]
    const back = answer(row('ZORBLATT BOUTIQUE', { direction: 'income' }), bought)
    expect(fileOf(back)).toBeNull()
    expect(back.offers).toEqual([{ category: SHOPPING, reason: { by: 'refund', rows: 2 } }])
    expect(back.agreed).toBe(0)
    const paid = [...bought, filed('ZORBLATT BOUTIQUE', '#3', { direction: 'income' })]
    expect(offersOf(answer(row('ZORBLATT BOUTIQUE', { direction: 'income' }), paid))).toEqual([
      '#3',
      SHOPPING,
    ])
  })

  it('accepted by one button count as one, and never as the one row that is enough', () => {
    const press = { press: '2026-11-01T10:00:00.000Z' }
    const batch = [1, 2, 3].map(() => filed('KONOBA ZORBLATT', EATING, press))
    expect(fileOf(answer(row('KONOBA ZORBLATT'), batch))).toBeNull()
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [...batch, filed('KONOBA ZORBLATT')]))).toBe(
      EATING
    )
    const again = filed('KONOBA ZORBLATT', EATING, { press: '2026-12-01T10:00:00.000Z' })
    expect(fileOf(answer(row('KONOBA ZORBLATT'), [...batch, again]))).toBe(EATING)
  })
})

describe('keywords', () => {
  const RULES: CategoryRuleSet = [{ category: 'Groceries', keywords: ['konzum'] }]
  const OWN: CategoryRuleSet = [{ category: 'Groceries', keywords: ['konzum', 'zorblatt'] }]
  const shops = (n: number, category = '#4') =>
    Array.from({ length: n }, (_, i) => filed(`KONZUM ${'abcdefghijk'[i]}zz`, category))

  it('a built-in one files from three rows on, nine in ten of them its own', () => {
    const next = row('KONZUM PLUMBUS')
    expect(fileOf(answer(next, shops(2), RULES))).toBeNull()
    expect(offersOf(answer(next, shops(2), RULES))[0]).toBe('#4')
    const sure = answer(next, shops(3), RULES)
    expect(sure.file).toEqual({
      category: '#4',
      reason: { by: 'keyword', keyword: 'konzum', own: false, rows: 3, right: 3 },
    })
    expect(fileOf(answer(next, [...shops(3), ...shops(1, SHOPPING)], RULES))).toBeNull()
  })

  it('one the person added files at once, until their rows say otherwise', () => {
    const next = row('ZORBLATT GAZORP')
    expect(answer(next, [], OWN).file?.reason).toMatchObject({ by: 'keyword', own: true })
    expect(fileOf(answer(next, [filed('ZORBLATT SQUANCH', SHOPPING)], OWN))).toBeNull()
  })

  it('earlier rows that are sure of something else come first', () => {
    const next = row('KONZUM CAFFE PLUMBUS')
    const history = [...shops(4), filed('KONZUM CAFFE PLUMBUS', EATING)]
    expect(fileOf(answer(next, history, RULES))).toBe(EATING)
    // Sure only by its payee, which files nothing: it still keeps the keyword from filing.
    const payee = [1, 2].map(() => filed('GAZORP', EATING, { counterparty: 'Quimby' }))
    const other = answer(
      row('KONZUM ZORBLATT', { counterparty: 'Quimby' }),
      [...shops(4), ...payee],
      RULES
    )
    expect(fileOf(other)).toBeNull()
    expect(other.agreed).toBe(0)
    expect([...offersOf(other)].sort()).toEqual([EATING, '#4'])
  })

  it('a guess the saved rules do not give is offered, whatever its record', () => {
    const open = answer(row('KONZUM PLUMBUS'), shops(4), RULES, 'Shopping')
    expect(fileOf(open)).toBeNull()
    expect(offersOf(open)).toContain(SHOPPING)
    // And where the statement's rules found none, the saved ones are not asked again.
    expect(offersOf(answer(row('KONZUM PLUMBUS'), [], RULES, ''))).toEqual([])
  })

  it('two sources that name one category agree, two that differ do not', () => {
    const same = answer(row('KONZUM ZORBLATT OUTLET'), [filed('KONZUM ZORBLATT SHOP', '#4')], RULES)
    expect(same.agreed).toBeGreaterThan(0)
    expect(offersOf(same)[0]).toBe('#4')
    const differs = answer(
      row('KONZUM ZORBLATT', { counterparty: 'x' }),
      [filed('KONZUM ZORBLATT', EATING, { counterparty: 'y' })],
      RULES
    )
    expect(differs.agreed).toBe(0)
  })
})

describe('whose keyword it is', () => {
  it('a built-in word is the app’s, in any release’s spelling', () => {
    for (const word of ['konzum', '[uber]', 'uber', 'UBER', '[plaća]', 'plaća', 'neto plaća']) {
      expect(isOwnKeyword(word), word).toBe(false)
    }
  })

  it('every word a release had is the app’s, the ones no list has now included', () => {
    const shipped = Object.values(EARLIER_BUILT_IN_RULES)
      .flat(2)
      .flatMap((rule) => rule.keywords)
    expect(shipped.length).toBeGreaterThan(500)
    expect(shipped.filter(isOwnKeyword)).toEqual([])
    // Gone before the oldest of those sets.
    for (const word of ['apple', 'badminton', 'hbo']) expect(isOwnKeyword(word), word).toBe(false)
  })

  it('a word no release had is the person’s', () => {
    for (const word of ['zorblatt', '[plumbus]', 'plaćanje', 'konzum maxi']) {
      expect(isOwnKeyword(word), word).toBe(true)
    }
  })
})

describe('category names that say nothing', () => {
  it('Other and its like, as whole names', () => {
    for (const name of ['Other', ' ostalo ', 'RAZNO', 'Misc', 'Sonstiges']) {
      expect(isCatchAllName(name), name).toBe(true)
    }
    for (const name of ['Other income', 'Miscellany', 'General store', '']) {
      expect(isCatchAllName(name), name).toBe(false)
    }
  })

  it('no category yet, in the ways a sheet says it', () => {
    for (const name of ['', ' ', '-', '—', '?', 'n/a', 'None', 'Uncategorised', 'Bez kategorije']) {
      expect(saysNoCategory(name), name).toBe(true)
    }
    for (const name of ['Other', 'Nonesuch', 'A-Z']) expect(saysNoCategory(name), name).toBe(false)
  })
})

describe('what a request may pick', () => {
  it('a category by id or name, none, and nothing else', () => {
    expect(readCategoryChoice({ id: 4 })).toEqual({ id: 4 })
    expect(readCategoryChoice({ id: 4, accepted: true, more: 1 })).toEqual({
      id: 4,
      accepted: true,
    })
    expect(readCategoryChoice({ name: '  Gadgets ' })).toEqual({ name: 'Gadgets' })
    expect(readCategoryChoice({ none: true, id: 4 })).toEqual({ none: true })
    for (const bad of [
      null,
      4,
      'Gadgets',
      [],
      {},
      { id: '4' },
      { id: 0 },
      { id: 1.5 },
      { name: ' ' },
    ]) {
      expect(readCategoryChoice(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('which rows of an import are asked about', () => {
  const plan = (
    rows: { name: string; description?: string }[],
    guesses: unknown[] | null = null,
    more: Partial<Parameters<typeof planFiling>[0]> = {}
  ) =>
    planFiling({
      rows: rows.map(({ name, description = 'KONZUM PLUMBUS' }, index) => ({
        index,
        type: 'expense',
        date: '2026-11-05',
        description,
        beneficiary: '',
        payor: '',
        amount: 10,
        currency: 'EUR',
        account: 'Everyday',
        categoryName: name,
      })),
      stored: [],
      categories: CATEGORIES,
      rules: [{ category: 'Groceries', keywords: ['konzum'] }],
      guesses,
      choices: null,
      givenCategory: ({ categoryName }) => `=${categoryName.trim().toLowerCase()}`,
      isAppCategory: () => false,
      ...more,
    })

  it('those that name no category, or still the rules’ guess', () => {
    const { filing } = plan(
      [
        { name: 'Groceries' },
        { name: 'Other' },
        { name: 'Shopping' },
        { name: '' },
        { name: 'Groceries' },
      ],
      ['Groceries', '', 'Groceries', 'Groceries', null]
    )
    // The third was changed, the fourth emptied, and the last is the file's own.
    expect(filing.rows.map((one) => [one.index, one.given])).toEqual([
      [0, null],
      [1, null],
    ])
  })

  it('learn nothing from rows under Other, or under a category only the import files by', () => {
    const categories = [
      ...CATEGORIES,
      { id: 8, name: 'Other', type: 'expense' },
      { id: 9, name: 'Pocket moves', type: 'expense' },
    ]
    const under = (category_id: number) =>
      plan([{ name: '', description: 'QUIMBY PLUMBUS' }], null, {
        categories,
        isAppCategory: (name) => name === 'Pocket moves',
        stored: [
          {
            type: 'expense',
            date: '2026-10-01',
            description: 'QUIMBY PLUMBUS',
            amount: 4,
            category_id,
          },
        ],
      }).filing
    for (const id of [8, 9]) {
      expect(under(id)).toMatchObject({ learnedFrom: 0, rows: [{ filed: null, offers: [] }] })
    }
    expect(under(2)).toMatchObject({ learnedFrom: 1, rows: [{ filed: { category: { id: 2 } } }] })
  })

  it('and what the person picks for a row that has a category of its own', () => {
    const { byIndex, filing } = plan([{ name: 'Shopping' }, { name: 'Shopping' }], null, {
      choices: [{ id: 1 }, null],
    })
    expect(filing.rows).toEqual([])
    expect([...byIndex]).toEqual([[0, { name: 'Eating out', id: 1, by: null, chosen: true }]])
  })

  it('a new ledger takes a keyword’s word for the button, one with a hundred rows does not', () => {
    const first = plan([{ name: '' }])
    expect(first.filing.rows[0]).toMatchObject({ filed: null, ready: true })
    const stored = Array.from({ length: 100 }, (_, i) => ({
      type: 'expense',
      date: '2026-10-01',
      description: `QUIMBY ${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10)]}`,
      amount: i + 1,
      category_id: 2,
    }))
    expect(plan([{ name: '' }], null, { stored }).filing).toMatchObject({
      learnedFrom: 100,
      rows: [{ filed: null, ready: false }],
    })
  })

  it('beside a row with no offer, the categories most payees are under: payees, not rows', () => {
    const under = (category_id: number, payees: string[]) =>
      payees.map((description, i) => ({
        type: 'expense',
        date: '2026-10-01',
        description,
        amount: i + 1,
        category_id,
      }))
    const stored = [
      ...under(4, Array<string>(9).fill('ZORBLATT MARKET')),
      ...under(1, ['GAZORP GRILL', 'FLOOP DINER', 'SNORP CAFE', 'BLIP TAVERN']),
      ...under(2, ['QUIMBY TOOLS', 'FNORD SOCKS', 'WIBBLE BOOKS']),
      ...under(7, [
        'ANNA PLUMBUS',
        'BORIS PLUMBUS',
        'CARLA PLUMBUS',
        'DORA PLUMBUS',
        'EMIL PLUMBUS',
      ]),
    ]
    const categories = [...CATEGORIES, { id: 7, name: 'Lent', type: 'expense', holds_loans: 1 }]
    expect(plan([{ name: '' }], null, { stored, categories }).filing.usual).toEqual({
      expense: [
        { id: 1, name: 'Eating out' },
        { id: 2, name: 'Shopping' },
      ],
      income: [],
    })
  })
})
