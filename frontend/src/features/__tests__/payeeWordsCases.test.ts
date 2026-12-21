/**
 * The payee-words guard (shared/payeeWords.ts) and the scan's tracking (scanTracking.ts) on the
 * shapes an independent audit of 21 December 2026 tried: names that must be refused, payees that
 * must be kept, second plans at one payee, a price that moved, and two services at one price.
 * Invented names, shops and amounts; a seeded generator, so each run reads the same rows.
 */
import { describe, expect, it } from 'vitest'
import { matchBillPayments } from '../../../../shared/billMatcher'
import { payeeWordSample, payeeWordsRefusal, payeeWordStats } from '../../../../shared/payeeWords'
import { detectSubscriptions } from '../subscriptionDetection'
import type { MatchBill } from '../../../../shared/billMatcher'
import type { PayeeWordRow } from '../../../../shared/payeeWords'
import type { DetectableTransaction, ExistingBillLike } from '../subscriptionDetection'

const TODAY = '2026-12-21'

/** A seeded generator, so the rows are the same on every run. */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

const SHOPS = [
  'Alderwick',
  'Brambleton',
  'Corriveau',
  'Dunmarrow',
  'Elsworth',
  'Fennimore',
  'Galloway',
  'Harrowgate',
  'Islington',
  'Juniperra',
  'Kestrelby',
  'Larkspur',
  'Mirefield',
  'Northcote',
  'Oakhurst',
  'Pemberly',
]
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

type Row = PayeeWordRow & { id: number; amount: number; date: string; type: string }

/** Everyday rows, three a day back from TODAY, at random shops, categories and amounts. */
function everyday(n: number, seed = 11, over: (i: number) => Partial<Row> = () => ({})): Row[] {
  const rnd = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!
  return Array.from({ length: n }, (_, i) => ({
    id: 100_000 - i,
    date: new Date(Date.UTC(2026, 11, 21) - (i * 86_400_000) / 3).toISOString().slice(0, 10),
    type: rnd() < 0.05 ? 'income' : 'expense',
    category_id: 1 + Math.floor(rnd() * 12),
    description: pick(SHOPS),
    beneficiary: null,
    payor: null,
    amount: Math.round(rnd() * 9000) / 100 + 1,
    ...over(i),
  }))
}

/** `n` monthly rows on the 3rd, the newest this month. */
function monthly(n: number, make: (month: number, i: number) => Partial<Row>, from = 9000): Row[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11 - i, 3))
    return {
      id: from + i,
      date: d.toISOString().slice(0, 10),
      type: 'expense',
      category_id: 3,
      amount: 500,
      ...make(d.getUTCMonth(), i),
    }
  })
}

const verdict = (words: string, rows: readonly Row[]) =>
  payeeWordsRefusal(words, payeeWordStats(payeeWordSample(rows))) ?? 'accepted'

const ME = { beneficiary: 'Ivan Primjer', payor: 'Ivan Primjer' }

describe('words the guard refuses', () => {
  it.each([
    ['the holder on 82% of rows', (i: number) => (i % 100 < 82 ? ME : {})],
    ['the holder on 50% of rows', (i: number) => (i % 2 ? ME : {})],
    ['the holder on 8% of rows (one old sheet)', (i: number) => (i % 12 ? {} : ME)],
  ])('%s', (_name, over) => {
    expect(verdict('ivan primjer', everyday(2000, 11, over))).toBe('holder')
  })

  it("a second name beside the holder's, on fewer rows", () => {
    const rows = everyday(2000, 11, (i) =>
      i % 2 === 0 ? { beneficiary: 'Ivan Primjer' } : i % 3 ? { beneficiary: 'Maja Uzorak' } : {}
    )
    expect(verdict('ivan primjer', rows)).toBe('holder')
    expect(verdict('maja uzorak', rows)).toBe('holder')
  })

  it('the holder on every row of a new account of 15', () => {
    expect(
      verdict(
        'ivan primjer',
        everyday(15, 11, () => ME)
      )
    ).toBe('holder')
  })

  it('a payment app prefix on 30% of the rows', () => {
    const rnd = random(3)
    const rows = everyday(2000, 11, (i) =>
      rnd() < 0.3 ? { description: `Apple Pay ${SHOPS[i % SHOPS.length]!}` } : {}
    )
    expect(verdict('apple pay', rows)).toBe('holder')
  })
})

describe('words the guard keeps', () => {
  const rnd = random(7)
  const code = () =>
    Array.from(
      { length: 9 },
      () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(rnd() * 31)]
    ).join('')
  it.each([
    [
      'rent whose note names the month, 24 charges',
      'ana stanodavac',
      monthly(24, (m) => ({ beneficiary: 'Ana Stanodavac', description: `Rent ${MONTHS[m]!}` })),
    ],
    [
      'electricity whose amount and note change',
      'elektra primjer',
      monthly(24, (m) => ({
        beneficiary: 'Elektra Primjer',
        description: `Bill for ${MONTHS[m]!}`,
        amount: 40 + rnd() * 60,
      })),
    ],
    [
      'electricity with two refunds',
      'elektra primjer',
      monthly(24, (m, i) => ({
        beneficiary: 'Elektra Primjer',
        description: `Bill for ${MONTHS[m]!}`,
        amount: 40 + rnd() * 60,
        type: i % 12 === 5 ? 'income' : 'expense',
      })),
    ],
    [
      'an order code after the payee',
      'audible',
      monthly(24, () => ({ description: `AUDIBLE*${code()}`, amount: 9.95 })),
    ],
    [
      'a weekly cleaner with a note each time',
      'mila primjer',
      Array.from({ length: 80 }, (_, i) => ({
        id: 7000 + i,
        date: new Date(Date.UTC(2026, 11, 21) - i * 7 * 86_400_000).toISOString().slice(0, 10),
        type: 'expense',
        category_id: 4,
        amount: 35,
        beneficiary: 'Mila Primjer',
        description: ['Windows', 'Kitchen', 'Whole flat', 'Ironing', 'Bathroom'][i % 5]!,
      })),
    ],
    [
      'a landlord who is also a friend: 12 rents and 30 dinners',
      'ana stanodavac',
      [
        ...monthly(12, () => ({ beneficiary: 'Ana Stanodavac', description: 'Rent' })),
        ...Array.from({ length: 30 }, (_, i) => ({
          id: 8000 + i,
          date: new Date(Date.UTC(2026, 11, 21) - i * 36 * 86_400_000).toISOString().slice(0, 10),
          type: 'expense',
          category_id: 4 + (i % 5),
          beneficiary: 'Ana Stanodavac',
          description: ['Dinner', 'Cinema', 'Taxi', 'Gift', 'Tickets', 'Lunch'][i % 6]!,
          amount: 10 + rnd() * 40,
        })),
      ],
    ],
  ])('%s', (_name, words, own) => {
    expect(verdict(words, [...everyday(1900), ...own])).toBe('accepted')
  })

  it("a shop on 14 of a new account's 25 rows", () => {
    const rows = everyday(25, 11, (i) =>
      i < 14 ? { description: 'Brambleton Grocer', category_id: 1 + (i % 3), type: 'expense' } : {}
    )
    expect(verdict('brambleton grocer', rows)).toBe('accepted')
  })

  // Accepted on purpose: too few rows to tell it is a name. The scan's own rules keep other
  // services from reading tracked by it (below).
  it('a name on 1.5% of the rows, 30 in 22 months', () => {
    expect(
      verdict(
        'ivan primjer',
        everyday(2000, 11, (i) => (i % 66 ? {} : ME))
      )
    ).toBe('accepted')
  })

  it('lets the rent bill whose note names the month go on matching after 12 months', () => {
    const rents = monthly(12, (m) => ({
      beneficiary: 'Ana Stanodavac',
      description: `Rent ${MONTHS[m]!}`,
    }))
    const rows = [...everyday(1900), ...rents]
    const words = payeeWordStats(payeeWordSample(rows))
    const flat: MatchBill = {
      id: 1,
      name: 'Flat',
      amount: 500,
      frequency: 'monthly',
      due_date: '2026-12-03',
      payee_pattern: 'ana stanodavac',
    }
    const { links } = matchBillPayments({
      bills: [flat],
      charges: rents.map((r) => ({ ...r, type: 'expense' })),
      payments: [],
      decisions: [],
      today: TODAY,
      payeeWords: words,
    })
    expect(links.map((l) => l.transaction_id)).toContain(9000)
  })
})

/** Charges of one payee for the scan: `n` monthly on `day`, at `amount`. */
let nextId = 1

function charges(n: number, amount: number, description: string, day: number, back = 0) {
  return Array.from({ length: n }, (_, i) => ({
    id: nextId++,
    type: 'expense',
    category_id: 1,
    description,
    amount,
    currency: 'EUR',
    date: new Date(Date.UTC(2026, 11 - i - back, day)).toISOString().slice(0, 10),
  }))
}

const bill = (fields: Partial<ExistingBillLike>): ExistingBillLike => ({
  id: 1,
  name: 'Bill',
  amount: 10.99,
  frequency: 'monthly',
  is_active: 1,
  type: 'subscription',
  due_date: '2026-12-05',
  payee_words_inert: 0,
  ...fields,
})

/** What the scan says of each find: its name and amount, and the bill it reads tracked by. */
function scan(rows: DetectableTransaction[], bills: ExistingBillLike[]) {
  const words = payeeWordStats(payeeWordSample(rows as PayeeWordRow[]))
  return detectSubscriptions(rows, bills, { today: TODAY, payeeWords: words }).map((f) => ({
    name: f.name,
    amount: f.amount,
    tracked: f.alreadyTracked ? (f.trackedBy?.name ?? '(its name)') : null,
  }))
}

describe("a second thing from a bill's payee", () => {
  const music = bill({ name: 'Music', payee_pattern: 'apple com' })

  it.each([3, 6, 12])(
    'a new 2.99 for %i months beside the 10.99 a bill keeps is its own find',
    (n) => {
      const found = scan(
        [...charges(24, 10.99, 'APPLE.COM/BILL', 5), ...charges(n, 2.99, 'APPLE.COM/BILL', 9)],
        [music]
      )
      expect(found).toContainEqual({ name: 'Apple', amount: 10.99, tracked: 'Music' })
      expect(found).toContainEqual({ name: 'Apple', amount: 2.99, tracked: null })
    }
  )

  it('a yearly 99.99 beside a monthly 10.99 is its own find', () => {
    const found = scan(
      [
        ...charges(24, 10.99, 'APPLE.COM/BILL', 5),
        ...charges(1, 99.99, 'APPLE.COM/BILL', 9),
        ...charges(1, 99.99, 'APPLE.COM/BILL', 9, 12),
        ...charges(1, 99.99, 'APPLE.COM/BILL', 9, 24),
      ],
      [music]
    )
    expect(found.find((f) => Math.abs(f.amount - 99.99) < 0.005)?.tracked ?? null).toBeNull()
  })

  it("a tablet plan at 15 beside the phone bill's 45, at one telecom, is its own find", () => {
    const found = scan(
      [...charges(24, 45, 'TELEKOM PRIMJER', 5), ...charges(4, 15, 'TELEKOM PRIMJER', 9)],
      [bill({ name: 'Phone', amount: 45, payee_pattern: 'telekom primjer' })]
    )
    const tablet = found.filter((f) => Math.abs(f.amount - 15) < 0.005)
    expect(tablet).toHaveLength(1)
    expect(tablet[0]!.tracked).toBeNull()
  })

  it('a price that moved from 45 to 52 four months ago is still the bill', () => {
    const found = scan(
      [...charges(4, 52, 'TELEKOM PRIMJER', 5), ...charges(20, 45, 'TELEKOM PRIMJER', 5, 4)],
      [bill({ name: 'Phone', amount: 45, payee_pattern: 'telekom primjer' })]
    )
    expect(found.every((f) => f.tracked === 'Phone')).toBe(true)
  })
})

describe('two services at one price', () => {
  // The name sits on 24 rows only, too few for the holder rule: the Apple bill's words stay on.
  it('Audible at 9.95 is never tracked by an Apple bill of 9.99 whose words it carries', () => {
    const me = { beneficiary: 'Ivan Primjer' }
    const rows = [
      ...charges(12, 9.99, 'APPLE.COM/BILL', 5).map((r) => ({ ...r, ...me })),
      ...charges(12, 9.95, 'AUDIBLE*M3K9', 18).map((r) => ({ ...r, ...me })),
    ]
    const found = scan(rows, [bill({ name: 'Apple', amount: 9.99, payee_pattern: 'ivan primjer' })])
    expect(found).toContainEqual({ name: 'Audible', amount: 9.95, tracked: null })
  })
})
