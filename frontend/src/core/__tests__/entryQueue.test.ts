/**
 * The quick entry's queue (core/entryQueue.ts) and its sender (core/entrySender.ts): an add that
 * got no answer waits on this device, per account, through a reload, and goes once Token Circles
 * answers, oldest first, each to its own profile with the key it was first sent with. A refused
 * one stays with its reason; nothing leaves without the person.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiErrors from '../apiError'
import type * as EntryQueue from '../entryQueue'
import type * as EntryQueueWrites from '../entryQueueWrites'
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
    sessionCheck: vi.fn(),
  }
})

vi.mock('../api.js', () => ({
  api: { createTransaction: net.createTransaction, sessionCheck: net.sessionCheck },
  apiPost: net.apiPost,
  toast: net.toast,
}))
vi.mock('../connectivity', () => ({
  whenReachable: () => net.state.reachable,
  noteNoAnswer: () => undefined,
  noteAnswer: () => undefined,
}))

const ACCOUNT = 'account-12'

/** Every kept quick list in storage, sorted. (jsdom's storage lists no keys to Object.keys.) */
function keptLists(): string[] {
  const found: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key?.startsWith('tc-quick-lists:')) found.push(key)
  }
  return found.sort()
}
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
let writes: typeof EntryQueueWrites
let sender: typeof EntrySender
/** The ApiError of the modules loaded now: a reload makes a class of its own. */
let ApiErrorCls: typeof ApiErrors.ApiError

/** A fresh copy of both modules, as after a reload. Storage stays as it was. */
async function load(): Promise<void> {
  vi.resetModules()
  queue = await import('../entryQueue')
  writes = await import('../entryQueueWrites')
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
  net.sessionCheck.mockReset()
  net.sessionCheck.mockResolvedValue({ kind: 'signed-in', account: { id: 12 } })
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
  // Lie-fi or a captive portal: the request neither answers nor fails. iOS gives up after a minute
  // or more, with the bar or the orb held in submitting all that time.
  it('whose add never settles waits on the device at 15 s, with its key', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let given: unknown = 'not asked'
      net.createTransaction.mockImplementationOnce(
        (_body: unknown, signal?: AbortSignal) =>
          new Promise(() => {
            given = signal
          })
      )
      let result: string | undefined
      void queue.saveQuickEntry(body('Market run')).then((saved) => {
        result = saved.kind
      })

      await vi.advanceTimersByTimeAsync(14_999)
      // Sent with no signal to cut it: the add carries on past the wait (core/requestTimeout.ts).
      expect(given).toBeUndefined()
      expect(result).toBeUndefined()

      await vi.advanceTimersByTimeAsync(1)
      await vi.waitFor(() => {
        expect(result).toBe('waiting')
      })
      const sent = net.createTransaction.mock.calls[0]?.[0] as { client_key: string }
      expect(queue.waitingEntries().map((entry) => entry.key)).toEqual([sent.client_key])
    } finally {
      vi.useRealTimers()
    }
  })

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
    expect(net.toast).toHaveBeenCalledWith(writes.WAITING_TOAST, 'info')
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

  // The kept lists are a cache of names, not unsaved data: on a shared device none outlives a
  // sign-out on purpose, or another account signing in here (a session that ended keeps its own
  // otherwise). Waiting entries are unsaved, and stay with their account in both cases.
  it('take every kept quick list with them on a sign-out on purpose, and keep the waiting entries', async () => {
    await addOffline('Market run')
    localStorage.setItem(`tc-quick-lists:${ACCOUNT}:1:categories`, '[]')
    localStorage.setItem(`tc-quick-lists:${ACCOUNT}:2:accounts`, '[]')
    localStorage.setItem(`tc-quick-lists:${OTHER_ACCOUNT}:1:categories`, '[]')

    queue.forgetEntryQueueOwner()

    await vi.waitFor(() => {
      expect(keptLists()).toEqual([])
    })
    queue.setEntryQueueOwner(ACCOUNT)
    expect(queue.waitingCount()).toBe(1)
  })

  it('leave only the signed-in account’s kept lists when another account signs in here', async () => {
    await addOffline('Market run')
    localStorage.setItem(`tc-quick-lists:${ACCOUNT}:1:categories`, '[]')
    localStorage.setItem(`tc-quick-lists:${OTHER_ACCOUNT}:1:categories`, '[]')
    localStorage.setItem('tc-quick-lists:account-14:1:accounts', '[]')

    // The session ended (auth:required), and someone else signs in on this device.
    queue.setEntryQueueOwner(null)
    queue.setEntryQueueOwner(OTHER_ACCOUNT)

    await vi.waitFor(() => {
      expect(keptLists()).toEqual([`tc-quick-lists:${OTHER_ACCOUNT}:1:categories`])
    })
    // The first account's waiting entry is unsaved data: it stays for its next sign-in.
    expect(queue.waitingCount()).toBe(0)
    queue.setEntryQueueOwner(ACCOUNT)
    expect(queue.waitingCount()).toBe(1)
  })

  it('leave every kept list alone when the same account starts again', async () => {
    // The sign-in before this test was the first on the device: let what it took out be done.
    await settled()
    localStorage.setItem(`tc-quick-lists:${ACCOUNT}:1:categories`, '[]')
    localStorage.setItem(`tc-quick-lists:${OTHER_ACCOUNT}:1:categories`, '[]')

    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    await settled()

    expect(localStorage.getItem(`tc-quick-lists:${ACCOUNT}:1:categories`)).toBe('[]')
    expect(localStorage.getItem(`tc-quick-lists:${OTHER_ACCOUNT}:1:categories`)).toBe('[]')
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

  it('stop the pass at 15 s when a resend never settles, and wait to go again', async () => {
    const key = await addOffline('Market run')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      // Never answers, and nothing cuts it: the pass stops waiting at 15 s.
      net.apiPost.mockImplementationOnce(() => new Promise(() => {}))
      let outcome: string | undefined
      void sender.sendWaitingEntries().then((done) => {
        outcome = done
      })

      await vi.advanceTimersByTimeAsync(14_999)
      expect(outcome).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      await vi.waitFor(() => {
        expect(outcome).toBe('wait')
      })
      expect(queue.waitingEntries().map((entry) => entry.key)).toEqual([key])
    } finally {
      vi.useRealTimers()
    }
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

  // Its first send landed and its answer was lost; the person deleted the transaction on another
  // device before this resend. The Worker refuses the key (migration 0064) and stores nothing.
  it('leave on their own when their row was deleted since, saying so, and send the next', async () => {
    const { CLIENT_KEY_DELETED, CLIENT_KEY_DELETED_MESSAGE } =
      await import('../../../../shared/clientKeyDeleted')
    const { apiErrorFrom } = await import('../apiError')
    await addOffline('Market run')
    const nextKey = await addOffline('Bakery')
    const deleted = await apiErrorFrom(
      new Response(
        JSON.stringify({ error: CLIENT_KEY_DELETED_MESSAGE, code: CLIENT_KEY_DELETED }),
        {
          status: 410,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    )
    net.apiPost.mockRejectedValueOnce(deleted).mockResolvedValueOnce({ id: 9 })

    expect(await sender.sendWaitingEntries()).toBe('done')

    expect(
      net.apiPost.mock.calls.map((call) => (call[1] as { client_key: string }).client_key)
    ).toHaveLength(2)
    expect((net.apiPost.mock.calls[1]?.[1] as { client_key: string }).client_key).toBe(nextKey)
    expect(queue.waitingCount()).toBe(0)
    expect(queue.refusedCount()).toBe(0)
    expect(net.toast).toHaveBeenCalledWith(sender.deletedWords(1), 'info', expect.anything())
    expect(net.toast).not.toHaveBeenCalledWith(
      sender.refusedWords(1),
      expect.anything(),
      expect.anything()
    )
    // Gone from this device too: it does not come back after a reload.
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    expect(queue.waitingCount()).toBe(0)
  })

  it('say how many waiting entries were deleted since', () => {
    expect(sender.deletedWords(1)).toBe(
      "An entry that was waiting had already been saved, then deleted, maybe on another device. It won't be added again."
    )
    expect(sender.deletedWords(3)).toBe(
      "3 entries that were waiting had already been saved, then deleted, maybe on another device. They won't be added again."
    )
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

    writes.forgetWaitingEntry(dropped)
    expect(queue.waitingEntries().map((e) => e.key)).toEqual([fixed])
    writes.forgetWaitingEntry(fixed)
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
    expect(await writes.confirmSignOutWithEntriesWaiting()).toBe(true)
  })

  it('asks first, and staying signed in keeps everything', async () => {
    await addOffline('Market run')
    const answer = writes.confirmSignOutWithEntriesWaiting()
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

    const kept = writes.confirmSignOutWithEntriesWaiting()
    await acceptConfirm((await asked()).id)
    expect(await kept).toBe(true)
    expect(queue.storedEntries(ACCOUNT)).toHaveLength(2)

    const dropped = writes.confirmSignOutWithEntriesWaiting()
    const request = await asked()
    expect(request.alternativeText).toBe('Drop them and sign out')
    chooseAlternative(request.id)
    expect(await dropped).toBe(true)
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
  })
})

/** Review of #887, and maff's call on 502, 503 and 504. */
describe('the queue, as reviewed', () => {
  it('waits too when Token Circles cannot take it right now, and a plain 500 fails as before', async () => {
    for (const status of [502, 503, 504]) {
      net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(status, 'Try again shortly.'))
      expect((await queue.saveQuickEntry(body(`entry ${status}`))).kind).toBe('waiting')
    }
    expect(net.toast).toHaveBeenLastCalledWith(writes.SERVER_WAITING_TOAST, 'info')
    expect(queue.waitingCount()).toBe(3)

    net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(500, 'Something went wrong.'))
    await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow('Something went wrong.')
    expect(queue.waitingCount()).toBe(3)
  })

  // Two tabs rewriting one list could each drop the other's entry.
  it('keeps each entry in an item of its own, and rewrites no other', async () => {
    await addOffline('Market run')
    const written = vi.spyOn(localStorage, 'setItem')
    try {
      const key = await addOffline('Bakery')
      expect(written.mock.calls.map((call) => call[0])).toEqual([
        `tc-entry-queue:${ACCOUNT}:${key}`,
      ])
    } finally {
      written.mockRestore()
    }
  })

  it('sends nothing with another account’s session in this browser', async () => {
    await addOffline('Market run')
    net.sessionCheck.mockResolvedValue({ kind: 'signed-in', account: { id: 13 } })

    expect(await sender.sendWaitingEntries()).toBe('signed-out')
    expect(net.apiPost).not.toHaveBeenCalled()
    expect(queue.waitingCount()).toBe(1)
  })

  it('keeps a refusal about the profile apart from one about the entry', async () => {
    const gone = await addOffline('Market run')
    const wrong = await addOffline('Bakery')
    net.apiPost
      .mockRejectedValueOnce(
        new ApiErrorCls(403, 'This profile was deleted or is no longer shared with you.')
      )
      .mockRejectedValueOnce(new ApiErrorCls(400, 'Choose a category from the list.'))

    await sender.sendWaitingEntries()

    const byKey = new Map(queue.waitingEntries().map((entry) => [entry.key, entry]))
    expect(byKey.get(gone)?.profileBlocked).toBe(true)
    expect(byKey.get(wrong)?.profileBlocked).toBeUndefined()
    expect(byKey.get(wrong)?.refused).toBe('Choose a category from the list.')
  })

  it('waits, rather than sending again at once, when a refusal cannot be written down', async () => {
    await addOffline('Market run')
    net.apiPost
      .mockRejectedValueOnce(new ApiErrorCls(400, 'Choose a category from the list.'))
      .mockResolvedValue({ id: 9 })
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      expect(await sender.sendWaitingEntries()).toBe('wait')
    } finally {
      full.mockRestore()
    }
    expect(net.apiPost).toHaveBeenCalledTimes(1)
  })

  it('sends what another tab left waiting, after that tab closed', async () => {
    const left = {
      key: 'left-by-another-tab',
      body: body('Market run'),
      profileId: 1,
      madeAt: 1,
    }
    localStorage.setItem(`tc-entry-queue:${ACCOUNT}:${left.key}`, JSON.stringify(left))
    window.dispatchEvent(
      new StorageEvent('storage', { key: `tc-entry-queue:${ACCOUNT}:${left.key}` })
    )
    expect(queue.waitingCount()).toBe(1)
    net.apiPost.mockResolvedValue({ id: 9 })

    net.state.backOnline()
    await vi.waitFor(() => {
      expect(queue.waitingCount()).toBe(0)
    })
    expect(net.apiPost.mock.calls[0][1]).toEqual(
      expect.objectContaining({ client_key: 'left-by-another-tab' })
    )
  })
})
