/**
 * The server of a scene (scenes.tsx): what it answers, by method and path. It imports nothing that
 * imports core/apiFetch, so that the stand-in for that one can be made of it:
 *
 *   vi.mock('../../core/apiFetch', async () => (await import('../../__tests__/fakeServer')).apiFetchModule)
 */
import { networkError, OfflineError, WriteUnconfirmedError } from '../core/apiError'

/**
 * What a request gets: a body, a refusal's status, or no answer, which core/apiFetch turns into an
 * error with words of its own.
 *
 *   offline  the device has no connection, so nothing left it
 *   lost     it was sent, and no answer came: a change may have been made
 *   breaks   an error nobody foresaw, for the words a card has for that
 *   waits    nothing yet
 *   unread   a change was made, and its answer broke on the way
 */
export type Answer = object | number | 'offline' | 'lost' | 'breaks' | 'waits' | 'unread'

/** An answer that refuses, with its status and what it says. */
export class Refusal {
  constructor(
    readonly status: number,
    readonly body: object
  ) {}
}

let answers: Readonly<Record<string, Answer | undefined>> = {}

let received: { request: string; body: unknown }[] = []

/** From here on, the server answers these: `{ 'GET /api/households': [] }`. All else is an empty body. */
export function serverSays(next: Readonly<Record<string, Answer>>): void {
  answers = { ...next }
  received = []
}

/** What the page has sent there since: `sentTo('POST /api/import-logs')`, each body as it was read. */
export const sentTo = (request: string): unknown[] =>
  received.filter((one) => one.request === request).map(({ body }) => body)

/** The same answers as before, but for these. */
export function serverNowSays(next: Readonly<Record<string, Answer>>): void {
  answers = { ...answers, ...next }
}

/** What still waits for its answer. */
let waiting: (() => void)[] = []

/** Ends what still waits, as a page that is closed does: a save may hold up the next one until then. */
export function endWhatWaits(): void {
  for (const end of waiting) end()
  waiting = []
}

/** What the browser's own fetch gives, for a request that goes past core/apiFetch. */
export async function answer(method: string, url: string): Promise<Response> {
  const said = answers[`${method} ${url}`]
  if (said === 'offline' || said === 'lost') throw new TypeError('Failed to fetch')
  if (said === 'breaks') throw new TypeError('Unforeseen')
  if (said === 'waits') {
    return new Promise<Response>((_, reject) => {
      waiting.push(() => {
        reject(new TypeError('Failed to fetch'))
      })
    })
  }
  const [body, status] =
    typeof said === 'number'
      ? [{}, said]
      : said instanceof Refusal
        ? [said.body, said.status]
        : [said ?? {}, 200]
  // Saved, and its answer broke on the way.
  return new Response(said === 'unread' ? '{' : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** What stands in for core/apiFetch. */
export const apiFetchModule = {
  API_ORIGIN: 'https://api.example.test',
  browserTimeZone: () => undefined,
  apiFetch: async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const said = answers[`${method} ${url}`]
    if (said === 'offline') throw new OfflineError()
    const body = init?.body
    received.push({
      request: `${method} ${url}`,
      body: typeof body === 'string' ? (JSON.parse(body) as unknown) : body,
    })
    if (said === 'lost') {
      throw method === 'GET' ? networkError() : new WriteUnconfirmedError()
    }
    return answer(method, url)
  },
}
