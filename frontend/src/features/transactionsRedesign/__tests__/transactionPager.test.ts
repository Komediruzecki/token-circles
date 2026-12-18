/**
 * The Transactions list's pager (transactionPager.ts): one request at a time, stale answers
 * ignored, rows once each, and cursors that survive equal dates and rows deleted mid-scroll.
 *
 * The "server" here is the shared selector over an array (shared/transactionPage.ts), the same
 * code local-first answers with, so a page is cut exactly as both runtimes cut it.
 */
import { describe, expect, it } from 'vitest'
import { selectTransactionPage } from '../../../../../shared/transactionPage'
import { dedupe, TransactionPager } from '../transactionPager'
import type {
  PageLookups,
  PageRow,
  TransactionPageQuery,
} from '../../../../../shared/transactionPage'
import type { BaseQuery } from '../transactionPager'

interface Row extends PageRow {
  id: number
  date: string
  amount: number
  type: string
  profile_id: number
}

const lookups: PageLookups<Row> = {
  activeProfileId: 1,
  categoryOf: () => undefined,
  accountName: () => undefined,
  tagsOf: () => [],
  nettedGroups: new Set(),
}

const BASE: BaseQuery = { sort: 'date', order: 'desc' }

/** `n` rows, `perDay` to a day, newest day first in the list. */
function ledger(n: number, perDay = 3): Row[] {
  const rows: Row[] = []
  for (let i = 1; i <= n; i++) {
    const day = 28 - Math.floor((i - 1) / perDay)
    rows.push({
      id: i,
      date: `2026-02-${String(Math.max(day, 1)).padStart(2, '0')}`,
      amount: i,
      type: 'expense',
      profile_id: 1,
    })
  }
  return rows
}

interface Call {
  query: TransactionPageQuery
  signal: AbortSignal
  resolve: () => void
  reject: (err: unknown) => void
}

/** A server whose answers wait until the test lets them go, cut from `rows` when let go. */
function heldServer(rows: () => Row[]) {
  const calls: Call[] = []
  let inFlight = 0
  let maxInFlight = 0
  const fetchPage = (query: TransactionPageQuery, signal: AbortSignal) => {
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    return new Promise<ReturnType<typeof selectTransactionPage<Row>>>((resolve, reject) => {
      const call: Call = {
        query,
        signal,
        resolve: () => {
          inFlight -= 1
          resolve(selectTransactionPage(rows(), query, lookups, 'EUR'))
        },
        reject: (err) => {
          inFlight -= 1
          reject(err instanceof Error ? err : new Error(String(err)))
        },
      }
      signal.addEventListener('abort', () => {
        inFlight -= 1
        reject(new Error('aborted'))
      })
      calls.push(call)
    })
  }
  return {
    calls,
    fetchPage,
    get maxInFlight() {
      return maxInFlight
    },
  }
}

/** A server that answers at once. */
function instantServer(rows: () => Row[]) {
  let calls = 0
  return {
    get calls() {
      return calls
    },
    fetchPage: async (query: TransactionPageQuery) => {
      calls += 1
      return selectTransactionPage(rows(), query, lookups, 'EUR')
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Ids in the list's order: newest day first, and within a day the last added first. */
function ordered(rows: readonly Row[], order: 'asc' | 'desc' = 'desc'): number[] {
  const sign = order === 'desc' ? -1 : 1
  return [...rows]
    .sort((a, b) => sign * (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    .map((row) => row.id)
}

function idsOf(pager: TransactionPager<Row>): number[] {
  return pager.loadedRows().map((row) => row.id)
}

describe('the transactions pager', () => {
  it('loads the first page with the totals, then pages on request, newest first', async () => {
    const rows = ledger(120)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    await settle()
    expect(pager.phase).toBe('ready')
    expect(idsOf(pager)).toEqual(ordered(rows).slice(0, 50))
    expect(pager.summary?.count).toBe(120)
    expect(pager.tail).toBe('more')

    pager.want(true)
    await settle()
    pager.want(true)
    await settle()
    expect(idsOf(pager)).toEqual(ordered(rows))
    expect(pager.tail).toBe('done')
    // Asked for more at the end: nothing to ask.
    pager.want(true)
    await settle()
    expect(server.calls).toBe(3)
  })

  it('has one request out at a time, however often the screen asks during a fling', async () => {
    const rows = ledger(400)
    const server = heldServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    server.calls[0]!.resolve()
    await settle()
    // A fling: the screen says "near the end" on every frame while the next page is out.
    for (let frame = 0; frame < 30; frame++) pager.want(true)
    expect(server.calls).toHaveLength(2)
    for (let page = 0; page < 5; page++) {
      for (let frame = 0; frame < 10; frame++) pager.want(true)
      server.calls[server.calls.length - 1]!.resolve()
      await settle()
      pager.want(true)
    }
    expect(server.maxInFlight).toBe(1)
    expect(pager.stats.maxInFlight).toBe(1)
    // One page per answer, never a burst.
    expect(server.calls).toHaveLength(7)
    expect(idsOf(pager)).toEqual(ordered(rows).slice(0, 300))
  })

  it('aborts the request out when the filter changes, and ignores its answer', async () => {
    const rows = ledger(80)
    const server = heldServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    const first = server.calls[0]!
    pager.reset({ ...BASE, type: 'income' })
    expect(first.signal.aborted).toBe(true)
    // The old answer arrives anyway (local-first cannot abort): it is not shown.
    first.resolve()
    await settle()
    expect(pager.phase).toBe('first')
    expect(idsOf(pager)).toEqual([])
    server.calls[1]!.resolve()
    await settle()
    expect(pager.phase).toBe('ready')
    // No income in the ledger: the new list is empty, not the old one's rows.
    expect(idsOf(pager)).toEqual([])
    expect(pager.tail).toBe('done')
  })

  it('keeps the old rows, marked stale, until the new first page is in', async () => {
    const rows = ledger(20)
    const server = heldServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    server.calls[0]!.resolve()
    await settle()
    pager.reset({ ...BASE, order: 'asc' })
    expect(pager.stale).toBe(true)
    expect(idsOf(pager)).toHaveLength(20)
    server.calls[1]!.resolve()
    await settle()
    expect(pager.stale).toBe(false)
    expect(idsOf(pager)).toEqual(ordered(rows, 'asc'))
  })

  it('walks equal dates without a repeat or a gap', async () => {
    // Every row on one day: only the id orders them.
    const rows = ledger(130, 1000)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    await settle()
    for (let i = 0; i < 5; i++) {
      pager.want(true)
      await settle()
    }
    const ids = idsOf(pager)
    expect(ids).toHaveLength(130)
    expect(new Set(ids).size).toBe(130)
    expect(ids).toEqual([...ids].sort((a, b) => b - a))
  })

  it('carries on after rows above and below the cursor are deleted', async () => {
    let rows = ledger(100)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    await settle()
    const shown = idsOf(pager)
    const order = ordered(rows)
    // Delete the row the cursor names (the last shown), one above it and one still to come.
    const below = order[60]!
    const gone = new Set([shown[49]!, shown[10]!, below])
    rows = rows.filter((r) => !gone.has(r.id))
    pager.want(true)
    await settle()
    const next = idsOf(pager).slice(50)
    expect(next).toEqual(order.slice(50).filter((id) => id !== below))
    expect(next).toHaveLength(49)
  })

  it('drops a row it already holds when a later page brings it again', () => {
    const a = { id: 1 }
    const b = { id: 2 }
    expect(dedupe([a, b, { id: 2 }, { id: 3 }], new Set([1]))).toEqual([b, { id: 3 }])
  })

  it('refetches the stretch on screen after a write, with the totals, in one request', async () => {
    let rows = ledger(150)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    await settle()
    pager.want(true)
    await settle()
    expect(server.calls).toBe(2)
    // A new entry on the newest day, and one edited away.
    rows = [{ id: 999, date: '2026-02-28', amount: 5, type: 'income', profile_id: 1 }, ...rows]
    rows = rows.filter((r) => r.id !== 30)
    pager.refresh()
    await settle()
    expect(server.calls).toBe(3)
    const ids = idsOf(pager)
    expect(ids[0]).toBe(999)
    expect(ids).not.toContain(30)
    expect(ids).toHaveLength(100)
    expect(pager.summary?.count).toBe(150)
    expect(pager.summary?.income_count).toBe(1)
    // The next page carries on from where the refreshed stretch ends.
    pager.want(true)
    await settle()
    expect(idsOf(pager)).toHaveLength(150)
    expect(new Set(idsOf(pager)).size).toBe(150)
  })

  it('drops far segments, keeps their height, and fetches exactly them again', async () => {
    const rows = ledger(300)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({
      fetchPage: server.fetchPage,
      onChange: () => {},
      sizeOf: (seg) => (seg.rows?.length ?? 0) * 60,
    })
    pager.reset(BASE)
    await settle()
    for (let i = 0; i < 5; i++) {
      pager.want(true)
      await settle()
    }
    expect(pager.loadedCount()).toBe(300)
    const last = pager.segments[pager.segments.length - 1]!
    pager.drop(150, (seg) => seg === last || pager.segments.indexOf(seg) >= 3)
    expect(pager.loadedCount()).toBe(150)
    const dropped = pager.segments.filter((seg) => seg.state === 'dropped')
    expect(dropped).toHaveLength(3)
    expect(dropped.map((seg) => seg.size)).toEqual([3000, 3000, 3000])
    expect(dropped.map((seg) => seg.count)).toEqual([50, 50, 50])

    const calls = server.calls
    pager.want(false, [dropped[1]!.key])
    await settle()
    expect(server.calls).toBe(calls + 1)
    const back = pager.segments.find((seg) => seg.key === dropped[1]!.key)!
    expect(back.state).toBe('ready')
    expect(back.rows!.map((r) => r.id)).toEqual(ordered(rows).slice(50, 100))
  })

  it('shows a failed next page as failed, and tries again on retry', async () => {
    const rows = ledger(80)
    let fail = false
    const pager = new TransactionPager<Row>({
      fetchPage: async (query) => {
        if (fail) throw new Error('offline')
        return selectTransactionPage(rows, query, lookups, 'EUR')
      },
      onChange: () => {},
    })
    pager.reset(BASE)
    await settle()
    fail = true
    pager.want(true)
    await settle()
    expect(pager.tail).toBe('failed')
    // A failure is not retried behind the person's back.
    pager.want(true)
    await settle()
    expect(pager.tail).toBe('failed')
    fail = false
    pager.retry()
    await settle()
    expect(pager.tail).toBe('done')
    expect(idsOf(pager)).toHaveLength(80)
  })

  it('settles when the first page fails while a refresh waits its turn', async () => {
    const server = heldServer(() => ledger(10))
    const pager = new TransactionPager<Row>({ fetchPage: server.fetchPage, onChange: () => {} })
    pager.reset(BASE)
    // A write lands while the first page is out, and then that page fails. Code that waits for
    // the list to settle after a write (unlinking a transfer) must not wait for ever.
    pager.refresh()
    server.calls[0]!.reject(new Error('offline'))
    await settle()
    expect(pager.phase).toBe('failed')
    let settledNow = false
    void pager.settled().then(() => {
      settledNow = true
    })
    await settle()
    expect(settledNow).toBe(true)
  })

  it('does not take a refresh of an empty top stretch for the end of the list', async () => {
    let rows = ledger(200)
    const server = instantServer(() => rows)
    const pager = new TransactionPager<Row>({
      fetchPage: server.fetchPage,
      onChange: () => {},
      sizeOf: (seg) => (seg.rows?.length ?? 0) * 60,
    })
    pager.reset(BASE)
    await settle()
    pager.want(true)
    await settle()
    pager.want(true)
    await settle()
    expect(pager.loadedCount()).toBe(150)
    const top = pager.segments[0]!
    const gone = new Set(top.rows!.map((row) => row.id))
    pager.drop(50, (seg) => seg === top)
    // Every row on screen is deleted in another tab; each write refreshes the stretch on screen.
    rows = rows.filter((row) => !gone.has(row.id))
    pager.refresh()
    await settle()
    expect(pager.loadedCount()).toBe(0)
    pager.refresh()
    await settle()
    // The stretches below stay what they were: nothing loaded twice, no stretch overlapping
    // another, and the list still ends after them.
    expect(pager.tail).toBe('more')
    const loaded = idsOf(pager)
    const below = pager.segments.filter((seg) => seg.state === 'dropped')
    expect(below).toHaveLength(2)
    pager.want(
      false,
      below.map((seg) => seg.key)
    )
    await settle()
    pager.want(
      false,
      pager.segments.filter((s) => s.state === 'dropped').map((s) => s.key)
    )
    await settle()
    pager.want(true)
    await settle()
    const all = idsOf(pager)
    expect(new Set(all).size).toBe(all.length)
    expect(all).toEqual(ordered(rows))
    expect(loaded.some((id) => gone.has(id))).toBe(false)
  })

  it('reports a failed first page, and starts over on retry', async () => {
    let fail = true
    const rows = ledger(10)
    const pager = new TransactionPager<Row>({
      fetchPage: async (query) => {
        if (fail) throw new Error('offline')
        return selectTransactionPage(rows, query, lookups, 'EUR')
      },
      onChange: () => {},
    })
    pager.reset(BASE)
    await settle()
    expect(pager.phase).toBe('failed')
    fail = false
    pager.retry()
    await settle()
    expect(pager.phase).toBe('ready')
    expect(idsOf(pager)).toHaveLength(10)
  })
})
