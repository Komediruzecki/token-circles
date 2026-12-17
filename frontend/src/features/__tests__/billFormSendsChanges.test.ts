/**
 * The bill editor sends only what the person changed, compared with the values it opened with.
 *
 * Two tabs: this one opened the editor with the due date it loaded, another tab then moved the
 * due date. Saving a new amount here must not send the old due date back.
 */
import { createRoot } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockApiPut = vi.fn()
const mockApiPost = vi.fn()

vi.mock('../../core/api', () => ({
  apiPut: (...args: unknown[]) => mockApiPut(...args) as unknown,
  apiPost: (...args: unknown[]) => mockApiPost(...args) as unknown,
  showToast: vi.fn(),
}))

import { createBillForm } from '../billForm'

const bill = {
  id: 7,
  name: 'Streaming',
  amount: 12.99,
  due_date: '2026-08-15',
  category_id: 3,
  frequency: 'monthly',
  type: 'subscription' as const,
  autopay: 1,
  // Another profile's bill, as a household view lists it: an edit goes to that profile.
  profile_id: 4,
}

function editor() {
  return createRoot(() => createBillForm({ onSaved: () => {} }))
}

describe('createBillForm edit', () => {
  beforeEach(() => {
    mockApiPut.mockReset().mockResolvedValue({ ok: true })
    mockApiPost.mockReset().mockResolvedValue({ id: 1 })
  })

  it('sends only the amount when only the amount changed', async () => {
    const form = editor()
    form.open(bill)
    form.set('amount', '14.99')
    await form.submit()
    expect(mockApiPut).toHaveBeenCalledTimes(1)
    expect(mockApiPut).toHaveBeenCalledWith('/api/bills/7', { amount: 14.99 }, { profileId: 4 })
  })

  it('sends only the due date when only the due date changed', async () => {
    const form = editor()
    form.open(bill)
    form.set('due_date', '2026-09-01')
    await form.submit()
    expect(mockApiPut).toHaveBeenCalledWith(
      '/api/bills/7',
      { dueDate: '2026-09-01' },
      { profileId: 4 }
    )
  })

  it('sends no request when nothing changed', async () => {
    const form = editor()
    form.open(bill)
    await form.submit()
    expect(mockApiPut).not.toHaveBeenCalled()
  })

  it('still sends every field for a new bill', async () => {
    const form = editor()
    form.open(null, 'bill')
    form.set('name', 'Water')
    form.set('amount', '30')
    form.set('due_date', '2026-08-01')
    await form.submit()
    expect(mockApiPost).toHaveBeenCalledWith('/api/bills', {
      name: 'Water',
      amount: 30,
      dueDate: '2026-08-01',
      category_id: null,
      frequency: 'monthly',
      autopay: false,
      type: 'bill',
    })
  })
})
