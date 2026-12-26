/**
 * Binding a payment to a loan (loanPaymentBinding.ts): which bill it lands on, what that bill is
 * given, and that every request goes to the loan's own profile. No transaction is ever written, so
 * a bound charge keeps its own category and never gets the People ledger's loan category or a loan
 * role. Invented names and amounts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHARGE_TOO_EARLY } from '../../../../../shared/billPayments'
import { apiGet, apiPost, apiPut } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { bindLoanPayment, bulkCharges, convertBill, unbindBill } from '../loanPaymentBinding'
import { chargesSource } from '../loanPaymentLater'
import type { BindableBill, PaymentCharge } from '../loanPaymentBinding'

vi.mock('../../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return { ...original, apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }
})

const PROFILE = 7
const LOAN = { id: 3, name: 'Car loan', profile_id: PROFILE }

let bills: BindableBill[] = []
let links: { bill_id: number; transaction_id: number }[] = []
/** What mark-paid answers per charge id: an error to throw, or nothing for a link. */
let refusals: Record<number, Error> = {}
/** Each bill's payments, as GET /api/bills/:id/payments answers them. */
let payments: Record<
  number,
  { id: number; occurrence: string; kind: string; transaction_id: number | null }[]
> = {}

function charge(fields: Partial<PaymentCharge> = {}): PaymentCharge {
  return {
    id: 41,
    date: '2026-12-10',
    amount: 640,
    profile_id: PROFILE,
    account_id: 12,
    category_id: 30,
    description: 'NORTHWIND BANK LOAN 0091',
    ...fields,
  }
}

/** Every write sent, in the order sent: method, path, body and the profile it named. */
function writes() {
  const of = (method: string, mock: typeof apiPost | typeof apiPut) => {
    const { calls, invocationCallOrder } = vi.mocked(mock).mock
    return calls.map(([path, body, options], index) => ({
      order: invocationCallOrder[index]!,
      write: {
        method,
        path,
        body,
        profileId: (options as { profileId?: number } | undefined)?.profileId,
      },
    }))
  }
  return [...of('POST', apiPost), ...of('PUT', apiPut)]
    .sort((a, b) => a.order - b.order)
    .map(({ write }) => write)
}

beforeEach(() => {
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiPost).mockReset()
  vi.mocked(apiPut).mockReset()
  bills = []
  links = []
  refusals = {}
  payments = {}
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/bills') return structuredClone(bills)
    if (path === '/api/bills/linked-transactions') return { links: structuredClone(links) }
    const paymentsPath = /^\/api\/bills\/(\d+)\/payments$/.exec(path)
    if (paymentsPath) return { payments: structuredClone(payments[Number(paymentsPath[1])] ?? []) }
    throw new Error(`unexpected read ${path}`)
  })
  vi.mocked(apiPost).mockImplementation(async (path: string, body: unknown) => {
    if (path === '/api/bills') return { id: 90 }
    const markPaid = /^\/api\/bills\/(\d+)\/mark-paid$/.exec(path)
    if (markPaid) {
      const id = (body as { transactionId: number }).transactionId
      if (refusals[id]) throw refusals[id]
      return { ok: true, transactionId: id }
    }
    throw new Error(`unexpected write ${path}`)
  })
  vi.mocked(apiPut).mockResolvedValue({ ok: true })
})

describe('binding a payment to a loan', () => {
  it("adds the loan's payment bill from the charge, then links every charge, oldest first", async () => {
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 39, date: '2026-10-09' }), charge({ id: 40, date: '2026-11-10' })],
    })

    expect(result).toEqual({
      billId: 90,
      linked: 3,
      leftOut: 0,
      toCheck: 0,
      early: 0,
      done: [39, 40, 41],
    })
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/api/bills',
        profileId: PROFILE,
        body: {
          name: 'Car loan',
          amount: 640,
          // The chosen charge's day, nearest the earliest charge (9 October).
          dueDate: '2026-10-10',
          day_of_month: 10,
          frequency: 'monthly',
          type: 'bill',
          autopay: false,
          category_id: 30,
          account_id: 12,
          payee_pattern: 'northwind bank',
          loan_id: 3,
        },
      },
      ...[39, 40, 41].map((id) => ({
        method: 'POST',
        path: '/api/bills/90/mark-paid',
        body: { transactionId: id },
        profileId: PROFILE,
      })),
    ])
    // The bills are read in the loan's profile too.
    for (const [, scope, row] of vi.mocked(apiGet).mock.calls) {
      expect(scope).toBe('active')
      expect(row).toEqual({ profileId: PROFILE })
    }
  })

  it('writes no transaction: a bound charge keeps its category and gets no loan role', async () => {
    await bindLoanPayment({ loan: LOAN, charge: charge(), others: [charge({ id: 40 })] })
    const touched = writes().filter((w) => w.path.startsWith('/api/transactions'))
    expect(touched).toEqual([])
    for (const write of writes()) {
      const body = write.body as Record<string, unknown>
      expect(body).not.toHaveProperty('loan_role')
      expect(body).not.toHaveProperty('person_id')
    }
  })

  it("links the charges to the loan's own payment bill when it has one", async () => {
    bills = [{ id: 55, profile_id: PROFILE, name: 'Car loan', amount: 640, loan_id: 3 }]
    await bindLoanPayment({ loan: LOAN, charge: charge() })
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/api/bills/55/mark-paid',
        body: { transactionId: 41 },
        profileId: PROFILE,
      },
    ])
  })

  it('converts the bill the charge already pays, rather than adding a second one', async () => {
    bills = [
      {
        id: 61,
        profile_id: PROFILE,
        name: 'Northwind Bank',
        amount: 600,
        due_date: '2026-03-06',
        payee_pattern: null,
      },
    ]
    links = [{ bill_id: 61, transaction_id: 41 }]
    refusals = { 41: new ApiError(409, 'This charge pays a bill already.') }
    const result = await bindLoanPayment({ loan: LOAN, charge: charge() })

    expect(result).toEqual({ billId: 61, linked: 0, leftOut: 0, toCheck: 0, early: 0 })
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: '/api/bills/61',
      profileId: PROFILE,
      body: {
        loan_id: 3,
        type: 'bill',
        amount: 640,
        day_of_month: 10,
        due_date: '2026-03-10',
        account_id: 12,
        payee_pattern: 'northwind bank',
      },
    })
    expect(writes().some((w) => w.path === '/api/bills')).toBe(false)
  })

  it('keeps the payee words a converted bill learned', async () => {
    bills = [{ id: 61, profile_id: PROFILE, name: 'Loan', amount: 600, payee_pattern: 'northwind' }]
    links = [{ bill_id: 61, transaction_id: 41 }]
    await bindLoanPayment({ loan: LOAN, charge: charge() })
    expect(writes()[0]?.body).not.toHaveProperty('payee_pattern')
  })

  it('leaves out a charge Mark paid refuses with a 409 or a 404, and fails on anything else', async () => {
    refusals = {
      39: new ApiError(409, 'That date is paid already.'),
      40: new ApiError(404, 'That charge is not here.'),
    }
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 39, date: '2026-10-10' }), charge({ id: 40, date: '2026-11-10' })],
    })
    expect(result.linked).toBe(1)

    refusals = { 41: new ApiError(500, 'Something went wrong.') }
    await expect(bindLoanPayment({ loan: LOAN, charge: charge() })).rejects.toThrow(
      'Something went wrong.'
    )
  })

  it('counts a charge the runtime put on the bill by itself before Mark paid came', async () => {
    refusals = {
      40: new ApiError(409, 'Bill already paid for current period'),
      41: new ApiError(409, 'Bill already paid for current period'),
    }
    payments = { 90: [{ id: 7, occurrence: '2026-12-10', kind: 'matched', transaction_id: 41 }] }
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 40, date: '2026-11-10' })],
    })
    expect(result).toEqual({
      billId: 90,
      linked: 1,
      leftOut: 1,
      toCheck: 0,
      early: 0,
      done: [41],
      left: [40],
    })
  })

  it("never binds a charge of another profile, nor to another profile's loan", async () => {
    await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 50, profile_id: 8, date: '2026-11-10' })],
    })
    expect(writes().map((w) => (w.body as { transactionId?: number }).transactionId)).not.toContain(
      50
    )

    // The charge picked is this profile's, the loan another's: nothing is read or written, even
    // with a charge of the loan's profile among the others.
    vi.mocked(apiGet).mockClear()
    vi.mocked(apiPost).mockClear()
    await expect(
      bindLoanPayment({
        loan: { ...LOAN, profile_id: 8 },
        charge: charge(),
        others: [charge({ id: 50, profile_id: 8, date: '2026-11-10' })],
      })
    ).rejects.toThrow('The loan is of another profile.')
    expect(writes()).toEqual([])
    expect(vi.mocked(apiGet)).not.toHaveBeenCalled()
  })
})

describe('converting a bill from its editor', () => {
  it("names the loan and makes it a bill, in the bill's own profile", async () => {
    await convertBill({ id: 61, profile_id: PROFILE, name: 'Northwind', amount: 640 }, LOAN)
    expect(writes()).toEqual([
      {
        method: 'PUT',
        path: '/api/bills/61',
        body: { loan_id: 3, type: 'bill' },
        profileId: PROFILE,
      },
    ])
  })

  it("refuses another profile's loan", async () => {
    await expect(
      convertBill({ id: 61, profile_id: 8, name: 'Northwind', amount: 640 }, LOAN)
    ).rejects.toThrow()
    expect(writes()).toEqual([])
  })
})

describe('what a selection binds', () => {
  const tx = (fields: Record<string, unknown> = {}) => ({
    id: 41,
    type: 'expense',
    date: '2026-12-10',
    amount: 640,
    profile_id: PROFILE,
    description: 'NORTHWIND BANK LOAN 0091',
    ...fields,
  })

  it('is every selected expense of one profile, the latest the one picked', () => {
    const picked = bulkCharges([
      tx({ id: 39, date: '2026-10-10' }),
      tx(),
      tx({ id: 40, date: '2026-11-10' }),
    ])
    expect(picked?.charge.id).toBe(41)
    expect(picked?.others.map((c) => c.id)).toEqual([40, 39])
  })

  it('is nothing for a selection with an income or two profiles', () => {
    expect(bulkCharges([tx(), tx({ id: 42, type: 'income' })])).toBeNull()
    expect(bulkCharges([tx(), tx({ id: 42, profile_id: 8 })])).toBeNull()
    expect(bulkCharges([])).toBeNull()
  })

  it("prefills a new loan with the payee and the earliest charge's date", () => {
    const source = chargesSource(charge(), [charge({ id: 39, date: '2026-10-09' })])
    expect(source).toMatchObject({
      payee: 'NORTHWIND BANK LOAN 0091',
      amount: 640,
      firstDate: '2026-10-09',
      profileId: PROFILE,
    })
    expect(chargesSource(charge(), [], 'Northwind Bank').payee).toBe('Northwind Bank')
  })
})

describe('a selection with an extra payment in it', () => {
  const markPaidOrder = () =>
    writes()
      .filter((w) => w.path.endsWith('/mark-paid'))
      .map((w) => (w.body as { transactionId: number }).transactionId)

  it('makes the bill of the amount and day most charges show, not the latest one', async () => {
    await bindLoanPayment({
      loan: LOAN,
      // A 5,000 extra on 20 March is the latest charge.
      charge: charge({ id: 44, date: '2027-03-20', amount: 5000 }),
      others: [
        charge({ id: 41, date: '2026-12-10' }),
        charge({ id: 42, date: '2027-01-10' }),
        charge({ id: 43, date: '2027-02-10' }),
      ],
    })
    expect(writes()[0]).toMatchObject({
      method: 'POST',
      path: '/api/bills',
      body: { amount: 640, day_of_month: 10, dueDate: '2026-12-10' },
    })
  })

  it("links each month's charge nearest the bill's amount first, so an extra doesn't take its slot", async () => {
    await bindLoanPayment({
      loan: LOAN,
      charge: charge({ id: 44, date: '2027-03-10' }),
      others: [
        charge({ id: 41, date: '2027-01-10' }),
        charge({ id: 42, date: '2027-02-10' }),
        // The extra on 3 March falls near 10 March too.
        charge({ id: 43, date: '2027-03-03', amount: 5000 }),
      ],
    })
    expect(markPaidOrder()).toEqual([41, 42, 44, 43])
  })
})

describe('charges a bill holds already', () => {
  const NORTHWIND = {
    id: 61,
    profile_id: PROFILE,
    name: 'Northwind Bank',
    amount: 640,
    due_date: '2026-01-10',
    day_of_month: 10,
    frequency: 'monthly',
    payee_pattern: null,
    loan_id: null,
  }
  /** January to November on the Northwind bill; December's 680 waits in Payments to check. */
  const year = [...Array(12).keys()].map((m) =>
    charge({
      id: 100 + m,
      date: `2026-${String(m + 1).padStart(2, '0')}-10`,
      amount: m === 11 ? 680 : 640,
    })
  )

  it('converts the bill most of them pay, even when the one picked pays none', async () => {
    bills = [NORTHWIND]
    links = year.slice(0, 11).map((c) => ({ bill_id: 61, transaction_id: c.id }))
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: year[11]!,
      others: year.slice(0, 11),
    })

    expect(result.billId).toBe(61)
    expect(writes().filter((w) => w.path === '/api/bills')).toEqual([])
    expect(writes()[0]).toMatchObject({
      method: 'PUT',
      path: '/api/bills/61',
      body: { loan_id: 3, amount: 640 },
    })
    // Only December is linked: the others pay the bill already.
    expect(
      writes()
        .filter((w) => w.path.endsWith('/mark-paid'))
        .map((w) => [w.path, (w.body as { transactionId: number }).transactionId])
    ).toEqual([['/api/bills/61/mark-paid', 111]])
  })

  it('converts the one bill whose payee words find the charge, rather than adding a second', async () => {
    bills = [{ ...NORTHWIND, payee_pattern: 'northwind bank loan' }]
    const result = await bindLoanPayment({ loan: LOAN, charge: year[11]! })
    expect(result.billId).toBe(61)
    expect(writes().map((w) => `${w.method} ${w.path}`)).toEqual([
      'PUT /api/bills/61',
      'POST /api/bills/61/mark-paid',
    ])
  })

  it('stops, writing nothing, when the bills read misses a bill the charges pay', async () => {
    // The links name bill 61, the list has none: a read that failed, not "no bills".
    bills = []
    links = [{ bill_id: 61, transaction_id: 100 }]
    await expect(
      bindLoanPayment({ loan: LOAN, charge: year[11]!, others: [year[0]!] })
    ).rejects.toThrow("Your bills didn't load in full. Try again.")
    expect(writes()).toEqual([])
  })

  it('stops and names the bills when the charges are on two of them', async () => {
    bills = [NORTHWIND, { ...NORTHWIND, id: 62, name: 'Car' }]
    links = [
      { bill_id: 61, transaction_id: 100 },
      { bill_id: 62, transaction_id: 101 },
    ]
    await expect(
      bindLoanPayment({ loan: LOAN, charge: year[11]!, others: [year[0]!, year[1]!] })
    ).rejects.toThrow(
      'These payments are on 2 bills: Northwind Bank and Car. Pick the payments of one of them and try again.'
    )
    expect(writes()).toEqual([])
  })
})

describe('a bill that pays a loan already', () => {
  const CAR_BILL = {
    id: 70,
    profile_id: PROFILE,
    name: 'Car loan',
    amount: 640,
    due_date: '2026-01-10',
    day_of_month: 10,
    frequency: 'monthly',
    payee_pattern: 'northwind bank loan',
    loan_id: 3,
    is_active: 1,
  }
  const HOME = { id: 4, name: 'Home loan', profile_id: PROFILE }

  beforeEach(() => {
    const base = vi.mocked(apiGet).getMockImplementation()!
    vi.mocked(apiGet).mockImplementation(async (path: string, ...rest) => {
      if (path === '/api/loans') return [LOAN, HOME]
      return base(path, ...rest)
    })
  })

  it("is never turned into another loan's: the binding stops and says whose it is", async () => {
    bills = [CAR_BILL]
    links = [{ bill_id: 70, transaction_id: 41 }]
    await expect(bindLoanPayment({ loan: HOME, charge: charge() })).rejects.toThrow(
      'These payments pay the bill for "Car loan". Pick that loan, or open the bill and choose Not a loan payment first.'
    )
    expect(writes()).toEqual([])
  })

  it("only links to it when it is this loan's, and leaves its amount and day as they are", async () => {
    bills = [CAR_BILL]
    links = [{ bill_id: 70, transaction_id: 41 }]
    await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      // An older charge, at an older amount and day: binding it again rolls nothing back.
      others: [charge({ id: 30, date: '2026-02-06', amount: 600 })],
    })
    expect(writes().filter((w) => w.method === 'PUT')).toEqual([])
    expect(writes().map((w) => w.path)).toEqual(['/api/bills/70/mark-paid'])
  })

  it("is not taken over by a payee match: another loan's bill is passed over", async () => {
    // Car and Home are both paid to NORTHWIND BANK LOAN: the Home charge is new, on no bill.
    bills = [CAR_BILL]
    await bindLoanPayment({ loan: HOME, charge: charge({ id: 50 }) })
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/api/bills', body: { loan_id: 4 } })
    expect(writes().some((w) => w.path === '/api/bills/70')).toBe(false)
  })

  it("is the loan's when the loan has one: charges on another bill are left where they are", async () => {
    bills = [
      CAR_BILL,
      { ...CAR_BILL, id: 61, name: 'Northwind Bank', loan_id: null, payee_pattern: null },
    ]
    links = [{ bill_id: 61, transaction_id: 40 }]
    await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 40, date: '2026-11-10' })],
    })
    expect(writes().map((w) => `${w.method} ${w.path} ${JSON.stringify(w.body)}`)).toEqual([
      'POST /api/bills/70/mark-paid {"transactionId":41}',
    ])
  })
})

describe('the bill editor', () => {
  it('refuses to convert a bill that names another loan', async () => {
    await expect(
      convertBill({ id: 70, profile_id: PROFILE, name: 'Car loan', amount: 640, loan_id: 9 }, LOAN)
    ).rejects.toThrow()
    expect(writes()).toEqual([])
  })

  it('takes a bill off its loan, in its own profile', async () => {
    await unbindBill({ id: 70, profile_id: 2, name: 'Car loan', amount: 640, loan_id: 3 })
    expect(writes()).toEqual([
      { method: 'PUT', path: '/api/bills/70', body: { loan_id: null }, profileId: 2 },
    ])
  })
})

describe('what a binding says it did', () => {
  const OWN = {
    id: 70,
    profile_id: PROFILE,
    name: 'Car loan',
    amount: 640,
    due_date: '2026-10-10',
    day_of_month: 10,
    frequency: 'monthly',
    loan_id: 3,
    is_active: 1,
  }
  const sentBodies = () =>
    writes()
      .filter((w) => w.path.endsWith('/mark-paid'))
      .map((w) => w.body)

  it("lets the bank's charge take the place of autopay's payment, or one made outside the app", async () => {
    bills = [OWN]
    payments = {
      70: [
        { id: 500, occurrence: '2026-12-10', kind: 'autopay', transaction_id: 900 },
        { id: 501, occurrence: '2026-11-10', kind: 'outside', transaction_id: null },
      ],
    }
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 40, date: '2026-11-10' })],
    })
    expect(sentBodies()).toEqual([
      { transactionId: 40, replaces: 501 },
      { transactionId: 41, replaces: 500 },
    ])
    expect(result).toMatchObject({ linked: 2, leftOut: 0, toCheck: 0, early: 0 })
  })

  it("leaves a date with the app's own expense to Payments to check, and counts it", async () => {
    bills = [OWN]
    payments = {
      70: [{ id: 502, occurrence: '2026-12-10', kind: 'recorded', transaction_id: 901 }],
    }
    const result = await bindLoanPayment({ loan: LOAN, charge: charge() })
    expect(sentBodies()).toEqual([])
    expect(result).toMatchObject({ linked: 0, leftOut: 0, toCheck: 1, early: 0 })
  })

  it('counts the charges Mark paid left out, and those on another bill', async () => {
    bills = [OWN, { ...OWN, id: 61, name: 'Northwind Bank', loan_id: null }]
    links = [{ bill_id: 61, transaction_id: 39 }]
    refusals = { 40: new ApiError(409, 'Bill already paid for current period') }
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge(),
      others: [charge({ id: 39, date: '2026-10-10' }), charge({ id: 40, date: '2026-11-10' })],
    })
    expect(result).toEqual({
      billId: 70,
      linked: 1,
      leftOut: 2,
      toCheck: 0,
      early: 0,
      done: [41],
      left: [40],
    })
  })
})

describe('a bill with payments converted into a loan payment', () => {
  // A mortgage due the 1st, paid by charges on the 3rd, filed under 1 Nov and 1 Dec.
  const MORTGAGE = {
    id: 80,
    profile_id: PROFILE,
    name: 'Northwind Mortgage',
    amount: 640,
    due_date: '2026-01-01',
    day_of_month: 1,
    frequency: 'monthly',
    payee_pattern: null,
    loan_id: null,
    is_active: 1,
  }

  it("keeps the bill's day, so its payments stay on its dates and a charge is linked under them", async () => {
    bills = [MORTGAGE]
    links = [
      { bill_id: 80, transaction_id: 40 },
      { bill_id: 80, transaction_id: 41 },
    ]
    payments = {
      80: [
        { id: 600, occurrence: '2026-11-01', kind: 'matched', transaction_id: 40 },
        { id: 601, occurrence: '2026-12-01', kind: 'matched', transaction_id: 41 },
        // Autopay recorded January on the 1st, before the bank's charge on 3 January came.
        { id: 602, occurrence: '2027-01-01', kind: 'autopay', transaction_id: null },
      ],
    }
    await bindLoanPayment({
      loan: LOAN,
      charge: charge({ id: 42, date: '2027-01-03' }),
      others: [charge({ id: 40, date: '2026-11-03' }), charge({ id: 41, date: '2026-12-03' })],
    })

    const put = writes().find((w) => w.method === 'PUT')!
    expect(put.path).toBe('/api/bills/80')
    expect(put.body).not.toHaveProperty('due_date')
    expect(put.body).not.toHaveProperty('day_of_month')
    // The 3 January charge takes the place of autopay's 1 January payment: one payment that month.
    expect(
      writes()
        .filter((w) => w.path.endsWith('/mark-paid'))
        .map((w) => w.body)
    ).toEqual([{ transactionId: 42, replaces: 602 }])
  })

  it('moves the day of a converted bill that has no payments yet to the one the bank takes', async () => {
    bills = [{ ...MORTGAGE, payee_pattern: 'northwind bank loan' }]
    await bindLoanPayment({ loan: LOAN, charge: charge({ id: 42, date: '2027-01-03' }) })
    expect(writes().find((w) => w.method === 'PUT')?.body).toMatchObject({
      day_of_month: 3,
      due_date: '2026-01-03',
    })
  })
})

describe('a charge for a date whose period has not begun', () => {
  it('is left out, and counted as early, so the toast can say why', async () => {
    bills = [
      {
        id: 70,
        profile_id: PROFILE,
        name: 'Car loan',
        amount: 640,
        due_date: '2026-10-10',
        day_of_month: 10,
        frequency: 'monthly',
        loan_id: 3,
        is_active: 1,
      },
    ]
    const early = new ApiError(409, 'In another language.')
    refusals = { 42: Object.assign(early, { code: CHARGE_TOO_EARLY }) }
    const result = await bindLoanPayment({
      loan: LOAN,
      charge: charge({ id: 42, date: '2027-01-02' }),
      others: [charge({ id: 41, date: '2026-12-10' })],
    })
    expect(result).toEqual({
      billId: 70,
      linked: 1,
      leftOut: 1,
      toCheck: 0,
      early: 1,
      done: [41],
    })
  })
})
