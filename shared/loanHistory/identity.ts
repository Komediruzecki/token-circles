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
 * - Full identity: the charge carries every mark of one core, or the bill's words while they
 *   count. Partial: it carries a distinctive
 *   one, a core mark of two or more characters at least three quarters of whose charges have full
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

/** How many charges in a lone linked payment's words must fit the plan for it to teach, with no bill. */
export const LONE_TEACHES_AFTER = 3;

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
}

/**
 * The loan's identity, learned from `seeds` (the charges linked to it as installments) against every
 * charge the matcher reads (`marksById`, the seeds' included), or from the bill's `pattern` when no
 * charge is linked. With neither, nothing has identity: every charge can only fit the plan (tier C).
 */
export function learnIdentity(
  seeds: readonly HistoryCharge[],
  marksById: ReadonlyMap<number, ReadonlySet<string>>,
  pattern: string | null | undefined,
  fitsPlan: (id: number) => boolean = () => false
): LoanIdentity {
  const counts = new Map<string, number>();
  for (const marks of marksById.values()) {
    for (const mark of marks) counts.set(mark, (counts.get(mark) ?? 0) + 1);
  }
  const seedMarks = seeds.map((seed) => marksById.get(seed.id) ?? marksOf(seed));
  const cores: Set<string>[] = [];
  const words = typeof pattern === 'string' && pattern.trim() !== '' ? pattern.trim() : null;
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
    if (core.size > 0 && !cores.some((other) => [...other].sort().join(' ') === key)) {
      cores.push(core);
    }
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
  return {
    core,
    cores,
    distinctive,
    pattern: byWords,
    identityOf(charge, marks) {
      if (byWords !== null && matchesPayeePattern(byWords, charge)) return 'full';
      // With no core, every charge would carry all of it.
      if (core.size === 0) return 'none';
      if (hasFull(marks)) return 'full';
      for (const mark of distinctive) if (marks.has(mark)) return 'partial';
      return 'none';
    },
  };
}
