/**
 * A create whose answer never came, sent again: it goes with the key of the first send, and the
 * Worker counts it once (worker/src/once.ts). Any other create gets a key of its own, so two equal
 * amounts put into a goal on purpose are two (core/onceKeys.ts, shared/once.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { apiFetch as ApiFetch } from '../apiFetch'

const GOAL = '/api/savings-goals/4/contribute'

/** What each send met, in order: an answer, or a dropped connection. */
let answers: (() => Promise<Response>)[] = []
let sent: { path: string; key: string | null }[] = []
let apiFetch: typeof ApiFetch
let toasts: () => { message: string }[]

const dropped = () => Promise.reject(new TypeError('Failed to fetch'))
const ok =
  (headers: Record<string, string> = {}) =>
  () =>
    Promise.resolve(new Response('{"id":4}', { status: 200, headers }))
const refused = (status: number) => () =>
  Promise.resolve(new Response('{"error":"No"}', { status }))

beforeEach(async () => {
  vi.resetModules()
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  // After a lost answer it asks the Worker whether it is there, through the same fetch.
  vi.doMock('../connectivity', () => ({ noteAnswer: () => {}, noteNoAnswer: () => {} }))
  answers = []
  sent = []
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    sent.push({
      path: url.replace(/^https?:\/\/[^/]+/, ''),
      key: new Headers(init?.headers).get('Idempotency-Key'),
    })
    return answers.shift()!()
  })
  ;({ apiFetch } = await import('../apiFetch'))
  ;({ toasts } = await import('../toastStore'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../connectivity')
  vi.resetModules()
})

const add = (amount: number, path = GOAL, profile = '1') =>
  apiFetch(path, {
    method: 'POST',
    headers: { 'X-Profile-Id': profile },
    body: JSON.stringify({ amount }),
  }).then(
    (answer) => answer,
    (error: unknown) => error
  )

const keys = () => sent.map((one) => one.key)

describe('a create with no answer', () => {
  it('says it can be sent again as it is, and goes with the same key', async () => {
    answers = [dropped, ok()]
    const first = await add(50)
    expect((first as Error).message).toBe(
      "Token Circles hasn't confirmed this. Try again without changing anything: it counts only once."
    )
    await add(50)
    expect(keys()[0]).toMatch(/^[\w-]{16,64}$/)
    expect(keys()[1]).toBe(keys()[0])
  })

  it('keeps its key through more lost answers, and through an answer that settles nothing', async () => {
    answers = [dropped, dropped, refused(409), refused(503), ok()]
    for (let i = 0; i < 5; i += 1) await add(50)
    expect(new Set(keys()).size).toBe(1)
  })

  it('is over once an answer says how it ended: the next one is new', async () => {
    answers = [dropped, ok(), ok(), dropped, refused(400), ok()]
    for (let i = 0; i < 6; i += 1) await add(50)
    const [lost, again, next, lostToo, refusedToo, last] = keys()
    expect(again).toBe(lost)
    expect(next).not.toBe(lost)
    expect(refusedToo).toBe(lostToo)
    expect(last).not.toBe(lostToo)
  })

  it('is another create with another amount, goal or profile, and after ten minutes', async () => {
    vi.useFakeTimers()
    answers = [dropped, ok(), ok(), ok(), ok()]
    await add(50)
    await add(60)
    await add(50, '/api/savings-goals/5/contribute')
    await add(50, GOAL, '2')
    vi.setSystemTime(Date.now() + 11 * 60_000)
    await add(50)
    expect(new Set(keys()).size).toBe(5)
  })

  it('tells the person when the first one had landed', async () => {
    answers = [dropped, ok({ 'Idempotency-Replayed': 'true' })]
    await add(50)
    expect(toasts()).toHaveLength(0)
    await add(50)
    expect(toasts().map((toast) => toast.message)).toEqual([
      'The first one had already been saved, so this counted once.',
    ])
  })

  it('keeps its key when the answer comes after all, once the person was told to try again', async () => {
    vi.useFakeTimers()
    let answerFirst: (answer: Response) => void = () => {}
    answers = [
      () => new Promise<Response>((resolve) => (answerFirst = resolve)),
      ok({ 'Idempotency-Replayed': 'true' }),
      ok(),
    ]
    const told = add(50)
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(((await told) as Error).message).toContain('it counts only once')
    answerFirst(new Response('{"id":4}'))
    await vi.advanceTimersByTimeAsync(0)
    expect(toasts().map((toast) => toast.message)).toEqual([
      "A change Token Circles hadn't confirmed went through.",
    ])
    await add(50)
    await add(50)
    expect(keys()[1]).toBe(keys()[0])
    expect(keys()[2]).not.toBe(keys()[0])
  })

  it('says nothing of one press the browser sent twice by itself', async () => {
    answers = [ok({ 'Idempotency-Replayed': 'true' })]
    await add(50)
    expect(toasts()).toHaveLength(0)
  })
})

describe('every other request', () => {
  it('two equal creates that were both answered are two', async () => {
    answers = [ok(), ok()]
    await add(50)
    await add(50)
    expect(keys()[0]).not.toBe(keys()[1])
  })

  it('takes no key: an entry with one in its body, an edit, a read, a new API token', async () => {
    answers = [ok(), ok(), ok(), ok()]
    const body = '{"amount":5}'
    await apiFetch('/api/transactions', { method: 'POST', body })
    await apiFetch('/api/savings-goals/4', { method: 'PUT', body })
    await apiFetch('/api/savings-goals')
    await apiFetch('/api/account/api-tokens', { method: 'POST', body })
    expect(keys()).toEqual([null, null, null, null])
  })

  it('one that may not be sent again keeps its own words', async () => {
    answers = [dropped]
    const failed = (await add(5, '/api/budgets')) as Error
    expect(failed.message).toContain('check before you try it again')
  })
})
