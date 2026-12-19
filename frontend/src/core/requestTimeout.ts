/**
 * requestTimeout — how long a quick entry's add, and its resend, wait for an answer.
 *
 * fetch has no timeout of its own. On lie-fi or behind a captive portal a request neither answers
 * nor fails, and iOS gives up on it only after a minute or more: the command bar or the orb sat in
 * submitting all that time. After 15 s the add counts as one that got no answer (ApiError 0), so
 * the entry waits on the device with its key (core/entryQueue.ts). Should the request have landed
 * after all, the resend carries the same key and the Worker answers with the row it saved.
 *
 * Every request also has apiFetch's deadline by kind (READ_DEADLINE_MS and the rest, in
 * core/apiFetch.ts), 30 s for a write; these two stop at 15 s, so the entry waits on the device
 * before the person gives up on it. Past either, apiFetch throws RequestTimeoutError, ApiError 0.
 *
 * A controller of our own rather than AbortSignal.timeout: Safari has that only from iOS 16, a
 * timer of our own can be stopped once the answer is read, and it covers reading the body too.
 * The signal is remembered here as well as given a TimeoutError, because Safari before 15.4 drops
 * an abort's reason and fetch then rejects with a plain AbortError.
 */
import { ApiError, networkError } from './apiError'
import { noteNoAnswer } from './connectivity'

/** How long a quick entry's add, or its resend, waits for an answer. */
export const ANSWER_TIMEOUT_MS = 15_000

/** Signals this module aborted because time ran out, as opposed to a caller's own abort. */
const ranOut = new WeakSet<AbortSignal>()

/** Whether `error` ended a request because its time ran out (`signal` the one it was sent with). */
export function ranOutOfTime(error: unknown, signal?: AbortSignal | null): boolean {
  if ((error as { name?: unknown } | null)?.name === 'TimeoutError') return true
  return signal !== undefined && signal !== null && ranOut.has(signal)
}

/**
 * Run `work` with a signal that stops it after `ms`. Running out of time throws ApiError 0, as no
 * answer does, and tells the connection notice so; apiFetch does the same for the fetch itself and
 * its body (core/apiFetch.ts), and this covers anything `work` does after it.
 */
export async function withAnswerTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number = ANSWER_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    ranOut.add(controller.signal)
    controller.abort(new DOMException('No answer in time.', 'TimeoutError'))
  }, ms)
  try {
    return await work(controller.signal)
  } catch (error) {
    if (error instanceof ApiError || !ranOutOfTime(error, controller.signal)) throw error
    noteNoAnswer()
    throw networkError(error)
  } finally {
    clearTimeout(timer)
  }
}
