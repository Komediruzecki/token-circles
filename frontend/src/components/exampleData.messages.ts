/** The note over the example data, and the question before it starts over (ExampleDataBanner.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  showing: 'Showing example data.',
  getStarted: 'Create a free account to get started.',
  newer: 'Newer example data is ready.',
  createAccount: 'Create account',
  signIn: 'Sign in',
  // Opens an own, empty profile in this browser.
  start: 'Start with no account',
  notStarted: "Your own profile didn't open. Try again.",
  refresh: 'Refresh example data',
  refreshing: 'Refreshing…',

  // On a phone: the button, and the panel it opens.
  button: 'Example data',
  buttonNewer: 'Example data, newer data ready',
  about:
    'This is example data, made up so you can try every page. Create an account to start on your own.',
  // The same, over both buttons.
  aboutStart: 'This is example data, made up so you can try every page.',

  // Asked when the person changed the examples. {edits} is a list: 3 transactions and 1 bill.
  question: 'Refresh the example data?',
  startOver:
    'The three example profiles start over with fresh data, dated to today. Your changes to them go too: {edits}.',
  ownStay: 'Your own profiles stay as they are.',
  confirm: 'Refresh',
} as const

export type ExampleDataMessages = typeof EN
export const EXAMPLE_DATA = /* @__PURE__ */ defineCopy('i18n:example-data', EN)
