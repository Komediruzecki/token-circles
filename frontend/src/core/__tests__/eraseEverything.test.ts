/**
 * Erasing everything with quick entries waiting on this device (core/eraseEverything.ts). The
 * erase takes the tombstones of deleted keys with it (worker migration 0064), so an entry whose
 * first send landed would find no row and no tombstone, and its resend would put it back into the
 * erased profile. Once the Worker has erased, this device's waiting entries go too, and nothing is
 * sent afterwards. An erase that fails keeps them. Every value is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as EntryQueue from '../entryQueue'
import type * as EntrySender from '../entrySender'
import type * as Erase from '../eraseEverything'

const net = vi.hoisted(() => ({
  createTransaction: vi.fn(),
  apiPost: vi.fn(),
  toast: vi.fn(),
  sessionCheck: vi.fn(),
  apiFetch: vi.fn(),
}))

vi.mock('../api.js', () => ({
  api: { createTransaction: net.createTransaction, sessionCheck: net.sessionCheck },
  apiPost: net.apiPost,
  toast: net.toast,
}))
vi.mock('../apiFetch', () => ({ apiFetch: net.apiFetch }))
vi.mock('../connectivity', () => ({
  // Online as far as the add can tell; never reachable on its own: the test sends when it means to.
  connection: () => 'online',
  whenReachable: () => new Promise<void>(() => {}),
  noteNoAnswer: () => undefined,
  noteAnswer: () => undefined,
}))

const ACCOUNT = 'account-12'

let queue: typeof EntryQueue
let sender: typeof EntrySender
let erase: typeof Erase

function body(description: string) {
  return {
    description,
    amount: 4.2,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: 7,
    currency: 'EUR',
    amount_local: 4.2,
    exchange_rate: 1,
    type: 'expense' as const,
    notes: '',
    account_id: 3,
  }
}

async function addOffline(description: string): Promise<void> {
  const { ApiError } = await import('../apiError')
  net.createTransaction.mockRejectedValueOnce(new ApiError(0, "You're offline."))
  expect((await queue.saveQuickEntry(body(description))).kind).toBe('waiting')
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  for (const fn of Object.values(net)) fn.mockReset()
  net.sessionCheck.mockResolvedValue({ kind: 'signed-in', account: { id: 12 } })
  vi.resetModules()
  queue = await import('../entryQueue')
  sender = await import('../entrySender')
  erase = await import('../eraseEverything')
  queue.setEntryQueueOwner(ACCOUNT)
})

afterEach(() => {
  queue.__resetEntryQueueForTest()
  sender.__resetEntrySenderForTest()
})

describe('erasing everything with entries waiting on this device', () => {
  it('drops them once the Worker has erased, and sends nothing afterwards', async () => {
    await addOffline('Corner bakery')
    await addOffline('Night bus')
    expect(queue.waitingCount()).toBe(2)
    net.apiFetch.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }))

    const answer = await erase.eraseEverything()

    expect(answer.status).toBe(200)
    expect(net.apiFetch).toHaveBeenCalledWith(
      '/api/clear-all',
      expect.objectContaining({ method: 'DELETE' })
    )
    expect(queue.waitingCount()).toBe(0)
    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(net.apiPost).not.toHaveBeenCalled()
    // Gone from storage too: a reload or another tab finds none.
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
  })

  it('keeps them when the erase fails', async () => {
    await addOffline('Corner bakery')
    net.apiFetch.mockResolvedValueOnce(new Response('{"error":"Busy"}', { status: 503 }))

    await erase.eraseEverything()

    expect(queue.waitingCount()).toBe(1)
  })
})
