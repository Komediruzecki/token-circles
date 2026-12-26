/**
 * The Housing page's "Add housing expense" form, run against the real local-first router on
 * fake-indexeddb.
 *
 * A refused save said "Failed to save housing expense" in a toast with nothing in the dialog
 * marked, the browser's own bubbles said the rest, and a due day that was not a number became the
 * 1st without a word. Now the form checks the values with the rules both runtimes run
 * (shared/housingSchema.ts) and says at the question what is wrong, in their words. The month and
 * the day it falls due are one question, a day.
 *
 * Nothing about a housing expense is the runtime's alone to know (no link to another row, no name
 * that must be unique), so the one refusal the runtime makes that the dialog does not is a newer
 * runtime's: that case answers as the router would, with its words, through `apiPost`.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../shared/dateFormat'
import { HOUSING_MESSAGES as M } from '../../../../shared/housingSchema'
import { refusalOf } from '../../../../shared/refusal'
import { answer, asked, choicesOf, saidOf, type } from '../../components/lineForm/testing'
import { ApiError } from '../../core/apiError'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { localMonth, localToday } from '../../utils/period'
import { createHousingForm } from '../housingForm'
import type { apiPost as ApiPost } from '../../core/api'

/** Set to a refusal to have the next POST answer it, as a newer runtime would. */
const next = vi.hoisted(() => ({ refusal: null as null | Record<string, string> }))

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<{ apiPost: typeof ApiPost }>()
  return {
    ...actual,
    apiPost: (url: string, body?: unknown) => {
      const fields = next.refusal
      next.refusal = null
      if (fields) return Promise.reject(new ApiError(400, refusalOf(fields).error, fields))
      return actual.apiPost(url, body)
    },
  }
})

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Housing'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  next.refusal = null
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('housing')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

async function openDialog(): Promise<void> {
  const { default: Housing } = await import('../Housing')
  dispose = render(() => <Housing />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="housing-empty"]')).not.toBeNull()
  })
  pageAdds('housing')
    .find((a) => a.testId === 'add-housing-btn')!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="housing-modal"]')

const field = (label: string) => asked(dialog()!, label) as HTMLInputElement

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function housings(): Promise<Row[]> {
  return (await (await getDB()).getAll('housings')) as Row[]
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('adding a housing expense', () => {
  it('marks a blank name and amount in their words, focuses the name, and sends nothing', async () => {
    await openDialog()

    submit()
    await settle()

    const name = field('Name')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(name)).toBe(M.name)
    expect(saidOf(field('Monthly amount'))).toBe(M.amount)
    expect(document.activeElement).toBe(name)
    expect(await housings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount of zero and a due date that is none, under each', async () => {
    await openDialog()
    type(field('Name'), 'Flat')
    type(field('Monthly amount'), '0')
    type(field('Due date'), 'the 40th')
    field('Name').focus()

    submit()
    await settle()

    expect(saidOf(field('Monthly amount'))).toBe(M.amountPositive)
    expect(saidOf(field('Due date'))).toBe(
      `Enter a real date, like ${formatDate(localToday(), 'dayMonth')}.`
    )
    expect(document.activeElement).toBe(field('Monthly amount'))
    expect(await housings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('takes the mark away once the field is fixed', async () => {
    await openDialog()
    submit()
    await settle()

    type(field('Name'), 'Flat')

    expect(field('Name').getAttribute('aria-invalid')).toBeNull()
    expect(saidOf(field('Monthly amount'))).toBe(M.amount)
  })

  it('offers the next 1st there is as the day it falls due', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      for (const [today, due] of [
        ['2026-12-26', '2027-01-01'],
        ['2026-12-01', '2026-12-01'],
        ['2026-02-02', '2026-03-01'],
      ] as const) {
        vi.setSystemTime(new Date(`${today}T10:00:00`))
        const form = createHousingForm({ onSaved: () => {} })
        expect(form.values.due).toBe(due)
        form.set('due', '')
        form.open()
        expect(form.values.due).toBe(due)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('adds an expense with a comma for the cents, due this month, says so, and closes', async () => {
    await openDialog()
    type(field('Name'), 'Flat on the corner')
    type(field('Monthly amount'), '850,50')
    type(field('Due date'), `5 ${formatDate(localToday(), 'dayMonth').replace(/[\d.\s]/g, '')}`)

    submit()

    await vi.waitFor(async () => {
      expect(await housings()).toEqual([
        expect.objectContaining({
          name: 'Flat on the corner',
          type: 'rent',
          monthly_amount: 850.5,
          due_date: `${localMonth().slice(5, 7)}-05`,
          autopay: 0,
        }),
      ])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "Flat on the corner" to your housing costs.'])
    expect(failureToasts()).toEqual([])
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="housing-card-due"]')?.textContent).toBe(
        formatDate(`${localMonth()}-05`, 'dayMonth')
      )
    })
  })

  it('stores the kind that was chosen, a day of another month, autopay and the notes', async () => {
    await openDialog()
    expect(choicesOf(field('Expense type')).map((c) => c.label)).toEqual([
      'Rent',
      'Mortgage',
      'HOA fees',
      'Property tax',
      'Insurance',
      'Other',
    ])
    answer(dialog()!, 'Expense type', 'property_tax')
    type(field('Name'), 'Flat on the corner')
    type(field('Monthly amount'), '40')
    type(field('Due date'), '29 Feb 2028')
    field('Autopay').click()
    dialog()!.querySelector<HTMLElement>('[data-test-id="line-add-notes"]')!.click()
    type(field('Notes'), 'Paid with the water')

    submit()

    await vi.waitFor(async () => {
      expect(await housings()).toEqual([
        expect.objectContaining({
          type: 'property_tax',
          due_date: '02-29',
          autopay: 1,
          notes: 'Paid with the water',
        }),
      ])
    })
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="housing-card-type"]')?.textContent).toBe(
        'Property tax'
      )
    })
  })

  it('takes 29 February without a year, whichever year it is', async () => {
    await openDialog()
    type(field('Name'), 'Flat')
    type(field('Monthly amount'), '40')
    type(field('Due date'), '29 feb')
    submit()
    await vi.waitFor(async () => {
      expect(await housings()).toEqual([expect.objectContaining({ due_date: '02-29' })])
    })
  })

  it('says a refusal of the day or the month at the one question that asks for both', async () => {
    await openDialog()
    type(field('Name'), 'Flat')
    type(field('Monthly amount'), '850')
    next.refusal = { due_day: 'April has no 31st. Enter a day from 1 to 30.' }

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Due date'))).toBe('April has no 31st. Enter a day from 1 to 30.')
    })
    expect(document.activeElement).toBe(field('Due date'))
  })

  it("marks a field the runtime refuses, in the runtime's words, and keeps the dialog open", async () => {
    await openDialog()
    type(field('Name'), 'Flat')
    type(field('Monthly amount'), '850')
    next.refusal = { monthly_amount: M.amountMax }

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Monthly amount'))).toBe(M.amountMax)
    })
    expect(field('Monthly amount').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field('Monthly amount'))
    expect(dialog()).not.toBeNull()
    expect(await housings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})
