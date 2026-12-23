/**
 * The scan knows the bills a person already tracks by their payee, not only by their name: a bill
 * named "Rent" whose charges say "BRAMBLE LETTINGS" is that payee's bill once it has their words
 * (payee_pattern) or one of their charges pays it, and until then the scan asks whether the find
 * is that bill ("Looks like your Rent bill"). Invented payees and amounts throughout.
 */
import { describe, expect, it } from 'vitest'
import { linksOf } from '../billLinks'
import { anchorChargeForRow, detectSubscriptions } from '../subscriptionDetection'
import type { LinkedTransactions } from '../scanTracking'
import type { DetectableTransaction, ExistingBillLike } from '../subscriptionDetection'

const TODAY = '2026-07-16'

function paid(
  id: number,
  description: string,
  amount: number,
  date: string
): DetectableTransaction {
  return { id, description, amount, date, type: 'expense', currency: 'EUR' }
}

/** Three monthly rent payments to a lettings company, on the 1st. */
const LETTINGS = [
  paid(11, 'BRAMBLE LETTINGS LTD', 950, '2026-05-01'),
  paid(12, 'BRAMBLE LETTINGS LTD', 950, '2026-06-01'),
  paid(13, 'BRAMBLE LETTINGS LTD', 950, '2026-07-01'),
]

/** A carrier's monthly charges, which the catalogue's "Mobile plan" names by the word "mobile". */
const CARRIER = [
  paid(21, 'NORTHWAVE MOBILE 0049123456', 25, '2026-05-12'),
  paid(22, 'NORTHWAVE MOBILE 0049123457', 25, '2026-06-12'),
  paid(23, 'NORTHWAVE MOBILE 0049123458', 25, '2026-07-12'),
]

/** GitHub Copilot paid once a year, a catalogue entry found by its name. */
const COPILOT = [
  paid(31, 'GITHUB COPILOT', 100, '2025-03-10'),
  paid(32, 'GITHUB COPILOT', 100, '2026-03-09'),
]

/** "Rent", set up today: monthly, next due on 1 August, no payee words yet. */
function rent(fields: Partial<ExistingBillLike> = {}): ExistingBillLike {
  return {
    id: 7,
    name: 'Rent',
    type: 'bill',
    amount: 950,
    frequency: 'monthly',
    due_date: '2026-08-01',
    day_of_month: 1,
    payee_pattern: null,
    profile_id: 4,
    is_active: 1,
    ...fields,
  }
}

function detect(
  txns: DetectableTransaction[],
  bills: ExistingBillLike[],
  linkedTransactionIds?: LinkedTransactions
) {
  return detectSubscriptions(txns, bills, { today: TODAY, linkedTransactionIds })
}

const findOf = (found: ReturnType<typeof detect>, name: string) => {
  const hit = found.find((f) => f.name === name)
  expect(hit, `a find named ${name} among ${found.map((f) => f.name).join(', ')}`).toBeDefined()
  return hit!
}

describe('a bill named by the person, not by the payee', () => {
  // "Rent" shares no word with BRAMBLE LETTINGS: it is never offered on its own, as a link teaches
  // the bill the find's words, which may be anyone's. It is among the bills the person can pick.
  it('"Rent" with no payee words is a bill the lettings payments could be, which stay new', () => {
    const lettings = findOf(detect(LETTINGS, [rent()]), 'BRAMBLE LETTINGS LTD')
    expect(lettings.alreadyTracked).toBe(false)
    expect(lettings.trackedBy).toBeUndefined()
    expect(lettings.looksLike).toBeUndefined()
    expect(lettings.couldBe).toEqual([{ id: 7, name: 'Rent', profile_id: 4 }])
    // What a link to it would teach the bill.
    expect(lettings.payeePattern).toBe('bramble lettings')
  })

  it('a bill whose name shares a word with the payee is offered on its own', () => {
    const lettings = findOf(
      detect(LETTINGS, [rent({ name: 'Bramble flat' }), rent({ id: 8 })]),
      'BRAMBLE LETTINGS LTD'
    )
    expect(lettings.looksLike).toEqual({ id: 7, name: 'Bramble flat', profile_id: 4 })
    expect(lettings.couldBe).toEqual([{ id: 8, name: 'Rent', profile_id: 4 }])
  })

  it("is tracked once the bill keeps the payee's words, and says by which bill", () => {
    const lettings = findOf(
      detect(LETTINGS, [rent({ payee_pattern: 'bramble lettings' })]),
      'BRAMBLE LETTINGS LTD'
    )
    expect(lettings.alreadyTracked).toBe(true)
    expect(lettings.trackedBy).toEqual({ id: 7, name: 'Rent' })
    expect(lettings.looksLike).toBeUndefined()
  })

  it("a catalogue find is tracked by a bill that keeps its payee's words", () => {
    const phone: ExistingBillLike = {
      id: 8,
      name: 'Phone Plan',
      amount: 25,
      frequency: 'monthly',
      due_date: '2026-01-12',
      payee_pattern: 'northwave mobile',
      profile_id: 4,
      is_active: 1,
    }
    const carrier = findOf(detect(CARRIER, [phone]), 'Mobile plan')
    expect(carrier.matchedVia).toBe('catalog')
    expect(carrier.alreadyTracked).toBe(true)
    expect(carrier.trackedBy).toEqual({ id: 8, name: 'Phone Plan' })
  })

  it('a yearly catalogue find looks like a yearly bill of its price due near its renewal', () => {
    const hosting: ExistingBillLike = {
      id: 9,
      name: 'Code hosting',
      amount: 100,
      frequency: 'yearly',
      due_date: '2027-03-12',
      payee_pattern: null,
      profile_id: 4,
      is_active: 1,
    }
    const copilot = findOf(detect(COPILOT, [hosting]), 'GitHub Copilot')
    expect(copilot).toMatchObject({ matchedVia: 'catalog', frequency: 'yearly' })
    expect(copilot.alreadyTracked).toBe(false)
    expect(copilot.looksLike).toBeUndefined()
    expect(copilot.couldBe).toEqual([{ id: 9, name: 'Code hosting', profile_id: 4 }])
  })
})

describe('a charge that already pays a bill', () => {
  it('makes its find tracked, whichever bill it pays', () => {
    const lettings = findOf(detect(LETTINGS, [], new Set([12])), 'BRAMBLE LETTINGS LTD')
    expect(lettings.alreadyTracked).toBe(true)
    expect(lettings.looksLike).toBeUndefined()
  })

  it('names the bill it pays when the link says which', () => {
    const lettings = findOf(detect(LETTINGS, [rent()], new Map([[13, 7]])), 'BRAMBLE LETTINGS LTD')
    expect(lettings.alreadyTracked).toBe(true)
    expect(lettings.trackedBy).toEqual({ id: 7, name: 'Rent' })
  })

  it('makes a catalogue find tracked too', () => {
    const copilot = findOf(detect(COPILOT, [], new Set([31])), 'GitHub Copilot')
    expect(copilot.alreadyTracked).toBe(true)
  })

  it("is the loan's when a loan holds it: tracked by its name, by no bill and with no lookalike", () => {
    // The rent bill fits the charges by amount and day, and would be offered as theirs.
    const linked = linksOf({
      links: [],
      loans: [{ loan_id: 3, name: 'Flat loan', transaction_id: 12 }],
    })
    const lettings = findOf(detect(LETTINGS, [rent()], linked), 'BRAMBLE LETTINGS LTD')
    expect(lettings).toMatchObject({ alreadyTracked: true, paysLoan: 'Flat loan' })
    expect(lettings.trackedBy).toBeUndefined()
    expect(lettings.looksLike).toBeUndefined()
  })
})

describe('what is not proposed as the same bill', () => {
  /** The bill offered, or else the first the person could pick. */
  const looksLike = (bills: ExistingBillLike[]) => {
    const find = findOf(detect(LETTINGS, bills), 'BRAMBLE LETTINGS LTD')
    return find.looksLike ?? find.couldBe?.[0]
  }

  it('a bill of another frequency', () => {
    // Yearly on 1 July: the day fits, and the amount; the period does not.
    expect(looksLike([rent({ frequency: 'yearly', due_date: '2027-07-01' })])).toBeUndefined()
  })

  it('an amount outside the tolerance, unless the bill says its amount varies that far', () => {
    expect(looksLike([rent({ amount: 1100 })])).toBeUndefined()
    expect(looksLike([rent({ amount: 1100, amount_min: 900, amount_max: 1100 })])).toEqual({
      id: 7,
      name: 'Rent',
      profile_id: 4,
    })
  })

  it('a bill due on days the charges do not come on', () => {
    expect(looksLike([rent({ due_date: '2026-08-15', day_of_month: 15 })])).toBeUndefined()
  })

  it('a paused bill, or one that keeps another payee', () => {
    expect(looksLike([rent({ is_active: 0 })])).toBeUndefined()
    expect(looksLike([rent({ payee_pattern: 'example landlord' })])).toBeUndefined()
  })

  it('of two that fit, the nearer amount', () => {
    const near = looksLike([
      rent({ id: 1, name: 'Flat', amount: 920 }),
      rent({ id: 2, name: 'Rent', amount: 955 }),
    ])
    expect(near).toEqual({ id: 2, name: 'Rent', profile_id: 4 })
  })

  it('a bill that already tracks another find', () => {
    const found = detect(
      [
        ...LETTINGS,
        ...[1, 2, 3].map((n) => paid(40 + n, 'EXAMPLE STORAGE', 950, `2026-0${4 + n}-01`)),
      ],
      [rent()],
      new Map([[43, 7]])
    )
    expect(findOf(found, 'EXAMPLE STORAGE').trackedBy).toEqual({ id: 7, name: 'Rent' })
    expect(findOf(found, 'BRAMBLE LETTINGS LTD').looksLike).toBeUndefined()
    expect(findOf(found, 'BRAMBLE LETTINGS LTD').couldBe).toBeUndefined()
  })

  // Review finding 1: a bill tracked by its name has its payee already. Offered for another find,
  // one tap gave "Netflix" the words 'example cloud', and the matcher then paid Netflix with the
  // cloud's charges.
  it('a bill whose name tracks a catalogue find, its price since risen', () => {
    const netflix: ExistingBillLike = {
      id: 5,
      name: 'Netflix',
      amount: 13.99,
      frequency: 'monthly',
      due_date: '2026-01-05',
      payee_pattern: null,
      profile_id: 4,
      is_active: 1,
    }
    const found = detect(
      [
        ...['05', '06', '07'].map((m, i) =>
          paid(50 + i, 'NETFLIX.COM AMSTERDAM', 15.49, `2026-${m}-05`)
        ),
        ...['05', '06', '07'].map((m, i) => paid(60 + i, 'EXAMPLE CLOUD', 13.99, `2026-${m}-09`)),
      ],
      [netflix]
    )
    expect(findOf(found, 'Netflix').alreadyTracked).toBe(true)
    expect(findOf(found, 'EXAMPLE CLOUD').looksLike).toBeUndefined()
    expect(findOf(found, 'EXAMPLE CLOUD').couldBe).toBeUndefined()
  })

  it('a bill whose name tracks a regular payment the finder found', () => {
    const gym: ExistingBillLike = { ...rent(), id: 6, name: 'Bramble Lettings Ltd' }
    const found = detect(
      [
        ...LETTINGS,
        ...[1, 2, 3].map((n) => paid(40 + n, 'EXAMPLE STORAGE', 950, `2026-0${4 + n}-01`)),
      ],
      [gym]
    )
    expect(findOf(found, 'BRAMBLE LETTINGS LTD').alreadyTracked).toBe(true)
    expect(findOf(found, 'EXAMPLE STORAGE').looksLike).toBeUndefined()
    expect(findOf(found, 'EXAMPLE STORAGE').couldBe).toBeUndefined()
  })
})

describe('the charge a new bill starts from', () => {
  const lettings = () => findOf(detect(LETTINGS, []), 'BRAMBLE LETTINGS LTD')

  it("is the latest charge when the row's date is a period after it", () => {
    expect(lettings().suggestedDueDate).toBe('2026-08-01')
    expect(anchorChargeForRow(lettings(), '2026-08-01', 'monthly')).toMatchObject({
      id: 13,
      date: '2026-07-01',
    })
  })

  it('is none when the date rolled on past it, or the charge has no id to link', () => {
    expect(anchorChargeForRow(lettings(), '2026-09-01', 'monthly')).toBeUndefined()
    const unnamed = detect(
      LETTINGS.map(({ id: _id, ...charge }) => charge),
      []
    ).find((f) => f.name === 'BRAMBLE LETTINGS LTD')!
    expect(anchorChargeForRow(unnamed, '2026-08-01', 'monthly')).toBeUndefined()
  })
})

// Review finding 2: the scan's add gives a bill payee words only where its name does not find its
// charges already, as the matcher's first link does (patternToLearn).
describe('a find whose name names its charges', () => {
  it('is a catalogue or brand find whose name is in the charge', () => {
    const copilot = findOf(detect(COPILOT, []), 'GitHub Copilot')
    expect(copilot.namesItsCharges).toBe(true)
    // "Mobile plan" names "NORTHWAVE MOBILE" by its word "mobile".
    expect(findOf(detect(CARRIER, []), 'Mobile plan').namesItsCharges).toBe(true)
  })

  it('is not a regular payment, which is named after its payee and keeps its words', () => {
    expect(findOf(detect(LETTINGS, []), 'BRAMBLE LETTINGS LTD').namesItsCharges).toBeUndefined()
  })
})

// Review finding 6: a bill's amount and the matcher's are in the base currency (amount_local). A
// find charged in another currency was compared in that currency.
describe('a find charged in another currency', () => {
  const inDollars = (amount: number, local: number) =>
    LETTINGS.map((t) => ({ ...t, amount, currency: 'USD', amount_local: local }))

  it('is compared with the bill in the base currency', () => {
    const near = findOf(detect(inDollars(1030, 950), [rent()]), 'BRAMBLE LETTINGS LTD')
    expect(near.amount).toBe(1030)
    expect(near.couldBe).toEqual([{ id: 7, name: 'Rent', profile_id: 4 }])
    const far = findOf(detect(inDollars(950, 870), [rent()]), 'BRAMBLE LETTINGS LTD')
    expect(far.looksLike).toBeUndefined()
    expect(far.couldBe).toBeUndefined()
  })
})

// CI, subscription-form-errors.spec.ts in local-first: four NordVPN charges of 11.99 started
// unticked, as the lookalike of the example data's "Spotify" bill of 11.99, on amount, period and
// day alone. A bill named for one service is found by its name, not a lookalike for another.
describe('a bill named for a service', () => {
  const nordvpn = ['04', '05', '06', '07'].map((m, i) =>
    paid(80 + i, 'NordVPN', 11.99, `2026-${m}-13`)
  )
  const spotify: ExistingBillLike = {
    id: 12,
    name: 'Spotify',
    amount: 11.99,
    frequency: 'monthly',
    due_date: '2026-07-20',
    payee_pattern: null,
    profile_id: 4,
    is_active: 1,
  }

  it('is no lookalike for a find of another service', () => {
    const vpn = findOf(detect(nordvpn, [spotify]), 'NordVPN')
    expect(vpn.matchedVia).toBe('catalog')
    expect(vpn.looksLike).toBeUndefined()
    expect(vpn.couldBe).toBeUndefined()
  })

  it('is no lookalike for a regular payment to a payee that is not that service', () => {
    const storage = ['04', '05', '06', '07'].map((m, i) =>
      paid(90 + i, 'EXAMPLE STORAGE', 11.99, `2026-${m}-13`)
    )
    expect(findOf(detect(storage, [spotify]), 'EXAMPLE STORAGE').looksLike).toBeUndefined()
    expect(findOf(detect(storage, [spotify]), 'EXAMPLE STORAGE').couldBe).toBeUndefined()
  })
})
