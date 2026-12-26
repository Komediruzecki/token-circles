/**
 * The dialog that adds an extra payment or changes one, run against the real local-first router on
 * fake-indexeddb.
 *
 * A refused save was a toast, the runtime's first sentence or "Couldn't save the extra payment.
 * Try again.", with nothing in the form marked, and an amount with a third decimal was rounded
 * without a word. Now the form checks its values with the rules both runtimes run
 * (shared/loanSchema.ts), marks the field in its own words, and marks a field the runtime refuses
 * the same way. A change checks only what it changes, so an extra payment that goes with a payment
 * a since-shortened term has passed can still have its amount changed.
 *
 * It asks for a day and sends the payment that day goes with. The day goes along only where it counts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOAN_MESSAGES as M } from '../../../../../shared/loanSchema'
import { asked, choicesOf, give, saidOf, type, valueOf } from '../../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateAllEntities } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'

const CAR = 1
const VAN = 2
/** Follows its bank's plan. */
const FLAT = 3
/** From before a first payment's date was asked for. */
const OLD = 4

type Row = Record<string, any>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../../Loans'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  const loan = (id: number, values: Row) =>
    db.add('loans', {
      id,
      profile_id: 1,
      principal: 15000,
      interest_rate: 4.5,
      start_date: '2026-01-15',
      created_at: `2026-01-0${id}T00:00:00.000Z`,
      rate_periods: [],
      ...values,
    } as never)
  await loan(CAR, {
    name: 'Car',
    term_months: 60,
    prepayments: [{ id: 1, month: 6, amount: 500, note: 'Bonus' }],
  })
  // Saved with payment 36 of 36; the term was shortened to 24 since.
  await loan(VAN, {
    name: 'Van',
    term_months: 24,
    prepayments: [{ id: 1, month: 36, amount: 700, note: 'Old' }],
  })
  await loan(FLAT, {
    name: 'Flat',
    term_months: 120,
    repayment_type: 'annuity',
    prepayments: [
      { id: 1, month: 2, amount: 900, note: '', paid_on: '2026-03-01' },
      { id: 2, month: 4, amount: 300, note: '' },
    ],
  })
  await loan(OLD, {
    name: 'Old',
    term_months: 12,
    start_date: '',
    prepayments: [{ id: 1, month: 15, amount: 50, note: '' }],
  })
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2025-12-15T12:00:00Z'))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('loans')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
/** The open dialog. */
const form = () => byTestId('loans-extra-form')

async function openLoan(id: number): Promise<void> {
  history.replaceState(null, '', `#loans/${id}/extras`)
  const { default: Loans } = await import('../../Loans')
  dispose = render(() => <Loans />, host)
  await vi.waitFor(() => {
    expect(byTestId('loans-extra-add')).not.toBeNull()
  })
}

async function openAdd(id: number): Promise<void> {
  await openLoan(id)
  byTestId('loans-extra-add')!.click()
  expect(form()).not.toBeNull()
}

async function openChange(id: number, name: string): Promise<void> {
  await openLoan(id)
  host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!.click()
  expect(form()).not.toBeNull()
}

/** The control under the words that ask for it, in the open dialog. */
const field = (text: string) => asked(form()!, text)
const typeInto = (text: string, value: string) => {
  type(field(text), value)
  // A day is read when the field is left.
  field(text).dispatchEvent(new FocusEvent('blur'))
}
const hint = () => byTestId('loans-extra-paid-on-hint')?.textContent

function submit(): void {
  form()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function extras(id: number): Promise<Row[]> {
  const loan = (await (await getDB()).get('loans', id)) as Row
  return (loan.prepayments as Row[]).map(({ id: _, ...rest }) => rest)
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('adding an extra payment', () => {
  it('marks a missing amount in its own words, focuses it, and sends nothing', async () => {
    await openAdd(CAR)

    submit()
    await settle()

    const amount = field('Amount')
    expect(amount.getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(amount)).toBe(M.extraAmount)
    expect(document.activeElement).toBe(amount)
    expect(await extras(CAR)).toEqual([{ month: 6, amount: 500, note: 'Bonus' }])
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount it cannot read, and one with a third decimal', async () => {
    await openAdd(CAR)
    type(field('Amount'), 'lots')

    submit()
    await settle()
    expect(saidOf(field('Amount'))).toBe(M.extraAmountNumber)

    // Marked, it is checked again as it changes.
    type(field('Amount'), '1000,555')
    expect(saidOf(field('Amount'))).toBe(M.extraAmountCents)
    type(field('Amount'), '0')
    expect(saidOf(field('Amount'))).toBe(M.amountPositive)
    expect(await extras(CAR)).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('adds it, says so, and closes, with the focus back on its button', async () => {
    await openAdd(CAR)
    // It opens on the next payment's due date.
    expect(valueOf(field('Paid on'))).toBe('2026-01-15')
    typeInto('Paid on', '2026-03-20')
    expect(hint()).toBe('Goes with payment 3, due 15 Mar 2026.')
    typeInto('Amount', '1000,50')
    byTestId('line-add-note')!.click()
    type(field('Note'), '  Gift  ')

    submit()

    // The payment alone: on this loan the day changes nothing.
    await vi.waitFor(async () => {
      expect(await extras(CAR)).toEqual([
        { month: 6, amount: 500, note: 'Bonus' },
        { month: 3, amount: 1000.5, note: 'Gift' },
      ])
    })
    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Added €1,000.50 with payment 3 to "Car".'])
    })
    expect(form()).toBeNull()
    expect(document.activeElement).toBe(byTestId('loans-extra-add'))
    expect(failureToasts()).toEqual([])

    byTestId('loans-extra-add')!.click()
    expect(valueOf(field('Amount'))).toBe('')
    expect(valueOf(field('Paid on'))).toBe('2026-01-15')
    expect(byTestId('loans-extra-note')).toBeNull()
  })

  it.each([
    ['none', ''],
    ['one it cannot read', 'soon'],
  ])('asks for the day when there is %s', async (_, typed) => {
    await openAdd(CAR)
    type(field('Amount'), '100')
    typeInto('Paid on', typed)

    submit()
    await settle()

    const day = field('Paid on')
    expect(saidOf(day)).toBe('Choose the day it is paid.')
    expect(document.activeElement).toBe(day)
    expect(await extras(CAR)).toHaveLength(1)
  })

  it('names the days it can be, from the first payment to the last one as the loan stands', async () => {
    await openAdd(CAR)
    type(field('Amount'), '100')
    typeInto('Paid on', '2026-01-14')
    expect(hint()).toBeUndefined()
    submit()
    await settle()
    // Payment 6 took 500 more, so the loan ends two months before its term's last, 15 Dec 2030.
    const range = "Choose a day from 15 Jan 2026 to 15 Oct 2030, the loan's first and last payment."
    expect(saidOf(field('Paid on'))).toBe(range)
    typeInto('Paid on', '2030-11-15')
    expect(saidOf(field('Paid on'))).toBe(range)
    expect(hint()).toBeUndefined()
    typeInto('Paid on', '2030-10-15')
    expect(saidOf(field('Paid on'))).toBe('Goes with payment 58, due 15 Oct 2030.')
  })

  it("offers today and the loan's next due dates to press", async () => {
    await openAdd(CAR)
    const day = field('Paid on')
    if (day.getAttribute('aria-expanded') !== 'true') day.click()
    const offered = [...byTestId('loans-extra-paid-on-calendar')!.querySelectorAll('button')]
      .filter((button) => button.dataset.value === undefined && !button.hasAttribute('aria-label'))
      .map((button) => button.textContent)
    expect(offered).toEqual(['Today', '15 Jan', '15 Feb', '15 Mar'])
  })

  it('offers none past its last payment', async () => {
    vi.setSystemTime(new Date('2027-11-20T12:00:00Z'))
    await openAdd(VAN)
    field('Paid on').click()
    const offered = [...byTestId('loans-extra-paid-on-calendar')!.querySelectorAll('button')]
      .filter((button) => button.dataset.value === undefined && !button.hasAttribute('aria-label'))
      .map((button) => button.textContent)
    expect(offered).toEqual(['Today', '15 Dec'])
  })

  it('marks the day when the runtime refuses its payment: another tab shortened the loan', async () => {
    await openAdd(CAR)
    typeInto('Paid on', '2029-12-15')
    expect(hint()).toBe('Goes with payment 48, due 15 Dec 2029.')
    type(field('Amount'), '100')
    // Another tab shortened the term: the page still counts with the payments it had.
    const db = await getDB()
    await db.put('loans', { ...(await db.get('loans', CAR)), term_months: 24 } as never)

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Paid on'))).toContain(M.extraMonth)
    })
    expect(field('Paid on').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field('Paid on'))
    expect(await extras(CAR)).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })
})

describe('a loan that follows its bank', () => {
  it('sends a day of its own, and says what it costs', async () => {
    await openAdd(FLAT)
    expect(hint()).toBe("Payment 1's due date: no day interest.")
    typeInto('Paid on', '2026-06-20')
    expect(hint()).toBe(
      'After payment 6 (15 Jun 2026): 5 days of interest on it go with the next installment.'
    )
    type(field('Amount'), '250')

    submit()

    await vi.waitFor(async () => {
      expect((await extras(FLAT)).at(-1)).toEqual({
        month: 6,
        amount: 250,
        note: '',
        paid_on: '2026-06-20',
      })
    })
    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Added €250.00 paid on 20 Jun 2026 to "Flat".'])
    })
  })

  it('sends a due date as its payment: the plan is the same', async () => {
    await openAdd(FLAT)
    typeInto('Paid on', '2026-06-15')
    type(field('Amount'), '250')
    submit()
    await vi.waitFor(async () => {
      expect((await extras(FLAT)).at(-1)).toEqual({ month: 6, amount: 250, note: '' })
    })
    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Added €250.00 with payment 6 to "Flat".'])
    })
  })

  it('keeps a saved day while the amount changes, and takes it off for a due date', async () => {
    await openChange(FLAT, 'Change the extra payment with payment 2')
    expect(valueOf(field('Paid on'))).toBe('2026-03-01')
    type(field('Amount'), '950')
    submit()
    await vi.waitFor(async () => {
      expect((await extras(FLAT))[0]).toMatchObject({
        month: 2,
        amount: 950,
        paid_on: '2026-03-01',
      })
    })
    await vi.waitFor(() => {
      expect(form()).toBeNull()
    })

    host
      .querySelector<HTMLButtonElement>(`[aria-label="Change the extra payment with payment 2"]`)!
      .click()
    typeInto('Paid on', '2026-04-15')
    submit()
    await vi.waitFor(async () => {
      const [first] = await extras(FLAT)
      expect(first).toMatchObject({ month: 4, amount: 950 })
      expect(first!.paid_on ?? null).toBeNull()
    })
  })

  it('gives one saved with its payment a day', async () => {
    await openChange(FLAT, 'Change the extra payment with payment 4')
    expect(valueOf(field('Paid on'))).toBe('2026-04-15')
    typeInto('Paid on', '2026-05-02')
    submit()
    await vi.waitFor(async () => {
      expect((await extras(FLAT))[1]).toMatchObject({
        month: 4,
        amount: 300,
        paid_on: '2026-05-02',
      })
    })
  })
})

it('asks for the payment by its number on a loan without dates', async () => {
  await openAdd(OLD)
  expect(form()!.querySelector('[data-test-id="loans-extra-paid-on"]')).toBeNull()
  expect(choicesOf(field('When')).map((choice) => choice.label)).toEqual(
    Array.from({ length: 12 }, (_, i) => `Payment ${String(i + 1)}`)
  )
  give(field('When'), '3')
  type(field('Amount'), '100')
  submit()
  await vi.waitFor(async () => {
    expect(await extras(OLD)).toEqual([
      { month: 15, amount: 50, note: '' },
      { month: 3, amount: 100, note: '' },
    ])
  })
})

describe('changing an extra payment', () => {
  it('saves a change, says so, and closes', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    type(field('Amount'), '650')

    submit()

    await vi.waitFor(async () => {
      expect(await extras(CAR)).toEqual([{ month: 6, amount: 650, note: 'Bonus' }])
    })
    await vi.waitFor(() => {
      expect(form()).toBeNull()
    })
    expect(successToasts()).toEqual(['Saved your changes to the extra payment with payment 6.'])
    expect(document.activeElement).toBe(byTestId('loans-extra-edit'))
    expect(failureToasts()).toEqual([])
  })

  it('changes the amount of one with a payment a shortened term has passed, and keeps it there', async () => {
    await openChange(VAN, 'Change the extra payment with payment 36')
    expect(valueOf(field('Paid on'))).toBe('2028-12-15')
    expect(hint()).toBe('Goes with payment 36, due 15 Dec 2028.')
    type(field('Amount'), '750')

    submit()

    await vi.waitFor(async () => {
      expect(await extras(VAN)).toEqual([{ month: 36, amount: 750, note: 'Old' }])
    })
    expect(failureToasts()).toEqual([])
  })

  it('has the payment of one without dates among its choices, past the last one too', async () => {
    await openChange(OLD, 'Change the extra payment with payment 15')
    expect(valueOf(field('When'))).toBe('15')
    expect(choicesOf(field('When')).at(-1)).toEqual({ value: '15', label: 'Payment 15' })
  })

  it('waits to be pressed on a phone: nothing in it has the focus', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    await openChange(CAR, 'Change the extra payment with payment 6')
    await settle()
    expect(document.activeElement).toBe(form())
  })

  it('marks a refused change under the field, sends nothing, and stays open', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    type(field('Amount'), '0')

    submit()
    await settle()

    const amount = field('Amount')
    expect(saidOf(amount)).toBe(M.amountPositive)
    expect(document.activeElement).toBe(amount)
    expect(await extras(CAR)).toEqual([{ month: 6, amount: 500, note: 'Bonus' }])
    expect(failureToasts()).toEqual([])
  })

  it('says in the notice that an extra payment another tab removed is not there', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    const db = await getDB()
    await db.put('loans', { ...(await db.get('loans', CAR)), prepayments: [] } as never)
    type(field('Amount'), '650')

    submit()

    await vi.waitFor(() => {
      expect(byTestId('loans-extra-notice')?.textContent).toBe('Extra payment not found')
    })
    expect(form()).not.toBeNull()
    expect(failureToasts()).toEqual([])
  })
})

describe('a change open while the list is read again', () => {
  /**
   * Another tab adds an extra payment, and the page reads the list again, as it does when it comes
   * back to the front after a minute away: every row comes back a new object.
   */
  async function addedElsewhere(extra: Row): Promise<void> {
    const db = await getDB()
    const car = (await db.get('loans', CAR)) as Row
    await db.put('loans', { ...car, prepayments: [...(car.prepayments as Row[]), extra] } as never)
    invalidateAllEntities()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="loans-extra-item"]')).toHaveLength(2)
    })
  }

  it('keeps the field being typed in, and what it holds', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    const amount = field('Amount') as HTMLInputElement
    type(amount, '65')

    await addedElsewhere({ id: 2, month: 3, amount: 300, note: '' })

    expect(field('Amount')).toBe(amount)
    expect(document.activeElement).toBe(amount)
    expect(amount.value).toBe('65')
  })

  it('goes back to the button that opened it, though the list was drawn again', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    await addedElsewhere({ id: 2, month: 3, amount: 300, note: '' })
    byTestId('loans-extra-cancel')!.click()
    expect(form()).toBeNull()
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Change the extra payment with payment 6'
      )
    })
  })

  it('closes when the payment it changes is gone', async () => {
    await openChange(CAR, 'Change the extra payment with payment 6')
    const db = await getDB()
    await db.put('loans', { ...(await db.get('loans', CAR)), prepayments: [] } as never)
    invalidateAllEntities()
    await vi.waitFor(() => {
      expect(form()).toBeNull()
    })
  })
})
