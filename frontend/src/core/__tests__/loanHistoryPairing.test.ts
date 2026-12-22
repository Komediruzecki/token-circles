import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { auditLoan, LOAN_TEXT } from '../../../../shared/contract/loanHistoryFixture'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import type { ProposeInput } from '../../../../shared/loanHistory/match'
import type { HistoryCharge, LoanHistoryProposal } from '../../../../shared/loanHistory/types'

// The matcher pairing a sheet's two entries a month with the loan's due months, all months weighed
// together (review of #937 for 6.1.0, round 3), and what teaches it the payee in any order of
// answers. Invented texts, shares and amounts, a fixed clock, a fixed seed for the random sheets.

const TODAY = '2026-12-21'
const CAT = 9

type Charge = HistoryCharge & { months: number[] }

/** A random number generator with a fixed seed: the same sheets every run. */
function seeded(seed: number) {
  let state = seed
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
  return { next, pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]! }
}

const toCents = (amount: number) => Math.round(amount * 100) / 100

/** The audit's loan, its months as the bank booked them, filed under the loan's category. */
const L = auditLoan(TODAY)
const bankRows: Charge[] = L.charges.map((c, i) => {
  const months = 'months' in c.truth ? c.truth.months : []
  return {
    id: i + 1,
    date: c.date,
    type: c.type,
    description: c.description,
    amount: c.amount,
    account_id: 7,
    category_id: months.length ? CAT : 1,
    months,
  }
})
const paymentOf = new Map(L.due.map((r) => [r.month, r.payment]))
const dueOf = new Map(L.due.map((r) => [r.month, r.date]))

/** Installment links by plan month, and how many sheet months got exactly their own entries. */
function judge(p: LoanHistoryProposal, sheet: readonly Charge[], months: readonly number[]) {
  const monthOf = new Map(p.due.map((d) => [d.due_date, d.month]))
  const got = new Map<number, number[]>()
  for (const q of p.questions)
    for (const l of q.links) {
      const m = monthOf.get(l.due_date)
      if (l.role === 'installment' && m !== null && m !== undefined)
        got.set(m, [...(got.get(m) ?? []), l.transaction_id])
    }
  let right = 0
  for (const m of months) {
    const own = sheet.filter((c) => c.months.includes(m)).map((c) => c.id)
    const ids = got.get(m) ?? []
    if (ids.length === own.length && ids.every((id) => own.includes(id))) right += 1
  }
  return right
}

/** The proposal with the bank's latest `linked` payments on the bill. */
function proposeWithBank(
  charges: readonly Charge[],
  loan: Partial<ProposeInput['loan']> = {},
  linked = 10
) {
  const seeds = charges
    .filter((c) => c.months.length === 1 && c.description === LOAN_TEXT)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-linked)
  return proposeLoanHistory({
    loan: { id: 1, ...L.entered.exact, ...loan },
    today: TODAY,
    charges,
    loanPayments: [],
    billPayments: seeds.map((c, i) => ({
      id: i + 1,
      occurrence: c.date,
      paid_date: c.date,
      transaction_id: c.id,
      amount: c.amount,
    })),
    decisions: [],
    payeePattern: null,
    billDay: 5,
    catchAllCategories: [1],
  })
}

describe('a sheet kept before the bank import, case by case', () => {
  // The first 17 months as two entries: one on the 5th, one at the end of the month (the 28th,
  // the 30th or the last day); months 18 to 21 as two other entries on the 5th; the bank after.
  const N = 17
  let nextId = 5000
  const entry = (date: string, description: string, amount: number, month: number | null) => ({
    id: nextId++,
    date,
    type: 'expense' as const,
    description,
    amount: toCents(amount),
    account_id: 7,
    category_id: CAT,
    months: month === null ? [] : [month],
  })
  const firstOf = (m: number) => `${dueOf.get(m)!.slice(0, 8)}01`
  const on = (m: number, days: number) => addDays(firstOf(m), days)
  const endOf = (m: number) => {
    const [y, mo] = dueOf.get(m)!.split('-').map(Number)
    const last = new Date(Date.UTC(y!, mo!, 0)).getUTCDate()
    const day = last === 28 ? 28 : m % 2 ? 30 : last
    return `${dueOf.get(m)!.slice(0, 8)}${String(day).padStart(2, '0')}`
  }
  const P = (m: number) => paymentOf.get(m)!
  const fromBank = bankRows.filter((c) => !c.months.length || c.months.every((m) => m > 21))
  const sheet = L.due
    .filter((r) => r.month <= N)
    .flatMap((r) => [
      entry(on(r.month, 4), 'Dom dio 2', r.payment * 0.46, r.month),
      entry(endOf(r.month), 'Dom dio 1', r.payment * 0.52, r.month),
    ])
  const after = [18, 19, 20, 21].flatMap((m) => [
    entry(on(m, 4), m === 20 ? 'Dom glavnica' : 'Dom ostatak', P(m) * 0.61, m),
    entry(on(m, 4), m === 18 ? 'Dom razlika' : 'Dom kamata', P(m) * (m === 18 ? 0.37 : 0.345), m),
  ])
  const small = {
    'two small ones 3 days before the end of month 8': [
      entry(on(8, 27), 'Dom pregled', P(8) * 0.055, null),
      entry(on(8, 27), 'Dom papir', P(8) * 0.065, null),
    ],
    'a second pair of one text on the 18th of month 10': [
      entry(on(10, 17), 'Dom dodatno', P(10) * 0.04, null),
      entry(on(10, 17), 'Dom dodatno', P(10) * 0.52, null),
    ],
    'a small one on the 5th of months 17 and 18': [
      entry(on(17, 4), 'Dom sitno', P(17) * 0.012, null),
      entry(on(18, 4), 'Dom naknada', P(18) * 0.028, null),
    ],
  }
  const allSmall = Object.values(small).flat()
  const onThe1st = { start_date: `${L.entered.exact.start_date.slice(0, 8)}01` }
  const oneWord = (rows: Charge[]) =>
    rows.map((c) => (c.id >= 5000 ? { ...c, description: 'Dom' } : c))
  const cases: [string, Charge[], Partial<ProposeInput['loan']>][] = [
    ['L the sheet plain', [...fromBank, ...sheet, ...after], onThe1st],
    ...Object.entries(small).map(
      ([name, rows]) =>
        [`M with ${name}`, [...fromBank, ...sheet, ...after, ...rows], onThe1st] as [
          string,
          Charge[],
          Partial<ProposeInput['loan']>,
        ]
    ),
    ['N with all of them', [...fromBank, ...sheet, ...after, ...allSmall], onThe1st],
    ['O the same, the plan on the 5th', [...fromBank, ...sheet, ...after, ...allSmall], {}],
    [
      'P every entry in one word, the plan on the 1st',
      oneWord([...fromBank, ...sheet, ...after, ...allSmall]),
      onThe1st,
    ],
    [
      'Q the same, the plan on the 5th',
      oneWord([...fromBank, ...sheet, ...after, ...allSmall]),
      {},
    ],
    ['R as P, without the small entries', oneWord([...fromBank, ...sheet, ...after]), onThe1st],
  ]
  for (const [name, charges, loan] of cases) {
    it(`${name}: every sheet month its own two entries, nothing paired wrongly`, () => {
      const p = proposeWithBank(charges, loan)
      const own = charges.filter((c) => c.id >= 5000 && c.months.length)
      expect(p.counts.not_found).toBe(0)
      expect(
        judge(
          p,
          own,
          [...Array(21)].map((_, i) => i + 1)
        )
      ).toBe(21)
    })
  }
})

describe('random sheets, two entries a month, then the bank', () => {
  // Months 1 to 20 as a person's entries in the loan's category, the bank's after, ten of those
  // linked on the bill. Each habit: 60 sheets on a fixed seed.
  const N = 20
  const SHEETS = 60
  const later = bankRows.filter(
    (c) => c.months.length === 1 && c.months[0]! > N && c.description === LOAN_TEXT
  )
  const [y0, m0] = L.entered.exact.start_date.slice(0, 7).split('-').map(Number) as [number, number]
  const pad = (n: number) => String(n).padStart(2, '0')
  const dateOf = (k: number, d: number) => {
    const y = y0 + Math.floor((m0 - 1 + k) / 12)
    const m = (((m0 - 1 + k) % 12) + 12) % 12
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    return `${y}-${pad(m + 1)}-${pad(Math.min(d, last))}`
  }
  const workday = (x: string) => {
    const w = new Date(`${x}T00:00:00Z`).getUTCDay()
    return w === 6 ? addDays(x, 2) : w === 0 ? addDays(x, 1) : x
  }
  interface Habit {
    d1: number
    d2: number
    planDay: number
    noise: number
    big?: boolean
    texts?: boolean
    before?: boolean
    shift?: boolean
    drift?: boolean
    missing?: number
    half?: 1 | 2
    turn?: number
    full?: number
  }

  function sheetOf(habit: Habit, rnd: ReturnType<typeof seeded>) {
    let id = 5000
    const rows: Charge[] = []
    const put = (date: string, amount: number, month: number, text: string) =>
      rows.push({
        id: id++,
        date: habit.shift ? workday(date) : date,
        type: 'expense',
        description: text,
        amount: toCents(amount),
        account_id: 7,
        category_id: CAT,
        months: month ? [month] : [],
      })
    const first = 0.36 + rnd.next() * 0.28
    for (let m = 1; m <= N; m++) {
      const P = paymentOf.get(m)!
      if (habit.turn && m >= habit.turn) {
        // The habit changes: two entries on one day, in other texts.
        const at = dateOf(m - 1, habit.d1)
        const b = 0.54 + rnd.next() * 0.08
        put(at, P * b, m, m % 3 ? 'Dom ostatak' : 'Dom glavnica')
        put(at, P * (0.96 - b), m, m === habit.turn ? 'Dom razlika' : 'Dom kamata')
        if (rnd.next() < 0.4) put(at, P * 0.018, 0, 'Dom sitno')
        continue
      }
      const share = habit.drift ? first + (m - 1) * 0.004 : first
      if (habit.full && rnd.next() < habit.full) {
        put(dateOf(m - 1, habit.d1), P * 0.982, m, 'Dom')
        continue
      }
      if (!(habit.missing === m && habit.half === 1))
        put(dateOf(m - 1, habit.d1), P * share, m, 'Dom')
      if (!(habit.missing === m && habit.half === 2))
        put(
          dateOf(m - 1 + (habit.before ? -1 : 0), habit.d2),
          P * (0.982 - share),
          m,
          habit.texts ? 'Dom ostatak' : 'Dom'
        )
      for (let n = 0; n < habit.noise; n++)
        if (rnd.next() < 0.5)
          put(
            dateOf(m - 1, 1 + Math.floor(rnd.next() * 28)),
            P * (0.02 + rnd.next() * (habit.big ? 0.5 : 0.12)),
            0,
            'Dom'
          )
    }
    return { rows, start: `${y0}-${pad(m0)}-${pad(habit.planDay)}` }
  }
  const usual = (rnd: ReturnType<typeof seeded>): Habit => ({
    d1: rnd.pick([1, 2, 5, 8, 10]),
    d2: rnd.pick([20, 24, 25, 28, 30, 31]),
    planDay: rnd.pick([1, 5]),
    noise: 0,
  })
  const habits: Record<string, (rnd: ReturnType<typeof seeded>) => Habit> = {
    'one text': (r) => usual(r),
    'two texts': (r) => ({ ...usual(r), texts: true }),
    'the second part in the month before': (r) => ({ ...usual(r), before: true, planDay: 5 }),
    'moved to the next working day': (r) => ({ ...usual(r), shift: true }),
    'small other entries': (r) => ({ ...usual(r), noise: 2 }),
    'larger other entries': (r) => ({ ...usual(r), noise: 2, big: true }),
    'two texts, larger other entries': (r) => ({ ...usual(r), texts: true, noise: 2, big: true }),
    'one half missing in one month': (r) => ({
      ...usual(r),
      missing: 3 + Math.floor(r.next() * 15),
      half: r.pick([1, 2] as const),
    }),
    'shares drift, working days': (r) => ({ ...usual(r), drift: true, shift: true }),
    'the habit changes to one day': (r) => ({
      ...usual(r),
      turn: 14 + Math.floor(r.next() * 5),
      noise: r.pick([0, 1]),
    }),
    'one full entry some months': (r) => ({ ...usual(r), full: 0.3 }),
    'both parts within 15 days': (r) => ({
      d1: r.pick([1, 3, 5]),
      d2: r.pick([7, 10, 12]),
      planDay: r.pick([1, 5, 10]),
      noise: 1,
    }),
  }
  for (const [name, make] of Object.entries(habits)) {
    it(`${name}: 97% of the months or more get exactly their own entries`, () => {
      const rnd = seeded(7)
      let right = 0
      let of = 0
      for (let s = 0; s < SHEETS; s++) {
        const habit = make(rnd)
        const { rows, start } = sheetOf(habit, rnd)
        const p = proposeWithBank([...later, ...rows], { start_date: start })
        // A month with one half missing has nothing to be right about, unless paid in full.
        const months = [...Array(N)]
          .map((_, i) => i + 1)
          .filter((m) => habit.full || rows.filter((r) => r.months.includes(m)).length === 2)
        of += months.length
        right += judge(p, rows, months)
      }
      expect(right / of).toBeGreaterThanOrEqual(0.97)
    })
  }
})

describe('parts with no category that add up to the cent', () => {
  // Only their text ties them together. 200 sheets a habit, fixed seed.
  const BANK = 'BRIGHTWATER BANK LOAN 0274 CONTRACT 31-62'
  const month = (m: number, d: number) =>
    new Date(Date.UTC(2024, 5 + m, d)).toISOString().slice(0, 10)
  const habits: Record<
    string,
    (rnd: ReturnType<typeof seeded>) => {
      share: () => number
      days: [number, number]
      noise?: number
    }
  > = {
    'two fixed amounts, days apart': (r) => ({
      share: () => 0.43,
      days: [1 + Math.floor(r.next() * 5), 18 + Math.floor(r.next() * 9)],
    }),
    'shares that move month to month': (r) => {
      let s = 0.41 + r.next() * 0.14
      return {
        share: () => (s += (r.next() - 0.5) * 0.02),
        days: [1 + Math.floor(r.next() * 5), 18 + Math.floor(r.next() * 9)],
      }
    },
    'both within a few days': () => ({ share: () => 0.37, days: [4, 8] }),
    'with other entries of the same text': () => ({ share: () => 0.43, days: [2, 21], noise: 2 }),
  }
  for (const [name, make] of Object.entries(habits)) {
    it(`${name}: every month its own two entries`, () => {
      const rnd = seeded(11)
      let right = 0
      let of = 0
      for (let s = 0; s < 200; s++) {
        const habit = make(rnd)
        let id = 1
        const rows: HistoryCharge[] = []
        const tx = (
          date: string,
          description: string,
          amount: number,
          category: number | null = null
        ) => {
          const row = {
            id: id++,
            date,
            type: 'expense' as const,
            description,
            amount: toCents(amount),
            account_id: 1,
            category_id: category,
          }
          rows.push(row)
          return row
        }
        const n = 6 + Math.floor(rnd.next() * 14)
        const due = 5 + Math.floor(rnd.next() * 6)
        tx(month(-3, 1), 'Market weekly shop', 36.4, 1)
        const truth = new Map<string, string>()
        for (let m = 0; m < n; m++) {
          const a = toCents(412 * habit.share())
          const ids = [
            tx(month(m, habit.days[0]), 'Dom', a).id,
            tx(month(m, habit.days[1]), 'Dom', toCents(412 - a)).id,
          ]
          truth.set(month(m, due), ids.sort().join())
          for (let k = 0; k < (habit.noise ?? 0); k++)
            tx(month(m, 1 + Math.floor(rnd.next() * 27)), 'Dom', 15 + rnd.next() * 200)
        }
        const bank: HistoryCharge[] = []
        for (let m = n; m <= 30; m++) bank.push(tx(month(m, due), BANK, 412, CAT))
        const p = proposeLoanHistory({
          loan: {
            id: 1,
            principal: 148320,
            interest_rate: 0,
            term_months: 360,
            start_date: month(0, due),
          },
          today: '2026-12-22',
          charges: rows,
          loanPayments: [],
          billPayments: bank.slice(-2).map((x, i) => ({
            id: i + 1,
            occurrence: x.date,
            paid_date: x.date,
            transaction_id: x.id,
            amount: 412,
          })),
          decisions: [],
          payeePattern: 'brightwater bank',
          billDay: due,
          historyFrom: month(-3, 1),
          catchAllCategories: [1],
        })
        const got = new Map<string, number[]>()
        for (const q of p.questions)
          for (const l of q.links)
            got.set(l.due_date, [...(got.get(l.due_date) ?? []), l.transaction_id])
        for (const [d, ids] of truth) {
          of += 1
          if ((got.get(d) ?? []).sort().join() === ids) right += 1
        }
      }
      expect(right).toBe(of)
    })
  }
})

describe('the order of answers', () => {
  // A loan paid four ways before the bank's own text: another text, two entries a month, another
  // amount, another account; then the bank's, with a late one, an extra payment and a fee, and a
  // grocery row that shares one word with the bank's text. The bill links the latest payment.
  const BANK = 'BRIGHTWATER BANK LOAN 0274 CONTRACT 31-62 MARKET BRANCH'
  const month = (m: number, d: number) =>
    new Date(Date.UTC(2024, 5 + m, d)).toISOString().slice(0, 10)
  let id = 100
  const rows: HistoryCharge[] = []
  const tx = (
    date: string,
    description: string,
    amount: number,
    extra: Partial<HistoryCharge> = {}
  ) => {
    const row: HistoryCharge = {
      id: id++,
      date,
      type: 'expense',
      description,
      amount,
      account_id: 1,
      category_id: CAT,
      ...extra,
    }
    rows.push(row)
    return row
  }
  const grocery = tx(month(2, 1), 'Market weekly shop', 36.4, { category_id: 1 })
  for (let m = 2; m < 5; m++) tx(month(m, 6), 'Rata za dom', 412, { category_id: null })
  for (let m = 5; m < 10; m++) {
    tx(month(m, 1), 'Dom', 187)
    tx(month(m, 24), 'Dom', 225)
  }
  for (let m = 10; m < 13; m++) tx(month(m, 6), BANK, 396)
  tx(month(13, 9), 'To savings', 95, { category_id: 2 })
  tx(month(14, 6), BANK, 824)
  for (let m = 16; m < 18; m++) tx(month(m, 6), BANK, 412, { account_id: 2 })
  let last = rows[0]!
  for (let m = 18; m <= 30; m++) last = tx(month(m, m === 22 ? 27 : 6), BANK, 412)
  tx(month(20, 17), 'BRIGHTWATER BANK EXTRA PAYMENT 0274', 1800)
  tx(month(21, 7), 'BRIGHTWATER BANK NAKNADA 0274', 12)
  const input = (
    payeePattern: string | null,
    loanPayments: ProposeInput['loanPayments'] = [],
    billLinksOne = true
  ) => ({
    loan: { id: 1, principal: 148320, interest_rate: 0, term_months: 360, start_date: month(0, 6) },
    today: '2026-12-22',
    charges: rows,
    loanPayments,
    billPayments: billLinksOne
      ? [
          {
            id: 1,
            occurrence: last.date,
            paid_date: last.date,
            transaction_id: last.id,
            amount: 412,
          },
        ]
      : [],
    decisions: [],
    payeePattern,
    billDay: 6,
    historyFrom: month(2, 1),
    catchAllCategories: [1],
  })
  const offered = (p: LoanHistoryProposal) =>
    new Set(
      [...p.linked, ...p.found, ...p.questions.flatMap((q) => q.links)].map((l) => l.transaction_id)
    )

  for (const [bill, pattern] of [
    ['with a bill', 'brightwater bank'],
    ['without a bill', null],
  ] as const) {
    it(`${bill}: answering any one question first keeps every other payment offered and found`, () => {
      const first = proposeLoanHistory(input(pattern))
      expect(first.found.length).toBeGreaterThan(0)
      const answers = [...first.questions.map((q) => q.links), first.found]
      for (const links of answers) {
        const p = proposeLoanHistory(
          input(
            pattern,
            links.map((l, i) => ({
              id: i + 1,
              transaction_id: l.transaction_id,
              due_date: l.due_date,
              role: l.role,
              amount: l.amount,
              run_id: 'r1',
            }))
          )
        )
        const lost = [...offered(first)].filter((x) => !offered(p).has(x))
        expect(lost).toEqual([])
        if (links !== first.found) expect(p.found.length).toBeGreaterThanOrEqual(first.found.length)
      }
    })
  }

  // The bill knows its payee's words and has linked no payment yet: what the person answers first,
  // or picks by hand, is in other words, and it must not make the matcher forget the bill's.
  it('keeps what the bill’s own words find, whatever is linked first', () => {
    const pattern = 'brightwater bank'
    const first = proposeLoanHistory(input(pattern, [], false))
    expect(first.found.length).toBeGreaterThan(5)
    const asked = first.questions.filter((q) => q.links.some((l) => l.role === 'installment'))
    expect(asked.length).toBeGreaterThan(2)
    const savings = rows.find((row) => row.description === 'To savings')!
    const picked = {
      transaction_id: savings.id,
      due_date: month(13, 6),
      role: 'installment' as const,
    }
    for (const links of [...asked.map((q) => q.links), [{ ...picked, amount: savings.amount }]]) {
      const p = proposeLoanHistory(
        input(
          pattern,
          links.map((l, i) => ({
            id: i + 1,
            transaction_id: l.transaction_id,
            due_date: l.due_date,
            role: l.role,
            amount: l.amount,
            run_id: 'r1',
          })),
          false
        )
      )
      const name = rows.find((row) => row.id === links[0]!.transaction_id)!.description ?? ''
      const found = new Set([...p.found, ...p.linked].map((l) => l.transaction_id))
      // With a payment linked, its account is known: the ones from another are asked about.
      const lost = first.found
        .map((l) => rows.find((row) => row.id === l.transaction_id)!)
        .filter((row) => row.account_id === 1 && !found.has(row.id))
      expect(lost, name).toEqual([])
      expect(
        [...offered(first)].filter((x) => !offered(p).has(x)),
        name
      ).toEqual([])
    }
  })

  it('offers no grocery row as a fee for sharing one word with the bank', () => {
    const p = proposeLoanHistory(input('brightwater bank'))
    expect(offered(p).has(grocery.id)).toBe(false)
    const roles = p.questions
      .filter((q) => q.kind === 'role')
      .map((q) => q.links[0]!.role)
      .sort()
    expect(roles).toEqual(['extra', 'fee'])
  })
})
