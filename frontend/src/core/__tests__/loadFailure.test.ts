/**
 * describeFailure: every way a load fails, in words a person can act on, and never the raw text.
 */
import { describe, expect, it } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { ApiError, networkError, OfflineError } from '../apiError'
import { FAILURE } from '../failures.messages'
import {
  cardFailure,
  describeFailure,
  failureFollowUp,
  isTotalsOnlyRefusal,
  LoadTimeoutError,
  withinTime,
} from '../loadFailure'
import { SHARED_PROFILE } from '../sharedProfile.messages'

describe('describeFailure', () => {
  it.each([
    [
      Object.assign(new ApiError(403, HOUSEHOLD_ACCESS.summaryOnly), { code: SUMMARY_ONLY }),
      'totals-only',
      SHARED_PROFILE.totalsOnly,
      false,
    ],
    [
      new ApiError(403, 'Profile does not belong to this user, or is invalid'),
      'no-access',
      "You don't have access to this.",
      false,
    ],
    [
      new ApiError(401, 'Unauthorized'),
      'signed-out',
      'Your session has ended. Sign in again to see this.',
      false,
    ],
    [new ApiError(404, 'Not found'), 'not-found', "This isn't available.", false],
    [
      new ApiError(500, 'D1_ERROR: no such table: sample'),
      'server',
      "This didn't load. Try again in a moment.",
      true,
    ],
    [
      new ApiError(503, 'Service unavailable'),
      'server',
      "This didn't load. Try again in a moment.",
      true,
    ],
    [new OfflineError(), 'offline', FAILURE.offline, true],
    [networkError(), 'unreachable', FAILURE.unreachable, true],
    [new LoadTimeoutError(), 'timeout', 'This took too long to load. Try again.', true],
    [
      new SyntaxError('Unexpected end of JSON input'),
      'bad-answer',
      "The answer for this couldn't be read. Try again.",
      true,
    ],
    [
      new Error('API Response Validation failed for /dashboard'),
      'bad-answer',
      "The answer for this couldn't be read. Try again.",
      true,
    ],
    [
      new Error('Invalid response format'),
      'bad-answer',
      "The answer for this couldn't be read. Try again.",
      true,
    ],
    [
      new TypeError("Cannot read properties of undefined (reading 'x')"),
      'broken',
      'Something went wrong showing this. Try again.',
      true,
    ],
  ] as const)('%s reads as %s', (error, kind, message, retry) => {
    const failure = describeFailure(error)
    expect(failure.kind).toBe(kind)
    expect(failure.message).toBe(message)
    expect(failure.retry).toBe(retry)
  })

  // A request made with the browser's own fetch rejects with its TypeError, worded per browser.
  // It is the connection, not a bug: "Something went wrong" sent people looking for one.
  it.each(['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
    'reads the browser\'s "%s" as no connection, not a bug',
    (message) => {
      const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
      try {
        expect(describeFailure(new TypeError(message)).kind).toBe('unreachable')
        Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
        const offline = describeFailure(new TypeError(message))
        expect(offline.kind).toBe('offline')
        expect(offline.message).toBe(FAILURE.offline)
        expect(offline.retry).toBe(true)
      } finally {
        Reflect.deleteProperty(window.navigator, 'onLine')
        if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
      }
    }
  )

  // Review of #878: Chrome's stale-chunk error starts with "Failed to fetch", and was read as no
  // connection: after a deploy, an online page whose chunk was gone said "Couldn't reach Token
  // Circles. Check your connection" and its reconnect retry never came.
  it('reads a part whose file is gone, online, as the page failing, not the connection', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/assets/Card-a1.js',
      'Importing a module script failed.',
      'Unable to preload CSS for https://x/assets/Card-a1.css',
    ]) {
      const failure = describeFailure(new TypeError(message))
      expect(failure.kind, message).toBe('broken')
    }
  })

  it("says offline for a part of the page whose file didn't load offline", () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
    try {
      const failure = describeFailure(
        new TypeError('Failed to fetch dynamically imported module: https://x/assets/Card-a1.js')
      )
      expect(failure.kind).toBe('offline')
      expect(failure.message).toBe(FAILURE.offline)
    } finally {
      Reflect.deleteProperty(window.navigator, 'onLine')
    }
  })

  it('keeps the technical detail for Details only', () => {
    const failure = describeFailure(new ApiError(500, 'D1_ERROR: no such table: sample'))
    expect(failure.message).not.toContain('D1_ERROR')
    expect(failure.detail).toBe('HTTP 500: D1_ERROR: no such table: sample')
  })

  it('tells a refusal of single records from any other 403', () => {
    expect(
      isTotalsOnlyRefusal(
        Object.assign(new ApiError(403, 'In another language.'), { code: SUMMARY_ONLY })
      )
    ).toBe(true)
    expect(isTotalsOnlyRefusal(new ApiError(403, 'Forbidden'))).toBe(false)
    expect(isTotalsOnlyRefusal(new Error(HOUSEHOLD_ACCESS.summaryOnly))).toBe(false)
  })
})

describe('withinTime', () => {
  it('passes an answer through', async () => {
    await expect(withinTime(Promise.resolve(7), 50)).resolves.toBe(7)
  })

  it('passes a failure through', async () => {
    await expect(withinTime(Promise.reject(new ApiError(500, 'x')), 50)).rejects.toBeInstanceOf(
      ApiError
    )
  })

  it('ends the wait for an answer that never comes', async () => {
    await expect(withinTime(new Promise(() => {}), 10)).rejects.toBeInstanceOf(LoadTimeoutError)
  })
})

describe('failureFollowUp', () => {
  const after = (error: unknown) => failureFollowUp(describeFailure(error))

  it('never repeats "load" after a banner that already says what did not load', () => {
    for (const error of [
      new ApiError(500, 'internal'),
      new LoadTimeoutError(),
      new TypeError('Failed to fetch'),
      new Error('Invalid response format'),
    ]) {
      expect(after(error)).not.toMatch(/load/i)
      // "Failed to fetch" is the connection now ("…check your connection and try again.").
      expect(after(error)).toMatch(/try again/i)
    }
  })

  it('keeps the reason when the reason is news', () => {
    expect(after(new OfflineError())).toBe(FAILURE.offline)
    expect(after(new ApiError(401, 'no session'))).toBe(
      'Your session has ended. Sign in again to see this.'
    )
  })
})

describe('cardFailure', () => {
  it("says the connection when that is why a card didn't load, and the card's words otherwise", () => {
    expect(cardFailure(new OfflineError())).toBe(FAILURE.offline)
    expect(cardFailure(networkError())).toBe(FAILURE.unreachable)
    expect(cardFailure(new ApiError(500, 'internal'))).toBe("Couldn't load this. Try again.")
    expect(cardFailure(new LoadTimeoutError(), 'Not this time.')).toBe('Not this time.')
  })
})
