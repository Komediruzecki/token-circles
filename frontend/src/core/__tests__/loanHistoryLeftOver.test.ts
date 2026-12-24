import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { marksOf } from '../../../../shared/loanHistory/identity'
import { mayBeTheLoans } from '../../../../shared/loanHistory/leftOver'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import {
  DUE,
  everyday,
  HOLDER,
  larger,
  LOAN,
  months,
  offered,
  paid,
  propose,
  row,
  shopping,
  SHOPS,
  TODAY,
  unrelated,
} from './loanHistoryAccounts'
import type { LoanHistoryProposal } from '../../../../shared/loanHistory/types'
import type { Row } from './loanHistoryAccounts'

// What is left of the payee's charges once every installment is paired is asked about one by one, as
// a fee or an extra payment the plan does not have. Only the words speak for such a charge, no due
// date and no amount, so what the rows say together decides: a loan has a few fees and extra
// payments, while the account holder's name, or the bank the person has their account at, is on all
// sorts of rows. The other way round, what the loan's own payments say must find them again.

/** The rows asked about as a fee or an extra payment. */
const oneOffs = (p: LoanHistoryProposal) =>
  p.questions
    .filter((q) => q.links[0]!.role !== 'installment')
    .map((q) => q.links[0]!.transaction_id)
    .sort((a, b) => a - b)
const ids = (rows: readonly Row[]) => rows.map((r) => r.id).sort((a, b) => a - b)
/** The bank's rows of everybody else, which carry none of the payee's words. */
const bankRows = (aMonth: number) =>
  everyday(aMonth, (n) => [null, `${SHOPS[n % SHOPS.length]!.toUpperCase()} ZAGREB`])
/** One row a month, `day` days after the due date, all in one category. */
const monthly = (
  who: string | null,
  what: string | null,
  amount: number,
  day: number,
  category = 3
) =>
  DUE.map((due) => row(addDays(due.date, day), who, what, amount, null, { category_id: category }))
/** One question for every month: none left out, nothing else offered. */
const findsEveryMonth = (p: LoanHistoryProposal, charges: readonly Row[], linked = 0) => {
  expect(unrelated(p, charges)).toEqual([])
  expect(months(p, charges).size).toBe(DUE.length - linked)
  expect(p.counts.not_found).toBe(0)
}

describe("the account holder's name on the payments", () => {
  const name = () => paid(() => [HOLDER, null])

  for (const [often, aMonth] of [
    ['one other row a month', 1],
    ['two other rows a month', 2],
  ] as const) {
    it(`and on ${often} beside the bank's rows: none of those is offered`, () => {
      const loan = name()
      const charges = [...loan, ...shopping(HOLDER, aMonth), ...bankRows(8)]
      findsEveryMonth(propose(charges, loan.slice(0, 1)), charges, 1)
      expect(offered(propose(charges, loan))).toEqual([])
    })
  }

  it('and on every row of a sheet with no categories', () => {
    const loan = name()
    const charges = [...loan, ...shopping(HOLDER)].map((r) => ({ ...r, category_id: null }))
    findsEveryMonth(propose(charges, loan.slice(0, 1)), charges, 1)
    expect(offered(propose(charges, loan))).toEqual([])
  })

  it('and on every row of a sheet with no descriptions, with categories or without', () => {
    for (const category of [undefined, null]) {
      const loan = name()
      const charges = [...loan, ...everyday(8, () => [HOLDER, null])].map((r) => ({
        ...r,
        ...(category === undefined ? {} : { category_id: category }),
      }))
      findsEveryMonth(propose(charges, loan.slice(0, 1)), charges, 1)
      expect(offered(propose(charges, loan))).toEqual([])
    }
  })

  it('is asked about a few cents off the plan, and in whole amounts', () => {
    for (const change of [(n: number) => n + 0.1, Math.round]) {
      const loan = name().map((r) => ({ ...r, amount: change(r.amount), category_id: null }))
      const charges = [...loan, ...shopping(HOLDER)]
      for (const linked of [0, 1, 3]) {
        const p = propose(charges, loan.slice(0, linked))
        findsEveryMonth(p, charges, linked)
        expect(p.questions).toHaveLength(1)
      }
    }
  })
})

describe('a row that says only the name', () => {
  it('pays a month only at the amount of the plan, however many payments say no more', () => {
    // The first year's payments left another account; every fourth of the later ones is blank.
    const loan = paid((m) => [HOLDER, m % 4 === 0 ? null : 'Kuca kredit']).slice(12)
    const others = larger(() => [HOLDER, null])
    const charges = [...loan, ...others, ...shopping(HOLDER)]
    for (const linked of [0, 1, 4]) {
      const p = propose(charges, loan.slice(0, linked))
      expect(unrelated(p, charges)).toEqual([])
      expect(months(p, charges).size).toBe(loan.length - linked)
    }
  })
})

describe('the bank the person has their account at', () => {
  const BANK = 'Banka Primjer'
  const FEE = 'Naknada za paket'
  const WORDS = 'banka primjer'

  it('is not the loan: its monthly account fee is not one of the loan', () => {
    for (const what of ['Rata kredita 4471-02', null]) {
      const loan = paid(() => [BANK, what])
      const charges = [...loan, ...monthly(BANK, FEE, 3.5, 5), ...bankRows(8)]
      findsEveryMonth(propose(charges, [], WORDS), charges)
      findsEveryMonth(propose(charges, loan.slice(0, 1), WORDS), charges, 1)
      expect(offered(propose(charges, loan, WORDS))).toEqual([])
    }
  })

  it('nor is that fee a part of a payment that is right without it', () => {
    // 7% under the plan, month after month: 3.50 more is as near to the month before.
    const loan = paid(() => [BANK, 'Rata kredita 4471-02'], 0.93)
    const charges = [...loan, ...monthly(BANK, FEE, 3.5, 1), ...bankRows(8)]
    findsEveryMonth(propose(charges, [], WORDS), charges)
  })

  it('nor are its cash withdrawals and its card', () => {
    const loan = paid(() => [BANK, null])
    const charges = [
      ...loan,
      ...monthly(BANK, FEE, 3.5, 5, 3),
      ...monthly(BANK, 'Isplata bankomat', 60, 12, 3).filter((_, i) => i % 2 === 0),
      ...monthly(BANK, 'Kartica', 45, 17, 3).filter((_, i) => i % 3 === 0),
      ...bankRows(8),
    ]
    findsEveryMonth(propose(charges, [], WORDS), charges)
    expect(offered(propose(charges, loan, WORDS))).toEqual([])
  })

  it('still finds payments at another amount than the plan', () => {
    // Five other kinds of row make the bank's name everybody's; the payments are 7% under the plan.
    const kinds = [FEE, 'Isplata bankomat', 'Kartica', 'Osiguranje putno', 'Tecaj konverzija']
    const others = kinds.flatMap((what, k) => monthly(BANK, what, 2 + 9 * k, 3 + 4 * k, 2 + k))
    for (const what of ['Rata kredita 4471-02', null]) {
      const loan = paid(() => [BANK, what], 0.93)
      const charges = [...loan, ...others, ...bankRows(4)]
      const p = propose(charges, [], WORDS)
      findsEveryMonth(p, charges)
      expect(p.found).toEqual([])
      expect(p.questions).toHaveLength(1)
      findsEveryMonth(propose(charges, loan.slice(0, 1), WORDS), charges, 1)
    }
  })

  it('but for the months nothing paid none of its other rows, however few of all rows they are', () => {
    const later = paid(() => [BANK, null]).slice(12)
    const others = shopping(BANK, 1).slice(0, 10)
    const own = [...later, ...others, ...larger(() => [BANK, null])]
    for (const aMonth of [4, 40]) {
      const charges = [...own, ...bankRows(aMonth)]
      for (const linked of [0, 1, 4]) {
        const p = propose(charges, later.slice(0, linked), WORDS)
        expect(unrelated(p, charges)).toEqual([])
        expect(months(p, charges).size).toBe(later.length - linked)
      }
    }
  })

  it('asks about a fee in its words before a payment is linked', () => {
    const loan = paid(() => [BANK, 'Rata 4471-02'])
    const fee = row(addDays(DUE[5]!.date, 4), BANK, 'Procjena nekretnine', 90)
    const charges = [...loan, fee, ...bankRows(8)]
    expect(oneOffs(propose(charges, [], WORDS))).toEqual([fee.id])
  })
})

describe('a person who lent the money', () => {
  const ANA = 'Ana Primjerak'
  const for_ = ['rodendan', 'vecera', 'put', 'karte', 'poklon', 'rezije']
  const others = everyday(3, (n) => [ANA, for_[n % for_.length]!])

  it('is paid less than the plan says: every payment is asked about after the first link', () => {
    for (const share of [0.9, 0.8]) {
      const loan = paid(() => [ANA, null], share)
      const charges = [...loan, ...others, ...bankRows(4)]
      const p = propose(charges, loan.slice(0, 1))
      findsEveryMonth(p, charges, 1)
      expect(p.questions).toHaveLength(1)
    }
  })

  it('and after the first payment on its bill', () => {
    const loan = paid(() => [ANA, null], 0.8)
    const charges = [...loan, ...others, ...bankRows(4)]
    const [first] = loan
    const p = proposeLoanHistory({
      loan: LOAN,
      today: TODAY,
      charges,
      loanPayments: [],
      billPayments: [
        {
          id: 1,
          occurrence: DUE[0]!.date,
          paid_date: first!.date,
          transaction_id: first!.id,
          amount: first!.amount,
        },
      ],
      decisions: [],
      payeePattern: 'ana primjerak',
    })
    findsEveryMonth(p, charges, 1)
  })

  it("is found by the bill's payee words before it", () => {
    const loan = paid(() => [ANA, null], 0.92)
    const charges = [...loan, ...others, ...bankRows(4)]
    findsEveryMonth(propose(charges, [], 'ana primjerak'), charges)
  })
})

describe('payments at another amount than the plan', () => {
  it("are asked about in only some of the payee's words", () => {
    // The last eight left the name out, and paid a fifth less.
    const loan = [
      ...paid(() => [HOLDER, 'Kucica']).slice(0, -8),
      ...paid(() => [null, 'Kucica'], 0.8).slice(-8),
    ]
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 3))
    findsEveryMonth(p, charges, 3)
    expect(p.questions.map((q) => q.kind)).toEqual(['payee'])
  })

  it('are asked about with their second part', () => {
    const TEXT = ['Banka Primjer', 'Kredit stan'] as const
    const loan = paid(() => [...TEXT], 0.8).flatMap((payment, m) =>
      m % 6 === 5
        ? [0, 1].map((day) =>
            row(addDays(payment.date, day), ...TEXT, payment.amount / 2, payment.month)
          )
        : [payment]
    )
    const charges = [...loan, ...bankRows(8)]
    const p = propose(charges, loan.slice(0, 1))
    findsEveryMonth(p, charges, 1)
    expect(offered(p)).toHaveLength(loan.length - 1)
  })
})

describe('what the charges in the same words say together', () => {
  /** `n` charges in the words "Kuca kredit" beside `kinds` other words, in `categories`. */
  const some = (n: number, kinds: number, categories = 1, by: 'words' | 'same' = 'words') =>
    Array.from({ length: n }, (_, i) => ({
      charge: row(
        addDays(DUE[i % DUE.length]!.date, 4),
        null,
        `Kuca kredit ${SHOPS[i % kinds]!}`,
        20 + i,
        null,
        { category_id: 1 + (i % categories) }
      ),
      naming: { by, words: ['kuca', 'kredit'] },
    }))

  it('five other things beside them are too many, and so are three categories', () => {
    const asked = (kinds: number, categories: number) =>
      mayBeTheLoans(some(10, kinds, categories), 40).size
    expect(asked(4, 2)).toBe(10)
    expect(asked(5, 1)).toBe(0)
    expect(asked(1, 3)).toBe(0)
    // However late they come: five in the same words first, then five others.
    const late = [...some(5, 1), ...some(5, 5).reverse()]
    expect(mayBeTheLoans(late, 40).size).toBe(0)
  })

  it('in the very words of the payments, a quarter more than the due dates are not too many', () => {
    expect(mayBeTheLoans(some(50, 1, 1, 'same'), 40).size).toBe(50)
    expect(mayBeTheLoans(some(51, 1, 1, 'same'), 40).size).toBe(0)
  })

  it('those in the very words do not make the others too many', () => {
    const both = [...some(16, 1, 1, 'same'), ...some(10, 1)]
    expect(mayBeTheLoans(both, 40).size).toBe(26)
    expect(mayBeTheLoans(some(21, 1), 40).size).toBe(0)
  })

  it('fewer than eight are asked about on a new loan too', () => {
    expect(mayBeTheLoans(some(7, 7, 7), 4).size).toBe(7)
    expect(mayBeTheLoans(some(8, 1), 4).size).toBe(0)
  })
})

describe("the loan's own fees and extra payments", () => {
  const NUMBER = 'Kredit 4471-02'

  it('are all asked about by its number, whatever they are for', () => {
    const loan = paid(() => ['Banka Primjer', NUMBER])
    const kinds = ['Opomena', 'Zatezna kamata', 'Procjena', 'Obrada', 'Osiguranje', 'Prijevremeno']
    const own = [
      ...monthly('Banka Primjer', `Vodjenje ${NUMBER}`, 2, 1),
      ...kinds.map((what, i) =>
        row(
          addDays(DUE[4 * i]!.date, 6),
          'Banka Primjer',
          `${what} ${NUMBER}`,
          i === 5 ? 3000 : 12 + i
        )
      ),
    ]
    const charges = [...loan, ...own, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it('are asked about by its number from before the payout, and on a new loan', () => {
    const loan = paid(() => ['Banka Primjer', NUMBER])
    const payout = addDays(DUE[0]!.date, -20)
    const early = row(addDays(payout, -5), 'Banka Primjer', `Obrada ${NUMBER}`, 90)
    const charges = [...loan, early, ...bankRows(8)]
    const p = propose(charges, loan, undefined, { payout_date: payout })
    expect(oneOffs(p)).toEqual([early.id])
    // Two payments and five fees in two months: more rows a month than a loan is charged for long.
    const two = paid(() => [null, '4471-02']).slice(-2)
    const fees = ['procjena', 'obrada', 'osiguranje', 'javni biljeznik', 'opomena'].map((what, i) =>
      row(addDays(DUE[DUE.length - 1 - (i % 2)]!.date, 1 + i), null, `4471-02 ${what}`, 12 + i)
    )
    const fresh = [...two, ...fees, ...shopping(null)]
    expect(oneOffs(propose(fresh, two))).toEqual(ids(fees))
  })

  it('are told by the longest way the payments are written', () => {
    // First in a sheet, then in the bank's words, which hold the sheet's.
    const loan = paid((m) => (m < 18 ? [null, 'Kuca'] : ['Banka Primjer', 'Kuca']))
    const own = [row(addDays(DUE[25]!.date, 4), 'Banka Primjer', 'Kuca trosak', 24.5)]
    const others = everyday(1, (n) => [null, `Kuca ${SHOPS[n % 3]!}`]).slice(0, 7)
    const charges = [...loan, ...own, ...others, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it("are told by two of the payments' own words, not by one that another loan has too", () => {
    const loan = paid(() => ['Banka Primjer', 'Kuca kredit'])
    const own = [row(addDays(DUE[5]!.date, 4), null, 'Kuca kredit trosak', 24.5)]
    const others = [
      ...monthly('Banka Primjer', 'Paket', 3.5, 8),
      row(addDays(DUE[7]!.date, 4), null, 'Kredit auto', 60),
      row(addDays(DUE[8]!.date, 4), null, 'Kredit auto', 60),
    ]
    const charges = [...loan, ...own, ...others, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it('are asked about however often one text comes, up to every other month', () => {
    const loan = paid(() => ['Banka Primjer', 'Kredit stan'])
    const extra = monthly('Banka Primjer', 'Kredit stan kamata', 1500, 9)
    const some = extra.filter((_, i) => i % 3 === 0)
    expect(some.length).toBeGreaterThan(8)
    const charges = [...loan, ...some, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(some))
    // Every month, beside words that say something else too, they are another thing that is paid.
    const all = [...loan, ...extra, ...bankRows(8)]
    expect(oneOffs(propose(all, loan))).toEqual([])
  })

  it('are asked about every month where they say they are extra payments, whatever else they say', () => {
    const notes = ['bonus', 'poklon', 'povrat poreza', 'stednja', 'prodaja auta', 'dodatno']
    for (const [words, extra] of [
      ['Kredit stan', 'Kredit stan prijevremena otplata'],
      ['Kredit stan', 'Kredit stan dio prijevremene otplate'],
      ['Kredit stan', 'Kredit stan uplata za prijevremenu otplatu'],
      ['Kredit stan', 'Kredit stan placeno prijevremeno'],
      ['Mortgage', 'Mortgage overpayment'],
      ['Home', 'Home prepayment'],
      ['Haus', 'Haus Sondertilgung'],
    ] as const) {
      const loan = paid(() => ['Banka Primjer', words])
      const more = DUE.map((due, m) =>
        row(addDays(due.date, 9), 'Banka Primjer', `${extra} ${notes[m % 6]!}`, 100, null, {
          category_id: 3 + (m % 4),
        })
      )
      const charges = [...loan, ...more, ...bankRows(8)]
      const p = propose(charges, loan)
      expect(oneOffs(p)).toEqual(ids(more))
      // An extra payment, not a fee, though it is less than an installment.
      expect(new Set(p.questions.map((q) => q.links[0]!.role))).toEqual(new Set(['extra']))
    }
  })

  it("are not told by a number on three rows a month: that is the account's", () => {
    // Whether the payments say more than the number or not.
    for (const words of ['Rata 556677', '556677']) {
      const loan = paid(() => ['Banka Primjer', words])
      const others = [
        ...monthly('Banka Primjer', 'Naknada 556677', 3, 1),
        ...monthly('Banka Primjer', 'Poruke 556677', 1.2, 2),
      ]
      const charges = [...loan, ...others, ...bankRows(8)]
      expect(oneOffs(propose(charges, loan))).toEqual([])
      const p = propose(charges, loan.slice(0, 3))
      expect(unrelated(p, charges)).toEqual([])
      expect(months(p, charges).size).toBe(DUE.length - 3)
    }
  })

  it('nor by a word for an extra payment that the payments themselves say', () => {
    const loan = paid(() => ['Northwind Prepayment', null])
    const others = monthly('Northwind Prepayment', 'izvadak', 2.5, 9)
    const charges = [...loan, ...others, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual([])
  })

  it('are asked about once a month in the very words of the payments', () => {
    const loan = paid(() => [null, 'Kuca'])
    const extra = monthly(null, 'Kuca', 60, 9)
    const charges = [...loan, ...extra, ...shopping(null)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(extra))
    const twice = [...charges, ...monthly(null, 'Kuca', 45, 14)]
    expect(oneOffs(propose(twice, loan))).toEqual([])
  })

  it('are asked about while they are few, whatever they say; eight are weighed', () => {
    const loan = paid(() => [HOLDER, null])
    const some = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        row(addDays(DUE[3 * i]!.date, 6), HOLDER, SHOPS[i % SHOPS.length]!, 20 + i)
      )
    for (const [n, asked] of [
      [7, 7],
      [8, 0],
    ] as const) {
      const others = some(n)
      const charges = [...loan, ...others, ...bankRows(8)]
      expect(oneOffs(propose(charges, loan))).toHaveLength(asked)
    }
  })

  it('are told from another loan that goes by the same word', () => {
    const loan = paid(() => [null, 'Kredit'])
    const car = monthly(null, 'Kredit auto', 60, 12)
    const own = [
      row(addDays(DUE[5]!.date, 4), null, 'Kredit prijevremena otplata', 3000),
      row(addDays(DUE[9]!.date, 4), null, 'Kredit otplata glavnice', 1500),
    ]
    const charges = [...loan, ...car, ...own, ...shopping(null)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it('are told from rows that carry only some of their words', () => {
    // The name is on a few more rows than the payments: most of its rows are the loan's.
    const loan = paid(() => [HOLDER, 'Kuca'])
    const others = shopping(HOLDER, 1).slice(0, 10)
    const own = [row(addDays(DUE[5]!.date, 4), HOLDER, 'Kuca naknada', 24.5)]
    const charges = [...loan, ...others, ...own, ...bankRows(8)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it('are told from the rows that carry only the name beside them', () => {
    // Every eighth payment says only the name; the sheet has no categories.
    const loan = paid((m) => [HOLDER, m % 8 === 0 ? null : 'Kuca kredit'])
    const own = [
      row(addDays(DUE[5]!.date, 4), HOLDER, 'Kuca kredit naknada', 24.5),
      row(addDays(DUE[9]!.date, 4), HOLDER, 'Kuca kredit', 3000),
    ]
    const charges = [...loan, ...own, ...shopping(HOLDER)].map((r) => ({ ...r, category_id: null }))
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })
})

describe('one word for the payee', () => {
  const others = ['struja', 'voda', 'lampa']
  /** One payment linked, and what is asked about of `own`, with rows of `word` and something else. */
  const asks = (word: string, own: readonly string[], more: readonly Row[] = []) => {
    const loan = paid(() => [null, word])
    const rows = own.map((what, i) =>
      row(addDays(DUE[3 * i + 2]!.date, 5), null, what, i % 2 ? 24 : 2500)
    )
    const charges = [...loan, ...rows, ...more, ...shopping(null)]
    const p = propose(charges, loan.slice(0, 1))
    return { p, charges, all: ids(rows) }
  }

  for (const [word, own] of [
    ['Kredit', ['Kredit prijevremena otplata', 'Kredit naknada']],
    ['Stan', ['Stan uplata glavnice', 'Stan kamata']],
    ['Mortgage', ['Mortgage overpayment', 'Mortgage arrangement fee']],
    ['Home', ['Home prepayment', 'Home repayment']],
    ['Haus', ['Haus Sondertilgung', 'Haus Darlehen Gebuehr']],
  ] as const) {
    it(`"${word}" asks about the loan's words beside it`, () => {
      const more = everyday(1, (n) => [
        null,
        `${['Stan', 'Haus', 'Home'].includes(word) ? word : 'Garaza'} ${others[n % 3]!}`,
      ])
      const { p, charges, all } = asks(word, own, more)
      expect(oneOffs(p)).toEqual(all)
      expect(months(p, charges).size).toBe(DUE.length - 1)
    })
  }

  for (const word of ['Uređenje', 'Građevina', 'Straße', 'Zakład', 'Køkken']) {
    it(`"${word}" is one word, whatever letters it has`, () => {
      const { p, charges } = asks(
        word,
        [],
        everyday(1, (n) => [null, `${word} ${others[n % 3]!}`]).slice(0, 7)
      )
      expect(unrelated(p, charges)).toEqual([])
      expect(months(p, charges).size).toBe(DUE.length - 1)
    })
  }

  it('beside the word for a fee says too little: a home has fees of its own', () => {
    for (const [word, fees] of [
      ['Stan', ['Stan naknada', 'Stan trosak obrade']],
      ['Home', ['Home fee', 'Home arrangement fee']],
    ] as const)
      expect(oneOffs(asks(word, fees).p)).toEqual([])
  })

  it('is whole in a text, with a letter that has no plain form too', () => {
    const marks = marksOf(row(DUE[0]!.date, 'Đurđa', 'Łódź/Straße, Zoë', 1))
    expect([...marks]).toEqual(['đurđa', 'łodz/straße', 'łodz', 'straße', 'zoe'])
  })

  it('beside how the money moved, or a reference of its own, says no more than the word', () => {
    const loan = paid(() => [null, 'Kuca'])
    const own = [
      row(addDays(DUE[5]!.date, 4), null, 'Kuca trajni nalog', 3000),
      row(addDays(DUE[9]!.date, 4), null, 'Kuca 90017', 24.5),
    ]
    // The number of a policy, on each of its charges.
    const policy = [3, 11, 19].map((m) => row(addDays(DUE[m]!.date, 4), null, 'Kuca 7788', 31))
    const charges = [...loan, ...own, ...policy, ...shopping(null)]
    expect(oneOffs(propose(charges, loan))).toEqual(ids(own))
  })

  it('beside something else pays a month nothing paid only near the installment', () => {
    // The first year's payments left another account.
    const loan = paid(() => [null, 'Stan']).slice(12)
    const chair = larger((m) => [null, `Stan ${['namjestaj', 'perilica', 'majstor'][m % 3]!}`])
    const first = paid(() => [null, 'Stan prvih godinu dana'], 0.95).slice(0, 12)
    for (const linked of [1, loan.length]) {
      const charges = [...loan, ...chair, ...shopping(null)]
      const p = propose(charges, loan.slice(0, linked))
      expect(unrelated(p, charges)).toEqual([])
      expect(p.counts).toMatchObject({ due: DUE.length, not_found: 12 })
      const more = [...charges, ...first]
      const asked = propose(more, loan.slice(0, linked))
      findsEveryMonth(asked, more, linked)
      expect(asked.questions.map((q) => q.kind)).toEqual(['amount'])
    }
  })

  it('beside something else pays a month late, at the amount of the installment', () => {
    const loan = paid(() => [null, 'Stan'])
    loan[20] = {
      ...loan[20]!,
      date: addDays(loan[20]!.date, 24),
      description: 'Stan zakasnjelo',
    }
    const charges = [...loan, ...shopping(null)]
    findsEveryMonth(propose(charges, loan.slice(0, 1)), charges, 1)
  })

  it("and the holder's name says no more than the word, whatever letter the name starts with", () => {
    for (const name of [HOLDER, 'Đuro Uzorak', 'Łucja Uzorak', 'Øystein Uzorak']) {
      const loan = paid(() => [name, 'Stan'])
      const same = everyday(1, (n) => [name, `Stan ${others[n % 3]!}`]).slice(0, 7)
      const charges = [...loan, ...same, ...shopping(name)]
      expect(unrelated(propose(charges, loan), charges)).toEqual([])
    }
  })

  it('is not the rent paid before the loan', () => {
    const loan = paid(() => [null, 'Stan'])
    const rent = Array.from({ length: 24 }, (_, i) =>
      row(addDays(DUE[0]!.date, -30 * (i + 1)), null, 'Stan najam', DUE[0]!.payment * 0.8)
    )
    const charges = [...rent, ...loan, ...shopping(null)]
    const p = propose(charges, loan.slice(0, 1))
    expect(p.counts).toMatchObject({ due: DUE.length, not_found: 0 })
    expect(unrelated(p, charges)).toEqual([])
    // In the payments' very words, or at their amount, it is: a loan entered from a later day goes
    // back to them.
    for (const change of [
      { description: 'Stan' },
      { description: 'Stan prije', amount: DUE[0]!.payment },
    ]) {
      const same = [...rent.map((r) => ({ ...r, ...change })), ...loan, ...shopping(null)]
      expect(propose(same, loan.slice(0, 1)).counts.due).toBe(DUE.length + 24)
    }
  })

  it('is not made more by a number everybody else has too, nor by "d.d."', () => {
    for (const [before, after] of [
      ['Kartica 4321 ', ''],
      ['', ' d.d.'],
    ] as const) {
      const say = (what: string) => (before ? `${before}${what}` : `Primjer${after} ${what}`.trim())
      const word = before ? 'Stan' : ''
      const loan = paid(() => [null, say(word)])
      const same = everyday(1, (n) => [null, say(`${word} ${others[n % 3]!}`.trim())]).slice(0, 7)
      const rest = before
        ? everyday(8, (n) => [null, say(SHOPS[n % SHOPS.length]!)])
        : shopping(null)
      const charges = [...loan, ...same, ...rest]
      expect(unrelated(propose(charges, loan.slice(0, 1)), charges)).toEqual([])
    }
  })
})
