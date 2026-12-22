/**
 * "This is a loan payment" and the dialog it opens (LoanPaymentPicker.tsx): "Which loan does it
 * pay?" with the payment profile's loans, then "Add a new loan"; with none, the Add loan form
 * prefilled with the payee and the earliest charge's date, and the note of what the bank takes,
 * principal, rate and term left empty (decision D5). Every read and the new loan go to the
 * payment's own profile. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPost, showToast } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { addToast, removeToastsByChannel, toasts } from '../../../core/toastStore'
import { BindRefusal } from '../loanPaymentBinding'
import { LoanPaymentButton, LoanPaymentPicker } from '../LoanPaymentPicker'
import type { BindResult, LoanPaymentSource, PickedLoan } from '../loanPaymentBinding'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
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
        Promise.reject(new BindRefusal("Your bills didn't load in full. Try again."))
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
    expect(bind).toHaveBeenCalledWith({ id: 31, name: 'Northwind Bank', profile_id: PROFILE })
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
