/**
 * Payments to check (PaymentsToCheck.tsx), above the Bills list: the charges the matcher would not
 * count on its own, each with its question and two answers that go to the bill's own profile.
 * Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockApiHouseholdGet = vi.fn()
const mockApiPost = vi.fn()
const mockShowToast = vi.fn()
let mockReadOnly = false

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }
})

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    gatedSource: (_page: string, source: () => unknown) => source,
    usePageActive: () => () => true,
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, rowIsReadOnly: () => mockReadOnly }
})

import { formatCurrency } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import PaymentsToCheck from '../PaymentsToCheck'
import type { CheckReason, PaymentToCheck } from '../../../../../shared/billMatcher'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  localStorage.setItem('localCurrency', 'EUR')
  mockReadOnly = false
  mockApiPost.mockResolvedValue({ ok: true, paymentId: 91, transactionId: 41 })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  mockApiHouseholdGet.mockReset()
  mockApiPost.mockReset()
  mockShowToast.mockReset()
})

function check(reason: CheckReason, fields: Partial<PaymentToCheck> = {}): PaymentToCheck {
  return {
    bill_id: 7,
    bill_name: 'Example Streaming',
    profile_id: 3,
    occurrence: '2026-11-15',
    transaction_id: 41,
    reason,
    amount: 14.99,
    expected: 9.99,
    charge: {
      id: 41,
      date: '2026-11-14',
      description: 'EXAMPLE STREAMING 4411',
      beneficiary: null,
      payor: null,
      amount: 14.99,
      currency: 'EUR',
      amount_local: 14.99,
      account_id: null,
    },
    ...fields,
  }
}

function mount(checks: PaymentToCheck[], autopay: unknown[] = []) {
  mockApiHouseholdGet.mockImplementation(async (url: string) =>
    url === '/api/bills/payments-to-check' ? { checks, autopay } : []
  )
  dispose = render(() => <PaymentsToCheck />, host)
}

const items = () => Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="payment-check"]'))
const text = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim()
const button = (item: HTMLElement, id: string) =>
  item.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)!

async function shown(count: number): Promise<HTMLElement[]> {
  await vi.waitFor(() => {
    expect(items()).toHaveLength(count)
  })
  return items()
}

const euro = (value: number) => formatCurrency(value, 'EUR')

describe('Payments to check', () => {
  it('asks each kind of question, with the charge in a line', async () => {
    mount([
      check('amount'),
      check('account', { bill_id: 8, bill_name: 'Example Music' }),
      check('tie', { bill_id: 9, bill_name: 'Rent' }),
      check('replaces', {
        bill_id: 10,
        bill_name: 'Water',
        payment_id: 55,
        paid_date: '2026-11-12',
      }),
    ])
    const [amount, account, tie, replaces] = await shown(4)

    expect(host.querySelector('[data-test-id="payments-to-check"] h2')!.textContent).toBe(
      'Payments to check'
    )
    expect(text(amount!)).toContain(`14 Nov · EXAMPLE STREAMING · ${euro(14.99)}`)
    expect(text(amount!)).toContain(
      `Is this your Example Streaming payment? ${euro(14.99)} instead of ${euro(9.99)}.`
    )
    expect(text(account!)).toContain("Is this your Example Music payment? It's on another account.")
    expect(text(tie!)).toContain('Is this your Rent payment? It fits another bill too.')
    expect(text(replaces!)).toContain(
      "Your bank's charge for Water is here. Remove the payment you marked by hand on 12 Nov?"
    )
    for (const item of [amount!, account!, tie!]) {
      expect(button(item, 'payment-check-pay').textContent).toBe('Mark paid')
      expect(button(item, 'payment-check-decline').textContent).toBe('Not this one')
    }
    expect(button(replaces!, 'payment-check-pay').textContent).toBe('Remove mine')
    expect(button(replaces!, 'payment-check-decline').textContent).toBe('Keep both')
  })

  it("Mark paid links the charge in the bill's profile, and the item goes", async () => {
    mount([check('amount')])
    const [item] = await shown(1)
    button(item!, 'payment-check-pay').click()

    await vi.waitFor(() => {
      expect(items()).toHaveLength(0)
    })
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { transactionId: 41 },
      { profileId: 3 }
    )
    expect(host.querySelector('[data-test-id="payments-to-check"]')).toBeNull()
  })

  it('Remove mine names the payment the charge replaces', async () => {
    mount([check('replaces', { payment_id: 55, paid_date: '2026-11-12' })])
    const [item] = await shown(1)
    button(item!, 'payment-check-pay').click()

    await vi.waitFor(() => {
      expect(items()).toHaveLength(0)
    })
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { transactionId: 41, replaces: 55 },
      { profileId: 3 }
    )
  })

  // Remove mine deleted the expense the app recorded: undoing the link would not bring it back.
  it('Remove mine says so in a toast with no Undo, and Mark paid still offers Undo', async () => {
    mount([
      check('replaces', { payment_id: 55, paid_date: '2026-11-12' }),
      check('amount', { bill_id: 8, bill_name: 'Example Music', transaction_id: 42 }),
    ])
    const [replaces, amount] = await shown(2)
    button(replaces!, 'payment-check-pay').click()
    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledTimes(1)
    })
    const [, , removed] = mockShowToast.mock.calls[0]!
    expect(removed).not.toHaveProperty('action')
    expect(mockShowToast.mock.calls[0]![0]).toBe(
      'Removed your payment. The bank\'s charge pays "Example Streaming".'
    )

    button(amount!, 'payment-check-pay').click()
    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledTimes(2)
    })
    expect(mockShowToast.mock.calls[1]).toEqual([
      'Marked "Example Music" paid.',
      'success',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }),
    ])
  })

  it('asks whether to replace the payment autopay recorded, naming both amounts', async () => {
    mount([
      check('replaces', { payment_id: 56, paid_date: '2026-11-15', payment_kind: 'autopay' }),
      check('replaces', {
        bill_id: 11,
        bill_name: 'Example Music',
        amount: 9.99,
        payment_id: 57,
        paid_date: '2026-11-15',
        payment_kind: 'autopay',
      }),
    ])
    const [pricier, sameAmount] = await shown(2)
    expect(text(pricier!)).toContain(
      `Your bank's charge for Example Streaming is ${euro(14.99)}, not ${euro(9.99)}. Replace the payment the app recorded?`
    )
    // Asked for its account, not its amount: the amounts read the same.
    expect(text(sameAmount!)).toContain(
      "Your bank's charge for Example Music is here. Replace the payment the app recorded?"
    )
    expect(button(pricier!, 'payment-check-pay').textContent).toBe('Replace')
    expect(button(pricier!, 'payment-check-decline').textContent).toBe('Keep both')

    button(pricier!, 'payment-check-pay').click()
    await vi.waitFor(() => {
      expect(items()).toHaveLength(1)
    })
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/7/mark-paid',
      { transactionId: 41, replaces: 56 },
      { profileId: 3 }
    )
  })

  it.each([
    ['amount', 'Not this one'],
    ['replaces', 'Keep both'],
  ] as const)(
    "%s: %s says the charge is not the bill's, and the item goes",
    async (reason, label) => {
      mount([check(reason, { payment_id: 55, paid_date: '2026-11-12' })])
      const [item] = await shown(1)
      const decline = button(item!, 'payment-check-decline')
      expect(decline.textContent).toBe(label)
      decline.click()

      await vi.waitFor(() => {
        expect(items()).toHaveLength(0)
      })
      expect(mockApiPost).toHaveBeenCalledWith(
        '/api/bills/7/not-this-one',
        { transactionId: 41 },
        { profileId: 3 }
      )
    }
  )

  it('asks whether autopay paid a date no import covers, and one tap adds the payment', async () => {
    mount(
      [],
      [
        {
          bill_id: 12,
          bill_name: 'Example Insurance',
          profile_id: 3,
          occurrence: '2026-10-01',
          amount: 9.99,
        },
        {
          bill_id: 13,
          bill_name: 'Example Domain',
          profile_id: 3,
          occurrence: '2026-10-01',
          amount: 15,
        },
      ]
    )
    const [insurance, domain] = await shown(2)
    expect(text(insurance!)).toContain(`1 Oct · Example Insurance · ${euro(9.99)}`)
    expect(text(insurance!)).toContain(
      'No import covers 1 Oct yet. Did your bank pay Example Insurance?'
    )
    expect(button(insurance!, 'payment-check-pay').textContent).toBe('Add payment')
    expect(button(insurance!, 'payment-check-decline').textContent).toBe('Not paid')

    button(insurance!, 'payment-check-pay').click()
    await shown(1)
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/12/autopay',
      { occurrence: '2026-10-01', add: true },
      { profileId: 3 }
    )
    button(domain!, 'payment-check-decline').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="payments-to-check"]')).toBeNull()
    })
    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/bills/13/autopay',
      { occurrence: '2026-10-01', add: false },
      { profileId: 3 }
    )
  })

  it('the newest question says how many more dates have no import or payment', async () => {
    mount(
      [],
      [
        {
          bill_id: 14,
          bill_name: 'Example Parking',
          profile_id: 3,
          occurrence: '2026-11-30',
          amount: 2,
          more: 4,
        },
        {
          bill_id: 14,
          bill_name: 'Example Parking',
          profile_id: 3,
          occurrence: '2026-11-29',
          amount: 2,
        },
        {
          bill_id: 15,
          bill_name: 'Example Wash',
          profile_id: 3,
          occurrence: '2026-11-30',
          amount: 6,
          more: 1,
        },
      ]
    )
    const [newest, older, single] = await shown(3)
    expect(text(newest!)).toContain('4 earlier dates have no import or payment either.')
    expect(newest!.querySelector('[data-test-id="payment-check-more"]')).not.toBeNull()
    expect(older!.querySelector('[data-test-id="payment-check-more"]')).toBeNull()
    expect(text(single!)).toContain('1 earlier date has no import or payment either.')
  })

  it("offers the answers on a bill's oldest question only, as autopay takes them in order", async () => {
    mount(
      [],
      [
        {
          bill_id: 16,
          bill_name: 'Example Gym',
          profile_id: 3,
          occurrence: '2026-10-01',
          amount: 30,
        },
        {
          bill_id: 16,
          bill_name: 'Example Gym',
          profile_id: 3,
          occurrence: '2026-11-01',
          amount: 30,
        },
        {
          bill_id: 17,
          bill_name: 'Example Wash',
          profile_id: 3,
          occurrence: '2026-11-01',
          amount: 6,
        },
      ]
    )
    const [oldest, later, other] = await shown(3)
    expect(oldest!.querySelector('[data-test-id="payment-check-pay"]')).not.toBeNull()
    expect(later!.querySelector('[data-test-id="payment-check-pay"]')).toBeNull()
    expect(other!.querySelector('[data-test-id="payment-check-pay"]')).not.toBeNull()
  })

  it('a refused answer says why in a toast, and keeps the item', async () => {
    mockApiPost.mockRejectedValue(
      new ApiError(
        409,
        "That charge isn't in this bill's profile.",
        {},
        '/api/bills/7/not-this-one'
      )
    )
    mount([check('amount')])
    const [item] = await shown(1)
    button(item!, 'payment-check-decline').click()

    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        "That charge isn't in this bill's profile.",
        'error'
      )
    })
    expect(items()).toHaveLength(1)
  })

  it('a profile the person may only view offers no answers', async () => {
    mockReadOnly = true
    mount([check('amount')])
    const [item] = await shown(1)
    expect(item!.querySelector('button')).toBeNull()
  })

  it('shows nothing when there is nothing to check', async () => {
    mount([])
    await vi.waitFor(() => {
      expect(mockApiHouseholdGet).toHaveBeenCalledWith('/api/bills/payments-to-check')
    })
    expect(host.querySelector('[data-test-id="payments-to-check"]')).toBeNull()
  })
})
