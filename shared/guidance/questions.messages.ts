/** The questions the circles ask once, and what an answer that was not taken says (questions.ts). */
import { defineCopy } from '../i18n/copy';

const EN = {
  yes: 'Yes',
  no: 'No',
  notYet: 'Not yet',
  notSaved: "Couldn't save your answer. Try again.",

  yearlyBills: 'Do you set aside money for yearly bills each month?',
  // Under the yearly bills' check, which names them.
  yearlyBillsAside: 'Do you set this aside each month?',

  enough: 'What would a year of more than enough cost?',

  // Ticks per income category.
  support: 'Is any of your income support you expect to stop, from family for example?',
  supportHint: 'Tick each one that is. Own income is counted without them.',

  // Ticks per spending category. The cushion is the emergency fund.
  essentials: 'Which of these do you need every month, whatever happens?',
  essentialsHint:
    'Your cushion is counted in months of these. Each choice is kept with its category on Categories.',

  savedElsewhere: "Do you have pension or investment savings that aren't in Token Circles?",
  savedElsewhereHint: 'Counted as invested, at the amount you give.',

  // What is wrong with an amount typed as an answer.
  amountAboveZero: 'Enter an amount above 0.',
  enoughAboveZero: 'Enter what a year would cost, above 0.',
  // MONEY_MAX (fieldReaders.ts).
  amountTooBig: 'Enter an amount under 1,000,000,000,000.',
} as const;

export type QuestionMessages = typeof EN;
export const QUESTIONS = /* @__PURE__ */ defineCopy('i18n:circle-questions', EN);
