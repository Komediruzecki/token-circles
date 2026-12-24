import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import { areManyPayees, payeeWordStats, sampleAcross } from '../../../../shared/payeeWords'
import {
  DUE,
  everyday,
  HOLDER,
  larger,
  links,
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
import type { ProposeInput } from '../../../../shared/loanHistory/match'
import type { LoanHistoryProposal } from '../../../../shared/loanHistory/types'
import type { Row } from './loanHistoryAccounts'

type LoanPaymentRow = ProposeInput['loanPayments'][number]

// Words that say nothing of who was paid must not teach the matcher the loan's payee: the account
// holder's own name, which a sheet writes on most rows, how the money moved ("Trajni nalog"), or one
// everyday word. A linked payment with nothing but such words made every row that carries them the
// loan's: hundreds of questions about shopping.

describe("the account holder's name on most rows", () => {
  // Every eighth month's payment has no description: only the name the sheet writes on each row.
  const loan = paid((m) => [HOLDER, m % 8 === 0 ? null : 'Kuca kredit'])

  it('is not learned as the payee from linked payments that say nothing else', () => {
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan)
    expect(p.counts).toMatchObject({ due: DUE.length, linked: DUE.length })
    expect(unrelated(p, charges)).toEqual([])
    expect(p.questions).toEqual([])
  })

  it('nor when the rows that carry it are few among many', () => {
    // A sheet of the first year, then four times as many rows as a bank writes them, and more.
    const old = shopping(HOLDER, 2)
    const bank = everyday(60, (n) => [null, `${SHOPS[n % SHOPS.length]!.toUpperCase()} ZAGREB`])
    const charges = [...loan, ...old, ...bank]
    const carrying = charges.filter((r) => r.beneficiary === HOLDER).length
    expect(carrying / charges.length).toBeLessThan(0.05)
    expect(unrelated(propose(charges, loan), charges)).toEqual([])
  })

  it('nor pays the months nothing paid, before the plan or in it', () => {
    // The first year's payments say only the name; the rest left another account.
    const year = paid(() => [HOLDER, null]).slice(0, 12)
    const before = Array.from({ length: 6 }, (_, i) =>
      row(addDays(DUE[0]!.date, -31 * (i + 1)), HOLDER, 'Najam', DUE[0]!.payment * 0.9)
    )
    const others = larger((m) => [HOLDER, SHOPS[m % SHOPS.length]!])
    const charges = [...before, ...year, ...others, ...shopping(HOLDER)]
    const p = propose(charges, year)
    expect(p.counts).toMatchObject({ due: DUE.length, linked: 12 })
    expect(unrelated(p, charges)).toEqual([])
  })

  it('nor pays them where it is on few rows among many', () => {
    const year = paid(() => [HOLDER, null]).slice(0, 12)
    const others = larger((m) => [HOLDER, SHOPS[m % SHOPS.length]!])
    const bank = everyday(60, (n) => [null, `${SHOPS[n % SHOPS.length]!.toUpperCase()} ZAGREB`])
    const charges = [...year, ...others, ...shopping(HOLDER, 1), ...bank]
    const carrying = charges.filter((r) => r.beneficiary === HOLDER).length
    expect(carrying / charges.length).toBeLessThan(0.05)
    expect(unrelated(propose(charges, year), charges)).toEqual([])
  })

  it('nor pays them at about the installment beside another payee', () => {
    const year = paid(() => [HOLDER, null]).slice(12)
    const rent = DUE.map((due) => row(due.date, HOLDER, 'Najam', due.payment * 0.95))
    const charges = [...year, ...rent, ...shopping(HOLDER)]
    for (const linked of [1, year.length]) {
      const p = propose(charges, year.slice(0, linked))
      expect(unrelated(p, charges)).toEqual([])
      expect(months(p, charges).size).toBe(year.length - linked)
    }
  })

  it("nor before a row at the plan's own amount", () => {
    // The payments leave five days late; something else at 95% of them on the very day.
    const late = paid(() => [HOLDER, null]).map((r) => ({ ...r, date: addDays(r.date, 5) }))
    const others = DUE.map((due) => row(due.date, HOLDER, null, due.payment * 0.95))
    const charges = [...late, ...others, ...shopping(HOLDER)]
    const p = propose(charges, late.slice(0, 1))
    expect(unrelated(p, charges)).toEqual([])
    expect(months(p, charges).size).toBe(DUE.length - 1)
  })

  it('leaves a payment that is up to fifteen days off its due date to be asked about', () => {
    // One in nine comes two weeks late, a third of them are kept as a little less than the plan says.
    const loan = paid(() => [HOLDER, null]).map((payment, m) => ({
      ...payment,
      date: m % 9 === 4 ? addDays(payment.date, 14) : payment.date,
      amount: m % 27 === 4 ? Math.round(payment.amount * 95) / 100 : payment.amount,
    }))
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 1))
    expect(offered(p)).toHaveLength(loan.length - 1)
    expect(unrelated(p, charges)).toEqual([])
  })

  it('but not one in a text no linked payment has', () => {
    const loan = paid(() => [HOLDER, null]).filter(({ month }) => month !== 5 && month !== 9)
    const chance = [4, 8].map((m) =>
      row(addDays(DUE[m]!.date, 14), HOLDER, 'Namjestaj', DUE[m]!.payment)
    )
    const charges = [...loan, ...chance, ...shopping(HOLDER)]
    expect(unrelated(propose(charges, loan.slice(0, 1)), charges)).toEqual([])
  })

  it("nor from the bill's payee words, before a payment is linked or after", () => {
    const only = paid(() => [HOLDER, null]).slice(0, 3)
    const others = larger((m) => [HOLDER, SHOPS[m % SHOPS.length]!])
    const charges = [...only, ...others, ...shopping(HOLDER)]
    for (const linked of [[], only]) {
      expect(unrelated(propose(charges, linked, 'iva uzorak'), charges)).toEqual([])
    }
  })

  it('does not make one text of everything it stands on', () => {
    // Three rows in as many months are near the installment by chance, each something else.
    const chance = [4, 11, 19].map((m, i) =>
      row(
        addDays(DUE[m]!.date, 3),
        HOLDER,
        ['Zimovanje', 'Namjestaj', 'Servis auta'][i]!,
        DUE[m]!.payment * 1.004
      )
    )
    // The payments themselves came from the bank in the last ten months only.
    const bank = paid(() => ['BANKA PRIMJER', 'KREDIT 4471-02']).slice(-10)
    const charges = [...bank, ...chance, ...shopping(HOLDER)]
    const p = propose(charges, [])
    expect(unrelated(p, charges)).toEqual([])
    expect(months(p, charges).size).toBe(10)
  })
})

describe('a month paid in two parts, in words that name nobody', () => {
  // The second part a day after the first. A sheet writes the holder's name on both.
  const parts = (share: number, first: string | null, second: string | null, apart = 1) =>
    DUE.flatMap((due) => {
      const part = Math.round(due.payment * share * 100) / 100
      return [
        row(due.date, HOLDER, first, part, due.month),
        row(addDays(due.date, apart), HOLDER, second, due.payment - part, due.month),
      ]
    })
  /** What is offered for each month none is linked for: how many payments, of what sum. */
  const offeredFor = (charges: readonly Row[], linked: readonly Row[]) => {
    const all = offered(propose(charges, linked))
    const done = new Set(linked.map(({ month }) => month))
    return DUE.filter((due) => !done.has(due.month)).map((due) => {
      const own = all.filter((link) => link.due_date === due.date)
      return { due: due.date, parts: own.length, sum: own.reduce((n, l) => n + l.amount, 0) }
    })
  }

  for (const share of [0.5, 0.6, 0.8, 0.95])
    it(`${String(share * 100)}% first: both parts are asked about, one part linked or both`, () => {
      const loan = parts(share, null, null)
      const charges = [...loan, ...shopping(HOLDER)]
      for (const linked of [loan.slice(0, 2), loan.slice(0, 1), loan.slice(1, 2)]) {
        for (const month of offeredFor(charges, linked)) {
          expect(month.parts).toBe(2)
          expect(month.sum).toBeCloseTo(DUE[0]!.payment, 2)
        }
        expect(unrelated(propose(charges, linked), charges)).toEqual([])
      }
    })

  it('both are asked about too where only one of them says what it is', () => {
    for (const [first, second] of [
      ['Rata kredita', null],
      [null, 'Rata kredita'],
    ] as const)
      for (const share of [0.5, 0.6, 0.8]) {
        const loan = parts(share, first, second)
        const charges = [...loan, ...shopping(HOLDER)]
        for (const month of offeredFor(charges, loan.slice(0, 2))) {
          expect(month.parts).toBe(2)
          expect(month.sum).toBeCloseTo(DUE[0]!.payment, 2)
        }
        expect(unrelated(propose(charges, loan.slice(0, 2)), charges)).toEqual([])
      }
  })

  it('they stay together from the second linked month on', () => {
    for (const [first, second] of [
      ['Rata kredita', null],
      [null, 'Rata kredita'],
      ['Kuca dio 1', null],
      [null, 'Uplata Zagreb'],
    ] as const)
      for (const share of [0.5, 0.6, 0.93]) {
        const loan = parts(share, first, second)
        const charges = [...loan, ...shopping(HOLDER)]
        for (const months of [2, 3, 14]) {
          const at = `${String(first)} and ${String(second)}, ${String(share)}, ${String(months)}`
          for (const month of offeredFor(charges, loan.slice(0, 2 * months)))
            expect(month.parts, at).toBe(2)
          expect(unrelated(propose(charges, loan.slice(0, 2 * months)), charges), at).toEqual([])
        }
      }
  })

  it('no part is left behind when the questions are answered one after the other', () => {
    // Nothing in the account paid months 12 and 24, so there are three questions.
    const loan = parts(0.6, 'Rata kredita', null, 0).filter(
      ({ month }) => month !== 12 && month !== 24
    )
    const charges = [...loan, ...shopping(HOLDER)]
    let linked: Row[] = []
    for (let presses = 0; presses < 3; presses++) {
      const ids = new Set(
        propose(charges, linked).questions[0]?.links.map((link) => link.transaction_id)
      )
      linked = [...linked, ...charges.filter(({ id }) => ids.has(id))]
    }
    expect(linked.map(({ id }) => id).sort()).toEqual(loan.map(({ id }) => id).sort())
    expect(offered(propose(charges, linked))).toEqual([])
  })

  it('they can be days apart, and need no text at all', () => {
    for (const who of [HOLDER, null]) {
      const loan = parts(0.6, null, null, 6).map((part) => ({ ...part, beneficiary: who }))
      const charges = [...loan, ...shopping(who)]
      for (const linked of [[], loan.slice(0, 1), loan.slice(0, 2)]) {
        const at = `${String(who)}, ${String(linked.length)} linked`
        for (const month of offeredFor(charges, linked)) expect(month.parts, at).toBe(2)
        expect(unrelated(propose(charges, linked), charges), at).toEqual([])
      }
    }
  })

  it('before anything is linked they can be days apart where one of them says it is a loan', () => {
    for (const [first, second] of [
      ['Rata kredita', null],
      [null, 'Rata kredita'],
      ['Uplata Zagreb', 'Anuitet'],
    ] as const)
      for (const share of [0.5, 0.6, 0.8]) {
        const loan = parts(share, first, second, 3)
        const charges = [...loan, ...shopping(HOLDER)]
        for (const linked of [[], loan.slice(0, 1), loan.slice(0, 2)]) {
          const at = `${String(first)} and ${String(second)}, ${String(share)}, ${String(linked.length)}`
          for (const month of offeredFor(charges, linked)) expect(month.parts, at).toBe(2)
          expect(unrelated(propose(charges, linked), charges), at).toEqual([])
        }
      }
  })

  it('but not where neither says one, nor with a row of another payee', () => {
    // Nothing paid months 5 and 9. Near each are two rows that come to the installment, days apart.
    const loan = paid(() => ['Banka Primjer', 'Kredit 4471-02']).filter(
      ({ month }) => month !== 5 && month !== 9
    )
    for (const [what, who, other] of [
      ['Kino', HOLDER, 'Rucak'],
      ['Rata kredita', 'Luka Primjer', null],
      ['Rata kredita', null, 'Poklon'],
    ] as const) {
      const chance = [4, 8].flatMap((m) => [
        row(DUE[m]!.date, HOLDER, what, DUE[m]!.payment * 0.6),
        row(addDays(DUE[m]!.date, 3), who, other, DUE[m]!.payment * 0.4),
      ])
      const charges = [...loan, ...chance, ...shopping(HOLDER)]
      expect(unrelated(propose(charges, []), charges)).toEqual([])
    }
  })

  it('and not a payment a little short of the plan with the interest beside it', () => {
    const loan = paid(() => [HOLDER, null], 0.95)
    const interest = DUE.map((due, m) =>
      row(addDays(due.date, 3), HOLDER, 'Kamata', due.payment - loan[m]!.amount)
    )
    const charges = [...loan, ...interest, ...shopping(HOLDER)]
    expect(unrelated(propose(charges, []), charges)).toEqual([])
    expect(unrelated(propose(charges, loan.slice(0, 1)), charges)).toEqual([])
  })

  it("they go together by the loan's category, whatever the second one says", () => {
    // The second one is paid to somebody else every month.
    const loan = parts(0.6, 'Rata kredita', null, 4).map((part) =>
      part.description === null
        ? {
            ...part,
            beneficiary: `${'BDGKLMNPRSTV'[part.month! % 12]!}${'aeiou'[part.month! % 5]!}ric`,
          }
        : part
    )
    const charges = [...loan, ...shopping(HOLDER)]
    for (const month of offeredFor(charges, loan.slice(0, 6))) expect(month.parts).toBe(2)
    expect(unrelated(propose(charges, loan.slice(0, 6)), charges)).toEqual([])
  })

  it('a payment is no part of one with a row of another day, category and payee', () => {
    // The bank takes less than the plan says; four days later a shop takes just the difference.
    const loan = paid(() => [HOLDER, 'Rata kredita'], 0.95)
    const chance = loan.map((payment, m) =>
      row(addDays(payment.date, 4), HOLDER, SHOPS[m % SHOPS.length]!, DUE[m]!.payment * 0.05)
    )
    const charges = [...loan, ...chance, ...shopping(HOLDER)]
    for (const linked of [loan.slice(0, 1), loan.slice(0, 3)]) {
      const p = propose(charges, linked)
      expect(months(p, charges).size).toBe(DUE.length - linked.length)
      expect(unrelated(p, charges)).toEqual([])
    }
  })

  it('money the bank gives back is no part of one', () => {
    // Nothing paid the fifth month. On its day the bank returns three fifths of an installment.
    const { date, payment } = DUE[4]!
    const loan = paid(() => [HOLDER, 'Rata kredita']).filter(({ month }) => month !== 5)
    const back = row(date, HOLDER, 'Rata kredita', payment * 0.6, null, { type: 'income' })
    const charges = [...loan, back, row(date, HOLDER, 'Kino', payment * 0.4), ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 3))
    expect(months(p, charges).size).toBe(loan.length - 3)
    expect(unrelated(p, charges)).toEqual([])
  })

  it('of the rows that could be the second one, it is the nearest', () => {
    const second = DUE[0]!.payment * 0.4
    for (const first of [null, 'Rata kredita']) {
      const loan = parts(0.6, first, null)
      const chance = DUE.map((due) => row(addDays(due.date, -13), HOLDER, null, second))
      const charges = [...loan, ...chance, ...shopping(HOLDER)]
      const p = propose(charges, loan.slice(0, 4))
      expect(offered(p)).toHaveLength(loan.length - 4)
      expect(unrelated(p, charges)).toEqual([])
    }
  })

  it('and of the pairs, it is the one in the words of the linked payments', () => {
    // A shop takes just the second part's amount on the day of the first. The second comes a day later.
    const loan = parts(0.6, 'Rata kredita', null)
    const chance = DUE.map((due, m) =>
      row(due.date, HOLDER, SHOPS[m % SHOPS.length]!, loan[2 * m + 1]!.amount)
    )
    const charges = [...loan, ...chance, ...shopping(HOLDER)]
    for (const linked of [loan.slice(0, 2), loan.slice(0, 6)]) {
      const p = propose(charges, linked)
      expect(offered(p)).toHaveLength(loan.length - linked.length)
      expect(unrelated(p, charges)).toEqual([])
    }
  })

  it('either of them can be up to fifteen days from the due date', () => {
    for (const text of ['Rata kredita', null])
      for (const late of [0, 1]) {
        const loan = DUE.slice(0, -1).flatMap(({ date, payment, month }) =>
          [0.6, 0.4].map((share, i) =>
            row(
              addDays(date, i === late ? 14 : 0),
              HOLDER,
              i === 0 ? text : null,
              payment * share,
              month
            )
          )
        )
        const charges = [...loan, ...shopping(HOLDER)]
        const p = propose(charges, loan.slice(0, 4))
        const at = `${String(text)}, ${late === 0 ? 'the first' : 'the second'} is late`
        expect(offered(p), at).toHaveLength(loan.length - 4)
        expect(unrelated(p, charges), at).toEqual([])
      }
  })

  it('a row is a part of one month only', () => {
    // Between the due dates of February and March, near both, are a first part and two seconds.
    const [february, march] = [DUE[12]!, DUE[13]!]
    expect([february.date, march.date]).toEqual(['2025-02-06', '2025-03-06'])
    const loan = parts(0.6, null, null).filter(({ month }) => month !== 13 && month !== 14)
    const between = [0.6, 0.4, 0.4].map((share) =>
      row(addDays(february.date, 14), HOLDER, null, february.payment * share, 13)
    )
    const p = propose([...loan, ...between, ...shopping(HOLDER)], loan.slice(0, 2))
    const ids = offered(p).map((link) => link.transaction_id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('they are looked for before two halves from the bank are taken for one month', () => {
    // Half of each month comes from the bank, half from the holder. February's two are two weeks late,
    // so both of the bank's halves are near the due date in March.
    const loan = DUE.flatMap(({ date, payment, month }) =>
      [
        ['Banka Primjer', 'Rata kredita'],
        [HOLDER, null],
      ].map(([who, what]) =>
        row(addDays(date, month === 13 ? 14 : 0), who!, what!, payment / 2, month)
      )
    )
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 4))
    const month = new Map(charges.map((r) => [r.id, r.month]))
    const wrong = offered(p).filter(
      (link) =>
        DUE.find((due) => due.month === month.get(link.transaction_id))?.date !== link.due_date
    )
    expect(wrong).toEqual([])
    expect(offered(p)).toHaveLength(loan.length - 4)
  })

  it('what they come to says what a month beside them costs', () => {
    // 300 and 260 a month where the plan says 537. One payment of the bank's is for months 10 and 11.
    const loan = DUE.flatMap(({ date, month }) =>
      month === 10
        ? []
        : month === 11
          ? [row(date, 'Banka Primjer', 'Rata kredita', 1120, month)]
          : [
              row(date, 'Banka Primjer', 'Rata kredita', 300, month),
              row(date, HOLDER, null, 260, month),
            ]
    )
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 4))
    const double = p.questions.find((q) => q.kind === 'double')
    expect(double?.links.map((l) => [l.due_date, l.amount])).toEqual([
      [DUE[9]!.date, 560],
      [DUE[10]!.date, 560],
    ])
  })

  it('one in some of the words of the bank is asked about with the other', () => {
    // Every month but three is paid whole, in all of the bank's words.
    const inParts = [10, 20, 30]
    const loan = DUE.flatMap(({ date, payment, month }) =>
      inParts.includes(month)
        ? [
            row(date, 'Banka Primjer', null, payment * 0.6, month),
            row(date, HOLDER, null, payment * 0.4, month),
          ]
        : [row(date, 'Banka Primjer', 'Rata kredita', payment, month)]
    )
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 3))
    expect(offered(p)).toHaveLength(loan.length - 3)
    expect(p.questions.map((q) => q.links.length)).toEqual([6])
  })

  describe('both in the words of the bank', () => {
    const BANK = 'Banka Primjer'
    const twoOf = (first: Partial<Row>, second: Partial<Row>) =>
      DUE.flatMap(({ date, payment, month }) => {
        const part = Math.round(payment * 60) / 100
        return [
          row(date, BANK, 'Rata kredita', part, month, first),
          row(date, BANK, 'Rata kredita', payment - part, month, second),
        ]
      })

    it('are both asked about when one of them is kept as a transfer, or both are', () => {
      const [transfer, expense] = [{ type: 'transfer' }, { type: 'expense' }]
      for (const [first, second] of [
        [transfer, transfer],
        [expense, transfer],
        [transfer, expense],
      ] as const) {
        const loan = twoOf(first, second)
        const charges = [...loan, ...shopping(HOLDER)]
        for (const linked of [1, 2, 4, 10]) {
          const at = `${first.type} and ${second.type}, ${String(linked)} linked`
          for (const month of offeredFor(charges, loan.slice(0, linked)))
            expect(month.parts, at).toBe(2)
          expect(unrelated(propose(charges, loan.slice(0, linked)), charges), at).toEqual([])
        }
      }
    })

    it('are both asked about where they say only some of them', () => {
      // Every month but three is paid whole, in all of its words.
      const inParts = [10, 20, 30]
      const loan = DUE.flatMap(({ date, payment, month }) =>
        inParts.includes(month)
          ? [0.6, 0.4].map((share) => row(date, BANK, null, payment * share, month))
          : [row(date, BANK, 'Rata kredita', payment, month)]
      )
      const charges = [...loan, ...shopping(HOLDER)]
      const p = propose(charges, loan.slice(0, 3))
      expect(offered(p)).toHaveLength(loan.length - 3)
      expect(p.questions.map((q) => q.links.length)).toEqual([6])
    })
  })

  describe('by two people, two days apart, each in nothing but their name', () => {
    const people = [HOLDER, 'Luka Primjer'] as const
    const shops = everyday(8, (n) => [people[n % 2]!, SHOPS[n % SHOPS.length]!])
    const uncategorised = { category_id: null }
    /** The two parts of month m; `early` pays theirs first. */
    const both = (m: number, early: 0 | 1 = 0) =>
      people.map((who, i) =>
        row(
          addDays(DUE[m]!.date, i === early ? 0 : 2),
          who,
          null,
          DUE[m]!.payment * [0.6, 0.4][i]!,
          m + 1,
          uncategorised
        )
      )

    it('they are both asked about once each of the two has paid a month', () => {
      const whole = people.map((who, m) =>
        row(DUE[m]!.date, who, null, DUE[m]!.payment, m + 1, uncategorised)
      )
      const loan = [...whole, ...DUE.slice(2).flatMap((_, i) => both(i + 2))]
      const charges = [...loan, ...shops]
      for (const month of offeredFor(charges, whole)) expect(month.parts).toBe(2)
      expect(unrelated(propose(charges, whole), charges)).toEqual([])
    })

    it('they are one question, whichever of the two pays first', () => {
      const loan = DUE.flatMap((_, m) => both(m, m % 2 === 0 ? 0 : 1))
      const p = propose([...loan, ...shops], loan.slice(0, 2))
      expect(p.questions.map((q) => q.links.length)).toEqual([loan.length - 2])
    })

    it('they are found before the plan too, at the sum of a month linked with both', () => {
      // A loan entered from today's balance: the plan starts in June 2025. The first two months and
      // two of the last three were paid whole, in the loan's own words.
      const loan = paid(() => [HOLDER, 'Rata kredita']).flatMap((payment, m) =>
        [0, 1, DUE.length - 3, DUE.length - 2].includes(m) ? [payment] : both(m)
      )
      const charges = [...loan, ...shops]
      const linked = loan.slice(-4)
      const p = propose(charges, linked, undefined, { start_date: '2025-06-06' })
      expect(p.due[0]).toMatchObject({ due_date: DUE[0]!.date, expected: null })
      expect(offered(p)).toHaveLength(loan.length - linked.length)
      expect(unrelated(p, charges)).toEqual([])
    })
  })

  it('they are both asked about before anything is linked, beside months the first one paid whole', () => {
    // Every third month is paid in two parts, the second from somewhere else.
    const loan = DUE.flatMap(({ date, payment, month }, m) =>
      m % 3 === 0
        ? [
            row(date, HOLDER, 'Uplata Zagreb', payment * 0.7, month),
            row(date, null, null, payment * 0.3, month),
          ]
        : [row(date, HOLDER, 'Uplata Zagreb', payment, month)]
    )
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, [])
    expect(offered(p)).toHaveLength(loan.length)
    expect(unrelated(p, charges)).toEqual([])
  })

  it('they are found before the plan too where one of them says what it is', () => {
    const loan = parts(0.6, 'Rata kredita', null)
    const charges = [...loan, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(-4), undefined, { start_date: '2025-06-06' })
    expect(p.due[0]).toMatchObject({ due_date: DUE[0]!.date, expected: null })
    expect(offered(p)).toHaveLength(loan.length - 4)
    expect(unrelated(p, charges)).toEqual([])
  })

  describe('that come to another sum than the plan says', () => {
    const twice = (a: number, b: number) =>
      DUE.flatMap((due) => [
        row(due.date, HOLDER, null, a, due.month),
        row(addDays(due.date, 1), HOLDER, null, b, due.month),
      ])

    it('are both found once a month is linked with both', () => {
      for (const [a, b] of [
        [270, 270],
        [300, 240],
        // Half of an odd number of cents, rounded up twice: a cent more than the plan.
        [268.62, 268.62],
      ] as const) {
        const loan = twice(a, b)
        const charges = [...loan, ...shopping(HOLDER)]
        for (const months of [1, 2, 5]) {
          for (const month of offeredFor(charges, loan.slice(0, 2 * months)))
            expect(month.parts, `${String(a)} and ${String(b)}, ${String(months)}`).toBe(2)
          expect(unrelated(propose(charges, loan.slice(0, 2 * months)), charges)).toEqual([])
        }
      }
    })

    it('are asked about one by one while only one of them is linked', () => {
      const loan = twice(270, 270)
      const charges = [...loan, ...shopping(HOLDER)]
      for (const month of offeredFor(charges, loan.slice(0, 1))) expect(month.parts).toBe(1)
    })

    // Only the first month was paid. Near two others are two rows that come to what was paid for it,
    // and not to the plan.
    const chance = (first: string | null, second: string | null) =>
      DUE.slice(9, 11).flatMap(({ date }) => [
        row(date, HOLDER, first, 330),
        row(date, HOLDER, second, 210),
      ])
    const offeredAfter = (loan: readonly Row[], first: string | null, second: string | null) => {
      const charges = [...loan, ...chance(first, second), ...shopping(HOLDER)]
      return unrelated(propose(charges, loan), charges)
    }

    it('are only looked for in the words of the two that are linked', () => {
      const linked = twice(270, 270).slice(0, 2)
      expect(offeredAfter(linked, null, null)).toHaveLength(4)
      expect(offeredAfter(linked, 'Namjestaj', 'Rucak')).toEqual([])
      expect(offeredAfter(linked, null, 'Rucak')).toEqual([])
      expect(offeredAfter(linked, 'Namjestaj', null)).toEqual([])
    })

    it('need one day or the amounts of the two, in nothing but a name', () => {
      // Only the first month was paid, with 300 and 240. Near two others are rows that come to 540.
      const linked = twice(300, 240).slice(0, 2)
      const near = (a: number, b: number, apart: number, text: string | null = null) => {
        const chance = DUE.slice(9, 11).flatMap(({ date }) => [
          row(date, HOLDER, text, a),
          row(addDays(date, apart), HOLDER, null, b),
        ])
        const own = text === null ? linked : [{ ...linked[0]!, description: text }, linked[1]!]
        const charges = [...own, ...chance, ...shopping(HOLDER)]
        return unrelated(propose(charges, own), charges)
      }
      expect(near(300, 240, 2)).toHaveLength(4)
      expect(near(330, 210, 0)).toHaveLength(4)
      expect(near(330, 210, 2)).toEqual([])
      expect(near(300, 240, 2, 'Rata kredita')).toHaveLength(4)
      expect(near(330, 210, 2, 'Rata kredita')).toHaveLength(4)
    })

    it('are not two whole payments, though a month was linked with two by mistake', () => {
      // More than a tenth short of the plan, so none is offered by itself either.
      const loan = paid(() => [HOLDER, null], 0.85).map((payment) => ({
        ...payment,
        date: addDays(payment.date, 14),
      }))
      const mistaken = loan.slice(0, 2).map((payment) => ({ ...payment, month: 2 }))
      const charges = [...mistaken, ...loan.slice(2), ...shopping(HOLDER)]
      expect(offered(propose(charges, mistaken))).toEqual([])
    })

    it('are not looked for at the sum of a month that is linked with one payment', () => {
      const linked = [row(DUE[0]!.date, HOLDER, null, 540, 1)]
      expect(offeredAfter(linked, null, null)).toEqual([])
    })
  })

  it('a payment a little short of the plan stays alone beside a row that makes up the difference', () => {
    const loan = paid(() => [HOLDER, null], 0.995)
    const chance = loan.map((payment, m) =>
      row(payment.date, HOLDER, null, DUE[m]!.payment - payment.amount)
    )
    const charges = [...loan, ...chance, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 1))
    expect(months(p, charges).size).toBe(DUE.length - 1)
    expect(unrelated(p, charges)).toEqual([])
  })

  it('that comes to less than the plan says: never one part alone, and both once the category says so', () => {
    const loan = parts(0.6, null, null).map((part) => ({
      ...part,
      amount: Math.round(part.amount * 97) / 100,
    }))
    const charges = [...loan, ...shopping(HOLDER)]
    for (const month of offeredFor(charges, loan.slice(0, 2))) expect(month.parts).not.toBe(1)
    const after = offeredFor(charges, loan.slice(0, 6)).slice(2)
    expect(after.map((month) => month.parts)).toEqual(after.map(() => 2))
  })

  it("is not what a charge the plan has as a fee makes of a payment that is less by the fee's amount", () => {
    // The third month's payment is 45 less, and the plan has a fee of 45 on its day.
    const fees = [{ date: DUE[2]!.date, amount: 45 }]
    const loan = paid(() => [HOLDER, null]).map((payment) =>
      payment.month === 3 ? { ...payment, amount: payment.amount - 45 } : payment
    )
    const fee = row(DUE[2]!.date, 'Javni biljeznik', null, 45)
    const charges = [...loan, fee, ...shopping(HOLDER)]
    const p = propose(charges, loan.slice(0, 1), undefined, { fees })
    expect(p.questions.filter((q) => q.links[0]!.role === 'fee')).toHaveLength(1)
    expect(months(p, charges).has(3)).toBe(true)
  })
})

describe('what was paid for a month, in words that name nobody', () => {
  // Nothing in the account paid months 10 to 20, and the holder's name alone stands on a row at
  // two fifths of the installment near each of them.
  const loan = paid(() => [HOLDER, null]).filter(
    (payment) => payment.month! < 10 || payment.month! > 20
  )
  const chance = larger(() => [HOLDER, null])
  const charges = [...loan, ...chance, ...shopping(HOLDER)]
  const review = (more: Partial<LoanPaymentRow>) =>
    proposeLoanHistory({
      loan: LOAN,
      today: TODAY,
      charges,
      loanPayments: [
        ...links(loan.slice(0, 1)),
        { ...links(loan.slice(1, 2))[0]!, id: 2, amount: chance[1]!.amount, ...more },
      ],
      billPayments: [],
      decisions: [],
      payeePattern: null,
    })

  it('says what others can be: a payment of the bank at that amount is asked about', () => {
    expect(unrelated(review({ transaction_id: chance[1]!.id }), charges)).toHaveLength(11)
  })

  it('but a fee or an extra payment says nothing of it, nor a month paid another way', () => {
    for (const more of [
      { transaction_id: chance[1]!.id, role: 'extra' as const },
      { transaction_id: chance[1]!.id, role: 'fee' as const },
      { transaction_id: null },
    ])
      expect(unrelated(review(more), charges)).toEqual([])
  })

  it('is what the payment says now, not what it said when it was linked', () => {
    const lower = paid(() => [HOLDER, null], 0.8)
    const rows = [...lower, ...shopping(HOLDER)]
    const p = proposeLoanHistory({
      loan: LOAN,
      today: TODAY,
      charges: rows,
      loanPayments: [{ ...links(lower.slice(0, 1))[0]!, amount: 100 }],
      billPayments: [],
      decisions: [],
      payeePattern: null,
    })
    expect(months(p, rows).size).toBe(DUE.length - 1)
  })

  it('is asked about at half of the plan for a person who pays half', () => {
    // 400 a month by the plan; the other half is paid from somebody else's account.
    const half = DUE.map((due) => row(due.date, HOLDER, null, 200, due.month))
    const rows = [...half, ...shopping(HOLDER)]
    const p = propose(rows, half.slice(0, 1), undefined, { interest_rate: 0 })
    expect(months(p, rows).size).toBe(DUE.length - 1)
    expect(unrelated(p, rows)).toEqual([])
  })
})

describe('a payment for two months, in words that name nobody', () => {
  it('is never offered for one of them, once one is linked for both of its months', () => {
    const loan = DUE.filter((_, m) => m % 2 === 0).map((due) =>
      row(due.date, HOLDER, null, due.payment * 2, due.month)
    )
    const charges = [...loan, ...shopping(HOLDER)]
    const both = DUE.slice(0, 2).map((due, i) => ({
      ...links(loan.slice(0, 1))[0]!,
      id: i + 1,
      due_date: due.date,
      amount: due.payment,
    }))
    const p = proposeLoanHistory({
      loan: LOAN,
      today: TODAY,
      charges,
      loanPayments: both,
      billPayments: [],
      decisions: [],
      payeePattern: null,
    })
    const times = new Map<number, number>()
    for (const link of offered(p))
      times.set(link.transaction_id, (times.get(link.transaction_id) ?? 0) + 1)
    expect([...times.values()].filter((n) => n !== 2)).toEqual([])
    expect(unrelated(p, charges)).toEqual([])
  })
})

describe('a sheet kept before the bank import', () => {
  it('has its holder told from its payees by its own rows, not only by the newest', () => {
    // Two years of a sheet that writes the name on every row, then 2,100 rows of the bank's.
    const sheet = everyday(12, (n) => [HOLDER, SHOPS[n % SHOPS.length]!]).slice(0, 24 * 12)
    const chance = [4, 11, 19].map((m, i) =>
      row(
        addDays(DUE[m]!.date, 3),
        HOLDER,
        ['Zimovanje', 'Namjestaj', 'Servis auta'][i]!,
        DUE[m]!.payment * 1.004
      )
    )
    const bank = Array.from({ length: 2100 }, (_, i) =>
      row(
        addDays(DUE[24]!.date, i % 300),
        null,
        `${SHOPS[i % SHOPS.length]!.toUpperCase()} ZAGREB`,
        3 + (i % 90)
      )
    )
    const own = paid(() => ['BANKA PRIMJER', 'KREDIT 4471-02']).slice(-10)
    const charges = [...sheet, ...chance, ...bank, ...own]
    const p = propose(charges, [])
    expect(unrelated(p, charges)).toEqual([])
    expect(months(p, charges).size).toBe(10)
  })
})

describe('a history of many years', () => {
  // A name on two rows a week for ten years, beside a bank's rows that carry none of it: every
  // tenth of them would be one every five weeks, which looks like a bill.
  const years = Array.from({ length: 1040 }, (_, i) => ({
    ...row(
      addDays('2016-01-04', Math.floor(i * 3.5)),
      HOLDER,
      SHOPS[i % SHOPS.length]!,
      3 + (i % 90)
    ),
    id: i + 1,
  }))

  it('is weighed in runs of rows, so a name on two rows a week is not a weekly bill', () => {
    expect(areManyPayees(years)).toBe(true)
    const bank = Array.from({ length: 9000 }, (_, i) => ({
      ...row(
        addDays('2016-01-04', Math.floor(i * 0.4)),
        null,
        SHOPS[i % SHOPS.length]!,
        3 + (i % 90)
      ),
      id: 5000 + i,
    }))
    const words = payeeWordStats(sampleAcross([...bank, ...years]))
    expect([...words.holderWords].sort()).toEqual(['iva', 'uzorak'])
  })

  it('is not weighed below eight rows', () => {
    expect(areManyPayees(years.slice(0, 7))).toBe(false)
    expect(areManyPayees(years.slice(0, 8))).toBe(true)
  })

  it('is read whole when it is short, else from its first row to its last', () => {
    expect(sampleAcross(years)).toBe(years)
    const some = sampleAcross([...years].reverse(), 500)
    expect(some).toHaveLength(500)
    expect(new Set(some.map((r) => r.id)).size).toBe(500)
    expect([some[0]!.id, some.at(-1)!.id]).toEqual([1, 1040])
  })
})

describe('whose words they are', () => {
  /** `n` rows of one month in one name, beside five shops, in `categories`. */
  const month = (n: number, categories: number) =>
    Array.from({ length: n }, (_, i) =>
      row(addDays('2026-03-01', i), HOLDER, SHOPS[i % 5]!, 4 + i * 3, null, {
        category_id: 1 + (i % categories),
      })
    )

  it("words beside five others are many payees' in three categories, not in two", () => {
    expect(areManyPayees(month(20, 3))).toBe(true)
    expect(areManyPayees(month(20, 2))).toBe(false)
  })

  it("a name is the holder's own on a twentieth of the rows", () => {
    const bank = everyday(12, (n) => [null, `${SHOPS[n % SHOPS.length]!.toUpperCase()} ZAGREB`])
    const holds = (n: number) => payeeWordStats([...month(n, 3), ...bank]).holderWords.has('uzorak')
    expect(bank).toHaveLength(420)
    expect(holds(20)).toBe(false)
    expect(holds(24)).toBe(true)
  })

  it('a text that says more than the name, or only a number, is a text of its own', () => {
    // Nothing is linked: the text fits the plan, so its first year at another amount is asked too.
    for (const text of [`${HOLDER} Kuca`, '00912-7']) {
      const loan = [
        ...paid(() => [text, null], 0.9).slice(0, 12),
        ...paid(() => [text, null]).slice(12),
      ]
      const charges = [...loan, ...shopping(HOLDER)]
      const p = propose(charges, [])
      expect(unrelated(p, charges)).toEqual([])
      expect(months(p, charges).size).toBe(DUE.length)
    }
  })
})

describe('words that say how the money moved', () => {
  it('are not learned as the payee: no other standing order is offered', () => {
    const loan = paid(() => [null, 'Trajni nalog'])
    const orders = ['najam garaze', 'klub', 'stednja']
    const others = everyday(3, (n) => [null, `Trajni nalog ${orders[n % 3]!}`])
    const charges = [...loan, ...others]
    expect(unrelated(propose(charges, loan), charges)).toEqual([])
  })

  it('nor for a month nothing paid, however few they are', () => {
    const loan = paid(() => [null, 'Trajni nalog']).slice(12)
    const rent = DUE.slice(0, 7).map((due) =>
      row(due.date, null, 'Trajni nalog najam', due.payment * 0.95)
    )
    const charges = [...loan, ...rent, ...shopping(null)]
    expect(unrelated(propose(charges, loan), charges)).toEqual([])
  })

  it('nor for a month nothing paid', () => {
    const year = paid(() => [null, 'Trajni nalog']).slice(0, 12)
    const charges = [...year, ...larger(() => [null, 'Trajni nalog stednja'])]
    expect(unrelated(propose(charges, year), charges)).toEqual([])
  })
})

describe('one everyday word', () => {
  const uses = ['struja', 'voda', 'lampa']
  for (const who of [null, HOLDER]) {
    it(`is not enough for a fee the plan does not have${who ? ', nor with the name beside it' : ''}`, () => {
      const loan = paid(() => [who, 'Stan'])
      const others = everyday(3, (n) => [who, `Stan ${uses[n % 3]!}`])
      const charges = [...loan, ...others, ...shopping(who)]
      expect(unrelated(propose(charges, loan), charges)).toEqual([])
    })
  }

  it("nor when it is all the bill's payee words say", () => {
    const others = everyday(3, (n) => [null, `Stan ${uses[n % 3]!}`])
    const charges = [...others, ...shopping(null)]
    expect(unrelated(propose(charges, [], 'stan'), charges)).toEqual([])
  })

  // The name beside it, or a number no other row carries, says nothing else.
  for (const [who, what] of [
    [null, 'Stan'],
    [HOLDER, 'Stan'],
    [null, 'Stan 2024-118'],
  ] as const) {
    it(`still asks about an entry that says "${[who, what].filter(Boolean).join(' · ')}"`, () => {
      const loan = paid(() => [who, 'Stan'])
      const fee = row(addDays(DUE[5]!.date, 4), who, what, 24.5)
      const charges = [...loan, fee, ...shopping(who)]
      const asked = (p: LoanHistoryProposal) =>
        p.questions
          .filter((q) => q.links[0]!.role === 'fee')
          .map((q) => q.links.map((l) => l.transaction_id))
      expect(asked(propose(charges, loan))).toEqual([[fee.id]])
      // By the bill's words, before a payment is linked.
      expect(asked(propose(charges, [], 'stan'))).toEqual([[fee.id]])
    })
  }
})

describe("the bank's own words", () => {
  it("still find the loan's fee and extra payment, whoever's name stands beside them", () => {
    const loan = paid(() => [HOLDER, 'Banka Primjer kredit 4471-02'])
    const fee = row(addDays(DUE[5]!.date, 4), HOLDER, 'Banka Primjer kredit 4471-02 naknada', 24.5)
    const extra = row(addDays(DUE[9]!.date, 6), HOLDER, 'Banka Primjer kredit 4471-02', 3000)
    const charges = [...loan, fee, extra, ...shopping(HOLDER)]
    const p = propose(charges, loan)
    expect(p.questions.map((q) => [q.links[0]!.role, q.links[0]!.transaction_id])).toEqual([
      ['fee', fee.id],
      ['extra', extra.id],
    ])
  })
})
