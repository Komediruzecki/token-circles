/**
 * Linked transfers (L2): a move between two of the person's accounts that was recorded twice, once
 * from each account's statement or once per side in a sheet, becomes one transfer row with two
 * source records, one per leg. One pure matcher, run by both runtimes at import (shared/
 * importPlan.ts step 5) and over stored rows by the cleanup pass, decides which pairs link on their
 * own and which wait for review (D1 `transfer_reviews`, migration 0046; the local-first store of the
 * same name, IndexedDB version 15).
 *
 * A pair is a candidate when its rows are on different accounts, in one currency, with amounts
 * within a cent, dated at most `reviewWindowDays` apart, and they are neither the same source line
 * twice nor two lines of one account's statement. Three shapes:
 *
 *   - b: both rows read A to B.
 *   - a: an outflow on A and an inflow on B, neither naming the other account. It is signalled by a
 *     transfer keyword, an own account or a card fragment from the transfer rules, by no category on
 *     either row, or by the same category on both when that category is excluded from totals. The
 *     same counted category on both rows sends the pair to review; different categories without a
 *     keyword are not offered. A row that reads A to B against an outflow on A (or an inflow on B)
 *     counts as shape a too: the bank booked the card top-up as spending while the wallet's row
 *     reads the move. It links unless the outflow or inflow has a counted category, which sends it
 *     to review.
 *   - c: an A to B and an A to C, neither with any other partner: a card top-up booked to one wallet
 *     while another wallet's statement shows the money arriving. Always review.
 *
 * A pair links on its own only when it is shape b, or shape a with a signal, both rows are each
 * other's only candidate inside `linkWindowDays` (mutual uniqueness; a row with two candidates, as in
 * a chain A to B to C, is ambiguous), both rows are dated on or after `autoLinkFrom`, and no decision
 * is stored for it. Everything else that is a candidate goes to review. Linking never needs more
 * than these rows: the matcher reads no database.
 */

import { dayNumber, daysInMonth } from './calendarMonths';

// ---- Settings ---------------------------------------------------------------------------------

/** Two rows at most this many days apart may link on their own. */
export const DEFAULT_LINK_WINDOW_DAYS = 2;
/** Two rows at most this many days apart are offered for review. */
export const DEFAULT_REVIEW_WINDOW_DAYS = 5;
/**
 * The widest window either setting takes. A wider search belongs to the review page only, where a
 * person confirms each pair; an import never searches further than this.
 */
export const MAX_LINK_WINDOW_DAYS = 14;

export interface LinkSettings {
  linkWindowDays: number;
  reviewWindowDays: number;
  /** Pairs before this day (YYYY-MM-DD) never link on their own. Null: every pair may. */
  autoLinkFrom: string | null;
}

export const DEFAULT_LINK_SETTINGS: LinkSettings = {
  linkWindowDays: DEFAULT_LINK_WINDOW_DAYS,
  reviewWindowDays: DEFAULT_REVIEW_WINDOW_DAYS,
  autoLinkFrom: null,
};

/** A window setting as a rule set or a request gives it: a whole number of days, 0 to the cap. */
export function readWindowDays(value: unknown): number | null {
  const days = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
  return typeof days === 'number' &&
    Number.isSafeInteger(days) &&
    days >= 0 &&
    days <= MAX_LINK_WINDOW_DAYS
    ? days
    : null;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The link-from date as a rule set or a request gives it: a calendar day, YYYY-MM-DD. An empty
 * value or null unsets it (null); anything else is undefined, which a caller refuses or ignores.
 */
export function readAutoLinkFrom(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const day = value.trim();
  if (day === '') return null;
  const match = ISO_DAY.exec(day);
  if (!match) return undefined;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Years 0000 to 0099 stay refused, as the Date.UTC round trip this replaced refused them (it
  // reads them as 19xx).
  return y >= 100 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m) ? day : undefined;
}

/** The settings with the review window never narrower than the link window. */
export function effectiveLinkSettings(settings: Partial<LinkSettings>): LinkSettings {
  const link = readWindowDays(settings.linkWindowDays) ?? DEFAULT_LINK_WINDOW_DAYS;
  const review = readWindowDays(settings.reviewWindowDays) ?? DEFAULT_REVIEW_WINDOW_DAYS;
  const from = readAutoLinkFrom(settings.autoLinkFrom);
  return {
    linkWindowDays: link,
    reviewWindowDays: Math.max(link, review),
    autoLinkFrom: typeof from === 'string' ? from : null,
  };
}

// ---- Text -------------------------------------------------------------------------------------

/**
 * A bank's generic phrase: text that says money moved and nothing about why. Empty text counts.
 * "Transfer", "SEPA transfer to ...", "Top-up by *0000", "To EUR Shared", "Money added from ...",
 * a card merchant code such as "Wallet**0000*". A longer "To mum for dinner" is a memo.
 */
const GENERIC_PHRASE = new RegExp(
  '^(?:(?:sepa|bank|internal|incoming|outgoing|own|money|credit|card|instant|interni|vlastiti)\\s+)*' +
    '(?:transfer|top[- ]?up|payment|deposit|withdrawal|uplata|isplata|prijenos|nalog)' +
    '(?:\\s+(?:to|from|by|for|between|via|na|sa|s)\\b.*)?$',
  'i'
);
const ACCOUNT_MOVE = /^(?:to|from)\s+(?:[a-z]{3}\s+)?\S+(?:\s+\S+)?$/i;
const MONEY_ADDED = /^money added(?:\s+(?:from|via|by)\b.*)?$/i;
const CARD_CODE = /^\S*\*{2}\d+\*?$/;

export function isGenericBankText(value: unknown): boolean {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return (
    text === '' ||
    GENERIC_PHRASE.test(text) ||
    ACCOUNT_MOVE.test(text) ||
    MONEY_ADDED.test(text) ||
    CARD_CODE.test(text)
  );
}

/** Text as the notes rule compares it: lower case, one space, long digit runs left out. */
export function normalizeLinkText(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  return text
    .toLowerCase()
    .replace(/\d{4,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The linked transfer's description: the kept row's, unless it is empty or a bank's generic
 * phrase and the other leg has a memo, which then wins.
 */
export function linkedDescription(kept: string, other: string): string {
  if (isGenericBankText(kept) && !isGenericBankText(other)) return other.trim();
  return kept;
}

/** The label the other leg's text carries in the notes: whose record it is. */
export function linkedNoteLabel(account: string, statement: boolean): string {
  return statement ? `${account} statement` : `${account} side`;
}

/**
 * The kept row's notes after linking: its own notes stay as they are, and the other leg's text is
 * added on a line of its own with its label, only when it still differs from the description after
 * normalising and the notes do not hold that line already. Nothing is overwritten.
 */
export function linkedNotes(
  notes: string,
  description: string,
  label: string,
  otherText: string
): string {
  const line = linkedNoteLine(description, label, otherText);
  if (line === null) return notes;
  if (notes.split('\n').some((existing) => existing.trim() === line)) return notes;
  return notes.trim() === '' ? line : `${notes.replace(/\s+$/, '')}\n${line}`;
}

/** The labelled line linking adds, or null when the other text adds nothing. */
export function linkedNoteLine(
  description: string,
  label: string,
  otherText: string
): string | null {
  const text = otherText.replace(/\s+/g, ' ').trim();
  if (text === '' || normalizeLinkText(text) === normalizeLinkText(description)) return null;
  return `${label}: ${text}`;
}

/** The notes with the line linking added taken out again, for unlink and undo. */
export function notesWithoutLine(notes: string, line: string | null): string {
  if (!line) return notes;
  const kept = notes.split('\n').filter((existing) => existing.trim() !== line.trim());
  return kept.join('\n').replace(/\s+$/, '');
}

// ---- The matcher ------------------------------------------------------------------------------

export type TransferShape = 'a' | 'b' | 'c';
export type LegSide = 'from' | 'to';

/**
 * One row the matcher reads: an incoming row of the import, or a stored transaction with at most one
 * source (a transfer with two sources is linked already and takes no part).
 */
export interface LinkCandidate {
  /** Unique within one run. */
  ref: string;
  /** A row this import brings, not stored yet. */
  incoming: boolean;
  /** `move`: reads A to B. `out`: an outflow on one account. `in`: an inflow on one account. */
  kind: 'move' | 'out' | 'in';
  /** `move`: the source account. `out`: its account. */
  from: number | null;
  /** `move`: the destination account. `in`: its account. */
  to: number | null;
  amount: number;
  currency: string;
  /** YYYY-MM-DD. */
  date: string;
  /** The leg it records, when known: a statement's side, or its Type (Expense out, Income in). */
  side: LegSide | null;
  /** The account whose statement it is a line of, or null. Two lines of one statement never pair. */
  statementAccount: number | null;
  /** Its raw fingerprint: the same source line twice never pairs. */
  fingerprint: string | null;
  /** Means of Payment and description as given, lower case: the same line twice by its text. */
  mop: string;
  text: string;
  /** The category it files under, by name, lower case; null for none. */
  category: string | null;
  /** That category is excluded from totals. */
  categoryExcluded: boolean;
  /** That category holds money lent or borrowed (`holds_loans = 1`). */
  categoryLoan?: boolean;
  /** Folded person key when a loan row names a person; distinct named people never pair. */
  personKey?: string | null;
  /** Its text has a transfer keyword, an own account or a card fragment from the transfer rules. */
  transferSignal: boolean;
  /** PR 2's keep order, smaller first: in the app, books both accounts, typed Transfer, date. */
  rank: readonly number[];
  /** Its source's id, for a stored row: half of a pair key. Null for an incoming row. */
  sourceId: number | null;
}

/**
 * Why a candidate pair waits for review, as the review list says it. `sub_account`: a `waiting`
 * item's one row, a move to or from a sub-account the profile has no account for, that no move
 * paired with (shared/importPlan.ts).
 */
export type TransferReviewReason =
  | 'ambiguous'
  | 'late'
  | 'shared_category'
  | 'before_auto_link'
  | 'card_wallet'
  | 'sub_account'
  | 'previously_dismissed';

export interface LinkMatch {
  shape: TransferShape;
  outcome: 'link' | 'review';
  /** For review: every reason that applies. Empty for a link. */
  reasons: TransferReviewReason[];
  /** The row PR 2's order keeps: the transfer the pair becomes. */
  kept: LinkCandidate;
  /** The other row: its source joins the kept row. */
  other: LinkCandidate;
  /** Days between the two rows. */
  gap: number;
  /** The move the pair records. */
  from: number;
  /** Its destination: for shape c, the suggested one, or null when nothing suggests one. */
  to: number | null;
  /** Shape c: both destinations, the kept row's first. */
  destinations: [number, number] | null;
  /** The day the money left `from`: the leaving leg's date. */
  date: string;
  /** The day it reached `to`, when that differs from `date`; else null. */
  transferDate: string | null;
  /** The row recording the money leaving, and the one recording it arriving. */
  fromLeg: LinkCandidate;
  toLeg: LinkCandidate;
}

/** A decision stored for a pair, by its pair key. */
export interface StoredPairDecision {
  status: string;
  /** For `dismissed`: the proposal it was dismissed with. A different one brings the pair back. */
  proposal?: string | null;
}

export interface LinkMatchOptions {
  /**
   * Only pairs with at least one incoming row are offered: an import proposes nothing about two rows
   * already in the app (the cleanup pass does). Stored pairs still count as candidates.
   */
  needsIncoming: boolean;
  decisions?: ReadonlyMap<string, StoredPairDecision>;
}

/** Two source ids as one pair key, smaller first: `transfer_reviews.pair_key`. */
export function transferPairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * The key of a `waiting` item: its one row's source id, which no pair key ("12:40") can equal. One
 * item per waiting row.
 */
export function waitingPairKey(sourceId: number): string {
  return `waiting:${sourceId}`;
}

/** What a dismissed pair was offered with: the move, its amount and both dates. */
export function proposalDigest(proposal: {
  from: number | null;
  to: number | null;
  amount: number;
  currency: string;
  date: string;
  transferDate: string | null;
}): string {
  return [
    proposal.from ?? '',
    proposal.to ?? '',
    Math.round(proposal.amount * 100),
    proposal.currency,
    proposal.date,
    proposal.transferDate ?? '',
  ].join('|');
}

/** Days since 1970 for an ISO date (calendarMonths.ts dayNumber). */
export function linkDayNumber(iso: string): number {
  return dayNumber(iso);
}

const cents = (amount: number): number => Math.round(amount * 100);

function rankedFirst(a: LinkCandidate, b: LinkCandidate): [LinkCandidate, LinkCandidate] {
  for (let i = 0; i < Math.max(a.rank.length, b.rank.length); i++) {
    const x = a.rank[i] ?? 0;
    const y = b.rank[i] ?? 0;
    if (x !== y) return x < y ? [a, b] : [b, a];
  }
  return a.ref < b.ref ? [a, b] : [b, a];
}

/**
 * Which row records the money leaving and which its arrival. An outflow row leaves; a row whose
 * side is known says so, and the other is the opposite; with nothing to go by, the earlier date
 * left first.
 */
export function legsOf(
  kept: LinkCandidate,
  other: LinkCandidate
): { fromLeg: LinkCandidate; toLeg: LinkCandidate } {
  if (kept.kind === 'out' || other.kind === 'in') return { fromLeg: kept, toLeg: other };
  if (other.kind === 'out' || kept.kind === 'in') return { fromLeg: other, toLeg: kept };
  if (kept.side !== other.side) {
    if (kept.side === 'from' || other.side === 'to') return { fromLeg: kept, toLeg: other };
    if (other.side === 'from' || kept.side === 'to') return { fromLeg: other, toLeg: kept };
  }
  return linkDayNumber(other.date) < linkDayNumber(kept.date)
    ? { fromLeg: other, toLeg: kept }
    : { fromLeg: kept, toLeg: other };
}

function sameLine(a: LinkCandidate, b: LinkCandidate): boolean {
  if (a.fingerprint !== null && a.fingerprint === b.fingerprint) return true;
  return a.mop === b.mop && a.text === b.text;
}

function sameStatement(a: LinkCandidate, b: LinkCandidate): boolean {
  return a.statementAccount !== null && a.statementAccount === b.statementAccount;
}

interface Edge {
  a: LinkCandidate;
  b: LinkCandidate;
  shape: 'a' | 'b';
  gap: number;
  /** Shape b, or shape a with a signal and no shared counted category. */
  linkable: boolean;
  sharedCategory: boolean;
}

/** Shape a or b between two rows, or null when they are no candidate pair. */
function edgeOf(a: LinkCandidate, b: LinkCandidate, gap: number): Edge | null {
  if (a.kind === 'move' && b.kind === 'move') {
    if (a.from === null || a.to === null || a.from === a.to) return null;
    if (a.from !== b.from || a.to !== b.to) return null;
    return { a, b, shape: 'b', gap, linkable: true, sharedCategory: false };
  }
  // A move against one leg of it: the bank's outflow booked as spending while the wallet's row
  // reads the move, or the other way round. A counted category on the leg sends the pair to
  // review, since linking takes that spending or income out.
  const move = a.kind === 'move' ? a : b.kind === 'move' ? b : null;
  if (move) {
    const leg = move === a ? b : a;
    if (move.from === null || move.to === null || move.from === move.to) return null;
    if (leg.kind === 'out' ? leg.from !== move.from : leg.to !== move.to) return null;
    const counted = leg.category !== null && !leg.categoryExcluded;
    return { a, b, shape: 'a', gap, linkable: !counted, sharedCategory: counted };
  }
  const out = a.kind === 'out' ? a : b.kind === 'out' ? b : null;
  const into = a.kind === 'in' ? a : b.kind === 'in' ? b : null;
  if (!out || !into || out === into || out.from === null || into.to === null) return null;
  if (out.from === into.to) return null;
  const sameCategory = out.category !== null && out.category === into.category;
  const excluded = sameCategory && out.categoryExcluded && into.categoryExcluded;
  const bothLoan = Boolean(out.categoryLoan && into.categoryLoan);
  if (bothLoan && out.personKey && into.personKey && out.personKey !== into.personKey) {
    return null;
  }
  const sameLoanCategory = sameCategory && bothLoan;
  if (sameCategory && !excluded && !sameLoanCategory) {
    return { a, b, shape: 'a', gap, linkable: false, sharedCategory: true };
  }
  const bothNone = out.category === null && into.category === null;
  const signal =
    out.transferSignal || into.transferSignal || bothNone || excluded || sameLoanCategory;
  if (!signal) return null;
  return { a, b, shape: 'a', gap, linkable: true, sharedCategory: false };
}

/**
 * The pairs among `rows`: which link on their own and which wait for review, each with the row it
 * keeps (PR 2's order), the move and both leg dates. A row links at most once; a row that links is
 * offered in no other pair.
 */
export function matchTransfers(
  rows: readonly LinkCandidate[],
  settings: LinkSettings,
  options: LinkMatchOptions
): LinkMatch[] {
  const linkWindow = Math.max(0, settings.linkWindowDays);
  const reviewWindow = Math.max(linkWindow, settings.reviewWindowDays);
  const days = new Map<string, number>();
  for (const row of rows) days.set(row.ref, linkDayNumber(row.date));
  const dayOf = (row: LinkCandidate) => days.get(row.ref) ?? NaN;
  const offered = (a: LinkCandidate, b: LinkCandidate) =>
    !options.needsIncoming || a.incoming || b.incoming;
  const onOrAfterFrom = (row: LinkCandidate) =>
    settings.autoLinkFrom === null || row.date >= settings.autoLinkFrom;

  // Candidate pairs: one currency, amounts within a cent (neighbouring cents are compared exactly),
  // dates within the review window, not the same line or one statement.
  const byAmount = new Map<string, LinkCandidate[]>();
  for (const row of rows) {
    if (!(row.amount > 0) || !Number.isFinite(dayOf(row))) continue;
    const key = `${row.currency}\x00${cents(row.amount)}`;
    const bucket = byAmount.get(key);
    if (bucket) bucket.push(row);
    else byAmount.set(key, [row]);
  }
  const close: Array<[LinkCandidate, LinkCandidate, number]> = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!(row.amount > 0) || !Number.isFinite(dayOf(row))) continue;
    for (const step of [-1, 0, 1]) {
      for (const other of byAmount.get(`${row.currency}\x00${cents(row.amount) + step}`) ?? []) {
        if (other === row) continue;
        const pairId =
          row.ref < other.ref ? `${row.ref}\x00${other.ref}` : `${other.ref}\x00${row.ref}`;
        if (seen.has(pairId)) continue;
        seen.add(pairId);
        if (!(Math.abs(row.amount - other.amount) < 0.01)) continue;
        const gap = Math.abs(dayOf(row) - dayOf(other));
        if (!(gap <= reviewWindow)) continue;
        if (sameLine(row, other) || sameStatement(row, other)) continue;
        const [a, b] = row.ref < other.ref ? [row, other] : [other, row];
        close.push([a, b, gap]);
      }
    }
  }
  const byRef = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  close.sort((x, y) => x[2] - y[2] || byRef(x[0].ref, y[0].ref) || byRef(x[1].ref, y[1].ref));

  const edges: Edge[] = [];
  for (const [a, b, gap] of close) {
    const edge = edgeOf(a, b, gap);
    if (edge) edges.push(edge);
  }
  const countWithin = (window: number) => {
    const counts = new Map<string, number>();
    for (const edge of edges) {
      if (edge.gap > window) continue;
      counts.set(edge.a.ref, (counts.get(edge.a.ref) ?? 0) + 1);
      counts.set(edge.b.ref, (counts.get(edge.b.ref) ?? 0) + 1);
    }
    return counts;
  };
  const inLinkWindow = countWithin(linkWindow);
  const inReviewWindow = countWithin(reviewWindow);

  const matches: LinkMatch[] = [];
  const linked = new Set<string>();
  const decisionOf = (a: LinkCandidate, b: LinkCandidate): StoredPairDecision | undefined =>
    a.sourceId !== null && b.sourceId !== null
      ? options.decisions?.get(transferPairKey(a.sourceId, b.sourceId))
      : undefined;
  const build = (
    edge: { a: LinkCandidate; b: LinkCandidate; gap: number },
    shape: TransferShape,
    outcome: LinkMatch['outcome'],
    reasons: TransferReviewReason[]
  ): LinkMatch => {
    const [kept, other] = rankedFirst(edge.a, edge.b);
    const { fromLeg, toLeg } = legsOf(kept, other);
    const date = fromLeg.date;
    const transferDate = toLeg.date !== date ? toLeg.date : null;
    if (shape === 'c') {
      const keptTo = kept.to as number;
      const otherTo = other.to as number;
      // The receiving wallet's own statement says where the money landed; the bank's row only
      // guessed it. With neither side known, nothing is suggested.
      let to: number | null = null;
      if (kept.side === 'to' && other.side !== 'to') to = keptTo;
      else if (other.side === 'to' && kept.side !== 'to') to = otherTo;
      else if (kept.side === 'from' && other.side !== 'from') to = otherTo;
      else if (other.side === 'from' && kept.side !== 'from') to = keptTo;
      return {
        shape,
        outcome,
        reasons,
        kept,
        other,
        gap: edge.gap,
        from: kept.from as number,
        to,
        destinations: [keptTo, otherTo],
        date,
        transferDate,
        fromLeg,
        toLeg,
      };
    }
    // Shape b: both rows name the move. Shape a: the outflow names where it left, the inflow
    // where it arrived.
    return {
      shape,
      outcome,
      reasons,
      kept,
      other,
      gap: edge.gap,
      from: (shape === 'b' ? kept.from : fromLeg.from) as number,
      to: (shape === 'b' ? kept.to : toLeg.to) as number,
      destinations: null,
      date,
      transferDate,
      fromLeg,
      toLeg,
    };
  };
  const decidedAway = (match: LinkMatch): boolean => {
    const decision = decisionOf(match.kept, match.other);
    if (!decision) return false;
    if (decision.status !== 'dismissed') return true;
    // A dismissed pair comes back only when its rows changed: the proposal it would get now
    // differs from the one it was dismissed with.
    const now = proposalDigest({
      from: match.from,
      to: match.to,
      amount: match.kept.amount,
      currency: match.kept.currency,
      date: match.date,
      transferDate: match.transferDate,
    });
    return (decision.proposal ?? null) === now;
  };

  // Links: shape b, or shape a with a signal, each row the other's only candidate inside the link
  // window, both on or after the link-from date, no decision stored.
  for (const edge of edges) {
    if (edge.gap > linkWindow || !edge.linkable || !offered(edge.a, edge.b)) continue;
    if (inLinkWindow.get(edge.a.ref) !== 1 || inLinkWindow.get(edge.b.ref) !== 1) continue;
    if (!onOrAfterFrom(edge.a) || !onOrAfterFrom(edge.b)) continue;
    if (decisionOf(edge.a, edge.b)) continue;
    matches.push(build(edge, edge.shape, 'link', []));
    linked.add(edge.a.ref);
    linked.add(edge.b.ref);
  }

  // Review: every other candidate pair whose rows did not link, with each reason that applies.
  for (const edge of edges) {
    if (linked.has(edge.a.ref) || linked.has(edge.b.ref) || !offered(edge.a, edge.b)) continue;
    const reasons: TransferReviewReason[] = [];
    if ((inReviewWindow.get(edge.a.ref) ?? 0) > 1 || (inReviewWindow.get(edge.b.ref) ?? 0) > 1) {
      reasons.push('ambiguous');
    }
    if (edge.gap > linkWindow) reasons.push('late');
    if (edge.sharedCategory) reasons.push('shared_category');
    if (!onOrAfterFrom(edge.a) || !onOrAfterFrom(edge.b)) reasons.push('before_auto_link');
    if (reasons.length === 0) {
      const prior = decisionOf(edge.a, edge.b);
      reasons.push(prior?.status === 'dismissed' ? 'previously_dismissed' : 'ambiguous');
    }
    const match = build(edge, edge.shape, 'review', reasons);
    if (!decidedAway(match)) matches.push(match);
  }

  // Shape c: two moves out of one account to two different accounts, neither with any other
  // candidate. The bank's row cannot know which wallet the money reached, so a person says.
  const unmatched = rows.filter(
    (row) =>
      row.kind === 'move' &&
      row.from !== null &&
      row.to !== null &&
      row.from !== row.to &&
      !linked.has(row.ref) &&
      (inReviewWindow.get(row.ref) ?? 0) === 0
  );
  const unmatchedRefs = new Set(unmatched.map((row) => row.ref));
  for (const [a, b, gap] of close) {
    if (!unmatchedRefs.has(a.ref) || !unmatchedRefs.has(b.ref) || !offered(a, b)) continue;
    if (a.from !== b.from || a.to === b.to) continue;
    const match = build({ a, b, gap }, 'c', 'review', ['card_wallet']);
    if (!decidedAway(match)) matches.push(match);
  }
  return matches;
}

// ---- Review items -----------------------------------------------------------------------------

export const TRANSFER_REVIEW_KINDS = ['pair', 'card_wallet', 'waiting'] as const;
export type TransferReviewKind = (typeof TRANSFER_REVIEW_KINDS)[number];

export const TRANSFER_REVIEW_STATUSES = ['open', 'linked', 'kept_apart', 'dismissed'] as const;
export type TransferReviewStatus = (typeof TRANSFER_REVIEW_STATUSES)[number];

/** The sentence a review item gives for each reason, joined into its `reason`. */
export function transferReviewReason(
  reasons: readonly TransferReviewReason[],
  settings: LinkSettings
): string {
  const parts: string[] = [];
  for (const reason of reasons) {
    switch (reason) {
      case 'ambiguous':
        parts.push(
          'One of the rows could pair with another row too, so which pair is the move is a guess.'
        );
        break;
      case 'late':
        parts.push(
          `The rows are more than ${settings.linkWindowDays} ${settings.linkWindowDays === 1 ? 'day' : 'days'} apart, so they do not link on their own.`
        );
        break;
      case 'shared_category':
        parts.push(
          'A row is filed under a category that counts in your totals: linking the pair takes that spending or income out.'
        );
        break;
      case 'before_auto_link':
        parts.push(
          `The rows are dated before ${settings.autoLinkFrom ?? ''}, the day pairs start linking on their own.`
        );
        break;
      case 'card_wallet':
        parts.push(
          'The bank booked the money to one account, and another account recorded it arriving. Pick the account that got it.'
        );
        break;
      case 'sub_account':
        parts.push(
          `This row moves money to or from a sub-account you have no account for, and no move within ${settings.reviewWindowDays} ${settings.reviewWindowDays === 1 ? 'day' : 'days'} pairs with it. Import the statement with the move that funded it, or add an account for the sub-account.`
        );
        break;
      case 'previously_dismissed':
        parts.push(
          'You dismissed this pair earlier, and one of its rows changed since then, so it did not link on its own.'
        );
        break;
    }
  }
  return parts.join(' ');
}

/** A decision on one review item, as both runtimes and the MCP read it. */
export interface TransferDecision {
  action: 'link' | 'keep_apart' | 'dismiss';
  /** For a card or wallet item: the account the money reached. */
  to: number | null;
  /** For a card or wallet item: decide the open items on the same route the same way. */
  sameRoute: boolean;
  dryRun: boolean;
}

export const TRANSFER_DECISION_ACTIONS = ['link', 'keep_apart', 'dismiss'] as const;

/** A decision request, or the sentence that refuses it. */
export function readTransferDecision(body: unknown): TransferDecision | { error: string } {
  const sent =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const action = sent.action;
  if (
    typeof action !== 'string' ||
    !(TRANSFER_DECISION_ACTIONS as readonly string[]).includes(action)
  ) {
    return { error: 'Send action "link", "keep_apart" or "dismiss".' };
  }
  let to: number | null = null;
  if (sent.to !== undefined && sent.to !== null) {
    if (typeof sent.to !== 'number' || !Number.isSafeInteger(sent.to) || sent.to <= 0) {
      return { error: 'Send "to" as the id of the account that got the money.' };
    }
    to = sent.to;
  }
  return {
    action: action as TransferDecision['action'],
    to,
    sameRoute: sent.sameRoute === true,
    dryRun: sent.dryRun === true || sent.dry_run === true,
  };
}

/** A decision on every open item of one section, "as suggested". */
export interface TransferSectionDecision {
  kind: TransferReviewKind;
  action: TransferDecision['action'];
  dryRun: boolean;
}

export function readTransferSectionDecision(
  body: unknown
): TransferSectionDecision | { error: string } {
  const sent =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const kind = sent.kind;
  if (kind !== 'pair' && kind !== 'card_wallet') {
    return { error: 'Send kind "pair" or "card_wallet": the section to decide.' };
  }
  const action = sent.action;
  if (
    typeof action !== 'string' ||
    !(TRANSFER_DECISION_ACTIONS as readonly string[]).includes(action)
  ) {
    return { error: 'Send action "link", "keep_apart" or "dismiss".' };
  }
  return {
    kind,
    action: action as TransferDecision['action'],
    dryRun: sent.dryRun === true || sent.dry_run === true,
  };
}

/** A cleanup scan over stored rows (`POST /api/transfer-reviews/scan`). */
export interface TransferScanRequest {
  dryRun: boolean;
  /** True (default): auto-link unique clear pairs; false: open them for review instead. */
  link: boolean;
}

export function readTransferScanRequest(body: unknown): TransferScanRequest {
  const sent =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  return {
    dryRun: sent.dryRun === true || sent.dry_run === true,
    link: sent.link !== false,
  };
}

/** Why a decision on a review item is refused. */
export const TRANSFER_REVIEW_MESSAGES = {
  notFound: (id: number) => `This profile has no transfer to check with id ${id}.`,
  notOpen: (id: number) => `Transfer to check ${id} is decided already.`,
  rowsGone: (id: number) =>
    `A row of transfer to check ${id} is no longer in the app, so it cannot be linked.`,
  pickAccount: (id: number) =>
    `Transfer to check ${id} needs "to": the account the money reached, one of the two it names.`,
  waiting: (id: number) =>
    `Transfer to check ${id} has one row, waiting for the move that funded it. Import the statement with that move and the import links them, or keep it apart or dismiss it.`,
  notLinked: (id: number) =>
    `Transaction ${id} has fewer than two sources, so there is nothing to unlink.`,
  transactionNotFound: (id: number) => `This profile has no transaction ${id}.`,
} as const;

/** One open item as the "as suggested" pass reads it. */
export interface SuggestableItem {
  id: number;
  kind: string;
  firstTransactionId: number | null;
  secondTransactionId: number | null;
  /** Days between the two rows. */
  gap: number;
  /** Shape b before shape a: both rows read the move. */
  bothMoves: boolean;
  /** For a card or wallet item: the suggested destination, or null. */
  suggestedTo: number | null;
}

/**
 * The items "as suggested" links in one section: for pairs, each row with its nearest candidate,
 * every row used once (shape b first, then the earlier item); for card or wallet items, each item
 * that has a suggested destination. The rest stay for the person.
 */
export function suggestedLinks(items: readonly SuggestableItem[]): SuggestableItem[] {
  const ordered = [...items].sort(
    (x, y) => x.gap - y.gap || Number(y.bothMoves) - Number(x.bothMoves) || x.id - y.id
  );
  const used = new Set<number>();
  const out: SuggestableItem[] = [];
  for (const item of ordered) {
    if (item.firstTransactionId === null || item.secondTransactionId === null) continue;
    if (item.kind === 'card_wallet' && item.suggestedTo === null) continue;
    if (used.has(item.firstTransactionId) || used.has(item.secondTransactionId)) continue;
    used.add(item.firstTransactionId);
    used.add(item.secondTransactionId);
    out.push(item);
  }
  return out;
}
