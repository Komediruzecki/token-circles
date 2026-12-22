/**
 * Who a charge paid, as evidence that it is this loan's: the first of the matcher's two kinds of
 * evidence (audit 6.0.1, section 6), learned from the payments already linked to the loan. Pure.
 *
 * - A charge's marks are the words of its bank text (beneficiary and description; the payor too
 *   for money coming in), lower case, accents off, punctuation trimmed from each end. A mark joined
 *   by a hyphen or a slash ("TEST-A", "0091/22") also gives its parts. Days, months, years,
 *   dates and month names are left out ("03/2024", "2025", "05", "studeni"): they change.
 * - The loan's core is the marks a strict majority of its linked payments share (both of two),
 *   and that some other charge carries too, so a reference number that changes every month is not
 *   part of it. With no linked payment, the bill's payee words are the core.
 * - Full identity: the charge carries every core mark. Partial: it carries a distinctive one, a
 *   core mark of two or more characters at least three quarters of whose charges have full
 *   identity. A contract number is distinctive; the bank's name, shared with another loan at the
 *   same bank or with its fees, is not.
 */
import { matchesPayeePattern } from '../payeeText';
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

/** The marks of one text, folded. */
function marksOfText(text: string, marks: Set<string>): void {
  for (const raw of fold(text).split(/\s+/)) {
    const mark = raw.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (mark === '') continue;
    if (!changes(mark)) marks.add(mark);
    if (/[^a-z0-9]/.test(mark)) {
      for (const part of mark.split(/[^a-z0-9]+/)) {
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

/** What the matcher knows about the loan's payee. */
export interface LoanIdentity {
  /** The core marks; empty when there is nothing to learn from. */
  core: ReadonlySet<string>;
  /** The core marks that point at this loan alone. */
  distinctive: ReadonlySet<string>;
  /** The bill's payee words, used when no payment is linked yet. */
  pattern: string | null;
  identityOf(charge: HistoryCharge, marks: ReadonlySet<string>): Identity;
}

/**
 * The loan's identity, learned from `seeds` (the charges already linked to it) against every
 * charge the matcher reads (`marksById`, the seeds' included), or from the bill's `pattern` when no
 * charge is linked. With neither, nothing has identity: every charge can only fit the plan (tier C).
 */
export function learnIdentity(
  seeds: readonly HistoryCharge[],
  marksById: ReadonlyMap<number, ReadonlySet<string>>,
  pattern: string | null | undefined
): LoanIdentity {
  const counts = new Map<string, number>();
  for (const marks of marksById.values()) {
    for (const mark of marks) counts.set(mark, (counts.get(mark) ?? 0) + 1);
  }
  const seedMarks = seeds.map((seed) => marksById.get(seed.id) ?? marksOf(seed));
  const core = new Set<string>();
  if (seedMarks.length > 0) {
    const tally = new Map<string, number>();
    for (const marks of seedMarks) {
      for (const mark of marks) tally.set(mark, (tally.get(mark) ?? 0) + 1);
    }
    // A strict majority: both of two, two of three.
    const most = Math.floor(seedMarks.length / 2) + 1;
    for (const [mark, n] of tally) {
      // In most of the seeds, and on some other charge too: a one-off reference is not the payee.
      if (n >= most && (counts.get(mark) ?? 0) > 1) core.add(mark);
    }
  }
  const words = typeof pattern === 'string' && pattern.trim() !== '' ? pattern.trim() : null;
  const coreList = [...core];
  const hasFull = (marks: ReadonlySet<string>) =>
    coreList.length > 0 && coreList.every((mark) => marks.has(mark));

  const distinctive = new Set<string>();
  if (core.size > 0) {
    let full = 0;
    for (const marks of marksById.values()) if (hasFull(marks)) full += 1;
    for (const mark of core) {
      const carrying = counts.get(mark) ?? 0;
      if (mark.length >= 2 && carrying > 0 && full / carrying >= DISTINCTIVE_SHARE) {
        distinctive.add(mark);
      }
    }
  }

  return {
    core,
    distinctive,
    pattern: core.size > 0 ? null : words,
    identityOf(charge, marks) {
      if (core.size === 0) {
        return words !== null && matchesPayeePattern(words, charge) ? 'full' : 'none';
      }
      if (hasFull(marks)) return 'full';
      for (const mark of distinctive) if (marks.has(mark)) return 'partial';
      return 'none';
    },
  };
}
