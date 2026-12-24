/**
 * What went wrong with a load, in words a person can act on.
 *
 * Every place that shows a failure where its content would be (a dashboard card, a page, the app's
 * last-resort screen) goes through `describeFailure`, so raw error text never reaches the screen:
 * a refusal, a request that got no answer, a timeout, an answer that is not JSON and a bug in the
 * page each get their own sentence. The technical detail is kept for a Details toggle at most.
 */
import { SUMMARY_ONLY_REFUSAL } from '../../../shared/householdAccess'
import { ApiError, statusMessage } from './apiError'
import { isChunkLoadError } from './bootRecovery'
import { FAILURE } from './failures.messages'
import { SHARED_PROFILE } from './sharedProfile.messages'

export type FailureKind =
  | 'totals-only'
  | 'no-access'
  | 'signed-out'
  | 'not-found'
  | 'offline'
  | 'unreachable'
  | 'timeout'
  | 'rate-limited'
  | 'server'
  | 'storage'
  | 'unconfirmed'
  | 'refused'
  | 'bad-answer'
  | 'broken'

export interface Failure {
  kind: FailureKind
  /** The sentence to show in place of what did not load, in the language it is read in. */
  readonly message: string
  /** Whether trying again can help. */
  retry: boolean
  /** The technical detail: for a Details toggle, never the main text. */
  detail: string
  /** Too many requests: how long the answer asked to wait before asking again. */
  retryAfterMs?: number
}

/** How long to wait after a 429 that named no wait. */
export const DEFAULT_RETRY_AFTER_S = 30

/** How long a dashboard card waits for its data before it says so. */
export const WIDGET_TIMEOUT_MS = 20_000

/** A load that got no answer in time. */
export class LoadTimeoutError extends Error {
  constructor() {
    super('No answer within the time limit')
    this.name = 'LoadTimeoutError'
  }
}

let widgetTimeoutMs = WIDGET_TIMEOUT_MS

/** Tests only: a shorter wait, so a request that never answers times out in milliseconds. */
export function __setWidgetTimeoutForTest(ms: number | null): void {
  widgetTimeoutMs = ms ?? WIDGET_TIMEOUT_MS
}

/**
 * `promise`, or a LoadTimeoutError once `ms` pass without an answer. The request itself carries
 * on; only the wait ends, so a card that gets no answer says so instead of loading forever.
 */
export function withinTime<T>(promise: Promise<T>, ms?: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new LoadTimeoutError())
    }, ms ?? widgetTimeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer)
  })
}

/** Whether the Worker refused a single-record read on a profile shared as totals only. */
export function isTotalsOnlyRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.message === SUMMARY_ONLY_REFUSAL
}

/** An answer that arrived but could not be read: not JSON, or not the shape the client expects. */
function isBadAnswer(error: unknown): boolean {
  if (error instanceof SyntaxError) return true
  const message = error instanceof Error ? error.message : ''
  return (
    message.startsWith('API Response Validation failed') || message === 'Invalid response format'
  )
}

/**
 * The browser's own words for a request that got no answer, from a fetch made outside apiFetch:
 * Chrome's "Failed to fetch", Safari's "Load failed", Firefox's "NetworkError when attempting to
 * fetch resource.".
 */
function isNoAnswer(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /failed to fetch|load failed|networkerror|network error|network request failed/i.test(
      error.message
    )
  )
}

function browserOffline(): boolean {
  return typeof window !== 'undefined' && !window.navigator.onLine
}

function technicalDetail(error: unknown): string {
  if (error instanceof ApiError) return `HTTP ${error.status}: ${error.message}`
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return String(error)
}

export function describeFailure(error: unknown): Failure {
  const detail = technicalDetail(error)
  const failure = (kind: FailureKind, message: () => string, retry: boolean): Failure => ({
    kind,
    get message() {
      return message()
    },
    retry,
    detail,
  })
  const offline = () => failure('offline', () => FAILURE.offline, true)
  const unreachable = () => failure('unreachable', () => FAILURE.unreachable, true)
  const broken = () => failure('broken', () => FAILURE.loadBroke, true)
  if (
    error instanceof LoadTimeoutError ||
    (error instanceof ApiError && error.name === 'RequestTimeoutError')
  ) {
    return failure('timeout', () => FAILURE.loadTooLong, true)
  }
  if (error instanceof ApiError) {
    // The data on this device would not open: its own words say why and what to do
    // (core/storage/storageTrouble.ts).
    if (error.name === 'StorageBlockedError') {
      // `released`: a newer build moved the data on, and only a reload gets that build.
      const { reason } = error as { reason?: unknown }
      return failure('storage', () => error.message, reason !== 'released')
    }
    // A write with no answer may have landed: its own words, and no Try again that sends it twice.
    if (error.name === 'WriteUnconfirmedError') {
      return failure('unconfirmed', () => error.message, false)
    }
    if (isTotalsOnlyRefusal(error)) {
      return failure('totals-only', () => SHARED_PROFILE.totalsOnly, false)
    }
    if (error.status === 429) {
      const seconds = error.retryAfter ?? DEFAULT_RETRY_AFTER_S
      const wait = () =>
        seconds <= 90
          ? FAILURE.loadTooManySeconds(seconds)
          : FAILURE.loadTooManyMinutes(Math.round(seconds / 60))
      return Object.assign(failure('rate-limited', wait, true), { retryAfterMs: seconds * 1000 })
    }
    if (error.name === 'OfflineError') return offline()
    if (error.status === 0) return unreachable()
    if (error.status === 401) return failure('signed-out', () => FAILURE.loadSignedOut, false)
    if (error.status === 403) return failure('no-access', () => FAILURE.loadNoAccess, false)
    if (error.status === 404) return failure('not-found', () => FAILURE.loadNotFound, false)
    if (error.status >= 500) return failure('server', () => FAILURE.loadFailed, true)
    return failure('refused', () => statusMessage(error.status), error.status !== 400)
  }
  // A part of the page whose file did not load: offline, the connection; online, the page's own
  // failure (a deploy replaced the file), whatever words the browser chose for it. Chrome's own,
  // "Failed to fetch dynamically imported module", would otherwise read as no answer below.
  if (isChunkLoadError(error)) return browserOffline() ? offline() : broken()
  if (isNoAnswer(error)) return browserOffline() ? offline() : unreachable()
  if (isBadAnswer(error)) return failure('bad-answer', () => FAILURE.loadUnreadable, true)
  return broken()
}

/**
 * The sentence to put after a banner that already says what did not load ("Your budgets for
 * March didn't load."), so the two together never say "didn't load" twice. Failures whose own
 * sentence only repeats that become the next step; the rest keep their reason.
 */
export function failureFollowUp(failure: Pick<Failure, 'kind' | 'message'>): string {
  switch (failure.kind) {
    case 'server':
      return FAILURE.thenInAMoment
    case 'timeout':
      return FAILURE.thenTooLong
    case 'bad-answer':
      return FAILURE.thenUnreadable
    case 'broken':
      return FAILURE.thenAgain
    default:
      return failure.message
  }
}

/**
 * A card's words for a load that failed: the connection's when that is why ("You're offline.
 * Reconnect and try again."), so no card says something broke when nothing did, and the reason
 * when the person can act on it (too many requests: how long to wait; the data on this device:
 * what to close); otherwise the card's own `fallback`. It loads again by itself once the
 * connection is back (dataRevalidation).
 */
export function cardFailure(error: unknown, fallback: string = FAILURE.card): string {
  const failure = describeFailure(error)
  return ['offline', 'unreachable', 'rate-limited', 'storage'].includes(failure.kind)
    ? failure.message
    : fallback
}
