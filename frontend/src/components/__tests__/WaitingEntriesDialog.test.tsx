/**
 * WaitingEntriesDialog: the quick-entry adds waiting on this device (core/entryQueue.ts). Each
 * says whether it waits to go or why Token Circles refused it; a refused one opens on the
 * Transactions form with its key, and any can be dropped after a question. Nothing leaves the
 * list without the person.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptConfirm, confirmRequests, resolveConfirm } from '../../core/confirmStore'
import * as queue from '../../core/entryQueue'
import { takeTransactionDraft } from '../../core/transactionDraft'
import WaitingEntriesDialog, { DROP_TITLE } from '../WaitingEntriesDialog'

const ACCOUNT = 'account-12'

function waiting(key: string, madeAt: number, refused?: string) {
  return {
    key,
    profileId: 1,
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

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(
    `tc-entry-queue:${ACCOUNT}`,
    JSON.stringify([
      waiting('k-1', 1, 'Choose one of your accounts from the list.'),
      waiting('k-2', 2),
    ])
  )
  queue.setEntryQueueOwner(ACCOUNT)
  queue.openWaitingEntries()
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <WaitingEntriesDialog />, host)
})

afterEach(() => {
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

  it('drops one only once the person says so', async () => {
    rows()[1].querySelector<HTMLButtonElement>('[data-test-id="waiting-entry-drop"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    const request = confirmRequests()[0]
    expect(request.title).toBe(DROP_TITLE)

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
