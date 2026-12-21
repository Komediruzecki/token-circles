/**
 * What an import decides about a row's category, and what it leaves to the person. Every number
 * and both of the owner's choices are here, and nowhere else.
 */

/**
 * What happens to a row the app has a fair guess for but is not sure of: `open` leaves it without
 * a category and offers the guess; `file` files it under the first offer. The owner's choice of
 * 21 December 2026.
 */
export const UNSURE_ROWS: 'open' | 'file' = 'open';

/**
 * The category of a statement row nothing files. Null: none, so every count of the rows without a
 * category finds it. A name ('Other') files it there instead, as statements did up to 6.0.0. The
 * owner's choice of 21 December 2026.
 */
export const UNMATCHED_CATEGORY: string | null = null;

/** How an earlier row has to be like the one being filed (history.ts). */
export type Level =
  /** The same text and payee, or the same text with no payee on either row. */
  | 'both'
  /** The same text and amount. */
  | 'amount'
  /** The same text, whoever the payee column names. */
  | 'text'
  /** The same first three words. */
  | 'start3'
  /** The same payee. */
  | 'party'
  /** The same first two words. */
  | 'start2'
  /** A known payee's name stands in the text as whole words. */
  | 'inside';

/** The most specific first. */
export const LEVELS: readonly Level[] = [
  'both',
  'amount',
  'text',
  'start3',
  'party',
  'start2',
  'inside',
];

/** The levels that file a row by themselves. The others only offer. */
export const FILES: ReadonlySet<Level> = new Set<Level>(['both', 'amount', 'start3']);

/** The earlier rows a level needs before its answer counts as sure. */
export const ROWS_NEEDED: Readonly<Record<Level, number>> = {
  both: 1,
  amount: 2,
  text: 1,
  start3: 2,
  party: 2,
  start2: 3,
  inside: 3,
};

/** The share of a level's newest rows that has to agree. */
export const AGREEMENT = 0.9;

/** Only this many of a level's newest rows are read. */
export const NEWEST_ROWS = 10;

/** A keyword files on its own once this many earlier rows held it and AGREEMENT of them agree. */
export const KEYWORD_ROWS = 3;

/** The word model's own answer counts as one from this probability on. */
export const WORDS_SURE = 0.9;

/** The offers a row gets at most. */
export const MAX_OFFERS = 3;

/**
 * A row nothing is offered for gets the categories most payees are under, as shortcuts: this many,
 * each with this many payees. Payees, not rows: a new payee is the likelier to be a restaurant
 * than a second supermarket, however often the first one shows up.
 */
export const USUAL_CATEGORIES = 3;
export const USUAL_PAYEES = 3;

/** A payee seen under this many categories says little: a person's own name on their transfers. */
export const SPREAD_PARTY = 5;

/** Under this many rows to learn from, a keyword's offer alone is enough for `ready` (planFiling.ts). */
export const NEW_LEDGER_ROWS = 100;
