/**
 * What a write of the guidance's answers is refused with (answers.ts). The app sends well-formed ones, so
 * these are for an API client: the ids and the JSON in them stay as they are in every language.
 */
import { defineCopy } from '../i18n/copy';

const EN = {
  record: 'Send the answers as the JSON text of one object, like {"region": "DE"}.',
  size: 'Keep the answers to 4 KB or less.',
  region: 'Use a short id for the region, like DE or EU27.',
  adults: 'Use a whole number from 1 to 99 for the adults.',
  children: 'Use a whole number from 0 to 99 for the children.',
  supportCategoryIds: 'List the support categories by their ids, like [12, 15], up to 100 of them.',
  carriesCardBalance: 'Answer whether you carry a card balance with true or false.',
  freeMoney:
    'Send the free money answer with its region, like {"region": "DE", "answer": "taken"}.',
  setsAsideYearly: 'Answer whether you set yearly bills aside with true or false.',
  savedElsewhere:
    'Send the savings held elsewhere as an amount and a currency, like {"amount": 5000, "currency": "EUR"}.',
  enoughPerYear:
    'Send a year of more than enough as an amount above 0 and a currency, like {"amount": 60000, "currency": "EUR"}.',
  tenure: 'Use a short id for how you live, like rentPrivate.',
  kindsAsked: 'Answer whether the essentials question was answered with true or false.',
  savingsGoal: 'Use a savings goal from 0 to 100 percent.',
} as const;

export type AnswersMessages = typeof EN;
export const ANSWERS_MESSAGES = /* @__PURE__ */ defineCopy('i18n:answers', EN);
