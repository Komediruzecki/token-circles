/**
 * Missed payments in Activity (activityStore.ts, ActivityPanel.tsx): one item for each missed date
 * under "Needs you", dismissed per date as bill items are; the standing-order advice once by itself
 * after a bill's second miss, never for a subscription; and the actions, sent to the bill's own
 * profile. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'
import type * as ProfileAccessModule from '../../../core/profileAccess'
import type * as Models from '../../../types/models'

const mockApiPost = vi.fn()

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return { ...actual, unlocks: () => [], snapshot: () => null }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, activeIsTotalsOnly: () => false, rowIsReadOnly: () => false }
})

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: async () => ({ alerts: [] }),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
  }
})

import { api } from '../../../core/api'
import ActivityPanel from '../ActivityPanel'
import {
  answerStillPaying,
  dismissActivityItem,
  getActivityItems,
  missedBills,
  refreshActivityFeeds,
  resetActivityStore,
} from '../activityStore'

const TODAY = '2027-01-18'

function bill(fields: Partial<Models.Bill> = {}): Models.Bill {
  return {
    id: 7,
    name: 'Example Home Loan',
    amount: 640,
    due_date: '2026-10-10',
    category_id: null,
    recurring: true,
    last_paid_date: '2026-12-10',
    next_due_date: '2027-01-10',
    profile_id: 3,
    frequency: 'monthly',
    is_active: 1,
    type: 'bill',
    missed_payment: {
      state: 'missed',
      occurrence: '2027-01-10',
      misses: 1,
      since: '2026-12-10',
      imports: true,
    },
    ...fields,
  } as Models.Bill
}

async function feed(bills: Models.Bill[]) {
  vi.spyOn(api, 'getBills').mockResolvedValue(bills)
  await refreshActivityFeeds()
}

const ofKind = (kind: string) => getActivityItems(TODAY).filter((item) => item.kind === kind)

let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  document.body.innerHTML = ''
  resetActivityStore()
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([])
  mockApiPost.mockResolvedValue({ ok: true, paymentId: 9 })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  mockApiPost.mockReset()
  document.body.innerHTML = ''
})

describe('a missed payment in Activity', () => {
  it('is one item for the date, asking the question, dismissed per date', async () => {
    await feed([bill()])
    expect(ofKind('missed')).toEqual([
      expect.objectContaining({
        id: 'missed:7:2027-01-10',
        category: 'bills',
        detail: "Did you pay Example Home Loan this month? The payment due 10 Jan hasn't shown up.",
      }),
    ])
    dismissActivityItem('missed:7:2027-01-10')
    expect(ofKind('missed')).toEqual([])
    // The next missed date is a new question.
    await feed([
      bill({
        missed_payment: {
          state: 'missed',
          occurrence: '2027-02-10',
          misses: 2,
          since: '2026-12-10',
          imports: true,
        },
      }),
    ])
    expect(ofKind('missed').map((item) => item.id)).toEqual(['missed:7:2027-02-10'])
  })

  it('asks a subscription whether it was cancelled, and Still paying ends it everywhere', async () => {
    const streaming = bill({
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
    })
    await feed([streaming])
    expect(ofKind('missed')[0]?.detail).toBe(
      'No Example Streaming charge since 8 Oct. Did you cancel it?'
    )
    expect(missedBills().map((b) => b.id)).toEqual([8])
    answerStillPaying(8, '2027-01-10')
    expect(ofKind('missed')).toEqual([])
    expect(missedBills()).toEqual([])
  })

  it('is no item while the import has not reached the date, nor for a paused bill', async () => {
    await feed([
      bill({
        missed_payment: {
          state: 'waiting',
          occurrence: '2027-01-10',
          misses: 0,
          since: null,
          imports: true,
        },
      }),
      bill({ id: 9, is_active: 0 }),
    ])
    expect(ofKind('missed')).toEqual([])
    expect(missedBills()).toEqual([])
  })
})

describe('the standing-order advice', () => {
  const second = (fields: Partial<Models.Bill> = {}) =>
    bill({
      missed_payment: {
        state: 'missed',
        occurrence: '2027-01-10',
        misses: 2,
        since: null,
        imports: true,
      },
      ...fields,
    })

  it('comes once by itself after a second miss, and dismissed it stays gone', async () => {
    await feed([bill()])
    expect(ofKind('standing_order')).toEqual([])
    await feed([second()])
    expect(ofKind('standing_order')).toEqual([
      expect.objectContaining({
        id: 'standing-order:7',
        detail:
          'Ask your bank for a standing order on the 8th, two days before the payment is due. The bank pays it every month, and your next import shows it here.',
      }),
    ])
    dismissActivityItem('standing-order:7')
    await feed([
      second({
        missed_payment: {
          state: 'missed',
          occurrence: '2027-02-10',
          misses: 3,
          since: null,
          imports: true,
        },
      }),
    ])
    expect(ofKind('standing_order')).toEqual([])
    expect(ofKind('missed')).toHaveLength(1)
  })

  it('never comes for a subscription', async () => {
    await feed([second({ type: 'subscription' })])
    expect(ofKind('standing_order')).toEqual([])
  })
})

describe('the Activity panel', () => {
  it("lists it under Needs you, and Paid outside the app goes to the bill's own profile", async () => {
    await feed([bill()])
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} today={TODAY} />,
      host
    )
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="activity-section-needs-you"]')).not.toBeNull()
    })
    const item = host.querySelector('[data-test-id="activity-item-missed:7:2027-01-10"]')!
    expect(item.textContent).toContain(
      "Did you pay Example Home Loan this month? The payment due 10 Jan hasn't shown up."
    )
    // Its question is the item's own line, not said twice.
    expect(item.querySelector('[data-test-id="missed-question"]')).toBeNull()
    item.querySelector<HTMLButtonElement>('[data-test-id="missed-more"]')!.click()
    document.querySelector<HTMLButtonElement>('[data-test-id="missed-paid-outside"]')!.click()
    await vi.waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/api/bills/7/mark-paid',
        { kind: 'outside', occurrence: '2027-01-10' },
        { profileId: 3 }
      )
    })
  })

  it('leaves the focus on the tabs when the answered row goes', async () => {
    await feed([bill()])
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} today={TODAY} />,
      host
    )
    const dots = await vi.waitFor(() => {
      const found = host.querySelector<HTMLButtonElement>('[data-test-id="missed-more"]')
      expect(found).not.toBeNull()
      return found!
    })
    dots.focus()
    dots.click()
    vi.spyOn(api, 'getBills').mockResolvedValue([])
    document.querySelector<HTMLButtonElement>('[data-test-id="missed-paid-outside"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="activity-section-needs-you"]')).toBeNull()
      expect(document.activeElement).toBe(
        host.querySelector('[data-test-id="activity-filter-all"]')
      )
    })
  })

  it('opens the bill it asks about, or the Bills page where that bill may not be changed', async () => {
    window.location.hash = ''
    await feed([bill()])
    const opensBill = vi.fn(() => true)
    const openBill = vi.fn()
    const billEditor = { opensBill, openBill, Dialog: () => null }
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <ActivityPanel
          onClose={() => {}}
          onSelectFocus={() => {}}
          billEditor={billEditor as never}
          today={TODAY}
        />
      ),
      host
    )
    const press = () =>
      host.querySelector<HTMLElement>('[data-test-id="activity-open-missed:7:2027-01-10"]')
    await vi.waitFor(() => {
      expect(press()).not.toBeNull()
    })
    press()!.click()
    expect(openBill).toHaveBeenCalledWith(expect.objectContaining({ id: 7, profile_id: 3 }))
    expect(window.location.hash).toBe('')

    opensBill.mockReturnValue(false)
    press()!.click()
    expect(openBill).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe('#bills')
  })
})
