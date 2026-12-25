/**
 * Missed payments on screen (MissedPayment.tsx, shared/billMissedCopy.ts): the question a bill or
 * loan payment asks and the one a subscription asks, the standing-order advice, and what each
 * action sends, always to the bill's own profile. A View only or Totals only profile sees the
 * question with no write buttons. In Activity's row the buttons take one row, and the rest is behind
 * three dots. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  missedQuestion,
  standingOrderAdvice,
  WAITING_FOR_IMPORT,
} from '../../../../../shared/billMissedCopy'
import type * as ApiModule from '../../../core/api'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockApiPost = vi.fn()
const mockApiPut = vi.fn()
const mockApiGet = vi.fn()
const mockShowToast = vi.fn()
let readOnlyProfiles = new Set<number>()

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiPost: (...args: unknown[]) => mockApiPost(...args),
    apiPut: (...args: unknown[]) => mockApiPut(...args),
    apiGet: (...args: unknown[]) => mockApiGet(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    rowIsReadOnly: (id: number | null | undefined) => readOnlyProfiles.has(Number(id)),
  }
})

import { missedStillAsks } from '../../dashboardRedesign/activityStore'
import MissedPaymentPrompt from '../MissedPayment'
import type { MissedBill } from '../MissedPayment'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  readOnlyProfiles = new Set()
  mockApiPost.mockResolvedValue({ ok: true, paymentId: 91 })
  mockApiPut.mockResolvedValue({ ok: true })
  mockApiGet.mockResolvedValue({
    occurrence: '2027-01-10',
    window: { from: '2026-12-31', to: '2027-01-20' },
    // A profile that doesn't import: Mark paid would offer to add the expense.
    imports: false,
    charges: [],
    payments: [],
  })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  mockApiPost.mockReset()
  mockApiPut.mockReset()
  mockApiGet.mockReset()
  mockShowToast.mockReset()
})

function loan(fields: Partial<MissedBill> = {}): MissedBill {
  return {
    id: 7,
    name: 'Example Home Loan',
    amount: 640,
    type: 'bill',
    frequency: 'monthly',
    due_date: '2026-10-10',
    profile_id: 3,
    missed_payment: {
      state: 'missed',
      occurrence: '2027-01-10',
      misses: 1,
      since: '2026-12-10',
      imports: true,
    },
    ...fields,
  }
}

function streaming(fields: Partial<MissedBill> = {}): MissedBill {
  return loan({
    id: 8,
    name: 'Example Streaming',
    amount: 9.99,
    type: 'subscription',
    missed_payment: {
      state: 'missed',
      occurrence: '2027-01-10',
      misses: 1,
      since: '2026-10-08',
      imports: true,
    },
    ...fields,
  })
}

const testId = (id: string) => host.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function mount(bill: MissedBill, onChanged = vi.fn()) {
  dispose = render(
    () => <MissedPaymentPrompt bill={bill} today="2027-01-18" onChanged={onChanged} />,
    host
  )
  return onChanged
}

describe('the words', () => {
  const missed = (occurrence: string, since: string | null = null) => ({ occurrence, since })

  it('asks a bill or loan payment whether it was paid, in its own period', () => {
    expect(missedQuestion(loan(), missed('2027-01-10'), '2027-01-18')).toBe(
      "Did you pay Example Home Loan this month? The payment due 10 Jan hasn't shown up."
    )
    expect(missedQuestion(loan(), missed('2026-12-30'), '2027-01-04')).toBe(
      "Did you pay Example Home Loan last month? The payment due 30 Dec hasn't shown up."
    )
    expect(missedQuestion(loan({ frequency: 'yearly' }), missed('2027-01-10'), '2027-01-21')).toBe(
      "Did you pay Example Home Loan this year? The payment due 10 Jan hasn't shown up."
    )
    expect(missedQuestion(loan({ frequency: 'weekly' }), missed('2027-01-11'), '2027-01-15')).toBe(
      "Did you pay Example Home Loan this week? The payment due 11 Jan hasn't shown up."
    )
    expect(
      missedQuestion(loan({ frequency: 'biweekly' }), missed('2027-01-11'), '2027-01-15')
    ).toBe("Did you pay Example Home Loan? The payment due 11 Jan hasn't shown up.")
  })

  it('says "last month" only for the month before, and no period further back', () => {
    expect(missedQuestion(loan(), missed('2026-11-30'), '2027-01-02')).toBe(
      "Did you pay Example Home Loan? The payment due 30 Nov hasn't shown up."
    )
    expect(missedQuestion(loan(), missed('2026-12-30'), '2027-01-02')).toBe(
      "Did you pay Example Home Loan last month? The payment due 30 Dec hasn't shown up."
    )
    expect(missedQuestion(loan({ frequency: 'yearly' }), missed('2025-12-28'), '2027-01-08')).toBe(
      "Did you pay Example Home Loan? The payment due 28 Dec hasn't shown up."
    )
    expect(missedQuestion(loan({ frequency: 'weekly' }), missed('2027-01-01'), '2027-01-20')).toBe(
      "Did you pay Example Home Loan? The payment due 1 Jan hasn't shown up."
    )
  })

  it('asks a subscription whether it was cancelled, from the day it was last paid', () => {
    expect(missedQuestion(streaming(), missed('2027-01-10', '2026-10-08'), '2027-01-18')).toBe(
      'No Example Streaming charge since 8 Oct. Did you cancel it?'
    )
    expect(missedQuestion(streaming(), missed('2027-01-10'), '2027-01-18')).toBe(
      "The Example Streaming charge due 10 Jan hasn't shown up. Did you cancel it?"
    )
  })

  it('advises a standing order two days before the due day', () => {
    expect(standingOrderAdvice(loan(), '2027-01-10')).toBe(
      'Ask your bank for a standing order on the 8th, two days before the payment is due. The bank pays it every month, and your next import shows it here.'
    )
    expect(standingOrderAdvice(loan(), '2027-01-03')).toContain('on the 1st,')
    expect(standingOrderAdvice(loan(), '2027-02-13')).toContain('on the 11th,')
    expect(standingOrderAdvice(loan(), '2027-02-24')).toContain('on the 22nd,')
    // Monday 11 Jan: the Saturday before.
    expect(standingOrderAdvice(loan({ frequency: 'weekly' }), '2027-01-11')).toBe(
      'Ask your bank for a standing order on Saturdays, two days before the payment is due. The bank pays it every week, and your next import shows it here.'
    )
    expect(standingOrderAdvice(loan({ frequency: 'yearly' }), '2027-01-10')).toContain(
      'on 8 Jan, two days before the payment is due. The bank pays it every year'
    )
    expect(standingOrderAdvice(loan({ frequency: 'daily' }), '2027-01-10')).toBeNull()
    // A profile that doesn't import has no next import to show it.
    expect(standingOrderAdvice(loan(), '2027-01-10', false)).toBe(
      'Ask your bank for a standing order on the 8th, two days before the payment is due. The bank pays it every month.'
    )
    expect(WAITING_FOR_IMPORT).toBe('Waiting for your next import')
  })
})

describe('a bill or loan payment', () => {
  it('shows the question with Link a transaction, Paid outside the app and Set up a standing order', () => {
    mount(loan())
    expect(testId('missed-question')?.textContent).toBe(
      "Did you pay Example Home Loan this month? The payment due 10 Jan hasn't shown up."
    )
    expect(
      [...host.querySelectorAll('[data-test-id="missed-payment"] button')].map((b) => b.textContent)
    ).toEqual(['Link a transaction', 'Paid outside the app', 'Set up a standing order'])
    expect(testId('missed-stop-tracking')).toBeNull()
  })

  it("Paid outside the app files a payment under the missed date, in the bill's profile", async () => {
    const changed = mount(loan())
    testId('missed-paid-outside')!.click()
    await flush()
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { kind: 'outside', occurrence: '2027-01-10' },
      { profileId: 3 }
    )
    expect(changed).toHaveBeenCalled()
  })

  it("Link a transaction opens the sheet on the missed date, read from the bill's profile", async () => {
    mount(loan())
    testId('missed-link')!.click()
    await flush()
    expect(mockApiGet).toHaveBeenCalledWith(
      '/api/bills/7/payments?occurrence=2027-01-10',
      'active',
      { profileId: 3 }
    )
    expect(document.querySelector('#mark-paid-heading')?.textContent).toBe('Link a transaction')
    // The sheet's own Paid outside the app files under the missed date too, never an expense.
    expect(document.querySelector('[data-test-id="mark-paid-add-expense"]')).toBeNull()
    document.querySelector<HTMLButtonElement>('[data-test-id="mark-paid-outside"]')!.click()
    await flush()
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { kind: 'outside', occurrence: '2027-01-10' },
      { profileId: 3 }
    )
  })

  it("leaves the import out of the advice on a profile that doesn't import", () => {
    mount(
      loan({
        missed_payment: {
          state: 'missed',
          occurrence: '2027-01-10',
          misses: 1,
          since: null,
          imports: false,
        },
      })
    )
    testId('missed-standing-order')!.click()
    expect(testId('missed-standing-order-advice')?.textContent).toBe(
      'Ask your bank for a standing order on the 8th, two days before the payment is due. The bank pays it every month.'
    )
  })

  it('Set up a standing order shows the advice and writes nothing', () => {
    mount(loan())
    expect(testId('missed-standing-order-advice')).toBeNull()
    testId('missed-standing-order')!.click()
    expect(testId('missed-standing-order-advice')?.textContent).toContain(
      'Ask your bank for a standing order on the 8th'
    )
    expect(mockApiPost).not.toHaveBeenCalled()
    expect(mockApiPut).not.toHaveBeenCalled()
  })
})

describe('a subscription', () => {
  it('asks whether it was cancelled, with Stop tracking, Link a transaction and Still paying', () => {
    mount(streaming())
    expect(testId('missed-question')?.textContent).toBe(
      'No Example Streaming charge since 8 Oct. Did you cancel it?'
    )
    expect(
      [...host.querySelectorAll('[data-test-id="missed-payment"] button')].map((b) => b.textContent)
    ).toEqual(['Stop tracking', 'Link a transaction', 'Still paying'])
  })

  it("Stop tracking pauses the bill in its own profile, as the bill's Pause does", async () => {
    const changed = mount(streaming())
    testId('missed-stop-tracking')!.click()
    await flush()
    expect(mockApiPut).toHaveBeenCalledWith('/api/bills/8', { is_active: 0 }, { profileId: 3 })
    expect(changed).toHaveBeenCalled()
  })

  it('Still paying answers this date only, with no payment', () => {
    const bill = streaming()
    const changed = mount(bill)
    expect(missedStillAsks(bill)).toBe(true)
    testId('missed-still-paying')!.click()
    expect(missedStillAsks(bill)).toBe(false)
    expect(changed).toHaveBeenCalled()
    expect(mockApiPost).not.toHaveBeenCalled()
    expect(mockApiPut).not.toHaveBeenCalled()
    // The next date asks again.
    expect(
      missedStillAsks(
        streaming({
          missed_payment: {
            state: 'missed',
            occurrence: '2027-02-10',
            misses: 2,
            since: '2026-10-08',
            imports: true,
          },
        })
      )
    ).toBe(true)
  })
})

describe("in Activity's row", () => {
  /** Drawn as in Activity: in a panel that is a dialog, where the menu opens too. */
  function mountCompact(bill: MissedBill, onChanged = vi.fn()) {
    dispose = render(
      () => (
        <div role="dialog" aria-label="Activity">
          <MissedPaymentPrompt bill={bill} today="2027-01-18" onChanged={onChanged} compact />
        </div>
      ),
      host
    )
    return onChanged
  }
  const said = (query: string) =>
    [...host.querySelectorAll<HTMLElement>(query)].map(
      (el) => el.getAttribute('aria-label') ?? el.textContent
    )
  const inSight = () => said('[data-test-id="missed-payment"] button')
  const dots = () => testId('missed-more')!
  const items = () => said('[role="dialog"] [role="menuitem"]')

  it('keeps one answer of a bill in sight, and the other two behind three dots', () => {
    mountCompact(loan())
    // The row says the question itself.
    expect(testId('missed-question')).toBeNull()
    expect(inSight()).toEqual(['Link a transaction', 'More for Example Home Loan'])
    dots().click()
    expect(items()).toEqual(['Paid outside the app', 'Set up a standing order'])
  })

  it('pays the missed date from the menu as its button does', async () => {
    const changed = mountCompact(loan())
    dots().click()
    testId('missed-paid-outside')!.click()
    await flush()
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { kind: 'outside', occurrence: '2027-01-10' },
      { profileId: 3 }
    )
    expect(changed).toHaveBeenCalled()
  })

  it('shows the standing-order advice from the menu, where the focus goes to read it', () => {
    mountCompact(loan())
    dots().click()
    testId('missed-standing-order')!.click()
    const advice = testId('missed-standing-order-advice')
    expect(advice?.textContent).toContain('Ask your bank for a standing order on the 8th')
    expect(document.activeElement).toBe(advice)
    expect(mockApiPost).not.toHaveBeenCalled()
    dots().click()
    testId('missed-standing-order')!.click()
    expect(testId('missed-standing-order-advice')).toBeNull()
  })

  it('keeps both answers of a subscription in sight, and links behind the dots', async () => {
    mountCompact(streaming())
    expect(inSight()).toEqual(['Stop tracking', 'Still paying', 'More for Example Streaming'])
    dots().click()
    expect(items()).toEqual(['Link a transaction'])
    testId('missed-link')!.click()
    await flush()
    expect(document.querySelector('#mark-paid-heading')?.textContent).toBe('Link a transaction')
  })

  it('has no dots with nothing behind them', () => {
    readOnlyProfiles = new Set([3])
    mountCompact(loan())
    expect(inSight()).toEqual(['Set up a standing order'])
    expect(testId('missed-more')).toBeNull()
  })
})

describe('a profile shared as View only or Totals only', () => {
  it('sees the question, and no write buttons', () => {
    readOnlyProfiles = new Set([3])
    mount(streaming())
    expect(testId('missed-question')).not.toBeNull()
    expect(host.querySelectorAll('[data-test-id="missed-payment"] button')).toHaveLength(0)
    dispose?.()
    host.innerHTML = ''
    mount(loan())
    expect(
      [...host.querySelectorAll('[data-test-id="missed-payment"] button')].map((b) => b.textContent)
    ).toEqual(['Set up a standing order'])
  })
})
