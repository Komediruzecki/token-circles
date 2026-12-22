/**
 * What went wrong with a load, in words a person can act on.
 *
 * Every place that shows a failure where its content would be (a dashboard card, a page, the app's
 * last-resort screen) goes through `describeFailure`, so raw error text never reaches the screen:
 * a refusal, a request that got no answer, a timeout, an answer that is not JSON and a bug in the
 * page each get their own sentence. The technical detail is kept for a Details toggle at most.
 */
import { SUMMARY_ONLY_REFUSAL } from '../../../shared/householdAccess'
import { ApiError, OFFLINE, statusMessage, UNREACHABLE } from './apiError'
import { isChunkLoadError } from './bootRecovery'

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
  /** The sentence to show in place of what did not load. */
  message: string
  /** Whether trying again can help. */
  retry: boolean
  /** The technical detail: for a Details toggle, never the main text. */
  detail: string
  /** Too many requests: how long the answer asked to wait before asking again. */
  retryAfterMs?: number
}

/** How long to wait after a 429 that named no wait. */
export const DEFAULT_RETRY_AFTER_S = 30

/** "42 seconds", "about 2 minutes": a wait, in words. */
function waitWords(seconds: number): string {
  return seconds <= 90 ? `${seconds} seconds` : `about ${Math.round(seconds / 60)} minutes`
}

/** Why a profile shared as totals only shows no single records. */
export const TOTALS_ONLY_REASON =
  'The owner shares totals only for this profile, so single transactions stay with them.'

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
  const failure = (kind: FailureKind, message: string, retry: boolean): Failure => ({
    kind,
    message,
    retry,
    detail,
  })
  if (
    error instanceof LoadTimeoutError ||
    (error instanceof ApiError && error.name === 'RequestTimeoutError')
  ) {
    return failure('timeout', 'This took too long to load. Try again.', true)
  }
  if (error instanceof ApiError) {
    // The data on this device would not open: its own words say why and what to do
    // (core/storage/storageTrouble.ts).
    if (error.name === 'StorageBlockedError') {
      // `released`: a newer build moved the data on, and only a reload gets that build.
      const { reason } = error as { reason?: unknown }
      return failure('storage', error.message, reason !== 'released')
    }
    // A write with no answer may have landed: its own words, and no Try again that sends it twice.
    if (error.name === 'WriteUnconfirmedError') return failure('unconfirmed', error.message, false)
    if (isTotalsOnlyRefusal(error)) return failure('totals-only', TOTALS_ONLY_REASON, false)
    if (error.status === 429) {
      const seconds = error.retryAfter ?? DEFAULT_RETRY_AFTER_S
      return {
        ...failure(
          'rate-limited',
          `Too many requests just now. Try again in ${waitWords(seconds)}.`,
          true
        ),
        retryAfterMs: seconds * 1000,
      }
    }
    if (error.status === 0) {
      return error.message === OFFLINE
        ? failure('offline', OFFLINE, true)
        : failure('unreachable', UNREACHABLE, true)
    }
    if (error.status === 401) {
      return failure('signed-out', 'Your session has ended. Sign in again to see this.', false)
    }
    if (error.status === 403) return failure('no-access', "You don't have access to this.", false)
    if (error.status === 404) return failure('not-found', "This isn't available.", false)
    if (error.status >= 500) {
      return failure('server', "This didn't load. Try again in a moment.", true)
    }
    return failure('refused', statusMessage(error.status), error.status !== 400)
  }
  // A part of the page whose file did not load: offline, the connection; online, the page's own
  // failure (a deploy replaced the file), whatever words the browser chose for it. Chrome's own,
  // "Failed to fetch dynamically imported module", would otherwise read as no answer below.
  if (isChunkLoadError(error)) {
    return browserOffline()
      ? failure('offline', OFFLINE, true)
      : failure('broken', 'Something went wrong showing this. Try again.', true)
  }
  if (isNoAnswer(error)) {
    return browserOffline()
      ? failure('offline', OFFLINE, true)
      : failure('unreachable', UNREACHABLE, true)
  }
  if (isBadAnswer(error)) {
    return failure('bad-answer', "The answer for this couldn't be read. Try again.", true)
  }
  return failure('broken', 'Something went wrong showing this. Try again.', true)
}

/**
 * The sentence to put after a banner that already says what did not load ("Your budgets for
 * March didn't load."), so the two together never say "didn't load" twice. Failures whose own
 * sentence only repeats that become the next step; the rest keep their reason.
 */
export function failureFollowUp(failure: Pick<Failure, 'kind' | 'message'>): string {
  switch (failure.kind) {
    case 'server':
      return 'Try again in a moment.'
    case 'timeout':
      return 'It took too long. Try again.'
    case 'bad-answer':
      return "The answer couldn't be read. Try again."
    case 'broken':
      return 'Try again.'
    default:
      return failure.message
  }
}

/** What a card says by default when its data did not load. */
export const CARD_FAILURE = "Couldn't load this. Try again."

/**
 * A card's words for a load that failed: the connection's when that is why ("You're offline.
 * Reconnect and try again."), so no card says something broke when nothing did, and the reason
 * when the person can act on it (too many requests: how long to wait; the data on this device:
 * what to close); otherwise the card's own `fallback`. It loads again by itself once the
 * connection is back (dataRevalidation).
 */
export function cardFailure(error: unknown, fallback: string = CARD_FAILURE): string {
  const failure = describeFailure(error)
  return ['offline', 'unreachable', 'rate-limited', 'storage'].includes(failure.kind)
    ? failure.message
    : fallback
}
