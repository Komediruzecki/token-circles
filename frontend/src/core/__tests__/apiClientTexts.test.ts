/**
 * What shared/accountState.ts and the restore of shared/transactionSources.ts refuse a request with, word
 * for word and in the test language. The app never sends one that is refused, so these are what an API
 * client reads. What is stored after a write is held by the tests of each route.
 */
import { describe, expect, it } from 'vitest'
import { checkUserStateWrite } from '../../../../shared/accountState'
import { USER_STATE_MESSAGES } from '../../../../shared/accountState.messages'
import { withLanguage } from '../../../../shared/i18n/testing'
import { readRestoreRequest, restoreRefusal } from '../../../../shared/transactionSources'
import type { UserStateKey } from '../../../../shared/accountStateKeys'

const state = (key: UserStateKey, body: unknown): string[] => {
  const read = checkUserStateWrite(key, body, null, '2026-12-26 08:00:00')
  return read.ok ? [] : Object.values(read.fields)
}
const restore = (body: unknown) => {
  const read = readRestoreRequest(body)
  return 'error' in read ? [read.error] : []
}
/** More tours than fit in what is kept for one key. */
const tours = Array.from({ length: 60 }, (_, at) => `tour-with-a-long-name-${String(at)}`)

const SAYS: ReadonlyArray<readonly [string, () => unknown[], string[]]> = [
  [
    "a write of the account's state",
    () => [
      ...state('look', 'x'),
      ...state('onboarding', {}),
      ...state('onboarding', { step: 'x', outcome: 'x' }),
      ...state('tours', { seen: 'x', reset: 'x' }),
      ...state('getting_started', { hidden: 'x' }),
      ...state('look', { theme: 'x' }),
      ...state('badges', { view: 'x' }),
      ...state('tours', { seen: tours }),
      USER_STATE_MESSAGES.unreadable,
    ],
    [
      'Send the fields as an object, like {"step": "import"}.',
      'Send a step, an outcome, or both.',
      'Use one of the setup steps: welcome, space, account, import, subscriptions, done.',
      'Use completed or skipped.',
      'Send the tours seen as a list of tour ids, like ["dashboard", "import"].',
      'Send reset as true to replace the list, or leave it out to add to it.',
      'Send hidden as true or false.',
      'Use one of the themes: device, dark, dusk, patina, light.',
      'Use one of the badge views: special, classic.',
      'Keep the value under 1024 bytes.',
      'What is stored here was written by another version of the app and cannot be read by this one, so it is left as it is.',
    ],
  ],
  [
    'a restore of deleted rows',
    () => [
      ...restore({ ids: [] }),
      ...restore({ ids: [0] }),
      ...restore({}),
      restoreRefusal([1234], [])?.error,
      restoreRefusal([1234], [{ id: 1234, status: 'active' }])?.error,
    ],
    [
      'Name between 1 and 500 sources to restore.',
      'A source id is a positive whole number.',
      'Send { "ids": [...] } to restore some deleted sources, or { "all": true } to restore every one.',
      'This profile has no source 1234.',
      'Source 1234 still has its transaction, so there is nothing to restore.',
    ],
  ],
]

describe('what an API client is told', () => {
  it.each(SAYS)('%s', (_name, says, english) => {
    expect(says()).toEqual(english)
  })

  it.each(SAYS)('%s, in the test language', (_name, says) => {
    for (const sentence of withLanguage('en-XA', says)) expect(sentence).toMatch(/^⟦.*⟧$/)
  })
})
