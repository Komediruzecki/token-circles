/**
 * What each article on the about site is called (articles.ts). A link to it reads as its headline
 * does there, so a title changes on the site first.
 */
import { defineCopy, select } from './i18n/copy';

const EN = {
  title: select({
    'token-circles': 'What Token Circles is',
    'bank-year': 'Getting a year out of your bank',
    'one-month': 'Why one month lies',
    'red-month': 'A month in the red',
    'first-cushion': 'Your first cushion',
    'debt-or-savings': 'Debt or savings first',
    'savings-rate': 'What your savings rate buys',
    'optional-work': 'When work becomes optional',
    enough: 'Your number for enough',
  }),
} as const;

export type ArticlesMessages = typeof EN;
export const ARTICLE_TITLES = /* @__PURE__ */ defineCopy('i18n:articles', EN);
