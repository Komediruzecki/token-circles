/**
 * Another tab's write while this one is away, and the return that revalidates everything: one
 * update, so each page reads each endpoint once.
 *
 * Release case s08 5.2 found Transactions read transactions, accounts, transfer-reviews and people
 * twice each on a return after 61 s with another tab's write in between: tabSync bumped them for
 * the write as it came (core/tabSync.ts), and the return bumped everything again in an update of
 * its own (core/dataRevalidation.ts). Now another tab's write is held while this tab is away and
 * bumped with the return.
 */
import { createEffect, createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AWAY_THRESHOLD_MS, initDataRevalidation } from '../dataRevalidation'
import { __resetDataVersionsForTest, entityVersion } from '../dataVersions'
import { startTabSync, stopTabSync } from '../tabSync'
import type { TabChannel, TabChannelFactory } from '../tabSync'

/** A manually fired event source, standing in for blur / focus / online. */
function makeSource() {
  const listeners = new Set<() => void>()
  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    fire: () => {
      for (const fn of listeners) fn()
    },
  }
}

let channel: TabChannel | null = null
const fakeChannel: TabChannelFactory = () => {
  channel = { onmessage: null, postMessage: () => undefined, close: () => undefined }
  return channel
}

/** Another tab of this account writes a transaction. */
function otherTabWrites() {
  channel?.onmessage?.({
    data: {
      kind: 'tc-write',
      owner: 'account-12',
      profileId: 1,
      tags: ['transactions', 'accounts', 'transfer-reviews', 'people'],
    },
  } as MessageEvent)
}

let t = 1_000_000
let stop: (() => void) | null = null
let dispose: (() => void) | null = null
const suspend = makeSource()
const resume = makeSource()
const reconnect = makeSource()

/** How many times a page following these four counters would read: once per update. */
let reads = 0

beforeEach(() => {
  __resetDataVersionsForTest()
  localStorage.setItem('currentProfileId', '1')
  t = 1_000_000
  reads = 0
  startTabSync('account-12', fakeChannel)
  stop = initDataRevalidation({
    suspendSources: [suspend.subscribe],
    resumeSources: [resume.subscribe],
    reconnectSources: [reconnect.subscribe],
    now: () => t,
  })
  dispose = createRoot((done) => {
    let first = true
    createEffect(() => {
      for (const tag of ['transactions', 'accounts', 'transfer-reviews', 'people']) {
        entityVersion(tag)
      }
      if (first) first = false
      else reads += 1
    })
    return done
  })
})

afterEach(() => {
  dispose?.()
  stop?.()
  stopTabSync()
  localStorage.removeItem('currentProfileId')
})

describe("another tab's write, and this tab away", () => {
  it('is read at once while this tab is here', () => {
    otherTabWrites()
    expect(reads).toBe(1)
  })

  it('is read once on a return after more than a minute, with everything the return reads', () => {
    suspend.fire()
    otherTabWrites()
    expect(reads).toBe(0)

    t += AWAY_THRESHOLD_MS + 1_000
    resume.fire()

    expect(reads).toBe(1)
  })

  it('is read on a return after a moment too, though the return itself reads nothing', () => {
    suspend.fire()
    otherTabWrites()
    t += 1_000
    resume.fire()

    expect(reads).toBe(1)
  })

  it('is not read again on the return when the connection came back meanwhile', () => {
    suspend.fire()
    otherTabWrites()
    reconnect.fire()
    expect(reads).toBe(1)

    t += 1_000
    resume.fire()

    expect(reads).toBe(1)
  })
})
