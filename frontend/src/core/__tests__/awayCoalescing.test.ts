/**
 * Another tab's write while this one is away, and the return that revalidates everything: each
 * endpoint read once, and a window that is on screen, though not focused, follows the other tab
 * at once.
 *
 * Release case s08 5.2 found Transactions read transactions, accounts, transfer-reviews and people
 * twice each on a return after 61 s with another tab's write in between: tabSync bumped them for
 * the write as it came (core/tabSync.ts), and the return bumped everything again. The review of
 * #878 then found the first fix, holding another tab's writes from a blur until the return, kept
 * a visible window (two side by side, or focus in the captcha's frame) from following them.
 *
 * Now a hidden page holds another tab's writes and bumps them with its return, a visible one
 * bumps them at once, and a return after a minute revalidates everything unless this tab read
 * what is on screen anew within the last few seconds, on a clock that only moves forward. Counting
 * by counter was not enough: the Transactions list follows categories, receipts and tags as well,
 * so revalidating only the counters the write left alone still read it twice.
 */
import { createEffect, createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AWAY_THRESHOLD_MS, initDataRevalidation } from '../dataRevalidation'
import {
  __resetDataVersionsForTest,
  __setMonotonicClockForTest,
  entityVersion,
} from '../dataVersions'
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

const TOUCHED = ['transactions', 'accounts', 'transfer-reviews', 'people']

/** Another tab of this account writes a transaction. */
function otherTabWrites() {
  channel?.onmessage?.({
    data: { kind: 'tc-write', owner: 'account-12', profileId: 1, tags: TOUCHED },
  } as MessageEvent)
}

/** The wall clock the away window is measured on, and the one that only moves forward. */
let wall = 1_000_000
let steady = 5_000
let hidden = false
let stop: (() => void) | null = null
let dispose: (() => void) | null = null
const suspend = makeSource()
const resume = makeSource()
const reconnect = makeSource()

/**
 * How often a page following the four touched counters reads, one following categories, and the
 * Transactions list, which follows transactions with categories, receipts and tags
 * (TransactionsRedesign.tsx): release case 5.2 counts its reads.
 */
let reads = 0
let categoryReads = 0
let listReads = 0

/** Time passes: `wallMs` on the wall clock, `steadyMs` (default the same) on the steady one. */
function pass(wallMs: number, steadyMs = wallMs) {
  wall += wallMs
  steady += steadyMs
}

beforeEach(() => {
  __resetDataVersionsForTest()
  __setMonotonicClockForTest(() => steady)
  localStorage.setItem('currentProfileId', '1')
  wall = 1_000_000
  steady = 5_000
  hidden = false
  reads = 0
  categoryReads = 0
  listReads = 0
  startTabSync('account-12', fakeChannel)
  stop = initDataRevalidation({
    suspendSources: [suspend.subscribe],
    resumeSources: [resume.subscribe],
    reconnectSources: [reconnect.subscribe],
    now: () => wall,
    hidden: () => hidden,
  })
  dispose = createRoot((done) => {
    let first = true
    createEffect(() => {
      for (const tag of TOUCHED) entityVersion(tag)
      if (first) first = false
      else reads += 1
    })
    let firstCategories = true
    createEffect(() => {
      entityVersion('categories')
      if (firstCategories) firstCategories = false
      else categoryReads += 1
    })
    let firstList = true
    createEffect(() => {
      for (const tag of ['transactions', 'categories', 'receipts', 'tags']) entityVersion(tag)
      if (firstList) firstList = false
      else listReads += 1
    })
    return done
  })
  // The page loaded a while ago: nothing it shows is fresh any more.
  pass(10 * AWAY_THRESHOLD_MS)
})

afterEach(() => {
  dispose?.()
  stop?.()
  stopTabSync()
  __setMonotonicClockForTest(null)
  localStorage.removeItem('currentProfileId')
})

describe("another tab's write, with this window on screen", () => {
  it('is read at once while this tab is here', () => {
    otherTabWrites()
    expect(reads).toBe(1)
  })

  it('is read at once when the window is visible but not focused', () => {
    // Two windows side by side, or focus in the captcha's frame: a blur, no hidden page.
    suspend.fire()
    otherTabWrites()

    expect(reads).toBe(1)
  })

  it('is not read again by a return right after it, whatever else the page follows', () => {
    suspend.fire()
    otherTabWrites()
    expect(reads).toBe(1)
    expect(listReads).toBe(1)

    // As release case 5.2 does it: the wall clock says a minute, the write was a moment ago.
    pass(AWAY_THRESHOLD_MS + 1_000, 1_000)
    resume.fire()

    expect(reads).toBe(1)
    expect(listReads).toBe(1)
  })

  it('is followed by the whole revalidation on a return well after it', () => {
    suspend.fire()
    otherTabWrites()
    pass(AWAY_THRESHOLD_MS + 1_000)
    resume.fire()

    expect(reads).toBe(2)
    expect(listReads).toBe(2)
    expect(categoryReads).toBe(1)
  })
})

describe("another tab's write, with this page hidden", () => {
  it('is held, and read once on a return after more than a minute', () => {
    hidden = true
    suspend.fire()
    otherTabWrites()
    expect(reads).toBe(0)

    pass(AWAY_THRESHOLD_MS + 1_000)
    hidden = false
    resume.fire()

    expect(reads).toBe(1)
    expect(categoryReads).toBe(1)
  })

  it('is read on a return after a moment too, though the return itself reads nothing', () => {
    hidden = true
    suspend.fire()
    otherTabWrites()
    pass(1_000)
    hidden = false
    resume.fire()

    expect(reads).toBe(1)
    expect(categoryReads).toBe(0)
  })

  it('is not read again on the return when the connection came back meanwhile', () => {
    hidden = true
    suspend.fire()
    otherTabWrites()
    reconnect.fire()
    expect(reads).toBe(1)

    pass(AWAY_THRESHOLD_MS + 1_000, 1_000)
    hidden = false
    resume.fire()

    expect(reads).toBe(1)
  })
})
