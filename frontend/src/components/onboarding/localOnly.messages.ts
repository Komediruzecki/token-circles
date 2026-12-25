/** Setup, over a browser's own workspace: what keeping the data there asks, and whether the demo's example profiles stay (localOnly.ts, OnboardingWizard.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  question: 'Keep your data in this browser only?',
  yes: 'Keep it here',
  cloud: 'Nothing syncs to the cloud, and Settings can switch back.',
  account: select({
    empty: 'Your account stays empty and sends no first-week mails.',
    used: 'Your account stays as it is and sends no first-week mails.',
  }),
  // What the browser holds already.
  overExamples:
    "This browser has the demo's example profiles. Next you name a space of your own and choose whether they stay.",
  overOwn: plural({
    one: 'This browser already has a local workspace with your profile {names}. You carry on with it.',
    other:
      'This browser already has a local workspace with your profiles {names}. You carry on with it.',
  }),
  overUnknown: 'If this browser already has a local workspace, you carry on with that one.',
  // A name in {names}, and what follows three of them.
  name: '"{name}"',
  more: '{n} more',

  // The choice about the example profiles, one or more.
  examples: 'The example profiles',
  remove: plural({ one: 'Remove it', other: 'Remove them' }),
  keep: plural({ one: 'Keep it', other: 'Keep them' }),
  removeNote: plural({
    one: 'Deletes {names} and everything in it: accounts, transactions, bills, budgets, people and balance checks.',
    other:
      'Deletes {names} and everything in them: accounts, transactions, bills, budgets, people and balance checks.',
  }),
  keepNote: plural({
    one: 'It stays in the profile switcher, beside your new space.',
    other: 'They stay in the profile switcher, beside your new space.',
  }),
  // Profiles named after an example that are kept as the person's.
  keptNote: plural({
    one: "{names} stays. Setup can't tell it from a profile you made, so it is kept as yours.",
    other:
      "{names} stay. Setup can't tell them from a profile you made, so they are kept as yours.",
  }),
  examplesNotRead:
    "Setup couldn't check which profiles are examples, so it removes none. Reload to try again, or remove them later in Settings, under Data, in the Danger zone.",
  examplesNotRemoved:
    'Your space is saved, but the example profiles are still here. Remove them in Settings, under Data, in the Danger zone.',
} as const

export type LocalOnlyMessages = typeof EN
export const LOCAL_ONLY = /* @__PURE__ */ defineCopy('i18n:local-only', EN)
