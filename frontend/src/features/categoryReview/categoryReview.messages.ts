/**
 * Sorting the payees of an import into categories: the list (CategoryReview.tsx), one payee opened
 * from it (PayeePanel.tsx), Go through (CategoryDeck.tsx), what both are made of (parts.tsx), what a
 * payee's line and its Next time teach the app (Teach.tsx), and why a category is offered
 * (reasonText.ts). {n} is written by its caller, as "1,234".
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // The list.
  categories: 'Categories',
  nothingLeft: 'Nothing left to sort',
  toSort: plural({ one: '{n} payee to sort', other: '{n} payees to sort' }),
  needsCategory: 'Needs a category',
  about: 'About sorting',
  info: 'A payee you leave open comes in without a category and waits in Transactions. Later imports learn from what you pick here.',
  // How much there is, under a heading: "3 payees, 12 rows".
  payees: plural({ one: '{n} payee', other: '{n} payees' }),
  rows: plural({ one: '{n} row', other: '{n} rows' }),
  payeesAndRows: '{payees}, {rows}',
  goThrough: 'Go through',
  goThroughN: 'Go through {n}',
  // The button under the payees with a likely category, and what is said once it is pressed.
  filePayees: plural({ one: 'File {n} payee', other: 'File {n} payees' }),
  thenMore: 'then {n} more',
  filedTogether: plural({
    one: 'Filed {n} payee together',
    other: 'Filed {n} payees together',
  }),
  undoPayees: plural({ one: 'Undo {n} payee', other: 'Undo {n} payees' }),
  undoAll: 'Undo all',
  showMore: 'Show {n} more',
  // The heading over the payees the app sorted by itself.
  filed: 'Filed',

  // A payee's line. {name} is the category's name as the sheet has it.
  onTheSheet: '{name} on the sheet',
  change: '{category}, change the category for {payee}',
  categoryFor: 'Category for {payee}',
  another: 'Another category',
  anotherFor: 'Another category for {payee}',
  choose: 'Choose a category',
  chooseFor: 'Choose a category for {payee}',
  undo: 'Undo',
  undoPayee: 'Undo {payee}',
  byWord: 'By “{word}”',

  // Picking one. {n} counts the payee's rows that are not shown.
  moreRows: '{n} more',
  keep: 'Keep {name}',
  noCategory: 'No category',
  incomeCategories: 'Income categories',
  expenseCategories: 'Expense categories',
  find: 'Find a category',
  newName: 'Name of the new category',
  newCategory: 'New category',
  add: 'Add “{name}”',

  // Go through.
  step: '{n} of {total}',
  skipped: plural({ one: '{n} payee skipped', other: '{n} payees skipped' }),
  back: 'Back',
  skip: 'Skip',
  showList: 'Show the list',

  // Teaching the app. {word} is a word of the bank's text.
  nextTime: 'Next time',
  always: 'Always {category}',
  undoAlways: 'Undo always {category}',
  askMe: 'Ask me',
  askNextTime: 'Ask me next time',
  undoAsk: 'Undo Ask me for {payee}',
  every: 'Every “{word}”',
  remembered: '“{word}” remembered',
  undoWord: 'Undo “{word}”',
  wordMoved: '“{word}” goes to {category} with {payee}',
  move: plural({
    one: 'Move {n} row from {categories}',
    other: 'Move {n} rows from {categories}',
  }),
  // How many of the earlier rows stand behind a choice.
  rowsUnder: plural({ one: '{n} row under {category}', other: '{n} rows under {category}' }),
  // {rows} is "12 earlier rows", and {n} the categories they are under.
  earlierIn: plural({ one: '{rows} in {n} category', other: '{rows} in {n} categories' }),
  elsewhere: plural({
    one: '{n} earlier row, {elsewhere} elsewhere',
    other: '{n} earlier rows, {elsewhere} elsewhere',
  }),
  // Read aloud after a press.
  saidAlways: '{payee} remembered: always {category}',
  saidForgotten: '{payee} not remembered',
  saidWordForgotten: '“{word}” not remembered',
  saidWordFiled: plural({
    one: '“{word}” remembered. {n} more payee filed',
    other: '“{word}” remembered. {n} more payees filed',
  }),

  // Why a category is offered.
  earlierRows: plural({ one: '{n} earlier row', other: '{n} earlier rows' }),
  // {some} of them agree.
  someEarlierRows: plural({
    one: '{some} of {n} earlier row',
    other: '{some} of {n} earlier rows',
  }),
  // {rows} is one of the two above.
  wordInRows: '“{word}”: {rows}',
  inText: '“{word}” in the text',
  inEarlierRows: '“{word}” in earlier rows',
  yourRules: 'Your import rules',
  yourWord: 'Your word “{word}”',
  yourChoice: 'Your choice for this payee',
  refund: plural({ one: 'Refund: {n} purchase there', other: 'Refund: {n} purchases there' }),
} as const

export type CategoryReviewMessages = typeof EN
export const REVIEW = /* @__PURE__ */ defineCopy('i18n:category-review', EN)
