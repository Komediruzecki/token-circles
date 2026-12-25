/**
 * "This is a loan payment" and the dialog it opens (LoanPaymentPicker.tsx): "Which loan does it
 * pay?" with the payment profile's loans, then "Add a new loan"; with none, the Add loan form
 * prefilled with the payee and the earliest charge's date, and the note of what the bank takes,
 * principal, rate and term left empty (decision D5). Every read and the new loan go to the
 * payment's own profile. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiDelete, apiGet, apiPost, showToast } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { addToast, removeToastsByChannel, toasts } from '../../../core/toastStore'
import { BindRefusal } from '../loanPaymentBinding'
import { LoanPaymentButton, LoanPaymentPicker } from '../LoanPaymentPicker'
import type { BindResult, LoanPaymentSource, PickedLoan } from '../loanPaymentBinding'
import type { PaymentAnswer, PaymentQuestion } from '../loanPaymentLater'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  showToast: vi.fn(),
}))

const PROFILE = 7
let host: HTMLDivElement
let dispose: (() => void) | undefined
let loans: Record<string, unknown>[] = []

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((res) => setTimeout(res, 0))
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  loans = []
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/loans') return structuredClone(loans)
    throw new Error(`unexpected read ${path}`)
  })
  vi.mocked(apiPost).mockResolvedValue({ id: 31 })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiPost).mockReset()
  vi.mocked(apiDelete).mockReset()
  vi.mocked(showToast).mockReset()
})

function source(
  bind = vi.fn(async (): Promise<BindResult> => ({
    billId: 90,
    linked: 2,
    leftOut: 0,
    toCheck: 0,
    early: 0,
  }))
) {
  const picked: LoanPaymentSource = {
    payee: 'Northwind Bank',
    amount: 640,
    firstDate: '2026-10-09',
    profileId: PROFILE,
    bind,
  }
  return { picked, bind }
}

async function open(picked: LoanPaymentSource) {
  const closed = vi.fn()
  const bound = vi.fn()
  dispose = render(
    () => <LoanPaymentPicker source={picked} onClose={closed} onBound={bound} />,
    host
  )
  await settle()
  return { closed, bound }
}

function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

describe('with loans in the payment profile', () => {
  beforeEach(() => {
    loans = [
      { id: 3, name: 'Car loan', profile_id: PROFILE },
      { id: 4, name: 'Mortgage', profile_id: PROFILE },
      // A household list in local-first can carry another profile's loan: never offered.
      { id: 9, name: 'Their boat', profile_id: 8 },
    ]
  })

  it('asks which loan it pays, lists that profile\'s loans, then "Add a new loan"', async () => {
    const { picked } = source()
    await open(picked)
    expect(q('loan-payment-picker')?.textContent).toContain('Which loan does it pay?')
    expect(q('loan-payment-picker')?.textContent).toContain('Your bank takes 640.00 a month.')
    expect(all('loan-payment-choice').map((b) => b.textContent)).toEqual(['Car loan', 'Mortgage'])
    expect(q('loan-payment-new')?.textContent).toBe('Add a new loan')
    expect(vi.mocked(apiGet)).toHaveBeenCalledWith('/api/loans', 'active', { profileId: PROFILE })
  })

  it('binds the payment to the loan picked, in its profile, and says so', async () => {
    const { picked, bind } = source()
    const { closed, bound } = await open(picked)
    all('loan-payment-choice')[0]!.click()
    await settle()
    const loan: PickedLoan = { id: 3, name: 'Car loan', profile_id: PROFILE }
    expect(bind).toHaveBeenCalledWith(loan)
    expect(bound).toHaveBeenCalledWith(loan, {
      billId: 90,
      linked: 2,
      leftOut: 0,
      toCheck: 0,
      early: 0,
    })
    expect(vi.mocked(showToast)).toHaveBeenCalledWith(
      'Linked to "Car loan". Its payments show on the Loans page.',
      'success',
      { channel: 'loan-bound' }
    )
    expect(closed).toHaveBeenCalled()
  })

  describe('the toast once the loan has its bill', () => {
    const link = (id: number, due: string) => ({
      transaction_id: id,
      due_date: due,
      role: 'installment',
      amount: 404.14,
      charge: {
        date: due,
        amount: 404.14,
        text: 'BANKA',
        type: 'expense',
        account_id: null,
        category_id: null,
      },
    })
    let answer: (value: unknown) => void = () => {}
    beforeEach(() => {
      // The real toasts, so the second one can see whether the first is still there.
      vi.mocked(showToast).mockImplementation((message, kind, options) => {
        addToast(message, kind, options)
      })
      const base = vi.mocked(apiGet).getMockImplementation()!
      vi.mocked(apiGet).mockImplementation(async (path: string, ...rest) => {
        // Held back, as on a slow phone connection.
        if (path === '/api/loans/3/history') return new Promise((resolve) => (answer = resolve))
        return base(path, ...rest)
      })
    })
    afterEach(() => {
      removeToastsByChannel('loan-bound')
    })
    const history = {
      loan_id: 3,
      today: '2026-12-22',
      due: [],
      linked: [],
      found: [link(41, '2026-10-10'), link(42, '2026-11-10')],
      questions: [],
      not_found: [],
      counts: { due: 2, linked: 0, found: 2, asked: 0, not_found: 0 },
    }
    const said = 'Linked to "Car loan". Its payments show on the Loans page.'

    it('comes at once, then again with Review when the count arrives, and opens the review', async () => {
      const { picked } = source()
      await open(picked)
      all('loan-payment-choice')[0]!.click()
      await settle()
      // Before the history answers.
      expect(toasts().map((t) => [t.message, t.action?.label])).toEqual([[said, undefined]])
      expect(vi.mocked(apiGet)).toHaveBeenCalledWith('/api/loans/3/history', 'active', {
        profileId: PROFILE,
      })
      answer(history)
      await settle()
      expect(toasts().map((t) => [t.message, t.action?.label])).toEqual([
        [said, 'Review 2 payments'],
      ])
      toasts()[0]!.action!.onClick()
      expect(window.location.hash).toBe('#loans/3/schedule?review=1')
    })

    it('comes back with nothing once the person closed it', async () => {
      const { picked } = source()
      await open(picked)
      all('loan-payment-choice')[0]!.click()
      await settle()
      removeToastsByChannel('loan-bound')
      answer(history)
      await settle()
      expect(toasts().filter((t) => t.channel === 'loan-bound')).toEqual([])
    })
  })

  it('says how many it linked, and what it left out or left to Payments to check', async () => {
    const { picked } = source(
      vi.fn(async () => ({ billId: 90, linked: 2, leftOut: 1, toCheck: 1, early: 0 }))
    )
    await open(picked)
    all('loan-payment-choice')[0]!.click()
    await settle()
    expect(vi.mocked(showToast)).toHaveBeenCalledWith(
      'Linked 2 payments to "Car loan". 1 wasn\'t linked: it\'s on another bill, or its date is paid already. Bills asks about 1 under Payments to check.',
      'success',
      { channel: 'loan-bound' }
    )
  })

  it('says why a charge for a period that has not begun was left out', async () => {
    const { picked } = source(
      vi.fn(async () => ({ billId: 90, linked: 2, leftOut: 1, toCheck: 0, early: 1 }))
    )
    await open(picked)
    all('loan-payment-choice')[0]!.click()
    await settle()
    expect(vi.mocked(showToast)).toHaveBeenCalledWith(
      'Linked 2 payments to "Car loan". 1 pays the next period\'s bill: link it once that period starts.',
      'success',
      { channel: 'loan-bound' }
    )
  })

  it("doesn't say Linked when nothing was", async () => {
    const { picked } = source(
      vi.fn(async () => ({ billId: 90, linked: 0, leftOut: 0, toCheck: 2, early: 0 }))
    )
    await open(picked)
    all('loan-payment-choice')[0]!.click()
    await settle()
    expect(vi.mocked(showToast)).toHaveBeenCalledWith(
      'Nothing new was linked to "Car loan". Bills asks about 2 under Payments to check.',
      'warning',
      { channel: 'loan-bound' }
    )
  })

  it('says why when the binding fails, and stays open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { picked } = source(vi.fn(async () => Promise.reject(new ApiError(400, 'No.'))))
    const { closed } = await open(picked)
    all('loan-payment-choice')[1]!.click()
    await settle()
    expect(q('loan-payment-error')?.textContent).toBe('No.')
    expect(closed).not.toHaveBeenCalled()
  })

  it("marks a loan that has its payment bill already, with that bill's name", async () => {
    const base = vi.mocked(apiGet).getMockImplementation()!
    vi.mocked(apiGet).mockImplementation(async (path: string, ...rest) => {
      if (path === '/api/bills') {
        return [
          { id: 70, name: 'Northwind Bank', amount: 640, loan_id: 3, profile_id: PROFILE },
          { id: 71, name: 'Water', amount: 30, loan_id: null, profile_id: PROFILE },
        ]
      }
      return base(path, ...rest)
    })
    const { picked } = source()
    await open(picked)
    expect(all('loan-payment-choice-bill').map((b) => b.textContent)).toEqual([
      'Linked to Northwind Bank already',
    ])
    expect(all('loan-payment-choice')[0]!.textContent).toContain('Car loan')
    expect(vi.mocked(apiGet)).toHaveBeenCalledWith('/api/bills', 'active', { profileId: PROFILE })
  })

  it('says in its own words why a binding stopped before writing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { picked } = source(
      vi.fn(async () =>
        Promise.reject(new BindRefusal(() => "Your bills didn't load in full. Try again."))
      )
    )
    await open(picked)
    all('loan-payment-choice')[0]!.click()
    await settle()
    expect(q('loan-payment-error')?.textContent).toBe("Your bills didn't load in full. Try again.")
  })

  it('"Add a new loan" opens the Add loan form', async () => {
    const { picked } = source()
    await open(picked)
    q('loan-payment-new')!.click()
    await settle()
    expect(q('loans-modal')).not.toBeNull()
    expect(q('loans-form-bank-note')?.textContent).toBe('Your bank takes 640.00 a month.')
  })
})

describe('with no loan yet', () => {
  it('opens the Add loan form with the payee as its name, the first payment due left empty with the earliest payment found as a hint, and principal, rate and term empty', async () => {
    const { picked } = source()
    await open(picked)
    expect(q('loan-payment-picker')).toBeNull()
    const modal = q('loans-modal')!
    expect(modal.textContent).toContain('Add a loan')
    expect(q('loans-form-bank-note')?.textContent).toBe('Your bank takes 640.00 a month.')
    const name = modal.querySelector<HTMLInputElement>('input[placeholder^="e.g."]')!
    expect(name.value).toBe('Northwind Bank')
    // The earliest charge found is often a payment in the middle of the loan, not its first.
    const due = modal.querySelector<HTMLInputElement>('[data-test-id="loans-form-start-date"]')!
    expect(due.value).toBe('')
    expect(q('loans-form-start-date-hint')?.textContent).toBe(
      'The earliest payment found is 9 Oct 2026.'
    )
    // The field names the hint, as its description.
    const described = (due.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' | ')
    expect(described).toContain('The earliest payment found is 9 Oct 2026.')
    expect(modal.querySelector<HTMLInputElement>('input[placeholder="15000.00"]')!.value).toBe('')
    expect(modal.querySelector<HTMLInputElement>('input[placeholder="5.5"]')!.value).toBe('')
    expect(modal.querySelector<HTMLInputElement>('[data-test-id="loans-form-term"]')!.value).toBe(
      ''
    )
  })

  it('refuses a save without principal, rate, term and the first payment due', async () => {
    const { picked, bind } = source()
    await open(picked)
    q('loans-modal')!.querySelector<HTMLFormElement>('form')!.requestSubmit()
    await settle()
    expect(vi.mocked(apiPost)).not.toHaveBeenCalled()
    expect(bind).not.toHaveBeenCalled()
  })

  it("adds the loan to the payment's profile, then binds the payment to it", async () => {
    const { picked, bind } = source()
    const { closed } = await open(picked)
    const modal = q('loans-modal')!
    type(modal.querySelector<HTMLInputElement>('input[placeholder="15000.00"]')!, '30000')
    type(modal.querySelector<HTMLInputElement>('input[placeholder="5.5"]')!, '5.1')
    type(modal.querySelector<HTMLInputElement>('[data-test-id="loans-form-term"]')!, '60')
    type(
      modal.querySelector<HTMLInputElement>('[data-test-id="loans-form-start-date"]')!,
      '2024-10-09'
    )
    modal.querySelector<HTMLFormElement>('form')!.requestSubmit()
    await settle()

    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans',
      expect.objectContaining({
        name: 'Northwind Bank',
        principal: 30000,
        interest_rate: 5.1,
        term_months: 60,
        start_date: '2024-10-09',
      }),
      { profileId: PROFILE }
    )
    // It is this loan's monthly payment by the person's word: nothing is asked about it.
    expect(bind).toHaveBeenCalledWith(
      { id: 31, name: 'Northwind Bank', profile_id: PROFILE },
      { role: 'installment' }
    )
    expect(closed).toHaveBeenCalled()
  })
})

describe('the button', () => {
  it('says "This is a loan payment" and opens the picker; shows nothing without a payment', async () => {
    const { picked } = source()
    dispose = render(() => <LoanPaymentButton source={() => picked} testId="lp" />, host)
    expect(q('lp')?.textContent).toBe('This is a loan payment')
    q('lp')!.click()
    await settle()
    expect(q('loans-modal')).not.toBeNull()
    dispose()

    dispose = render(() => <LoanPaymentButton source={() => null} testId="lp" />, host)
    expect(q('lp')).toBeNull()
  })
})

describe('one payment', () => {
  const CAR: PickedLoan = { id: 3, name: 'Car loan', profile_id: PROFILE }
  const NOTHING = { billId: null, linked: 0, leftOut: 0, toCheck: 0, early: 0 }
  const LINKED: BindResult = {
    ...NOTHING,
    linked: 1,
    runId: 'run-9',
    show: { run: 'run-9' },
    as: { role: 'fee', due_date: '2026-06-17' },
  }
  const ASK: PaymentQuestion = {
    ask: {
      before: false,
      dues: [
        { due_date: '2026-06-10', paid: { on: '2026-06-11', by: 'loan' } },
        { due_date: '2026-07-10', paid: null },
      ],
    },
  }

  beforeEach(() => {
    loans = [
      { id: 3, name: 'Car loan', profile_id: PROFILE },
      { id: 4, name: 'Mortgage', profile_id: PROFILE },
    ]
  })

  type Bind = (loan: PickedLoan, answer?: PaymentAnswer) => Promise<BindResult | PaymentQuestion>

  /** The dialog for one payment of 15.00, whose bind answers `replies` one after the other. */
  async function one(...replies: (BindResult | PaymentQuestion | Error)[]) {
    const bind = vi.fn<Bind>(async () => {
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      return reply!
    })
    const picked: LoanPaymentSource = {
      payee: 'Sample statement fee',
      amount: 15,
      firstDate: '2026-06-17',
      on: '2026-06-17',
      profileId: PROFILE,
      bind,
    }
    return { bind, ...(await open(picked)) }
  }
  const pickCar = async () => {
    all('loan-payment-choice')[0]!.click()
    await settle()
  }
  const title = () => q('loan-payment-picker')!.querySelector('h3')!
  const answers = () => all('loan-payment-answer')
  const press = async (label: string) => {
    answers()
      .find((b) => b.textContent.startsWith(label))!
      .click()
    await settle()
  }
  const toast = (n = -1) => vi.mocked(showToast).mock.calls.at(n)!

  it('is named by its day and amount, not as what the bank takes a month', async () => {
    await one()
    expect(q('loan-payment-facts')?.textContent).toBe('15.00 on 17 Jun 2026')
    expect(q('loan-payment-picker')?.textContent).not.toContain('a month')
  })

  it('is asked about when it is no plain month: focus on the question, one press an answer', async () => {
    const { bind, closed } = await one(ASK)
    await pickCar()
    expect(bind).toHaveBeenCalledWith(CAR)
    expect(title().textContent).toBe('What was it?')
    expect(document.activeElement).toBe(title())
    expect(q('loan-payment-facts')?.textContent).toBe('Car loan · 15.00 on 17 Jun 2026')
    expect(
      answers().map((b) => [...b.querySelectorAll('span > span')].map((s) => s.textContent))
    ).toEqual([
      ['Payment for Jun 2026', 'Paid 11 Jun 2026'],
      ['Payment for Jul 2026', 'Due 10 Jul 2026'],
      ['Extra payment'],
      ['Fee'],
      ['Insurance'],
    ])
    expect(closed).not.toHaveBeenCalled()
    expect(vi.mocked(showToast)).not.toHaveBeenCalled()
  })

  it('offers interim interest for one from before the first due date', async () => {
    await one({ ask: { before: true, dues: [] } })
    await pickCar()
    expect(answers().map((b) => b.textContent)).toEqual([
      'Extra payment',
      'Fee',
      'Interim interest',
      'Insurance',
    ])
  })

  it('says a month paid another way is paid', async () => {
    await one({
      ask: {
        before: false,
        dues: [{ due_date: '2026-06-10', paid: { on: null, by: 'bill' } }],
      },
    })
    await pickCar()
    expect(answers()[0]!.textContent).toContain('Paid another way')
  })

  it('links it as answered, and the toast shows where and undoes it', async () => {
    const { bind, closed, bound } = await one(ASK, LINKED)
    await pickCar()
    await press('Fee')
    expect(bind).toHaveBeenLastCalledWith(CAR, { role: 'fee' })
    expect(bound).toHaveBeenCalledWith(CAR, LINKED)
    expect(closed).toHaveBeenCalled()
    expect(vi.mocked(showToast)).toHaveBeenCalledTimes(1)
    const [message, kind, options] = toast()
    expect([message, kind]).toEqual(['Linked to "Car loan" as a fee.', 'success'])
    expect([options?.also?.label, options?.action?.label]).toEqual(['Show', 'Undo'])

    vi.mocked(apiDelete).mockResolvedValue({ ok: true })
    options!.action!.onClick()
    await settle()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/loans/3/payments/runs/run-9', {
      profileId: PROFILE,
    })
    expect(toast().slice(0, 2)).toEqual(['Unlinked it.', 'success'])

    options!.also!.onClick()
    expect(window.location.hash).toContain('#loans/3/schedule?')
    expect(window.location.hash).toContain('show=run-9')
    window.location.hash = ''
  })

  it("says so when Undo didn't go through", async () => {
    await one(LINKED)
    await pickCar()
    vi.mocked(apiDelete).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    toast()[2]!.action!.onClick()
    await settle()
    expect(toast().slice(0, 2)).toEqual(["Couldn't undo that. Try again.", 'error'])
  })

  it('tells who opened it once Undo took it back, though the dialog is gone', async () => {
    loans = loans.slice(0, 1)
    const bind = vi.fn(async (): Promise<BindResult> => LINKED)
    const unbound = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <LoanPaymentPicker
          source={{ ...source(bind).picked, on: '2026-06-17' }}
          onClose={() => {}}
          onUnbound={unbound}
        />
      ),
      host
    )
    await settle()
    await pickCar()
    dispose()
    dispose = undefined
    vi.mocked(apiDelete).mockResolvedValue({ ok: true })
    toast()[2]!.action!.onClick()
    expect(unbound).not.toHaveBeenCalled()
    await settle()
    expect(unbound).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['extra', 'as an extra payment'],
    ['insurance', 'as insurance'],
    ['interim', 'as interim interest'],
  ] as const)('says what it was linked as: %s', async (role, words) => {
    await one({ ...LINKED, as: { role, due_date: '2026-06-17' } })
    await pickCar()
    expect(toast()[0]).toBe(`Linked to "Car loan" ${words}.`)
  })

  it('goes to the loan asked about, one press at a time, and only that one says Linking', async () => {
    const MORTGAGE: PickedLoan = { id: 4, name: 'Mortgage', profile_id: PROFILE }
    const { bind } = await one(ASK)
    all('loan-payment-choice')[1]!.click()
    await settle()
    expect(bind).toHaveBeenLastCalledWith(MORTGAGE)
    bind.mockImplementation(() => new Promise(() => {}))
    const [first, second, , fee] = answers()
    fee!.click()
    second!.click()
    await settle()
    expect(bind.mock.calls.slice(1)).toEqual([[MORTGAGE, { role: 'fee' }]])
    expect(answers().map((b) => b.textContent.includes('Linking…'))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ])
    expect([first, second].every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
  })

  it('sends the month picked with its due date', async () => {
    const { bind } = await one(ASK, {
      ...LINKED,
      as: { role: 'installment', due_date: '2026-07-10' },
    })
    await pickCar()
    await press('Payment for Jul 2026')
    expect(bind).toHaveBeenLastCalledWith(CAR, { role: 'installment', due_date: '2026-07-10' })
    expect(toast()[0]).toBe('Linked to "Car loan" for Jul 2026.')
  })

  it('keeps the question and says why when the answer was refused, and takes another', async () => {
    const { closed } = await one(ASK, new ApiError(409, 'That transaction already pays a bill.'), {
      ...LINKED,
      as: { role: 'extra', due_date: '2026-06-17' },
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await pickCar()
    await press('Fee')
    expect(q('loan-payment-error')?.textContent).toBe('That transaction already pays a bill.')
    expect(title().textContent).toBe('What was it?')
    expect(closed).not.toHaveBeenCalled()
    await press('Extra payment')
    expect(toast()[0]).toBe('Linked to "Car loan" as an extra payment.')
  })

  it('leaves the reason behind when another loan is picked instead', async () => {
    await one(ASK, new ApiError(409, 'That transaction already pays a bill.'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await pickCar()
    await press('Fee')
    expect(q('loan-payment-error')).not.toBeNull()
    q('loan-payment-other')!.click()
    await settle()
    expect(q('loan-payment-error')).toBeNull()
  })

  it('goes back to the loans for another one, with focus on that title', async () => {
    const { bind } = await one(ASK, ASK)
    await pickCar()
    q('loan-payment-other')!.click()
    await settle()
    expect(title().textContent).toBe('Which loan does it pay?')
    expect(document.activeElement).toBe(title())
    all('loan-payment-choice')[1]!.click()
    await settle()
    expect(bind).toHaveBeenLastCalledWith({ id: 4, name: 'Mortgage', profile_id: PROFILE })
    expect(q('loan-payment-facts')?.textContent).toContain('Mortgage')
  })

  it('says the loan has it already, and opens it', async () => {
    await one({ ...NOTHING, already: true, show: { charge: 41 } })
    await pickCar()
    const [message, kind, options] = toast()
    expect([message, kind]).toEqual(['"Car loan" has this payment already.', 'success'])
    expect([options?.also, options?.action?.label]).toEqual([undefined, 'Show'])
    options!.action!.onClick()
    expect(window.location.hash).toContain('show=41')
    window.location.hash = ''
  })

  it('opens where it stands from a bill too', async () => {
    await one({ ...NOTHING, billId: 90, linked: 1, show: { charge: 41 } })
    await pickCar()
    const [message, , options] = toast()
    expect(message).toBe('Linked to "Car loan". Its payments show on the Loans page.')
    expect([options?.also, options?.action?.label]).toEqual([undefined, 'Show'])
  })
})

describe('several payments older than the linked months', () => {
  it('says how many went to the loan, and what to do with the rest', async () => {
    loans = [{ id: 3, name: 'Car loan', profile_id: PROFILE }]
    const result = { billId: null, linked: 2, leftOut: 0, toCheck: 0, early: 0 }
    const said = async (more: Partial<BindResult>) => {
      const bind = vi.fn(async (): Promise<BindResult> => ({ ...result, ...more }))
      await open(source(bind).picked)
      all('loan-payment-choice')[0]!.click()
      await settle()
      dispose?.()
      dispose = undefined
      const [message, kind, options] = vi.mocked(showToast).mock.calls.at(-1)!
      return [message, kind, options?.also?.label, options?.action?.label]
    }
    const run = { runId: 'run-9', show: { run: 'run-9' } }
    expect(await said({ ...run, unclear: 0 })).toEqual([
      'Linked 2 payments to "Car loan".',
      'success',
      'Show',
      'Undo',
    ])
    expect(await said({ ...run, unclear: 1 })).toEqual([
      'Linked 2 payments to "Car loan". 1 wasn\'t linked: open it to say what it was.',
      'success',
      'Show',
      'Undo',
    ])
    // Undo takes them back together, and says so.
    vi.mocked(apiDelete).mockResolvedValue({ ok: true })
    vi.mocked(showToast).mock.calls.at(-1)![2]!.action!.onClick()
    await settle()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/loans/3/payments/runs/run-9', {
      profileId: PROFILE,
    })
    expect(vi.mocked(showToast).mock.calls.at(-1)!.slice(0, 2)).toEqual([
      'Unlinked 2 payments.',
      'success',
    ])
    // One of several names no month, and the others still count.
    expect((await said({ ...run, linked: 1, unclear: 2 }))[0]).toBe(
      'Linked 1 payment to "Car loan". 2 weren\'t linked: open each one to say what it was.'
    )
    expect((await said({ billId: 9, unclear: 1, leftOut: 1, early: 1, toCheck: 1 }))[0]).toBe(
      'Linked 2 payments to "Car loan". 1 wasn\'t linked: open it to say what it was. ' +
        "1 pays the next period's bill: link it once that period starts. " +
        'Bills asks about 1 under Payments to check.'
    )
    expect((await said({ ...run, linked: 1, taken: 1, unclear: 0 }))[0]).toBe(
      'Linked 1 payment to "Car loan". 1 is on another bill or loan already.'
    )
    expect(await said({ linked: 0, taken: 2, unclear: 1 })).toEqual([
      'Nothing new was linked to "Car loan". ' +
        "1 wasn't linked: open it to say what it was. 2 are on another bill or loan already.",
      'warning',
      undefined,
      undefined,
    ])
    expect(await said({ linked: 0, unclear: 3 })).toEqual([
      'Nothing new was linked to "Car loan". 3 weren\'t linked: open each one to say what it was.',
      'warning',
      undefined,
      undefined,
    ])
  })
})
