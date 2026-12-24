/** The line that says Token Circles can't be reached, a change is still on its way, or entries wait. */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  backOnline: "You're back online.",
  stillSaving: "Still saving your change. Keep Token Circles open until it's done.",
  offline: select({
    account: "You're offline. Connect to the internet to reach your account.",
    'sign-in': "You're offline. Connect to the internet to sign in.",
    device: "You're offline. Your data on this device still works.",
  }),
  unreachable: select({
    account: "Can't reach Token Circles. Check your connection to reach your account.",
    'sign-in': "Can't reach Token Circles. Check your connection to sign in.",
    device: "Can't reach Token Circles. Your data on this device still works.",
  }),
  failing: select({
    account: "Token Circles isn't answering right now. Your account loads once it does.",
    'sign-in': "Token Circles isn't answering right now. Signing in may not work until it does.",
  }),
  waiting: plural({ one: '{n} entry waiting', other: '{n} entries waiting' }),
  needFix: plural({ one: '{n} needs a fix', other: '{n} need a fix' }),
  // "3 entries waiting, 1 needs a fix": the two counts above.
  waitingAndFix: '{waiting}, {fix}',
  review: 'Review',
} as const

export type ConnectionMessages = typeof EN
export const CONNECTION = /* @__PURE__ */ defineCopy('i18n:connection-notice', EN)
