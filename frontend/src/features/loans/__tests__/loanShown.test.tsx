/**
 * "Show" after a link: Month by month at the payments just linked. The page is the real one over
 * the browser-only router (fake IndexedDB): an address with `show` marks the months a run pays and
 * puts focus on the first, opens Linked at a payment that pays no month, and is gone once done.
 * Invented names and amounts. Today is 18 December 2026.
 */
import { createEffect, createRoot, untrack } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../../shared/dateFormat'
import { type } from '../../../components/lineForm/testing'
import { apiDelete, apiPost, apiPut } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { bringIntoView } from '../landing'
import { loanReviewHash, showPayments } from '../loanRoute'
import type { LoanPaymentRole } from '../../../../../shared/loanHistory/types'

const PROFILE = { profileId: 1 }
const PLAN = 460.59

let host: HTMLDivElement
let dispose: (() => void) | undefined
let scrolled: { on: string | null; block: unknown }[] = []

const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
/** The due day of each marked row of the schedule, as written. */
const marked = () => {
  const rows = all('loans-schedule-row').filter((row) => row.dataset.shown !== undefined)
  expect(all('loans-schedule-row').filter(tinted)).toEqual(rows)
  return rows.map((row) => row.children[1]!.textContent)
}
/** Whether a row or a line has the mark's color, not only its name. */
const tinted = (el: HTMLElement) => /(^|\s|_)shown/.test(el.className)

/** What the Paid cell in focus says: the cell keeps focus while its button is drawn again. */
const focused = () =>
  document.activeElement?.getAttribute('data-test-id') === 'loans-schedule-paid'
    ? document.activeElement.querySelector('button')?.getAttribute('aria-label')
    : null

beforeAll(async () => {
  await import('../../Loans')
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPage('loans')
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
  scrolled = []
  Element.prototype.scrollIntoView = function (this: Element, options?: unknown) {
    const { block } = (options ?? {}) as { block?: unknown }
    scrolled.push({ on: this.getAttribute('data-test-id'), block })
  }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  for (const { id } of [...toasts()]) removeToast(id)
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function addLoan(fields: Record<string, unknown> = {}): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/loans',
    {
      name: 'Sample van loan',
      principal: 20000,
      interest_rate: 5,
      term_months: 48,
      start_date: '2025-03-05',
      ...fields,
    },
    PROFILE
  )
  return added.id
}

async function charge(date: string, amount = PLAN): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/transactions',
    { description: 'NORDLICHT BANK RATA 7731', amount, type: 'expense', date },
    PROFILE
  )
  return added.id
}

/** Links each charge to its due date as one run, and answers the run's id. */
async function run(
  loan: number,
  links: { id: number | null; due: string; amount?: number; role?: LoanPaymentRole }[]
): Promise<string> {
  const { run_id } = await apiPost<{ run_id: string }>(
    `/api/loans/${String(loan)}/payments`,
    {
      links: links.map((l) => ({
        transaction_id: l.id,
        due_date: l.due,
        role: l.role ?? 'installment',
        amount: l.amount ?? PLAN,
        found_by: 'person',
      })),
    },
    PROFILE
  )
  return run_id
}

async function open(hash: string) {
  const { default: Loans } = await import('../../Loans')
  history.replaceState(null, '', hash)
  dispose = render(() => <Loans />, host)
  await vi.waitFor(() => {
    expect(window.location.hash).not.toContain('show=')
  })
  await vi.waitFor(() => {
    expect(q('loans-schedule-table')).not.toBeNull()
  })
}

const three = async (loan: number) =>
  run(loan, [
    { id: await charge('2025-05-05'), due: '2025-05-05' },
    { id: await charge('2025-06-05'), due: '2025-06-05' },
    { id: await charge('2025-07-07'), due: '2025-07-05' },
  ])

describe('the payments an address asks for', () => {
  it("marks a run's months, puts focus on the first Paid cell, and leaves the address", async () => {
    const loan = await addLoan()
    await run(loan, [{ id: await charge('2025-03-05'), due: '2025-03-05' }])
    const shown = await three(loan)
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
    expect(scrolled.at(-1)).toEqual({ on: 'loans-schedule-paid', block: 'center' })
    expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
  })

  it('finds the month one transaction pays, also one paid on the loan bill', async () => {
    const loan = await addLoan()
    await three(loan)
    const id = await charge('2025-08-05')
    const bill = await apiPost<{ id: number }>(
      '/api/bills',
      {
        name: 'Sample van loan',
        amount: PLAN,
        dueDate: '2025-08-05',
        day_of_month: 5,
        frequency: 'monthly',
        type: 'bill',
        loan_id: loan,
      },
      PROFILE
    )
    await apiPost(`/api/bills/${String(bill.id)}/mark-paid`, { transactionId: id }, PROFILE)
    await open(`#loans/${String(loan)}/schedule?show=${String(id)}`)
    expect(marked()).toEqual(['5 Aug 2025'])
    expect(focused()).toBe('Paid on 5 Aug 2025, due 5 Aug 2025')
  })

  it.each([
    ['between two due dates', '2025-06-12', 'Fee, 12\u00a0Jun\u00a02025'],
    ['on a due date', '2025-06-05', 'Fee, 5\u00a0Jun\u00a02025'],
  ])('opens Linked at a payment that pays no month, %s', async (_, day, title) => {
    const loan = await addLoan()
    await three(loan)
    const fee = await charge(day, 24.5)
    await run(loan, [{ id: fee, due: day, amount: 24.5, role: 'fee' }])
    await open(`#loans/${String(loan)}/schedule?show=${String(fee)}`)
    expect(marked()).toEqual([])
    const rows = all('loan-review-run')
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.dataset.shown !== undefined)).toEqual([true, false])
    expect(rows.map(tinted)).toEqual([true, false])
    expect(document.activeElement).toBe(
      rows[0]!.querySelector('[data-test-id="loan-review-run-title"]')
    )
    // Its date stays whole on a narrow line.
    expect(document.activeElement?.textContent).toBe(title)
    expect(scrolled.at(-1)).toEqual({ on: 'loan-review-run', block: 'center' })
  })

  it('marks the row of the interim interest, with Linked left closed', async () => {
    const loan = await addLoan({ payout_date: '2025-01-20' })
    const id = await charge('2025-03-04', 119.44)
    await run(loan, [{ id, due: '2025-03-04', amount: 119.44, role: 'interim' }])
    await open(`#loans/${String(loan)}/schedule?show=${String(id)}`)
    expect(marked()).toEqual([])
    expect(q('loans-schedule-interim')!.dataset.shown).toBe('')
    expect(tinted(q('loans-schedule-interim')!)).toBe(true)
    expect(document.activeElement).toBe(q('loans-schedule-interim-paid'))
    expect(q('loan-review-runs-open')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('drops the marks on another tab, and marks nothing for a run taken back', async () => {
    const loan = await addLoan()
    const shown = await three(loan)
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toHaveLength(3)
    q('loans-tab-costs')!.click()
    await vi.waitFor(() => {
      expect(q('loans-schedule-table')).toBeNull()
    })
    q('loans-tab-schedule')!.click()
    await vi.waitFor(() => {
      expect(all('loans-schedule-row').length).toBeGreaterThan(0)
    })
    expect(marked()).toEqual([])
    // The table is a new one: Show finds its cells, not those of the one before.
    showPayments(loan, { run: shown })
    await vi.waitFor(() => {
      expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
    })

    dispose!()
    dispose = undefined
    await apiDelete(`/api/loans/${String(loan)}/payments/runs/${shown}`, PROFILE)
    const before = document.activeElement
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toEqual([])
    expect(document.activeElement).toBe(before)
  })
})

describe('where Show goes', () => {
  it.each([
    [false, 'smooth'],
    [true, 'auto'],
  ])(
    'with less motion asked for: %s, it scrolls %s, and focus scrolls nothing',
    (less, behavior) => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: less && query.includes('reduce'),
      }))
      const [el, title] = [document.createElement('div'), document.createElement('span')]
      const [scroll, focus] = [vi.fn(), vi.fn()]
      Object.assign(el, { scrollIntoView: scroll })
      Object.assign(title, { focus })
      bringIntoView(el, title)
      expect(scroll.mock.calls).toEqual([[{ block: 'center', behavior }]])
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]])
    }
  )
})

describe('Show, pressed on the page', () => {
  /** The loan's page with three found payments, on `tab`. */
  async function page(tab: string) {
    const loan = await addLoan()
    for (const date of ['2025-05-05', '2025-06-05', '2025-07-07']) await charge(date)
    await run(loan, [{ id: await charge('2025-03-05'), due: '2025-03-05' }])
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/${tab}`)
    dispose = render(() => <Loans />, host)
    return loan
  }

  it('marks the months just linked, once the history has them, and Back still leaves the page', async () => {
    const loan = await page('schedule')
    await vi.waitFor(() => {
      expect(q('loan-review-found-link')).not.toBeNull()
    })
    const entries = history.length
    // Pressed as the toast comes, before the history read after the write can be there.
    const stopFollowing = createRoot((stop) => {
      createEffect(() => {
        const toast = toasts().at(-1)
        if (toast?.also) {
          untrack(toast.also.onClick)
          removeToast(toast.id)
        }
      })
      return stop
    })
    q('loan-review-found-link')!.click()
    await vi.waitFor(() => {
      expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    })
    await vi.waitFor(() => {
      expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
    })
    expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
    expect(history.length).toBe(entries)
    stopFollowing()
  })

  it('is one step from another tab, so Back returns there', async () => {
    const loan = await page('costs')
    await vi.waitFor(() => {
      expect(q('loans-tab-costs')?.getAttribute('aria-selected')).toBe('true')
    })
    const entries = history.length
    const shown = await three(loan)
    showPayments(loan, { run: shown })
    await vi.waitFor(() => {
      expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    })
    expect(history.length).toBe(entries + 1)
  })

  it("is one step from another loan's Month by month, whose rows then lose their marks", async () => {
    const loan = await page('schedule')
    const other = await addLoan({ name: 'Sample boat loan' })
    const [mine, theirs] = [await three(loan), await three(other)]
    showPayments(loan, { run: mine })
    await vi.waitFor(() => {
      expect(marked()).toHaveLength(3)
      expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
    })
    window.location.hash = `#loans/${String(other)}/schedule`
    await vi.waitFor(() => {
      expect(q('loans-detail-name')?.textContent).toBe('Sample boat loan')
      expect(all('loans-schedule-row')).toHaveLength(48)
    })
    expect(marked()).toEqual([])

    const entries = history.length
    showPayments(loan, { run: mine })
    await vi.waitFor(() => {
      expect(q('loans-detail-name')?.textContent).toBe('Sample van loan')
      expect(marked()).toHaveLength(3)
    })
    expect(history.length).toBe(entries + 1)
    expect(theirs).not.toBe(mine)
  })

  it.each(['schedule', 'costs'])(
    'waits, pressed on another page, until the Loans page left at %s is on the screen',
    async (tab) => {
      const loan = await page(tab)
      await vi.waitFor(() => {
        expect(q(`loans-tab-${tab}`)?.getAttribute('aria-selected')).toBe('true')
      })
      // The page left stays mounted, unseen: nothing in it takes focus or scrolls.
      setPage('transactions')
      const shown = await three(loan)
      showPayments(loan, { run: shown })
      await vi.waitFor(() => {
        expect(q('loans-tab-schedule')?.getAttribute('aria-selected')).toBe('true')
        expect(q('loans-schedule-paid')?.querySelector('button')).not.toBeNull()
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(scrolled).toEqual([])
      expect(window.location.hash).toContain('show=')

      setPage('loans')
      await vi.waitFor(() => {
        expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
      })
      expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
      expect(scrolled.at(-1)).toEqual({ on: 'loans-schedule-paid', block: 'center' })
      expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
    }
  )
})

describe('Show, after the plan changed on the page', () => {
  it.each([
    ['a month earlier', '2025-02-05', '5 May 2025'],
    ['a month later', '2025-04-05', '5 May 2025'],
    ['on another day of the month', '2025-03-15', '15 May 2025'],
  ])('finds the rows the payments pay with a start %s', async (_, start_date, first) => {
    const loan = await addLoan()
    const shown = await three(loan)
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/schedule`)
    dispose = render(() => <Loans />, host)
    await vi.waitFor(() => {
      expect(q('loans-schedule-paid')?.querySelector('button')).toBeDefined()
      expect(all('loans-schedule-row')).toHaveLength(48)
    })
    // The rows stay, each at another date now.
    const top = all('loans-schedule-row')[0]
    const plan = { name: 'Sample van loan', principal: 20000, interest_rate: 5, term_months: 48 }
    await apiPut(`/api/loans/${String(loan)}`, { ...plan, start_date }, PROFILE)
    await vi.waitFor(() => {
      expect(top!.children[1]!.textContent).toBe(formatDate(start_date))
    })
    expect(all('loans-schedule-row')[0]).toBe(top)
    showPayments(loan, { run: shown })
    await vi.waitFor(() => {
      expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
      expect(marked()).toHaveLength(3)
    })
    expect(marked()[0]).toBe(first)
    expect(document.activeElement?.parentElement?.children[1]!.textContent).toBe(first)
  })
})

describe('Show, for a month the plan no longer has', () => {
  it('opens Linked at its line, and no row of the schedule', async () => {
    const loan = await addLoan()
    const shown = await run(loan, [{ id: await charge('2025-03-05'), due: '2025-03-05' }])
    const plan = { name: 'Sample van loan', principal: 20000, interest_rate: 5, term_months: 48 }
    await apiPut(`/api/loans/${String(loan)}`, { ...plan, start_date: '2025-08-05' }, PROFILE)
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toEqual([])
    expect(scrolled.map(({ on }) => on)).toEqual(['loan-review-run'])
    expect(document.activeElement?.getAttribute('data-test-id')).toBe('loan-review-run-title')
  })
})

describe('Add to the plan, pressed on the message once its loan is no longer there', () => {
  it.each([
    [
      "another loan's form and comparison",
      (other: number) => `#loans/${String(other)}/extras?b=one-payment.10000.12.lower`,
      'Sample boat loan',
    ],
    ['another page', () => '', 'Sample van loan'],
    ['the list of loans', () => '#loans', undefined],
  ])('opens the form of its own loan from %s', async (_, elsewhere, name) => {
    const other = await addLoan({ name: 'Sample boat loan', start_date: '2024-03-05' })
    const loan = await addLoan()
    for (const m of ['03', '04', '05', '06']) {
      await run(loan, [{ id: await charge(`2025-${m}-05`), due: `2025-${m}-05` }])
    }
    await charge('2025-06-17', 2000)
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/schedule`)
    dispose = render(() => <Loans />, host)
    await vi.waitFor(() => {
      expect(q('loan-review-link')).not.toBeNull()
    })
    q('loan-review-link')!.click()
    await vi.waitFor(() => {
      expect(toasts().at(-1)?.action?.label).toBe('Add to the plan')
    })
    // Another page leaves this one as it is, unseen.
    if (elsewhere(other) === '') setPage('transactions')
    else window.location.hash = elsewhere(other)
    await vi.waitFor(() => {
      expect(q('loans-detail-name')?.textContent).toBe(name)
      if (elsewhere(other).includes('/extras')) expect(q('loans-extra-add')).not.toBeNull()
    })
    toasts().at(-1)!.action!.onClick()
    await vi.waitFor(() => {
      expect(window.location.hash).toBe(`#loans/${String(loan)}/extras`)
      expect(q('loans-extra-add')).not.toBeNull()
    })
    // It opens once its page is on the screen, holding the payment, with focus on its amount.
    if (elsewhere(other) === '') {
      expect(q('loans-extra-form')).toBeNull()
      setPage('loans')
    }
    await vi.waitFor(() => {
      expect((q('loans-extra-amount') as HTMLInputElement | null)?.value).toBe('2000')
    })
    // The payment is counted on this loan's own dates.
    expect(q('loans-extra-paid-on-hint')!.textContent).toBe('Goes with payment 4, due 5 Jun 2025.')
    expect(document.activeElement).toBe(q('loans-extra-amount'))

    // Once: opened again later, it is empty.
    q('loans-tab-costs')!.click()
    await vi.waitFor(() => {
      expect(q('loans-extra-add')).toBeNull()
    })
    q('loans-tab-extras')!.click()
    await vi.waitFor(() => {
      expect(q('loans-extra-add')).not.toBeNull()
    })
    expect(q('loans-extra-form')).toBeNull()
    q('loans-extra-add')!.click()
    expect((q('loans-extra-amount') as HTMLInputElement).value).toBe('')
  })
})

describe('Add to the plan, for a fee', () => {
  /** A loan with a fee just linked, and its message's button pressed on another page. */
  const pressed = async () => {
    const loan = await addLoan()
    for (const m of ['03', '04', '05', '06']) {
      await run(loan, [{ id: await charge(`2025-${m}-05`), due: `2025-${m}-05` }])
    }
    await charge('2025-06-17', 18.5)
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/schedule`)
    dispose = render(() => <Loans />, host)
    await vi.waitFor(() => {
      expect(q('loan-review-link')).not.toBeNull()
    })
    q('loan-review-link')!.click()
    await vi.waitFor(() => {
      expect(toasts().at(-1)?.action?.label).toBe('Add to the plan')
    })
    setPage('transactions')
    toasts().at(-1)!.action!.onClick()
    expect(window.location.hash).toBe(`#loans/${String(loan)}/costs`)
    return loan
  }
  /** The amount in the open fee form, once the tab is drawn; null when none is open. */
  const amount = async () => {
    await vi.waitFor(() => {
      expect(q('loans-fee-add')).not.toBeNull()
    })
    return (q('loans-fee-amount') as HTMLInputElement | null)?.value ?? null
  }

  it('opens a new fee, filled, once the loan is on the screen', async () => {
    await pressed()
    expect(await amount()).toBeNull()
    setPage('loans')
    expect(await amount()).toBe('18.5')
    expect(document.activeElement).toBe(q('loans-fee-amount'))

    // Once: what is typed over it is still there after a look at another page.
    type(q('loans-fee-amount')!, '20')
    setPage('transactions')
    setPage('loans')
    expect(await amount()).toBe('20')
  })

  it('opens none on another loan, nor on its own at a later visit', async () => {
    const other = await addLoan({ name: 'Sample boat loan' })
    const loan = await pressed()
    const at = async (id: number, name: string) => {
      window.location.hash = `#loans/${String(id)}/costs`
      await vi.waitFor(() => {
        expect(q('loans-detail-name')?.textContent).toBe(name)
      })
      setPage('loans')
      return amount()
    }
    expect(await at(other, 'Sample boat loan')).toBeNull()
    expect(await at(loan, 'Sample van loan')).toBeNull()
  })

  it('nor after another tab of the loan', async () => {
    await pressed()
    await amount()
    q('loans-tab-extras')!.click()
    await vi.waitFor(() => {
      expect(q('loans-extra-add')).not.toBeNull()
    })
    setPage('loans')
    q('loans-tab-costs')!.click()
    expect(await amount()).toBeNull()
  })
})

describe('the review, opened from another page', () => {
  it('waits until the page is on the screen, then goes to its title', async () => {
    const loan = await addLoan()
    for (const date of ['2025-05-05', '2025-06-05', '2025-07-07']) await charge(date)
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/schedule`)
    dispose = render(() => <Loans />, host)
    await vi.waitFor(() => {
      expect(q('loan-review-card')).not.toBeNull()
    })
    setPage('transactions')
    window.location.hash = loanReviewHash(loan)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toEqual([])
    expect(window.location.hash).toBe(loanReviewHash(loan))

    setPage('loans')
    await vi.waitFor(() => {
      expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
    })
    expect(q('loan-review-card')!.contains(document.activeElement)).toBe(true)
    expect(scrolled.at(-1)).toEqual({ on: 'loan-review-card', block: 'start' })
  })
})
