/**
 * Activity, the panel under the bell (ActivityPanel.tsx): what is due stands before the badges, a row
 * is one press to where it leads, and the words every row repeated ("Badge earned:", "View badge")
 * are gone. An entry can be taken away by itself, and the badges all at once with one Clear.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'

const TODAY = '2026-12-14'
const BADGES = [
  { id: 'first-entry', earnedOn: '2026-12-10' },
  { id: 'five-years', earnedOn: '2026-12-01' },
  { id: 'first-budget', earnedOn: '2026-11-01' },
  { id: 'a-year', earnedOn: '2025-12-01' },
  { id: 'the-full-picture', earnedOn: '2025-10-01' },
  { id: 'two-years', earnedOn: '2019-12-01' },
  { id: 'goal-in-sight', earnedOn: '2018-12-01' },
].map((b) => ({ ...b, unlockedAt: `${b.earnedOn}T10:00:00Z` }))

vi.mock('../../../core/achievementsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof AchievementsStoreModule>()),
  unlocks: () => BADGES,
  badgesRead: () => 'ready',
}))
vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiHouseholdGet: async () => ({
    alerts: [
      {
        categoryId: 7,
        categoryName: 'Dining',
        budgetAmount: 250,
        spent: 230,
        remaining: 20,
        percentage: 92,
        status: 'warning',
      },
    ],
  }),
}))

import { api } from '../../../core/api'
import { sheetFromHash } from '../../../core/progressRoute'
import ActivityPanel from '../ActivityPanel'
import { getUnreadActivityCount, resetActivityStore } from '../activityStore'

let host: HTMLDivElement
let dispose: (() => void) | undefined
const onSelectFocus = vi.fn()
const onClose = vi.fn()
/** The hosts' bill editor (billEditorLauncher.tsx), which opens any bill unless told otherwise. */
const billEditor = { opensBill: vi.fn(() => true), openBill: vi.fn(), Dialog: () => null }

const bill = (id: number, name: string, due: string) => ({
  id,
  name,
  amount: 8.99,
  due_date: due,
  next_due_date: due,
  frequency: 'monthly',
  type: 'subscription',
  is_active: 1,
  last_paid_date: null,
  profile_id: 1,
})

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 14, 12) })
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  onSelectFocus.mockReset()
  onClose.mockReset()
  billEditor.opensBill.mockReset().mockReturnValue(true)
  billEditor.openBill.mockReset()
  window.location.hash = ''
  resetActivityStore()
  vi.spyOn(api, 'getBills').mockResolvedValue([
    bill(1, 'Sample Stream', '2026-12-16'),
    bill(2, 'Sample Paper', '2026-12-20'),
  ] as never)
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([
    { id: 9, source: 'sample.csv', imported: 14, created_at: '2026-12-13T09:15:00Z' },
  ] as never)
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <>
        <button data-global-utility="activity" />
        <ActivityPanel
          onSelectFocus={onSelectFocus}
          onClose={onClose}
          billEditor={billEditor as never}
          today={TODAY}
        />
      </>
    ),
    host
  )
  await vi.waitFor(
    () => {
      expect(at('activity-section-bills')).not.toBeNull()
    },
    { timeout: 10_000 }
  )
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id^="${id}"]`)]
const badge = (id: string) => at(`activity-item-badge:${id}`)
const words = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

describe('what Activity lists', () => {
  it('has what is due first and the badges last', () => {
    expect(all('activity-section-').map((el) => el.dataset.testId)).toEqual([
      'activity-section-bills',
      'activity-section-system',
      'activity-section-kept',
    ])
    expect(words(at('activity-section-kept')!.querySelector('h3'))).toBe('Badges')
  })

  it('says none of the words every row used to repeat', () => {
    expect(words(host)).not.toMatch(
      /Badge earned|View badge|Open bill|View budget|View entries|Kept|until you remove/
    )
    expect(words(badge('first-budget'))).toContain('First budget')
  })

  it('says a figure once: the price at the end of the row, the share in the title', () => {
    expect(words(at('activity-item-bill:1:2026-12-16'))).toBe(
      'Sample Stream€8.99Due in 2 days16 Dec'
    )
    const dining = words(at('activity-item-budget:7:2026-12'))
    expect(dining).toContain('Dining is at 92% of budget')
    expect(dining.match(/92/g)).toHaveLength(1)
  })

  it('names the unread mark for a screen reader', () => {
    const mark = badge('first-entry')!.querySelector('[data-test-id="activity-unread-dot"]')!
    expect(mark.getAttribute('role')).toBe('img')
    expect(mark.getAttribute('aria-label')).toBe('Unread')
    expect(badge('a-year')!.querySelector('[role="img"][aria-label="Unread"]')).toBeNull()
  })
})

describe('a row of Activity', () => {
  it('is one button, by its own name, to its own badge', () => {
    const press = at('activity-open-badge:first-entry')!
    expect(press.tagName).toBe('BUTTON')
    expect(words(press)).toBe('First entry')
    const before = getUnreadActivityCount(TODAY)
    press.click()
    expect(window.location.hash).toBe('#progress/badges/first-entry')
    expect(sheetFromHash(window.location.hash)).toEqual({ kind: 'badge', id: 'first-entry' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(getUnreadActivityCount(TODAY)).toBe(before - 1)
  })

  it('opens its own bill, and the bell has the focus for when that is shut', () => {
    const press = at('activity-open-bill:1:2026-12-16')!
    expect(press.getAttribute('aria-haspopup')).toBe('dialog')
    let focused: Element | null = null
    billEditor.openBill.mockImplementation(() => {
      focused = document.activeElement
    })
    press.click()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(billEditor.openBill).toHaveBeenCalledTimes(1)
    expect(billEditor.openBill.mock.calls[0]).toMatchObject([{ id: 1, name: 'Sample Stream' }])
    expect(focused).toBe(host.querySelector('[data-global-utility="activity"]'))
    expect(onSelectFocus).not.toHaveBeenCalled()
  })

  it('leads to the list of bills where that bill may not be changed', () => {
    billEditor.opensBill.mockReturnValue(false)
    at('activity-open-bill:1:2026-12-16')!.click()
    expect(billEditor.openBill).not.toHaveBeenCalled()
    expect(onSelectFocus).toHaveBeenCalledWith('subscriptions')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('can be taken away by itself, and focus goes to the next one', () => {
    const cross = at('activity-dismiss-bill:1:2026-12-16')!
    expect(cross.getAttribute('aria-label')).toBe('Remove Sample Stream')
    cross.focus()
    cross.click()
    expect(at('activity-item-bill:1:2026-12-16')).toBeNull()
    expect(document.activeElement).toBe(at('activity-dismiss-bill:2:2026-12-20'))
  })

  it('shows its cross on a touch screen once the list is being edited', () => {
    const edit = at('activity-edit')!
    const panel = at('activity-panel-body')!
    expect(words(edit)).toBe('Edit list')
    expect(panel.dataset.editing).toBeUndefined()
    edit.click()
    expect(words(edit)).toBe('Done')
    expect(panel.dataset.editing).toBe('true')
    edit.click()
    expect(panel.dataset.editing).toBeUndefined()
  })
})

describe('the badges of Activity', () => {
  it('go with one Clear, the ones not shown too, and come back with Restore', () => {
    expect(words(at('activity-show-earlier-badges'))).toBe('Show 2 earlier badges')
    const clear = at('activity-clear-badges')!
    expect(words(clear)).toBe('Clear')
    expect(clear.getAttribute('aria-label')).toBe('Clear badges')
    clear.focus()
    clear.click()

    expect(at('activity-section-kept')).toBeNull()
    expect(all('activity-item-badge:')).toEqual([])
    expect(all('activity-item-bill:')).toHaveLength(2)
    expect(all('activity-item-import:')).toHaveLength(1)
    const restore = at('activity-restore-badges')!
    expect(words(restore)).toBe('Restore 7 removed')
    expect(document.activeElement).toBe(restore)

    restore.click()
    expect(all('activity-item-badge:')).toHaveLength(5)
    expect(at('activity-restore-badges')).toBeNull()
  })
})

describe('Mark all read', () => {
  it('takes every mark away and no entry, and leaves focus on the chosen tab', () => {
    const entries = all('activity-item-').length
    at('activity-filter-all')!.click()
    const mark = at('activity-mark-all-read')!
    expect(mark.getAttribute('aria-label')).toBe('Mark all read')
    mark.focus()
    mark.click()
    expect(getUnreadActivityCount(TODAY)).toBe(0)
    expect(all('activity-unread-dot')).toEqual([])
    expect(all('activity-item-')).toHaveLength(entries)
    expect(at('activity-mark-all-read')).toBeNull()
    expect(document.activeElement).toBe(at('activity-filter-all'))
  })
})
