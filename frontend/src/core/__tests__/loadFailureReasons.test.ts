/**
 * Each reason a load fails gets its own kind, so every place that shows a failure (the boot screen,
 * a page, a card) can say why in plain words: too many requests (with the wait the answer asked
 * for), the server failing (Cloudflare's own HTML error pages included, which must classify rather
 * than throw a parse error), and the data on this device that would not open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiErrorFrom } from '../apiError'
import { describeFailure } from '../loadFailure'

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

/** The page Cloudflare sends when the Worker or its origin does not answer: HTML, not JSON. */
const CLOUDFLARE_522 = `<!DOCTYPE html>
<html lang="en-US"><head><title>sample.invalid | 522: Connection timed out</title></head>
<body><div id="cf-error-details"><h1>Connection timed out</h1><span>Error code 522</span></div></body></html>`

afterEach(() => {
  vi.useRealTimers()
})

describe('too many requests (429)', () => {
  it('is rate limited, with the wait Retry-After asked for in seconds', async () => {
    const error = await apiErrorFrom(
      json({ error: 'Too many attempts. Please try again in 42 seconds.' }, 429, {
        'retry-after': '42',
      })
    )
    const failure = describeFailure(error)
    expect(failure.kind).toBe('rate-limited')
    expect(failure.retryAfterMs).toBe(42_000)
    expect(failure.retry).toBe(true)
  })

  it('reads a Retry-After given as a date', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T12:00:00Z'))
    const error = await apiErrorFrom(
      new Response('', { status: 429, headers: { 'retry-after': 'Thu, 10 Sep 2026 12:01:30 GMT' } })
    )
    expect(describeFailure(error).retryAfterMs).toBe(90_000)
  })

  it('waits a default half a minute when the answer named no wait', async () => {
    const error = await apiErrorFrom(new Response('<html>Rate limited</html>', { status: 429 }))
    const failure = describeFailure(error)
    expect(failure.kind).toBe('rate-limited')
    expect(failure.retryAfterMs).toBe(30_000)
  })

  it('says how long in words, without the raw answer', async () => {
    const error = await apiErrorFrom(
      json({ error: 'Too many attempts.' }, 429, { 'retry-after': '120' })
    )
    expect(describeFailure(error).message).toBe(
      'Too many requests just now. Try again in about 2 minutes.'
    )
  })
})

describe('the server failing', () => {
  it("classifies Cloudflare's HTML 522 page as a server error, with no parse error", async () => {
    const error = await apiErrorFrom(
      new Response(CLOUDFLARE_522, { status: 522, headers: { 'content-type': 'text/html' } })
    )
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(522)
    const failure = describeFailure(error)
    expect(failure.kind).toBe('server')
    expect(failure.retry).toBe(true)
    expect(failure.message).not.toContain('522')
    expect(failure.message).not.toContain('<')
  })

  it('reads a 503 as the server failing too', async () => {
    const error = await apiErrorFrom(json({ error: 'Service unavailable' }, 503))
    expect(describeFailure(error).kind).toBe('server')
  })

  it("keeps a 503's Retry-After for whoever waits on it", async () => {
    const error = await apiErrorFrom(json({ error: 'Busy' }, 503, { 'retry-after': '5' }))
    expect(error.retryAfter).toBe(5)
  })
})

describe('the data on this device', () => {
  it('reads an open that never finished as local storage, with its own words', () => {
    const error = Object.assign(new ApiError(0, 'The data on this device did not open.'), {
      name: 'StorageBlockedError',
    })
    const failure = describeFailure(error)
    expect(failure.kind).toBe('storage')
    expect(failure.message).toBe('The data on this device did not open.')
    expect(failure.retry).toBe(true)
  })
})
