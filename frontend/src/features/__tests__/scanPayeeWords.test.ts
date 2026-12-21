/**
 * The subscription scan on a profile whose sheet writes the account holder's own name in the
 * beneficiary and payor columns of most rows (shared/contract/holderProfile.ts). An Apple bill
 * that keeps that name as its payee words would read YouTube Premium and Audible as "Tracked as
 * Apple", and neither could be added. The payee-words guard (shared/payeeWords.ts) keeps the name
 * from being learned, and makes it inert where it was. Invented names and amounts.
 */
import { describe, expect, it } from 'vitest'
import { matchBillPayments, patternToLearn } from '../../../../shared/billMatcher'
import { HOLDER, HOLDER_TOO, holderRows } from '../../../../shared/contract/holderProfile'
import { payeeText } from '../../../../shared/payeeText'
import {
  keptPattern,
  payeeWordSample,
  payeeWordsRefusal,
  payeeWordStats,
  wordsToLearn,
} from '../../../../shared/payeeWords'
import { existingBillOf } from '../loans/loanPaymentBinding'
import { trackingOf } from '../scanTracking'
import { detectSubscriptions } from '../subscriptionDetection'
import type { MatchBill } from '../../../../shared/billMatcher'
import type { PayeeWordRow } from '../../../../shared/payeeWords'
import type { DetectableTransaction, ExistingBillLike } from '../subscriptionDetection'

const TODAY = '2026-07-16'

/** The holder profile's rows, with ids, as the scan and the runtimes read them. */
const ROWS: (DetectableTransaction & PayeeWordRow & { id: number })[] = holderRows(TODAY).map(
  (row, i) => ({ ...row, id: i + 1, currency: 'EUR' })
)
const WORDS = payeeWordStats(ROWS)

/** "Apple", which learned the holder's name before the guard. */
const apple = (fields: Partial<ExistingBillLike> = {}): ExistingBillLike => ({
  id: 3,
  name: 'Apple',
  type: 'subscription',
  amount: 2.99,
  frequency: 'monthly',
  due_date: '2026-07-10',
  payee_pattern: 'ana primjer',
  profile_id: 4,
  is_active: 1,
  ...fields,
})

const findOf = (found: ReturnType<typeof detectSubscriptions>, name: string) => {
  const hit = found.find((f) => f.name === name)
  expect(hit, `a find named ${name} among ${found.map((f) => f.name).join(', ')}`).toBeDefined()
  return hit!
}

describe("the account holder's own name", () => {
  it('is the holder words of a profile that writes it on most rows, in either spelling', () => {
    expect([...WORDS.holderWords].sort()).toEqual(['ana', 'primjer'])
    expect(payeeWordsRefusal('ana primjer', WORDS)).toBe('holder')
    expect(payeeWordsRefusal('primjer ana', WORDS)).toBe('holder')
    expect(payeeWordsRefusal('youtube premium', WORDS)).toBeNull()
    expect(payeeWordsRefusal('example cafe', WORDS)).toBeNull()
  })

  it('is not who an expense paid: the description is, and for income the payor', () => {
    const youtube = { beneficiary: HOLDER, description: 'YouTube Premium', payor: HOLDER_TOO }
    expect(payeeText(youtube, WORDS)).toBe('YouTube Premium')
    expect(
      payeeText({ beneficiary: HOLDER, description: '', payor: 'EXAMPLE EMPLOYER' }, WORDS)
    ).toBe('EXAMPLE EMPLOYER')
    // A transfer between the holder's own accounts names nobody.
    expect(payeeText({ beneficiary: HOLDER, payor: HOLDER_TOO }, WORDS)).toBe('')
    // Without the profile's rows, nothing is known about the name.
    expect(payeeText(youtube)).toBe(HOLDER)
  })

  it('is never learned from a charge linked to a bill: the payee beside it is', () => {
    const charge = {
      beneficiary: HOLDER,
      description: 'NORTHSIDE CLIMBING 0042',
      payor: HOLDER_TOO,
    }
    expect(patternToLearn({ name: 'Training' }, charge, WORDS)).toBe('northside climbing')
    expect(patternToLearn({ name: 'Training' }, { beneficiary: HOLDER }, WORDS)).toBeNull()
  })

  // Too few rows for holder words: the words are accepted. A wrong acceptance costs at most a
  // question, and the scan's own rules keep the find from reading tracked (below).
  it('is accepted on a small profile, too few rows to tell it is a name', () => {
    const few = payeeWordStats(
      [
        'YouTube Premium',
        'Audible',
        'APPLE.COM/BILL',
        'EXAMPLE MARKET 12',
        'NORTHSIDE GYM',
      ].flatMap((d, i) => [
        { id: 2 * i + 1, type: 'expense', description: d, payor: HOLDER_TOO, date: '2026-07-01' },
        { id: 2 * i + 2, type: 'expense', description: d, payor: HOLDER_TOO, date: '2026-06-01' },
      ])
    )
    expect(few.holderWords.size).toBe(0)
    expect(payeeWordsRefusal('primjer ana', few)).toBeNull()
  })
})

describe('the scan, with an Apple bill that learned the holder name', () => {
  it('does not read YouTube Premium or Audible as tracked by Apple', () => {
    const found = detectSubscriptions(ROWS, [apple()], { today: TODAY, payeeWords: WORDS })
    for (const name of ['YouTube Premium', 'Audible']) {
      const find = findOf(found, name)
      expect(find.alreadyTracked, name).toBe(false)
      expect(find.trackedBy, name).toBeUndefined()
    }
  })

  it('does not either when the runtime says the words are inert, with no rows of its own', () => {
    const found = detectSubscriptions(ROWS, [apple({ payee_words_inert: true })], {
      today: TODAY,
    })
    expect(findOf(found, 'YouTube Premium').alreadyTracked).toBe(false)
  })

  // With words alone deciding, every find carrying the name is Apple's.
  it('read them as Apple when words alone decided', () => {
    const youtube = ROWS.filter((row) => row.description === 'YouTube Premium').map((row) => ({
      id: row.id,
      texts: row,
      date: row.date,
    }))
    expect(trackingOf(youtube, [apple()], undefined).by).toEqual({ id: 3, name: 'Apple' })
  })

  it("groups no payments under the holder's name, and offers no link with it", () => {
    const found = detectSubscriptions(
      ROWS,
      [apple({ payee_pattern: null, amount: 13.99, due_date: TODAY })],
      {
        today: TODAY,
        payeeWords: WORDS,
      }
    )
    expect(found.map((f) => f.name)).not.toContain(HOLDER)
    for (const find of found) expect(find.payeePattern ?? '').not.toContain('primjer')
    // A bill named for Apple is no bill of YouTube Premium's, of its price or not.
    const youtube = findOf(found, 'YouTube Premium')
    expect(youtube.looksLike).toBeUndefined()
    expect(youtube.couldBe).toBeUndefined()
  })
})

describe('the matcher, with the inert words', () => {
  const bill = (fields: Partial<MatchBill> = {}): MatchBill => ({
    id: 3,
    name: 'Apple',
    amount: 13.99,
    frequency: 'monthly',
    due_date: TODAY,
    payee_pattern: 'ana primjer',
    ...fields,
  })
  const charges = ROWS.filter((row) => row.type === 'expense').map((row) => ({
    ...row,
    type: 'expense',
  }))
  const run = (b: MatchBill, words?: typeof WORDS) =>
    matchBillPayments({
      bills: [b],
      charges,
      payments: [],
      decisions: [],
      today: TODAY,
      payeeWords: words,
    })

  it("pays no bill with the holder's charges, by the profile's rows or by the bill's verdict", () => {
    expect(run(bill(), WORDS)).toEqual({ links: [], takeovers: [], checks: [] })
    expect(run(bill({ payee_words_inert: 1 }))).toEqual({ links: [], takeovers: [], checks: [] })
    // Before the guard, today's YouTube Premium charge paid Apple.
    expect(run(bill()).links).toHaveLength(1)
  })
})

describe('the loan binding', () => {
  it('takes no bill whose saved words are inert for the one the charges belong to', () => {
    const charge = {
      id: 9,
      date: TODAY,
      amount: 13.99,
      profile_id: 4,
      account_id: null,
      description: 'YouTube Premium',
      beneficiary: HOLDER,
    }
    const bills = [
      { id: 3, profile_id: 4, name: 'Apple', amount: 2.99, payee_pattern: 'ana primjer' },
    ]
    expect(existingBillOf(bills, new Map(), [charge])?.id).toBe(3)
    expect(
      existingBillOf([{ ...bills[0]!, payee_words_inert: true }], new Map(), [charge])
    ).toBeNull()
  })
})

describe('words that name a payee', () => {
  it('are kept for a marketplace whose charges are filed under five categories', () => {
    const rows = [1, 2, 3, 4, 5].map((category, i) => ({
      id: i + 1,
      type: 'expense',
      description: 'EXAMPLE MARKETPLACE EU',
      category_id: category,
      date: `2026-07-0${i + 1}`,
    }))
    expect(wordsToLearn('example marketplace', payeeWordStats(rows))).toBe('example marketplace')
  })

  it('are refused when most of the rows carrying them are transfers, and from a transfer', () => {
    const transfers = [1, 2, 3].map((i) => ({
      id: i,
      type: 'expense',
      beneficiary: 'EXAMPLE PERSON',
      category_id: 70,
      date: `2026-07-0${i}`,
    }))
    const words = payeeWordStats(
      [...transfers, { id: 4, type: 'expense', beneficiary: 'EXAMPLE PERSON', date: '2026-07-09' }],
      [{ id: 70, name: 'Transfers', type: 'expense' }]
    )
    expect(payeeWordsRefusal('example person', words)).toBe('transfers')
    expect(wordsToLearn('example gym', words, { transfer: true })).toBeNull()
    expect(keptPattern({ payee_pattern: 'example person' }, words)).toBe('')
  })
})

/** Invented payees, no two sharing a word. */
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
  'Quillon',
  'Rookwood',
  'Stellane',
  'Thistlemoor',
]

/** `n` rows of everyday spending, each naming its shop, with `name(i)` as the beneficiary. */
function sheet(n: number, name: (i: number) => string, describe = (i: number) => SHOPS[i % 20]!) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    type: i % 25 === 0 ? 'income' : 'expense',
    description: `${describe(i)} ${1000 + i}`,
    beneficiary: name(i),
    category_id: 1 + (i % 8),
    date: `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
  }))
}

describe('a name is judged by how far it spreads, not by its share alone', () => {
  it('refuses two names on one sheet, each beside everyone the person pays', () => {
    const words = payeeWordStats(
      sheet(2000, (i) => (i % 2 === 0 ? 'ANA PRIMJER' : i % 3 !== 0 ? 'MARKO UZORAK' : ''))
    )
    expect(payeeWordsRefusal('ana primjer', words)).not.toBeNull()
    expect(payeeWordsRefusal('marko uzorak', words)).not.toBeNull()
    expect(payeeWordsRefusal('alderwick', words)).toBeNull()
  })

  it("refuses both names of a couple's sheet, about half each", () => {
    const words = payeeWordStats(sheet(400, (i) => (i % 2 === 0 ? 'ANA PRIMJER' : 'IVO UZORAK')))
    expect(payeeWordsRefusal('ana primjer', words)).toBe('holder')
    expect(payeeWordsRefusal('ivo uzorak', words)).toBe('holder')
  })

  it('refuses a name on 40% of the rows', () => {
    const words = payeeWordStats(sheet(500, (i) => (i % 5 < 2 ? 'ANA PRIMJER' : '')))
    expect(payeeWordsRefusal('ana primjer', words)).toBe('holder')
  })

  it('refuses a payment app prefix on 30% of the rows, and keeps the shop behind it', () => {
    const words = payeeWordStats(
      sheet(
        500,
        () => '',
        (i) => (i % 10 < 3 ? `Apple Pay ${SHOPS[i % 20]!}` : SHOPS[i % 20]!)
      )
    )
    expect(payeeWordsRefusal('apple pay', words)).not.toBeNull()
    expect(payeeWordsRefusal('alderwick', words)).toBeNull()
  })

  it("takes no shop for the holder on a new account's 25 rows, 14 of them at that shop", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      type: 'expense',
      description: i < 14 ? 'Brambleton Grocer' : SHOPS[i]!,
      payor: HOLDER_TOO,
      category_id: i < 14 ? 1 : 2 + (i % 4),
      date: `2026-07-${String(1 + i).padStart(2, '0')}`,
    }))
    const words = payeeWordStats(rows)
    expect(words.holderWords.has('brambleton')).toBe(false)
    expect(payeeWordsRefusal('brambleton grocer', words)).toBeNull()
  })

  it('still refuses the holder name after 1,500 newer rows that carry none of it', () => {
    const older = sheet(2000, (i) => (i % 2 === 0 ? HOLDER : ''))
    const newer = sheet(1500, () => '').map((row, i) => ({
      ...row,
      id: 5000 + i,
      date: `2027-0${1 + (i % 6)}-${String(1 + (i % 28)).padStart(2, '0')}`,
    }))
    const words = payeeWordStats(payeeWordSample([...newer, ...older]))
    expect(payeeWordsRefusal('ana primjer', words)).not.toBeNull()
    expect(
      wordsToLearn(
        patternToLearn({ name: 'Training' }, { beneficiary: HOLDER, payor: HOLDER_TOO }, words),
        words
      )
    ).toBeNull()
  })
})

// Three subscriptions billed by APPLE.COM/BILL were one find, and with iCloud saved the 19.95 one
// read "Tracked as iCloud storage".
describe('a payee that sells several subscriptions', () => {
  const months = ['02', '03', '04', '05', '06', '07']
  const apple = (amount: number, day: string, from: number) =>
    months.map((m, i) => ({
      id: from + i,
      description: 'APPLE.COM/BILL',
      amount,
      date: `2026-${m}-${day}`,
      type: 'expense',
      currency: 'EUR',
    }))
  const charges = [
    ...apple(2.99, '03', 100),
    ...apple(10.99, '08', 200),
    ...apple(19.95, '12', 300),
  ]
  const icloud: ExistingBillLike = {
    id: 5,
    name: 'iCloud storage',
    amount: 2.99,
    frequency: 'monthly',
    due_date: '2026-08-03',
    payee_pattern: 'apple com bill',
    profile_id: 4,
    is_active: 1,
  }

  it('is one find for each steady price, and only the bill of that price tracks it', () => {
    const found = detectSubscriptions(charges, [icloud], { today: TODAY }).filter(
      (f) => f.name === 'Apple'
    )
    expect(found.map((f) => f.amount).sort((a, b) => a - b)).toEqual([2.99, 10.99, 19.95])
    const byAmount = (amount: number) => found.find((f) => Math.abs(f.amount - amount) < 0.005)!
    expect(byAmount(2.99).trackedBy).toEqual({ id: 5, name: 'iCloud storage' })
    expect(byAmount(10.99).alreadyTracked).toBe(false)
    expect(byAmount(19.95).alreadyTracked).toBe(false)
    expect(new Set(found.map((f) => f.key)).size).toBe(3)
  })

  it("is tracked at a price whose charge pays a bill, whatever the bill's words", () => {
    const found = detectSubscriptions(charges, [{ ...icloud, payee_pattern: null }], {
      today: TODAY,
      linkedTransactionIds: new Map([[305, 5]]),
    }).filter((f) => f.name === 'Apple')
    expect(found.find((f) => Math.abs(f.amount - 19.95) < 0.005)?.trackedBy).toEqual({
      id: 5,
      name: 'iCloud storage',
    })
    expect(found.find((f) => Math.abs(f.amount - 2.99) < 0.005)?.alreadyTracked).toBe(false)
  })
})

describe('one price per find at a payee that sells several things, for plans that still run', () => {
  const DECEMBER = '2026-12-21'
  let id = 500
  /** A monthly APPLE.COM/BILL charge on `day` for each month in `months` (1 to 12) of 2026. */
  const monthlyIn = (amount: number, months: number[], day: string, currency = 'EUR') =>
    months.map((m) => ({
      id: id++,
      description: 'APPLE.COM/BILL',
      amount,
      date: `2026-${String(m).padStart(2, '0')}-${day}`,
      type: 'expense',
      currency,
    }))
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const apples = (rows: DetectableTransaction[]) =>
    detectSubscriptions(rows, [], { today: DECEMBER }).filter((f) => f.name === 'Apple')

  it('is one find at the new price when a plan moved from 2.99 to 3.99', () => {
    const found = apples([
      ...monthlyIn(2.99, range(1, 8), '04'),
      ...monthlyIn(3.99, range(9, 12), '04'),
    ])
    expect(found.map((f) => f.amount)).toEqual([3.99])
  })

  it('offers no find for a plan that ended in May beside one that still runs', () => {
    const found = apples([
      ...monthlyIn(9.99, range(1, 5), '10'),
      ...monthlyIn(2.99, range(1, 12), '04'),
    ])
    expect(found.map((f) => f.amount)).toEqual([2.99])
  })

  it('keeps two plans of one price in two currencies apart, each with its own key', () => {
    const found = apples([
      ...monthlyIn(9.99, range(1, 12), '04', 'EUR'),
      ...monthlyIn(9.99, range(1, 12), '12', 'USD'),
    ])
    expect(found).toHaveLength(2)
    expect(new Set(found.map((f) => f.key)).size).toBe(2)
  })
})
