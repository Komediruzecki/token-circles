/**
 * The quick entry's queue (core/entryQueue.ts) and its sender (core/entrySender.ts): an add that
 * got no answer waits on this device, per account, through a reload, and goes once Token Circles
 * answers, oldest first, each to its own profile with the key it was first sent with. A refused
 * one stays with its reason; nothing leaves without the person.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiErrors from '../apiError'
import type * as EntryQueue from '../entryQueue'
import type * as EntrySender from '../entrySender'

const net = vi.hoisted(() => {
  let open!: () => void
  const state = {
    reachable: new Promise<void>((done) => {
      open = done
    }),
    backOnline: () => {
      open()
    },
  }
  return {
    state,
    createTransaction: vi.fn(),
    apiPost: vi.fn(),
    toast: vi.fn(),
  }
})

vi.mock('../api.js', () => ({
  api: { createTransaction: net.createTransaction },
  apiPost: net.apiPost,
  toast: net.toast,
}))
vi.mock('../connectivity', () => ({
  whenReachable: () => net.state.reachable,
}))

const ACCOUNT = 'account-12'
const OTHER_ACCOUNT = 'account-13'

/** What a quick entry sends (CommandBar.tsx), before its key. */
function body(description: string, amount = 23.5) {
  return {
    description,
    amount,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: 7,
    currency: 'EUR',
    amount_local: amount,
    exchange_rate: 1,
    type: 'expense' as const,
    notes: '',
    account_id: 3,
  }
}

const noAnswer = () => new ApiErrorCls(0, "You're offline. Reconnect and try again.")

/** Let the sender a queued entry imports land, before modules are loaded afresh over it. */
const settled = () => new Promise((done) => setTimeout(done, 20))

let queue: typeof EntryQueue
let sender: typeof EntrySender
/** The ApiError of the modules loaded now: a reload makes a class of its own. */
let ApiErrorCls: typeof ApiErrors.ApiError

/** A fresh copy of both modules, as after a reload. Storage stays as it was. */
async function load(): Promise<void> {
  vi.resetModules()
  queue = await import('../entryQueue')
  sender = await import('../entrySender')
  ApiErrorCls = (await import('../apiError')).ApiError
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  net.state.reachable = new Promise<void>((done) => {
    net.state.backOnline = done
  })
  net.createTransaction.mockReset()
  net.apiPost.mockReset()
  net.toast.mockReset()
  await load()
  queue.setEntryQueueOwner(ACCOUNT)
})

afterEach(async () => {
  // A send scheduled by this test imports the sender on its own: let it land before the next
  // test loads fresh copies of both modules over it.
  await settled()
  queue.__resetEntryQueueForTest()
  sender.__resetEntrySenderForTest()
})

/** Make an add with no answer, in the profile on screen now. */
async function addOffline(description: string): Promise<string> {
  net.createTransaction.mockRejectedValueOnce(noAnswer())
  expect((await queue.saveQuickEntry(body(description))).kind).toBe('waiting')
  const sent = net.createTransaction.mock.calls.at(-1)?.[0] as { client_key: string }
  return sent.client_key
}

describe('a quick entry', () => {
  it('goes at once with a key of its own, and waits for nothing when answered', async () => {
    net.createTransaction.mockResolvedValueOnce({ id: 1 })

    const result = await queue.saveQuickEntry(body('Market run'))

    expect(result).toEqual({ kind: 'saved', transaction: { id: 1 } })
    const sent = net.createTransaction.mock.calls[0][0] as { client_key: string }
    expect(sent.client_key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/)
    expect(queue.waitingCount()).toBe(0)
  })

  it('waits on this device when it got no answer, and says so', async () => {
    const key = await addOffline('Market run')

    expect(queue.waitingCount()).toBe(1)
    expect(queue.storedEntries(ACCOUNT)).toEqual([
      expect.objectContaining({ key, profileId: 1, body: body('Market run') }),
    ])
    expect(net.toast).toHaveBeenCalledWith(queue.WAITING_TOAST, 'info')
  })

  it('fails as before when the answer refuses it, keeping nothing', async () => {
    net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(400, 'Add an amount.'))

    await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow('Add an amount.')
    expect(queue.waitingCount()).toBe(0)
  })

  it('fails as before with nobody signed in to keep it for (local-first, signed out)', async () => {
    queue.setEntryQueueOwner('local')
    net.createTransaction.mockRejectedValueOnce(noAnswer())

    await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow("You're offline")
    expect(queue.waitingCount()).toBe(0)
    expect(queue.storedEntries('local')).toEqual([])
  })

  it('fails as before when the device will not store it', async () => {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      net.createTransaction.mockRejectedValueOnce(noAnswer())
      await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow("You're offline")
    } finally {
      setItem.mockRestore()
    }
    expect(queue.waitingCount()).toBe(0)
  })
})

describe('the entries waiting', () => {
  it('are still there after a reload', async () => {
    await addOffline('Market run')
    await settled()

    await load()
    queue.setEntryQueueOwner(ACCOUNT)

    expect(queue.waitingCount()).toBe(1)
  })

  it('belong to the account they were made in', async () => {
    await addOffline('Market run')

    queue.setEntryQueueOwner(OTHER_ACCOUNT)
    expect(queue.waitingCount()).toBe(0)
    queue.setEntryQueueOwner(ACCOUNT)
    expect(queue.waitingCount()).toBe(1)
  })

  it('stand in for the account at an offline start, until a sign-out on purpose', async () => {
    expect(queue.lastEntryQueueOwner()).toBe(ACCOUNT)

    queue.forgetEntryQueueOwner()

    expect(queue.lastEntryQueueOwner()).toBeNull()
  })

  it('go once Token Circles answers, oldest first, each to its own profile with its key', async () => {
    const first = await addOffline('Market run')
    localStorage.setItem('currentProfileId', '2')
    const second = await addOffline('Bakery')
    net.apiPost.mockResolvedValue({ id: 9 })

    net.state.backOnline()
    await vi.waitFor(() => {
      expect(queue.waitingCount()).toBe(0)
    })

    expect(net.apiPost.mock.calls).toEqual([
      ['/api/transactions', { ...body('Market run'), client_key: first }, { profileId: 1 }],
      ['/api/transactions', { ...body('Bakery'), client_key: second }, { profileId: 2 }],
    ])
    expect(net.toast).toHaveBeenLastCalledWith(sender.sentWords(2), 'success')
  })

  it('go again with the same key after an answer that never came', async () => {
    const key = await addOffline('Market run')
    net.apiPost.mockRejectedValueOnce(noAnswer())

    expect(await sender.sendWaitingEntries()).toBe('wait')
    expect(queue.waitingCount()).toBe(1)

    net.apiPost.mockResolvedValueOnce({ id: 9 })
    expect(await sender.sendWaitingEntries()).toBe('done')

    const keys = net.apiPost.mock.calls.map(
      (call) => (call[1] as { client_key: string }).client_key
    )
    expect(keys).toEqual([key, key])
    expect(queue.waitingCount()).toBe(0)
  })

  it('keep one the Worker refused, with its reason, and send the next', async () => {
    const refusedKey = await addOffline('Market run')
    await addOffline('Bakery')
    net.apiPost
      .mockRejectedValueOnce(new ApiErrorCls(400, 'Choose one of your accounts from the list.'))
      .mockResolvedValueOnce({ id: 9 })

    expect(await sender.sendWaitingEntries()).toBe('done')

    expect(queue.waitingEntries()).toEqual([
      expect.objectContaining({
        key: refusedKey,
        refused: 'Choose one of your accounts from the list.',
      }),
    ])
    expect(queue.refusedCount()).toBe(1)
    expect(net.toast).toHaveBeenCalledWith(
      sender.refusedWords(1),
      'warning',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Review' }) })
    )
    // A refused entry is not sent again on its own.
    net.apiPost.mockClear()
    await sender.sendWaitingEntries()
    expect(net.apiPost).not.toHaveBeenCalled()
  })

  it('wait for a sign-in on a 401, and for the Worker on a 5xx or a rate limit', async () => {
    await addOffline('Market run')

    net.apiPost.mockRejectedValueOnce(new ApiErrorCls(401, 'Sign in again.'))
    expect(await sender.sendWaitingEntries()).toBe('signed-out')
    net.apiPost.mockRejectedValueOnce(new ApiErrorCls(503, 'Try again shortly.'))
    expect(await sender.sendWaitingEntries()).toBe('wait')
    net.apiPost.mockRejectedValueOnce(new ApiErrorCls(429, 'Slow down.'))
    expect(await sender.sendWaitingEntries()).toBe('wait')
    const unconfirmed = Object.assign(new ApiErrorCls(403, 'Confirm your email.'), {
      code: 'EMAIL_UNCONFIRMED',
    })
    net.apiPost.mockRejectedValueOnce(unconfirmed)
    expect(await sender.sendWaitingEntries()).toBe('wait')

    expect(queue.refusedCount()).toBe(0)
    expect(queue.waitingCount()).toBe(1)
  })

  it('leave only when the person drops one, or the form saves it', async () => {
    const dropped = await addOffline('Market run')
    const fixed = await addOffline('Bakery')

    queue.forgetWaitingEntry(dropped)
    expect(queue.waitingEntries().map((e) => e.key)).toEqual([fixed])
    queue.forgetWaitingEntry(fixed)
    expect(queue.waitingCount()).toBe(0)
  })
})

describe('signing out with entries waiting', () => {
  /** The confirm dialog's question, once it is up. */
  async function asked() {
    const { confirmRequests } = await import('../confirmStore')
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    return confirmRequests()[0]
  }

  it('asks nothing with none waiting', async () => {
    expect(await queue.confirmSignOutWithEntriesWaiting()).toBe(true)
  })

  it('asks first, and staying signed in keeps everything', async () => {
    await addOffline('Market run')
    const answer = queue.confirmSignOutWithEntriesWaiting()
    const request = await asked()
    expect(request.title).toBe('Sign out with entries waiting?')
    expect(request.message).toEqual([
      "1 entry hasn't reached your account yet.",
      'Signed out, they stay on this device and go the next time you sign in here.',
    ])

    const { resolveConfirm } = await import('../confirmStore')
    resolveConfirm(request.id, false)

    expect(await answer).toBe(false)
    expect(queue.waitingCount()).toBe(1)
  })

  it('signs out keeping them for the next sign-in, or dropping them when asked to', async () => {
    await addOffline('Market run')
    await addOffline('Bakery')
    const { acceptConfirm, chooseAlternative } = await import('../confirmStore')

    const kept = queue.confirmSignOutWithEntriesWaiting()
    await acceptConfirm((await asked()).id)
    expect(await kept).toBe(true)
    expect(queue.storedEntries(ACCOUNT)).toHaveLength(2)

    const dropped = queue.confirmSignOutWithEntriesWaiting()
    const request = await asked()
    expect(request.alternativeText).toBe('Drop them and sign out')
    chooseAlternative(request.id)
    expect(await dropped).toBe(true)
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
  })
})
