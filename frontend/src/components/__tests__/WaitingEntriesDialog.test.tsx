/**
 * WaitingEntriesDialog: the quick-entry adds waiting on this device (core/entryQueue.ts). Each
 * says whether it waits to go or why Token Circles refused it; a refused one opens on the
 * Transactions form with its key, and any can be dropped after a question. Nothing leaves the
 * list without the person.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { acceptConfirm, confirmRequests, resolveConfirm } from '../../core/confirmStore'
import * as queue from '../../core/entryQueue'
import { PROFILE_SELECT_EVENT } from '../../core/profileAccess'
import { takeTransactionDraft } from '../../core/transactionDraft'
import { blankTransaction, draftValues, transactionBody } from '../../features/transactionForm'
import { WAITING } from '../waitingEntries.messages'
import WaitingEntriesDialog from '../WaitingEntriesDialog'

const ACCOUNT = 'account-12'

function waiting(key: string, madeAt: number, refused?: string, profileId = 1) {
  return {
    key,
    profileId,
    madeAt,
    body: {
      description: key === 'k-1' ? 'Market run' : 'Bakery',
      amount: 23.5,
      date: '2026-12-18',
      beneficiary: '',
      payor: '',
      category_id: 7,
      currency: 'EUR',
      amount_local: 23.5,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      account_id: 3,
    },
    ...(refused === undefined ? {} : { refused }),
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

const PERSONAL = { id: 1, name: 'Personal', is_owner: true }
const HOUSEHOLD = { id: 2, name: 'Household', is_owner: true }

/** The list as stored, an item per entry, with Personal on screen. */
function hold(...entries: Array<ReturnType<typeof waiting>>) {
  for (const entry of entries) {
    localStorage.setItem(queue.entryItem(ACCOUNT, entry.key), JSON.stringify(entry))
  }
  queue.setEntryQueueOwner(ACCOUNT)
}

beforeEach(() => {
  localStorage.clear()
  setProfiles([PERSONAL, HOUSEHOLD] as never)
  setCurrentProfile(PERSONAL as never)
  hold(waiting('k-1', 1, 'Choose one of your accounts from the list.'), waiting('k-2', 2))
  queue.openWaitingEntries()
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <WaitingEntriesDialog />, host)
})

afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
  dispose?.()
  host.remove()
  for (const request of confirmRequests()) resolveConfirm(request.id, false)
  queue.__resetEntryQueueForTest()
  window.location.hash = ''
  localStorage.clear()
})

const rows = () => [...host.querySelectorAll('[data-test-id="waiting-entry"]')]
const statusOf = (row: Element) =>
  row.querySelector('[data-test-id="waiting-entry-status"]')?.textContent ?? ''

describe('WaitingEntriesDialog', () => {
  it('lists each entry with why it waits, oldest first', () => {
    expect(rows().map((row) => row.textContent?.includes('Market run'))).toEqual([true, false])
    expect(statusOf(rows()[0])).toContain('Not saved: Choose one of your accounts from the list.')
    expect(statusOf(rows()[1])).toContain('Waiting')
    // Only a refused one has a fix.
    expect(rows()[0].querySelector('[data-test-id="waiting-entry-fix"]')).not.toBeNull()
    expect(rows()[1].querySelector('[data-test-id="waiting-entry-fix"]')).toBeNull()
  })

  it('opens a refused one on the Transactions form, with its key, and keeps it listed', () => {
    rows()[0].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-fix"]')!.click()

    expect(window.location.hash).toBe('#transactions')
    expect(queue.waitingEntriesOpen()).toBe(false)
    expect(takeTransactionDraft()).toEqual(
      expect.objectContaining({ clientKey: 'k-1', note: 'Market run', amount: '23.5' })
    )
    expect(queue.waitingCount()).toBe(2)
  })

  it('opens an entry queued with three decimals to the cent, never a thousand times it', () => {
    const old = waiting('k-3', 3, 'Use at most two decimal places, like 12.50.')
    hold({ ...old, body: { ...old.body, description: 'Corner shop', amount: 123.456 } })
    const row = rows().find((r) => r.textContent?.includes('Corner shop'))!
    row.querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-fix"]')!.click()

    const draft = takeTransactionDraft()!
    expect(draft.amount).toBe('123.46')
    // As the form reads it: "123.456" would be 123456.
    const values = draftValues(draft, blankTransaction(3), 1)
    expect(String(transactionBody(values).amount)).toBe('123.46')
  })

  it('drops one only once the person says so', async () => {
    rows()[1].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-drop"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    const request = confirmRequests()[0]
    expect(request.title).toBe(WAITING.dropTitle)

    resolveConfirm(request.id, false)
    await Promise.resolve()
    expect(queue.waitingCount()).toBe(2)

    rows()[1].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-drop"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    await acceptConfirm(confirmRequests()[0].id)
    await vi.waitFor(() => {
      expect(queue.waitingEntries().map((entry) => entry.key)).toEqual(['k-1'])
    })
  })
})

/**
 * Review of #887: Fix saved the entry in whichever profile was on screen. One made in Household,
 * refused for a deleted category and fixed with Personal on screen landed in Personal and moved a
 * Personal balance.
 */
describe('WaitingEntriesDialog, fixing in the right profile', () => {
  beforeEach(() => {
    dispose?.()
    localStorage.clear()
    hold(
      waiting('k-1', 1, 'Choose a category from the list.', HOUSEHOLD.id),
      waiting('k-2', 2, 'This profile was deleted or is no longer shared with you.', 3)
    )
    dispose = render(() => <WaitingEntriesDialog />, host)
  })

  it('says which profile each entry was made in', () => {
    expect(statusOf(rows()[0])).toContain('Household')
    expect(statusOf(rows()[1])).toContain('A profile you no longer have')
  })

  it('switches to the entry’s profile before opening the form', () => {
    const asked: unknown[] = []
    const listen = (event: Event) => asked.push((event as CustomEvent).detail)
    window.addEventListener(PROFILE_SELECT_EVENT, listen)
    try {
      rows()[0].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-fix"]')!.click()
    } finally {
      window.removeEventListener(PROFILE_SELECT_EVENT, listen)
    }

    expect(asked).toEqual([{ profileId: HOUSEHOLD.id }])
    expect(takeTransactionDraft()).toEqual(
      expect.objectContaining({ clientKey: 'k-1', profileId: HOUSEHOLD.id })
    )
  })

  it('asks before saving it in the profile on screen when its own is out of reach', async () => {
    rows()[1].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-fix"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    expect(confirmRequests()[0].title).toBe('Save it in another profile?')
    expect(confirmRequests()[0].confirmText).toBe('Fix it in Personal')
    expect(takeTransactionDraft()).toBeNull()

    await acceptConfirm(confirmRequests()[0].id)
    await vi.waitFor(() => {
      expect(window.location.hash).toBe('#transactions')
    })
    // Its ids are its own profile's: on Personal, the form offers Personal's category and account.
    expect(takeTransactionDraft()).toEqual(
      expect.objectContaining({ clientKey: 'k-2', profileId: 3 })
    )
  })
})
