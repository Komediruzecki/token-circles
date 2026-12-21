/**
 * requestTimeout — how long a quick entry's add, and its resend, wait for an answer.
 *
 * fetch has no timeout of its own. On lie-fi or behind a captive portal a request neither answers
 * nor fails, and iOS gives up on it only after a minute or more: the command bar or the orb sat in
 * submitting all that time. After QUICK_ADD_TIMEOUT_MS (3 s; 15 s up to 6.0.0, which held the orb
 * open with no word on an iPhone whose wifi had just dropped) the add counts as one that got no
 * answer (ApiError 0), so the entry waits on the device with its key (core/entryQueue.ts). Should
 * the request have landed after all, the resend carries the same key and the Worker answers with
 * the row it saved.
 *
 * It stops waiting; it never cuts the request. A client that hangs up can cancel the Worker's
 * work halfway (core/apiFetch.ts says why no write is cut), so the add carries on: if it lands, the
 * data it touched is read again, and the entry's resend finds its row by its key. Every request
 * also has apiFetch's own wait by kind; these two stop sooner, so the entry waits on the device
 * before the person gives up on it.
 */
import { RequestTimeoutError } from './apiError'
import { noteNoAnswer } from './connectivity'

/** How long a waiting entry's resend waits for an answer before its pass stops (entrySender). */
export const ANSWER_TIMEOUT_MS = 15_000

/**
 * How long a quick entry's first send waits before the entry waits on the device instead. Short,
 * as the quick entry is held open until then: Token Circles answers an add in well under a second,
 * and on iOS a send made just after the wifi dropped hangs rather than failing. A send still on
 * its way carries on, and the resend's key finds the row it saved.
 */
export const QUICK_ADD_TIMEOUT_MS = 3_000

/** Whether `error` ended a request because a caller's time ran out: a TimeoutError abort. */
export function ranOutOfTime(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'TimeoutError'
}

/**
 * `work`'s answer, or RequestTimeoutError (ApiError 0, as no answer is) once `ms` pass without one,
 * telling the connection notice so. `work` carries on either way: nothing here cuts it off.
 */
export async function withAnswerTimeout<T>(
  work: () => Promise<T>,
  ms: number = ANSWER_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const running = work()
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        noteNoAnswer()
        reject(new RequestTimeoutError())
      }, ms)
      running.then(resolve, reject)
    })
  } finally {
    clearTimeout(timer)
  }
}
