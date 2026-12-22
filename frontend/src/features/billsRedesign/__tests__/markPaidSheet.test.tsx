/**
 * Mark paid's sheet (MarkPaidSheet.tsx). Mark paid added an expense every time, so a bill whose
 * bank charge was already imported counted twice. The sheet asks first: which charge near the date
 * paid it, linked with no new expense; or, with none, that it was paid outside the app, which adds
 * the expense only when the person asks, ticked by default in a profile that doesn't import.
 * Invented names and amounts.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import MarkPaidSheet from '../MarkPaidSheet'
import type { BillCharge, BillPaymentsAnswer } from '../../../../../shared/billPayments'
import type { MarkPaidBody } from '../../billPayment'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  localStorage.setItem('localCurrency', 'EUR')
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.mocked(apiGet).mockReset()
})

function charge(id: number, date: string, description: string, amount = 9.99): BillCharge {
  return {
    id,
    date,
    description,
    beneficiary: '',
    payor: '',
    amount,
    currency: 'EUR',
    amount_local: amount,
    account_id: null,
  }
}

function answer(fields: Partial<BillPaymentsAnswer> = {}): BillPaymentsAnswer {
  return {
    occurrence: '2026-11-15',
    window: { from: '2026-11-05', to: '2026-11-25' },
    imports: true,
    charges: [],
    payments: [],
    ...fields,
  }
}

function mount(reply: BillPaymentsAnswer | Error) {
  vi.mocked(apiGet).mockImplementation(async () => {
    if (reply instanceof Error) throw reply
    return reply
  })
  const paid: MarkPaidBody[] = []
  const gone = vi.fn()
  const closed = vi.fn()
  dispose = render(
    () => (
      <MarkPaidSheet
        bill={{ id: 7, name: 'Example Streaming', amount: 9.99, profile_id: 3 }}
        onClose={closed}
        onPay={(body) => paid.push(body)}
        onGone={gone}
      />
    ),
    host
  )
  return { paid, gone, closed }
}

const find = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const charges = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="mark-paid-charge"]')).map((row) =>
    row.textContent!.replace(/\s+/g, ' ').trim()
  )
const radio = (index: number) =>
  host.querySelectorAll<HTMLInputElement>('[data-test-id="mark-paid-charge"] input')[index]!

async function read(): Promise<void> {
  await vi.waitFor(() => {
    expect(find('mark-paid-loading')).toBeNull()
    // From the profile that owns the bill, which a household view need not have active.
    expect(apiGet).toHaveBeenCalledWith('/api/bills/7/payments', 'active', { profileId: 3 })
  })
}

describe('Mark paid, with charges near the date', () => {
  const near = charge(11, '2026-11-14', 'EXAMPLE STREAMING 4411')
  const grocer = charge(12, '2026-11-16', 'CORNER GROCER')
  const far = charge(13, '2026-11-07', 'Example Streaming Ltd', 10.4)

  it('offers the charges whose payee names the bill, nearest first, and links the nearest', async () => {
    const { paid } = mount(answer({ charges: [near, grocer, far] }))
    await read()

    expect(host.textContent).toContain('Which charge paid it?')
    expect(charges()).toHaveLength(2)
    expect(charges()[0]).toContain('EXAMPLE STREAMING')
    expect(charges()[1]).toContain('Example Streaming Ltd')
    expect(radio(0).checked).toBe(true)

    find('mark-paid-link')!.click()
    expect(paid).toEqual([{ transactionId: 11 }])
  })

  it('links the charge picked, at whatever amount', async () => {
    const { paid } = mount(answer({ charges: [near, grocer, far] }))
    await read()
    radio(1).click()
    find('mark-paid-link')!.click()
    expect(paid).toEqual([{ transactionId: 13 }])
  })

  it('shows the other charges near the date when asked, for a payee the bank writes its own way', async () => {
    const { paid } = mount(answer({ charges: [near, grocer, far] }))
    await read()
    expect(find('mark-paid-others')!.textContent).toBe('Show 1 other charge near the date')

    find('mark-paid-others')!.click()

    expect(charges()).toHaveLength(3)
    expect(find('mark-paid-others')).toBeNull()
    radio(2).click()
    find('mark-paid-link')!.click()
    expect(paid).toEqual([{ transactionId: 12 }])
  })

  it('still records it as paid outside the app when none of them is the one', async () => {
    const { paid } = mount(answer({ charges: [near] }))
    await read()
    find('mark-paid-outside')!.click()
    expect(paid).toEqual([{ kind: 'outside' }])
  })
})

describe('Mark paid, with no charge near the date', () => {
  it('says so, and records it as paid outside the app with no expense in a profile that imports', async () => {
    const { paid } = mount(answer({ charges: [charge(12, '2026-11-16', 'CORNER GROCER')] }))
    await read()

    expect(find('mark-paid-none')!.textContent).toBe('No matching charge yet.')
    expect(find('mark-paid-link')).toBeNull()
    expect(find('mark-paid-add-expense')).toBeNull()
    find('mark-paid-outside')!.click()
    expect(paid).toEqual([{ kind: 'outside' }])
  })

  it('adds the expense too in a profile that does not import, unless the box is cleared', async () => {
    const first = mount(answer({ imports: false }))
    await read()
    const box = find('mark-paid-add-expense') as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(box.closest('label')!.textContent).toContain('Also add it to my transactions')
    find('mark-paid-outside')!.click()
    expect(first.paid).toEqual([{ kind: 'recorded' }])

    box.click()
    expect(box.checked).toBe(false)
    find('mark-paid-outside')!.click()
    expect(first.paid).toEqual([{ kind: 'recorded' }, { kind: 'outside' }])
  })
})

describe("Mark paid, before the bank's charge arrives", () => {
  const LATER = "If your bank's charge arrives later, it takes this one's place."

  it('says a payment made outside the app gives way to the charge when it comes', async () => {
    mount(answer())
    await read()
    expect(find('mark-paid-outside-note')!.textContent!.trim()).toBe(LATER)
  })

  it('says nothing of the sort while the app is to add the expense itself', async () => {
    mount(answer({ imports: false }))
    await read()
    expect(find('mark-paid-outside-note')).toBeNull()
    ;(find('mark-paid-add-expense') as HTMLInputElement).click()
    expect(find('mark-paid-outside-note')!.textContent!.trim()).toBe(LATER)
  })
})

describe('Mark paid, while its charges are read', () => {
  it('opens over its page, which stays on screen behind it', () => {
    vi.mocked(apiGet).mockReturnValue(new Promise(() => {}))
    dispose = render(
      () => (
        <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
          <p data-test-id="page-behind">Recurring</p>
          <MarkPaidSheet
            bill={{ id: 7, name: 'Example Streaming', amount: 9.99, profile_id: 3 }}
            onClose={() => {}}
            onPay={() => {}}
            onGone={() => {}}
          />
        </Suspense>
      ),
      host
    )
    expect(find('page-loader')).toBeNull()
    expect(find('page-behind')).not.toBeNull()
    expect(find('mark-paid-loading')!.textContent!.trim()).toBe('Looking for its charge...')
  })
})

describe('Mark paid, when the bill moved on elsewhere', () => {
  it('says a bill paid in another tab is paid already, and offers no payment', async () => {
    mount(answer({ occurrence: null, window: null }))
    await read()
    expect(find('mark-paid-already')!.textContent).toBe('Already paid for this period.')
    expect(find('mark-paid-outside')).toBeNull()
    expect(find('mark-paid-link')).toBeNull()
  })

  it('hands a bill deleted elsewhere back to the page', async () => {
    const { gone } = mount(new ApiError(404, 'Bill not found'))
    await vi.waitFor(() => {
      expect(gone).toHaveBeenCalledTimes(1)
    })
  })

  it('keeps Paid outside the app when the charges cannot be read', async () => {
    const { paid } = mount(new ApiError(503, 'Service unavailable'))
    await vi.waitFor(() => {
      expect(find('mark-paid-error')).not.toBeNull()
    })
    find('mark-paid-outside')!.click()
    expect(paid).toEqual([{ kind: 'outside' }])
  })
})
