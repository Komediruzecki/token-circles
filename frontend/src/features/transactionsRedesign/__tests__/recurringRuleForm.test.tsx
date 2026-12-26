/**
 * The Transactions page's Recurring strip (RecurringStrip): the dialog that adds and changes one
 * (RecurringDialog), and its delete and "Add to transactions", run against the real local-first router on
 * fake-indexeddb.
 *
 * A refused save said what the transaction rules or zod said, in a toast ("Transaction amount
 * must be a positive number", "Validation failed"), with nothing in the dialog marked. A failed
 * delete or "Add to transactions" said nothing at all. Now the dialog checks the values with the
 * rules both runtimes run (shared/recurringSchema.ts) and marks the field in their words. The one
 * check the dialog cannot make is whether an account is still the profile's: the runtime refuses
 * one that is not, at the account field.
 *
 * Ported from the legacy Recurring section's tests (components/__tests__/recurringForm.test.tsx):
 * the shipped Transactions page holds the same form in its recurring strip.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { RECURRING_MESSAGES as M } from '../../../../../shared/recurringSchema'
import {
  asked,
  choicesOf,
  give,
  saidOf,
  shownOf,
  type,
  valueOf,
} from '../../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { localToday } from '../../../utils/period'
import { recurringBody } from '../../recurringForm'
import type { Category } from '../../../types/models'

type Row = Record<string, unknown>

const OTHER_PROFILE = 2
const HOME = 31
const GIRO = 32
const SAVINGS = 33
const ELSEWHERE_ACCOUNT = 35

/** The accounts the page passes in. The last is another profile's: a list from before a switch. */
const ACCOUNTS = [
  { id: GIRO, name: 'Sample Giro' },
  { id: SAVINGS, name: 'Sample Savings' },
  { id: ELSEWHERE_ACCOUNT, name: 'Sample Elsewhere' },
]
const CATEGORIES = [
  { id: HOME, name: 'Sample Home', type: 'expense', color: '#f97316' },
] as Category[]

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../RecurringStrip'), import('../../../core/storage/localApiRouter')])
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
  await db.add('profiles', { id: OTHER_PROFILE, name: 'Sample Else', created_at: '2026-01-01' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('categories', {
    id: HOME,
    profile_id: 1,
    name: 'Sample Home',
    type: 'expense',
    color: '#f97316',
  } as never)
  const account = (id: number, profile: number, name: string) =>
    db.add('accounts', {
      id,
      profile_id: profile,
      name,
      type: 'giro',
      currency: 'EUR',
      balance: 1000,
      starting_balance: 1000,
    } as never)
  await account(GIRO, 1, 'Sample Giro')
  await account(SAVINGS, 1, 'Sample Savings')
  await account(ELSEWHERE_ACCOUNT, OTHER_PROFILE, 'Sample Elsewhere')
  for (const toast of toasts()) removeToast(toast.id)
  for (const request of confirmRequests()) resolveConfirm(request.id, false)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPage('transactions')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

/** A rule stored before the section opens, as an older version may have stored it. */
async function seed(values: Row): Promise<void> {
  await (
    await getDB()
  ).add('recurring', {
    profile_id: 1,
    description: 'Sample Rent',
    amount: 850.5,
    type: 'expense',
    frequency: 'monthly',
    day_of_month: 1,
    next_date: '2026-03-01',
    category_id: HOME,
    account_id: GIRO,
    transfer_account_id: null,
    notes: 'Flat 4',
    active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...values,
  } as never)
}

async function showSection(): Promise<void> {
  const { default: RecurringStrip } = await import('../RecurringStrip')
  dispose = render(() => <RecurringStrip categories={CATEGORIES} accounts={ACCOUNTS} />, host)
  host
    .querySelector<HTMLButtonElement>('[data-test-id="recurring-strip"] button[aria-expanded]')!
    .click()
  await settle()
}

const button = (name: string): HTMLButtonElement => {
  const found = Array.from(host.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === name || b.title === name
  )
  if (!found) throw new Error(`no ${name} button`)
  return found
}

async function openAdd(): Promise<void> {
  await showSection()
  host.querySelector<HTMLButtonElement>('[data-test-id="recurring-add-row"]')!.click()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

async function openEdit(): Promise<void> {
  await showSection()
  await vi.waitFor(() => {
    expect(host.querySelector('button[title="Edit"]')).not.toBeNull()
  })
  button('Edit').click()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="recurring-modal"]')

/** A note is asked for once its button under the line is pressed. */
const note = (): HTMLElement => {
  dialog()!.querySelector<HTMLElement>('[data-test-id="line-add-notes"]')?.click()
  return field('Note')
}

/** The kinds on the track at the head. */
const offered = (track: HTMLElement) =>
  Array.from(track.querySelectorAll('[role="radio"]'), (kind) => kind.textContent)

/** The control of the question asked in these words. */
const field = (words: string): HTMLElement => asked(dialog()!, words)

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function rules(): Promise<Row[]> {
  return (await (await getDB()).getAll('recurring')) as Row[]
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const toastsOf = (kind: 'success' | 'info') =>
  toasts()
    .filter((t) => t.type === kind)
    .map((t) => t.message)

describe('adding a recurring transaction', () => {
  it('marks a blank description and amount in their words, focuses the first, and sends nothing', async () => {
    await openAdd()

    submit()
    await settle()

    const description = field('Description')
    expect(description.getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(description)).toBe(M.description)
    expect(saidOf(field('Amount'))).toBe(M.amount)
    expect(field('Next date').getAttribute('aria-invalid')).toBeNull()
    expect(document.activeElement).toBe(description)
    expect(await rules()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount that is not a number and a date that is none, under each', async () => {
    await openAdd()
    give(field('Description'), 'Sample Gym')
    give(field('Amount'), 'thirty')
    give(field('Next date'), '32')
    field('Next date').blur()

    submit()
    await settle()

    expect(saidOf(field('Amount'))).toBe(M.amountNumber)
    expect(saidOf(field('Next date'))).toBe(M.nextDateReal)
    expect(document.activeElement).toBe(field('Amount'))
    expect(await rules()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks a transfer without the accounts it moves money between', async () => {
    await openAdd()
    give(field('Description'), 'Sample Savings Plan')
    give(field('Amount'), '100')
    give(field('Type'), 'transfer')

    submit()
    await settle()

    expect(saidOf(field('From account'))).toBe(M.transferFrom)
    expect(saidOf(field('To account'))).toBe(M.transferTo)

    // The account the money leaves is none it can go to.
    give(field('From account'), String(GIRO))
    expect(field('From account').getAttribute('aria-invalid')).toBeNull()
    expect(choicesOf(field('To account')).map((account) => account.label)).toEqual([
      'Sample Savings',
      'Sample Elsewhere',
    ])
    // Chosen the other way round, the form says so.
    give(field('To account'), String(SAVINGS))
    give(field('From account'), String(SAVINGS))
    submit()
    await settle()

    expect(saidOf(field('To account'))).toBe(M.transferSame)
    expect(await rules()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('adds one with a comma for the cents, on the day of its next date, says so, and closes', async () => {
    await openAdd()
    give(field('Description'), 'Sample Gym')
    give(field('Amount'), '29,90')
    give(field('Account'), String(GIRO))
    give(field('Category'), String(HOME))

    submit()

    await vi.waitFor(async () => {
      expect(await rules()).toEqual([
        expect.objectContaining({
          description: 'Sample Gym',
          amount: 29.9,
          type: 'expense',
          frequency: 'monthly',
          day_of_month: Number(localToday().slice(8)),
          next_date: localToday(),
          account_id: GIRO,
          category_id: HOME,
          transfer_account_id: null,
          active: 1,
        }),
      ])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(toastsOf('success')).toEqual(['Added "Sample Gym" to your recurring transactions.'])
    expect(failureToasts()).toEqual([])
  })

  it("marks the account when the runtime says it is not the profile's, in the runtime's words", async () => {
    await openAdd()
    give(field('Description'), 'Sample Gym')
    give(field('Amount'), '30')
    give(field('Account'), String(ELSEWHERE_ACCOUNT))

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Account'))).toBe(M.account)
    })
    expect(field('Account').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field('Account'))
    expect(dialog()).not.toBeNull()
    expect(await rules()).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})

describe('editing a recurring transaction', () => {
  it('opens a sum with a float error to the cent, saves a change to something else, and says so', async () => {
    await seed({ amount: 0.1 + 0.2 })
    await openEdit()
    expect(shownOf(field('Amount'))).toBe('0.30')

    give(note(), 'Flat 5')
    submit()

    await vi.waitFor(async () => {
      expect(await rules()).toEqual([
        // Only the notes changed: the amount stays as it was stored.
        expect.objectContaining({ description: 'Sample Rent', amount: 0.1 + 0.2, notes: 'Flat 5' }),
      ])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(toastsOf('success')).toEqual(['Saved your changes to "Sample Rent".'])
    expect(failureToasts()).toEqual([])
  })

  it('saves a rule an older version stored, sending its values back as they were', async () => {
    await seed({
      description: '',
      type: 'deduction',
      frequency: 'biweekly',
      account_id: ELSEWHERE_ACCOUNT,
    })
    await openEdit()

    give(note(), 'Still here')
    submit()

    await vi.waitFor(async () => {
      expect(await rules()).toEqual([
        expect.objectContaining({
          description: '',
          type: 'deduction',
          frequency: 'biweekly',
          account_id: ELSEWHERE_ACCOUNT,
          notes: 'Still here',
        }),
      ])
    })
    expect(toastsOf('success')).toEqual(['Saved your changes to the recurring transaction.'])
    expect(failureToasts()).toEqual([])
  })

  it('shows a type and a frequency it no longer offers as they were stored', async () => {
    await seed({ type: 'deduction', frequency: 'biweekly' })
    await openEdit()

    expect(shownOf(field('Repeats'))).toBe('Biweekly')
    expect(valueOf(field('Type'))).toBe('deduction')
    expect(offered(field('Type'))).toEqual(['Deduction', 'Expense', 'Income', 'Transfer'])

    // Changed and changed back, it is still there to choose.
    give(field('Type'), 'expense')
    give(field('Type'), 'deduction')
    expect(valueOf(field('Type'))).toBe('deduction')

    give(note(), 'Every other Friday')
    submit()

    await vi.waitFor(async () => {
      expect(await rules()).toEqual([
        expect.objectContaining({
          type: 'deduction',
          frequency: 'biweekly',
          notes: 'Every other Friday',
        }),
      ])
    })
    expect(failureToasts()).toEqual([])
  })

  it('offers a new rule only the types and frequencies it can save', async () => {
    await openAdd()

    expect(offered(field('Type'))).toEqual(['Expense', 'Income', 'Transfer'])
    expect(choicesOf(field('Repeats')).map((often) => often.label)).toEqual([
      'Daily',
      'Weekly',
      'Monthly',
      'Yearly',
    ])
  })

  it('takes the day from a changed date, and keeps the stored one with an unchanged one', async () => {
    // Due on the 31st, and in February on the 28th.
    await seed({ day_of_month: 31, next_date: '2026-02-28' })
    await openEdit()
    give(field('Amount'), '900')
    submit()
    await vi.waitFor(async () => {
      expect(await rules()).toEqual([expect.objectContaining({ amount: 900, day_of_month: 31 })])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })

    button('Edit').click()
    await settle()
    give(field('Next date'), '2026-03-15')
    submit()
    await vi.waitFor(async () => {
      expect(await rules()).toEqual([
        expect.objectContaining({ day_of_month: 15, next_date: '2026-03-15' }),
      ])
    })
  })

  it('asks on the last day of a short month whether it is every month’s last', async () => {
    const lastDay = () =>
      dialog()!.querySelector<HTMLElement>('[data-test-id="recurring-form-last-day"]')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 1, 10, 12))
    try {
      await openAdd()
      type(field('Description'), 'Sample Rent')
      type(field('Amount'), '850')
      give(field('Account'), String(GIRO))
      expect(lastDay()).toBeNull()

      // The 28th picked as a day is the 28th of every month, unless one says otherwise.
      give(field('Next date'), '2027-02-28')
      expect(lastDay()!.getAttribute('aria-checked')).toBe('false')
      // "Last day" says otherwise, also of the day that is picked already.
      field('Next date').click()
      button('Last day').click()
      expect(valueOf(field('Next date'))).toBe('2027-02-28')
      expect(lastDay()!.getAttribute('aria-checked')).toBe('true')

      // It is a question of a monthly one, on such a day.
      give(field('Repeats'), 'yearly')
      expect(lastDay()).toBeNull()
      give(field('Repeats'), 'monthly')
      give(field('Next date'), '2027-03-31')
      expect(lastDay()).toBeNull()
      give(field('Next date'), '2027-04-30')
      expect(lastDay()!.getAttribute('aria-checked')).toBe('true')
      submit()
      await vi.waitFor(async () => {
        expect(await rules()).toEqual([
          expect.objectContaining({ day_of_month: 31, next_date: '2027-04-30' }),
        ])
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks for a category of its own type, and for none of money that only moves', async () => {
    await openAdd()
    expect(choicesOf(field('Category')).map((category) => category.label)).toEqual([
      'Sample Home',
      'None',
    ])
    give(field('Category'), String(HOME))
    give(field('Type'), 'transfer')
    expect(() => field('Category')).toThrow()

    give(field('Type'), 'income')
    // The expense category went with the change.
    expect(valueOf(field('Category'))).toBe('')
  })

  it('marks an amount changed to zero, and keeps the rule as it was', async () => {
    await seed({})
    await openEdit()

    give(field('Amount'), '0')
    submit()
    await settle()

    expect(saidOf(field('Amount'))).toBe(M.amountPositive)
    expect(await rules()).toEqual([expect.objectContaining({ amount: 850.5 })])
    expect(failureToasts()).toEqual([])
  })
})

describe('deleting and running a rule', () => {
  async function confirmDelete(): Promise<void> {
    button('Delete').click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0].id, true)
  }

  it('says a rule was deleted, and that one deleted elsewhere already was', async () => {
    await seed({})
    await seed({ description: 'Sample Gym', next_date: '2026-03-05' })
    await showSection()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('button[title="Delete"]')).toHaveLength(2)
    })

    await confirmDelete()
    await vi.waitFor(() => {
      expect(toastsOf('success')).toEqual(['Deleted "Sample Rent".'])
    })

    // Gone in another tab: the store loses it while the row is still on screen.
    const [gym] = await rules()
    await (await getDB()).delete('recurring', gym.id as number)
    await confirmDelete()

    await vi.waitFor(() => {
      expect(toastsOf('info')).toEqual(['That recurring transaction was already deleted.'])
    })
    await vi.waitFor(() => {
      expect(host.querySelector('button[title="Delete"]')).toBeNull()
    })
    expect(failureToasts()).toEqual([])
  })

  it("adds the period to transactions, and says in the runtime's words when it already has", async () => {
    await seed({ next_date: localToday() })
    await showSection()
    await vi.waitFor(() => {
      expect(host.querySelector('button[title="Add to transactions"]')).not.toBeNull()
    })

    button('Add to transactions').click()
    await vi.waitFor(() => {
      expect(toastsOf('success')).toEqual(['Added "Sample Rent" to your transactions.'])
    })
    expect(await (await getDB()).getAll('transactions')).toHaveLength(1)

    button('Add to transactions').click()
    await vi.waitFor(() => {
      expect(failureToasts()).toEqual([M.populated])
    })
    expect(await (await getDB()).getAll('transactions')).toHaveLength(1)
  })

  it('sends nothing for a second press while the first is on its way', async () => {
    await seed({ next_date: localToday() })
    await showSection()
    await vi.waitFor(() => {
      expect(host.querySelector('button[title="Add to transactions"]')).not.toBeNull()
    })

    button('Add to transactions').click()
    expect(button('Add to transactions').getAttribute('aria-disabled')).toBe('true')
    button('Add to transactions').click()

    await vi.waitFor(() => {
      expect(toastsOf('success')).toEqual(['Added "Sample Rent" to your transactions.'])
    })
    await settle()
    expect(failureToasts()).toEqual([])
    expect(await (await getDB()).getAll('transactions')).toHaveLength(1)
    await vi.waitFor(() => {
      expect(button('Add to transactions').getAttribute('aria-disabled')).toBeNull()
    })
  })

  it('says a rule deleted elsewhere already was, when it is run', async () => {
    await seed({ next_date: localToday() })
    await showSection()
    await vi.waitFor(() => {
      expect(host.querySelector('button[title="Add to transactions"]')).not.toBeNull()
    })
    await (await getDB()).clear('recurring')

    button('Add to transactions').click()

    await vi.waitFor(() => {
      expect(toastsOf('info')).toEqual(['That recurring transaction was already deleted.'])
    })
    await vi.waitFor(() => {
      expect(host.querySelector('button[title="Add to transactions"]')).toBeNull()
    })
    expect(failureToasts()).toEqual([])
    expect(await (await getDB()).getAll('transactions')).toEqual([])
  })
})

describe('on a View only profile', () => {
  // The profile as a member sees it when its owner shares it as View only.
  const VIEW_ONLY = {
    id: 1,
    name: 'Me',
    visibility: 'household_view',
    is_owner: 0,
    household_id: 9,
  }

  it('lists the rules and offers no way to add, change, run or delete one', async () => {
    await seed({})
    setProfiles([VIEW_ONLY] as never)
    setCurrentProfile(VIEW_ONLY as never)
    await showSection()

    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="recurring-item"]')).toHaveLength(1)
    })
    expect(host.textContent).toContain('Sample Rent')
    for (const title of ['Add to transactions', 'Edit', 'Delete']) {
      expect(host.querySelector(`button[title="${title}"]`), title).toBeNull()
    }
    expect(host.querySelector('[data-test-id="recurring-add-row"]')).toBeNull()
    expect(dialog()).toBeNull()
  })
})

describe('the body the dialog sends', () => {
  const values = {
    description: 'Sample Gym',
    amount: '30',
    type: 'expense',
    frequency: 'monthly',
    next_date: '2026-03-05',
    last_day: false,
    account_id: String(GIRO),
    transfer_account_id: String(SAVINGS),
    category_id: '',
    notes: '',
  }

  it.each([
    // What is stored, the next date and the switch, and the day it keeps to.
    ['a new one', null, '2027-02-28', false, 28],
    ['a new one on every last day', null, '2027-02-28', true, 31],
    ['a new one, the switch left on by a day before', null, '2027-02-15', true, 15],
    ['one on the 30th, its date clamped', 30, '2027-02-28', false, 30],
    ['one on the 30th, now every last day', 30, '2027-02-28', true, 31],
    ['one on every last day', 31, '2027-02-28', true, 31],
    ['one on every last day, now this day', 31, '2027-02-28', false, 28],
    ['one an older version stored without a day', undefined, '2027-02-28', false, null],
  ])('says the day of the month of %s', (_, day_of_month, next_date, last_day, day) => {
    const stored =
      day_of_month === null ? null : { amount: 30, frequency: 'monthly', next_date, day_of_month }
    const body = recurringBody({ ...values, next_date, last_day }, stored as never)
    expect(body.day_of_month).toBe(day)
  })

  it('names a second account only for a transfer', () => {
    // A look at Transfer leaves the hidden "To account" with a value; it is not sent.
    expect(recurringBody(values)).toMatchObject({ account_id: GIRO, transfer_account_id: null })
    expect(recurringBody({ ...values, type: 'transfer' })).toMatchObject({
      account_id: GIRO,
      transfer_account_id: SAVINGS,
    })
  })
})
