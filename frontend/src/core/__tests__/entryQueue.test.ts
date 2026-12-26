/**
 * The quick entry's queue (core/entryQueue.ts) and its sender (core/entrySender.ts): an add that
 * got no answer waits on this device, per account, through a reload, and goes once Token Circles
 * answers, oldest first, each to its own profile with the key it was first sent with. A refused
 * one stays with its reason; nothing leaves without the person.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../../../shared/householdAccess'
import { ENTRY_QUEUE } from '../entryQueue.messages'
import type * as ApiErrors from '../apiError'
import type * as EntryQueue from '../entryQueue'
import type * as EntryQueueWrites from '../entryQueueWrites'
import type * as EntrySender from '../entrySender'

const net = vi.hoisted(() => {
  let open!: () => void
  const state = {
    /** What core/connectivity says the app can reach. */
    connection: 'online' as 'online' | 'offline' | 'unreachable',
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
    deleteTransaction: vi.fn(),
    apiPost: vi.fn(),
    apiDelete: vi.fn(),
    toast: vi.fn(),
    sessionCheck: vi.fn(),
  }
})

vi.mock('../api.js', () => ({
  api: {
    createTransaction: net.createTransaction,
    deleteTransaction: net.deleteTransaction,
    sessionCheck: net.sessionCheck,
  },
  apiPost: net.apiPost,
  apiDelete: net.apiDelete,
  toast: net.toast,
}))
vi.mock('../connectivity', () => ({
  connection: () => net.state.connection,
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

/** What a "this entry waits" toast is shown with: its channel, and Undo. */
const waitingToast = () => ({
  channel: writes.ENTRY_QUEUE_TOAST_CHANNEL,
  action: { label: 'Undo', onClick: expect.any(Function) as unknown },
})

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
  net.state.connection = 'online'
  net.state.reachable = new Promise<void>((done) => {
    net.state.backOnline = done
  })
  net.createTransaction.mockReset()
  net.deleteTransaction.mockReset()
  net.deleteTransaction.mockResolvedValue(undefined)
  net.apiPost.mockReset()
  net.apiDelete.mockReset()
  net.apiDelete.mockResolvedValue({ ok: true })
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
  // The outbox's first send hands the entry over once its answer (none) is in.
  await vi.waitFor(() => {
    expect(queue.waitingEntries().some((entry) => entry.key === sent.client_key)).toBe(true)
  })
  return sent.client_key
}

describe('quickAddPlan', () => {
  it('waits at once only when nothing answers and the entry has an account to wait for', () => {
    expect(queue.quickAddPlan('online', ACCOUNT)).toBe('send')
    expect(queue.quickAddPlan('offline', ACCOUNT)).toBe('wait')
    expect(queue.quickAddPlan('unreachable', ACCOUNT)).toBe('wait')
    // Local-first, or signed out: nothing keeps it, and local-first's runtime always answers.
    expect(queue.quickAddPlan('offline', null)).toBe('send')
    expect(queue.quickAddPlan('unreachable', null)).toBe('send')
    expect(queue.quickAddPlan('online', null)).toBe('send')
  })
})

describe('a quick entry', () => {
  // The outbox: kept on the device the moment Add is pressed, so the quick entry closes at once
  // whatever the connection does, then sent from there.
  it('is kept on the device and answered at once, then leaves it when its send is answered', async () => {
    let answer!: (row: unknown) => void
    net.createTransaction.mockImplementationOnce(
      () =>
        new Promise((done) => {
          answer = done
        })
    )
    const saved = vi.fn()

    const result = await queue.saveQuickEntry(body('Market run'), saved)

    expect(result).toEqual({ kind: 'waiting' })
    const sent = net.createTransaction.mock.calls[0][0] as { client_key: string }
    expect(sent.client_key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/)
    // On the device, and not counted as waiting while its first send is on its way.
    expect(queue.storedEntries(ACCOUNT).map((entry) => entry.key)).toEqual([sent.client_key])
    expect(queue.waitingCount()).toBe(0)
    expect(queue.unsentCount()).toBe(0)

    answer({ id: 1 })
    await vi.waitFor(() => {
      expect(saved).toHaveBeenCalledWith({ id: 1 })
    })
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
    expect(net.toast).not.toHaveBeenCalled()
  })

  // Lie-fi, a captive portal, or an iPhone just after its wifi dropped (navigator.onLine stays
  // true): the request neither answers nor fails. Up to 6.0.0 the orb sat in "Adding…" for 15 s.
  it('whose send never settles counts as waiting at 3 s, saying no answer came, not no connection', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      net.createTransaction.mockImplementationOnce(() => new Promise(() => undefined))
      expect((await queue.saveQuickEntry(body('Market run'))).kind).toBe('waiting')

      await vi.advanceTimersByTimeAsync(2_999)
      expect(queue.waitingCount()).toBe(0)
      expect(net.toast).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      const sent = net.createTransaction.mock.calls[0]?.[0] as { client_key: string }
      expect(queue.waitingEntries().map((entry) => entry.key)).toEqual([sent.client_key])
      expect(net.toast.mock.calls).toEqual([
        [ENTRY_QUEUE.waits('no-answer'), 'info', waitingToast()],
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('whose send lands after it was counted as waiting says it is in, in place of the notice', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let answer!: (row: unknown) => void
      net.createTransaction.mockImplementationOnce(
        () =>
          new Promise((done) => {
            answer = done
          })
      )
      const saved = vi.fn()
      await queue.saveQuickEntry(body('Market run'), saved)
      await vi.advanceTimersByTimeAsync(3_000)
      expect(queue.waitingCount()).toBe(1)

      answer({ id: 1 })
      await vi.waitFor(() => {
        expect(queue.waitingCount()).toBe(0)
      })
      // Said once, as the sender says it, on the channel "this entry waits" is on.
      expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.sent(1), 'success', {
        channel: writes.ENTRY_QUEUE_TOAST_CHANNEL,
      })
      expect(saved).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('known to be offline, or the origin out of reach, waits at once and sends nothing', async () => {
    for (const state of ['offline', 'unreachable'] as const) {
      net.state.connection = state
      const result = await queue.saveQuickEntry(body(`Market run ${state}`))
      expect(result).toEqual({ kind: 'waiting' })
    }
    expect(net.createTransaction).not.toHaveBeenCalled()
    expect(queue.waitingEntries().map((entry) => entry.body.description)).toEqual([
      'Market run offline',
      'Market run unreachable',
    ])
    // Offline says so; out of reach says no answer came.
    expect(net.toast.mock.calls).toEqual([
      [ENTRY_QUEUE.waits('connection'), 'info', waitingToast()],
      [ENTRY_QUEUE.waits('no-answer'), 'info', waitingToast()],
    ])
  })

  it('waits on this device when its send got no answer, and says so', async () => {
    const key = await addOffline('Market run')

    expect(queue.waitingCount()).toBe(1)
    expect(queue.storedEntries(ACCOUNT)).toEqual([
      expect.objectContaining({ key, profileId: 1, body: body('Market run') }),
    ])
    expect(net.toast).toHaveBeenCalledWith(ENTRY_QUEUE.waits('no-answer'), 'info', waitingToast())
  })

  it('waits for the profile open in this tab, whichever one another tab opens meanwhile', async () => {
    // The same module as the queue's: they were imported together after vi.resetModules.
    const scope = await import('../apiProfileScope')
    scope.openProfile(2, [2])
    // Another tab of the browser opens profile 5.
    localStorage.setItem('currentProfileId', '5')
    const key = await addOffline('Market run')
    expect(queue.storedEntries(ACCOUNT)).toEqual([expect.objectContaining({ key, profileId: 2 })])
  })

  it('says there is no connection when the browser went offline while it was on its way', async () => {
    net.createTransaction.mockImplementationOnce(async () => {
      net.state.connection = 'offline'
      throw noAnswer()
    })
    await queue.saveQuickEntry(body('Market run'))
    await vi.waitFor(() => {
      expect(queue.waitingCount()).toBe(1)
    })
    expect(net.toast).toHaveBeenCalledWith(ENTRY_QUEUE.waits('connection'), 'info', waitingToast())
  })

  it('refused on its first send, stays for Review with the Worker’s words', async () => {
    net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(400, 'Add an amount.'))

    expect((await queue.saveQuickEntry(body('Market run'))).kind).toBe('waiting')

    await vi.waitFor(() => {
      expect(queue.refusedCount()).toBe(1)
    })
    expect(queue.waitingEntries()[0]).toMatchObject({ refused: 'Add an amount.' })
    expect(net.toast).toHaveBeenCalledWith(ENTRY_QUEUE.refusedAtOnce, 'warning', {
      durationMs: 15_000,
      action: { label: 'Review', onClick: queue.openWaitingEntries },
    })
    // Nothing goes again without the person.
    expect(queue.unsentCount()).toBe(0)
  })

  it('is sent as before with nobody signed in to keep it for (local-first, signed out)', async () => {
    queue.setEntryQueueOwner('local')
    net.createTransaction.mockResolvedValueOnce({ id: 4 })
    expect(await queue.saveQuickEntry(body('Market run'))).toEqual({
      kind: 'saved',
      transaction: { id: 4 },
    })

    net.createTransaction.mockRejectedValueOnce(noAnswer())
    await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow("You're offline")
    expect(queue.waitingCount()).toBe(0)
    expect(queue.storedEntries('local')).toEqual([])
  })

  it('is sent as before when the device will not store it, and fails when no answer comes', async () => {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      net.createTransaction.mockResolvedValueOnce({ id: 5 })
      expect(await queue.saveQuickEntry(body('Market run'))).toEqual({
        kind: 'saved',
        transaction: { id: 5 },
      })
      net.createTransaction.mockRejectedValueOnce(noAnswer())
      await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow("You're offline")
      net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(400, 'Add an amount.'))
      await expect(queue.saveQuickEntry(body('Market run'))).rejects.toThrow('Add an amount.')
    } finally {
      setItem.mockRestore()
    }
    expect(queue.waitingCount()).toBe(0)
  })

  it('survives the app closing right after Add, and goes from the next start once its send is past', async () => {
    net.createTransaction.mockImplementationOnce(() => new Promise(() => undefined))
    await queue.saveQuickEntry(body('Market run'))
    const sent = net.createTransaction.mock.calls[0]?.[0] as { client_key: string }

    // Started again within a moment: the cut-off send may still land, so it is left alone.
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    expect(queue.waitingEntries().map((entry) => entry.key)).toEqual([sent.client_key])
    net.apiPost.mockResolvedValue({ id: 9 })
    expect(await sender.sendWaitingEntries()).toBe('wait')
    expect(net.apiPost).not.toHaveBeenCalled()

    // Past FIRST_SEND_HOLD_MS, it goes with its key.
    const item = queue.entryItem(ACCOUNT, sent.client_key)
    const stored = JSON.parse(localStorage.getItem(item) ?? '{}') as { sendingSince: number }
    stored.sendingSince -= queue.FIRST_SEND_HOLD_MS
    localStorage.setItem(item, JSON.stringify(stored))
    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(net.apiPost.mock.calls[0]?.[1]).toMatchObject({ client_key: sent.client_key })
    expect(queue.waitingCount()).toBe(0)
  })

  it('in another tab, is left to the tab sending it, and no tab says it is in twice', async () => {
    let answer!: (row: unknown) => void
    net.createTransaction.mockImplementationOnce(
      () =>
        new Promise((done) => {
          answer = done
        })
    )
    const tabA = queue
    await tabA.saveQuickEntry(body('Market run'), vi.fn())

    // Tab B: the same storage, modules of its own.
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    net.apiPost.mockResolvedValue({ id: 9 })
    expect(await sender.sendWaitingEntries()).toBe('wait')
    expect(net.apiPost).not.toHaveBeenCalled()

    answer({ id: 1 })
    await vi.waitFor(() => {
      expect(queue.storedEntries(ACCOUNT)).toEqual([])
    })
    expect(net.toast).not.toHaveBeenCalledWith(ENTRY_QUEUE.sent(1), 'success', expect.anything())
  })

  it('sent from another tab, is said to be in by the tab that said it waits', async () => {
    const key = await addOffline('Market run')
    const writesA = writes
    net.toast.mockClear()

    // Tab B sends it; tab A hears of it through storage.
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    net.apiPost.mockResolvedValue({ id: 9 })
    expect(await sender.sendWaitingEntries()).toBe('done')
    const landed = localStorage.getItem(queue.landedItem(ACCOUNT))
    expect(JSON.parse(landed ?? '{}')).toMatchObject({ keys: [key] })
    net.toast.mockClear()

    writesA.heardLanded(landed ?? '')
    expect(net.toast.mock.calls).toEqual([
      [ENTRY_QUEUE.sent(1), 'success', { channel: writes.ENTRY_QUEUE_TOAST_CHANNEL }],
    ])
    // Said once: hearing it again says nothing.
    writesA.heardLanded(landed ?? '')
    expect(net.toast).toHaveBeenCalledTimes(1)
  })

  it('signed out while its first send is on its way, asks first, as for one that waits', async () => {
    net.createTransaction.mockImplementationOnce(() => new Promise(() => undefined))
    await queue.saveQuickEntry(body('Market run'))
    expect(queue.waitingCount()).toBe(0)

    // App asks only when something is kept: the first send counts.
    expect(queue.keptEntryCount()).toBe(1)
    const answer = writes.confirmSignOutWithEntriesWaiting()
    const { confirmRequests, resolveConfirm } = await import('../confirmStore')
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    expect(confirmRequests()[0].message[0]).toBe("1 entry hasn't reached your account yet.")
    resolveConfirm(confirmRequests()[0].id, false)
    expect(await answer).toBe(false)
  })

  it('a 500 on its first send waits for the sender, as a 500 on a resend does', async () => {
    net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(500, 'Something went wrong.'))
    await queue.saveQuickEntry(body('Market run'))
    await vi.waitFor(() => {
      expect(queue.waitingCount()).toBe(1)
    })
    expect(queue.refusedCount()).toBe(0)
    expect(queue.unsentCount()).toBe(1)
    expect(net.toast).toHaveBeenCalledWith(ENTRY_QUEUE.waits('server'), 'info', waitingToast())
  })

  /** Undo on the last "this entry waits" notice. */
  const pressUndo = () => {
    const opts = net.toast.mock.calls.findLast(
      (call) => (call[2] as { action?: { label: string } } | undefined)?.action?.label === 'Undo'
    )?.[2] as { action: { onClick: () => void } }
    opts.action.onClick()
  }

  it('Undo of an entry never sent takes it out, and nothing is sent', async () => {
    net.state.connection = 'offline'
    await queue.saveQuickEntry(body('Market run'))
    pressUndo()
    await vi.waitFor(() => {
      expect(queue.storedEntries(ACCOUNT)).toEqual([])
    })
    expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.undone, 'success')

    net.state.connection = 'online'
    net.state.backOnline()
    await settled()
    expect(net.createTransaction).not.toHaveBeenCalled()
    expect(net.apiPost).not.toHaveBeenCalled()
    expect(net.apiDelete).not.toHaveBeenCalled()
  })

  // The first send reached the Worker and its answer was lost: the entry may be in the account.
  it('Undo after an answer lost on the way, then a reload, removes the row once back', async () => {
    const key = await addOffline('Market run')
    pressUndo()
    // Kept, marked, and no longer waiting, counted or asked about.
    expect(queue.storedEntries(ACCOUNT)).toEqual([
      expect.objectContaining({ key, sent: true, undone: true }),
    ])
    expect(queue.waitingCount()).toBe(0)
    expect(queue.keptEntryCount()).toBe(0)
    expect(await writes.confirmSignOutWithEntriesWaiting()).toBe(true)

    // A reload, then the connection is back: sent with its key (the Worker answers with the row
    // it saved), that row deleted in the entry's profile, and the entry gone. Nothing said.
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    net.toast.mockClear()
    net.apiPost.mockResolvedValue({ id: 41 })
    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(net.apiPost.mock.calls[0]?.[1]).toMatchObject({ client_key: key })
    expect(net.apiDelete).toHaveBeenCalledWith('/api/transactions/41?confirmCheckChange=true', {
      profileId: 1,
    })
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
    expect(net.toast).not.toHaveBeenCalled()
  })

  it('Undo with no answer to the delete keeps it for the next pass', async () => {
    await addOffline('Market run')
    pressUndo()
    net.apiPost.mockResolvedValue({ id: 41 })
    net.apiDelete.mockRejectedValueOnce(noAnswer())
    expect(await sender.sendWaitingEntries()).toBe('wait')
    expect(queue.storedEntries(ACCOUNT)).toHaveLength(1)
    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
  })

  it('Undo of one whose row was deleted since drops it, saying nothing', async () => {
    await addOffline('Market run')
    pressUndo()
    net.toast.mockClear()
    const gone = new ApiErrorCls(410, 'Deleted.')
    gone.code = 'CLIENT_KEY_DELETED'
    net.apiPost.mockRejectedValueOnce(gone)
    await sender.sendWaitingEntries()
    expect(queue.storedEntries(ACCOUNT)).toEqual([])
    expect(net.apiDelete).not.toHaveBeenCalled()
  })

  it('Undo while its first send and a resend are both out: no row stays, and nothing says it is in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let first!: (row: unknown) => void
    let resend!: (row: unknown) => void
    try {
      net.createTransaction.mockImplementationOnce(
        () =>
          new Promise((done) => {
            first = done
          })
      )
      net.apiPost.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resend = done
          })
      )
      await queue.saveQuickEntry(body('Market run'), vi.fn())
      await vi.advanceTimersByTimeAsync(3_000)
    } finally {
      vi.useRealTimers()
    }
    // The sender has it: the resend goes out once the origin answers.
    const pass = sender.sendWaitingEntries()
    await vi.waitFor(() => {
      expect(net.apiPost).toHaveBeenCalledTimes(1)
    })
    pressUndo()
    net.toast.mockClear()

    first({ id: 41 })
    resend({ id: 41 })
    await pass
    await vi.waitFor(() => {
      expect(queue.storedEntries(ACCOUNT)).toEqual([])
    })
    expect(net.apiDelete).toHaveBeenCalledWith('/api/transactions/41?confirmCheckChange=true', {
      profileId: 1,
    })
    expect(net.toast).not.toHaveBeenCalledWith(ENTRY_QUEUE.sent(1), 'success', expect.anything())
  })

  it('Undo in one tab: another tab removes the row, and says nothing', async () => {
    const key = await addOffline('Market run')
    pressUndo()
    await load()
    queue.setEntryQueueOwner(ACCOUNT)
    net.toast.mockClear()
    net.apiPost.mockResolvedValue({ id: 41 })
    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(net.apiPost.mock.calls[0]?.[1]).toMatchObject({ client_key: key })
    expect(net.apiDelete).toHaveBeenCalledTimes(1)
    expect(net.toast).not.toHaveBeenCalled()
  })

  it('Drop in Review of one that was sent marks it for removal; of a refused one, takes it out', async () => {
    const sentKey = await addOffline('Market run')
    writes.dropWaitingEntry(sentKey)
    expect(queue.storedEntries(ACCOUNT)).toEqual([
      expect.objectContaining({ key: sentKey, undone: true }),
    ])
    net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(400, 'Add an amount.'))
    await queue.saveQuickEntry(body('Bakery'))
    await vi.waitFor(() => {
      expect(queue.refusedCount()).toBe(1)
    })
    writes.dropWaitingEntry(queue.waitingEntries()[0].key)
    expect(queue.storedEntries(ACCOUNT).map((entry) => entry.key)).toEqual([sentKey])
  })

  it('"Drop them and sign out" leaves an undone entry for the sender', async () => {
    await addOffline('Market run')
    pressUndo()
    await addOffline('Bakery')
    writes.dropAllWaitingEntries()
    expect(queue.storedEntries(ACCOUNT)).toEqual([expect.objectContaining({ undone: true })])
  })

  it('in local-first, an add answered after 5 s is saved once and says so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      queue.setEntryQueueOwner('local')
      net.createTransaction.mockImplementationOnce(
        () =>
          new Promise((done) => {
            setTimeout(() => {
              done({ id: 6 })
            }, 5_000)
          })
      )
      let result: unknown
      void queue.saveQuickEntry(body('Market run')).then((r) => {
        result = r
      })
      await vi.advanceTimersByTimeAsync(5_000)
      await vi.waitFor(() => {
        expect(result).toEqual({ kind: 'saved', transaction: { id: 6 } })
      })
      expect(net.createTransaction).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Undo on "Entry added" deletes the row it saved', async () => {
    await writes.removeSavedEntry(7)
    expect(net.deleteTransaction).toHaveBeenCalledWith(7, { confirmCheckChange: true })
    expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.undone, 'success')

    net.deleteTransaction.mockRejectedValueOnce(new ApiErrorCls(0, "You're offline."))
    await writes.removeSavedEntry(7)
    expect(net.toast).toHaveBeenLastCalledWith("You're offline.", 'error')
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
    expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.sent(2), 'success', {
      channel: writes.ENTRY_QUEUE_TOAST_CHANNEL,
    })
  })

  // On an iPhone the wifi came back as the add gave up: "this entry waits" and "the entry that
  // was waiting is in your account" showed at once, one over the other (6.0.0).
  it('say they are in in place of the notice that one waits, never under it', async () => {
    const toasts = await import('../toastStore')
    await addOffline('Market run')
    // What queueEntry asked api.toast for, shown as the real store shows it.
    toasts.addToast(ENTRY_QUEUE.waits('connection'), 'info', {
      channel: writes.ENTRY_QUEUE_TOAST_CHANNEL,
    })
    toasts.addToast('Saved your budget.', 'success')
    net.apiPost.mockResolvedValue({ id: 9 })

    expect(await sender.sendWaitingEntries()).toBe('done')

    expect(toasts.toasts().map((t) => t.message)).toEqual(['Saved your budget.'])
    expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.sent(1), 'success', {
      channel: writes.ENTRY_QUEUE_TOAST_CHANNEL,
    })
    for (const t of toasts.toasts()) toasts.removeToast(t.id)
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
      ENTRY_QUEUE.refused(1),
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
    const { CLIENT_KEY_DELETED } = await import('../../../../shared/clientKeyDeleted')
    const { CLIENT_KEY } = await import('../../../../shared/clientKey.messages')
    const { apiErrorFrom } = await import('../apiError')
    await addOffline('Market run')
    const nextKey = await addOffline('Bakery')
    const deleted = await apiErrorFrom(
      new Response(JSON.stringify({ error: CLIENT_KEY.deleted, code: CLIENT_KEY_DELETED }), {
        status: 410,
        headers: { 'Content-Type': 'application/json' },
      })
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
      ENTRY_QUEUE.refused(1),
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
  it('waits too when Token Circles cannot take it right now, 500 to 504', async () => {
    for (const status of [500, 502, 503, 504]) {
      net.createTransaction.mockRejectedValueOnce(new ApiErrorCls(status, 'Try again shortly.'))
      expect((await queue.saveQuickEntry(body(`entry ${status}`))).kind).toBe('waiting')
    }
    await vi.waitFor(() => {
      expect(queue.waitingCount()).toBe(4)
    })
    expect(net.toast).toHaveBeenLastCalledWith(ENTRY_QUEUE.waits('server'), 'info', waitingToast())
    expect(queue.unsentCount()).toBe(4)
    expect(queue.refusedCount()).toBe(0)
  })

  // Two tabs rewriting one list could each drop the other's entry.
  it('keeps each entry in an item of its own, and rewrites no other', async () => {
    await addOffline('Market run')
    const written = vi.spyOn(localStorage, 'setItem')
    try {
      const key = await addOffline('Bakery')
      // Its own item only: kept marked as on its first send, then unmarked when handed over.
      expect([...new Set(written.mock.calls.map((call) => call[0]))]).toEqual([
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

  it.each([
    ['is gone', { code: PROFILE_GONE }, HOUSEHOLD_ACCESS.profileGone],
    ['is only looked at', {}, HOUSEHOLD_ACCESS.viewOnly],
  ])(
    'keeps a refusal about a profile that %s apart from one about the entry',
    async (_, of, says) => {
      const gone = await addOffline('Market run')
      const wrong = await addOffline('Bakery')
      net.apiPost
        .mockRejectedValueOnce(Object.assign(new ApiErrorCls(403, says), of))
        .mockRejectedValueOnce(new ApiErrorCls(400, 'Choose a category from the list.'))

      await sender.sendWaitingEntries()

      const byKey = new Map(queue.waitingEntries().map((entry) => [entry.key, entry]))
      expect(byKey.get(gone)?.profileBlocked).toBe(true)
      expect(byKey.get(wrong)?.profileBlocked).toBeUndefined()
      expect(byKey.get(wrong)?.refused).toBe('Choose a category from the list.')
    }
  )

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

// The Transactions list shows a waiting entry until the list has read its row
// (features/transactionsRedesign/QueuedRows.tsx): the entry leaves the waiting list as its send is
// answered, so the sender notes it as landed first, with the row's id, and nothing is in neither.
describe('an entry sent from the waiting list', () => {
  it('is noted as landed, with its row, before it leaves the list', async () => {
    const key = await addOffline('Market run')
    const seen: Array<{ waiting: boolean; landed: number | null | undefined }> = []
    const { createRoot, createEffect } = await import('solid-js')
    const dispose = createRoot((done) => {
      createEffect(() => {
        seen.push({
          waiting: queue.waitingEntries().some((entry) => entry.key === key),
          landed: queue.landedEntries().find((one) => one.entry.key === key)?.id,
        })
      })
      return done
    })
    net.apiPost.mockResolvedValue({ id: 9 })

    expect(await sender.sendWaitingEntries()).toBe('done')
    dispose()

    expect(seen.at(-1)).toEqual({ waiting: false, landed: 9 })
    // Never out of both: each moment has it waiting, landed, or both.
    expect(seen.every((moment) => moment.waiting || moment.landed !== undefined)).toBe(true)
    expect(queue.landedEntries()[0]?.entry.body.description).toBe('Market run')
  })

  it('whose first send lands after it was counted as waiting is noted too', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let answer!: (row: unknown) => void
      net.createTransaction.mockImplementationOnce(
        () =>
          new Promise((done) => {
            answer = done
          })
      )
      await queue.saveQuickEntry(body('Market run'))
      await vi.advanceTimersByTimeAsync(3_000)
      expect(queue.waitingCount()).toBe(1)

      answer({ id: 4 })
      await vi.waitFor(() => {
        expect(queue.waitingCount()).toBe(0)
      })
      expect(queue.landedEntries().map((one) => one.id)).toEqual([4])
    } finally {
      vi.useRealTimers()
    }
  })

  it('is not noted when it never showed as waiting, was refused, or was dropped', async () => {
    // Answered in a moment: it never counted as waiting.
    net.createTransaction.mockResolvedValueOnce({ id: 1 })
    await queue.saveQuickEntry(body('Bakery'))
    await vi.waitFor(() => {
      expect(net.createTransaction).toHaveBeenCalledTimes(1)
    })
    await settled()

    const refused = await addOffline('Market run')
    const dropped = await addOffline('Corner shop')
    writes.dropWaitingEntry(dropped)
    net.apiPost.mockRejectedValueOnce(new ApiErrorCls(400, 'Choose one of your accounts.'))
    net.apiPost.mockResolvedValue({ id: 9 })

    expect(await sender.sendWaitingEntries()).toBe('done')
    expect(queue.waitingEntries().map((entry) => entry.key)).toEqual([refused])
    expect(queue.landedEntries()).toEqual([])
  })

  it('is forgotten once its row is shown, and after LANDED_HOLD_MS whatever happens', async () => {
    const entry = { key: 'k-1', body: body('Market run'), profileId: 1, madeAt: 1 }
    queue.noteLanded(entry, 9)
    queue.forgetLanded('k-1')
    expect(queue.landedEntries()).toEqual([])

    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      queue.noteLanded(entry, 9)
      now.mockReturnValue(1_000 + queue.LANDED_HOLD_MS)
      queue.noteLanded({ ...entry, key: 'k-2' }, 10)
      expect(queue.landedEntries().map((one) => one.entry.key)).toEqual(['k-2'])
    } finally {
      now.mockRestore()
    }
  })
})
