/**
 * The bill payments matcher (shared/billMatcher.ts), which both runtimes run whenever bills are
 * read: which charges link on their own (decision D2), which ones Payments to check asks about,
 * and what it leaves alone. Invented payees and amounts throughout.
 */
import { describe, expect, it } from 'vitest'
import { amountFits, chargesFrom, matchBillPayments } from '../../../../shared/billMatcher'
import { matchFrom, occurrenceNear } from '../../../../shared/billSchedule'
import type {
  MatchBill,
  MatchCharge,
  MatchDecision,
  MatchPayment,
} from '../../../../shared/billMatcher'

const TODAY = '2026-11-20'

function bill(fields: Partial<MatchBill> = {}): MatchBill {
  return {
    id: 1,
    name: 'Example Streaming',
    amount: 9.99,
    frequency: 'monthly',
    due_date: '2026-01-15',
    last_paid_date: null,
    account_id: null,
    payee_pattern: null,
    amount_min: null,
    amount_max: null,
    is_active: 1,
    ...fields,
  }
}

function charge(
  id: number,
  date: string,
  description: string,
  amount = -9.99,
  fields: Partial<MatchCharge> = {}
): MatchCharge {
  return {
    id,
    date,
    type: 'expense',
    description,
    beneficiary: null,
    payor: null,
    amount,
    amount_local: null,
    account_id: null,
    ...fields,
  }
}

function run(
  bills: MatchBill[],
  charges: MatchCharge[],
  payments: MatchPayment[] = [],
  decisions: MatchDecision[] = []
) {
  return matchBillPayments({ bills, charges, payments, decisions, today: TODAY })
}

describe('the date a charge can pay', () => {
  it('is the bill date whose window holds the charge, and none between windows', () => {
    const monthly = bill()
    expect(occurrenceNear(monthly, '2026-11-12')).toBe('2026-11-15')
    expect(occurrenceNear(monthly, '2026-11-25')).toBe('2026-11-15')
    expect(occurrenceNear(monthly, '2026-11-26')).toBeNull()
    // Early for next month's date: 10 days before it.
    expect(occurrenceNear(monthly, '2026-12-05')).toBe('2026-12-15')
    // A bill due on the 1st: the charge of 29 December pays 1 January, not 1 December.
    expect(occurrenceNear(bill({ due_date: '2026-01-01' }), '2026-12-29')).toBe('2027-01-01')
  })

  it('reaches 30 days for a yearly bill and 3 for a weekly one', () => {
    const yearly = bill({ frequency: 'yearly', due_date: '2025-03-10' })
    expect(occurrenceNear(yearly, '2026-02-08')).toBe('2026-03-10')
    expect(occurrenceNear(yearly, '2026-02-07')).toBeNull()
    const weekly = bill({ frequency: 'weekly', due_date: '2026-11-02' })
    expect(occurrenceNear(weekly, '2026-11-12')).toBe('2026-11-09')
    expect(occurrenceNear(weekly, '2026-11-13')).toBe('2026-11-16')
  })

  it('is none of the dates before the bill was first due', () => {
    expect(occurrenceNear(bill({ due_date: '2026-11-15' }), '2026-10-14')).toBeNull()
    expect(occurrenceNear(bill({ due_date: '2026-11-15' }), '2026-11-08')).toBe('2026-11-15')
  })

  // The scan asks whether charges from before a bill was added look like its: a bill set up today
  // with next month's date still keeps to the day of the month its past charges came on.
  it('reads the dates before the first due date too, when asked to', () => {
    const fromNow = bill({ due_date: '2026-12-15' })
    expect(occurrenceNear(fromNow, '2026-10-14', { beforeFirstDue: true })).toBe('2026-10-15')
    expect(occurrenceNear(fromNow, '2026-10-30', { beforeFirstDue: true })).toBeNull()
    const yearly = bill({ frequency: 'yearly', due_date: '2027-03-10' })
    expect(occurrenceNear(yearly, '2026-03-01', { beforeFirstDue: true })).toBe('2026-03-10')
    const weekly = bill({ frequency: 'weekly', due_date: '2026-12-07' })
    expect(occurrenceNear(weekly, '2026-11-10', { beforeFirstDue: true })).toBe('2026-11-09')
  })

  it('looks back over the current date and the one before it, with their windows', () => {
    expect(matchFrom(bill(), '2026-11-20')).toBe('2026-10-05')
    expect(matchFrom(bill(), '2026-11-04')).toBe('2026-09-05')
    // From 5 December the 15 December date is the current one.
    expect(matchFrom(bill(), '2026-12-05')).toBe('2026-11-05')
    expect(matchFrom(bill({ frequency: 'yearly', due_date: '2025-03-10' }), '2026-11-20')).toBe(
      '2025-02-08'
    )
  })
})

describe('a charge that links on its own', () => {
  it('pays the date when its payee, date and amount fit, within 5% or 0.50', () => {
    const answer = run([bill()], [charge(11, '2026-11-14', 'EXAMPLE STREAMING 4411', -10.4)])
    expect(answer.links).toEqual([
      {
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 11,
        amount: 10.4,
        paid_date: '2026-11-14',
        by_payee_pattern: 0,
      },
    ])
    expect(answer.checks).toEqual([])
    expect(amountFits({ amount: 9.99 }, 10.49)).toBe(true)
    expect(amountFits({ amount: 9.99 }, 10.5)).toBe(false)
    expect(amountFits({ amount: 400 }, 419.99)).toBe(true)
    expect(amountFits({ amount: 400 }, 420.5)).toBe(false)
  })

  it('counts a charge in another currency at its converted amount', () => {
    const answer = run(
      [bill()],
      [charge(12, '2026-11-15', 'EXAMPLE STREAMING', -11.2, { amount_local: -10.1 })]
    )
    expect(answer.links.map((l) => [l.transaction_id, l.amount])).toEqual([[12, 10.1]])
  })

  it("takes any amount inside the bill's own range", () => {
    const water = bill({ name: 'Water', amount: 40, amount_min: 30, amount_max: 70 })
    const answer = run([water], [charge(13, '2026-11-16', 'CITY WATER CO', -66.4)])
    expect(answer.links.map((l) => l.transaction_id)).toEqual([13])
  })

  it('finds a payee the bank writes its own way by the pattern the bill learned', () => {
    const rent = bill({ name: 'Rent', amount: 950, payee_pattern: 'bramble lettings' })
    const answer = run([rent], [charge(14, '2026-11-15', 'BRAMBLE LETTINGS LTD REF 0042', -950)])
    expect(answer.links.map((l) => l.transaction_id)).toEqual([14])
    // Without the pattern the name says nothing about the landlord.
    expect(
      run(
        [bill({ name: 'Rent', amount: 950 })],
        [charge(14, '2026-11-15', 'BRAMBLE LETTINGS LTD REF 0042', -950)]
      ).links
    ).toEqual([])
  })

  it('takes the charge nearest the date, then the nearer amount, and each charge once', () => {
    const nearest = run(
      [bill()],
      [
        charge(21, '2026-11-10', 'EXAMPLE STREAMING', -9.99),
        charge(22, '2026-11-16', 'EXAMPLE STREAMING', -10.3),
        charge(23, '2026-11-13', 'EXAMPLE STREAMING', -9.99),
      ]
    )
    expect(nearest.links.map((l) => l.transaction_id)).toEqual([22])
    const sameDay = run(
      [bill()],
      [
        charge(24, '2026-11-14', 'EXAMPLE STREAMING', -10.3),
        charge(25, '2026-11-16', 'EXAMPLE STREAMING', -9.99),
      ]
    )
    expect(sameDay.links.map((l) => l.transaction_id)).toEqual([25])
  })

  it('pays the previous date too, the oldest first', () => {
    const answer = run(
      [bill()],
      [charge(31, '2026-10-15', 'EXAMPLE STREAMING'), charge(32, '2026-11-15', 'EXAMPLE STREAMING')]
    )
    expect(answer.links.map((l) => [l.occurrence, l.transaction_id])).toEqual([
      ['2026-10-15', 31],
      ['2026-11-15', 32],
    ])
  })

  it('takes the place of a payment made outside the app', () => {
    const outside: MatchPayment = {
      id: 5,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: null,
      kind: 'outside',
      paid_date: '2026-11-13',
    }
    const answer = run([bill()], [charge(41, '2026-11-16', 'EXAMPLE STREAMING')], [outside])
    expect(answer.links).toEqual([])
    expect(answer.takeovers).toEqual([
      {
        payment_id: 5,
        payment_kind: 'outside',
        expense_id: null,
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 41,
        amount: 9.99,
        paid_date: '2026-11-16',
        by_payee_pattern: 0,
      },
    ])
  })

  it('takes the place of the expense autopay recorded, within the tolerance', () => {
    const autopay: MatchPayment = {
      id: 6,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: 60,
      kind: 'autopay',
      paid_date: '2026-11-15',
    }
    const answer = run([bill()], [charge(61, '2026-11-17', 'EXAMPLE STREAMING', -10.4)], [autopay])
    expect(answer.links).toEqual([])
    expect(answer.checks).toEqual([])
    expect(answer.takeovers).toEqual([
      {
        payment_id: 6,
        payment_kind: 'autopay',
        expense_id: 60,
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 61,
        amount: 10.4,
        paid_date: '2026-11-17',
        by_payee_pattern: 0,
      },
    ])
  })

  // Forgetting the payee takes back the payments only its words made (paymentsToForget). The row
  // says so when it is made, as the bill's name could change before the words are forgotten.
  it('marks a payment only the payee words found, and not one the name finds too', () => {
    const words = bill({ payee_pattern: 'nimbus cloud' })
    const [byWords] = run([words], [charge(51, '2026-11-15', 'NIMBUS CLOUD 77')]).links
    expect(byWords).toMatchObject({ transaction_id: 51, by_payee_pattern: 1 })
    const [byBoth] = run(
      [bill({ payee_pattern: 'example streaming' })],
      [charge(52, '2026-11-15', 'EXAMPLE STREAMING 4411')]
    ).links
    expect(byBoth).toMatchObject({ transaction_id: 52, by_payee_pattern: 0 })
  })
})

describe('a charge that comes before the period of the date it pays', () => {
  // Rent is due on the 1st. The charge of 29 December pays 1 January, whose period starts on
  // 1 January: linked on 30 December, its paid date would make December read paid and January
  // overdue. It waits, asked about nothing, and pays January once January begins.
  const rent = bill({ name: 'Rent', amount: 900, due_date: '2026-01-01' })
  const early = charge(91, '2026-12-29', 'RENT 0042', -900)

  it('waits while that period has not begun', () => {
    expect(
      matchBillPayments({
        bills: [rent],
        charges: [early],
        payments: [],
        decisions: [],
        today: '2026-12-30',
      })
    ).toEqual({ links: [], takeovers: [], checks: [] })
  })

  it('pays it once it begins, counted from its first day', () => {
    const answer = matchBillPayments({
      bills: [rent],
      charges: [early],
      payments: [],
      decisions: [],
      today: '2027-01-01',
    })
    expect(answer.links).toEqual([
      expect.objectContaining({
        occurrence: '2027-01-01',
        transaction_id: 91,
        paid_date: '2027-01-01',
      }),
    ])
  })
})

describe("autopay's payments older than the matcher's reach", () => {
  // On 20 November a monthly bill due on the 15th is matched from 5 October.
  const oldAutopay: MatchPayment = {
    id: 7,
    bill_id: 1,
    occurrence: '2026-09-15',
    transaction_id: 70,
    kind: 'autopay',
    paid_date: '2026-09-15',
  }

  it('are taken over by the bank charge for their date, three months back', () => {
    const answer = run(
      [bill()],
      [charge(71, '2026-09-16', 'EXAMPLE STREAMING', -10.2)],
      [oldAutopay]
    )
    expect(answer.takeovers).toEqual([
      expect.objectContaining({ payment_id: 7, payment_kind: 'autopay', transaction_id: 71 }),
    ])
    // Outside the tolerance, it asks.
    expect(
      run([bill()], [charge(72, '2026-09-16', 'EXAMPLE STREAMING', -12.49)], [oldAutopay]).checks
    ).toEqual([expect.objectContaining({ reason: 'replaces', payment_kind: 'autopay' })])
  })

  it('reach no further: an old charge pays no open date, and the reads start there', () => {
    expect(run([bill()], [charge(73, '2026-09-16', 'EXAMPLE STREAMING')])).toEqual({
      links: [],
      takeovers: [],
      checks: [],
    })
    expect(chargesFrom([bill()], [], TODAY)).toBe('2026-10-05')
    expect(chargesFrom([bill()], [oldAutopay], TODAY)).toBe('2026-09-05')
    // More than three months back: no further.
    expect(chargesFrom([bill()], [{ ...oldAutopay, occurrence: '2026-08-15' }], TODAY)).toBe(
      '2026-10-05'
    )
  })

  it("a charge older than matchFrom pays only the date of autopay's payment", () => {
    // Weekly on Mondays from 7 September; on 20 November it is matched from 6 November. Autopay
    // holds 5 October, so charges are read back to 2 October, but 12 October stays open.
    const weekly = bill({ frequency: 'weekly', due_date: '2026-09-07' })
    const held = { ...oldAutopay, occurrence: '2026-10-05', paid_date: '2026-10-05' }
    const answer = run([weekly], [charge(74, '2026-10-12', 'EXAMPLE STREAMING')], [held])
    expect(answer).toEqual({ links: [], takeovers: [], checks: [] })
  })
})

describe('what is left alone', () => {
  it('leaves a date already paid by a charge, and a charge linked already', () => {
    const paid: MatchPayment = {
      id: 6,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: 50,
      kind: 'matched',
      paid_date: '2026-11-15',
    }
    const answer = run([bill()], [charge(51, '2026-11-14', 'EXAMPLE STREAMING')], [paid])
    expect(answer).toEqual({ links: [], takeovers: [], checks: [] })
  })

  it("leaves a charge the person said is not this bill's, a paused bill, income and a future charge", () => {
    expect(
      run(
        [bill()],
        [charge(52, '2026-11-14', 'EXAMPLE STREAMING')],
        [],
        [{ bill_id: 1, transaction_id: 52 }]
      )
    ).toEqual({ links: [], takeovers: [], checks: [] })
    expect(
      run([bill({ is_active: 0 })], [charge(53, '2026-11-14', 'EXAMPLE STREAMING')]).links
    ).toEqual([])
    expect(
      run([bill()], [charge(54, '2026-11-14', 'EXAMPLE STREAMING', 9.99, { type: 'income' })]).links
    ).toEqual([])
    expect(run([bill()], [charge(55, '2026-11-21', 'EXAMPLE STREAMING')]).links).toEqual([])
  })

  it('leaves a charge older than the date before the current one', () => {
    expect(run([bill()], [charge(56, '2026-09-15', 'EXAMPLE STREAMING')]).links).toEqual([])
  })

  it("does not take a word every bill shares, or a seller's name, as the payee", () => {
    const plan = bill({ name: 'Monthly plan' })
    expect(run([plan], [charge(57, '2026-11-15', 'MONTHLY PLAN FEE')]).links).toEqual([])
    const prime = bill({ name: 'Amazon Prime', amount: 8.99 })
    expect(run([prime], [charge(58, '2026-11-15', 'AMAZON MKTPLACE', -8.99)]).links).toEqual([])
    expect(
      run([prime], [charge(59, '2026-11-15', 'AMAZON PRIME*0X1', -8.99)]).links.map(
        (l) => l.transaction_id
      )
    ).toEqual([59])
  })
})

describe('Payments to check', () => {
  it('asks about a charge outside the amount, and links nothing', () => {
    const answer = run([bill()], [charge(61, '2026-11-15', 'EXAMPLE STREAMING', -12.99)])
    expect(answer.links).toEqual([])
    expect(answer.checks).toEqual([
      {
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 61,
        reason: 'amount',
        amount: 12.99,
        expected: 9.99,
      },
    ])
  })

  describe('at another amount', () => {
    const asked = (name: string, amount: number, text: string, paid: number, over = {}) =>
      run([bill({ name, amount, ...over })], [charge(71, '2026-11-15', text, -paid)]).checks.map(
        (c) => c.reason
      )

    it('says nothing when a charge shares an everyday word and names something else', () => {
      expect(asked('Xbox Game Pass', 14.99, 'Transport pass', 495)).toEqual([])
      expect(asked('Contents insurance', 85, 'Health insurance', 98)).toEqual([])
      expect(asked('Car registration', 310, 'Car insurance', 285)).toEqual([])
      expect(asked('Internet Service', 60, 'Service and repairs', 424)).toEqual([])
      expect(asked('Rent', 950, 'RENT A CAR EXAMPLE', 240)).toEqual([])
      expect(asked('Životno osiguranje', 40, 'ZDRAVSTVENO OSIGURANJE', 44)).toEqual([])
      // So does a price inside a fifth: the words say it is another insurance.
      expect(asked('Contents insurance', 85, 'Health insurance', 93)).toEqual([])
    })

    it('asks when only part of the name is shared and the amount is near', () => {
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 47)).toEqual(['amount'])
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 49)).toEqual([])
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 33)).toEqual(['amount'])
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 31)).toEqual([])
      // Near its own range, for a bill whose amount varies.
      const varies = { amount_min: 30, amount_max: 60 }
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 71, varies)).toEqual([
        'amount',
      ])
      expect(asked('Auto osiguranje', 40, 'EXAMPLE OSIGURANJE D.D.', 73, varies)).toEqual([])
    })

    it('asks at any amount when the charge names the payee, or the whole bill', () => {
      expect(asked('Netflix Premium', 13.99, 'NETFLIX.COM AMSTERDAM', 19.99)).toEqual(['amount'])
      expect(asked('Xbox Game Pass', 14.99, 'XBOX GAME PASS ULTIMATE', 29.99)).toEqual(['amount'])
      expect(asked('Gym', 24.9, 'IRONLEAF GYM ZAGREB', 249)).toEqual(['amount'])
      expect(asked('Struja', 60, 'STRUJA 11/2026 INTERNET BANKARSTVO', 184)).toEqual(['amount'])
      expect(asked('Car Insurance', 120, 'CAR INSURANCE', 240)).toEqual(['amount'])
      expect(
        asked('Contents insurance', 85, 'EXAMPLE COVER HOME INSURANCE', 170, {
          payee_pattern: 'example cover',
        })
      ).toEqual(['amount'])
    })

    it('still links a charge that shares one everyday word when everything else fits', () => {
      const answer = run(
        [bill({ name: 'Contents insurance', amount: 85 })],
        [charge(72, '2026-11-15', 'EXAMPLE COVER HOME INSURANCE', -85)]
      )
      expect(answer.links.map((l) => l.transaction_id)).toEqual([72])
      expect(answer.checks).toEqual([])
    })

    it('asks about the right charge when another one only shares an everyday word', () => {
      const answer = run(
        [bill({ name: 'Netflix Pass', amount: 13.99 })],
        [
          charge(73, '2026-11-15', 'Transport pass', -40),
          charge(74, '2026-11-16', 'NETFLIX.COM', -17.99),
        ]
      )
      expect(answer.checks.map((c) => c.transaction_id)).toEqual([74])
    })
  })

  it("asks about a charge on another account than the bill's", () => {
    const answer = run(
      [bill({ account_id: 2 })],
      [charge(62, '2026-11-15', 'EXAMPLE STREAMING', -9.99, { account_id: 3 })]
    )
    expect(answer.links).toEqual([])
    expect(answer.checks.map((c) => [c.transaction_id, c.reason])).toEqual([[62, 'account']])
  })

  it('asks each of two bills a charge fits equally well, and links it to neither', () => {
    const flatA = bill({ id: 1, name: 'Rent', amount: 950, payee_pattern: 'bramble lettings' })
    const flatB = bill({
      id: 2,
      name: 'Rent garage',
      amount: 950,
      payee_pattern: 'bramble lettings',
    })
    const answer = run([flatA, flatB], [charge(63, '2026-11-15', 'BRAMBLE LETTINGS', -950)])
    expect(answer.links).toEqual([])
    expect(answer.checks.map((c) => [c.bill_id, c.reason])).toEqual([
      [1, 'tie'],
      [2, 'tie'],
    ])
  })

  it('gives the charge to the bill it fits better', () => {
    const near = bill({ id: 1, name: 'Example Streaming', due_date: '2026-01-15' })
    const far = bill({ id: 2, name: 'Example Streaming Kids', due_date: '2026-01-20' })
    const answer = run([near, far], [charge(64, '2026-11-15', 'EXAMPLE STREAMING')])
    expect(answer.links.map((l) => [l.bill_id, l.transaction_id])).toEqual([[1, 64]])
    expect(answer.checks).toEqual([])
  })

  it('pays each of two bills a charge of its own when one bill fits both charges better', () => {
    // Gas is due the 15th and Electric the 20th, both paid to Example Energy. Gas fits both
    // charges better than Electric does, but its date takes the one on the 15th, so the one on the
    // 17th is Electric's, and nothing is asked.
    const gas = bill({ id: 1, name: 'Gas', amount: 50, payee_pattern: 'example energy' })
    const electric = bill({
      id: 2,
      name: 'Electric',
      amount: 50,
      due_date: '2026-01-20',
      payee_pattern: 'example energy',
    })
    const answer = run(
      [gas, electric],
      [
        charge(65, '2026-11-15', 'EXAMPLE ENERGY 1001', -50),
        charge(66, '2026-11-17', 'EXAMPLE ENERGY 1002', -50),
      ]
    )
    expect(answer.links.map((l) => [l.bill_id, l.occurrence, l.transaction_id])).toEqual([
      [1, '2026-11-15', 65],
      [2, '2026-11-20', 66],
    ])
    expect(answer.checks).toEqual([])
  })

  it("asks whether the bank's charge replaces an expense the app recorded for the date", () => {
    const recorded: MatchPayment = {
      id: 7,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: 70,
      kind: 'recorded',
      paid_date: '2026-11-14',
    }
    const answer = run([bill()], [charge(71, '2026-11-16', 'EXAMPLE STREAMING')], [recorded])
    expect(answer.links).toEqual([])
    expect(answer.checks).toEqual([
      {
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 71,
        reason: 'replaces',
        amount: 9.99,
        expected: 9.99,
        payment_id: 7,
        paid_date: '2026-11-14',
        payment_kind: 'recorded',
      },
    ])
  })

  it('asks whether a charge outside the amount replaces the expense autopay recorded', () => {
    const autopay: MatchPayment = {
      id: 9,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: 90,
      kind: 'autopay',
      paid_date: '2026-11-15',
    }
    const answer = run([bill()], [charge(91, '2026-11-16', 'EXAMPLE STREAMING', -14.99)], [autopay])
    expect(answer.links).toEqual([])
    expect(answer.takeovers).toEqual([])
    expect(answer.checks).toEqual([
      {
        bill_id: 1,
        occurrence: '2026-11-15',
        transaction_id: 91,
        reason: 'replaces',
        amount: 14.99,
        expected: 9.99,
        payment_id: 9,
        paid_date: '2026-11-15',
        payment_kind: 'autopay',
      },
    ])
  })

  it('asks nothing about a date paid outside the app when the charge is outside the amount', () => {
    const outside: MatchPayment = {
      id: 8,
      bill_id: 1,
      occurrence: '2026-11-15',
      transaction_id: null,
      kind: 'outside',
      paid_date: '2026-11-13',
    }
    expect(
      run([bill()], [charge(72, '2026-11-16', 'EXAMPLE STREAMING', -19.99)], [outside])
    ).toEqual({ links: [], takeovers: [], checks: [] })
  })
})

describe('the same answer twice', () => {
  it('links nothing more once its links are written', () => {
    const charges = [charge(81, '2026-11-15', 'EXAMPLE STREAMING')]
    const first = run([bill()], charges)
    const payments: MatchPayment[] = first.links.map((l, i) => ({
      ...l,
      id: 100 + i,
      kind: 'matched' as const,
    }))
    // A runtime reads only the charges that pay no bill: the linked one is gone from its list.
    expect(run([bill()], [], payments)).toEqual({ links: [], takeovers: [], checks: [] })
    expect(run([bill()], charges, payments)).toEqual({ links: [], takeovers: [], checks: [] })
  })
})
