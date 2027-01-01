/**
 * The one error both client surfaces throw for a request that did not succeed.
 *
 * The typed `api.*` client (`request()` in core/api.ts) and the raw `apiGet/apiPost/apiPut/
 * apiDelete` helpers (`parseJsonResponse()`) both build it with `apiErrorFrom`, and `apiFetch`,
 * which both pass through, makes one of a network failure. So a form gets the same thing whichever
 * surface it uses and whichever storage mode it runs in (docs/plans/2026-10-07-form-errors.md).
 *
 * It extends Error, so code that reads `.message` keeps working, and `.message` is always a
 * sentence a person can act on: the answer's own `error`, or one of ours for its status
 * (failures.messages.ts). It is the sentence as it was when the error was made, as a log wants it.
 * What stays on a screen asks `says()` (plainMessage), which reads it in the language of the moment.
 */
import { FAILURE } from './failures.messages'
import type { FieldErrors } from '../../../shared/refusal'

export class ApiError extends Error {
  /** The HTTP status; 0 when no answer arrived at all. */
  readonly status: number
  /** Per body field, what is wrong with it. `{}` when the answer named none (or is older). */
  readonly fields: Readonly<FieldErrors>
  /**
   * A refused password sign-in only: for how many more seconds the check this browser solved
   * covers its next try (`checkValidForSeconds`, worker/src/login-check.ts). The sign-in form's
   * captcha reads it (components/captchaGate.ts). Undefined for every other answer.
   */
  checkValidFor?: number
  /**
   * The answer's own code, when it sent one: `anchor_check_changes` for a change inside a checked
   * period (shared/balanceAnchors.ts), which the screen asks about before sending it again.
   */
  code?: string
  /**
   * The row the answer is about, when it named one: a transaction key sent again with other
   * details names the row its first send stored (CLIENT_KEY_REUSED, shared/clientKey.ts).
   */
  rowId?: number
  /**
   * How many seconds the answer asked the client to wait before asking again (its Retry-After), on
   * a 429 or a 503 that named one. The boot screen counts it down (components/OrbitSpinner.tsx).
   */
  retryAfter?: number
  /**
   * Not a failure, so nothing logs it and no screen says it (isCancelled): the browser cancelled
   * the request because the page is going (a reload, a link away: core/pageLeaving.ts), or the
   * person cancelled the question it met, "Is it you?" (core/reauth.ts).
   */
  cancelled?: boolean
  /** Logged or deliberately not logged already, so `request()` does not log it again. */
  __handled?: boolean

  /**
   * The sentence, in the language of the moment when it is one of ours. Beside `message` and not a
   * getter in its place: a browser's console prints an error whose `message` is read each time
   * without any words, and every "Failed to load goals: ApiError: ..." would lose its reason.
   */
  readonly says: () => string

  /** @param message the sentence, or what reads it when it is one of ours */
  constructor(
    status: number,
    message: string | (() => string),
    fields: FieldErrors = {},
    cause?: unknown
  ) {
    super(
      typeof message === 'string' ? message : message(),
      cause === undefined ? undefined : { cause }
    )
    this.says = typeof message === 'string' ? () => message : message
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
  }
}

/**
 * Whether `error` is a request that was called off, by the page going or by the person. A screen
 * that catches one steps back without a word: nothing changed, and what was typed stays.
 */
export function isCancelled(error: unknown): boolean {
  return error instanceof ApiError && error.cancelled === true
}

/** What to say for an answer that brought no words of its own. */
export function statusMessage(status: number): string {
  if (status === 401) return FAILURE.signedOut
  if (status === 403) return FAILURE.noAccess
  if (status === 404) return FAILURE.gone
  if (status === 409) return FAILURE.changed
  if (status === 413) return FAILURE.tooLarge
  if (status === 429) return FAILURE.tooMany
  if (status === 502 || status === 503 || status === 504) return FAILURE.notAnswering
  if (status >= 500) return FAILURE.onOurSide
  return FAILURE.didNotWork
}

/** A request the device had no connection for. Status 0; describeFailure tells it apart by its name. */
export class OfflineError extends ApiError {
  constructor(cause?: unknown) {
    super(0, () => FAILURE.offline, {}, cause)
    this.name = 'OfflineError'
  }
}

/**
 * A request that got no answer within its deadline (core/apiFetch.ts). Status 0, as no answer at
 * all is, so everything that waits out a missing answer (the quick entry's queue, start-up's check)
 * treats it the same; describeFailure tells it apart by its name.
 */
export class RequestTimeoutError extends ApiError {
  constructor(cause?: unknown) {
    super(0, () => FAILURE.tooLong, {}, cause)
    this.name = 'RequestTimeoutError'
  }
}

/**
 * A write whose answer did not come: past its wait (core/apiFetch.ts, WRITE_CAP_MS), or lost on a
 * connection that dropped after it was sent. It was never cut off, so it may still land, or have
 * landed already: nothing here can say. Its words say so and ask to check before trying again, as
 * a second send of a write with no key saves it twice. One that counts once (`countsOnce`,
 * core/onceKeys.ts) can be sent again as it is, and its words say that. The affected data is read
 * again at once, and again when the write lands. Status 0, so the quick entry's queue resends its
 * keyed entries.
 */
export class WriteUnconfirmedError extends ApiError {
  constructor(cause?: unknown, countsOnce = false) {
    super(0, () => (countsOnce ? FAILURE.unconfirmedOnce : FAILURE.unconfirmed), {}, cause)
    this.name = 'WriteUnconfirmedError'
  }
}

/**
 * Dispatched on window when the local database opens after a request gave up waiting for it
 * (StorageBlockedError, core/storage/storageTrouble.ts): the boot screen carries on by itself.
 */
export const STORAGE_OPENED_EVENT = 'tc:storage-opened'

/**
 * This tab's upgrade of the local database stopped before it finished (core/storage/idb.ts): its
 * detail is the StorageBlockedError ('unfinished') for the boot screen to show, with Try again.
 */
export const STORAGE_UPGRADE_FAILED_EVENT = 'tc:storage-upgrade-failed'

/**
 * Dispatched on window while this tab upgrades an older local database to a new version, not when it
 * makes a new one: the boot screen says the data is being updated and not to close the app, and
 * waits with no deadline.
 */
export const STORAGE_UPGRADING_EVENT = 'tc:storage-upgrading'

/** Dispatched on window while this tab makes the local database of a device that had none. */
export const STORAGE_NEW_EVENT = 'tc:storage-new'

/**
 * Dispatched on window when this tab gives its local database connection up to another tab: a
 * newer build upgrading it (`detail: 'upgrade'`) or a reset deleting it (`'reset'`). This build can
 * read nothing more, so a notice covers the app and asks for a reload (components/OrbitSpinner.tsx,
 * ReleasedNotice) instead of pages showing failed reads as empty lists. Cancelable: who covers the
 * app cancels it, and without that the tab raises a notice of its own (storage/connectionNotices.ts).
 */
export const STORAGE_RELEASED_EVENT = 'tc:storage-released'

/**
 * Seconds a Retry-After header asks for: a number of seconds, or a date. Undefined without one, or
 * for one that is neither.
 */
export function retryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined
  const seconds = Number(header)
  const at = Date.parse(header)
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds))
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000))
}

/** Only the entries that are sentences: an answer is data from the network, not a promise. */
function readFields(raw: unknown): FieldErrors {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const fields: FieldErrors = {}
  for (const [key, message] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof message === 'string' && message.trim() !== '') fields[key] = message
  }
  return fields
}

/**
 * Words that only repeat the status line: the Worker's sign-in gate answers a 401 with
 * 'Unauthorized' (worker/src/auth.ts requireAuth, apitoken.ts), which tells a person nothing. A 401
 * with words of its own, a wrong password or an expired code, keeps them.
 */
function onlyTheStatus(status: number, said: string): boolean {
  return status === 401 && said.trim().toLowerCase() === 'unauthorized'
}

/** The ApiError for an answer that is not a success. Reads the body, so call it once. */
export async function apiErrorFrom(response: Response): Promise<ApiError> {
  let body: unknown = null
  if ((response.headers.get('content-type') ?? '').includes('application/json')) {
    body = await response.json().catch(() => null)
  }
  const data = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const said = [data.error, data.message].find(
    (value): value is string => typeof value === 'string' && value.trim() !== ''
  )
  const error = new ApiError(
    response.status,
    said === undefined || onlyTheStatus(response.status, said)
      ? () => statusMessage(response.status)
      : said,
    readFields(data.fields)
  )
  const seconds = data.checkValidForSeconds
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    error.checkValidFor = seconds
  }
  if (typeof data.code === 'string' && data.code !== '') error.code = data.code
  if (typeof data.id === 'number' && Number.isInteger(data.id) && data.id > 0) error.rowId = data.id
  // Read whatever the body was: a Cloudflare page in front of the Worker is HTML, and still says
  // how long to wait. (Cross-origin, the browser shows it only because the Worker exposes it.)
  error.retryAfter = retryAfterSeconds(response.headers.get('retry-after'))
  return error
}

const lostAnswers = new WeakSet<object>()

/**
 * What a write resolves to when Token Circles answered it 2xx but its answer could not be read: a
 * body that stalled or broke on a weak connection, or one that was not JSON. The write is saved,
 * so this is no failure (that would invite a second send, core/apiFetch.ts), but nothing in it
 * can be used. A caller that reads the answer (a new row's id) asks `isAnswerLost` and reads again,
 * or says what it could not do: it never stores or acts on the id that is not there.
 */
export function lostAnswer(): object {
  const answer = {}
  lostAnswers.add(answer)
  return answer
}

/** Whether `answer` is a saved write's answer that could not be read (`lostAnswer`). */
export function isAnswerLost(answer: unknown): boolean {
  return typeof answer === 'object' && answer !== null && lostAnswers.has(answer)
}

/** The ApiError for a request that got no answer: the network, not the server. */
export function networkError(cause?: unknown): ApiError {
  const offline = typeof window !== 'undefined' && !window.navigator.onLine
  return offline ? new OfflineError(cause) : new ApiError(0, () => FAILURE.unreachable, {}, cause)
}

/**
 * The words to show for a failure where no form can: an ApiError's own sentence, or `fallback`
 * for anything else. A TypeError from a bug says nothing a person can act on, so it never reaches
 * a toast. Every failure toast goes through here (src/__tests__/toastErrorMessages.test.ts).
 */
export function plainMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.says() : fallback
}
