/**
 * Whether payee words name a payee: the one guard every path that learns, saves or reads a bill's
 * payee words (bills.payee_pattern) goes through, in both runtimes. Pure.
 *
 * A bill keeps payee words so the matcher (shared/billMatcher.ts) and the subscription scan find
 * its charges whatever the bill is called. Words that sit on everyone's charges find everyone's
 * charges: a bill that learned the account holder's own name, which some sheets write in the
 * beneficiary and payor columns of most rows, read every find carrying it (YouTube Premium,
 * Audible) as that bill's.
 *
 * Words are refused (payeeWordsRefusal) when every word is a holder word on the profile's rows (a
 * sample of the newest, PAYEE_WORD_SAMPLE): a word on HOLDER_FEWEST_ROWS rows and HOLDER_SHARE of
 * the sample at least, whose rows sit beside MANY_COMPANIONS other payees or more (spreadOf), in
 * three categories or more, or on income and spending both, and whose rows do not look like one
 * bill's charges (looksLikeOneBill). Spread, not share: a name's share of the rows changes from one statement to the next, a
 * second name can sit beside it, a couple's sheet carries two names on half each, and "Apple Pay <shop>" on a third of the rows is as much no payee as a name. A shop on
 * 14 of a new account's 25 rows, a landlord whose rents say the month, an electricity bill whose
 * amount changes, a cleaner with a note each week: their rows look like one bill, so their words
 * are a payee's.
 *
 * Words are refused too when three rows or more that carry them, a quarter of them at least, are
 * transfers (`transfers`), and when they come from a transfer: a bank fee bill whose charge carries
 * the name of a person the holder moves money to would otherwise learn that name. Nothing else is
 * refused. A wrong refusal stops a bill that works; a
 * wrong acceptance at most has the matcher ask about a charge, as it links on its own only when the
 * date and the amount fit too. Where words alone decide, the scan
 * (frontend/src/features/scanTracking.ts), they do not track a find that falls in the same months
 * as the bill's own charges (besideTheBill): a second plan at the same payee is its own find.
 *
 * A save of refused words is refused with PAYEE_WORDS_MESSAGES. Words saved before this guard that it
 * refuses are inert where they are read (keptPattern): they track and match nothing, the bill says
 * so, and the editor still shows them with Forget payee. Nothing is rewritten: the verdict is kept
 * with the bill (bills.payee_words_inert, migration 0068), worked out when the matcher runs on rows
 * that changed, so reading a bill reads no transaction. It only goes one way (nextVerdict), and
 * never for a bill with PROVEN_PAYMENTS payments the words did not make. Only the person saving
 * words, or forgetting them, sets it back.
 *
 * A loan's payment review (loanHistory/identity.ts) learns its payee from the linked payments, so
 * the words it learned are weighed the same way (areManyPayees), over the whole history.
 */
import { dayNumber } from './calendarMonths';
import { categoryLookup, holdsTransfers } from './guidance/kinds';
import { formsHold, patternWords, payeeKey, searchForms, textsOf } from './payeeText';
import type { KindedCategory } from './guidance/kinds';
import type { HolderTexts, PayeeTexts } from './payeeText';

/** How many of a profile's rows, the newest first, the guard reads. */
export const PAYEE_WORD_SAMPLE = 2000;

/**
 * The fewest rows that carry a word the holder's own, and the share of the sample they must make at
 * least: a word on fewer rows than both is never weighed as a name.
 */
export const HOLDER_FEWEST_ROWS = 8;
export const HOLDER_SHARE = 0.05;

/** The other payees a holder word's rows sit beside, at the least. */
export const MANY_COMPANIONS = 5;

/** A word on this share of the rows that carry another word is part of how that one is written. */
const ALWAYS_BESIDE = 0.8;

/**
 * The payments that keep a bill's words on, whatever the rows say since: ones the person confirmed,
 * or ones the matcher made without the words (by the bill's name). Payments the words made prove
 * nothing: with the holder's name on half the rows, a wrong 9.99 bill had two of them after three
 * due dates on about half of 200 invented accounts.
 */
export const PROVEN_PAYMENTS = 2;

/** The transfers among the rows carrying the words that make them a transfer's. */
export const TRANSFER_ROWS = 3;

/** Why words name no payee. */
export type PayeeWordsRefusal = 'holder' | 'transfers';

/** What a save of refused words says, at its payee_pattern field, in both runtimes. */
export const PAYEE_WORDS_MESSAGES: Record<PayeeWordsRefusal | 'transfer', string> = {
  holder: "These words are on too many of this profile's entries to tell this bill apart.",
  transfers: 'These words are on transfers between accounts, not on payments to a payee.',
  transfer: 'Payee words are never taken from a transfer between accounts.',
};

/** A row of the profile as the guard reads it. */
export interface PayeeWordRow extends PayeeTexts {
  id?: number | null;
  date?: string | null;
  type?: string | null;
  category_id?: number | null;
  amount?: number | null;
}

interface SampledRow {
  id: number | null;
  /** Each text's searchForms. */
  readonly forms: readonly (readonly [string, string])[];
  /** The pattern words of its texts, in order: beneficiary, description, payor. */
  words: string[];
  texts: PayeeTexts;
  type: string;
  category: number | null;
  /** YYYY-MM-DD, '' when it has none. */
  day: string;
  amount: number;
  transfer: boolean;
}

/** What the guard knows of a profile: its rows, and the words that are the holder's own. */
export interface PayeeWordStats extends HolderTexts {
  readonly rows: readonly SampledRow[];
  /** The holder's own words, as payeeKey writes them. */
  readonly holderWords: ReadonlySet<string>;
  /** The refusal of each pattern asked about, by its payeeKey. */
  readonly refusals: Map<string, PayeeWordsRefusal | null>;
  /** Whether a row of the profile moves money between accounts (isTransferRow). */
  isTransfer(row: Pick<PayeeWordRow, 'type' | 'category_id'>): boolean;
}

const dateOf = (row: PayeeWordRow) => (typeof row.date === 'string' ? row.date : '');

/**
 * The rows the guard reads: the newest PAYEE_WORD_SAMPLE, by date as stored and then id, as the
 * Worker reads them (ORDER BY date DESC, id DESC, on the profile's date index).
 */
export function payeeWordSample<Row extends PayeeWordRow>(rows: readonly Row[]): Row[] {
  return [...rows]
    .sort((a, b) => {
      const ad = dateOf(a);
      const bd = dateOf(b);
      return (bd < ad ? -1 : bd > ad ? 1 : 0) || (Number(b.id) || 0) - (Number(a.id) || 0);
    })
    .slice(0, PAYEE_WORD_SAMPLE);
}

/** Whether a row moves money between accounts: a transfer, or filed under transfers. */
export function isTransferRow(
  row: Pick<PayeeWordRow, 'type' | 'category_id'>,
  lookup: (id: number) => KindedCategory | undefined
): boolean {
  if (row.type === 'transfer') return true;
  const id = Number(row.category_id);
  return row.category_id !== null && Number.isInteger(id) && holdsTransfers(lookup(id), lookup);
}

/** Reads rows as the guard weighs them. A statement repeats its texts: each is read once. */
function rowReader(
  lookup: (id: number) => KindedCategory | undefined = () => undefined
): (row: PayeeWordRow) => SampledRow {
  const known = new Map<string, string[]>();
  const wordsOf = (text: string): string[] => {
    let words = known.get(text);
    if (words === undefined) {
      words = patternWords(text);
      known.set(text, words);
    }
    return words;
  };
  return (row) => {
    const texts = textsOf(row);
    const day = dateOf(row).slice(0, 10);
    let forms: SampledRow['forms'] | undefined;
    return {
      id: Number.isInteger(Number(row.id)) && row.id !== null ? Number(row.id) : null,
      // Only a pattern looked for in the rows (carriers) reads them.
      get forms() {
        return (forms ??= texts.map(searchForms));
      },
      words: texts.flatMap(wordsOf),
      texts: row,
      type: typeof row.type === 'string' ? row.type : '',
      category:
        Number.isInteger(Number(row.category_id)) && row.category_id !== null
          ? Number(row.category_id)
          : null,
      day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '',
      amount: Math.abs(Number(row.amount)),
      transfer: isTransferRow(row, lookup),
    };
  };
}

/**
 * What the guard reads of a profile: `rows` (payeeWordSample's) and its categories, which say which
 * rows are transfers.
 */
export function payeeWordStats(
  rows: readonly PayeeWordRow[],
  categories: readonly KindedCategory[] = []
): PayeeWordStats {
  const lookup = categoryLookup(categories);
  const read = rowReader(lookup);
  const sampled = rows.map((row) => read(row));
  const carrying = new Map<string, number[]>();
  sampled.forEach((row, index) => {
    for (const word of new Set(row.words)) {
      const list = carrying.get(word) ?? [];
      list.push(index);
      carrying.set(word, list);
    }
  });
  const holderWords = new Set<string>();
  const fewest = Math.max(HOLDER_FEWEST_ROWS, Math.ceil(sampled.length * HOLDER_SHARE));
  for (const [word, indexes] of carrying) {
    if (indexes.length < fewest) continue;
    const rowsOf = indexes.map((i) => sampled[i]!);
    if (ofManyPayees(rowsOf, new Set([word]))) holderWords.add(word);
  }
  const owned = new Map<string, boolean>();
  const owns = (text: string) => {
    let own = owned.get(text);
    if (own === undefined) {
      const words = patternWords(text);
      own = words.length > 0 && words.every((word) => holderWords.has(word));
      owned.set(text, own);
    }
    return own;
  };
  return {
    rows: sampled,
    holderWords,
    refusals: new Map(),
    owns,
    isTransfer: (row) => isTransferRow(row, lookup),
  };
}

/** The week a day is in: its day number (calendarMonths.ts dayNumber) over seven, from a Monday. */
const weekOf = (day: string) => Math.floor((dayNumber(day) + 3) / 7);

/**
 * Whether rows look like one bill's charges: about one a week, a month or a year (no more than a
 * quarter again as many as the periods they fall in), or most of them (three in five) within 5% of
 * one amount. A note, an order code or a changing amount does not change that; a name on everyone's
 * charges has many a month, at every amount.
 */
export function looksLikeOneBill(rows: readonly SampledRow[]): boolean {
  if (rows.length === 0) return false;
  const dated = rows.filter((row) => row.day !== '');
  for (const periodOf of [
    (day: string) => String(weekOf(day)),
    (day: string) => day.slice(0, 7),
    (day: string) => day.slice(0, 4),
  ]) {
    const periods = new Set(dated.map((row) => periodOf(row.day))).size;
    if (dated.length > 1 && dated.length <= periods * 1.25) return true;
  }
  const amounts = rows
    .map((row) => row.amount)
    .filter((amount) => Number.isFinite(amount) && amount > 0)
    .sort((a, b) => a - b);
  const middle = amounts[amounts.length >> 1];
  if (middle === undefined) return false;
  return (
    amounts.filter((amount) => Math.abs(amount - middle) <= middle * 0.05).length >=
    rows.length * 0.6
  );
}

/**
 * How far rows reach: how many other payees sit beside them (each row's first word that is not one
 * of `left`, nor one nearly every row carries, ALWAYS_BESIDE: how the words are written, as
 * "BRAMBLE LETTINGS LTD"), and how many categories and kinds of row they are.
 */
function spreadOf(
  rows: readonly SampledRow[],
  left: ReadonlySet<string>
): { companions: number; categories: number; types: number } {
  const seen = new Map<string, number>();
  for (const row of rows) {
    for (const word of new Set(row.words)) seen.set(word, (seen.get(word) ?? 0) + 1);
  }
  const beside = new Set(
    [...seen].filter(([, n]) => n >= rows.length * ALWAYS_BESIDE).map(([word]) => word)
  );
  const companions = new Set<string>();
  const categories = new Set<number>();
  const types = new Set<string>();
  for (const row of rows) {
    const other = row.words.find((word) => !left.has(word) && !beside.has(word));
    if (other !== undefined) companions.add(other);
    if (row.category !== null) categories.add(row.category);
    types.add(row.type);
  }
  return { companions: companions.size, categories: categories.size, types: types.size };
}

/**
 * Whether rows that share the words `shared` are many payees' charges rather than one's: they sit
 * beside MANY_COMPANIONS other payees, in three categories or more or on two kinds of row, and do
 * not look like one bill's. A bill's charges never are, however many and however written.
 */
function ofManyPayees(rows: readonly SampledRow[], shared: ReadonlySet<string>): boolean {
  if (rows.length < HOLDER_FEWEST_ROWS || looksLikeOneBill(rows)) return false;
  const spread = spreadOf(rows, shared);
  return spread.companions >= MANY_COMPANIONS && (spread.categories >= 3 || spread.types >= 2);
}

/** How many of the rows that share words are weighed: enough to see whom they pay. */
const WEIGHED_ROWS = 500;

/**
 * The guard's question for words another path learned (loanHistory/identity.ts): whether `rows`,
 * every row of the profile that carries them, are many payees' charges. Whatever share of the
 * profile's rows they are: a name an old sheet wrote on a twentieth of them names nobody still.
 */
export function areManyPayees(rows: readonly PayeeWordRow[]): boolean {
  const read = rowReader();
  return ofManyPayees(
    sampleAcross(rows, WEIGHED_ROWS).map((row) => read(row)),
    new Set()
  );
}

/** How far charges that share words reach (spreadOf): those words are on every one of them. */
export function spreadAcross(rows: readonly PayeeWordRow[]) {
  const read = rowReader();
  return spreadOf(
    rows.map((row) => read(row)),
    new Set()
  );
}

/** How many rows next to one another sampleAcross keeps together. */
const RUN_OF_ROWS = 100;

/**
 * At most `most` of a profile's rows from the whole of its history, by date and then id: a loan
 * looks back years, where a bill's guard reads the newest rows (payeeWordSample). In runs of rows
 * next to one another, spread evenly: every nth row of a name on two rows a week would be one a
 * week, which looks like a bill (looksLikeOneBill).
 */
export function sampleAcross<Row extends PayeeWordRow>(
  rows: readonly Row[],
  most = PAYEE_WORD_SAMPLE
): readonly Row[] {
  if (rows.length <= most) return rows;
  const byDay = [...rows].sort((a, b) => {
    const [ad, bd] = [dateOf(a), dateOf(b)];
    return (ad < bd ? -1 : ad > bd ? 1 : 0) || (Number(a.id) || 0) - (Number(b.id) || 0);
  });
  const runs = Math.floor(most / RUN_OF_ROWS);
  const apart = (byDay.length - RUN_OF_ROWS) / (runs - 1);
  return Array.from({ length: runs }, (_, i) => {
    const from = Math.round(i * apart);
    return byDay.slice(from, from + RUN_OF_ROWS);
  }).flat();
}

/** Why `pattern` names no payee on the profile `stats` reads, or null when it names one. */
export function payeeWordsRefusal(
  pattern: string,
  stats: PayeeWordStats
): PayeeWordsRefusal | null {
  const wanted = payeeKey(pattern);
  if (wanted === '') return null;
  const known = stats.refusals.get(wanted);
  if (known !== undefined) return known;
  const refusal = refusalOf(wanted, stats);
  stats.refusals.set(wanted, refusal);
  return refusal;
}

function refusalOf(wanted: string, stats: PayeeWordStats): PayeeWordsRefusal | null {
  const words = patternWords(wanted);
  if (words.length > 0 && words.every((word) => stats.holderWords.has(word))) return 'holder';
  // A bank fee bill that learned the name on the holder's transfers to a person: words mostly on money
  // moved between accounts name nobody a bill is paid to.
  const carrying = carriers(wanted, stats);
  const transfers = carrying.filter((row) => row.transfer).length;
  if (transfers >= TRANSFER_ROWS && transfers * 4 >= carrying.length) return 'transfers';
  return null;
}

/** The profile's rows that carry the words `wanted` (a payeeKey), as whole words. */
function carriers(wanted: string, stats: PayeeWordStats): SampledRow[] {
  return stats.rows.filter((row) => row.forms.some((forms) => formsHold(forms, wanted)));
}

/**
 * Whether a find is a second thing from a bill's payee rather than the bill: its charges (`find`,
 * their ids and days) fall in the same months as the bill's own charges, in two months or more. The
 * bill's own charges are the profile's other rows that carry its words (`pattern`) at the bill's
 * amount (`fits`). A price that moved never overlaps the old one by two months; a second plan at the
 * same telecom, a 2.99 beside a 10.99 at one store, or a yearly charge beside a monthly one does.
 */
export function besideTheBill(
  pattern: string,
  find: readonly { id?: number; day: string }[],
  fits: (amount: number) => boolean,
  stats: PayeeWordStats
): boolean {
  const wanted = payeeKey(pattern);
  if (wanted === '') return false;
  const ids = new Set(find.flatMap((charge) => (charge.id === undefined ? [] : [charge.id])));
  const own = new Set(
    carriers(wanted, stats)
      .filter((row) => (row.id === null || !ids.has(row.id)) && row.day !== '' && fits(row.amount))
      .map((row) => row.day.slice(0, 7))
  );
  const shared = new Set(find.map((charge) => charge.day.slice(0, 7)).filter((m) => own.has(m)));
  return shared.size >= 2;
}

/** Whether `pattern` names a payee on the profile `stats` reads. Without stats, it is taken to. */
export function namesAPayee(pattern: string, stats?: PayeeWordStats): boolean {
  return stats === undefined || payeeWordsRefusal(pattern, stats) === null;
}

/**
 * Why `pattern` may not be learned or saved, or null when it may. Every path that writes a bill's
 * payee words goes through this or wordsToLearn.
 */
export function wordsRefusal(
  pattern: string | null | undefined,
  stats?: PayeeWordStats,
  from?: { transfer?: boolean }
): PayeeWordsRefusal | 'transfer' | null {
  const words = typeof pattern === 'string' ? pattern.trim() : '';
  if (words === '') return null;
  if (from?.transfer === true) return 'transfer';
  return stats === undefined ? null : payeeWordsRefusal(words, stats);
}

/** The payee words to learn, or null: `pattern` when wordsRefusal finds nothing against it. */
export function wordsToLearn(
  pattern: string | null | undefined,
  stats?: PayeeWordStats,
  from?: { transfer?: boolean }
): string | null {
  const words = typeof pattern === 'string' ? pattern.trim() : '';
  if (words === '') return null;
  return wordsRefusal(words, stats, from) === null ? words : null;
}

/** A bill as keptPattern reads it. */
export interface KeptWords {
  payee_pattern?: string | null;
  /** Both runtimes' verdict that the saved words name no payee (migration 0068). */
  payee_words_inert?: unknown;
}

/**
 * The payee words a bill goes by: its saved words, or '' when it has none or they name no payee
 * (inert). Inert words were saved before the guard; they find nothing, and stay saved.
 */
export function keptPattern(bill: KeptWords, stats?: PayeeWordStats): string {
  const words = typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : '';
  if (words === '' || bill.payee_words_inert === true || bill.payee_words_inert === 1) return '';
  return namesAPayee(words, stats) ? words : '';
}

/**
 * The verdict a run gives a bill's live words (bills.payee_words_inert): 1 when they name no payee
 * on the profile `stats` reads, unless the bill has PROVEN_PAYMENTS payments or more that the
 * words did not make (`paid`: confirmed by the person, or matched by its name). Proven words stay
 * on.
 */
export function inertVerdict(
  bill: { payee_pattern?: string | null },
  stats: PayeeWordStats,
  paid = 0
): 0 | 1 {
  const words = typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : '';
  if (words === '' || paid >= PROVEN_PAYMENTS) return 0;
  return namesAPayee(words, stats) ? 0 : 1;
}

/**
 * The verdict a run keeps, from the one the bill has and the one the rows give now: inert stays
 * inert. A December statement with none of the holder's name would otherwise outweigh the months
 * that carried it, and the old words would pay bills again with nobody saying so.
 */
export function nextVerdict(kept: unknown, now: 0 | 1): 0 | 1 {
  return Number(kept) === 1 ? 1 : now;
}
