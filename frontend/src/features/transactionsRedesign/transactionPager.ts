/**
 * The Transactions list's pages: what is loaded, what to ask for next, and what to drop.
 *
 * The list is a run of segments, each a stretch of rows between two cursors (shared/transactionPage.ts):
 * `after` (exclusive, null at the top of the list) and `until` (inclusive, the cursor of its last
 * row). A segment far from the screen gives its rows up and keeps its cursors, its row count and
 * the height it took, so the list keeps its length and the segment can be fetched again, exactly
 * that stretch, when the person scrolls back to it.
 *
 * One request at a time, always. A request is a job: the first page of a new filter, a refresh of
 * the stretch on screen after a write, a dropped segment coming back, or the next page. Jobs wait
 * their turn and are never queued twice, so a fast fling asks for one page, then the next once that
 * one is in, and never a burst. A new filter starts a new generation: the request in flight is
 * aborted and whatever it answers later is ignored.
 *
 * Pure: no DOM and no Solid. TransactionsRedesign drives it through `onChange`.
 */
import { cursorOf, dayOf, PAGE_LIMIT_MAX, PAGE_SIZE } from '../../../../shared/transactionPage'
import type {
  DayTotal,
  KeyedRow,
  PageSummary,
  TransactionPageAnswer,
  TransactionPageQuery,
} from '../../../../shared/transactionPage'

/** A filter set: the query without the paging fields the pager fills in. */
export type BaseQuery = Omit<TransactionPageQuery, 'limit' | 'cursor' | 'until' | 'withSummary'>

/** Where a refresh's stretch ends: at the end of the list, or at `bound` (inclusive). */
interface RefreshEnd {
  reachesEnd: boolean
  bound: string | null
}

export type PagerRow = KeyedRow

export type FetchPage<R> = (
  query: TransactionPageQuery,
  signal: AbortSignal
) => Promise<TransactionPageAnswer<R>>

export interface Segment<R> {
  readonly key: number
  /** Exclusive start; null at the top of the list. */
  after: string | null
  /** Inclusive end: the cursor of the last row the server answered for this stretch. */
  until: string | null
  /** Null while dropped. */
  rows: R[] | null
  /** The rows it held when last loaded. */
  count: number
  firstDay: string | null
  lastDay: string | null
  /** The height its rows took when it was dropped (filled in by the view), 0 when unknown. */
  size: number
  state: 'ready' | 'dropped' | 'loading' | 'failed'
}

/** What lies past the last segment. */
export type Tail = 'more' | 'loading' | 'failed' | 'done'

export type Phase = 'idle' | 'first' | 'ready' | 'failed'

export type JobKind = 'first' | 'refresh' | 'segment' | 'next'

export interface PagerOptions<R> {
  fetchPage: FetchPage<R>
  onChange: () => void
  /** The height a segment's rows take on screen now, kept when it is dropped. */
  sizeOf?: (seg: Segment<R>) => number
  pageSize?: number
  /** The most rows one refetch asks for. */
  windowLimit?: number
}

export class TransactionPager<R extends PagerRow> {
  readonly pageSize: number
  readonly windowLimit: number
  private readonly fetchPage: FetchPage<R>
  private readonly onChange: () => void
  private readonly sizeOf: (seg: Segment<R>) => number

  private base: BaseQuery | null = null
  private gen = 0
  private nextKey = 1
  private controller: AbortController | null = null
  private running: JobKind | null = null
  private wantNext = false
  private wantRefresh = false
  private wantedSegments: number[] = []
  /** The segment on screen, so a refresh refetches the stretch the person is looking at. */
  private onScreen: number | null = null
  /** Settles the request in flight's count when it is aborted, before its promise does. */
  private settle: (() => void) | null = null

  segments: Segment<R>[] = []
  tail: Tail = 'more'
  phase: Phase = 'idle'
  /** Why the first page failed, while the phase is 'failed' (core/loadFailure.ts words it). */
  failure: unknown = null
  /** The previous filter's rows stay readable, marked stale, until the new first page is in. */
  stale = false
  summary: PageSummary | null = null
  readonly dayTotals = new Map<string, DayTotal>()
  /** Rows the last page added, and how many pages have come in, for the live region. */
  lastAdded = 0
  loads = 0
  /** Requests started, and the most that were ever out at once: the tests count both. */
  readonly stats = { started: 0, maxInFlight: 0, inFlight: 0 }

  constructor(options: PagerOptions<R>) {
    this.fetchPage = options.fetchPage
    this.onChange = options.onChange
    this.sizeOf = options.sizeOf ?? (() => 0)
    this.pageSize = options.pageSize ?? PAGE_SIZE
    this.windowLimit = Math.min(options.windowLimit ?? PAGE_LIMIT_MAX, PAGE_LIMIT_MAX)
  }

  get generation(): number {
    return this.gen
  }

  /** The job in flight, if any. */
  get busy(): JobKind | null {
    return this.running
  }

  get query(): BaseQuery | null {
    return this.base
  }

  /** Every loaded row, in list order. */
  loadedRows(): R[] {
    const out: R[] = []
    for (const seg of this.segments) if (seg.rows) out.push(...seg.rows)
    return out
  }

  loadedCount(): number {
    let n = 0
    for (const seg of this.segments) if (seg.rows) n += seg.rows.length
    return n
  }

  /**
   * A new filter, order or scope: start over. The request in flight is aborted and its answer
   * ignored. The old rows stay, marked stale, until the first page of the new list replaces them.
   */
  reset(base: BaseQuery): void {
    this.gen += 1
    this.controller?.abort()
    this.settle?.()
    this.controller = null
    this.running = null
    this.base = base
    this.stale = this.segments.length > 0
    this.phase = 'first'
    this.tail = 'more'
    this.wantNext = false
    this.wantRefresh = false
    this.wantedSegments = []
    this.lastAdded = 0
    this.changed()
    this.pump()
  }

  /** Something was written: fetch the stretch on screen again, with the totals, when it is our turn. */
  refresh(): void {
    if (!this.base) return
    if (this.phase === 'failed') {
      this.retry()
      return
    }
    // A write while the first page is out may have missed it: refetch once that page is in.
    this.wantRefresh = true
    this.pump()
  }

  /**
   * What the screen needs: the next page when the end is close, the dropped segments it shows
   * (nearest first), and which segment it is on.
   */
  want(next: boolean, segments: readonly number[] = [], onScreen: number | null = null): void {
    this.wantNext = next
    this.wantedSegments = [...segments]
    this.onScreen = onScreen
    this.pump()
  }

  /** Try again what failed: the first page, the next page, or the segments that did not load. */
  retry(): void {
    if (!this.base) return
    if (this.phase === 'failed') {
      this.phase = 'first'
    }
    if (this.tail === 'failed') {
      this.tail = 'more'
      this.wantNext = true
    }
    for (const seg of this.segments) {
      if (seg.state === 'failed') {
        seg.state = 'dropped'
        if (!this.wantedSegments.includes(seg.key)) this.wantedSegments.push(seg.key)
      }
    }
    this.changed()
    this.pump()
  }

  /**
   * Drop segments the screen is far from, until at most `maxRows` rows are held. `keep` says which
   * segments are too close to drop; `sizeOf` gives the height a segment's rows take now, so the
   * list keeps its length without them. The farthest from the kept ones go first.
   */
  drop(maxRows: number, keep: (seg: Segment<R>) => boolean) {
    let held = this.loadedCount()
    if (held <= maxRows) return
    const kept = this.segments.map((seg, i) => (keep(seg) ? i : -1)).filter((i) => i >= 0)
    if (kept.length === 0) return
    const lo = kept[0]!
    const hi = kept[kept.length - 1]!
    const candidates = this.segments
      .map((seg, i) => ({ seg, i, distance: i < lo ? lo - i : i > hi ? i - hi : 0 }))
      .filter((c) => c.distance > 0 && c.seg.state === 'ready' && c.seg.rows)
      .sort((a, b) => b.distance - a.distance)
    let dropped = false
    for (const { seg } of candidates) {
      if (held <= maxRows) break
      held -= seg.rows!.length
      this.release(seg)
      dropped = true
    }
    if (dropped) this.changed()
  }

  /** A segment gives its rows up and keeps the height they took. */
  private release(seg: Segment<R>): void {
    if (!seg.rows) return
    seg.size = this.sizeOf(seg)
    seg.count = seg.rows.length
    seg.rows = null
    seg.state = 'dropped'
  }

  private idleWaiters: Array<() => void> = []

  /** Resolves once no request is out and no refresh waits its turn. */
  settled(): Promise<void> {
    if (this.isIdle()) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private isIdle(): boolean {
    return this.running === null && !this.wantRefresh
  }

  private changed(): void {
    this.onChange()
    if (this.idleWaiters.length > 0 && this.isIdle()) {
      const waiters = this.idleWaiters
      this.idleWaiters = []
      for (const resolve of waiters) resolve()
    }
  }

  private pump(): void {
    if (this.running || !this.base) return
    if (this.phase === 'first') return void this.start('first')
    if (this.phase !== 'ready') return
    if (this.wantRefresh) return void this.start('refresh')
    const wanted = this.wantedSegments
      .map((key) => this.segments.find((seg) => seg.key === key))
      .find((seg) => seg?.state === 'dropped')
    if (wanted) return void this.start('segment', wanted)
    if (this.wantNext && this.tail === 'more') return void this.start('next')
  }

  private async start(kind: JobKind, target?: Segment<R>): Promise<void> {
    const base = this.base!
    const gen = this.gen
    const controller = new AbortController()
    this.controller = controller
    this.running = kind
    let query: TransactionPageQuery
    let run: Segment<R>[] = []
    // For a refresh: whether its stretch runs to the end of the list, and where it ends if not.
    let end: RefreshEnd = { reachesEnd: false, bound: null }
    if (kind === 'first') {
      query = { ...base, limit: this.pageSize, withSummary: true }
    } else if (kind === 'next') {
      // One page per ask: the screen asks again if the end is still close once this one is in.
      this.wantNext = false
      this.tail = 'loading'
      query = { ...base, limit: this.pageSize, cursor: this.lastCursor() ?? undefined }
    } else if (kind === 'segment') {
      target!.state = 'loading'
      query = {
        ...base,
        limit: this.windowLimit,
        cursor: target!.after ?? undefined,
        until: target!.until ?? undefined,
      }
    } else {
      this.wantRefresh = false
      run = this.liveRun()
      const first = run[0]
      const last = run[run.length - 1]
      // The stretch ends at its last row; a top segment emptied by deletes has no row and no
      // cursor, and ends where the segment below it begins. With nothing below and the list's end
      // in (or nothing to bound it), it runs to the end of the list.
      const below = last ? this.segments[this.segments.indexOf(last) + 1] : undefined
      const bound = last ? (last.until ?? below?.after ?? null) : null
      end = { reachesEnd: !below && (this.tail === 'done' || bound === null), bound }
      query = first
        ? {
            ...base,
            limit: this.windowLimit,
            withSummary: true,
            cursor: first.after ?? undefined,
            until: end.reachesEnd ? undefined : (bound ?? undefined),
          }
        : { ...base, limit: 1, withSummary: true }
    }
    this.stats.started += 1
    this.stats.inFlight += 1
    this.stats.maxInFlight = Math.max(this.stats.maxInFlight, this.stats.inFlight)
    let settled = false
    const settle = () => {
      if (settled) return
      settled = true
      this.stats.inFlight -= 1
      if (this.settle === settle) this.settle = null
    }
    this.settle = settle
    this.changed()

    let answer: TransactionPageAnswer<R> | null = null
    let failed = false
    let why: unknown = null
    try {
      answer = await this.fetchPage(query, controller.signal)
    } catch (error) {
      failed = true
      why = error
    } finally {
      settle()
    }
    // A newer filter took over: this answer belongs to a list nobody is looking at.
    if (gen !== this.gen) return
    this.running = null
    this.controller = null
    if (failed || !answer) this.fail(kind, why, target)
    else this.apply(kind, answer, query, run, end, target)
    this.changed()
    this.pump()
  }

  private fail(kind: JobKind, why: unknown, target?: Segment<R>) {
    if (kind === 'first') {
      this.phase = 'failed'
      this.failure = why
      this.segments = []
      this.stale = false
      // No list to refresh: a retry starts over from the first page, which reads what is there.
      this.wantRefresh = false
    } else if (kind === 'next') {
      this.tail = 'failed'
      this.wantNext = false
    } else if (kind === 'segment') {
      target!.state = 'failed'
    }
    // A refresh that fails leaves the rows as they were; the next write or retry asks again.
  }

  private apply(
    kind: JobKind,
    answer: TransactionPageAnswer<R>,
    query: TransactionPageQuery,
    run: Segment<R>[],
    end: RefreshEnd,
    target?: Segment<R>
  ) {
    if (kind === 'first') this.dayTotals.clear()
    for (const [day, total] of Object.entries(answer.day_totals ?? {})) {
      this.dayTotals.set(day, total)
    }
    if (answer.summary) this.summary = answer.summary
    const raw = Array.isArray(answer.rows) ? answer.rows : []

    if (kind === 'first') {
      this.segments = this.chunk(dedupe(raw, new Set()), null, raw)
      this.tail = answer.next_cursor ? 'more' : 'done'
      this.phase = 'ready'
      this.stale = false
      this.lastAdded = 0
      return
    }

    if (kind === 'next') {
      const rows = dedupe(raw, this.loadedIds())
      const after = query.cursor ?? null
      this.segments.push(this.segment(after, rows, raw))
      this.tail = answer.next_cursor ? 'more' : 'done'
      this.lastAdded = rows.length
      this.loads += 1
      return
    }

    if (kind === 'segment') {
      const seg = target!
      const rows = dedupe(raw, this.loadedIds(seg))
      const index = this.segments.indexOf(seg)
      if (index < 0) return
      const replacement: Segment<R>[] = [{ ...this.segment(seg.after, rows, raw), key: seg.key }]
      // More rows than one answer carries now sit in that stretch: the rest waits its turn.
      if (answer.next_cursor && seg.until) {
        replacement.push(this.droppedSegment(answer.next_cursor, seg.until))
      }
      this.segments.splice(index, 1, ...replacement)
      return
    }

    // Refresh: the live run is replaced by what the server holds for that stretch now.
    if (run.length === 0) return
    const start = this.segments.indexOf(run[0]!)
    if (start < 0) return
    // Every segment outside the run is released below, so only the answer itself can repeat a row.
    const rows = dedupe(raw, new Set())
    const fresh = this.chunk(rows, run[0]!.after, raw)
    // Read from what the request was for, not from its until: an emptied top segment has none.
    if (answer.next_cursor && !end.reachesEnd && end.bound) {
      fresh.push(this.droppedSegment(answer.next_cursor, end.bound))
    }
    // Segments outside the run were fetched before this write: drop them, so they come back
    // current when the person scrolls to them.
    this.segments.forEach((seg, i) => {
      if (i < start || i >= start + run.length) this.release(seg)
    })
    this.segments.splice(start, run.length, ...fresh)
    if (end.reachesEnd) this.tail = answer.next_cursor ? 'more' : 'done'
  }

  /** The cursor the next page starts after. */
  private lastCursor(): string | null {
    const last = this.segments[this.segments.length - 1]
    return last ? last.until : null
  }

  /**
   * The stretch a refresh fetches again: the unbroken run of loaded segments the screen is on (else
   * the longest), cut to what one answer carries, around the segment on screen.
   */
  private liveRun(): Segment<R>[] {
    const runs: Segment<R>[][] = []
    let current: Segment<R>[] = []
    for (const seg of this.segments) {
      if (seg.state === 'ready' && seg.rows) {
        current.push(seg)
      } else if (current.length) {
        runs.push(current)
        current = []
      }
    }
    if (current.length) runs.push(current)
    const onScreen = runs.find((run) => run.some((seg) => seg.key === this.onScreen))
    const run = onScreen ?? runs.reduce<Segment<R>[]>((a, b) => (b.length > a.length ? b : a), [])
    if (run.length === 0) return run
    let lo = Math.max(
      0,
      run.findIndex((seg) => seg.key === this.onScreen)
    )
    let hi = lo
    let rows = run[lo]!.rows!.length
    // Grow both ways from the screen, a segment at a time, while one answer still holds it all.
    for (let grew = true; grew;) {
      grew = false
      const below = run[hi + 1]
      if (below && rows + below.rows!.length <= this.windowLimit) {
        hi += 1
        rows += below.rows!.length
        grew = true
      }
      const above = run[lo - 1]
      if (above && rows + above.rows!.length <= this.windowLimit) {
        lo -= 1
        rows += above.rows!.length
        grew = true
      }
    }
    return run.slice(lo, hi + 1)
  }

  /** Rows deleted here: gone from the list at once, before the refresh confirms it. */
  remove(ids: ReadonlySet<number>): void {
    let removed = false
    for (const seg of this.segments) {
      if (!seg.rows) continue
      const kept = seg.rows.filter((row) => !ids.has(row.id))
      if (kept.length !== seg.rows.length) {
        seg.rows = kept
        seg.count = kept.length
        removed = true
      }
    }
    if (removed) this.changed()
  }

  private loadedIds(except?: Segment<R>): Set<number> {
    const ids = new Set<number>()
    for (const seg of this.segments) {
      if (seg === except || !seg.rows) continue
      for (const row of seg.rows) ids.add(row.id)
    }
    return ids
  }

  private segment(after: string | null, rows: R[], raw: readonly R[]): Segment<R> {
    const base = this.base!
    const lastRaw = raw[raw.length - 1]
    return {
      key: this.nextKey++,
      after,
      until: lastRaw ? cursorOf(lastRaw, base.sort, base.order) : after,
      rows,
      count: rows.length,
      firstDay: rows.length ? dayOf(rows[0]!.date) : null,
      lastDay: rows.length ? dayOf(rows[rows.length - 1]!.date) : null,
      size: 0,
      state: 'ready',
    }
  }

  private droppedSegment(after: string, until: string): Segment<R> {
    return {
      key: this.nextKey++,
      after,
      until,
      rows: null,
      count: 0,
      firstDay: null,
      lastDay: null,
      size: 0,
      state: 'dropped',
    }
  }

  /** Rows cut into page-sized segments, each with the cursors around it. */
  private chunk(rows: R[], after: string | null, raw: readonly R[]): Segment<R>[] {
    const base = this.base!
    if (rows.length === 0) return [this.segment(after, [], raw)]
    const out: Segment<R>[] = []
    let start = after
    for (let i = 0; i < rows.length; i += this.pageSize) {
      const part = rows.slice(i, i + this.pageSize)
      const isLast = i + this.pageSize >= rows.length
      // The last chunk ends where the answer ended, even when its last rows were duplicates.
      const seg = this.segment(start, part, isLast ? raw : part)
      out.push(seg)
      start = cursorOf(part[part.length - 1]!, base.sort, base.order)
    }
    return out
  }
}

/** The rows not already held, each id once. */
export function dedupe<R extends { id: number }>(
  rows: readonly R[],
  held: ReadonlySet<number>
): R[] {
  const seen = new Set(held)
  const out: R[] = []
  for (const row of rows) {
    const id = row.id
    if (seen.has(id)) continue
    seen.add(id)
    out.push(row)
  }
  return out
}
