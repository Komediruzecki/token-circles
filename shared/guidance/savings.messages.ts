/**
 * The savings rate in the person's own numbers (savingsWords.ts), on Dashboard's gauge in every build
 * and on the card that compares it. An amount goes in written, "€1,000", and a share, "12.5%".
 */
import { defineCopy, plural } from '../i18n/copy';

const EN = {
  kept: 'You kept {share} of your income',
  ranShort: '{amount} a month more out than in',
  // What a loan's payments took off the debt counts as saving. The first with cash below zero.
  principalShort:
    'Of your loan payments, {amount} a month paid the debt down. Counting that, you saved {share}.',
  principal:
    'Of your loan payments, {amount} a month on average paid the debt down; that counts as saving here. Cash alone: {share}.',
  // Short of a year on file, 12 months (YEAR_ON_FILE_MONTHS).
  basedOn: plural({
    one: 'Based on {n} finished month. It firms up at 12 months tracked.',
    other: 'Based on {n} finished months. It firms up at 12 months tracked.',
  }),
} as const;

export type SavingsMessages = typeof EN;
export const SAVINGS = /* @__PURE__ */ defineCopy('i18n:savings', EN);
