/** The goal editor sends only what the person changed, compared with the values it opened with. */
import { createRoot } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockApiPut = vi.fn()

vi.mock('../../core/api', () => ({
  apiPut: (...args: unknown[]) => mockApiPut(...args) as unknown,
  apiPost: vi.fn(),
  formatCurrency: (n: number) => String(n),
  showToast: vi.fn(),
}))

import { createGoalForm } from '../goalForm'

const goal = {
  id: 4,
  profile_id: 3,
  name: 'New bike',
  target_amount: 900,
  monthly_contribution: 75,
  target_date: '2027-06-01',
  category_id: 8,
  tracking_start_date: null,
}

describe('createGoalForm edit', () => {
  beforeEach(() => {
    mockApiPut.mockReset().mockResolvedValue({ ok: true })
  })

  it('sends only the target when only the target changed', async () => {
    const form = createRoot(() => createGoalForm({ onSaved: () => {} }))
    form.open(goal)
    form.set('target_amount', '1100')
    await form.submit()
    // To the goal's own profile, which a household view need not have active.
    expect(mockApiPut).toHaveBeenCalledWith(
      '/api/savings-goals/4',
      { target_amount: 1100 },
      { profileId: 3 }
    )
  })

  it('sends no request when nothing changed', async () => {
    const form = createRoot(() => createGoalForm({ onSaved: () => {} }))
    form.open(goal)
    await form.submit()
    expect(mockApiPut).not.toHaveBeenCalled()
  })
})
