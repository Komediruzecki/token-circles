/** Setup: its steps, their buttons, what leaving one asks, and the line Done ends on (OnboardingWizard.tsx, onboardingForms.ts, doneLine.ts). The statement step's cards are in firstImport.messages.ts. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // The dialog, as a screen reader names it, and its header.
  dialog: 'Token Circles setup',
  back: 'Back',
  progress: 'Step {step} of {steps}',
  leave: 'Leave setup',
  stay: 'Stay',
  // What Close asks, by what is left to do. `imported` is the regular payments after an import, `scan`
  // the same step with nothing imported.
  leaveQuestion: select({
    space:
      'Leave setup? Your space, your main account and a statement can all wait. Settings can run setup again.',
    account:
      'Leave setup? Your main account and a statement can wait. Settings can run setup again.',
    statement:
      'Leave setup? Your statement can wait: the Import page takes one any time, and Settings can run setup again.',
    imported: 'Leave setup? Your import is saved, and Bills can scan for subscriptions any time.',
    scan: 'Leave setup? Bills can scan your transactions for subscriptions any time, and Settings can run setup again.',
  }),

  // The footer's buttons.
  skip: 'Skip',
  next: 'Continue',
  saving: 'Saving…',
  adding: 'Adding…',
  reading: 'Reading…',
  importing: 'Importing…',
  addAccount: 'Add account',
  chooseFile: 'Choose a file',
  openInImport: 'Open in Import',
  // {n} regular payments, whatever they are: a rent is no subscription.
  track: 'Track {n} on Bills',
  finish: 'Go to my dashboard',

  // Your space.
  welcome: 'Welcome to Token Circles',
  steps: 'Three steps: your space, your main account and a statement. Each one can wait.',
  profileName: 'Profile name',
  profileNameHint: 'It shows as a profile in the menu.',
  currency: 'Base currency',
  currencyHint: 'Your accounts, totals and charts use it.',
  localOnly: 'Keep my data in this browser only',
  spaceNotSaved: "Couldn't save your space. Try again.",
  about: 'About this space',
  answersNotSaved:
    "Your space is saved, but your answers didn't save. You can give them in Settings, under About this space.",

  // Your main account.
  mainAccount: 'Add your main account',
  mainAccountLead: 'The one you pay from most. Add the rest from Accounts later.',
  yourAccounts: 'Your accounts',
  accountsHeld: plural({
    one: 'You have {n} account. Add another here, or skip.',
    other: 'You have {n} accounts. Add another here, or skip.',
  }),
  accountName: 'Account name',
  accountNameExample: 'e.g. Main checking',
  type: 'Type',
  accountType: select({
    giro: 'Giro / Checking',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit Card',
  }),
  balance: 'Balance today',
  balanceHint: 'What your bank shows now. Entries you import here are worked back from it.',
  accountCurrency: 'Account currency',
  accountNotCreated: "Couldn't create the account. Try again.",
  leaveAccountOut: 'Leave this account out? What you typed is not saved.',

  // A statement.
  statement: 'Bring in a statement',
  statementLead:
    "Export a CSV or Excel file from your bank's app, then choose it here. More than one bank? Choose them all.",
  leaveStatementsOut: plural({
    one: 'Leave this statement out? Nothing from it is imported. The Import page can bring it in later.',
    other:
      'Leave these {n} statements out? Nothing from them is imported. The Import page can bring them in later.',
  }),
  // The two answers, for an account or for {n} statements.
  leaveOut: plural({ one: 'Leave it out', other: 'Leave them out' }),
  keep: plural({ one: 'Keep it', other: 'Keep them' }),
  balanceNotSet: "Couldn't set your account's balance today. Accounts can set it.",

  // The regular payments the scan found.
  regular: 'Regular payments',
  regularSpotted: 'Regular payments we spotted',
  regularLead: 'Tick the ones to track. They go under Bills, where you can change them.',

  // Done.
  done: 'Your orbit is set',
  // The profile's {name}, and a list of the three counts below.
  holds: '{name} has {what}.',
  ready: '{name} is ready.',
  // The {name} of a profile that has none.
  yourSpace: 'Your space',
  accounts: plural({ one: '{n} account', other: '{n} accounts' }),
  transactions: plural({ one: '{n} transaction', other: '{n} transactions' }),
  bills: plural({
    one: '{n} regular payment tracked on Bills',
    other: '{n} regular payments tracked on Bills',
  }),
  nextSteps: 'Next steps',
  // {ctrl} and {key} are the two keys, drawn as keys.
  tip: 'Press {ctrl}+{key} anywhere to add a transaction, and take a page tour any time from Tours in the navigation rail.',
} as const

export type SetupMessages = typeof EN
export const SETUP = /* @__PURE__ */ defineCopy('i18n:setup', EN)
