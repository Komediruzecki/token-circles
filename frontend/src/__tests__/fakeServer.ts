/**
 * The server of a scene (scenes.tsx): what it answers, by method and path. It imports nothing that
 * imports core/apiFetch, so that the stand-in for that one can be made of it:
 *
 *   vi.mock('../../core/apiFetch', async () => (await import('../../__tests__/fakeServer')).apiFetchModule)
 */
import { GENERIC_ERROR } from '../../../shared/genericError'
import { ApiError, OFFLINE, UNREACHABLE, WriteUnconfirmedError } from '../core/apiError'

/** Why a request failed, as core/apiError.ts says it. Its words have not moved yet, so they stay English. */
export const NOT_MOVED_YET = [
  GENERIC_ERROR,
  OFFLINE,
  UNREACHABLE,
  new WriteUnconfirmedError().message,
] as const

/**
 * What a request gets: a body, a refusal's status, or no answer, which core/apiFetch turns into an
 * error with words of its own.
 *
 *   offline  the device has no connection, so nothing left it
 *   lost     it was sent, and no answer came: a change may have been made
 *   breaks   an error nobody foresaw, for the words a card has for that
 *   waits    nothing yet
 */
export type Answer = object | number | 'offline' | 'lost' | 'breaks' | 'waits'

let answers: Readonly<Record<string, Answer | undefined>> = {}

/** From here on, the server answers these: `{ 'GET /api/households': [] }`. All else is an empty body. */
export function serverSays(next: Readonly<Record<string, Answer>>): void {
  answers = { ...next }
}

/** The same answers as before, but for these. */
export function serverNowSays(next: Readonly<Record<string, Answer>>): void {
  answers = { ...answers, ...next }
}

/** What the browser's own fetch gives, for a request that goes past core/apiFetch. */
export async function answer(method: string, url: string): Promise<Response> {
  const said = answers[`${method} ${url}`]
  if (said === 'offline' || said === 'lost') throw new TypeError('Failed to fetch')
  if (said === 'breaks') throw new TypeError('Unforeseen')
  if (said === 'waits') return new Promise<Response>(() => {})
  const [body, status] = typeof said === 'number' ? [{}, said] : [said ?? {}, 200]
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** What stands in for core/apiFetch. */
export const apiFetchModule = {
  API_ORIGIN: 'https://api.example.test',
  apiFetch: async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const said = answers[`${method} ${url}`]
    if (said === 'offline') throw new ApiError(0, OFFLINE)
    if (said === 'lost') {
      throw method === 'GET' ? new ApiError(0, UNREACHABLE) : new WriteUnconfirmedError()
    }
    return answer(method, url)
  },
}
