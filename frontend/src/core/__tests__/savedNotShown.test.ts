/**
 * What a screen says when the thing it made was saved but can't be shown (core/afterLostAnswer.ts).
 * It was one sentence with the thing's name put in front, "The tag "Trip"" and "The sheet" alike. Each
 * thing has its own now, for a language where "was saved" goes by the thing: they read as they did.
 */
import { describe, expect, it } from 'vitest'
import { SAVED_NOT_SHOWN } from '../afterLostAnswer.messages'

/** The one sentence, as it was. */
const was = (thing: string) =>
  `${thing} was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.`

describe('what was saved but can not be shown', () => {
  it.each([
    [SAVED_NOT_SHOWN.account({ name: 'Joint' }), 'The account "Joint"'],
    [SAVED_NOT_SHOWN.cashAccount, 'The Cash account'],
    [SAVED_NOT_SHOWN.category({ name: 'Boat' }), 'The category "Boat"'],
    [SAVED_NOT_SHOWN.loan({ name: 'Flat' }), 'The loan "Flat"'],
    [SAVED_NOT_SHOWN.loanBill({ loan: 'Flat' }), 'The bill for "Flat"'],
    [SAVED_NOT_SHOWN.person({ name: 'Marta' }), '"Marta"'],
    [SAVED_NOT_SHOWN.profile({ name: 'Workshop' }), 'The profile "Workshop"'],
    [SAVED_NOT_SHOWN.sheet, 'The sheet'],
    [SAVED_NOT_SHOWN.space({ name: 'Home' }), 'The space "Home"'],
    [SAVED_NOT_SHOWN.tag({ name: 'Trip' }), 'The tag "Trip"'],
  ])('%s', (says, thing) => {
    expect(says).toBe(was(thing))
  })
})
