/**
 * core/pageAdds.ts is plain data and functions, so another client (a phone app) can read the same
 * list: it loads with no UI framework there at all.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('solid-js', () => {
  throw new Error('core/pageAdds.ts reached for solid-js')
})
vi.mock('solid-js/web', () => {
  throw new Error('core/pageAdds.ts reached for solid-js/web')
})

describe('the page adds list', () => {
  it('loads without solid-js', async () => {
    const { PAGE_ADDS, ADD_TRANSACTION, withRuns } = await import('../pageAdds')
    expect(PAGE_ADDS.bills.map((add) => add.label)).toEqual(['Add bill', 'Add subscription'])
    expect(ADD_TRANSACTION.label).toBe('Add transaction')
    expect(withRuns('accounts', { account: () => {} })).toHaveLength(1)
  })
})
