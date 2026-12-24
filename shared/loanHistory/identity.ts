/**
 * Who a charge paid, as evidence that it is this loan's: the first of the matcher's two kinds of
 * evidence (audit 6.0.1, section 6), learned from the installments already linked to the loan.
 * Pure.
 *
 * - A charge's marks are the words of its bank text (beneficiary and description; the payor too
 *   for money coming in), lower case, accents off, punctuation trimmed from each end. A mark joined
 *   by a hyphen or a slash ("TEST-A", "0091/22") also gives its parts. Days, months, years,
 *   dates and month names are left out ("03/2024", "2025", "05", "studeni"): they change.
 * - The linked payments fall into groups by their words: two that share more than half of their
 *   marks are of one group, so the bank's text and a sheet's own words ("Kuca dio 1") are two.
 *   Each group that teaches has its core: the marks a strict majority of its payments share
 *   (both of two), and that some other charge carries too, so a reference number that changes
 *   every month is not part of it. A group that outnumbers another never outvotes it: what is
 *   found does not depend on which question the person answered first.
 * - A group of two or more teaches. A lone linked payment teaches when it is in the bill's payee
 *   words (the bill's own link, the usual first one), or, for a loan with no bill, when
 *   LONE_TEACHES_AFTER other charges in its words fit the plan. Any other lone payment (one the
 *   person picked in other words) teaches nothing; with no bill and no group that teaches, the core
 *   is what most of the linked payments share.
 * - The bill's payee words count beside the cores until a linked payment carries them: from then
 *   on its group's core says it better.
 * - Words that name nobody teach nothing. A sheet that writes the account holder on every row, or a
 *   bank that says only "Trajni nalog" (standing order), gives a linked payment no other words, and
 *   as a core they made every row that carries them the loan's. So a core is left out when each of
 *   its words is the holder's own or says how the money moved, and, unless a number of the loan's is
 *   in it, when the rows that carry it are many payees' charges (payeeWords.ts areManyPayees). The
 *   bill's words are weighed the same way. A charge that says only such words, or that the bill's
 *   find, still counts as a text of the payee's (`sharesWords`): the plan has to speak for it too.
 * - A number is the loan's own unless it comes more often than a loan is charged: the account's own
 *   number, or the card's, is on everybody's rows.
 * - Full identity: the charge carries every mark of one core, or the bill's words while they
 *   count. Partial: it carries a distinctive one, a core mark of two or more characters at least
 *   three quarters of whose charges have full identity. A contract number is distinctive; the
 *   bank's name, shared with another loan at the same bank or with its fees, is not.
 */
import {
  EXTRA_PAYMENT_WORDS,
  LOAN_WORDS,
  matchesPayeePattern,
  patternWords,
  textsOf as payeeTextsOf,
} from '../payeeText';
import { HOLDER_FEWEST_ROWS as FEWEST_ROWS } from '../payeeWords';
import type { HistoryCharge } from './types';

/** Full: every core mark. Partial: a distinctive one. None: neither. */
export type Identity = 'full' | 'partial' | 'none';

/** How large a share of a mark's charges must have full identity for the mark to be distinctive. */
export const DISTINCTIVE_SHARE = 0.75;

/** A day or month, a year, a date or an amount: they change from one payment to the next. */
const CHANGES_EVERY_TIME = [
  /^\d{1,2}$/,
  /^(19|20)\d{2}$/,
  /^\d{1,4}([./-]\d{1,4}){1,2}\.?$/,
  /^\d+[.,]\d{2}$/,
];

/**
 * Month names, folded, in Croatian (nominative and genitive), English and German, long and short:
 * a bank that writes the month ("RATA KREDITA studeni") changes a word every payment.
 */
const MONTH_NAMES = new Set([
  'sijecanj',
  'sijecnja',
  'veljaca',
  'veljace',
  'ozujak',
  'ozujka',
  'travanj',
  'travnja',
  'svibanj',
  'svibnja',
  'lipanj',
  'lipnja',
  'srpanj',
  'srpnja',
  'kolovoz',
  'kolovoza',
  'rujan',
  'rujna',
  'listopad',
  'listopada',
  'studeni',
  'studenoga',
  'studenog',
  'prosinac',
  'prosinca',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'januar',
  'janner',
  'februar',
  'marz',
  'maerz',
  'mrz',
  'mai',
  'juni',
  'juli',
  'oktober',
  'dezember',
  'okt',
  'dez',
]);

const changes = (mark: string) =>
  MONTH_NAMES.has(mark) || CHANGES_EVERY_TIME.some((pattern) => pattern.test(mark));

/** Lower case and accents off, for a whole text at once. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** The texts a charge's marks come from: who it paid, and for money coming in, who paid it. */
function textsOf(charge: HistoryCharge): string[] {
  const texts = [charge.beneficiary, charge.description];
  if (charge.type === 'income') texts.push(charge.payor);
  return texts.filter((text): text is string => typeof text === 'string' && text.trim() !== '');
}

/** The marks of one text, folded. A letter that keeps its form without an accent stays one. */
function marksOfText(text: string, marks: Set<string>): void {
  for (const raw of fold(text).split(/\s+/)) {
    const mark = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (mark === '') continue;
    if (!changes(mark)) marks.add(mark);
    if (/[^\p{L}\p{N}]/u.test(mark)) {
      for (const part of mark.split(/[^\p{L}\p{N}]+/u)) {
        if (part !== '' && !changes(part)) marks.add(part);
      }
    }
  }
}

/**
 * The charge's marks (module comment). `memo`, kept for one proposal, answers a text seen before
 * from what it was worked out to then: a statement repeats the same few hundred texts.
 */
export function marksOf(
  charge: HistoryCharge,
  memo?: Map<string, ReadonlySet<string>>
): ReadonlySet<string> {
  const texts = textsOf(charge);
  const key = texts.join('\u0000');
  const known = memo?.get(key);
  if (known) return known;
  const marks = new Set<string>();
  for (const text of texts) marksOfText(text, marks);
  memo?.set(key, marks);
  return marks;
}

/** The bank's text of a charge as one line, for the review to show. */
export function bankTextOf(charge: HistoryCharge): string {
  return textsOf(charge)
    .map((text) => text.trim())
    .filter((text, index, all) => all.indexOf(text) === index)
    .join(' · ');
}

/** Whether two sets of marks share more than half of the larger one's. */
function shareMost(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  let shared = 0;
  for (const mark of a) if (b.has(mark)) shared += 1;
  return shared * 2 > Math.max(a.size, b.size);
}

/**
 * The linked payments in groups, as indexes into `seedMarks` (module comment): two that share most
 * of their words are of one group, and so is a third that shares most with either. Order does not
 * matter.
 */
function groupsOf(seedMarks: readonly ReadonlySet<string>[]): number[][] {
  const parent = seedMarks.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  // A statement repeats the same few texts: compare each distinct set of marks once.
  const distinct = new Map<string, number>();
  const firstOf = seedMarks.map((marks, i) => {
    const key = [...marks].sort().join(' ');
    const first = distinct.get(key);
    if (first === undefined) distinct.set(key, i);
    return first ?? i;
  });
  for (let i = 0; i < seedMarks.length; i++) if (firstOf[i] !== i) parent[i] = firstOf[i]!;
  const firsts = [...distinct.values()];
  for (let x = 0; x < firsts.length; x++) {
    for (let y = x + 1; y < firsts.length; y++) {
      const [i, j] = [firsts[x]!, firsts[y]!];
      if (root(i) !== root(j) && shareMost(seedMarks[i]!, seedMarks[j]!)) parent[root(j)] = root(i);
    }
  }
  const groups = new Map<number, number[]>();
  seedMarks.forEach((_, i) => {
    const r = root(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  return [...groups.values()];
}

/** A mark like a contract number: a digit in it, or one letter for its last part ("TEST-A"). */
const CONTRACT_LIKE = /\d|[-/][a-z]$/;

/** The rows a month a number can be on and still be the loan's: an installment, a fee, a few more. */
const NUMBER_ROWS_A_MONTH = 2.25;

/** How a charge's words name the loan, where neither a due date nor an amount of the plan does. */
export interface Naming {
  /**
   * The loan's number; a word for an extra payment beside the payee's words (EXTRA_PAYMENT_WORDS);
   * nothing but those words; another word of LOAN_WORDS beside them; or enough of them beside
   * something else.
   */
  by: 'number' | 'extra' | 'same' | 'loan' | 'words';
  /** The payee's words the charge goes by. */
  words: readonly string[];
}

/** How many charges in a lone linked payment's words must fit the plan for it to teach, with no bill. */
export const LONE_TEACHES_AFTER = 3;

/** What the rows the matcher reads say about words that name nobody (payeeWords.ts). */
export interface RowsAsked {
  /** The account holder's own words. */
  holderWords: ReadonlySet<string>;
  /** Whether the charges `ids`, every one that carries the same words, are many payees'. */
  manyPayees(ids: readonly number[]): boolean;
  /** The charges a bill's payee words find. */
  foundBy(pattern: string): ReadonlySet<number>;
  /** The month of a charge. */
  monthOf(id: number): string;
}

/** What the matcher knows about the loan's payee. */
export interface LoanIdentity {
  /** Every core's marks together; empty when there is nothing to learn from. */
  core: ReadonlySet<string>;
  /** One core per group of linked payments that share their words. */
  cores: readonly ReadonlySet<string>[];
  /** The core marks that point at this loan alone. */
  distinctive: ReadonlySet<string>;
  /** The bill's payee words while they count beside the cores (module comment); null after. */
  pattern: string | null;
  identityOf(charge: HistoryCharge, marks: ReadonlySet<string>): Identity;
  /**
   * How a charge with identity names the loan for a fee or an extra payment the plan does not have,
   * or null when it says too little: one everyday word of the payee's beside something else. "Stan"
   * is a payment's whole text in a sheet; "Stan struja" is the electricity.
   */
  namingOf(charge: HistoryCharge, marks: ReadonlySet<string>): Naming | null;
  /** Whether a charge without identity goes by words of the payee's that many payees share. */
  sharesWords(charge: HistoryCharge, marks: ReadonlySet<string>): boolean;
}

/**
 * The loan's identity, learned from `seeds` (the charges linked to it as installments) against every
 * charge the matcher reads (`marksById`, the seeds' included), or from the bill's `pattern` when no
 * charge is linked. With neither, nothing has identity: every charge can only fit the plan (tier C).
 * `rows` is what those charges say about words that name nobody.
 */
export function learnIdentity(
  seeds: readonly HistoryCharge[],
  marksById: ReadonlyMap<number, ReadonlySet<string>>,
  pattern: string | null | undefined,
  fitsPlan: (id: number) => boolean = () => false,
  rows?: RowsAsked
): LoanIdentity {
  const counts = new Map<string, number>();
  for (const marks of marksById.values()) {
    for (const mark of marks) counts.set(mark, (counts.get(mark) ?? 0) + 1);
  }
  // The months the numbers on FEWEST_ROWS rows or more are on, looked for once.
  let monthsOfNumbers: Map<string, Set<string>> | null = null;
  const isNumber = (mark: string) => {
    if (!CONTRACT_LIKE.test(mark)) return false;
    const n = counts.get(mark) ?? 0;
    if (rows === undefined || n < FEWEST_ROWS) return true;
    if (monthsOfNumbers === null) {
      monthsOfNumbers = new Map();
      for (const [id, marks] of marksById) {
        for (const one of marks) {
          if (!CONTRACT_LIKE.test(one) || (counts.get(one) ?? 0) < FEWEST_ROWS) continue;
          const months = monthsOfNumbers.get(one) ?? new Set();
          monthsOfNumbers.set(one, months.add(rows.monthOf(id)));
        }
      }
    }
    return n <= (monthsOfNumbers.get(mark)?.size ?? 0) * NUMBER_ROWS_A_MONTH;
  };
  // Whether a mark says who was paid: a number of the loan's does, and a word that is neither how
  // the money moved nor the holder's own.
  const saysWho = (mark: string) =>
    CONTRACT_LIKE.test(mark)
      ? isNumber(mark)
      : patternWords(mark).some((word) => !rows?.holderWords.has(word));
  const namesNobody = (core: ReadonlySet<string>) => {
    const list = [...core];
    if (!list.some(saysWho)) return true;
    if (rows === undefined || list.some(isNumber)) return false;
    const carrying: number[] = [];
    for (const [id, marks] of marksById)
      if (list.every((mark) => marks.has(mark))) carrying.push(id);
    return rows.manyPayees(carrying);
  };
  const seedMarks = seeds.map((seed) => marksById.get(seed.id) ?? marksOf(seed));
  const cores: Set<string>[] = [];
  // The cores left out because their words name nobody.
  const shared: Set<string>[] = [];
  let words = typeof pattern === 'string' && pattern.trim() !== '' ? pattern.trim() : null;
  // The charges the bill's words find. Many payees' words teach nothing.
  const found = words === null ? undefined : rows?.foundBy(words);
  const wordsShared = found !== undefined && rows!.manyPayees([...found]);
  if (wordsShared) words = null;
  const seedIds = new Set(seeds.map((seed) => seed.id));
  // Whether a group of linked payments teaches the payee (module comment). A lone one does when it
  // is in the bill's payee words, or, with no bill, when LONE_TEACHES_AFTER charges in its words
  // fit the plan: the bank's text, not one the person picked.
  const teaches = (group: readonly number[]): boolean => {
    if (group.length > 1) return true;
    const lone = group[0]!;
    if (words !== null) return matchesPayeePattern(words, seeds[lone]!);
    let fitting = 0;
    for (const [id, marks] of marksById) {
      if (seedIds.has(id) || !shareMost(seedMarks[lone]!, marks) || !fitsPlan(id)) continue;
      fitting += 1;
      if (fitting >= LONE_TEACHES_AFTER) return true;
    }
    return false;
  };
  // No linked payment carries the bill's words yet: what the person links first, in other words,
  // must not make the matcher forget them.
  const billOnly = words !== null && !seeds.some((seed) => matchesPayeePattern(words, seed));
  const teaching = groupsOf(seedMarks).filter(teaches);
  // With nothing that teaches and no bill, the payee is what most of the linked payments share.
  const learnFrom =
    teaching.length > 0 ? teaching : seeds.length > 0 && !billOnly ? [seeds.map((_, i) => i)] : [];
  for (const indexes of learnFrom) {
    const group = indexes.map((i) => seedMarks[i]!);
    const tally = new Map<string, number>();
    for (const marks of group) {
      for (const mark of marks) tally.set(mark, (tally.get(mark) ?? 0) + 1);
    }
    // A strict majority: both of two, two of three.
    const most = Math.floor(group.length / 2) + 1;
    const core = new Set<string>();
    for (const [mark, n] of tally) {
      // In most of the group, and on some other charge too: a one-off reference is not the payee.
      if (n >= most && (counts.get(mark) ?? 0) > 1) core.add(mark);
    }
    const key = [...core].sort().join(' ');
    if (core.size === 0 || cores.some((other) => [...other].sort().join(' ') === key)) continue;
    (namesNobody(core) ? shared : cores).push(core);
  }
  const core = new Set(cores.flatMap((one) => [...one]));
  const coreLists = cores.map((one) => [...one]);
  const hasFull = (marks: ReadonlySet<string>) =>
    coreLists.some((list) => list.every((mark) => marks.has(mark)));

  const distinctive = new Set<string>();
  if (core.size > 0) {
    // Of the charges that carry a core mark, how many have full identity.
    const fullCarrying = new Map<string, number>();
    for (const marks of marksById.values()) {
      if (!hasFull(marks)) continue;
      for (const mark of core) {
        if (marks.has(mark)) fullCarrying.set(mark, (fullCarrying.get(mark) ?? 0) + 1);
      }
    }
    for (const mark of core) {
      const carrying = counts.get(mark) ?? 0;
      const full = fullCarrying.get(mark) ?? 0;
      if (mark.length >= 2 && carrying > 0 && full / carrying >= DISTINCTIVE_SHARE) {
        distinctive.add(mark);
      }
    }
  }

  // The bill's words, while they count: a linked payment that carries them can have no core yet
  // (its marks are on no other charge).
  const byWords = billOnly || core.size === 0 ? words : null;
  const byBill = (charge: HistoryCharge) =>
    byWords !== null && (found?.has(charge.id) ?? matchesPayeePattern(byWords, charge));
  // Whether a charge says something else about who was paid. A number no other charge carries is
  // its own reference.
  const besides = (list: readonly string[], marks: ReadonlySet<string>) =>
    [...marks].some(
      (mark) =>
        !list.includes(mark) && saysWho(mark) && !(/\d/.test(mark) && (counts.get(mark) ?? 0) <= 1)
    );
  /** The core with the most marks of those a charge carries whole. */
  const carried = (marks: ReadonlySet<string>) =>
    coreLists
      .filter((list) => list.every((mark) => marks.has(mark)))
      .sort((a, b) => b.length - a.length)[0];
  return {
    core,
    cores,
    distinctive,
    pattern: byWords,
    identityOf(charge, marks) {
      if (byBill(charge)) return 'full';
      // With no core, every charge would carry all of it.
      if (core.size === 0) return 'none';
      if (hasFull(marks)) return 'full';
      for (const mark of distinctive) if (marks.has(mark)) return 'partial';
      return 'none';
    },
    namingOf(charge, marks) {
      // By what it says beside `list`, the payee's words it carries.
      const beside = (list: readonly string[]): Naming | null => {
        const loans = [...marks].filter((mark) => LOAN_WORDS.has(mark));
        const more = loans.filter((mark) => !list.includes(mark));
        if (more.some((mark) => EXTRA_PAYMENT_WORDS.has(mark))) return { by: 'extra', words: list };
        if (more.length > 0) return { by: 'loan', words: list };
        const enough = loans.length > 0 || list.filter(saysWho).length >= 2;
        return enough ? { by: 'words', words: list } : null;
      };
      if (byWords !== null && byBill(charge)) {
        const own = patternWords(byWords);
        const known = (word: string) => own.includes(word) || rows?.holderWords.has(word) === true;
        return payeeTextsOf(charge).flatMap(patternWords).every(known)
          ? { by: 'same', words: own }
          : beside(own);
      }
      const list = carried(marks);
      if (list) {
        if (list.some(isNumber)) return { by: 'number', words: list };
        return besides(list, marks) ? beside(list) : { by: 'same', words: list };
      }
      // Not a whole core: enough of the marks that point at this loan alone.
      const some = [...distinctive].filter((mark) => marks.has(mark));
      if (some.some(isNumber)) return { by: 'number', words: some };
      return some.filter(saysWho).length >= 2 ? beside(some) : null;
    },
    sharesWords: (charge, marks) =>
      (wordsShared && found?.has(charge.id) === true) ||
      shared.some((one) => {
        const list = [...one];
        return list.every((mark) => marks.has(mark)) && !besides(list, marks);
      }),
  };
}
