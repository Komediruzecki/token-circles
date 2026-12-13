/**
 * Auto-detect category type from its name using keyword matching.
 * Used by the Import page to pre-classify categories during column mapping, and by a saved
 * sheet's sync on both runtimes, the daily cron included (shared/importCategoryTypes.ts).
 *
 * Keywords match whole words and whole phrases, never parts of a word: "wise" is the bank, not
 * the end of "Otherwise". A word is a run of letters or digits in any script, so "Plaća" and
 * "Überweisung" stay one word each (JS `\b` knows only ASCII letters and would end a word at "ć"
 * or start one after "Ü").
 *
 * The lists hold words that mean the same for anyone. A person's own names (an abbreviation for
 * their bank, a name they gave an account) belong in their rule set, not here: "Investments" is
 * also the income category every profile starts with, and "IB" or "WRev" mean nothing on their
 * own. The rows' own use decides the rest (shared/importCategoryTypes.ts).
 *
 * Plurals and other forms are spelled out rather than matched by stem: the lists below are
 * everything that matches.
 */

const incomeKeywords = [
  'salary',
  'salaries',
  'income',
  'wages',
  'wage',
  'payroll',
  'revenue',
  'revenues',
  'dividend',
  'dividends',
  'refund',
  'refunds',
  'bonus',
  'bonuses',
  'paycheck',
  'paychecks',
  'pay cheque',
  'pay cheques',
  'interest',
  'credit',
  'received',
  'royalty',
  'royalties',
  'reimbursement',
  'reimbursements',
];

/**
 * Account names of more than one word. They are checked before the income keywords, so "Credit
 * card account" is the account it names, not income because it contains "credit".
 */
const accountPhrases = [
  'current account',
  'giro account',
  'checking account',
  'savings account',
  'investment account',
  'credit card account',
];

const accountWords = [
  'ibkr',
  'interactive',
  'broker',
  'brokers',
  'brokerage',
  'trading',
  'trading212',
  'account',
  'accounts',
  'checking',
  'savings',
  'giro',
  'girokonto',
  'current',
  'wallet',
  'wallets',
  'portfolio',
  'portfolios',
  'pbz',
  'revolut',
  'n26',
  'wise',
  'paypal',
  'bunq',
  'monzo',
  'starling',
];

export type CategoryType = 'income' | 'expense' | 'account';

/** The name's words, lowercased and joined by single spaces, with a space at each end. */
function wordsOf(name: string): string {
  const words = name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return ` ${words.join(' ')} `;
}

export function classifyCategory(name: string): CategoryType {
  const words = wordsOf(name);
  const has = (keywords: string[]) => keywords.some((kw) => words.includes(` ${kw} `));
  if (has(accountPhrases)) return 'account';
  if (has(incomeKeywords)) return 'income';
  if (has(accountWords)) return 'account';
  return 'expense';
}
