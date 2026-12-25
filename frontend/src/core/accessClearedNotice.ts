/**
 * The words for what a step removed when it confirmed the account's address (accessCleared.ts keeps
 * it across the reload). They name the step, then only what went, in one sentence, then the one next
 * step that fits where the person is. When nothing went that they would miss, there is no notice.
 */
import { readClearedKinds } from '../../../shared/accessCleared'
import { formatList } from '../../../shared/i18n/format'
import { CLEARED } from './accessCleared.messages'
import type { ClearedBy, ClearedKind } from './accessCleared'

/** What went, as the sentence of its step has it: "two-factor" is off, the others no longer work. */
function whatWent(kinds: ClearedKind[]) {
  const stopped = kinds.filter((kind) => kind !== 'two-factor')
  const names = formatList(stopped.map((kind) => CLEARED.names(kind)))
  const off = kinds.includes('two-factor')
  if (stopped.length === 0) return { said: 'twoFactor', names } as const
  if (stopped.length === 1 && stopped[0] === 'password') {
    return { said: off ? 'passwordAndTwoFactor' : 'password', names } as const
  }
  return { said: off ? 'namesAndTwoFactor' : 'names', names } as const
}

function whatNext(by: ClearedBy, kinds: ClearedKind[]): string {
  const it = kinds.length === 1 && kinds[0] === 'two-factor'
  if (by === 'reset') return CLEARED.next(it ? 'signInIt' : 'signInThem')
  if (kinds.includes('password')) {
    return CLEARED.next(kinds.length === 1 ? 'password' : 'passwordToo')
  }
  return CLEARED.next(it ? 'it' : 'them')
}

/**
 * The notice for what `by` removed, or null when there is nothing to say. A reset has just set the
 * password, so the password is never named after one.
 */
export function accessClearedNotice(by: ClearedBy, reported: ClearedKind[]): string | null {
  const kinds = readClearedKinds(reported).filter((kind) => by !== 'reset' || kind !== 'password')
  if (kinds.length === 0) return null
  const { said, names } = whatWent(kinds)
  const happened =
    by === 'reset'
      ? CLEARED.reset(said as 'names' | 'twoFactor' | 'namesAndTwoFactor', { names })
      : CLEARED[by](said, { names })
  return `${happened} ${whatNext(by, kinds)}`
}
