/**
 * One row's answer: the category to file it under, or what to offer the person. The first sure
 * answer wins: a payee the person had the app remember, then a remembered word, then earlier rows
 * like it, then a keyword that proved itself on them. Everything else only offers. "Ask me" on a
 * payee leaves the row open, whatever else is sure.
 */
import {
  AGREEMENT,
  FILES,
  KEYWORD_ROWS,
  MAX_OFFERS,
  SPREAD_PARTY,
  UNSURE_ROWS,
  WORDS_SURE,
} from './policy';
import type { CategoryKey, History, Hit, ReadRow } from './history';
import type { Level } from './policy';
import type { RememberedAnswer, RememberedMatch } from './remembered';
import type { WordGuess } from './wordModel';

/** A keyword rule's answer, and how it did on the person's rows that it matches. */
export interface KeywordAnswer {
  category: CategoryKey;
  /** The keyword as the rule has it; empty when it is not known. */
  keyword: string;
  /** Added by the person: their own choice, not one of the app's built-in words. */
  own: boolean;
  /** The person's rows it matches, and how many of them have the category. */
  rows: number;
  right: number;
}

/** Why a category is offered, or what a row was filed by. */
export type FilingReason =
  | {
      by: 'history';
      level: Level;
      agreeing: number;
      of: number;
      rows: number;
      words: string | null;
    }
  | { by: 'keyword'; keyword: string; own: boolean; rows: number; right: number }
  | { by: 'words'; word: string }
  /** A word or a payee the person had the app remember (remembered.ts). */
  | { by: 'remembered'; match: RememberedMatch; text: string }
  /** Money back from a payee whose purchases are under the category. */
  | { by: 'refund'; rows: number };

export interface Offer {
  category: CategoryKey;
  reason: FilingReason;
}

export interface Decision {
  /** What files the row; null: it is left to the person. */
  file: Offer | null;
  /** The best first, at most MAX_OFFERS. A filed row keeps them, for changing its category. */
  offers: Offer[];
  /** How many sources name the first offer, when every source with an answer names it; else 0. */
  agreed: number;
}

/** Whether a keyword may file by itself. */
export function keywordFiles(answer: KeywordAnswer): boolean {
  const holds = answer.right >= answer.rows * AGREEMENT;
  // The person's own keyword is their word for it, until their rows say otherwise.
  return holds && (answer.own || answer.rows >= KEYWORD_ROWS);
}

const WEIGHT: Readonly<Record<Level, number>> = {
  both: 8,
  amount: 7,
  text: 6,
  start3: 4,
  party: 3,
  start2: 2,
  inside: 2,
};

export function decide(
  row: ReadRow,
  history: History,
  keyword: KeywordAnswer | null,
  guesses: readonly WordGuess[],
  remembered: RememberedAnswer | null = null
): Decision {
  const hits = history.hits(row);
  const sure = hits.filter((hit) => hit.sure);
  // A text that names no one ("Kupnja karticom") says who was paid only together with the amount.
  const files = (hit: Hit) => FILES.has(hit.level) && (row.named || hit.level === 'amount');

  let file: Offer | null = null;
  const known = sure.find(files);
  const chose = remembered?.payee ?? remembered?.word ?? null;
  const asks = chose?.action === 'ask';
  if (chose && chose.category !== null && !asks) {
    file = {
      category: chose.category,
      reason: { by: 'remembered', match: chose.match, text: chose.pattern },
    };
  } else if (known) {
    file = { category: known.category, reason: historyReason(known) };
  } else if (
    keyword &&
    keywordFiles(keyword) &&
    sure.every((hit) => hit.category === keyword.category)
  ) {
    file = { category: keyword.category, reason: keywordReason(keyword) };
  }

  const offers = offersOf(row, history, hits, keyword, guesses);
  const spread = history.spreadOf(row) >= SPREAD_PARTY;
  // Each source's own answer, where it is sure enough to have one.
  const says: CategoryKey[] = [];
  const told = sure.find((hit) => hit.level !== 'party' || !spread);
  if (told) says.push(told.category);
  if (keyword && (keyword.rows < KEYWORD_ROWS || keyword.right * 2 >= keyword.rows)) {
    says.push(keyword.category);
  }
  if (guesses[0] && guesses[0].probability >= WORDS_SURE) says.push(guesses[0].category);
  const answers = [...new Set(says)];
  const agreed = answers.length === 1 ? says.length : 0;

  // Those answers lead, in the order of their sources.
  const first = file ? [file.category, ...answers] : answers;
  const ordered = [...new Set([...first, ...offers.map(({ category }) => category)])].flatMap(
    (category) => offers.find((offer) => offer.category === category) ?? []
  );
  // A remembered category leads its offers, whatever the rows say.
  const best = (
    file?.reason.by === 'remembered'
      ? [file, ...ordered.filter((offer) => offer.category !== file!.category)]
      : ordered
  ).slice(0, MAX_OFFERS);
  // Money in is never filed by what was bought, but it may be a refund: the purchases' category
  // comes last.
  const bought =
    row.direction === 'income' ? history.hits({ ...row, direction: 'expense' })[0] : undefined;
  if (
    bought &&
    best.length < MAX_OFFERS &&
    !best.some((offer) => offer.category === bought.category)
  ) {
    best.push({ category: bought.category, reason: { by: 'refund', rows: bought.rows } });
  }
  // Ask me: nothing files the row, and the button that files several leaves it too.
  if (asks) return { file: null, offers: best, agreed: 0 };
  if (file === null && UNSURE_ROWS === 'file' && best[0]) file = best[0];
  return { file, offers: best, agreed: best[0]?.category === answers[0] ? agreed : 0 };
}

/** Every category some source names, the likeliest first, each with its strongest reason. */
function offersOf(
  row: ReadRow,
  history: History,
  hits: readonly Hit[],
  keyword: KeywordAnswer | null,
  guesses: readonly WordGuess[]
): Offer[] {
  const scores = new Map<CategoryKey, { score: number; best: number; reason: FilingReason }>();
  const add = (category: CategoryKey, weight: number, reason: FilingReason) => {
    const so = scores.get(category);
    if (!so) {
      scores.set(category, { score: weight, best: weight, reason });
      return;
    }
    so.score += weight;
    // The first source to name it gives the reason: earlier rows, then a keyword, then the words.
    if (so.reason.by === reason.by && weight > so.best) Object.assign(so, { best: weight, reason });
  };
  const spread = history.spreadOf(row) >= SPREAD_PARTY;
  for (const hit of hits) {
    const weight =
      (hit.level === 'party' && spread ? 0.5 : WEIGHT[hit.level]) * (hit.rows / (hit.rows + 1));
    add(hit.category, (weight * hit.agreeing) / hit.of, historyReason(hit));
    for (const { category, agreeing } of hit.others) {
      add(category, (weight * agreeing) / hit.of, historyReason({ ...hit, agreeing }));
    }
  }
  if (keyword) {
    const proven = keyword.rows >= KEYWORD_ROWS && keyword.right >= keyword.rows * AGREEMENT;
    const weight = proven || keyword.own ? 4 : keyword.rows < KEYWORD_ROWS ? 1.5 : 0.5;
    add(keyword.category, weight, keywordReason(keyword));
  }
  guesses.forEach(({ category, probability, word }, at) => {
    add(category, 2 * probability + 0.6 / (at + 1), { by: 'words', word });
  });
  return [...scores]
    .sort(([, a], [, b]) => b.score - a.score)
    .map(([category, { reason }]) => ({ category, reason }));
}

function historyReason(
  hit: Pick<Hit, 'level' | 'agreeing' | 'of' | 'rows' | 'words'>
): FilingReason {
  const { level, agreeing, of, rows, words } = hit;
  return { by: 'history', level, agreeing, of, rows, words };
}

function keywordReason({ keyword, own, rows, right }: KeywordAnswer): FilingReason {
  return { by: 'keyword', keyword, own, rows, right };
}
