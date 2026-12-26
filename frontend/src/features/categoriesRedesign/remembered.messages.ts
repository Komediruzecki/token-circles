/** The Remembered tab on Categories: the words and payees rows are filed by (Remembered.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  find: 'Find a payee or word',
  show: 'Show',
  filter: select({ all: 'All', words: 'Words', payees: 'Payees', ask: 'Ask me' }),
  section: select({ choices: 'Your choices', rules: 'Bank rules', rows: 'From your rows' }),
  editRules: 'Edit rules',
  none: 'Nothing remembered yet',
  noMatch: 'Nothing matches',
  notLoaded: 'Your remembered words didn’t load.',
  retry: 'Retry',
  /** {n} of the lines that are not shown yet. */
  more: 'Show {n} more',

  // A line: a payee by its name, a word in quotes.
  word: '“{word}”',
  askMe: 'Ask me',
  categoryFor: 'Category for {name}',
  forget: 'Forget {name}',
  useAgain: 'Use again',

  // What stands under it. {rest} is one of the lines below.
  moneyIn: 'Money in. {rest}',
  noRows: 'No rows yet',
  rows: plural({ one: '{n} row', other: '{n} rows' }),
  rowsUntil: plural({ one: '{n} row, last {day}', other: '{n} rows, last {day}' }),
  /** A payee whose rows are under several categories: {rows} and {categories} are counts. */
  rowsMixed: '{rows}, {categories}',
  categories: plural({ one: '{n} category', other: '{n} categories' }),
  // Why a word is no longer used: a payee it had filed was put elsewhere.
  stoppedTo: 'Stopped {day}: {payee} went to {category}',
  stoppedToNoName: 'Stopped {day}: a payee went to {category}',
  stoppedAway: 'Stopped {day}: {payee} went elsewhere',
  stoppedAwayNoName: 'Stopped {day}: a payee went elsewhere',

  // Said after a change.
  usedAgain: 'Using {name} again',
  usedAgainExcept: 'Using {name} again, except {payee}',
  forgotten: 'Forgot {name}',
  undo: 'Undo',
  notSaved: 'That change didn’t save. Try again.',
  notBack: 'That didn’t come back. Try again.',

  // Add a word.
  add: 'Add a word',
  wordField: 'Word',
  wordExample: 'bakery',
  direction: 'Direction',
  whichRows: 'Rows',
  flow: select({ expense: 'Money out', income: 'Money in' }),
  goesTo: 'Goes to',
  choose: 'Choose a category',
  // What the word would match, before it is saved.
  taken: 'Already remembered',
  takenMoves: 'Already remembered. Saving moves it to {category}',
  under: 'Earlier rows under {category}',
  earlier: 'Earlier rows',
  elsewhere: 'Elsewhere',
  without: 'Without a category',
  remember: 'Remember',
  remembered: 'Remembered “{word}”',
  notRead: 'That word can’t be read.',
  wordNotSaved: 'That word didn’t save. Try again.',
} as const

export type RememberedMessages = typeof EN
export const REMEMBERED = /* @__PURE__ */ defineCopy('i18n:remembered', EN)
