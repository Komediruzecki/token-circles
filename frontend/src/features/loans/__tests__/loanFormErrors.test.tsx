/**
 * The Loans dialog, run against the real local-first router on fake-indexeddb.
 *
 * Every refused save said "The loan was not saved. Check your connection and try again." in a
 * toast, whatever was wrong, with nothing in the dialog marked. A rate period with no first payment
 * was dropped from the save without a word, and an empty rate was sent as 0 %.
 *
 * Now the dialog checks the values with the rules both runtimes run (shared/loanSchema.ts) and
 * marks the field in its own words, a rate period's under the field of its row, and a field the
 * runtime refuses is marked the same way. An edit checks only what it changes, so a loan saved
 * under older rules can still be edited.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loanForm } from '../../../../../shared/contract/scenarios/loans'
import {
  LOAN_MESSAGES as M,
  periodEndMessage,
  periodStartMessage,
} from '../../../../../shared/loanSchema'
import { asked, give, saidOf, type } from '../../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { pageAdds } from '../../../core/pageAddsRegistry'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { BLANK_LOAN, loanBody } from '../loanForm'

const CAR = 1
const OLD = 2
const LONG_NAME = 'Family loan for the flat, '.repeat(6).trim()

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
      name: 'Car',
      principal: 15000,
      interest_rate: 4.5,
      start_date: '2026-01-15',
      term_months: 60,
      created_at: `2026-01-0${id}T00:00:00.000Z`,
      rate_periods: [{ id: 1, rate: 6, start_month: 13, end_month: 24 }],
      prepayments: [],
      ...values,
    } as never)
  await loan(CAR, {})
  // Stored under no rules at all: a name over 100 characters, a third decimal, a time after the
  // date, and a rate period from payment 0 at 300 %.
  await loan(OLD, {
    name: LONG_NAME,
    principal: 15000.555,
    start_date: '2026-01-15 00:00:00',
    rate_periods: [{ id: 1, rate: 300, start_month: 0, end_month: 0 }],
  })
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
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
  history.replaceState(null, '', '#loans')
  setPage('loans')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountPage(): Promise<void> {
  const { default: Loans } = await import('../../Loans')
  dispose = render(() => <Loans />, host)
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="loans-item"]').length).toBe(2)
  })
}

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="loans-modal"]')

async function openAdd(): Promise<void> {
  pageAdds('loans')
    .find((a) => a.testId === 'add-loan-btn')!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

async function openEdit(name: string): Promise<void> {
  const card = Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="loans-item"]')).find(
    (c) => c.textContent?.includes(name)
  )
  if (!card) throw new Error(`no loan "${name}"`)
  // Edit is in the card's menu, which is portalled to <body>.
  card.querySelector<HTMLButtonElement>('[data-test-id="loans-item-menu"]')!.click()
  document.querySelector<HTMLButtonElement>('[data-test-id="loans-item-edit"]')!.click()
  await vi.waitFor(() => {
    expect(field('Name').value).toBe(name)
  })
}

/** The control of the question asked in these words, as a person finds it. */
const field = (text: string) => asked(dialog()!, text) as HTMLInputElement

const rates = () =>
  Array.from(
    dialog()!.querySelectorAll<HTMLElement>('[data-line^="rate_periods."][data-line$=".rate"]')
  )

/** A question of one of the loan's new rates. Those under it are there once one is at it. */
function ofRate(at: number, text: 'New rate' | 'From payment' | 'To payment'): HTMLInputElement {
  if (text !== 'New rate') asked(rates()[at], 'New rate').focus()
  return asked(rates()[at], text) as HTMLInputElement
}

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

function addRate(): void {
  dialog()!.querySelector<HTMLElement>('[data-test-id="line-add-rates"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function loans(): Promise<Row[]> {
  return (await (await getDB()).getAll('loans')) as Row[]
}

const stored = async (id: number) => (await (await getDB()).get('loans', id)) as Row

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

async function fillNewLoan(): Promise<void> {
  type(field('Name'), 'Boat')
  type(field('Amount borrowed'), '20000')
  type(field('Interest rate'), '6,25')
  type(field('Term'), '60')
  type(field('First payment due'), '2026-03-01')
}

describe('adding a loan', () => {
  it('marks every missing field in its own words, focuses the first, and sends nothing', async () => {
    await mountPage()
    await openAdd()

    submit()
    await settle()

    expect(field('Name').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Name'))).toBe(M.name)
    expect(saidOf(field('Amount borrowed'))).toBe(M.principal)
    expect(saidOf(field('Interest rate'))).toBe(M.rate)
    expect(saidOf(field('Term'))).toBe(M.term)
    expect(saidOf(field('First payment due'))).toBe(M.startDate)
    expect(document.activeElement).toBe(field('Name'))
    expect(await loans()).toHaveLength(2)
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount it cannot read and a term past what the schedule runs', async () => {
    await mountPage()
    await openAdd()
    await fillNewLoan()
    type(field('Amount borrowed'), 'lots')
    type(field('Term'), '1201')

    submit()
    await settle()

    expect(saidOf(field('Amount borrowed'))).toBe(M.principalNumber)
    expect(saidOf(field('Term'))).toBe(M.termRange)
    expect(document.activeElement).toBe(field('Amount borrowed'))
    expect(await loans()).toHaveLength(2)
  })

  it('marks a rate period at the field of its row, and keeps the mark on the row it is about', async () => {
    await mountPage()
    await openAdd()
    await fillNewLoan()
    addRate()
    type(ofRate(0, 'New rate'), '5')
    type(ofRate(0, 'From payment'), '1')
    type(ofRate(0, 'To payment'), '12')
    addRate()
    type(ofRate(1, 'New rate'), '4')
    type(ofRate(1, 'From payment'), '61')
    // Nobody is at it as the form is sent: what is under it is out of sight.
    field('Name').focus()

    submit()
    await settle()

    expect(document.activeElement).toBe(asked(rates()[1], 'From payment'))
    expect(saidOf(asked(rates()[1], 'From payment'))).toBe(periodStartMessage(60))
    expect(ofRate(0, 'From payment').getAttribute('aria-invalid')).toBeNull()
    // Shut, it says itself what is wrong with it.
    expect(saidOf(ofRate(1, 'New rate'))).toBe(periodStartMessage(60))
    expect(await loans()).toHaveLength(2)

    // Removing the first moves the refused one up, and its mark with it.
    rates()[0].querySelector<HTMLElement>('[data-test-id="loans-form-period-remove"]')!.click()
    await settle()
    expect(rates()).toHaveLength(1)
    expect(document.activeElement).toBe(field('Interest rate'))
    expect(ofRate(0, 'New rate').value).toBe('4')
    expect(saidOf(ofRate(0, 'From payment'))).toBe(periodStartMessage(60))

    type(ofRate(0, 'From payment'), '13')
    expect(ofRate(0, 'From payment').getAttribute('aria-invalid')).toBeNull()
    expect(failureToasts()).toEqual([])

    // The one that went last leaves the rate before it, not the loan's own.
    addRate()
    rates()[1].querySelector<HTMLElement>('[data-test-id="loans-form-period-remove"]')!.click()
    expect(document.activeElement).toBe(ofRate(0, 'New rate'))
  })

  it('says how many years a whole number of them is, and what each number is counted in', async () => {
    await mountPage()
    await openAdd()
    const unit = (control: HTMLElement) =>
      control
        .getAttribute('aria-describedby')
        ?.split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join()
    const said = (months: string) => {
      type(field('Term'), months)
      return unit(field('Term'))
    }
    expect([said('12'), said('13'), said('24'), said('25'), said('360')]).toEqual([
      'months (1 year)',
      'months',
      'months (2 years)',
      'months',
      'months (30 years)',
    ])
    expect(unit(field('Interest rate'))).toBe('%')
  })

  it('adds the loan with its rate period, says so, and closes', async () => {
    await mountPage()
    await openAdd()
    await fillNewLoan()
    addRate()
    type(ofRate(0, 'New rate'), '3,9')
    type(ofRate(0, 'From payment'), '13')

    submit()

    await vi.waitFor(async () => {
      expect((await loans()).find((l) => l.name === 'Boat')).toMatchObject({
        principal: 20000,
        interest_rate: 6.25,
        term_months: 60,
        start_date: '2026-03-01',
        rate_periods: [{ rate: 3.9, start_month: 13, end_month: null }],
        prepayments: [],
      })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "Boat" to your loans.'])
    expect(failureToasts()).toEqual([])
  })

  it('starts empty after an edit was opened, with none of the edited loan’s rate periods', async () => {
    await mountPage()
    await openEdit('Car')
    expect(rates()).toHaveLength(1)
    Array.from(dialog()!.querySelectorAll('button'))
      .find((b) => b.textContent === 'Cancel')!
      .click()
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })

    await openAdd()
    expect(field('Name').value).toBe('')
    expect(rates()).toHaveLength(0)
    await fillNewLoan()
    submit()

    await vi.waitFor(async () => {
      expect((await loans()).find((l) => l.name === 'Boat')?.rate_periods).toEqual([])
    })
  })

  it('keeps a 0 % loan at 0 %', async () => {
    await mountPage()
    await openAdd()
    await fillNewLoan()
    type(field('Interest rate'), '0')

    submit()

    await vi.waitFor(async () => {
      expect((await loans()).find((l) => l.name === 'Boat')?.interest_rate).toBe(0)
    })
  })
})

describe('editing a loan', () => {
  it('counts a loan that never said whether it does with the home chosen for it', async () => {
    const db = await getDB()
    await db.add('accounts', {
      id: 5,
      profile_id: 1,
      name: 'Example flat',
      type: 'property',
      balance: 200000,
      starting_balance: 200000,
      currency: 'EUR',
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await mountPage()
    await openEdit('Car')
    const counts = () => field('Counts in net worth').getAttribute('aria-checked')
    expect(counts()).toBe('false')
    await vi.waitFor(() => {
      dialog()!.querySelector<HTMLElement>('[data-test-id="line-add-property_account_id"]')!.click()
    })
    give(field('Property'), '5')
    expect(counts()).toBe('true')
  })

  it('asks what a bank says from the start when some of it is stored, its kind or not', async () => {
    const db = await getDB()
    await db.put('loans', {
      ...(await db.get('loans', CAR)),
      payout_date: '2026-01-05',
    } as never)
    await mountPage()
    await openEdit('Car')
    expect(field('Loan type')).toBeTruthy()
  })

  it('waits to be pressed on a phone: nothing in it has the focus', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    await mountPage()
    await openEdit('Car')
    await settle()
    expect(document.activeElement).toBe(dialog())
  })

  it('saves a change, says so, and keeps the rate period it sends back', async () => {
    await mountPage()
    await openEdit('Car')
    type(field('Name'), 'Car loan')
    type(field('Amount borrowed'), '14500,50')

    submit()

    await vi.waitFor(async () => {
      expect(await stored(CAR)).toMatchObject({
        name: 'Car loan',
        principal: 14500.5,
        rate_periods: [{ id: 1, rate: 6, start_month: 13, end_month: 24 }],
      })
    })
    expect(successToasts()).toEqual(['Saved your changes to "Car loan".'])
    expect(failureToasts()).toEqual([])
  })

  it('renames a loan saved under older rules, and changes nothing else', async () => {
    await mountPage()
    await openEdit(LONG_NAME)
    type(field('Name'), 'Flat')

    submit()

    await vi.waitFor(async () => {
      expect((await stored(OLD)).name).toBe('Flat')
    })
    expect(await stored(OLD)).toMatchObject({
      principal: 15000.555,
      rate_periods: [{ id: 1, rate: 300, start_month: 0, end_month: 0 }],
    })
    expect(failureToasts()).toEqual([])
  })

  it('marks what an edit changes and the rules refuse, under the field', async () => {
    await mountPage()
    await openEdit('Car')
    type(field('Interest rate'), '')
    type(ofRate(0, 'To payment'), '99')

    submit()
    await settle()

    expect(saidOf(field('Interest rate'))).toBe(M.rate)
    expect(saidOf(ofRate(0, 'To payment'))).toBe(periodEndMessage(13, 60))
    expect((await stored(CAR)).interest_rate).toBe(4.5)
    expect(failureToasts()).toEqual([])
  })

  it('marks a rate period the runtime checks as new, when another tab removed it', async () => {
    await mountPage()
    await openEdit(LONG_NAME)
    // Another tab took the old period away: the form still sends it back as the loan's own.
    const db = await getDB()
    await db.put('loans', { ...(await stored(OLD)), rate_periods: [] } as never)
    type(field('Name'), 'Flat')

    submit()

    await vi.waitFor(() => {
      expect(ofRate(0, 'New rate').getAttribute('aria-invalid')).toBe('true')
    })
    expect(saidOf(ofRate(0, 'From payment'))).toBe(periodStartMessage(60))
    expect(dialog()).not.toBeNull()
    expect((await stored(OLD)).name).toBe(LONG_NAME)
    expect(failureToasts()).toEqual([])
  })

  it('says in the notice that a loan another tab deleted is not there', async () => {
    await mountPage()
    await openEdit('Car')
    await (await getDB()).delete('loans', CAR)
    type(field('Name'), 'Car loan')

    submit()

    await vi.waitFor(() => {
      expect(dialog()!.querySelector('[data-test-id="loans-form-notice"]')?.textContent).toBe(
        'Loan not found'
      )
    })
    expect(failureToasts()).toEqual([])
  })
})

describe('the body the dialog sends', () => {
  it('is the body the contract scenarios send to both runtimes', () => {
    const typed = {
      name: 'Car',
      principal: '15000',
      interest_rate: '4.5',
      term_months: '60',
      start_date: '2026-01-15',
      rate_periods: [],
    }
    expect(loanBody(typed)).toEqual(loanForm())
  })

  it('reads a comma or a dot, keeps text it cannot read, and sends a blank end as none', () => {
    const body = loanBody({
      ...BLANK_LOAN,
      principal: '12000,50',
      interest_rate: 'x',
      rate_periods: [{ rate: '3,9', start_month: '13', end_month: '' }],
    })
    expect(body).toMatchObject({
      principal: 12000.5,
      interest_rate: 'x',
      term_months: null,
      rate_periods: [{ rate: 3.9, start_month: 13, end_month: null }],
    })
  })

  it('leaves the rate periods out while the loan’s own have not arrived', () => {
    expect(loanBody(BLANK_LOAN, false)).not.toHaveProperty('rate_periods')
  })
})
