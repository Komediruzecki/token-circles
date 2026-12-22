/**
 * The key each create that counts once goes with (shared/once.ts), and the ones that ended unheard.
 *
 * A create whose answer never came is remembered here with its key. The same create sent again
 * (same address, same profile, same values) goes with that key: the Worker answers it with what the
 * first one saved, or adds it if the first never landed. Every other create gets a key of its own,
 * so two equal amounts put into a goal on purpose are two.
 *
 * In memory, for SAME_CREATE_MS. Someone who comes back later, or after a reload, sees on the page
 * whether it landed, and what they send then is new.
 */
import { countsOnce } from '../../../shared/once'
import { newKey } from './newKey'

/** How long after a lost answer an equal create is taken for the same one. */
export const SAME_CREATE_MS = 10 * 60_000

/** What a screen says after the second send of a create that had landed. */
export const COUNTED_ONCE = 'The first one had already been saved, so this counted once.'

const unheard = new Map<string, { key: string; since: number }>()

export interface OnceKey {
  key: string
  /** True when this create was sent before and that answer never came. */
  again: boolean
  /** An answer came. One that doesn't say how the first send ended keeps the key for the next. */
  heard: (answer: Response) => void
  /**
   * No answer came in time: it may have landed. The key stays for the next press even if the answer
   * comes later, as the form still says that pressing again counts once.
   */
  lost: () => void
}

/** The key for this create, or null for a request that takes none. */
export function onceKeyFor(apiPath: string, init: RequestInit | undefined): OnceKey | null {
  const body = init?.body
  if (typeof body !== 'string' || !countsOnce(init?.method ?? 'GET', apiPath)) return null
  const create = [apiPath, new Headers(init?.headers).get('X-Profile-Id') ?? '', body].join('\n')
  const earlier = unheard.get(create)
  const again = earlier !== undefined && Date.now() - earlier.since < SAME_CREATE_MS
  const key = again ? earlier.key : newKey()
  const lost = () => unheard.set(create, { key, since: Date.now() })
  return {
    key,
    again,
    heard: (answer) => {
      if (answer.status >= 500) lost()
      // 409: the first send is still being saved (STILL_SAVING). Or the create is refused, or nobody
      // can say how the first one ended (END_UNKNOWN): then the Worker has let go of the key, and the
      // next press counts anew with the same one.
      else if (answer.status !== 409) unheard.delete(create)
    },
    lost,
  }
}
