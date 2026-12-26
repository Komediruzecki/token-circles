/**
 * What is said about entries that wait on this device, in words: each sentence in English, and no
 * plain word left in the test language. When each is said, and what happens to the entry, is held by
 * entryQueue.test.ts beside this one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLIENT_KEY_DELETED } from '../../../../shared/clientKeyDeleted'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { ApiError } from '../apiError'
import { confirmRequests, resolveConfirm } from '../confirmStore'
import {
  __resetEntryQueueForTest,
  FIRST_SEND_HOLD_MS,
  saveQuickEntry,
  setEntryQueueOwner,
  storedEntries,
} from '../entryQueue'
import {
  confirmSignOutWithEntriesWaiting,
  heardLanded,
  queueEntry,
  removeSavedEntry,
  undoWaitingEntry,
} from '../entryQueueWrites'
import { __resetEntrySenderForTest, sendWaitingEntries } from '../entrySender'
import { openLanguage } from '../language'
import type { WaitCause } from '../entryQueue'

const net = vi.hoisted(() => ({
  createTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  apiPost: vi.fn(),
  toast: vi.fn(),
}))
vi.mock('../api.js', () => ({
  api: {
    createTransaction: net.createTransaction,
    deleteTransaction: net.deleteTransaction,
    sessionCheck: () => Promise.resolve({ kind: 'signed-in', account: { id: 12 } }),
  },
  apiPost: net.apiPost,
  apiDelete: () => Promise.resolve({ ok: true }),
  toast: net.toast,
}))
vi.mock('../connectivity', () => ({
  connection: () => 'online',
  // Nothing goes on its own: a scene sends what waits when it wants to.
  whenReachable: () => new Promise(() => undefined),
  noteNoAnswer: () => undefined,
  noteAnswer: () => undefined,
}))

const ACCOUNT = 'account-12'
const body = {
  ...{ description: 'ENTRY-A', amount: 12, date: '2041-03-09', beneficiary: '', payor: '' },
  ...{ category_id: 7, currency: 'EUR', amount_local: 12, exchange_rate: 1, notes: '' },
  ...{ type: 'expense' as const, account_id: 3 },
}
/** An entry that waits, made so long ago that no first send of it is still on its way. */
const waiting = (key: string, cause?: WaitCause) =>
  queueEntry(
    { key, body, profileId: 1, madeAt: Date.now() - 2 * FIRST_SEND_HOLD_MS } as never,
    cause
  )
const refusal = () => new ApiError(400, 'REASON-A')
const goneSince = () => Object.assign(new ApiError(410, 'REASON-A'), { code: CLIENT_KEY_DELETED })
const sent = async (answers: readonly (() => unknown)[]) => {
  answers.forEach((_, at) => waiting(`key-${at}`))
  for (const answer of answers) {
    const said = answer()
    if (said instanceof Error) net.apiPost.mockRejectedValueOnce(said)
    else net.apiPost.mockResolvedValueOnce(said)
  }
  await sendWaitingEntries()
}
const landed = (keys: readonly string[]) => {
  for (const key of keys) waiting(key, 'connection')
  net.toast.mockClear()
  heardLanded(JSON.stringify({ keys }))
}
const asked = async (keys: readonly string[]) => {
  for (const key of keys) waiting(key)
  void confirmSignOutWithEntriesWaiting()
  await Promise.resolve()
}
const inAccount = () => ({ id: 9 })

const SCENES: Readonly<Record<string, () => unknown>> = {
  'waits, offline': () => waiting('key-1', 'connection'),
  'waits, without an answer': () => waiting('key-1', 'no-answer'),
  'waits, answered with an error': () => waiting('key-1', 'server'),
  'taken back': async () => {
    waiting('key-1')
    await undoWaitingEntry('key-1')
  },
  'saved, and taken back': () => {
    net.deleteTransaction.mockResolvedValueOnce(undefined)
    return removeSavedEntry(9)
  },
  'saved, and not taken back': () => {
    net.deleteTransaction.mockRejectedValueOnce(new Error('no'))
    return removeSavedEntry(9)
  },
  'refused at once': async () => {
    net.createTransaction.mockRejectedValueOnce(refusal())
    await saveQuickEntry(body)
    await vi.waitFor(() => {
      expect(net.toast).toHaveBeenCalled()
    })
  },
  'one sent': () => sent([inAccount]),
  'two sent': () => sent([inAccount, inAccount]),
  'one refused': () => sent([refusal]),
  'two refused': () => sent([refusal, refusal]),
  'one deleted since': () => sent([goneSince]),
  'two deleted since': () => sent([goneSince, goneSince]),
  'one sent from another tab': () => {
    landed(['key-1'])
  },
  'two sent from another tab': () => {
    landed(['key-1', 'key-2'])
  },
  'a sign-out with one': () => asked(['key-1']),
  'a sign-out with two': () => asked(['key-1', 'key-2']),
}

/** What the scene says: its notices with their buttons, what it asks, and why an entry was refused. */
async function told(name: string): Promise<(string | null)[]> {
  await SCENES[name]()
  const notices = net.toast.mock.calls.flatMap(([words, , options]) => [
    words as string,
    (options as { action?: { label: string } } | undefined)?.action?.label ?? [],
  ])
  const asks = confirmRequests().flatMap((request) => [
    request.title,
    request.message,
    request.confirmText,
    request.alternativeText ?? [],
    request.cancelText,
  ])
  const reasons = storedEntries(ACCOUNT).flatMap((entry) => entry.refused ?? [])
  return [notices, asks, reasons].flat(3)
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  for (const call of Object.values(net)) call.mockReset()
  setEntryQueueOwner(ACCOUNT)
})
afterEach(async () => {
  for (const { id } of confirmRequests()) resolveConfirm(id, false)
  await new Promise((done) => setTimeout(done, 5))
  __resetEntryQueueForTest()
  __resetEntrySenderForTest()
  await openLanguage('en')
})

describe('in English', () => {
  it.each(Object.keys(SCENES))('%s', async (name) => {
    expect(await told(name)).toMatchSnapshot()
  })
})

describe('in the test language', () => {
  it.each(Object.keys(SCENES))('%s has no plain word left', async (name) => {
    await openLanguage('en-XA')
    const page = document.createElement('div')
    const texts = await told(name)
    expect(texts).not.toEqual([])
    for (const text of texts)
      page.append(Object.assign(document.createElement('p'), { textContent: text }))
    expect(unmovedTexts(page, ['REASON-A'])).toEqual([])
  })
})
